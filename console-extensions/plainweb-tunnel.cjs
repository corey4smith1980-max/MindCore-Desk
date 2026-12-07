'use strict';
/*
 * MindCore-Desk "Plain web" tunnel (gateway side).
 *
 * Browser window  --HTTPS/WSS-->  gateway /plainweb-api/<deviceId>/...   (console admin session required)
 * gateway         --one WSS per phone (/plainweb-tunnel?ticket=...)-->  MindCore-Desk APK
 * APK             --HTTP/WS on 127.0.0.1-->  the app's own Plain server (GraphQL, /auth, /fs, /upload, ...)
 *
 * The phone is asked to open the tunnel through a CDAP command carrying a one-time ticket, so only the
 * CDAP-authenticated device can attach. Plain's own login (approve on phone / password) and its end-to-end
 * request encryption are untouched: the gateway only moves bytes.
 *
 * STRICT ONE-WAY: every request originates from the admin console window. The phone may only ANSWER
 * streams the gateway opened (hello, res, res_end, err, ws_opened, ws_close + response/WS frames for an
 * id the gateway issued). Any phone-initiated request, unknown message type, request-body frame or
 * never-issued stream id is a protocol violation and the tunnel is closed. The tunnel exposes nothing
 * of the server or of other devices to the phone: it is bound to one device id and only carries that
 * device's answers back to the console window that asked.
 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const WebSocket = require('ws');
const bridge = require('./mindcore-desk-bridge-service.cjs');

const K_REQ_BODY = 1;
const K_RES_BODY = 2;
const K_WS_BIN = 3;
const K_WS_TEXT = 4;
const MAX_FRAME = 64 * 1024 * 1024;
const TUNNEL_IDLE_MS = 5 * 60 * 1000;
const PHONE_CONTROL_TYPES = new Set(['hello', 'res', 'res_end', 'err', 'ws_opened', 'ws_close']);
const ACCESS_KEYS = new Set(['sms', 'contacts', 'call_log', 'phone', 'phone_state', 'camera', 'microphone', 'location', 'background_location', 'notifications', 'media', 'storage', 'bluetooth', 'all_files', 'battery', 'overlay', 'notification_listener', 'accessibility', 'screen_capture']);
const CONNECT_WAIT_MS = 20000;

const HOP_REQ = new Set([
    'connection', 'keep-alive', 'proxy-authorization', 'proxy-authenticate', 'proxy-connection', 'te', 'trailer',
    'transfer-encoding', 'upgrade', 'host', 'cookie', 'authorization', 'origin', 'referer', 'forwarded',
    'x-forwarded-for', 'x-forwarded-proto', 'x-forwarded-host', 'x-forwarded-port', 'x-real-ip', 'content-length',
    'sec-websocket-key', 'sec-websocket-version', 'sec-websocket-extensions', 'sec-websocket-accept',
    'sec-fetch-site', 'sec-fetch-mode', 'sec-fetch-dest', 'sec-fetch-user', 'priority',
]);
const HOP_RES = new Set(['connection', 'keep-alive', 'transfer-encoding', 'set-cookie', 'upgrade', 'proxy-connection']);

const MIME = {
    '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
    '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.json': 'application/json', '.wasm': 'application/wasm',
    '.map': 'application/json', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8',
    '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.webmanifest': 'application/manifest+json',
};

function frame(kind, id, payload) {
    const buf = Buffer.allocUnsafe(5 + payload.length);
    buf.writeUInt8(kind, 0);
    buf.writeUInt32BE(id >>> 0, 1);
    payload.copy(buf, 5);
    return buf;
}

function createPlainWebTunnel(opts) {
    const distDir = opts.distDir;
    const consolePort = opts.consolePort;
    const adminHost = typeof opts.adminHost === 'function' ? opts.adminHost : () => opts.adminHost || '';
    const hostOf = opts.requestHostname;
    const tunnelUrl = opts.tunnelUrl || process.env.PLAINWEB_TUNNEL_URL || 'wss://mindcore.network/plainweb-tunnel';
    const log = (...a) => console.log('[plainweb]', ...a);

    const tunnels = new Map();   // deviceId -> Tunnel
    const pending = new Map();   // deviceId -> { promise }
    const tickets = new Map();   // ticket -> { deviceId, expires, resolve, reject, user }
    const authCache = new Map(); // key -> { until, user }
    const deviceWss = new WebSocket.Server({ noServer: true, maxPayload: MAX_FRAME, perMessageDeflate: false });

    function isAdminHost(req) {
        const want = String(adminHost() || '').toLowerCase();
        if (!want) return true;
        return String(hostOf(req) || '').toLowerCase() === want;
    }

    function sameOrigin(req) {
        const origin = String(req.headers.origin || '');
        if (!origin) return false;
        try {
            const o = new URL(origin);
            return o.host.toLowerCase() === String(req.headers.host || '').toLowerCase();
        } catch { return false; }
    }

    function authorize(req) {
        const key = `${req.headers.host}|${req.headers.cookie || ''}`;
        const hit = authCache.get(key);
        if (hit && hit.until > Date.now()) return Promise.resolve({ ok: true, user: hit.user });
        if (!req.headers.cookie) return Promise.resolve({ ok: false, status: 401 });
        return new Promise((resolve) => {
            const isTls = Boolean(req.socket && req.socket.encrypted);
            const r = http.request({
                hostname: '127.0.0.1', port: consolePort, path: '/api/mindcore-desk/web-authz', method: 'GET', timeout: 5000,
                headers: {
                    cookie: req.headers.cookie || '', host: req.headers.host || '', accept: 'application/json',
                    'user-agent': req.headers['user-agent'] || '', 'x-forwarded-proto': isTls ? 'https' : 'http',
                    'x-forwarded-host': req.headers.host || '', 'x-forwarded-for': req.socket.remoteAddress || '',
                },
            }, (res) => {
                let raw = '';
                res.on('data', (c) => { raw += c; if (raw.length > 65536) res.destroy(); });
                res.on('end', () => {
                    let data = null;
                    try { data = JSON.parse(raw); } catch { /* ignore */ }
                    if (res.statusCode === 200 && data && data.success === true) {
                        authCache.set(key, { until: Date.now() + 15000, user: data.user || '' });
                        if (authCache.size > 500) authCache.delete(authCache.keys().next().value);
                        resolve({ ok: true, user: data.user || '' });
                    } else {
                        resolve({ ok: false, status: res.statusCode === 403 ? 403 : 401 });
                    }
                });
            });
            r.on('error', () => resolve({ ok: false, status: 503 }));
            r.on('timeout', () => { r.destroy(); resolve({ ok: false, status: 503 }); });
            r.end();
        });
    }

    // ---------------------------------------------------------------- tunnel lifecycle
    class Tunnel {
        constructor(deviceId, ws, user) {
            this.deviceId = deviceId;
            this.ws = ws;
            this.user = user;
            this.streams = new Map();
            this.nextId = 1;
            this.hello = null;
            this.lastActive = Date.now();
            this.helloWaiters = [];
            ws.on('message', (data, isBinary) => this.onMessage(data, isBinary));
            ws.on('close', () => this.onClose());
            ws.on('error', () => { /* close follows */ });
            this.pinger = setInterval(() => {
                if (ws.readyState !== WebSocket.OPEN) return;
                if (this.streams.size === 0 && Date.now() - this.lastActive > TUNNEL_IDLE_MS) {
                    log(`idle close device=${deviceId}`);
                    try { ws.close(1000, 'idle'); } catch { /* ignore */ }
                    return;
                }
                try { ws.ping(); } catch { /* ignore */ }
            }, 20000);
        }
        open() { return this.ws.readyState === WebSocket.OPEN; }
        send(obj) { if (this.open()) this.ws.send(JSON.stringify(obj)); }
        sendBin(buf) { if (this.open()) this.ws.send(buf, { binary: true }); }
        id() { const i = this.nextId; this.nextId = (this.nextId + 1) >>> 0 || 1; return i; }
        waitHello(ms) {
            if (this.hello) return Promise.resolve(this.hello);
            return new Promise((resolve) => {
                const t = setTimeout(() => resolve(null), ms);
                this.helloWaiters.push((h) => { clearTimeout(t); resolve(h); });
            });
        }
        issued(id) { return Number.isInteger(id) && id > 0 && id < this.nextId; }
        violation(reason) {
            log(`ONE-WAY VIOLATION device=${this.deviceId}: ${reason} -> closing tunnel`);
            try { this.ws.close(1008, 'one-way policy'); } catch { /* ignore */ }
            try { this.ws.terminate(); } catch { /* ignore */ }
        }
        onMessage(data, isBinary) {
            this.lastActive = Date.now();
            if (isBinary) {
                const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
                if (buf.length < 5) return this.violation('short frame');
                const kind = buf.readUInt8(0);
                const id = buf.readUInt32BE(1);
                // The phone never sends request bodies: it cannot initiate anything.
                if (kind !== K_RES_BODY && kind !== K_WS_BIN && kind !== K_WS_TEXT) return this.violation(`frame kind ${kind}`);
                if (!this.issued(id)) return this.violation(`frame for never-issued stream ${id}`);
                const s = this.streams.get(id);
                if (!s) return; // stream already finished/cancelled by the console: drop late data
                const payload = buf.subarray(5);
                if (kind === K_RES_BODY) {
                    if (s.kind !== 'http' || !s.onBody) return this.violation('response body on a non-HTTP stream');
                    s.onBody(payload);
                } else {
                    if (s.kind !== 'ws' || !s.isOpen || !s.isOpen()) return this.violation('WS data before the console opened it');
                    s.onWs(payload, kind === K_WS_BIN);
                }
                return;
            }
            let msg;
            try { msg = JSON.parse(data.toString()); } catch { return this.violation('malformed control message'); }
            if (!msg || typeof msg !== 'object' || !PHONE_CONTROL_TYPES.has(msg.t)) return this.violation(`message type ${msg && msg.t}`);
            if (msg.t === 'hello') {
                if (this.hello) return this.violation('duplicate hello');
                this.hello = msg;
                log(`device hello device=${this.deviceId} port=${msg.http_port} state=${msg.server_state} app=${msg.app_version || '-'}`);
                this.helloWaiters.splice(0).forEach((f) => f(msg));
                return;
            }
            if (!this.issued(msg.id)) return this.violation(`${msg.t} for never-issued stream ${msg.id}`);
            const s = this.streams.get(msg.id);
            if (!s) return;
            if (s.kind === 'http' && (msg.t === 'ws_opened' || msg.t === 'ws_close')) return this.violation(`${msg.t} on an HTTP stream`);
            if (s.kind === 'ws' && (msg.t === 'res' || msg.t === 'res_end')) return this.violation(`${msg.t} on a WS stream`);
            if (s.onControl) s.onControl(msg);
        }
        onClose() {
            clearInterval(this.pinger);
            if (tunnels.get(this.deviceId) === this) tunnels.delete(this.deviceId);
            for (const s of this.streams.values()) { try { s.abort && s.abort('Phone tunnel closed'); } catch { /* ignore */ } }
            this.streams.clear();
            this.helloWaiters.splice(0).forEach((f) => f(null));
            log(`tunnel closed device=${this.deviceId}`);
        }
    }

    function mapCommandError(status, data) {
        const msg = String((data && (data.error || data.message)) || '');
        if (/widget not found/i.test(msg)) {
            return 'This phone runs an older MindCore-Desk app without the web-app tunnel. Install the latest MindCore-Desk APK on the phone, then try again.';
        }
        if (status === 404 || /not connected|offline|not found/i.test(msg)) {
            return 'The phone is offline (not connected to the MindCore-Desk CDAP gateway). Open the MindCore-Desk app on the phone and check it shows Connected.';
        }
        return `Could not reach the phone (${msg || 'HTTP ' + status}).`;
    }

    function ensureTunnel(deviceId, user) {
        const t = tunnels.get(deviceId);
        if (t && t.open()) return Promise.resolve(t);
        const p = pending.get(deviceId);
        if (p) return p.promise;
        const ticket = crypto.randomBytes(32).toString('hex');
        const promise = new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                tickets.delete(ticket);
                reject(new Error('The phone did not open the web-app tunnel in time. Make sure the MindCore-Desk app is running and up to date.'));
            }, CONNECT_WAIT_MS);
            tickets.set(ticket, {
                deviceId, user, expires: Date.now() + CONNECT_WAIT_MS,
                resolve: (tun) => { clearTimeout(timer); resolve(tun); },
                reject: (e) => { clearTimeout(timer); reject(e); },
            });
            bridge.goApiRequest(`/api/cdap/devices/${encodeURIComponent(deviceId)}/command`, 'POST', {
                widget_id: 'plainweb_tunnel', action: 'execute',
                value: { url: tunnelUrl, ticket, proto: 1 }, reason: 'plainweb-console',
            }, 8000).then((resp) => {
                if (resp.statusCode < 200 || resp.statusCode >= 300) {
                    const e = new Error(mapCommandError(resp.statusCode, resp.data));
                    const tk = tickets.get(ticket);
                    tickets.delete(ticket);
                    if (tk) tk.reject(e);
                }
            }).catch((err) => {
                const tk = tickets.get(ticket);
                tickets.delete(ticket);
                if (tk) tk.reject(new Error(`MindCore-Desk server API unavailable: ${err.message}`));
            });
        });
        pending.set(deviceId, { promise });
        const clear = () => { if (pending.get(deviceId) && pending.get(deviceId).promise === promise) pending.delete(deviceId); };
        promise.then(clear, clear);
        log(`tunnel requested device=${deviceId} by=${user || '-'}`);
        return promise;
    }

    function parseApiPath(url) {
        const m = /^\/plainweb-api\/([^/?#]+)(\/[^?#]*)?(\?[^#]*)?/.exec(url);
        if (!m) return null;
        let deviceId;
        try { deviceId = decodeURIComponent(m[1]); } catch { return null; }
        if (!/^[A-Za-z0-9._:@-]{1,128}$/.test(deviceId)) return null;
        return { deviceId, rest: (m[2] || '/') + (m[3] || '') };
    }

    function filteredHeaders(h) {
        const out = {};
        for (const [k, v] of Object.entries(h || {})) {
            const lk = k.toLowerCase();
            if (HOP_REQ.has(lk) || v === undefined || v === null) continue;
            out[lk] = Array.isArray(v) ? v.join(', ') : String(v);
        }
        return out;
    }

    function sendJson(res, status, obj) {
        if (res.headersSent) { try { res.end(); } catch { /* ignore */ } return; }
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(obj));
    }

    function denyHttp(req, res, status) {
        const accept = String(req.headers.accept || '');
        if (status === 401 && req.method === 'GET' && accept.includes('text/html')) {
            res.writeHead(302, { Location: '/login?expired=1', 'Cache-Control': 'no-store' });
            return res.end();
        }
        return sendJson(res, status, { success: false, error: status === 401 ? 'Unauthorized: Please log in to MindCore-Desk Console' : status === 403 ? 'Forbidden' : 'Unavailable' });
    }

    // ---------------------------------------------------------------- static UI
    function serveStatic(req, res, rel) {
        let sub = rel.split('?')[0];
        try { sub = decodeURIComponent(sub); } catch { return sendJson(res, 400, { success: false }); }
        if (!sub || sub === '/') sub = '/index.html';
        const root = path.resolve(distDir);
        let file = path.resolve(root, '.' + sub);
        if (!file.startsWith(root + path.sep)) return sendJson(res, 404, { success: false });
        let isIndex = false;
        if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
            if (/\.[a-z0-9]{1,8}$/i.test(sub) && !sub.endsWith('.html')) { res.writeHead(404); return res.end(); }
            file = path.join(root, 'index.html');
            isIndex = true;
        }
        if (!fs.existsSync(file)) { res.writeHead(503, { 'Content-Type': 'text/plain' }); return res.end('Plain web bundle is not installed.'); }
        if (file.endsWith('index.html')) isIndex = true;
        const ext = path.extname(file).toLowerCase();
        const headers = {
            'Content-Type': MIME[ext] || 'application/octet-stream',
            'X-Content-Type-Options': 'nosniff',
            'Referrer-Policy': 'same-origin',
            'Cache-Control': isIndex || !sub.startsWith('/assets/') ? 'no-store' : 'public, max-age=31536000, immutable',
        };
        // Same isolation headers the Plain server sends on every response (workers and wasm need them too).
        headers['Cross-Origin-Opener-Policy'] = 'same-origin';
        headers['Cross-Origin-Embedder-Policy'] = 'credentialless';
        headers['Cross-Origin-Resource-Policy'] = 'same-origin';
        if (isIndex) headers['X-Frame-Options'] = 'SAMEORIGIN';
        const st = fs.statSync(file);
        headers['Content-Length'] = st.size;
        res.writeHead(200, headers);
        if (req.method === 'HEAD') return res.end();
        fs.createReadStream(file).pipe(res);
    }

    // ---------------------------------------------------------------- HTTP over the tunnel
    function proxyHttp(req, res, tun, rest) {
        const id = tun.id();
        let finished = false;
        let gotRes = false;
        const stream = {
            kind: 'http',
            onControl(msg) {
                if (msg.t === 'res') {
                    if (gotRes) return tun.violation('second response head');
                    gotRes = true;
                    const headers = {};
                    for (const pair of Array.isArray(msg.headers) ? msg.headers : []) {
                        if (!Array.isArray(pair) || pair.length < 2) continue;
                        const k = String(pair[0]).toLowerCase();
                        if (HOP_RES.has(k)) continue;
                        if (headers[k] !== undefined) headers[k] = [].concat(headers[k], String(pair[1]));
                        else headers[k] = String(pair[1]);
                    }
                    headers['x-mindcore-tunnel'] = '1';
                    try { res.writeHead(Number(msg.status) || 502, headers); } catch { /* ignore */ }
                } else if (msg.t === 'res_end') {
                    done();
                    res.end();
                } else if (msg.t === 'err') {
                    done();
                    if (!res.headersSent) sendJson(res, 502, { success: false, error: String(msg.message || 'Phone request failed') });
                    else res.destroy();
                }
            },
            onBody(payload) {
                if (!res.headersSent) res.writeHead(200);
                const n = payload.length;
                res.write(Buffer.from(payload), () => tun.send({ t: 'ack', id, n }));
            },
            abort(reason) {
                if (finished) return;
                finished = true;
                if (!res.headersSent) sendJson(res, 502, { success: false, error: reason });
                else res.destroy();
            },
        };
        function done() { finished = true; tun.streams.delete(id); }
        tun.streams.set(id, stream);
        tun.send({ t: 'req', id, method: req.method, path: rest, headers: filteredHeaders(req.headers) });
        req.on('data', (chunk) => { tun.lastActive = Date.now(); tun.sendBin(frame(K_REQ_BODY, id, chunk)); });
        req.on('end', () => tun.send({ t: 'req_end', id }));
        res.on('close', () => {
            if (!finished) { finished = true; tun.streams.delete(id); tun.send({ t: 'cancel', id }); }
        });
    }

    function readJsonBody(req, limit = 4096) {
        return new Promise((resolve) => {
            let raw = '';
            req.on('data', (c) => { raw += c; if (raw.length > limit) { raw = ''; req.destroy(); } });
            req.on('end', () => { try { resolve(JSON.parse(raw || '{}')); } catch { resolve(null); } });
            req.on('error', () => resolve(null));
        });
    }

    function accessError(e) {
        const m = String((e && e.message) || e || '');
        if (/widget not found/i.test(m)) return 'This phone runs an older MindCore-Desk app without on-demand access requests. Install the latest MindCore-Desk APK on the phone.';
        if (/not connected|offline|not found|404/i.test(m)) return 'The phone is offline (not connected to the MindCore-Desk gateway).';
        return m || 'Could not reach the phone.';
    }

    // Operator-initiated feature-access requests. GET = which permissions are granted on the phone;
    // POST {permission} = ask the phone's user (visible prompt in the MindCore-Desk chat screen) to allow it.
    async function handleAccess(req, res, parsed, auth) {
        try {
            if (req.method === 'GET') {
                const r = await bridge.executeCdapWidgetCommand(parsed.deviceId, 'access_request', 'status', {}, 12000);
                return sendJson(res, 200, { success: true, ...(r && typeof r === 'object' ? r : {}) });
            }
            if (req.method !== 'POST') return sendJson(res, 405, { success: false, error: 'Method not allowed' });
            const body = await readJsonBody(req);
            const key = body && String(body.permission || '');
            if (!ACCESS_KEYS.has(key)) return sendJson(res, 400, { success: false, error: 'Unknown permission' });
            log(`access request device=${parsed.deviceId} permission=${key} by=${auth.user || '-'}`);
            const r = await bridge.executeCdapWidgetCommand(parsed.deviceId, 'access_request', 'request', { permission: key, by: String(auth.user || 'admin').slice(0, 64) }, 12000);
            return sendJson(res, 200, { success: true, ...(r && typeof r === 'object' ? r : {}) });
        } catch (e) {
            return sendJson(res, 200, { success: false, error: accessError(e) });
        }
    }

    async function handleApi(req, res, parsed) {
        const auth = await authorize(req);
        if (!auth.ok) return denyHttp(req, res, auth.status);
        if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS' && !sameOrigin(req)) {
            return sendJson(res, 403, { success: false, error: 'Cross-origin request blocked' });
        }
        if (parsed.rest.split('?')[0] === '/__mc/status') {
            try {
                const tun = await ensureTunnel(parsed.deviceId, auth.user);
                const hello = await tun.waitHello(5000);
                if (!hello) return sendJson(res, 200, { ok: false, error: 'The phone connected but did not report its web server status.' });
                if (hello.server_state && !/^(STARTED|RUNNING)$/i.test(String(hello.server_state)) && !hello.http_reachable) {
                    return sendJson(res, 200, { ok: false, hello, error: 'The MindCore-Desk web server on the phone is not running. On the phone, open MindCore-Desk and turn on Web console (or allow it to start), then reload this window.' });
                }
                return sendJson(res, 200, { ok: true, device: parsed.deviceId, hello });
            } catch (e) {
                return sendJson(res, 200, { ok: false, error: e.message });
            }
        }
        if (parsed.rest.split('?')[0] === '/__mc/access') return handleAccess(req, res, parsed, auth);
        if (parsed.rest.startsWith('/__mc/')) return sendJson(res, 404, { success: false, error: 'Not found' });
        let tun;
        try { tun = await ensureTunnel(parsed.deviceId, auth.user); } catch (e) {
            return sendJson(res, 502, { success: false, error: e.message });
        }
        proxyHttp(req, res, tun, parsed.rest);
    }

    // ---------------------------------------------------------------- WebSocket over the tunnel
    const browserWss = new WebSocket.Server({ noServer: true, maxPayload: MAX_FRAME, perMessageDeflate: false, handleProtocols: (protocols, request) => (request && request.__mcProto) || false });

    async function handleApiUpgrade(req, socket, head, parsed) {
        const fail = (code, text) => {
            try { socket.write(`HTTP/1.1 ${code} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); } catch { /* ignore */ }
            socket.destroy();
        };
        socket.on('error', () => socket.destroy());
        if (!sameOrigin(req)) return fail(403, 'Forbidden');
        const auth = await authorize(req);
        if (!auth.ok) return fail(auth.status === 403 ? 403 : 401, 'Unauthorized');
        let tun;
        try { tun = await ensureTunnel(parsed.deviceId, auth.user); } catch { return fail(502, 'Bad Gateway'); }
        const id = tun.id();
        let browser = null;
        const queued = [];
        let opened = false;
        const timer = setTimeout(() => { tun.streams.delete(id); tun.send({ t: 'ws_close', id, code: 1001, reason: 'timeout' }); fail(504, 'Gateway Timeout'); }, 15000);
        const stream = {
            kind: 'ws',
            isOpen: () => opened,
            onControl(msg) {
                if (msg.t === 'ws_opened' && !opened) {
                    opened = true;
                    clearTimeout(timer);
                    const proto = msg.protocol ? String(msg.protocol) : '';
                    req.__mcProto = proto;
                    browserWss.handleUpgrade(req, socket, head, (ws) => {
                        browser = ws;
                        queued.splice(0).forEach(([buf, bin]) => ws.send(bin ? buf : buf.toString('utf8'), { binary: bin }));
                        ws.on('message', (data, isBinary) => {
                            tun.lastActive = Date.now();
                            const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
                            tun.sendBin(frame(isBinary ? K_WS_BIN : K_WS_TEXT, id, buf));
                        });
                        ws.on('close', (code, reason) => {
                            if (tun.streams.has(id)) {
                                tun.streams.delete(id);
                                tun.send({ t: 'ws_close', id, code: (code >= 1000 && code < 5000 && code !== 1005 && code !== 1006) ? code : 1000, reason: String(reason || '') });
                            }
                        });
                        ws.on('error', () => { /* close follows */ });
                    });
                } else if (msg.t === 'ws_close' || msg.t === 'err') {
                    clearTimeout(timer);
                    tun.streams.delete(id);
                    if (browser) {
                        const c = Number(msg.code);
                        try { browser.close((c >= 1000 && c < 5000 && c !== 1005 && c !== 1006) ? c : 1011, String(msg.reason || '').slice(0, 120)); } catch { /* ignore */ }
                    } else if (!opened) {
                        fail(502, 'Bad Gateway');
                    }
                }
            },
            onWs(payload, isBinary) {
                const buf = Buffer.from(payload);
                if (browser && browser.readyState === WebSocket.OPEN) browser.send(isBinary ? buf : buf.toString('utf8'), { binary: isBinary });
                else queued.push([buf, isBinary]);
            },
            abort() {
                clearTimeout(timer);
                if (browser) { try { browser.close(1011, 'Phone tunnel closed'); } catch { /* ignore */ } } else fail(502, 'Bad Gateway');
            },
        };
        tun.streams.set(id, stream);
        log(`ws open device=${parsed.deviceId} path=${parsed.rest.split('?')[0]} by=${auth.user || '-'}`);
        tun.send({ t: 'ws_open', id, path: parsed.rest, headers: filteredHeaders({ 'sec-websocket-protocol': req.headers['sec-websocket-protocol'], 'user-agent': req.headers['user-agent'] }) });
    }

    function handleDeviceUpgrade(req, socket, head) {
        let ticket = '';
        try { ticket = new URL(req.url, 'http://x').searchParams.get('ticket') || ''; } catch { /* ignore */ }
        const tk = ticket ? tickets.get(ticket) : null;
        if (!tk || tk.expires < Date.now()) {
            try { socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'); } catch { /* ignore */ }
            socket.destroy();
            return;
        }
        tickets.delete(ticket);
        deviceWss.handleUpgrade(req, socket, head, (ws) => {
            const old = tunnels.get(tk.deviceId);
            if (old && old.ws !== ws) { try { old.ws.close(1000, 'replaced'); } catch { /* ignore */ } }
            const tun = new Tunnel(tk.deviceId, ws, tk.user);
            tunnels.set(tk.deviceId, tun);
            log(`tunnel open device=${tk.deviceId} from=${req.socket.remoteAddress}`);
            tk.resolve(tun);
        });
    }

    return {
        handleRequest(req, res) {
            const url = String(req.url || '/');
            const p = url.split('?')[0];
            const isUi = p === '/mindcore-desk-web' || p.startsWith('/mindcore-desk-web/');
            const isIcon = p.startsWith('/ficons/');
            const api = p.startsWith('/plainweb-api/') ? parseApiPath(url) : null;
            if (!isUi && !isIcon && !api && !p.startsWith('/plainweb-api/') && p !== '/plainweb-tunnel') return false;
            if (p === '/plainweb-tunnel' || !isAdminHost(req) || (p.startsWith('/plainweb-api/') && !api)) {
                res.writeHead(404, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
                res.end('Not Found');
                return true;
            }
            if (api) { handleApi(req, res, api).catch((e) => sendJson(res, 500, { success: false, error: e.message })); return true; }
            if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return true; }
            authorize(req).then((auth) => {
                if (!auth.ok) return denyHttp(req, res, auth.status);
                if (p === '/mindcore-desk-web') { res.writeHead(302, { Location: '/mindcore-desk-web/' + (url.includes('?') ? url.slice(url.indexOf('?')) : '') }); return res.end(); }
                serveStatic(req, res, isIcon ? url : url.slice('/mindcore-desk-web'.length));
            }).catch(() => denyHttp(req, res, 503));
            return true;
        },
        handleUpgrade(req, socket, head) {
            const p = String(req.url || '/').split('?')[0];
            if (p === '/plainweb-tunnel') { handleDeviceUpgrade(req, socket, head); return true; }
            if (!p.startsWith('/plainweb-api/')) return false;
            const parsed = isAdminHost(req) ? parseApiPath(String(req.url || '/')) : null;
            if (!parsed) {
                try { socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'); } catch { /* ignore */ }
                socket.destroy();
                return true;
            }
            handleApiUpgrade(req, socket, head, parsed).catch(() => socket.destroy());
            return true;
        },
        stats() { return { tunnels: [...tunnels.keys()], pending: [...pending.keys()] }; },
    };
}

module.exports = { createPlainWebTunnel };
