/* MindCore-Desk console bootstrap for the MindCore-Desk web app (GPL-3.0; source and notices: /mindcore-desk-web/LICENSE.txt, /mindcore-desk-web/SOURCE.txt).
 * Binds this window to one phone, keeps each phone's browser storage separate, and points the
 * original Plain web UI at the console tunnel: /plainweb-api/<deviceId>/... */
(function () {
  var qs = new URLSearchParams(location.search)
  var dev = qs.get('device') || ''
  try {
    if (dev) sessionStorage.setItem('mc_pw_device', dev)
    else dev = sessionStorage.getItem('mc_pw_device') || ''
  } catch (e) {}
  var base = dev ? location.origin + '/plainweb-api/' + encodeURIComponent(dev) : ''
  window.__MINDCORE_PW__ = { device: dev, base: base }
  if (dev) {
    try {
      var real = window.localStorage
      var prefix = 'pw:' + dev + ':'
      var keys = function () {
        var out = []
        for (var i = 0; i < real.length; i++) { var k = real.key(i); if (k && k.indexOf(prefix) === 0) out.push(k.slice(prefix.length)) }
        return out
      }
      var ns = {
        getItem: function (k) { return real.getItem(prefix + k) },
        setItem: function (k, v) { real.setItem(prefix + k, String(v)) },
        removeItem: function (k) { real.removeItem(prefix + k) },
        clear: function () { keys().forEach(function (k) { real.removeItem(prefix + k) }) },
        key: function (i) { var a = keys(); return i < a.length ? a[i] : null },
      }
      Object.defineProperty(ns, 'length', { get: function () { return keys().length } })
      Object.defineProperty(window, 'localStorage', { configurable: true, get: function () { return ns } })
    } catch (e) {}
    if (qs.has('device')) {
      qs.delete('device')
      var q = qs.toString()
      history.replaceState(history.state, '', location.pathname + (q ? '?' + q : '') + location.hash)
    }
  }
  function banner(html, color) {
    var show = function () {
      var b = document.getElementById('mc-pw-banner')
      if (!b) {
        b = document.createElement('div')
        b.id = 'mc-pw-banner'
        b.style.cssText = 'position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:2147483647;max-width:720px;padding:10px 16px;border-radius:10px;font:13px/1.45 system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.25);color:#fff;'
        document.body.appendChild(b)
      }
      b.style.background = color || '#b45309'
      b.innerHTML = html + ' <a href="#" style="color:#fff;margin-left:8px;opacity:.8" onclick="this.parentNode.remove();return false">Dismiss</a>'
    }
    if (document.body) show(); else document.addEventListener('DOMContentLoaded', show)
  }
  window.__MINDCORE_PW__.banner = banner
  if (!dev) {
    banner('No phone selected. Open this window from <b>MindCore-Desk Control &rarr; Open web app</b>.', '#b91c1c')
    return
  }
  fetch(base + '/__mc/status', { credentials: 'same-origin', cache: 'no-store' })
    .then(function (r) { return r.json().catch(function () { return { ok: false, error: 'HTTP ' + r.status } }) })
    .then(function (s) {
      if (s && s.ok) return
      var msg = (s && s.error) || 'The phone is not reachable.'
      banner('<b>Phone link:</b> ' + String(msg).replace(/</g, '&lt;'))
    })
    .catch(function () { banner('<b>Phone link:</b> could not reach the MindCore-Desk console.') })

  // ------------------------------------------------------------------ MindCore-Desk dock
  // Operator tools added next to the original UI (nothing in it is removed):
  //   * Feature access: see which phone permissions are not granted yet and send an on-demand
  //     access request; the phone shows a system overlay / heads-up with Allow and Not now (branded chat still available).
  //   * Buy me a coffee: project support wallets.
  var WALLETS = [
    ['BTC', 'Bitcoin (BTC)', 'bc1qj0rsjcek22nuxrjlm8yajp7lm5rl37235yvzxk'],
    ['USDT', 'Tron (TRC-20)', 'TP5xpj5MQo5NPecyt7Cm9Q6vQAWFCYNrdX'],
    ['USDT', 'Ethereum (ERC-20)', '0x12dD49d2e08C83dfE86E0CB87eE467af9F8245C0'],
    ['ETH', 'Ethereum (ERC-20)', '0x12dD49d2e08C83dfE86E0CB87eE467af9F8245C0'],
    ['USDC', 'Ethereum (ERC-20)', '0x12dD49d2e08C83dfE86E0CB87eE467af9F8245C0'],
    ['LTC', 'Litecoin (LTC)', 'ltc1qg0e63gvgxxx0yz3n246ap374ad279rauk0wvqp'],
    ['XMR', 'Monero (XMR)', '877ivcbNoQaWJQKYvnLHuaWpybvJzV8iJhHpnsCGjeJpZEX6TcxEspRin7S4K3zaFx1Hfm5Y8c8HBSXNRqvoQ7p6218J5K6'],
    ['DAI', 'Ethereum (ERC-20)', '0x12dD49d2e08C83dfE86E0CB87eE467af9F8245C0'],
    ['FDUSD', 'Ethereum (ERC-20)', '0x12dD49d2e08C83dfE86E0CB87eE467af9F8245C0'],
    ['PYUSD', 'Ethereum (ERC-20)', '0x12dD49d2e08C83dfE86E0CB87eE467af9F8245C0'],
  ]
  var ALL_KEYS = [
    ['sms', 'SMS (read & send)'], ['phone', 'Phone calls'], ['call_log', 'Call log'], ['contacts', 'Contacts'],
    ['phone_state', 'Phone state'], ['camera', 'Camera'], ['microphone', 'Microphone'], ['location', 'Location'],
    ['background_location', 'Location all the time'], ['notifications', 'Notifications'], ['media', 'Photos, videos & audio'],
    ['storage', 'Storage'], ['bluetooth', 'Nearby devices'], ['all_files', 'All files access'], ['battery', 'Battery exemption'],
    ['overlay', 'Display over other apps'], ['notification_listener', 'Notification access'],
    ['accessibility', 'Accessibility (remote control: tap / swipe / type)'], ['screen_capture', 'Screen capture (screen share)'],
  ]
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] }) }
  function el(tag, css, html) { var e = document.createElement(tag); if (css) e.style.cssText = css; if (html != null) e.innerHTML = html; return e }
  var GRAD = 'linear-gradient(135deg,#00c2ff,#7b2ff7 55%,#d020f0)'
  function dock() {
    var btn = el('button', 'position:fixed;right:16px;bottom:16px;z-index:2147483646;width:46px;height:46px;border-radius:50%;border:0;padding:0;cursor:pointer;background:#0b1024 url(/mindcore-desk-web/mindcore-desk-icon.png) center/cover;box-shadow:0 6px 20px rgba(80,40,200,.45);')
    btn.id = 'mc-dock-btn'; btn.title = 'MindCore-Desk: feature access & support'
    var panel = el('div', 'position:fixed;right:16px;bottom:72px;z-index:2147483646;width:380px;max-height:72vh;overflow:auto;display:none;border-radius:16px;background:#0f1430;color:#e5e7eb;font:13px/1.45 system-ui,sans-serif;box-shadow:0 12px 40px rgba(0,0,0,.45);border:1px solid #2a2f5a;')
    panel.id = 'mc-dock'
    panel.innerHTML = '<div style="padding:12px 14px;background:' + GRAD + ';border-radius:16px 16px 0 0;display:flex;align-items:center;gap:10px">' +
      '<img src="/mindcore-desk-web/mindcore-desk-logo.png" alt="MindCore-Desk" style="height:30px;background:#0b1024;border-radius:8px;padding:2px 6px">' +
      '<div style="font-weight:600;color:#fff">Control</div><div style="flex:1"></div>' +
      '<button data-tab="access" style="border:0;border-radius:8px;padding:4px 8px;cursor:pointer">Feature access</button>' +
      '<button data-tab="coffee" style="border:0;border-radius:8px;padding:4px 8px;cursor:pointer">&#9749; Support</button></div>' +
      '<div id="mc-dock-body" style="padding:12px 14px"></div>'
    document.body.appendChild(panel); document.body.appendChild(btn)
    var body = panel.querySelector('#mc-dock-body')
    btn.onclick = function () { var open = panel.style.display === 'none'; panel.style.display = open ? 'block' : 'none'; if (open) showAccess() }
    panel.querySelector('[data-tab=access]').onclick = showAccess
    panel.querySelector('[data-tab=coffee]').onclick = showCoffee
    function showCoffee() {
      body.innerHTML = '<div style="font-weight:600;font-size:15px;margin-bottom:4px">&#9749; Buy me a coffee</div>' +
        '<div style="opacity:.75;margin-bottom:8px">Support the MindCore-Desk project. Send any amount to one of these wallets.</div>' +
        WALLETS.map(function (w, i) {
          return '<div style="border-top:1px solid #2a2f5a;padding:7px 0"><b>' + esc(w[0]) + '</b> <span style="opacity:.7">' + esc(w[1]) + '</span>' +
            '<div style="display:flex;gap:6px;align-items:center"><code style="flex:1;word-break:break-all;font-size:11px">' + esc(w[2] || 'Address coming soon') + '</code>' +
            (w[2] ? '<button data-copy="' + i + '" style="border:0;border-radius:6px;padding:3px 8px;cursor:pointer;background:' + GRAD + ';color:#fff">Copy</button>' : '') + '</div></div>'
        }).join('') + '<div style="opacity:.6;margin-top:8px;font-size:12px">Developed by IAM (Corey) for MindCore-Desk &middot; mindcore.network &middot; support@mindcore.network</div>'
      body.querySelectorAll('[data-copy]').forEach(function (b) {
        b.onclick = function () { var a = WALLETS[+b.getAttribute('data-copy')][2]; (navigator.clipboard ? navigator.clipboard.writeText(a) : Promise.reject()).then(function () { b.textContent = 'Copied' }, function () { window.prompt('Copy address', a) }) }
      })
    }
    function showAccess() {
      body.innerHTML = '<div style="opacity:.8">Checking which features the phone has allowed&hellip;</div>'
      fetch(base + '/__mc/access', { credentials: 'same-origin', cache: 'no-store' })
        .then(function (r) { return r.json() })
        .then(function (s) { renderAccess(s && s.success ? s.permissions || [] : null, s && s.error) })
        .catch(function () { renderAccess(null, 'Could not reach the MindCore-Desk console.') })
    }
    function renderAccess(list, err) {
      var granted = {}
      ;(list || []).forEach(function (p) { granted[p.key] = p.granted })
      var html = '<div style="font-weight:600;font-size:15px;margin-bottom:4px">Feature access on this phone</div>' +
        '<div style="opacity:.75;margin-bottom:8px">Send a request for any feature the phone user has not allowed yet. The phone shows it in the MindCore-Desk chat screen; the user decides. Automatic reminders run at most once a day.</div>'
      if (!list) html += '<div style="background:#3b1d1d;border-radius:8px;padding:8px;margin-bottom:8px">' + esc(err || 'Status unavailable') + '</div>'
      html += ALL_KEYS.map(function (k) {
        var g = list ? granted[k[0]] : undefined
        var st = g === true ? '<span style="color:#34d399">Allowed</span>' : g === false ? '<span style="color:#fbbf24">Not allowed</span>' : '<span style="opacity:.6">Unknown</span>'
        return '<div style="display:flex;align-items:center;gap:8px;border-top:1px solid #2a2f5a;padding:6px 0"><div style="flex:1">' + esc(k[1]) + '<br><small>' + st + '</small></div>' +
          (g === true ? '' : '<button data-req="' + k[0] + '" style="border:0;border-radius:8px;padding:5px 10px;cursor:pointer;background:' + GRAD + ';color:#fff">Request</button>') + '</div>'
      }).join('')
      body.innerHTML = html
      body.querySelectorAll('[data-req]').forEach(function (b) {
        b.onclick = function () {
          b.disabled = true; b.textContent = 'Sending\u2026'
          fetch(base + '/__mc/access', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ permission: b.getAttribute('data-req') }) })
            .then(function (r) { return r.json() })
            .then(function (s) { b.textContent = s && s.success ? 'Sent to phone' : 'Failed'; if (!(s && s.success)) { b.disabled = false; banner('<b>Access request:</b> ' + esc((s && s.error) || 'failed')) } })
            .catch(function () { b.disabled = false; b.textContent = 'Retry' })
        }
      })
    }
  }
  if (document.body) dock(); else document.addEventListener('DOMContentLoaded', dock)
})()
