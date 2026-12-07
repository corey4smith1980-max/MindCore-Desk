/* eslint-disable */
'use strict';

/**
 * Agent Updates — admin web panel + API for publishing / pushing app builds.
 *
 *  - Android: /opt/mindconnect-desk-live/downloads/latest.json (+ the APKs next to it)
 *  - iOS: /opt/mindconnect-desk-live/downloads/ios/latest.json (slot only; nothing is
 *    published or faked until an iOS build exists)
 *
 * Admin-only (session + requireAdmin; CSRF is enforced globally in server.js).
 * The CI token path (X-Publish-Token) is kept for POST /publish and /sync-github.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const https = require('https');
const express = require('express');
const router = express.Router();
const { readApkManifest } = require('./apk-manifest.cjs');

const DOWNLOADS_DIR = process.env.MINDCORE_DOWNLOADS_DIR
    || '/opt/mindconnect-desk-live/downloads';
const PUBLIC_BASE = process.env.MINDCORE_PUBLIC_BASE || 'https://mindcore.network';
const GITHUB_REPO = process.env.MINDCORE_APK_GITHUB_REPO || 'corey4smith1980-max/MindConnect-Client';
const TOKEN_FILE = process.env.MINDCORE_PUBLISH_TOKEN_FILE
    || '/opt/mindconnect-desk-live/runtime-data/agent-update-token';
const SETTINGS_FILE = process.env.MINDCORE_AGENT_UPDATE_SETTINGS
    || '/opt/mindconnect-desk-live/runtime-data/agent-update-settings.json';
const MAX_APK_BYTES = 600 * 1024 * 1024;
const APK_NAME_RE = /^MindCore-Desk-[A-Za-z0-9._+-]+\.apk$/;
const UPLOAD_TMP = '.uploads-tmp';

function hostAllowed(host) {
    host = String(host || '').toLowerCase();
    return host === 'github.com' || host === 'api.github.com' || host === 'mindcore.network'
        || host.endsWith('.githubusercontent.com');
}

function downloadsDir() {
    fs.mkdirSync(DOWNLOADS_DIR, { recursive: true });
    return DOWNLOADS_DIR;
}
function manifestPath() { return path.join(downloadsDir(), 'latest.json'); }
function iosManifestPath() { return path.join(downloadsDir(), 'ios', 'latest.json'); }

function readJsonFile(p) {
    try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { return null; }
}
function readManifest() { return readJsonFile(manifestPath()); }

/** Atomic write: temp file in the same directory, fsync, rename. */
function writeManifest(manifest) {
    const dir = downloadsDir();
    const tmp = path.join(dir, `.latest.json.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`);
    const fd = fs.openSync(tmp, 'w', 0o644);
    try {
        fs.writeSync(fd, JSON.stringify(manifest, null, 2) + '\n');
        fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, path.join(dir, 'latest.json'));
    return manifest;
}

/** Synchronous read-modify-write so concurrent requests can't interleave. */
function mutateManifest(fn) {
    const current = readManifest();
    if (!current) throw new Error('no_manifest');
    const next = fn({ ...current });
    return writeManifest(next);
}

function settings() {
    const s = readJsonFile(SETTINGS_FILE) || {};
    return { autoSync: s.autoSync !== false };
}
function saveSettings(s) {
    fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
    const tmp = SETTINGS_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(s, null, 2) + '\n');
    fs.renameSync(tmp, SETTINGS_FILE);
}

function publishToken() {
    if (process.env.MINDCORE_PUBLISH_TOKEN) return String(process.env.MINDCORE_PUBLISH_TOKEN);
    try { return fs.readFileSync(TOKEN_FILE, 'utf8').trim(); } catch (_) { return ''; }
}
function tokenOk(req) {
    const expected = publishToken();
    if (!expected) return false;
    const got = req.get('x-publish-token') || req.get('authorization')?.replace(/^Bearer\s+/i, '') || '';
    if (!got || got.length !== expected.length) return false;
    try { return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(expected)); } catch (_) { return false; }
}

