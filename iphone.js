// iPhone version: the shop program runs inside this page (worker.js), so it works with no internet.
// The screens are the same as on the computer; only Sync is different (through the computer's helper page).
window.IPHONE = (function () {
  'use strict';
  const BASE = new URL('.', document.currentScript.src).href;  // the app's folder (this page may be in 3d/)
  const RO = !/\/3d\//.test(location.pathname) ? '' : '?ro=1';  // the 3D page only reads
  // Updates: look for a new version each time the app opens or comes back, and reload once when it is in.
  if ('serviceWorker' in navigator) {
    const hadSW = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadSW && !reloaded) { reloaded = true; try { sessionStorage.setItem('updated', '1'); } catch (e) {} location.reload(); } });
    navigator.serviceWorker.register(BASE + 'sw.js', { scope: BASE, updateViaCache: 'none' }).then((reg) => {
      const check = () => { if (navigator.onLine !== false) reg.update().catch(() => {}); };
      // show the father that a new version is coming in, so the app is not closed half way
      const bar = (txt, bg) => {
        let b = document.getElementById('updbar');
        if (!b) { b = document.createElement('div'); b.id = 'updbar'; b.dir = 'rtl'; b.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:9999;padding:14px;font-size:19px;font-weight:700;text-align:center;color:#fff'; document.body.appendChild(b); }
        b.style.background = bg; b.textContent = txt;
        return b;
      };
      const watch = (sw) => {
        if (!sw || !hadSW) return;
        bar('⏳ في نسخة جديدة، عم تنزل… خلّي البرنامج مفتوح', '#b45309');
        sw.addEventListener('statechange', () => { if (sw.state === 'redundant') bar('⚠️ ما كمل التحديث. سكّر البرنامج وافتحو كمان مرة مع إنترنت', '#b91c1c'); });
      };
      if (reg.installing) watch(reg.installing);
      reg.addEventListener('updatefound', () => watch(reg.installing));
      try {
        if (sessionStorage.getItem('updated')) { sessionStorage.removeItem('updated'); const b = bar('✅ تحدّث البرنامج', '#15803d'); setTimeout(() => b.remove(), 4000); }
      } catch (e) {}
      check();
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    }).catch(() => {});
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  const w = new Worker(BASE + 'worker.js' + RO, { type: 'module' });
  let n = 0;
  const wait = {};
  let fatal = null;
  w.onmessage = (e) => {
    const d = e.data;
    if (d.fatal) {
      fatal = d.fatal;
      const v = document.getElementById('view');
      if (v) v.innerHTML = '<div class="msg err" style="font-size:20px">The shop program could not start on this iPhone. Close the app and open it again. If it is the first time, you need internet once. · ما اشتغل البرنامج<br><small>' + String(d.fatal).replace(/</g, '&lt;') + '</small></div>';
      Object.values(wait).forEach((f) => f({ error: d.fatal }));
      return;
    }
    if (d.id && wait[d.id]) { wait[d.id](d); delete wait[d.id]; }
  };
  function call(fn, args) {
    if (fatal) return Promise.reject(new Error(fatal));
    return new Promise((res, rej) => { const id = ++n; wait[id] = (d) => (d.error ? rej(new Error(d.error)) : res(d.result)); w.postMessage({ id, fn, args: args || [] }); });
  }
  const realFetch = window.fetch.bind(window);
  window.fetch = async function (url, opt) {
    opt = opt || {};
    const u = new URL(String(url), location.href);
    const i = u.pathname.indexOf('/api/');
    if (i < 0) return realFetch(url, opt);
    const hd = opt.headers || {};
    const r = JSON.parse(await call('call', [opt.method || 'GET', u.pathname.slice(i), opt.body || '', hd['X-Pin'] || '']));
    return new Response(JSON.stringify(r.data), { status: r.status, headers: { 'Content-Type': 'application/json' } });
  };

  // ----- sync through the helper page on the computer -----
  const big = 'font-size:20px;line-height:1.6';
  const freshBanner = '<div class="msg" style="background:#fff4d6;border:2px solid #f59e0b;' + big + ';margin-bottom:16px"><b>🍏 New iPhone: get the shop data from the computer first · أول مرة</b><br>Press <a href="#sync" style="text-decoration:underline;font-weight:800">🔄 Sync</a> and follow the steps.</div>';

  function cleanIp(v) { return String(v || '').trim().replace(/^https?:\/\//, '').replace(/[:/].*$/, ''); }

  function openBridge(ip) {
    const origin = 'http://' + ip + ':8080';
    const win = window.open(origin + '/iphone-sync.html', 'shopsync');
    if (!win) throw new Error('The iPhone blocked the sync page. Settings → Safari → Block Pop-ups OFF, then try again.');
    let k = 0;
    const pend = {};
    let readyRes;
    const ready = new Promise((res, rej) => { readyRes = res; setTimeout(() => rej(new Error('NOTFOUND')), 20000); });
    function onMsg(e) {
      if (e.origin !== origin || !e.data || !e.data.bridge) return;
      if (e.data.ready) return readyRes();
      if (pend[e.data.id]) { pend[e.data.id](e.data); delete pend[e.data.id]; }
    }
    window.addEventListener('message', onMsg);
    return {
      ready: ready,
      send(path, body) {
        return new Promise((res, rej) => {
          const id = ++k;
          pend[id] = res;
          setTimeout(() => { if (pend[id]) { delete pend[id]; rej(new Error('The computer stopped answering. Keep the sync page open and try again.')); } }, 300000);
          win.postMessage({ bridge: true, id, path, body }, origin);
        });
      },
      close(ok) {
        window.removeEventListener('message', onMsg);
        try { if (ok) win.postMessage({ bridge: true, done: true }, origin); } catch (e) { /* closed */ }
        setTimeout(() => { try { win.close(); } catch (e) { /* ignore */ } }, 600);
      },
    };
  }

  async function viewSync(V, h) {
    const esc = h.esc;
    let s;
    try { s = await h.api('GET', 'sync/status'); } catch (e) { V.innerHTML = '<div class="msg err">' + esc(e.message) + '</div>'; return; }
    const fresh = !!s.device.fresh, last = s.peers[0];
    const ip = localStorage.getItem('iphoneComputer') || '';
    V.innerHTML = '<h1>🔄 Sync · مزامنة</h1>' +
      '<p class="muted">This is the <b>iPhone</b>. Sync puts the changes of the iPhone and the computer together, both ways. Nothing is lost. · بيجمع تغييرات الآيفون والكمبيوتر سوا</p>' +
      '<div class="box" style="font-size:18px;max-width:760px"><b>Before you press Sync · قبل ما تكبس:</b><ol style="margin:8px 0 0;padding-inline-start:22px;line-height:1.8">' +
      '<li>Open the shop program on the computer.</li>' +
      '<li>On the iPhone: Settings → <b>Personal Hotspot</b> → Allow Others to Join <b>ON</b>.</li>' +
      '<li>On the computer: Wi-Fi → connect to the iPhone\'s hotspot.</li>' +
      '<li>On the computer: Sync page → 🍏 iPhone shows the <b>computer number</b>. Type it here once.</li></ol></div>' +
      '<div class="form" style="max-width:760px;grid-template-columns:minmax(0,1fr)">' +
      '<label>Computer number · رقم الكمبيوتر<input type="text" id="sip" inputmode="decimal" dir="ltr" autocomplete="off" placeholder="172.20.10.2" value="' + esc(ip) + '" style="font-size:22px"></label>' +
      (fresh ? '<label>First time: code from the computer (Sync → 🍏 Add a new iPhone) · الرمز<input type="text" id="scode" inputmode="numeric" dir="ltr" autocomplete="off" style="font-size:28px;letter-spacing:6px"></label>' : '') +
      '</div>' +
      '<button class="btn big primary" id="sgo" type="button" style="font-size:24px;min-height:70px;padding:0 40px;margin:14px 0">🔄 Sync with the computer · زامن</button>' +
      '<div id="smsg"></div>' +
      '<p class="muted">' + (last ? 'Last sync with the ' + esc(last.name || 'computer') + ': <b>' + esc((last.last || '').slice(0, 16)) + '</b>' : 'Never synced yet. · ما صار في مزامنة بعد') + '</p>' +
      '<p class="small muted">The sync page opens for a moment and closes by itself. If the iPhone asks, allow the pop-up.</p>';
    const m = document.getElementById('smsg');
    document.getElementById('sgo').onclick = async () => {
      const b = document.getElementById('sgo');
      const addr = cleanIp(document.getElementById('sip').value);
      const code = fresh ? (document.getElementById('scode').value || '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).trim() : '';
      if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(addr)) { m.innerHTML = '<div class="msg err">Type the computer number, like 172.20.10.2 · اكتب رقم الكمبيوتر</div>'; return; }
      if (fresh && !/^\d{6}$/.test(code)) { m.innerHTML = '<div class="msg err">Type the 6-digit code from the computer · اكتب الرمز</div>'; return; }
      localStorage.setItem('iphoneComputer', addr);
      b.disabled = true;
      m.innerHTML = '<div class="msg" style="background:#eef3fb;font-size:18px">Connecting to the computer and syncing… · عم نزامن</div>';
      let br;
      try {
        br = openBridge(addr);
        try { await br.ready; } catch (e) {
          throw new Error('The computer was not found at ' + addr + '. Check: the shop program is open on the computer, the computer is on the iPhone\'s hotspot, and the number is right. · ما لقينا الكمبيوتر');
        }
        if (fresh) {
          m.innerHTML = '<div class="msg" style="background:#eef3fb;font-size:18px">Getting all the shop data from the computer… · عم ناخد الداتا</div>';
          const p = await br.send('sync/pair', { code });
          if (p.status !== 200) throw new Error(p.data.error || 'The computer refused the code.');
          await call('take_copy', [p.data.db]);
        }
        const me = JSON.parse(await call('sync_begin'));
        const hello = await br.send('sync/hello', { key: me.key, device: me.device });
        if (hello.status === 403) throw new Error('This iPhone has data from another shop or from before a clean start. · الآيفون فيه داتا قديمة');
        if (hello.status !== 200) throw new Error(hello.data.error || 'The computer gave an error.');
        const body = await call('sync_push_body', [JSON.stringify(hello.data)]);
        const sent = JSON.parse(body).changes.length;
        const res = await br.send('sync/push', JSON.parse(body));
        if (res.status !== 200) throw new Error(res.data.error || 'The computer gave an error.');
        const r = JSON.parse(await call('sync_finish', [JSON.stringify(hello.data), JSON.stringify(res.data), addr, sent]));
        br.close(true);
        const got = (r.here.new || 0) + (r.here.changed || 0), went = (r.there.new || 0) + (r.there.changed || 0);
        await h.boot();
        m.innerHTML = '<div class="msg good" style="font-size:20px">✓ Synced with the ' + esc(r.other || 'computer') + '. · تمّت المزامنة<br><span style="font-size:16px">' + got + ' changes came here, ' + went + ' changes went there.' +
          (r.version_other !== h.APP_VERSION ? '<br><b>The computer has a different version of the program. Update both when you can.</b>' : '') + '</span></div>';
        if (fresh) setTimeout(() => { location.hash = '#home'; location.reload(); }, 1500);
      } catch (e) {
        if (br) br.close(false);
        m.innerHTML = '<div class="msg err" style="font-size:18px">' + esc(e.message || e) + '</div>';
      }
      b.disabled = false;
    };
  }
  return { call, viewSync, freshBanner };
})();
