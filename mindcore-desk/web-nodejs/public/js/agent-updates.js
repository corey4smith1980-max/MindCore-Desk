/* Agent Updates admin page */
(function () {
    'use strict';
    var root = document.getElementById('au-root');
    if (!root) return;
    var csrf = (window.MindCore-Desk && window.MindCore-Desk.csrfToken) || '';
    var state = { status: null, releases: [] };

    function $(id) { return document.getElementById(id); }
    function el(tag, attrs, text) {
        var n = document.createElement(tag);
        if (attrs) Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
        if (text != null) n.textContent = text;
        return n;
    }
    function fmtSize(b) { b = Number(b); return b ? (b / 1048576).toFixed(1) + ' MB' : '—'; }
    function fmtDate(s) {
        if (!s) return '—';
        var d = new Date(s);
        return isNaN(d) ? String(s) : d.toLocaleString() + ' (' + new Date(s).toISOString().replace('.000', '') + ')';
    }
    function banner(msg, kind) {
        var b = $('au-banner');
        b.textContent = msg || '';
        b.className = 'au-banner' + (kind ? ' ' + kind : '');
        b.hidden = !msg;
        if (msg) b.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    function api(method, url, body, isForm) {
        var headers = { 'Accept': 'application/json', 'X-CSRF-Token': csrf };
        var opts = { method: method, credentials: 'same-origin', headers: headers };
        if (body !== undefined) {
            if (isForm) opts.body = body;
            else { headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
        }
        return fetch(url, opts).then(function (r) {
            return r.json().catch(function () { return { success: false, error: 'bad_response', message: 'HTTP ' + r.status }; })
                .then(function (j) { j._status = r.status; return j; });
        });
    }
    function kv(container, rows) {
        container.textContent = '';
        container.className = 'au-kv';
        rows.forEach(function (r) {
            container.appendChild(el('div', { 'class': 'k' }, r[0]));
            var v = el('div', { 'class': 'v' });
            if (r[2]) v.appendChild(el('code', null, r[1])); else v.textContent = r[1];
            container.appendChild(v);
        });
    }

    function renderCurrent() {
        var s = state.status, c = $('au-current');
        var m = s && s.android && s.android.manifest;
        if (!m) { c.className = ''; c.textContent = 'No latest.json published yet. Publish a build below.'; $('au-push').disabled = true; return; }
        $('au-push').disabled = false;
        var rows = [
            ['versionName', String(m.versionName || '—')],
            ['versionCode', String(m.versionCode)],
            ['File', String(m.filename || '—')],
            ['Size', fmtSize(m.size) + (m.size ? ' (' + m.size + ' bytes)' : '')],
            ['sha256', String(m.sha256 || '—'), true],
            ['Published', fmtDate(m.publishedAt)],
            ['Download', String(m.apkUrl || '—')],
            ['Last push', m.pushId ? fmtDate(m.pushedAt) + ' — ' + (m.mandatory ? 'mandatory' : 'optional') : 'Not pushed yet'],
        ];
        if (m.pushId) rows.push(['pushId', String(m.pushId), true]);
        if (s.android.fileOk === false) rows.push(['Warning', 'The APK file on the server is missing or its size does not match latest.json.']);
        kv(c, rows);
        if (m.changelog) { c.appendChild(el('div', { 'class': 'k' }, 'Changelog')); c.appendChild(el('div', { 'class': 'v' }, m.changelog)); }
        $('au-android-url').textContent = s.android.manifestUrl;
        if (s.android.fileOk === false) $('au-push').disabled = true;
    }

    function renderPlatforms() {
        var s = state.status;
        var ios = $('au-ios');
        var detail = $('au-ios-detail');
        if (s.ios && s.ios.available && s.ios.manifest) {
            var im = s.ios.manifest;
            ios.querySelector('.au-pill').className = 'au-pill au-pill-ok';
            ios.querySelector('.au-pill').textContent = 'published';
            detail.textContent = 'Version ' + (im.versionName || '?') + ' (' + (im.versionCode || im.buildNumber || '?') + ') — publishing from this page is not available for iOS yet.';
        } else {
            detail.textContent = 'Slot reserved for ' + (s.ios && s.ios.manifestUrl ? s.ios.manifestUrl : '/downloads/ios/latest.json') + '. Nothing is published for iOS.';
        }
        $('au-autosync').checked = !!s.autoSync;
        var ls = s.lastSync;
        $('au-lastsync').textContent = ls && ls.at ? 'Last GitHub check: ' + fmtDate(ls.at) + ' — ' + ls.result : '';
    }

    function renderReleases() {
        var tb = $('au-releases');
        tb.textContent = '';
        var m = state.status && state.status.android && state.status.android.manifest;
        if (!state.releases.length) { var tr0 = el('tr'); var td0 = el('td', { colspan: '6' }, 'No releases with an arm64 APK found.'); tr0.appendChild(td0); tb.appendChild(tr0); return; }
        state.releases.forEach(function (r) {
            var tr = el('tr');
            var t = el('td'); t.appendChild(el('a', { href: r.htmlUrl, target: '_blank', rel: 'noopener' }, r.tag));
            if (r.prerelease) t.appendChild(el('span', { 'class': 'au-pill au-pill-warn' }, 'pre-release'));
            tr.appendChild(t);
            tr.appendChild(el('td', null, r.versionName || '—'));
            tr.appendChild(el('td', null, r.versionCode != null ? String(r.versionCode) : '?'));
            tr.appendChild(el('td', null, fmtSize(r.apkSize)));
            tr.appendChild(el('td', null, r.publishedAt ? new Date(r.publishedAt).toLocaleString() : '—'));
            var act = el('td');
            if (r.current) act.appendChild(el('span', { 'class': 'au-pill au-pill-ok' }, 'published'));
            else {
                var isDown = m && r.versionCode != null && r.versionCode < Number(m.versionCode);
                var b = el('button', { type: 'button', 'class': 'btn btn-sm btn-secondary' }, isDown ? 'Publish (downgrade)' : 'Publish');
                b.addEventListener('click', function () { publishRelease(r, isDown, b); });
                act.appendChild(b);
            }
            tr.appendChild(act);
            tb.appendChild(tr);
        });
    }

    function renderAudit(entries) {
        var ul = $('au-audit'); ul.textContent = '';
        if (!entries.length) { ul.appendChild(el('li', null, 'No update activity recorded yet.')); return; }
        entries.forEach(function (e) {
            var li = el('li');
            li.appendChild(el('span', { 'class': 't' }, e.created_at || e.timestamp || ''));
            li.appendChild(document.createTextNode((e.details || e.action || '')));
            ul.appendChild(li);
        });
    }

    function loadStatus() {
        return api('GET', '/api/agent-updates/status').then(function (j) {
            if (!j.success) { banner('Could not load status: ' + (j.message || j.error), 'err'); return; }
            state.status = j; renderCurrent(); renderPlatforms(); renderReleases();
        });
    }
    function loadReleases(force) {
        $('au-releases').innerHTML = '<tr><td colspan="6">Loading…</td></tr>';
        return api('GET', '/api/agent-updates/releases' + (force ? '?refresh=1' : '')).then(function (j) {
            if (!j.success) { $('au-releases').innerHTML = ''; var tr = el('tr'); tr.appendChild(el('td', { colspan: '6' }, 'GitHub unavailable: ' + (j.message || j.error))); $('au-releases').appendChild(tr); return; }
            state.releases = j.releases; $('au-repo').textContent = 'Source: github.com/' + j.repo + ' releases (asset MindCore-Desk-*-arm64-v8a-debug.apk)';
            renderReleases();
        });
    }
    function loadAudit() { return api('GET', '/api/agent-updates/audit').then(function (j) { renderAudit(j.entries || []); }); }
    function reloadAll(force) { return Promise.all([loadStatus(), loadReleases(force), loadAudit()]); }

    function describe(res) {
        var m = res.manifest;
        var msg = 'Published ' + m.versionName + ' (versionCode ' + m.versionCode + '), ' + fmtSize(m.size) + ', sha256 ' + m.sha256.slice(0, 12) + '…. Review it above, then use Push to all devices.';
        if (res.warnings && res.warnings.length) msg += ' Note: ' + res.warnings.join('; ');
        return msg;
    }

    function publishRelease(r, isDown, btn) {
        var m = state.status.android.manifest;
        var q = 'Publish ' + r.tag + ' (' + (r.versionName || '?') + ', versionCode ' + (r.versionCode != null ? r.versionCode : '?') + ') to the downloads portal?\n\nThis replaces latest.json but does not push it to devices yet.';
        if (isDown) q = 'DOWNGRADE: ' + r.tag + ' has versionCode ' + r.versionCode + ', lower than the published ' + m.versionCode + '. Devices on the newer build will not install it.\n\nPublish anyway?';
        if (!window.confirm(q)) return;
        btn.disabled = true; banner('Downloading and verifying ' + r.tag + '… this can take a minute.');
        api('POST', '/api/agent-updates/publish-release', { tag: r.tag, confirmDowngrade: !!isDown }).then(function (j) {
            if (j.success) banner(describe(j)); else banner('Publish failed: ' + (j.message || j.error), 'err');
            btn.disabled = false; return reloadAll(false);
        }).catch(function (e) { btn.disabled = false; banner('Publish failed: ' + e.message, 'err'); });
    }

    $('au-upload-form').addEventListener('submit', function (ev) {
        ev.preventDefault();
        var f = $('au-file').files[0];
        if (!f) return;
        var m = state.status && state.status.android.manifest;
        var fd = new FormData();
        fd.append('changelog', $('au-changelog').value);
        // fields must precede the file so they're parsed before the stream completes
        fd.append('apk', f);
        function send(confirmDowngrade) {
            fd.set('confirmDowngrade', confirmDowngrade ? 'true' : 'false');
            $('au-upload-btn').disabled = true; banner('Uploading ' + f.name + ' (' + fmtSize(f.size) + ')…');
            return api('POST', '/api/agent-updates/upload', fd, true).then(function (j) {
                $('au-upload-btn').disabled = false;
                if (j.success) { banner(describe(j)); $('au-upload-form').reset(); return reloadAll(false); }
                if (j.error === 'downgrade') {
                    banner('This APK (versionCode ' + j.newVersionCode + ') is older than the published ' + j.currentVersionCode + '.', 'warn');
                    if (window.confirm('DOWNGRADE: versionCode ' + j.newVersionCode + ' is lower than the published ' + j.currentVersionCode + '. Publish anyway?')) return send(true);
                    return null;
                }
                banner('Upload failed: ' + (j.message || j.error), 'err');
            });
        }
        send(false).catch(function (e) { $('au-upload-btn').disabled = false; banner('Upload failed: ' + e.message, 'err'); });
    });

    $('au-push').addEventListener('click', function () {
        var m = state.status && state.status.android.manifest;
        if (!m) return;
        if (!window.confirm('Push ' + m.versionName + ' (versionCode ' + m.versionCode + ') to ALL devices?\n\nApps will download and install it automatically.')) return;
        var b = $('au-push'); b.disabled = true; banner('Pushing…');
        api('POST', '/api/agent-updates/push', { confirm: true }).then(function (j) {
            if (j.success) banner('Pushed ' + j.manifest.versionName + ' (pushId ' + j.pushId.slice(0, 8) + '…). Live nudge reached ' + j.liveNudged + (j.liveTargets != null ? ' of ' + j.liveTargets : '') + ' online device(s); the rest pick it up on their next check.');
            else banner('Push failed: ' + (j.message || j.error), 'err');
            return reloadAll(false);
        }).catch(function (e) { banner('Push failed: ' + e.message, 'err'); }).then(function () { b.disabled = false; });
    });
    $('au-refresh').addEventListener('click', function () { reloadAll(false); });
    $('au-reload-releases').addEventListener('click', function () { loadReleases(true); });
    $('au-autosync').addEventListener('change', function (ev) {
        api('POST', '/api/agent-updates/autosync', { enabled: ev.target.checked }).then(function (j) {
            if (!j.success) banner('Could not save: ' + (j.message || j.error), 'err'); else banner('Automatic publishing ' + (j.autoSync ? 'enabled' : 'disabled') + '.');
            return loadAudit();
        });
    });
    reloadAll(false);
})();