function loadAuth() {
    const candidates = [
        path.join(process.cwd(), 'middleware/auth'),
        '/opt/mindconnect-desk-live/MindConnect-Desk/web-nodejs/middleware/auth',
    ];
    for (const c of candidates) { try { return require(c); } catch (_) {} }
    return {};
}
function loadDb() {
    const candidates = [
        path.join(process.cwd(), 'services/database'),
        '/opt/mindconnect-desk-live/MindConnect-Desk/web-nodejs/services/database',
    ];
    for (const c of candidates) { try { return require(c); } catch (_) {} }
    return null;
}
const auth = loadAuth();
const denyAll = (code) => (req, res) => res.status(code).json({ success: false, error: code === 401 ? 'auth_required' : 'admin_required' });
const requireAuth = typeof auth.requireAuth === 'function' ? auth.requireAuth : denyAll(401);
const requireAdmin = typeof auth.requireAdmin === 'function' ? auth.requireAdmin : denyAll(403);
const adminOnly = [requireAuth, requireAdmin];

function requireAdminOrToken(req, res, next) {
    if (tokenOk(req)) { req.viaPublishToken = true; return next(); }
    return requireAuth(req, res, () => requireAdmin(req, res, next));
}

/** Audit: DB audit log (panel "Activity") plus a journal line. Never throws. */
async function audit(req, action, details) {
    const who = req.viaPublishToken ? 'ci-token' : (req.session?.user?.username || req.session?.userId || 'unknown');
    console.log(`[AUDIT] agent_update action=${action} by=${who} ip=${req.ip} ${details}`);
    try {
        const db = loadDb();
        if (db && typeof db.logAction === 'function') {
            await db.logAction(req.session?.userId || null, action, details, req.ip);
        }
    } catch (e) { console.error('[agent-updates] audit write failed:', e.message); }
}

/* ---------------- HTTP helpers (streaming, host-restricted) ---------------- */

function getStream(url, redirects = 0) {
    return new Promise((resolve, reject) => {
        if (redirects > 5) return reject(new Error('too many redirects'));
        let parsed;
        try { parsed = new URL(url); } catch (e) { return reject(e); }
        if (parsed.protocol !== 'https:' || !hostAllowed(parsed.hostname)) {
            return reject(new Error('download host not allowed: ' + parsed.hostname));
        }
        const req = https.get(url, { headers: { 'User-Agent': 'MindCore-Desk-AgentUpdates', Accept: '*/*' } }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                res.resume();
                return getStream(new URL(res.headers.location, url).toString(), redirects + 1).then(resolve, reject);
            }
            if (res.statusCode < 200 || res.statusCode >= 300) {
                res.resume();
                return reject(new Error('HTTP ' + res.statusCode + ' for ' + parsed.hostname));
            }
            resolve(res);
        });
        req.on('error', reject);
        req.setTimeout(60000, () => req.destroy(new Error('timeout')));
    });
}

async function fetchJson(url) {
    const res = await getStream(url);
    const chunks = []; let n = 0;
    for await (const c of res) { n += c.length; if (n > 2 * 1024 * 1024) throw new Error('response too large'); chunks.push(c); }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

/** Streams url -> dest, returns { sha256, size }. */
async function downloadToFile(url, dest) {
    const res = await getStream(url);
    const hash = crypto.createHash('sha256');
    let size = 0;
    const out = fs.createWriteStream(dest, { mode: 0o644 });
    await new Promise((resolve, reject) => {
        res.on('data', (c) => {
            size += c.length;
            if (size > MAX_APK_BYTES) { res.destroy(new Error('APK exceeds size limit')); return; }
            hash.update(c);
        });
        res.on('error', (e) => { out.destroy(); reject(e); });
        out.on('error', reject);
        out.on('finish', resolve);
        res.pipe(out);
    });
    return { sha256: hash.digest('hex'), size };
}

function sha256File(file) {
    return new Promise((resolve, reject) => {
        const h = crypto.createHash('sha256'); let size = 0;
        const s = fs.createReadStream(file);
        s.on('data', (c) => { size += c.length; h.update(c); });
        s.on('error', reject);
        s.on('end', () => resolve({ sha256: h.digest('hex'), size }));
    });
}

function portalUrl(filename) {
    return `${PUBLIC_BASE.replace(/\/$/, '')}/downloads/${encodeURIComponent(filename)}`;
}

function cleanName(name) {
    return String(name || '').replace(/[^A-Za-z0-9._+-]/g, '');
}
/** File name that is safe to join onto the downloads dir (portal APK naming only). */
function safeFile(name) {
    return APK_NAME_RE.test(String(name || '')) ? String(name) : '__invalid__.apk';
}

/* ---------------- publish core ---------------- */

class PublishError extends Error {
    constructor(status, code, message, extra) { super(message || code); this.status = status; this.code = code; this.extra = extra || {}; }
}

let busy = false;
async function exclusive(fn) {
    if (busy) throw new PublishError(409, 'busy', 'Another publish is already running; try again in a moment.');
    busy = true;
    try { return await fn(); } finally { busy = false; }
}

/**
 * Validate a staged APK (already on disk at tmpPath), move it into downloads and
 * rewrite latest.json. Preserves the manifest schema; a new build starts with no
 * push state (pushId/pushedAt/mandatory belong to the previous build).
 */
async function installStagedApk({ tmpPath, wantedName, sha256, size, versionName, versionCode, changelog, publishedAt, confirmDowngrade, expectedSha }) {
    let apk;
    try { apk = await readApkManifest(tmpPath); } catch (e) { throw new PublishError(422, 'bad_apk', e.message); }
    if (expectedSha && expectedSha !== sha256) {
        throw new PublishError(422, 'sha_mismatch', 'Downloaded APK does not match the sha256 published with the release.');
    }
    const warnings = [];
    if (versionCode && Number(versionCode) !== apk.versionCode) {
        warnings.push(`release latest.json says versionCode ${versionCode} but the APK itself is ${apk.versionCode}; using the APK value`);
    }
    const code = apk.versionCode;
    const name = versionName || apk.versionName;

    const current = readManifest();
    // Never swap in a different app: updates must install over the existing package.
    if (current && current.filename) {
        try {
            const cur = await readApkManifest(path.join(downloadsDir(), safeFile(current.filename)));
            if (cur.packageName && apk.packageName && cur.packageName !== apk.packageName) {
                throw new PublishError(422, 'package_mismatch', `APK package ${apk.packageName} differs from the published package ${cur.packageName}.`);
            }
        } catch (e) { if (e instanceof PublishError) throw e; }
    }
    if (current && Number(current.versionCode) > code && !confirmDowngrade) {
        throw new PublishError(409, 'downgrade', `versionCode ${code} is lower than the published ${current.versionCode}. Confirm the downgrade to continue.`, {
            currentVersionCode: Number(current.versionCode), newVersionCode: code,
        });
    }

    let finalName = APK_NAME_RE.test(wantedName || '') ? wantedName : `MindCore-Desk-${cleanName(name) || code}-arm64-v8a-debug.apk`;
    const dir = downloadsDir();
    let dest = path.join(dir, finalName);
    if (fs.existsSync(dest)) {
        const existing = await sha256File(dest);
        if (existing.sha256 !== sha256) {
            // Different bytes under the same name: never overwrite a file clients may have cached/verified.
            finalName = finalName.replace(/\.apk$/i, `-r${code}-${sha256.slice(0, 8)}.apk`);
            dest = path.join(dir, finalName);
        }
    }
    fs.chmodSync(tmpPath, 0o644);
    fs.renameSync(tmpPath, dest);

    const manifest = {
        versionCode: code,
        versionName: String(name || ''),
        apkUrl: portalUrl(finalName),
        sha256,
        changelog: String(changelog || `MindCore-Desk ${name}`),
        size,
        publishedAt: publishedAt || new Date().toISOString(),
        filename: finalName,
    };
    writeManifest(manifest);
    return { manifest, warnings, previous: current ? { versionCode: current.versionCode, versionName: current.versionName } : null };
}

/* ---------------- GitHub releases ---------------- */

const releaseCache = { at: 0, data: null };
const metaCache = new Map();

function pickApkAsset(rel) {
    const assets = rel.assets || [];
    return assets.find((a) => /^MindCore-Desk-.*-arm64-v8a-debug\.apk$/i.test(a.name))
        || assets.find((a) => APK_NAME_RE.test(a.name));
}

async function releaseMeta(rel) {
    const asset = (rel.assets || []).find((a) => a.name === 'latest.json');
    if (!asset) return null;
    const key = asset.id || asset.browser_download_url;
    if (metaCache.has(key)) return metaCache.get(key);
    try {
        const meta = await fetchJson(asset.browser_download_url);
        metaCache.set(key, meta);
        return meta;
    } catch (_) { return null; }
}

async function listReleases(force) {
    if (!force && releaseCache.data && Date.now() - releaseCache.at < 60000) return releaseCache.data;
    const raw = await fetchJson(`https://api.github.com/repos/${GITHUB_REPO}/releases?per_page=12`);
    const out = [];
    for (const rel of Array.isArray(raw) ? raw : []) {
        if (rel.draft) continue;
        const apk = pickApkAsset(rel);
        if (!apk) continue;
        const meta = await releaseMeta(rel);
        out.push({
            tag: rel.tag_name,
            name: rel.name || rel.tag_name,
            prerelease: !!rel.prerelease,
            publishedAt: rel.published_at,
            htmlUrl: rel.html_url,
            apkName: apk.name,
            apkSize: apk.size,
            versionName: meta?.versionName || String(rel.tag_name || '').replace(/^mindcore-desk-v?/i, '').replace(/-r\d+$/, ''),
            versionCode: meta && Number(meta.versionCode) ? Number(meta.versionCode) : null,
            changelog: meta?.changelog || '',
        });
    }
    releaseCache.at = Date.now(); releaseCache.data = out;
    return out;
}

async function publishFromRelease(tag, { confirmDowngrade } = {}) {
    if (!/^[A-Za-z0-9._+-]{1,120}$/.test(String(tag || ''))) throw new PublishError(400, 'bad_tag', 'Invalid release tag.');
    return exclusive(async () => {
        let rel;
        try { rel = await fetchJson(`https://api.github.com/repos/${GITHUB_REPO}/releases/tags/${encodeURIComponent(tag)}`); }
        catch (e) { throw new PublishError(502, 'github_error', 'GitHub release lookup failed: ' + e.message); }
        if (rel.draft) throw new PublishError(400, 'draft', 'Draft releases cannot be published.');
        const apkAsset = pickApkAsset(rel);
        if (!apkAsset) throw new PublishError(404, 'no_apk', 'Release has no MindCore-Desk-*-arm64-v8a-debug.apk asset.');
        const meta = await releaseMeta(rel);
        const tmp = path.join(downloadsDir(), `.${crypto.randomBytes(6).toString('hex')}.apk.part`);
        try {
            let dl;
            try { dl = await downloadToFile(apkAsset.browser_download_url, tmp); }
            catch (e) { throw new PublishError(502, 'download_failed', 'APK download failed: ' + e.message); }
            return await installStagedApk({
                tmpPath: tmp, wantedName: apkAsset.name, sha256: dl.sha256, size: dl.size,
                versionName: meta?.versionName || String(rel.tag_name || '').replace(/^mindcore-desk-v?/i, '').replace(/-r\d+$/, ''),
                versionCode: meta?.versionCode, changelog: meta?.changelog || rel.body || rel.name,
                publishedAt: meta?.publishedAt || rel.published_at, confirmDowngrade,
                expectedSha: meta?.sha256 ? String(meta.sha256).toLowerCase() : null,
            });
        } finally { try { fs.unlinkSync(tmp); } catch (_) {} }
    });
}

/* Background sync: only ever moves forward (higher versionCode), and can be switched off. */
let lastSync = { at: null, result: null };
async function autoSync() {
    if (!settings().autoSync || busy) return;
    try {
        const current = readManifest();
        const releases = await listReleases(true);
        const best = releases.filter((r) => !r.prerelease && r.versionCode).sort((a, b) => b.versionCode - a.versionCode)[0];
        if (!best || (current && best.versionCode <= Number(current.versionCode))) {
            lastSync = { at: new Date().toISOString(), result: 'up_to_date' };
            return;
        }
        const r = await publishFromRelease(best.tag, { confirmDowngrade: false });
        lastSync = { at: new Date().toISOString(), result: `published ${r.manifest.versionName}/${r.manifest.versionCode}` };
        console.log(`[AUDIT] agent_update action=agent_update_autosync by=system ${lastSync.result}`);
        try { const db = loadDb(); if (db?.logAction) await db.logAction(null, 'agent_update_autosync', `Auto-published ${r.manifest.versionName} (${r.manifest.versionCode}) from GitHub`, '127.0.0.1'); } catch (_) {}
    } catch (err) {
        lastSync = { at: new Date().toISOString(), result: 'error: ' + err.message };
        console.error('[agent-updates] GitHub sync failed:', err.message);
    }
}

/* ---------------- routes ---------------- */

function sendErr(res, err) {
    if (err instanceof PublishError) return res.status(err.status).json({ success: false, error: err.code, message: err.message, ...err.extra });
    console.error('[agent-updates]', err);
    return res.status(500).json({ success: false, error: 'internal_error', message: err.message });
}

// Public manifest (the static downloads handler normally answers first; this is a fallback)
router.get('/downloads/latest.json', (req, res) => {
    const manifest = readManifest();
    if (!manifest) return res.status(404).json({ success: false, error: 'no_manifest' });
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.json(manifest);
});
router.get('/api/agent-updates/latest', (req, res) => {
    const manifest = readManifest();
    if (!manifest) return res.status(404).json({ success: false, error: 'no_manifest' });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, manifest });
});

router.get('/api/agent-updates/status', adminOnly, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const manifest = readManifest();
    let fileOk = null;
    if (manifest && manifest.filename) {
        try { fileOk = fs.statSync(path.join(downloadsDir(), safeFile(manifest.filename))).size === Number(manifest.size); } catch (_) { fileOk = false; }
    }
    let files = [];
    try {
        files = fs.readdirSync(downloadsDir())
            .filter((n) => APK_NAME_RE.test(n))
            .map((n) => {
                const st = fs.statSync(path.join(downloadsDir(), n));
                return { name: n, size: st.size, mtime: st.mtime.toISOString(), url: portalUrl(n), current: !!manifest && manifest.filename === n };
            })
            .sort((a, b) => String(b.mtime).localeCompare(String(a.mtime)));
    } catch (_) {}
    const iosRaw = readJsonFile(iosManifestPath());
    res.json({
        success: true,
        publicBase: PUBLIC_BASE,
        repo: GITHUB_REPO,
        android: { manifest, fileOk, manifestUrl: `${PUBLIC_BASE}/downloads/latest.json` },
        ios: iosRaw ? { available: true, manifest: iosRaw } : { available: false, manifestUrl: `${PUBLIC_BASE}/downloads/ios/latest.json` },
        files,
        autoSync: settings().autoSync,
        lastSync,
    });
});

router.get('/api/agent-updates/releases', adminOnly, async (req, res) => {
    try {
        const releases = await listReleases(req.query.refresh === '1');
        const cur = readManifest();
        res.json({ success: true, repo: GITHUB_REPO, releases: releases.map((r) => ({ ...r, current: !!cur && r.versionCode === Number(cur.versionCode) && r.apkName === cur.filename })) });
    } catch (err) { res.status(502).json({ success: false, error: 'github_error', message: err.message }); }
});

router.get('/api/agent-updates/audit', adminOnly, async (req, res) => {
    try {
        const db = loadDb();
        const rows = (await db.getAuditLogs(500)) || [];
        const list = rows.filter((r) => String(r.action || '').startsWith('agent_update')).slice(0, 25);
        res.json({ success: true, entries: list });
    } catch (err) { res.json({ success: true, entries: [] }); }
});

router.post('/api/agent-updates/autosync', adminOnly, async (req, res) => {
    const enabled = req.body && req.body.enabled === true;
    saveSettings({ autoSync: enabled });
    await audit(req, 'agent_update_autosync_setting', `Automatic publishing of new GitHub releases ${enabled ? 'enabled' : 'disabled'}`);
    res.json({ success: true, autoSync: enabled });
});

// Publish a GitHub release (admin session) — body: { tag, confirmDowngrade }
router.post('/api/agent-updates/publish-release', adminOnly, async (req, res) => {
    const tag = String(req.body?.tag || '');
    try {
        const r = await publishFromRelease(tag, { confirmDowngrade: req.body?.confirmDowngrade === true });
        await audit(req, 'agent_update_publish', `Published ${r.manifest.versionName} (${r.manifest.versionCode}) from GitHub release ${tag}; sha256=${r.manifest.sha256.slice(0, 16)}…${r.previous ? `; previous ${r.previous.versionName} (${r.previous.versionCode})` : ''}`);
        res.json({ success: true, ...r });
    } catch (err) { sendErr(res, err); }
});

// Legacy / CI: publish by URL (token or admin). Hosts are restricted to GitHub + this portal.
router.post('/api/agent-updates/publish', requireAdminOrToken, async (req, res) => {
    const body = req.body || {};
    const apkUrl = String(body.apkUrl || body.url || '');
    if (!apkUrl) return res.status(400).json({ success: false, error: 'apkUrl required' });
    try {
        const r = await exclusive(async () => {
            const tmp = path.join(downloadsDir(), `.${crypto.randomBytes(6).toString('hex')}.apk.part`);
            try {
                let dl;
                try { dl = await downloadToFile(apkUrl, tmp); } catch (e) { throw new PublishError(502, 'download_failed', e.message); }
                return await installStagedApk({
                    tmpPath: tmp, wantedName: String(body.filename || path.basename(new URL(apkUrl).pathname)),
                    sha256: dl.sha256, size: dl.size, versionName: body.versionName, versionCode: body.versionCode,
                    changelog: body.changelog, publishedAt: body.publishedAt, confirmDowngrade: body.confirmDowngrade === true,
                    expectedSha: body.sha256 ? String(body.sha256).toLowerCase() : null,
                });
            } finally { try { fs.unlinkSync(tmp); } catch (_) {} }
        });
        await audit(req, 'agent_update_publish', `Published ${r.manifest.versionName} (${r.manifest.versionCode}) from URL host ${new URL(apkUrl).hostname}`);
        res.json({ success: true, ...r });
    } catch (err) { sendErr(res, err); }
});

router.post('/api/agent-updates/sync-github', requireAdminOrToken, async (req, res) => {
    try {
        const current = readManifest();
        const releases = await listReleases(true);
        const best = releases.filter((r) => !r.prerelease && r.versionCode).sort((a, b) => b.versionCode - a.versionCode)[0];
        if (!best) return res.json({ success: true, synced: false, reason: 'no_releases', manifest: current });
        if (current && best.versionCode <= Number(current.versionCode)) return res.json({ success: true, synced: false, reason: 'already_current', manifest: current });
        const r = await publishFromRelease(best.tag, {});
        await audit(req, 'agent_update_publish', `Synced ${r.manifest.versionName} (${r.manifest.versionCode}) from GitHub release ${best.tag}`);
        res.json({ success: true, synced: true, ...r });
    } catch (err) { sendErr(res, err); }
});

// Upload an APK (admin session only). multipart/form-data: apk (file), changelog?, confirmDowngrade?
let multer = null;
try { multer = require('/opt/mindconnect-desk-live/MindConnect-Desk/web-nodejs/node_modules/multer'); } catch (_) {}
router.post('/api/agent-updates/upload', adminOnly, (req, res, next) => {
    if (!multer) return res.status(501).json({ success: false, error: 'upload_unavailable' });
    const dir = path.join(downloadsDir(), UPLOAD_TMP);
    fs.mkdirSync(dir, { recursive: true });
    const up = multer({
        storage: multer.diskStorage({
            destination: dir,
            filename: (r, f, cb) => cb(null, crypto.randomBytes(8).toString('hex') + '.apk.part'),
        }),
        limits: { fileSize: MAX_APK_BYTES, files: 1, fields: 8 },
    }).single('apk');
    up(req, res, (err) => {
        if (err) return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ success: false, error: 'upload_failed', message: err.message });
        next();
    });
}, async (req, res) => {
    const file = req.file;
    if (!file) return res.status(400).json({ success: false, error: 'no_file', message: 'Choose an .apk file.' });
    try {
        if (!/\.apk$/i.test(file.originalname || '')) throw new PublishError(400, 'not_apk', 'File must be an .apk.');
        const r = await exclusive(async () => {
            const { sha256, size } = await sha256File(file.path);
            return installStagedApk({
                tmpPath: file.path, wantedName: cleanName(path.basename(file.originalname)), sha256, size,
                changelog: String(req.body?.changelog || '').slice(0, 2000) || null,
                confirmDowngrade: String(req.body?.confirmDowngrade) === 'true',
            });
        });
        await audit(req, 'agent_update_publish', `Published ${r.manifest.versionName} (${r.manifest.versionCode}) from uploaded APK ${r.manifest.filename}; sha256=${r.manifest.sha256.slice(0, 16)}…`);
        res.json({ success: true, ...r });
    } catch (err) { sendErr(res, err); }
    finally { try { fs.unlinkSync(file.path); } catch (_) {} }
});

// Push the published build to all devices: stamp pushId/pushedAt/mandatory atomically,
// then (best effort) nudge currently-online CDAP devices so they don't wait for their next poll.
router.post('/api/agent-updates/push', adminOnly, async (req, res) => {
    if (req.body?.confirm !== true) return res.status(400).json({ success: false, error: 'confirm_required', message: 'Pass confirm:true to push to all devices.' });
    const before = readManifest();
    if (!before || !before.versionCode || !before.apkUrl) return res.status(404).json({ success: false, error: 'no_manifest' });
    try {
        const st = fs.statSync(path.join(downloadsDir(), safeFile(before.filename)));
        if (st.size !== Number(before.size)) throw new Error('size mismatch');
    } catch (_) {
        return res.status(409).json({ success: false, error: 'apk_missing', message: 'The published APK file is missing or does not match latest.json. Publish a build first.' });
    }
    const pushId = crypto.randomUUID();
    const pushedAt = new Date().toISOString();
    let stamped;
    try {
        stamped = mutateManifest((m) => ({ ...m, pushId, pushedAt, mandatory: true }));
    } catch (err) { return sendErr(res, err); }

    let pushed = 0; const failed = []; let online = null;
    try {
        const bridge = require('./mindcore-desk-bridge-service.cjs');
        const list = await bridge.getEnrolledDevices();
        const targets = [...new Set((list || [])
            .filter((d) => d.cdapOnline || String(d.platform || '').toLowerCase() === 'android' || String(d.id || '').startsWith('MESCROW'))
            .map((d) => d.id).filter(Boolean))];
        online = targets.length;
        await Promise.all(targets.map(async (id) => {
            try {
                await Promise.race([
                    bridge.executeCdapWidgetCommand(id, 'app_update', 'install_update', {
                        versionCode: stamped.versionCode, versionName: stamped.versionName, apkUrl: stamped.apkUrl, pushId,
                    }),
                    new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 8000)),
                ]);
                pushed += 1;
            } catch (err) { failed.push({ id, error: err.message }); }
        }));
    } catch (err) { console.error('[agent-updates] live nudge unavailable:', err.message); }

    await audit(req, 'agent_update_push', `Pushed ${stamped.versionName} (${stamped.versionCode}) to all devices; pushId=${pushId}; live nudge ${pushed}/${online == null ? 'n/a' : online}`);
    res.json({ success: true, manifest: stamped, pushId, pushedAt, liveNudged: pushed, liveTargets: online, failed });
});

router.get('/agent-updates', adminOnly, (req, res) => {
    res.render('agent-updates', { title: 'Agent Updates', currentPage: 'settings' });
});
router.get('/app-updates', adminOnly, (req, res) => res.redirect(302, '/agent-updates'));

// Cleanup stale staging files from interrupted uploads/downloads, then start the forward-only sync.
try {
    const dir = downloadsDir();
    for (const n of fs.readdirSync(dir)) if (/^\..*\.(apk\.part|tmp)$/.test(n)) { try { fs.unlinkSync(path.join(dir, n)); } catch (_) {} }
    const up = path.join(dir, UPLOAD_TMP);
    if (fs.existsSync(up)) for (const n of fs.readdirSync(up)) { try { fs.unlinkSync(path.join(up, n)); } catch (_) {} }
} catch (_) {}
const intervalMs = Number(process.env.MINDCORE_APK_SYNC_INTERVAL_MS || 5 * 60 * 1000);
setTimeout(() => { autoSync(); }, 20_000);
setInterval(() => { autoSync(); }, intervalMs).unref?.();

module.exports = router;
