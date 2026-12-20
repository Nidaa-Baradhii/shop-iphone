// Tool shop program - screens. Plain JavaScript, no internet needed.
(function () {
  'use strict';
  const V = document.getElementById('view');
  const APP_VERSION = 40;
  let pinTok = null;
  const EYE = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const RESTART = 'The program was updated. Close the black window and double-click "Start shop" again. · سكّر الشاشة السودا وشغّل البرنامج من جديد';
  const S = { settings: {}, cats: [], items: [], byId: {}, ips: [], customers: [] };
  const ui = { homeQ: '', homeCat: '', showCost: false, stockCat: '', stockQ: '', stockZero: false, cartPay: 'cash', cartCid: '', cartNote: '', custQ: '' };
  let carts = { sale: [], refund: [] };
  try { carts = JSON.parse(localStorage.getItem('carts')) || carts; } catch (e) { /* no saved draft */ }
  const keepCarts = () => { try { localStorage.setItem('carts', JSON.stringify(carts)); } catch (e) { /* ignore */ } };

  // ---------- helpers ----------
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rate = () => Number(S.settings.lbp_rate) || 89500;
  function money(v, cur) {
    if (v == null || v === '' || isNaN(v)) return '—';
    v = Number(v);
    const sg = v < 0 ? '−' : '';
    v = Math.abs(v);
    if (cur === 'LBP') return sg + Math.round(v).toLocaleString('en-US') + ' ل.ل';
    return sg + '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (!t || t.tagName !== 'INPUT' || (t.getAttribute('inputmode') !== 'decimal' && t.getAttribute('inputmode') !== 'numeric')) return;
    const v = t.value, w = v.replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 0x660).replace(/[۰-۹]/g, (d) => d.charCodeAt(0) - 0x6F0).replace(/٫/g, '.');
    if (w !== v) { const p = t.selectionStart; t.value = w; try { t.setSelectionRange(p, p); } catch (err) { /* ignore */ } }
  }, true);
  const qtyTxt = (q) => (q == null ? '—' : (Math.round(q * 100) / 100).toLocaleString('en-US'));
  function norm(s) {
    return String(s || '').toLowerCase()
      .replace(/[ً-ْـ]/g, '')
      .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
      .replace(/(\d)\s*[x×*]\s*(\d)/g, '$1*$2')
      .replace(/\s+/g, ' ').trim();
  }
  const catOf = (code) => S.cats.find((c) => c.code === code) || { code: code, en: code || '', ar: '' };

  function setSaved(state, text) {
    const b = document.getElementById('saved');
    b.className = 'badge ' + state;
    b.textContent = text;
  }
  async function api(method, path, body) {
    if (method !== 'GET') setSaved('busy', 'Saving… جاري الحفظ');
    let res, data;
    try {
      const hd = { 'Content-Type': 'application/json' };
      if (pinTok) hd['X-Pin'] = pinTok;
      res = await fetch('/api/' + path, { method: method, headers: hd, body: body ? JSON.stringify(body) : undefined });
      data = await res.json();
    } catch (e) {
      setSaved('bad', 'Program not running! البرنامج مسكّر');
      throw new Error('The program is not running. Start it with the "Start shop" icon, then try again.');
    }
    if (!res.ok) {
      if (method !== 'GET') { if (/^sync\//.test(path)) setSaved('ok', 'All saved · كل شي محفوظ'); else setSaved('bad', 'NOT saved · ما انحفظ'); }  // a failed Sync changes nothing
      if (data.error === 'Unknown request') throw new Error(RESTART);
      throw new Error(data.error || 'Error');
    }
    if (method !== 'GET') setSaved('ok', 'All saved · كل شي محفوظ');
    return data;
  }
  async function boot() {
    const d = await api('GET', 'boot');
    try { S.customers = await api('GET', 'customers'); } catch (e) { S.customers = []; }
    if (d.version !== APP_VERSION && !document.getElementById('restartMsg')) {
      const m = document.createElement('div');
      m.id = 'restartMsg'; m.className = 'msg err'; m.style.margin = '10px 24px'; m.textContent = RESTART;
      document.body.insertBefore(m, document.getElementById('wrap'));
    }
    S.fresh = !!d.fresh; S.settings = d.settings; S.cats = d.categories; S.items = d.items; S.ips = d.ips || [];
    S.byId = {};
    for (const it of S.items) {
      it.h = norm([it.name, it.en, it.code, it.brand, it.model, it.barcode].join(' '));
      S.byId[it.id] = it;
    }
    document.getElementById('shopName').textContent = S.settings.shop_name || 'Tool shop';
    document.getElementById('shopNameAr').textContent = S.settings.shop_name_ar || '';
  }
  function search(q, cat) {
    const words = norm(q).split(' ').filter(Boolean);
    let list = S.items;
    if (cat) list = list.filter((x) => x.cat === cat);
    if (words.length) list = list.filter((x) => words.every((w) => x.h.includes(w)));
    if (words.length) {
      const w0 = words[0];
      const score = (x) => (norm(x.name).startsWith(w0) || norm(x.en).startsWith(w0) ? 0 : 1);
      list = list.slice().sort((a, b) => score(a) - score(b) || a.code.localeCompare(b.code));
    }
    return list;
  }
  function resRow(it) {
    const brand = it.brand && it.brand !== 'عام' ? ' · <bdi>' + esc(it.brand) + '</bdi>' : '';
    const q = '<span class="' + (it.qty <= 0 ? 'neg' : '') + '">' + qtyTxt(it.qty) + ' in stock</span>';
    return '<div class="res"><button type="button" class="open" data-id="' + it.id + '" title="Open item">' +
      '<div><div class="n" dir="rtl">' + esc(it.name) + '</div>' +
      '<div class="m">' + esc(it.code) + brand + ' · ' + esc(it.en) + ' · ' + q + (it.location ? ' · 📍 ' + esc(locTxt(it.location)) : '') + '</div></div>' +
      '<div class="p">' + money(it.price, it.currency) + '</div></button>' +
      '<button type="button" class="add" data-add="' + it.id + '">+ Add<br>أضف</button></div>';
  }
  function showResults(box, list, limit) {
    limit = limit || 60;
    box.innerHTML = list.slice(0, limit).map(resRow).join('') +
      (list.length > limit ? '<p class="muted">… ' + (list.length - limit) + ' more. Type more letters to narrow it down.</p>' : '');
  }
  function dialog(html) {
    const d = document.getElementById('dialog');
    d.innerHTML = '<div role="dialog" aria-modal="true">' + html + '</div>';
    d.hidden = false;
    const f = d.querySelector('input,button');
    if (f) f.focus();
    return d;
  }
  const closeDialog = () => { const d = document.getElementById('dialog'); d.hidden = true; d.innerHTML = ''; };
  const errBox = (e) => '<div class="msg err" dir="auto" style="white-space:pre-line">' + esc(e.message || e) + '</div>';

  // ---------- home ----------
  function viewHome() {
    V.innerHTML = (S.fresh && window.IPHONE ? window.IPHONE.freshBanner : S.fresh ? '<div class="msg" style="background:#fff4d6;border:2px solid #f59e0b;font-size:20px;line-height:1.6;margin-bottom:16px"><b>📱 New phone: get the shop data from the computer first · أول مرة</b><ol style="margin:6px 0 0;padding-inline-start:24px"><li>Open the shop program on the computer.</li><li>Connect the phone to the computer with the USB cable.</li><li>On the phone: Settings → Hotspot &amp; tethering → <b>USB tethering ON</b>.</li><li>On the computer: Sync → <b>🔄 Sync now</b>. Keep this app open.</li></ol></div>' : '') +
      '<div class="bigbtns">' +
      '<a class="bigbtn b1" href="#find"><b>Find item</b><span>بحث عن صنف</span></a>' +
      '<a class="bigbtn b2" href="#invoice"><b>New invoice</b><span>فاتورة جديدة</span></a>' +
      '<a class="bigbtn b3" href="#refund"><b>Refund</b><span>مرتجع</span></a>' +
      '<a class="bigbtn b4" href="#stock"><b>Stock</b><span>المخزون</span></a></div>' +
      (() => {
        const lim = Number(S.settings.low_stock) || 5;
        const zero = S.items.filter((x) => x.qty <= 0 && !x.never).length, low = S.items.filter((x) => x.qty > 0 && x.qty <= lim).length;
        return '<a href="#order" class="orderbar"><b>To order · لازم نطلب</b><span class="pill red">' + zero + ' finished · خالص</span><span class="pill orange">' + low + ' only ' + lim + ' or less · قربو يخلصو</span><span class="grow"></span><span>Open the list →</span></a>';
      })() +
      '<div class="cols"><section class="colmain">' +
      '<div class="row modesw" style="gap:10px;flex-wrap:nowrap;margin-bottom:10px"><button type="button" class="btn big grow' + (ui.homeMode !== 'buy' ? ' primary' : '') + '" data-hmode="sell">🧾 Selling · <b>بيع</b></button>' +
      '<button type="button" class="btn big grow' + (ui.homeMode === 'buy' ? ' buyon' : '') + '" data-hmode="buy">📦 Bought from a supplier · <b>شراء</b></button></div>' +
      '<div id="buybar"></div>' +
      '<label for="q"><b>Search: type 2 or 3 letters · اكتب أول حرفين أو ثلاثة</b></label>' +
      '<div class="search"><input id="q" type="text" autocomplete="off" placeholder="elb 25  ·  كوع 25" value="' + esc(ui.homeQ) + '">' +
      '<button class="btn" id="clr" type="button">Clear · مسح</button></div>' +
      '<div id="count" class="muted small"></div><div id="res" class="results"></div></section>' +
      '<section class="colside"><h2>Categories · الفئات</h2><div class="cats" id="cats">' +
      S.cats.map((c) => {
        const n = S.items.filter((x) => x.cat === c.code).length;
        return '<button type="button" class="cat' + (ui.homeCat === c.code ? ' on' : '') + '" data-cat="' + esc(c.code) + '"><b>' + esc(c.ar) + '</b><span>' + esc(c.en) + ' · ' + n + '</span></button>';
      }).join('') + '</div></section></div>';
    const q = document.getElementById('q');
    const upd = () => {
      ui.homeQ = q.value;
      const box = document.getElementById('res');
      const cnt = document.getElementById('count');
      if (!ui.homeQ.trim() && !ui.homeCat) {
        box.innerHTML = '';
        cnt.textContent = S.items.length + ' items. Type to search, or press a category. · ' + S.items.length + ' صنف';
        return;
      }
      const list = search(ui.homeQ, ui.homeCat);
      cnt.textContent = list.length + ' found · وجدنا ' + list.length + (ui.homeCat ? ' · ' + catOf(ui.homeCat).ar : '');
      showResults(box, list);
      if (ui.homeMode === 'buy') {
        box.querySelectorAll('[data-add]').forEach((b) => { b.textContent = '+ Bought · اشترينا'; b.classList.add('buyon'); });
        box.insertAdjacentHTML('beforeend', '<button type="button" class="btn big" id="bnew" style="width:100%;margin-top:10px;border-color:#c2410c;color:#c2410c">➕ Not in the list? New item · صنف جديد مش موجود</button>');
      }
    };
    const drawBuyBar = () => {
      const on = ui.homeMode === 'buy', n = draft.lines.filter((l) => l.action !== 'ignore').length;
      V.querySelector('.colmain').classList.toggle('buymode', on);
      document.getElementById('buybar').innerHTML = on ? '<a href="#purchase" class="orderbar" style="background:#fff1e6;border-color:#c2410c;margin:0 0 10px"><b>📦 Supplier invoice · فاتورة شراء</b><span class="pill orange">' + n + ' items · صنف</span><span class="grow"></span><span>Write qty and cost, then Confirm →</span></a>' +
        '<p class="muted small" style="margin:0 0 8px">Search each item you bought and press <b>+ Bought</b>. Then open the supplier invoice to write how many and the cost. · دوّر عالصنف وكبس "اشترينا"</p>' : '';
    };
    V.querySelector('.modesw').onclick = (e) => {
      const b = e.target.closest('[data-hmode]'); if (!b) return;
      ui.homeMode = b.dataset.hmode;
      V.querySelectorAll('[data-hmode]').forEach((x) => { x.classList.toggle('primary', x.dataset.hmode === 'sell' && ui.homeMode === 'sell'); x.classList.toggle('buyon', x.dataset.hmode === 'buy' && ui.homeMode === 'buy'); });
      drawBuyBar(); upd(); q.focus();
    };
    q.addEventListener('input', upd);
    document.getElementById('clr').onclick = () => { ui.homeQ = ''; ui.homeCat = ''; viewHome(); };
    document.getElementById('cats').onclick = (e) => {
      const b = e.target.closest('[data-cat]');
      if (!b) return;
      ui.homeCat = ui.homeCat === b.dataset.cat ? '' : b.dataset.cat;
      for (const x of document.querySelectorAll('.cat')) x.classList.toggle('on', x.dataset.cat === ui.homeCat);
      upd();
    };
    document.getElementById('res').onclick = (e) => {
      if (ui.homeMode === 'buy') {
        if (e.target.closest('#bnew')) {
          draft.mode = 'pick';
          draft.lines.push({ key: lineKey++, action: 'new', name: ui.homeQ.trim(), qty: 1, cost: '', cat: ui.homeCat || 'OTH', brand: '', price: '', candidates: [] }); keepDraft();
          location.hash = '#purchase'; return;
        }
        const ba = e.target.closest('[data-add]');
        if (ba) {
          const it = S.byId[Number(ba.dataset.add)];
          const old = draft.lines.find((l) => l.action === 'existing' && l.item_id === it.id);
          if (old) old.qty = (Number(old.qty) || 0) + 1; else draft.lines.push(lineFromItem(it));
          if (!draft.photo) draft.mode = 'pick';
          keepDraft(); drawBuyBar();
          ba.textContent = '✓ Added · انضاف' + (old ? ' (' + old.qty + ')' : '');
          return;
        }
      }
      const a = e.target.closest('[data-add]');
      if (a) { addToCart('sale', Number(a.dataset.add)); ui.cartOpen = true; drawCart(Number(a.dataset.add)); return; }
      const b = e.target.closest('[data-id]');
      if (b) location.hash = '#item-' + b.dataset.id;
    };
    drawBuyBar(); upd();
    q.focus();
  }

  // ---------- item ----------
  async function viewItem(id) {
    let it;
    try { it = await api('GET', 'item/' + id); } catch (e) { V.innerHTML = errBox(e); return; }
    const c = catOf(it.cat);
    const brands = it.brands.length > 1 ? '<h2>Brand · الماركة</h2><div class="brands">' + it.brands.map((b) =>
      '<a class="brand' + (b.id === it.id ? ' on' : '') + '" href="#item-' + b.id + '"><b>' + esc(b.brand || '—') + '</b>' +
      money(b.price, b.currency) + ' · ' + qtyTxt(b.qty) + ' in stock</a>').join('') + '</div>' : (it.brand ? '<p><b>Brand · الماركة:</b> ' + esc(it.brand) + '</p>' : '');
    const other = it.currency === 'LBP' ? money(it.price / rate(), 'USD') : money(it.price * rate(), 'LBP');
    let costTxt;
    if (ui.costFor !== it.id) ui.showCost = false;
    ui.costFor = it.id;
    if (!ui.showCost) costTxt = '••••';
    else if (it.cost == null) costTxt = 'not known yet. Add it with Edit when the next supplier invoice comes.';
    else costTxt = money(it.cost, it.currency) + (it.price != null ? ' · profit ' + money(it.price - it.cost, it.currency) + ' a piece' : '');
    const reasons = { start: 'Start (Excel)', sale: 'Sold', refund: 'Refund', count: 'Counted / fixed', purchase: 'Bought (supplier)' };
    V.innerHTML =
      '<div class="cols" style="margin-top:0"><section class="colmain">' +
      '<div class="muted small">' + esc(it.code) + ' · ' + esc(c.en) + ' · ' + esc(c.ar) + '</div>' +
      '<h1 dir="rtl">' + esc(it.name) + '</h1><div class="muted">' + esc(it.en) + (it.model ? ' · model ' + esc(it.model) : '') + '</div>' +
      brands +
      '<div class="cards" style="margin-top:12px"><div class="card c1"><div>Selling price · السعر</div><div class="v">' + money(it.price, it.currency) + '</div>' +
      '<div class="small">Priced in ' + (it.currency === 'LBP' ? 'Lebanese lira · ليرة' : 'US dollars · دولار') + (it.price != null ? ' · about ' + other : '') + '</div></div>' +
      '<div class="card c2"><div>In stock · الكمية</div><div class="v">' + qtyTxt(it.qty) + '</div><div class="small">pieces · قطعة</div></div></div>' +
      '<div class="box row"><div class="grow"><b>Cost · الرأسمال:</b> ' + costTxt + '</div><button class="btn" id="tc" type="button" aria-label="' + (ui.showCost ? 'Hide cost' : 'Show cost') + '" title="' + (ui.showCost ? 'Hide · إخفاء' : 'Show · إظهار') + '">' + EYE + '</button></div>' +
      (it.notes ? '<div class="box"><b>Notes · ملاحظات:</b> ' + esc(it.notes) + '</div>' : '') +
      '<div class="actions"><button class="btn big primary" id="addInv" type="button">Add to invoice · أضف للفاتورة</button>' +
      '<button class="btn big" id="cnt" type="button">Count / fix quantity · تعديل الكمية</button>' +
      '<a class="btn big" href="#edit-' + it.id + '">Edit · تعديل</a>' +
      '<button class="btn big" id="addRef" type="button">Refund · مرتجع</button></div>' +
      (it.active === 0 ? '<div class="msg err" style="margin-top:14px">This item is deleted. It does not show in search or stock. · هالصنف ممسوح <button class="btn" id="undel" type="button" style="margin-inline-start:10px">↩ Bring it back · رجّعو</button></div>'
        : '<div style="margin-top:22px"><button class="btn" id="delItem" type="button" style="color:#9f1239;border-color:#f3c2cc">🗑 Delete this item · امسح الصنف</button></div>') +
      '</section><section class="colside">' +
      '<h2>Where is it? · وين موجود؟</h2><div class="box" style="margin-top:0">' + (it.location ? '<b style="font-size:24px">📍 ' + esc(locTxt(it.location)) + '</b>' : '<span class="muted">No place yet. · ما في مكان بعد</span>') +
      '<div id="imap" style="margin-top:8px"></div>' + (function () { const pl = parseLoc(it.location); return pl ? '<a class="btn big primary" style="margin-top:8px;width:100%;justify-content:center" href="3d/garage.html?g=' + encodeURIComponent(pl.g) + '&s=' + encodeURIComponent(pl.letter) + '&l=' + (pl.level == null ? '' : pl.level) + '&i=' + it.id + '">🧊 See it in 3D · شوفو بالـ 3D</a>' : ''; })() + '<button class="btn big" id="setPlace" type="button" style="margin-top:8px;width:100%">📍 ' + (it.location ? 'Change place · غيّر المكان' : 'Set place · حدد المكان') + '</button></div>' +
      '<h2 style="margin-top:18px">Cost history · تاريخ الرأسمال</h2><div class="list">' +
      (it.costs.length ? it.costs.map((h) => '<div class="li"><span>' + esc(h.date ? h.date.slice(0, 10) : 'older') + (h.supplier ? ' · ' + esc(h.supplier) : '') + (h.note ? ' · ' + esc(h.note) : '') + '</span><b>' + (ui.showCost ? money(h.cost, h.currency) : '•••') + '</b></div>').join('') : '<div class="li muted">No cost yet</div>') +
      '</div><h2 style="margin-top:18px">Stock changes · حركة المخزون</h2><div class="list">' +
      it.moves.map((m) => '<div class="li"><span>' + esc(m.date.slice(0, 16)) + ' · ' + esc(reasons[m.reason] || m.reason) + (m.invoice_id ? ' #' + m.invoice_id : '') + (m.note ? ' · ' + esc(m.note) : '') + '</span><b>' + (m.change > 0 ? '+' : '') + qtyTxt(m.change) + ' → ' + qtyTxt(m.qty_after) + '</b></div>').join('') +
      '</div></section></div>';
    document.getElementById('tc').onclick = () => { ui.showCost = !ui.showCost; viewItem(id); };
    document.getElementById('addInv').onclick = () => { addToCart('sale', it.id); ui.cartOpen = true; drawCart(it.id); };
    document.getElementById('addRef').onclick = () => { addToCart('refund', it.id); location.hash = '#refund'; };
    document.getElementById('cnt').onclick = () => countDialog(it);
    const dl = document.getElementById('delItem'), ud = document.getElementById('undel');
    if (dl) dl.onclick = () => {
      const d = dialog('<h2>Delete this item? · بدك تمسح هالصنف؟</h2><p dir="rtl" style="text-align:start;font-size:20px"><b>' + esc(it.name) + '</b><br><span class="small muted">' + esc(it.code) + (it.brand ? ' · ' + esc(it.brand) : '') + ' · ' + qtyTxt(it.qty) + ' in stock</span></p>' +
        '<p class="small muted">It disappears from search, stock and To order. Old invoices and customer tabs keep it, and you can bring it back from Stock → Deleted items.</p><div id="de"></div>' +
        '<div class="actions"><button class="btn big" type="button" id="dno">No, keep it · لا، خلّيه</button><button class="btn big" type="button" id="dyes" style="background:#9f1239;border-color:#9f1239;color:#fff">Yes, delete · إيه، امسح</button></div>');
      d.querySelector('#dno').onclick = closeDialog;
      d.querySelector('#dyes').onclick = async () => {
        try { await api('POST', 'item/' + it.id + '/delete'); closeDialog(); await boot(); location.hash = '#stock'; } catch (e) { d.querySelector('#de').innerHTML = errBox(e); }
      };
    };
    if (ud) ud.onclick = async () => { await api('POST', 'item/' + it.id + '/restore'); await boot(); viewItem(it.id); };
    document.getElementById('setPlace').onclick = () => placeDialog(it, () => viewItem(id));
    loadMap().then(() => { const p = parseLoc(it.location), el = document.getElementById('imap'); if (el && p && shelfOf(p.g, p.letter)) el.innerHTML = mapSvg(garageOf(p.g).shapes, p.letter, false); });
  }
  function countDialog(it) {
    const d = dialog('<h2>Count / fix quantity · تعديل الكمية</h2><p dir="rtl" style="text-align:start"><b>' + esc(it.name) + '</b></p>' +
      '<div class="form" style="grid-template-columns:minmax(0,1fr)">' +
      '<label>How many did you count? · قديش عديت؟<input id="cq" type="text" inputmode="decimal" dir="ltr" autocomplete="off" step="any" value="' + esc(it.qty) + '"></label>' +
      '<label>Note · ملاحظة<input id="cn" type="text"></label></div><div id="ce"></div>' +
      '<div class="actions"><button class="btn big teal" id="cs" type="button">Save · حفظ</button><button class="btn big" id="cx" type="button">Cancel · إلغاء</button></div>');
    d.querySelector('#cx').onclick = closeDialog;
    d.querySelector('#cs').onclick = async () => {
      try {
        await api('POST', 'item/' + it.id + '/count', { qty: d.querySelector('#cq').value, note: d.querySelector('#cn').value });
        closeDialog(); await boot(); viewItem(it.id);
      } catch (e) { d.querySelector('#ce').innerHTML = errBox(e); }
    };
  }

  // ---------- Harden helpers (Nidaa, 20 Dec) ----------
  // a Harden code that is already used: name of that item, or ''
  const codeUsed = (code) => { const c = String(code || '').trim().toLowerCase(); if (!c) return ''; const it = S.items.find((x) => String(x.code || '').toLowerCase() === c); return it ? it.name : ''; };
  const codeMsg = (code) => { const n = codeUsed(code); return n ? '<div class="msg" dir="rtl" style="background:#fde8e8;color:#8b1414;margin:6px 0;font-weight:700">⚠️ هالصنف موجود من قبل بهالكود. اسمو: <bdi>' + esc(n) + '</bdi></div>' : ''; };
  // brand boxes: while typing h, ha, har... (or ه، ها...) a big "Harden" button shows to fill it
  function brandHint(inp) {
    let h = inp.nextElementSibling && inp.nextElementSibling.classList.contains('brandhint') ? inp.nextElementSibling : null;
    const v = inp.value.trim().toLowerCase();
    const show = v && v !== 'harden' && ('harden'.startsWith(v) || 'هاردن'.startsWith(v));
    if (!show) { if (h) h.remove(); return; }
    if (!h) {
      h = document.createElement('button'); h.type = 'button'; h.className = 'btn brandhint'; h.textContent = 'Harden';
      h.style.cssText = 'background:#fff4d6;border:2px solid #f59e0b;font-weight:800;font-size:20px;min-height:48px;margin:4px 0';
      h.addEventListener('mousedown', (e) => e.preventDefault());
      h.addEventListener('click', () => { inp.value = 'Harden'; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true })); h.remove(); });
      inp.after(h);
    }
  }
  document.addEventListener('input', (e) => { const t = e.target; if (t && t.tagName === 'INPUT' && (t.name === 'brand' || t.dataset.f === 'brand')) brandHint(t); });

  // ---------- add / edit item ----------
  // Harden category: every item there has the brand Harden (Nidaa)
  document.addEventListener('change', (e) => { const t = e.target; if (t && t.name === 'cat' && t.value === 'HRD' && t.form && t.form.brand && !t.form.brand.value) t.form.brand.value = 'Harden'; });
  async function viewEdit(id) {
    let it = { name: '', en: '', cat: ui.homeCat || '', brand: ui.homeCat === 'HRD' ? 'Harden' : '', model: '', price: '', currency: 'USD', location: '', notes: '' };
    if (id) { try { it = await api('GET', 'item/' + id); } catch (e) { V.innerHTML = errBox(e); return; } }
    let cur = it.currency || 'USD';
    V.innerHTML = '<h1>' + (id ? 'تعديل صنف' : 'صنف جديد') + '</h1>' + (id ? '<p class="muted">' + esc(it.code) + '</p>' : '') +
      '<form class="form" id="f" autocomplete="off">' +
      '<label class="wide">الاسم (عربي أو إنكليزي)<input type="text" name="name" dir="auto" value="' + esc(it.name) + '" required></label>' +
      '<label class="wide">كلمات البحث (إنكليزي)<input type="text" name="en" value="' + esc(it.en) + '" placeholder="elbow 25 ppr"></label>' +
      '<label>الفئة<select name="cat">' + S.cats.map((c) => '<option value="' + esc(c.code) + '"' + (c.code === it.cat ? ' selected' : '') + '>' + esc(c.ar) + '</option>').join('') + '</select></label>' +
      (id ? '' : '<label id="codebox"' + (it.cat === 'HRD' ? '' : ' hidden') + ' dir="rtl">كود الصنف (هاردن)<input type="text" name="code" dir="ltr" autocomplete="off" placeholder="510013"><span id="codemsg"></span></label>') +
      '<label>الماركة<input type="text" name="brand" value="' + esc(it.brand) + '"></label>' +
      '<label>سعر المبيع<input type="text" inputmode="decimal" dir="ltr" autocomplete="off" step="any" name="price" value="' + esc(it.price == null ? '' : it.price) + '"></label>' +
      '<label>العملة<span class="seg" id="seg"><button type="button" data-c="USD">$ دولار</button><button type="button" data-c="LBP">ل.ل ليرة</button></span></label>' +
      (id ? '' : '<label>الكمية هلق<input type="text" inputmode="decimal" dir="ltr" autocomplete="off" step="any" name="qty" value="0"></label>') +
      '<label>رقم الموديل<input type="text" name="model" value="' + esc(it.model) + '"></label>' +
      '<label>الرف<input type="text" name="location" value="' + esc(it.location) + '" placeholder="C-3"></label>' +
      '<label class="wide">ملاحظات<textarea name="notes">' + esc(it.notes) + '</textarea></label>' +
      '<div class="wide box" style="margin:0"><b>رأسمال جديد؟</b> <span class="muted small">عبّي بس إذا تغيّر الرأسمال. القديم بيضل محفوظ.' + (id && it.cost != null ? ' هلق: ' + money(it.cost, it.currency) : '') + '</span>' +
      '<div class="form" style="margin-top:8px"><label>الرأسمال الجديد<input type="text" inputmode="decimal" dir="ltr" autocomplete="off" step="any" name="new_cost"></label><label>المورّد<input type="text" name="supplier" dir="rtl"></label></div></div>' +
      '<div class="wide" id="fe"></div>' +
      '<div class="wide actions"><button class="btn big teal" type="submit">حفظ</button><a class="btn big" href="' + (id ? '#item-' + id : '#stock') + '">إلغاء</a></div></form>';
    const seg = document.getElementById('seg');
    const fm = document.getElementById('f'), cbox = document.getElementById('codebox');
    if (cbox) {
      fm.cat.addEventListener('change', () => { cbox.hidden = fm.cat.value !== 'HRD'; if (!cbox.hidden) fm.code.focus(); });
      fm.code.addEventListener('input', () => { document.getElementById('codemsg').innerHTML = codeMsg(fm.code.value); });
    }
    const paint = () => { for (const b of seg.children) b.classList.toggle('on', b.dataset.c === cur); };
    seg.onclick = (e) => { const b = e.target.closest('[data-c]'); if (b) { cur = b.dataset.c; paint(); } };
    paint();
    document.getElementById('f').onsubmit = async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target).entries());
      body.currency = cur;
      if (id) body.id = id;
      if (!id && body.cat !== 'HRD') delete body.code;
      if (!id && body.code && codeUsed(body.code)) { document.getElementById('codemsg').innerHTML = codeMsg(body.code); fm.code.focus(); return; }
      try {
        const r = await api('POST', 'item', body);
        await boot();
        location.hash = '#item-' + r.id;
      } catch (err) { document.getElementById('fe').innerHTML = errBox(err); }
    };
  }

  // ---------- invoice / refund ----------
  function addToCart(kind, id) {
    const it = S.byId[id];
    if (!it) return;
    const ln = carts[kind].find((l) => l.id === id);
    if (ln) ln.qty = Number(ln.qty) + 1;
    else carts[kind].unshift({ id: id, qty: 1, price: it.price == null ? '' : it.price });
    keepCarts();
  }
  function totals(kind) {
    let usd = 0, lbp = 0;
    for (const l of carts[kind]) {
      const it = S.byId[l.id];
      const v = (Number(l.qty) || 0) * (Number(l.price) || 0);
      if (it && it.currency === 'LBP') lbp += v; else usd += v;
    }
    return { usd: usd, lbp: lbp, allUsd: usd + lbp / rate(), allLbp: usd * rate() + lbp };
  }
  // ---------- invoice side panel ----------
  function drawCart(flashId) {
    const el = document.getElementById('cart');
    const show = ui.cartOpen || carts.sale.length > 0;
    el.hidden = !show;
    if (!show) return;
    const lines = carts.sale;
    el.innerHTML = '<div class="row"><h2 class="grow">Invoice · فاتورة</h2><button class="btn" type="button" id="cclose" aria-label="Hide invoice">Hide · خبّي</button></div>' +
      '<div id="cmsg">' + (ui.cartMsg || '') + '</div>' +
      (lines.length ? '<label class="small"><b>Customer · الزبون <span class="muted">(needed for داين)</span></b><input id="ccust" type="text" list="custlist" autocomplete="off" placeholder="Write or choose a name" value="' + esc(ui.cartCust || '') + '"></label>' +
        '<datalist id="custlist">' + S.customers.map((c) => '<option value="' + esc(c.name) + '">').join('') + '</datalist>' +
        '<label class="small"><b>Note · ملاحظة</b><input id="cnote" type="text" placeholder="Taken by Ali for …" value="' + esc(ui.cartNote) + '"></label>' +
        '<div id="ctot"></div>' +
        '<div class="row" style="flex-wrap:nowrap"><button class="btn big primary grow" id="csave" data-p="cash" type="button" style="padding:0 10px">Save · paid<br>دفع</button>' +
        '<button class="btn big grow" id="ccredit" data-p="credit" type="button" style="padding:0 10px;background:#6b21a8;border-color:#6b21a8;color:#fff">Save as داين<br>دين</button></div>' : '') +
      (lines.length ? lines.map((l, i) => {
        const it = S.byId[l.id] || { name: '?', currency: 'USD' };
        return '<div class="cl' + (l.id === flashId ? ' flash' : '') + '"><div class="row" style="flex-wrap:nowrap;align-items:flex-start"><div class="nm grow" dir="rtl">' + esc(it.name) + '</div>' +
          '<button class="pm" type="button" data-del="' + i + '" aria-label="Remove">✕</button></div>' +
          '<div class="small muted">' + esc(it.code) + ' · ' + qtyTxt(it.qty) + ' in stock' + ((Number(l.qty) || 0) > Math.max(0, Number(it.qty) || 0) ? ' <b style="color:#b91c1c">⚠️ ما عنا هالقد بالمخزن</b>' : '') + '</div>' +
          '<div class="r"><button class="pm" type="button" data-pm="-1" data-i="' + i + '" aria-label="Less">−</button>' +
          '<input class="qty" type="text" inputmode="decimal" dir="ltr" autocomplete="off" step="any" min="0" data-i="' + i + '" data-f="qty" value="' + esc(l.qty) + '" aria-label="Quantity">' +
          '<button class="pm" type="button" data-pm="1" data-i="' + i + '" aria-label="More">+</button>' +
          '<span class="small">×</span><input class="price" type="text" inputmode="decimal" dir="ltr" autocomplete="off" step="any" min="0" data-i="' + i + '" data-f="price" value="' + esc(l.price) + '" aria-label="Price">' +
          '<span class="small">' + (it.currency === 'LBP' ? 'ل.ل' : '$') + '</span>' +
          '<span class="lt" id="clt' + i + '">' + money((Number(l.qty) || 0) * (Number(l.price) || 0), it.currency) + '</span></div></div>';
      }).join('') : '<p class="muted">Empty. Search on the left and press <b>+ Add</b> on an item. · فاضية</p>') +
      (lines.length ? '<button class="btn" id="cempty" type="button">Empty · فضّي</button>' : '') +
      '<a class="btn" href="#invoices">Past invoices · الفواتير السابقة</a>';
    drawCartTot();
    if (flashId) el.scrollTop = 0;
  }
  function drawCartTot() {
    const box = document.getElementById('ctot');
    if (!box || !carts.sale.length) { if (box) box.innerHTML = ''; return; }
    const t = totals('sale');
    const both = t.usd && t.lbp;
    box.innerHTML = '<div class="totals" style="margin-top:0"><div>Total · المجموع</div><div class="big">' +
      (t.lbp && !t.usd ? money(t.lbp, 'LBP') : money(both ? t.allUsd : t.usd, 'USD')) + '</div><div class="small">' +
      (both ? money(t.usd, 'USD') + ' + ' + money(t.lbp, 'LBP') + '<br>' : '') + 'In lira · بالليرة: ' + money(t.allLbp, 'LBP') + '</div></div>';
  }
  (function cartEvents() {
    const el = document.getElementById('cart');
    el.addEventListener('input', (e) => {
      const x = e.target;
      if (x.id === 'ccust') { ui.cartCust = x.value; return; }
      if (x.id === 'cnote') { ui.cartNote = x.value; return; }
      if (!x.dataset.f) return;
      const l = carts.sale[Number(x.dataset.i)];
      l[x.dataset.f] = x.value; keepCarts();
      const it = S.byId[l.id] || {};
      document.getElementById('clt' + x.dataset.i).textContent = money((Number(l.qty) || 0) * (Number(l.price) || 0), it.currency);
      drawCartTot();
    });
    el.addEventListener('click', async (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      ui.cartMsg = '';
      if (b.id === 'cclose') { ui.cartOpen = false; if (!carts.sale.length) drawCart(); else { el.hidden = true; } return; }
      if (b.dataset.pm) {
        const l = carts.sale[Number(b.dataset.i)];
        l.qty = Math.max(1, (Number(l.qty) || 0) + Number(b.dataset.pm)); keepCarts(); drawCart(); return;
      }
      if (b.dataset.del) { carts.sale.splice(Number(b.dataset.del), 1); keepCarts(); drawCart(); return; }
      if (b.id === 'cempty') { carts.sale = []; keepCarts(); drawCart(); return; }
      if (b.id === 'csave' || b.id === 'ccredit') {
        b.disabled = true;
        try {
          const credit = b.dataset.p === 'credit';
          if (credit && !(ui.cartCust || '').trim()) { document.getElementById('cmsg').innerHTML = errBox('Write the customer\'s name first · اكتب اسم الزبون'); b.disabled = false; document.getElementById('ccust').focus(); return; }
          const name = (ui.cartCust || '').trim();
          const r = await api('POST', 'invoice', { kind: 'sale', lines: carts.sale, customer: name, pay: credit ? 'credit' : 'cash', note: ui.cartNote || '' });
          carts.sale = []; ui.cartCust = ''; ui.cartNote = ''; keepCarts();
          await boot();
          const who = S.customers.find((c) => c.name.trim().toLowerCase() === name.toLowerCase()) || {};
          ui.cartMsg = credit ? '<div class="msg good">داين invoice #' + r.id + ' saved for <a href="#cust-' + who.id + '" style="text-decoration:underline">' + esc(name) + '</a>. · انسجلت عالدين</div>'
            : '<div class="msg good">Invoice #' + r.id + ' saved (paid). Stock updated. · انحفظت</div>';
          drawCart();
          if (/^#(home|find)?$/.test(location.hash || '')) viewHome();
        } catch (err) { document.getElementById('cmsg').innerHTML = errBox(err); b.disabled = false; }
      }
    });
  })();

  function viewInvoice(kind) {
    const isSale = kind === 'sale';
    V.innerHTML = '<div class="row"><h1 class="grow">' + (isSale ? 'New invoice · فاتورة جديدة' : 'Refund · مرتجع') + '</h1><a class="btn" href="#invoices">Past invoices · الفواتير السابقة</a></div>' +
      (isSale ? '' : '<p class="muted">Items on a refund go back into stock. The total is the money to give back. · البضاعة بترجع عالمخزون</p>') +
      '<div id="done"></div><div class="inv"><section class="left">' +
      '<label for="iq"><b>Add an item: search · ابحث عن صنف</b></label>' +
      '<div class="search"><input id="iq" type="text" autocomplete="off" placeholder="elb 25  ·  كوع 25"></div>' +
      '<div id="ires" class="results"></div></section><section class="right">' +
      '<div class="scroll"><table><thead><tr><th>Item · الصنف</th><th class="num">Qty · العدد</th><th class="num">Price · السعر</th><th class="num">Total</th><th></th></tr></thead><tbody id="lines"></tbody></table></div>' +
      '<div id="tot"></div>' +
      '<div class="form" style="margin-top:14px"><label>Customer (optional) · الزبون<input id="cust" type="text"></label><label>Note · ملاحظة<input id="note" type="text"></label>' +
      (isSale ? '' : '<label class="wide">Take it off a customer\'s tab? · من حساب الدين؟<select id="rcid"><option value="">No, give cash back · لا، كاش</option>' +
        S.customers.map((c) => '<option value="' + c.id + '">' + esc(c.name) + '</option>').join('') + '</select></label>') + '</div>' +
      '<div class="actions"><button class="btn big ' + (isSale ? 'primary' : 'red') + '" id="save" type="button">' + (isSale ? 'Save invoice · احفظ الفاتورة' : 'Save refund · احفظ المرتجع') + '</button>' +
      '<button class="btn big" id="empty" type="button">Empty · فضّي</button></div></section></div>';
    const iq = document.getElementById('iq');
    const ires = document.getElementById('ires');
    iq.addEventListener('input', () => {
      const q = iq.value.trim();
      if (!q) { ires.innerHTML = ''; return; }
      showResults(ires, search(q, ''), 25);
    });
    ires.onclick = (e) => {
      const b = e.target.closest('[data-add],[data-id]');
      if (!b) return;
      addToCart(kind, Number(b.dataset.add || b.dataset.id));
      iq.value = ''; ires.innerHTML = ''; drawLines(); iq.focus();
    };
    function drawTot() {
      const t = totals(kind);
      const both = t.usd && t.lbp;
      document.getElementById('tot').innerHTML = '<div class="totals"><div>' + (isSale ? 'Total to pay · المجموع' : 'Money to give back · المبلغ المرتجع') + '</div>' +
        '<div class="big">' + (t.lbp && !t.usd ? money(t.lbp, 'LBP') : money(both ? t.allUsd : t.usd, 'USD')) + '</div>' +
        '<div>' + (both ? 'Dollar items ' + money(t.usd, 'USD') + ' + lira items ' + money(t.lbp, 'LBP') + '<br>' : '') +
        'In lira · بالليرة: ' + money(t.allLbp, 'LBP') + ' <span class="small">(rate ' + rate().toLocaleString('en-US') + ')</span></div></div>';
    }
    function drawLines() {
      const lines = carts[kind];
      document.getElementById('lines').innerHTML = lines.length ? lines.map((l, i) => {
        const it = S.byId[l.id] || { name: '?', currency: 'USD' };
        return '<tr><td><div dir="rtl" style="text-align:start;font-weight:700">' + esc(it.name) + '</div><div class="small muted">' + esc(it.code) + (it.brand && it.brand !== 'عام' ? ' · <bdi>' + esc(it.brand) + '</bdi>' : '') + ' · ' + qtyTxt(it.qty) + ' in stock</div></td>' +
          '<td class="num"><input class="qty" type="text" inputmode="decimal" dir="ltr" autocomplete="off" step="any" min="0" data-i="' + i + '" data-f="qty" value="' + esc(l.qty) + '" aria-label="Quantity"></td>' +
          '<td class="num"><input class="price" type="text" inputmode="decimal" dir="ltr" autocomplete="off" step="any" min="0" data-i="' + i + '" data-f="price" value="' + esc(l.price) + '" aria-label="Price"> <span class="small">' + (it.currency === 'LBP' ? 'ل.ل' : '$') + '</span></td>' +
          '<td class="num" id="lt' + i + '">' + money((Number(l.qty) || 0) * (Number(l.price) || 0), it.currency) + '</td>' +
          '<td><button class="btn" type="button" data-del="' + i + '" aria-label="Remove">✕</button></td></tr>';
      }).join('') : '<tr><td colspan="5" class="muted">Empty. Search on the left and press an item to add it. · فاضية</td></tr>';
      drawTot();
    }
    const tb = document.getElementById('lines');
    tb.addEventListener('input', (e) => {
      const el = e.target;
      if (!el.dataset.f) return;
      const l = carts[kind][Number(el.dataset.i)];
      l[el.dataset.f] = el.value;
      keepCarts();
      const it = S.byId[l.id] || {};
      document.getElementById('lt' + el.dataset.i).textContent = money((Number(l.qty) || 0) * (Number(l.price) || 0), it.currency);
      drawTot();
    });
    tb.addEventListener('click', (e) => {
      const b = e.target.closest('[data-del]');
      if (!b) return;
      carts[kind].splice(Number(b.dataset.del), 1); keepCarts(); drawLines();
    });
    document.getElementById('empty').onclick = () => { carts[kind] = []; keepCarts(); drawLines(); };
    document.getElementById('save').onclick = async () => {
      const btn = document.getElementById('save');
      const done = document.getElementById('done');
      btn.disabled = true;
      try {
        const rc = document.getElementById('rcid');
        const rcid = rc ? rc.value : '';
        const r = await api('POST', 'invoice', { kind: kind, lines: carts[kind], customer: document.getElementById('cust').value, note: document.getElementById('note').value, pay: rcid ? 'credit' : 'cash', customer_id: rcid || null });
        carts[kind] = []; keepCarts();
        await boot();
        done.innerHTML = '<div class="msg good">' + (isSale ? 'Invoice' : 'Refund') + ' #' + r.id + ' saved. Stock updated. · انحفظت</div>';
        document.getElementById('cust').value = ''; document.getElementById('note').value = '';
        drawLines();
      } catch (e) { done.innerHTML = errBox(e); }
      btn.disabled = false;
    };
    drawLines();
    iq.focus();
  }
  async function viewInvoices() {
    let list;
    try { list = await api('GET', 'invoices'); } catch (e) { V.innerHTML = errBox(e); return; }
    V.innerHTML = '<h1>Past invoices · الفواتير السابقة</h1><p class="muted">Last 100 paid invoices and refunds. داين invoices are in <a href="#customers" style="text-decoration:underline">Customers · الدين</a>.</p><div class="scroll"><table><thead><tr><th>#</th><th>Date</th><th>Type</th><th>Customer</th><th class="num">Lines</th><th class="num">Total $</th><th class="num">Total ل.ل</th></tr></thead><tbody>' +
      (list.length ? list.map((i) => '<tr><td><a class="btn" href="#inv-' + i.id + '">#' + i.id + '</a> <a class="btn" href="#inv-' + i.id + '-edit">✏️ Edit · عدّل</a></td><td>' + esc((i.paid_date || i.date).slice(0, 16)) + '</td><td>' + (i.kind === 'refund' ? '<span class="neg">Refund · مرتجع</span>' : i.paid_date ? 'داين, paid · <span class="small">taken ' + esc(i.date.slice(0, 10)) + '</span>' : 'Sale · بيع') + '</td><td>' + (i.customer_id ? '<a href="#cust-' + i.customer_id + '" style="text-decoration:underline">' + esc(i.customer) + '</a> · دين' : esc(i.customer)) + '</td><td class="num">' + i.lines + '</td><td class="num">' + money(i.total_usd, 'USD') + '</td><td class="num">' + (i.total_lbp ? money(i.total_lbp, 'LBP') : '') + '</td></tr>').join('') : '<tr><td colspan="7" class="muted">No invoices yet</td></tr>') +
      '</tbody></table></div>';
  }
  async function viewInv(id) {
    let i;
    try { i = await api('GET', 'invoice/' + id); } catch (e) { V.innerHTML = errBox(e); return; }
    V.innerHTML = '<div class="row"><h1 class="grow">' + (i.kind === 'sale' ? 'Invoice' : 'Refund') + ' #' + i.id + '</h1><a class="btn big primary" href="#inv-' + i.id + '-edit">✏️ Edit / fix · عدّل</a></div>' +
      '<p class="muted">' + esc(i.date) + (i.customer ? ' · ' + esc(i.customer) : '') + (i.note ? ' · ' + esc(i.note) : '') + '</p>' +
      '<div class="scroll"><table><thead><tr><th>Item</th><th class="num">Qty</th><th class="num">Price</th><th class="num">Total</th></tr></thead><tbody>' +
      i.lines.map((l) => '<tr><td><a href="#item-' + l.item_id + '" dir="rtl">' + esc(l.name) + '</a></td><td class="num">' + qtyTxt(l.qty) + '</td><td class="num">' + money(l.price, l.currency) + '</td><td class="num">' + money(l.qty * l.price, l.currency) + '</td></tr>').join('') +
      '</tbody></table></div><div class="totals"><div class="big">' + money(i.total_usd, 'USD') + (i.total_lbp ? ' + ' + money(i.total_lbp, 'LBP') : '') + '</div></div>' +
      '<div class="row noprint" style="gap:10px;flex-wrap:wrap;margin-top:14px;align-items:center"><label class="row" style="gap:8px;font-size:18px">تاريخ الفاتورة<input type="text" id="ipd" dir="ltr" value="' + esc(((i.paid_date || i.date || '').slice(0, 10)).split('-').reverse().join('/')) + '" style="width:150px;font-size:20px"></label>' +
      '<button class="btn big primary" id="ipr" type="button">🖨 اطبع الفاتورة</button>' +
      '<button class="btn big primary" id="idl" type="button" style="background:#15803d;border-color:#15803d">⬇️ نزّل الفاتورة عالجهاز (PDF)</button></div><div id="idlmsg" class="noprint" dir="rtl" style="font-size:18px;margin-top:8px"></div>';
    const invDoc = () => {
      const sg = i.kind === 'sale' ? 1 : -1;
      const owing = i.pay === 'credit' && !i.paid_date && sg > 0;
      const tot = balTxt(i.total_usd || 0, i.total_lbp || 0);
      return '<div id="cpdoc" dir="rtl">' + CP_HEAD +
        '<div class="cp-mid"><div>' + (i.customer ? '<div class="cp-lbl">الزبون</div><div class="cp-cust"><bdi>' + esc(i.customer) + '</bdi></div>' : '') + '</div>' +
        '<table class="cp-meta">' + (sg < 0 ? '<tr><th colspan="2">مرتجع</th></tr>' : '') + '<tr><th>رقم الفاتورة</th><td dir="ltr">#' + i.id + '</td></tr><tr><th>التاريخ</th><td dir="ltr">' + esc(document.getElementById('ipd').value) + '</td></tr></table></div>' +
        '<div class="cp-box"><table class="cp-tab"><thead><tr><th>الصنف</th><th>الوصف</th><th>ملاحظة</th><th class="num">سعر القطعة</th><th class="num">العدد</th><th class="num">المبلغ</th></tr></thead><tbody>' +
        i.lines.map((l, k) => '<tr><td><bdi>' + esc(l.name) + '</bdi></td><td>' + esc(l.notes || '') + '</td><td>' + (k ? '' : esc(i.note || '')) + '</td><td class="num" dir="ltr">' + money(l.price, l.currency) + '</td><td class="num" dir="ltr">' + qtyTxt(l.qty) + '</td><td class="num" dir="ltr">' + money(l.qty * l.price, l.currency) + '</td></tr>').join('') +
        '</tbody></table><div class="cp-notes"></div>' +
        '<div class="cp-foot"><div></div><table class="cp-sum"><tr><th>المجموع</th><td dir="ltr">' + tot + '</td></tr>' +
        '<tr><th>المدفوع</th><td dir="ltr">' + (owing ? '0' : tot) + '</td></tr><tr class="cp-due"><th>الباقي</th><td dir="ltr">' + (owing ? tot : '0') + '</td></tr></table></div></div></div>' + CP_CSS;
    };
    document.getElementById('idl').onclick = (e) => savePdf(invDoc(), 'فاتورة ' + i.id + (i.customer ? ' ' + i.customer : '') + ' ' + document.getElementById('ipd').value.replace(/\//g, '-'), document.getElementById('idlmsg'), e.currentTarget);
    document.getElementById('ipr').onclick = () => {
      const doc = document.createElement('div');
      doc.className = 'printsheet';
      doc.innerHTML = invDoc() + '<style>@media screen{.printsheet{display:none}}@media print{body>*:not(.printsheet){display:none!important}}</style>';
      document.body.appendChild(doc);
      const done = () => { doc.remove(); window.removeEventListener('afterprint', done); };
      window.addEventListener('afterprint', done);
      window.print();
    };
  }

  async function viewInvEdit(id) {
    const by = (x) => document.getElementById(x);
    let p;
    try { p = await api('GET', 'invoice/' + id); } catch (e) { V.innerHTML = errBox(e); return; }
    const L = p.lines.map((l) => ({ id: l.id, item_id: l.item_id, name: l.name, qty: l.qty, price: l.price == null ? '' : l.price, currency: l.currency }));
    const title = (p.kind === 'refund' ? 'Fix refund · تعديل المرتجع' : 'Fix invoice · تعديل الفاتورة') + ' #' + p.id;
    const credit = p.pay === 'credit';
    V.innerHTML = '<h1>' + title + '</h1><p class="muted">' + esc(p.date.slice(0, 16)) + (p.customer ? ' · ' + esc(p.customer) : '') + (credit ? ' · داين' : '') + '. Change a number, take a line off with ✕, or add a missing item. Stock is fixed by the difference when you press Save. · غيّر الأرقام، شيل سطر بـ ✕، أو زيد صنف، وبعدين احفظ.</p>' +
      (credit ? '<div class="msg" style="background:#fff4d6;border:1px solid #f59e0b">This is a داين invoice: the customer\'s tab changes with the new total. · حساب الزبون بيتغيّر</div>' : '') +
      '<div id="pmsg"></div><div class="form" style="max-width:900px;grid-template-columns:minmax(0,1fr)"><label>Note · ملاحظة<input type="text" id="enote" value="' + esc(p.note || '') + '"></label></div>' +
      '<div class="scroll"><table><thead><tr><th>Item · الصنف</th><th class="num">Qty · العدد</th><th class="num">Price · السعر</th><th class="num">Total</th><th></th></tr></thead><tbody id="elines"></tbody></table></div>' +
      '<div id="etot" style="margin:10px 0;font-size:24px;font-weight:800"></div>' +
      '<div class="box" style="max-width:900px"><b>➕ Add a missing item · زيد صنف</b><input type="search" id="eq" placeholder="Search · دوّر" style="width:100%;margin-top:8px;font-size:20px;padding:10px 14px;border-radius:10px"><div id="eres"></div></div>' +
      '<div class="actions" style="margin-top:18px;gap:12px;display:flex;flex-wrap:wrap"><button class="btn big teal" id="esave" type="button">💾 Save changes · احفظ التعديل</button><a class="btn big" href="#inv-' + p.id + '">Cancel · إلغاء</a>' +
      '<button class="btn big" id="edel" type="button" style="color:#9f1239;border-color:#f3c2cc;margin-inline-start:auto">🗑 Delete this invoice · امسح الفاتورة</button></div>';
    const tb = by('elines');
    const draw = () => {
      let tu = 0, tl = 0;
      tb.innerHTML = L.map((l, i) => {
        const t = (Number(l.qty) || 0) * (Number(l.price) || 0);
        if (l.currency === 'LBP') tl += t; else tu += t;
        return '<tr><td dir="rtl">' + esc(l.name) + (l.id ? '' : ' <span class="pill orange">added</span>') + '</td>' +
          '<td class="num"><input class="qty" data-i="' + i + '" data-f="qty" type="text" inputmode="decimal" dir="ltr" autocomplete="off" value="' + esc(l.qty) + '" style="width:90px"></td>' +
          '<td class="num"><input class="price" data-i="' + i + '" data-f="price" type="text" inputmode="decimal" dir="ltr" autocomplete="off" value="' + esc(l.price) + '" style="width:120px"> ' + (l.currency === 'LBP' ? 'ل.ل' : '$') + '</td>' +
          '<td class="num">' + money(t, l.currency) + '</td><td><button class="btn" type="button" data-x="' + i + '" title="Take this line off" style="color:#9f1239">✕</button></td></tr>';
      }).join('') || '<tr><td colspan="5" class="muted">No lines. Add an item, or delete the invoice.</td></tr>';
      by('etot').innerHTML = 'Total · المجموع: ' + money(tu, 'USD') + (tl ? ' + ' + money(tl, 'LBP') : '');
    };
    tb.addEventListener('change', (e) => { const el = e.target; if (el.dataset.f) { L[el.dataset.i][el.dataset.f] = el.value.trim(); draw(); } });
    tb.addEventListener('click', (e) => { const x = e.target.closest('[data-x]'); if (x) { L.splice(Number(x.dataset.x), 1); draw(); } });
    const eq = by('eq'), er = by('eres');
    eq.oninput = () => {
      const q = eq.value.trim();
      er.innerHTML = q ? search(q).slice(0, 15).map((it) => '<div class="row" style="padding:6px 0;border-bottom:1px solid #e5e7eb"><span class="grow" dir="rtl">' + esc(it.name) + (it.brand && it.brand !== 'عام' ? ' · ' + esc(it.brand) : '') + ' <span class="muted">' + money(it.price, it.currency) + '</span></span><button class="btn primary" type="button" data-add="' + it.id + '">+ Add · زيد</button></div>').join('') : '';
    };
    er.onclick = (e) => {
      const b = e.target.closest('[data-add]'); if (!b) return;
      const it = S.items.find((x) => x.id === Number(b.dataset.add)); if (!it) return;
      L.push({ item_id: it.id, name: it.name, qty: 1, price: it.price == null ? '' : it.price, currency: it.currency || 'USD' });
      eq.value = ''; er.innerHTML = ''; draw();
    };
    by('esave').onclick = async () => {
      const btn = by('esave'); btn.disabled = true;
      try {
        await api('POST', 'invoice/' + p.id + '/edit', { note: by('enote').value, lines: L.map((l) => ({ id: l.id, item_id: l.item_id, name: l.name, qty: l.qty, price: l.price })) });
        await boot(); location.hash = p.customer_id && p.pay === 'credit' && !p.paid_date ? '#cust-' + p.customer_id : '#inv-' + p.id;
      } catch (e) { by('pmsg').innerHTML = errBox(e); window.scrollTo(0, 0); btn.disabled = false; }
    };
    by('edel').onclick = () => {
      const d = dialog('<h2>Delete this invoice? · بدك تمسح هالفاتورة؟</h2><p>#' + p.id + (p.customer ? ' · ' + esc(p.customer) : '') + ' · ' + money(p.total_usd, 'USD') + (p.total_lbp ? ' + ' + money(p.total_lbp, 'LBP') : '') + '</p><p class="small muted">' + (p.kind === 'refund' ? 'The items it put back are taken off the stock again.' : 'The items go back into the stock. · البضاعة بترجع عالمخزون') + (credit ? ' The customer\'s tab changes too.' : '') + '</p><div id="de"></div>' +
        '<div class="actions"><button class="btn big" type="button" id="dno">No, keep it · لا، خلّيها</button><button class="btn big" type="button" id="dyes" style="background:#9f1239;border-color:#9f1239;color:#fff">Yes, delete · إيه، امسح</button></div>');
      d.querySelector('#dno').onclick = closeDialog;
      d.querySelector('#dyes').onclick = async () => {
        try { await api('POST', 'invoice/' + p.id + '/edit', { delete: true }); closeDialog(); await boot(); location.hash = p.customer_id && p.pay === 'credit' && !p.paid_date ? '#cust-' + p.customer_id : '#invoices'; } catch (e) { d.querySelector('#de').innerHTML = errBox(e); }
      };
    };
    draw();
  }

  // ---------- stock ----------
  async function viewStock() {
    let all;
    try { all = await api('GET', 'stock'); } catch (e) { V.innerHTML = errBox(e); return; }
    await loadMap();
    const placeOpts = '<option value="">All places · كل الأماكن</option><option value="on">📍 On a shelf · عالرفوف</option><option value="none">❓ No shelf yet · بلا مكان</option>' +
      MAPS.map((g) => '<optgroup label="' + esc(g.name) + '">' + g.shapes.filter((x) => x.kind === 'shelf' && x.letter).map((x) => { const v = g.id + '|' + x.letter; return '<option value="' + esc(v) + '"' + (v === ui.stockPlace ? ' selected' : '') + '>' + esc(shelfName(g.id, x)) + '</option>'; }).join('') + '</optgroup>').join('');
    V.innerHTML = '<h1>Stock · المخزون</h1><div class="toolbar">' +
      '<a class="btn primary" href="#purchase">Supplier invoice · فاتورة مورّد</a><a class="btn" href="#purchases">Supplier invoices list · فواتير الموردين</a><a class="btn teal" href="#new">+ New item · صنف جديد</a>' +
      '<a class="btn" href="#map">🗺 Shop map · الخريطة</a><a class="btn primary" href="3d/garage.html">🧊 3D garage · الكاراج 3D</a><a class="btn" href="#places">📍 Put items on shelves · رتّب</a><button class="btn" id="phx" type="button">📱 Phone file · ملف للتلفون</button>' +
      '<a class="btn" href="#invoices">Past invoices · الفواتير</a><button class="btn" id="bk" type="button">Backup now · نسخة احتياطية</button><a class="btn" href="#deleted">🗑 Deleted items · الممسوحين</a><a class="btn primary" href="#sync">🔄 Sync with phone · مزامنة</a></div>' +
      '<div id="bkm"></div><div class="search" style="margin-top:12px"><input id="sq" type="search" placeholder="🔍 Search an item to see its cost · ابحث عن صنف" value="' + esc(ui.stockQ) + '" autocomplete="off" aria-label="Search stock"></div>' +
      '<div class="row" style="margin:12px 0">' +
      '<select id="sc" aria-label="Category" style="max-width:340px"><option value="">All categories · كل الفئات</option>' + S.cats.map((c) => '<option value="' + esc(c.code) + '"' + (c.code === ui.stockCat ? ' selected' : '') + '>' + esc(c.ar + ' · ' + c.en) + '</option>').join('') + '</select>' +

      '<select id="sp" aria-label="Shelf" style="max-width:340px">' + placeOpts + '</select>' +
      '<label class="row" style="gap:6px"><input id="sz" type="checkbox"' + (ui.stockZero ? ' checked' : '') + ' style="width:24px;height:24px"> Only 0 or less · الخالص</label></div>' +
      '<div id="sum" class="box" style="margin-bottom:12px"></div><div class="scroll"><table><thead><tr><th>Code</th><th>Item · الصنف</th><th>Brand</th><th class="num">Qty</th><th class="num">Price</th><th class="num">Cost</th><th>Shelf</th></tr></thead><tbody id="st"></tbody></table></div><p id="more" class="muted"></p>';
    for (const r of all) r.h = norm([r.name, r.code, r.brand, (S.byId[r.id] || {}).en, locTxt(r.location)].join(' '));
    const draw = () => {
      ui.stockCat = document.getElementById('sc').value;
      ui.stockQ = document.getElementById('sq').value;
      ui.stockZero = document.getElementById('sz').checked;
      ui.stockPlace = document.getElementById('sp').value;
      const words = norm(ui.stockQ).split(' ').filter(Boolean);
      const pl = ui.stockPlace, plG = pl.includes('|') ? pl.split('|')[0] : '', plL = pl.includes('|') ? pl.split('|')[1] : '';
      const placeOk = (r) => {
        if (!pl) return true;
        if (pl === 'on') return !!r.location;
        if (pl === 'none') return !r.location;
        const p = parseLoc(r.location);
        return !!p && p.g === plG && p.letter === plL;
      };
      let list = all.filter((r) => (!ui.stockCat || r.cat === ui.stockCat) && (!ui.stockZero || (r.qty <= 0 && !(S.byId[r.id] || {}).never)) && placeOk(r) && words.every((w) => r.h.includes(w)));
      if (plL) list = list.slice().sort((a, b) => ((parseLoc(a.location) || {}).level ?? -1) - ((parseLoc(b.location) || {}).level ?? -1));
      let valUsd = 0, valLbp = 0, zero = 0, noCost = 0;
      for (const r of list) {
        if (r.qty <= 0 && !(S.byId[r.id] || {}).never) zero++;
        if (r.cost == null) noCost++;
        else if (r.qty > 0) { if (r.currency === 'LBP') valLbp += r.qty * r.cost; else valUsd += r.qty * r.cost; }
      }
      document.getElementById('sum').innerHTML = '<b>' + list.length + '</b> items · <b>' + zero + '</b> with 0 or less · <span class="muted small">' + noCost + ' items have no cost yet</span>';
      const shown = list.slice(0, 300);
      document.getElementById('st').innerHTML = shown.map((r) => '<tr><td><a class="btn" href="#item-' + r.id + '">' + esc(r.code) + '</a></td><td dir="rtl" style="text-align:start">' + esc(r.name) + '</td><td>' + esc(r.brand) + '</td><td class="num' + (r.qty <= 0 ? ' neg' : '') + '">' + qtyTxt(r.qty) + '</td><td class="num">' + money(r.price, r.currency) + '</td><td class="num"><button class="btn" type="button" data-eye="' + r.id + '" aria-label="Show cost" style="min-height:40px;padding:0 10px">' + EYE + '</button></td><td>' + esc(locTxt(r.location)) + '</td></tr>').join('');
      document.getElementById('more').textContent = list.length > 300 ? 'Showing the first 300. Choose a category or filter to see the rest.' : '';
    };
    { const sq = document.getElementById('sq'); sq.focus(); sq.setSelectionRange(sq.value.length, sq.value.length); }
    document.getElementById('phx').onclick = async () => {
      const m = document.getElementById('bkm');
      m.innerHTML = '<div class="msg" style="background:#eef3fb">Making the phone file… · عم نعمل الملف</div>';
      try {
        const r = await api('POST', 'phone-export');
        m.innerHTML = '<div class="msg good"><b>Phone file ready</b> (' + r.items + ' items, ' + r.size_kb + ' KB, no costs inside). It is in the folder <b>shop-program\\for-phone</b>, named <b>prices.html</b>. Copy it to the phone. Make it again after you change prices or places. · الملف جاهز بمجلد for-phone</div>';
      } catch (e) { m.innerHTML = errBox(e); }
    };
    document.getElementById('st').onclick = (e) => {
      const b = e.target.closest('[data-eye]');
      if (!b) return;
      const r = all.find((x) => String(x.id) === b.dataset.eye);
      if (b.dataset.on) { b.dataset.on = ''; b.innerHTML = EYE; return; }
      b.dataset.on = '1';
      b.textContent = r.cost == null ? '—' : money(r.cost, r.currency);
    };
    document.getElementById('sc').onchange = draw;
    document.getElementById('sq').oninput = draw;
    document.getElementById('sz').onchange = draw;
    document.getElementById('sp').onchange = draw;
    document.getElementById('bk').onclick = async () => {
      try { const r = await api('POST', 'backup'); document.getElementById('bkm').innerHTML = '<div class="msg good">Backup saved in the "backups" folder: ' + esc(r.file) + '</div>'; } catch (e) { document.getElementById('bkm').innerHTML = errBox(e); }
    };
    draw();
  }

  // ---------- credit customers (الدين) ----------
  const owes = (c) => (c.usd > 0.004 || c.lbp > 0.5);
  const balTxt = (u, l) => {
    const parts = [];
    if (Math.abs(u) > 0.004) parts.push(money(u, 'USD'));
    if (Math.abs(l) > 0.5) parts.push(money(l, 'LBP'));
    return parts.length ? parts.join(' + ') : '0';
  };
  async function viewCustomers() {
    try { S.customers = await api('GET', 'customers'); } catch (e) { V.innerHTML = errBox(e); return; }
    const r = rate();
    const list = S.customers.slice().sort((a, b) => (b.usd + b.lbp / r) - (a.usd + a.lbp / r) || a.name.localeCompare(b.name));
    const totU = list.reduce((s, c) => s + Math.max(0, c.usd), 0), totL = list.reduce((s, c) => s + Math.max(0, c.lbp), 0);
    V.innerHTML = '<div class="row"><h1 class="grow">Customers on credit · الدين</h1><a class="btn teal big" href="#cust-new">+ New customer · زبون جديد</a></div>' +
      '<div class="box muted small">To add a داين invoice: open the customer and press "New داين invoice", or add items in the invoice panel and press "Save as داين".</div>' +
      '<div class="box"><b>Total owed to you · <bdi>مجموع الدين</bdi>:</b> <bdi style="font-size:24px;font-weight:800">' + balTxt(totU, totL) + '</bdi> · ' + list.filter(owes).length + ' customers owe money. The list starts with who owes the most.</div>' +
      '<div class="search"><input id="cq" type="text" placeholder="Search name or phone · ابحث" value="' + esc(ui.custQ) + '"></div>' +
      '<div id="cl" class="results"></div>';
    const draw = () => {
      ui.custQ = document.getElementById('cq').value;
      const w = norm(ui.custQ);
      const shown = list.filter((c) => !w || norm(c.name + ' ' + c.phone).includes(w));
      document.getElementById('cl').innerHTML = shown.length ? shown.map((c) => '<div class="res"><a class="open" href="#cust-' + c.id + '"><div><div class="n">' + esc(c.name) + '</div><div class="m">' + esc(c.phone || 'no phone') + (c.last ? ' · last: ' + esc(c.last.slice(0, 10)) : '') + '</div></div>' +
        '<div class="p' + (owes(c) ? '' : ' muted') + '">' + (owes(c) ? balTxt(c.usd, c.lbp) : 'Settled · خالص') + '</div></a></div>').join('') :
        '<p class="muted">No customers yet. Press "+ New customer" to add one.</p>';
    };
    document.getElementById('cq').oninput = draw;
    draw();
  }
  async function viewCustEdit(id) {
    let c = { name: '', phone: '', note: '' };
    if (id) { try { c = await api('GET', 'customer/' + id); } catch (e) { V.innerHTML = errBox(e); return; } }
    V.innerHTML = '<h1>' + (id ? 'Edit customer · تعديل' : 'New customer · زبون جديد') + '</h1><form class="form" id="cf" autocomplete="off">' +
      '<label>Name · الاسم<input type="text" name="name" dir="auto" value="' + esc(c.name) + '" required></label>' +
      '<label>Phone (optional) · التلفون<input type="text" name="phone" inputmode="tel" value="' + esc(c.phone) + '"></label>' +
      '<label class="wide">General note (optional) · ملاحظة عامة<textarea name="note" placeholder="Plumber, works with Ali…">' + esc(c.note) + '</textarea></label>' +
      '<div class="wide" id="ce"></div><div class="wide actions"><button class="btn big teal" type="submit">Save · حفظ</button><a class="btn big" href="' + (id ? '#cust-' + id : '#customers') + '">Cancel · إلغاء</a></div></form>';
    document.getElementById('cf').onsubmit = async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target).entries());
      if (id) body.id = id;
      try {
        const r = await api('POST', 'customer', body);
        S.customers = await api('GET', 'customers');
        location.hash = '#cust-' + r.id;
      } catch (err) { document.getElementById('ce').innerHTML = errBox(err); }
    };
  }
  async function viewCust(id) {
    let c;
    try { c = await api('GET', 'customer/' + id); } catch (e) { V.innerHTML = errBox(e); return; }
    const ev = c.events.slice().reverse();
    const what = (e) => {
      if (e.type === 'payment') return '<b>Payment · دفعة</b>';
      const paid = e.type !== 'sale' ? '' : e.paid_date ? '<div class="small" style="color:var(--green);font-weight:700">Paid ' + esc(e.paid_date.slice(0, 16)) + ' ✓ · مدفوعة</div>' :
        '<div class="noprint" style="display:flex;gap:8px;flex-wrap:wrap;margin:4px 0"><button class="btn" type="button" data-paid="' + e.id + '" style="min-height:44px">Mark paid · صارت مدفوعة</button>' +
        '<a class="btn" href="#inv-' + e.id + '-edit" style="min-height:44px">✏️ عدّل الفاتورة</a></div>';
      return '<a href="#inv-' + e.id + '" style="font-weight:700;text-decoration:underline">' + (e.type === 'sale' ? 'Took items' : 'Returned items') + ' #' + e.id + '</a>' + paid +
        '<div class="small">' + e.lines.map((l) => '<bdi>' + esc(l.name) + '</bdi> × ' + qtyTxt(l.qty) + ' (' + money(l.price, l.currency) + ')').join('<br>') + '</div>';
    };
    const amt = (e) => {
      if (e.type === 'payment') return '<span style="color:var(--green);font-weight:800">− ' + money(e.amount, e.currency) + '</span>';
      const s = e.type === 'sale' ? '+ ' : '− ';
      return '<b>' + s + balTxt(e.total_usd || 0, e.total_lbp || 0) + '</b>';
    };
    V.innerHTML = '<div class="row noprint"><a class="btn" href="#customers">← All customers · كل الزباين</a><span class="grow"></span>' +
      '<a class="btn" href="#cust-edit-' + c.id + '">Edit · تعديل</a><button class="btn" id="pr" type="button">Print · طباعة</button></div>' +
      '<a class="btn big primary noprint" href="#cust-' + c.id + '-print" style="margin-top:12px;width:100%;justify-content:center">🧾 فاتورة الدين للطباعة أو التنزيل</a>' +
      '<h1 style="margin-top:12px">' + esc(c.name) + '</h1><div class="muted">' + esc(c.phone || '') + (c.note ? ' · ' + esc(c.note) : '') + '</div>' +
      '<div class="printonly"><img src="logo.svg" alt="THE TOOLS DEPOT" style="height:90px;display:block;margin:0 0 6px auto"></div><div class="printonly muted small">' + esc(S.settings.shop_name || '') + ' · ' + esc(S.settings.shop_name_ar || '') + ' · Statement printed ' + new Date().toLocaleString('en-GB') + '</div>' +
      '<div class="cards" style="margin-top:14px"><div class="card c1"><div>Still owes · الباقي عليه</div><div class="v">' + (owes(c) ? balTxt(c.usd, c.lbp) : '0') + '</div>' +
      '<div class="small">' + (owes(c) ? 'about ' + money(c.usd + c.lbp / rate(), 'USD') + ' in total' : 'Settled · خالص') + '</div></div>' +
      '<div class="noprint" style="display:flex;flex-direction:column;gap:10px"><button class="btn big primary" id="take" type="button">New داين invoice · فاتورة داين</button>' +
      '<button class="btn big teal" id="pay" type="button">Payment · دفعة</button></div></div>' +
      '<h2 style="margin-top:18px">Statement · كشف حساب</h2><div class="scroll"><table><thead><tr><th>Date</th><th>What · شو</th><th>Note · ملاحظة</th><th class="num">Amount</th><th class="num">Balance · الباقي</th></tr></thead><tbody>' +
      (ev.length ? ev.map((e) => '<tr><td>' + esc(e.date.slice(0, 16)) + '</td><td>' + what(e) + '</td><td>' + esc(e.note) + '</td><td class="num">' + amt(e) + '</td><td class="num">' + balTxt(e.bal_usd, e.bal_lbp) + '</td></tr>').join('') :
        '<tr><td colspan="5" class="muted">Nothing yet</td></tr>') + '</tbody></table></div>';
    document.getElementById('pr').onclick = () => window.print();
    V.querySelector('table').addEventListener('click', (ev2) => {
      const b = ev2.target.closest('[data-paid]');
      if (!b) return;
      const d = dialog('<h2>Invoice #' + esc(b.dataset.paid) + ' is paid? · انْدفعت؟</h2><p>It will be taken off the balance of ' + esc(c.name) + ' and move to Past invoices with today\'s date.</p><div id="mpe"></div>' +
        '<div class="actions"><button class="btn big teal" id="mpy" type="button">Yes, paid · نعم</button><button class="btn big" id="mpn" type="button">Cancel · إلغاء</button></div>');
      d.querySelector('#mpn').onclick = closeDialog;
      d.querySelector('#mpy').onclick = async () => {
        try { await api('POST', 'invoice/' + b.dataset.paid + '/paid'); closeDialog(); viewCust(c.id); } catch (e) { d.querySelector('#mpe').innerHTML = errBox(e); }
      };
    });
    document.getElementById('take').onclick = () => { ui.cartCust = c.name; ui.cartOpen = true; location.hash = '#home'; };
    document.getElementById('pay').onclick = () => {
      let cur = c.usd > 0.004 || !(c.lbp > 0.5) ? 'USD' : 'LBP';
      const d = dialog('<h2>Payment from ' + esc(c.name) + ' · دفعة</h2><p>Still owes: <b>' + balTxt(c.usd, c.lbp) + '</b></p>' +
        '<div class="form" style="grid-template-columns:minmax(0,1fr)"><label>Amount paid · المبلغ<input id="pa" type="text" inputmode="decimal" dir="ltr" autocomplete="off" step="any"></label>' +
        '<span class="seg" id="pc"><button type="button" data-c="USD">$ Dollar</button><button type="button" data-c="LBP">ل.ل Lira</button></span>' +
        '<label>Note · ملاحظة<input id="pn" type="text" placeholder="Paid by his son…"></label></div><div id="pe"></div>' +
        '<div class="actions"><button class="btn big teal" id="ps" type="button">Save payment · حفظ</button><button class="btn big" id="px" type="button">Cancel · إلغاء</button></div>');
      const seg = d.querySelector('#pc');
      const paint = () => { for (const b of seg.children) b.classList.toggle('on', b.dataset.c === cur); };
      seg.onclick = (e) => { const b = e.target.closest('[data-c]'); if (b) { cur = b.dataset.c; paint(); } };
      paint();
      d.querySelector('#pa').focus();
      d.querySelector('#px').onclick = closeDialog;
      d.querySelector('#ps').onclick = async () => {
        try {
          await api('POST', 'payment', { customer_id: c.id, amount: d.querySelector('#pa').value, currency: cur, note: d.querySelector('#pn').value });
          closeDialog(); viewCust(c.id);
        } catch (e) { d.querySelector('#pe').innerHTML = errBox(e); }
      };
    };
  }

  // printed invoices: the shop logo (THE TOOLS DEPOT, logo C, Nidaa 20 Dec) on the top right, no big title (Nidaa)
  const CP_HEAD = '<div class="cp-top"><img class="cp-logo" src="logo.svg" alt="THE TOOLS DEPOT"></div>';
  const CP_CSS = '<style>#cpdoc{background:#fff;color:#000;padding:22px;margin-top:10px;border:1px solid #ccc;font-size:16px}' +
      '.cp-top{display:flex;justify-content:space-between;align-items:center;gap:12px;border-bottom:3px solid #e0522a;padding-bottom:12px}.cp-logo{height:110px;max-width:65%;object-fit:contain}.cp-shop{font-size:22px;font-weight:800}.cp-title{font-size:40px;font-weight:800;letter-spacing:4px}' +
      '.cp-mid{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;margin:26px 0 14px}.cp-lbl{color:#555}.cp-cust{font-size:20px;font-weight:800}' +
      '.cp-mid>div:first-child{flex:1 1 auto}.cp-meta{width:auto!important;flex:0 0 auto;border-collapse:collapse}.cp-meta th,.cp-meta td{border:0!important;white-space:nowrap}.cp-meta th{text-align:start;padding:3px 0 3px 18px}.cp-meta td{text-align:left;padding:3px 0}' +
      '.cp-box{border:2px solid #000}.cp-tab{width:100%;border-collapse:collapse}.cp-tab th{background:#e9ecef;border-bottom:2px solid #000;padding:8px;text-align:start}.cp-tab td{padding:7px 8px;text-align:start;vertical-align:top}.cp-tab .num{text-align:left}' +
      '.cp-notes{min-height:40px;padding:10px 8px;border-top:1px solid #000}.cp-foot{display:grid;grid-template-columns:1fr minmax(240px,45%);border-top:2px solid #000}.cp-sum{border-collapse:collapse;border-right:2px solid #000}' +
      '.cp-sum th{text-align:start;padding:7px 10px}.cp-sum td{text-align:left;padding:7px 10px;font-weight:700}.cp-due{border-top:2px solid #000;font-size:19px}' +
      '@media print{#cpdoc{border:0!important;padding:0!important}}</style>';

  // ---------- one customer's دين as one invoice, to print or save as PDF (Nidaa, 20 Dec) ----------
  async function viewCustPrint(id) {
    let c;
    try { c = await api('GET', 'customer/' + id); } catch (e) { V.innerHTML = errBox(e); return; }
    if (ui.custPrintFor !== id) { ui.custPrintFor = id; ui.custPrintDate = ''; }
    const all = ui.custPrintAll === true;
    const invs = c.events.filter((e) => e.type !== 'payment' && (all || !(e.type === 'sale' && e.paid_date)));
    const pays = c.events.filter((e) => e.type === 'payment');
    const t = { USD: 0, LBP: 0 };
    let n = 0;
    // returns (مرتجع) are not shown as lines: each item shows what is left after its returns, and fully returned items are left out (Nidaa)
    const groups = new Map();
    for (const e of invs) {
      const sg = e.type === 'sale' ? 1 : -1;
      for (const l of e.lines) {
        const key = (l.item_id || l.name) + '|' + (l.currency === 'LBP' ? 'LBP' : 'USD');
        const g = groups.get(key) || { name: l.name, notes: l.notes || '', currency: l.currency === 'LBP' ? 'LBP' : 'USD', qty: 0, amt: 0, price: l.price, inote: [] };
        if (sg > 0 && (e.note || '').trim() && !g.inote.includes(e.note.trim())) g.inote.push(e.note.trim());
        g.qty += sg * (Number(l.qty) || 0); g.amt += sg * (Number(l.qty) || 0) * (Number(l.price) || 0);
        if (sg > 0) g.price = l.price;
        groups.set(key, g);
      }
    }
    const kept = [...groups.values()].filter((g) => g.qty > 0.0001);
    for (const g of groups.values()) t[g.currency] += g.amt;
    n = kept.length;
    const rowsH = kept.map((g) => {
      const unit = Math.abs(g.amt - g.qty * g.price) < 0.005 ? g.price : g.amt / g.qty;
      return '<tr><td><bdi>' + esc(g.name) + '</bdi></td><td>' + esc(g.notes) + '</td><td>' + esc(g.inote.join('، ')) + '</td>' +
        '<td class="num" dir="ltr">' + money(unit, g.currency) + '</td><td class="num" dir="ltr">' + qtyTxt(g.qty) + '</td><td class="num" dir="ltr">' + money(g.amt, g.currency) + '</td></tr>';
    }).join('');
    const notes = invs.filter((e) => e.type === 'sale' && (e.note || '').trim()).map((e) => '<div>فاتورة <span dir="ltr">#' + e.id + '</span>: ' + esc(e.note) + '</div>').join('');
    const pu = pays.filter((p) => p.currency === 'USD').reduce((a, p) => a + p.amount, 0), pl = pays.filter((p) => p.currency !== 'USD').reduce((a, p) => a + p.amount, 0);
    // a paid invoice was settled by its own payment: when the paid invoices are not shown, leave those payments out too
    let shu = pu, shl = pl;
    if (!all) for (const e of c.events) if (e.type === 'sale' && e.paid_date) { shu -= e.total_usd || 0; shl -= e.total_lbp || 0; }
    shu = Math.max(0, Math.round(shu * 100) / 100); shl = Math.max(0, Math.round(shl));
    const today = new Date().toLocaleDateString('en-GB');
    const nos = invs.filter((e) => e.type === 'sale').map((e) => '#' + e.id).join(' ');
    const shop = S.settings.shop_name_ar || S.settings.shop_name || '';
    V.innerHTML = '<div class="row noprint" style="gap:10px;flex-wrap:wrap"><a class="btn" href="#cust-' + c.id + '">← ' + esc(c.name) + '</a><span class="grow"></span>' +
      '<label class="row" style="gap:8px;font-size:18px"><input type="checkbox" id="cpa"' + (all ? ' checked' : '') + ' style="width:26px;height:26px"> حط كمان الفواتير المدفوعة</label>' +
      '<label class="row" style="gap:8px;font-size:18px">تاريخ الفاتورة (يوم الدفع)<input type="text" id="cpd" dir="ltr" value="' + esc(ui.custPrintDate || today) + '" style="width:150px;font-size:20px"></label>' +
      '<button class="btn big primary" id="cpp" type="button">🖨 اطبع</button>' +
      '<button class="btn big primary" id="cdl" type="button" style="background:#15803d;border-color:#15803d">⬇️ نزّل الفاتورة عالجهاز (PDF)</button></div>' +
      '<div id="cdlmsg" class="noprint" dir="rtl" style="font-size:18px;margin-top:8px"></div>' +
      '<div id="cpdoc" dir="rtl">' +
      CP_HEAD +
      '<div class="cp-mid"><div><div class="cp-lbl">الزبون</div><div class="cp-cust"><bdi>' + esc(c.name) + '</bdi></div>' + (c.phone ? '<div dir="ltr" style="text-align:right">' + esc(c.phone) + '</div>' : '') + (c.note ? '<div>' + esc(c.note) + '</div>' : '') + '</div>' +
      '<table class="cp-meta"><tr><th>رقم الفاتورة</th><td dir="ltr">' + esc(nos || '—') + '</td></tr><tr><th>التاريخ</th><td dir="ltr" id="cpdt">' + esc(ui.custPrintDate || today) + '</td></tr></table></div>' +
      '<div class="cp-box"><table class="cp-tab"><thead><tr><th>الصنف</th><th>الوصف</th><th>ملاحظة</th><th class="num">سعر القطعة</th><th class="num">العدد</th><th class="num">المبلغ</th></tr></thead><tbody>' +
      (n ? rowsH : '<tr><td colspan="6">ما في فواتير دين</td></tr>') + '</tbody></table>' +
      '<div class="cp-notes"></div>' +
      '<div class="cp-foot"><div></div><table class="cp-sum">' +
      '<tr><th>المجموع</th><td dir="ltr">' + balTxt(t.USD, t.LBP) + '</td></tr>' +
      '<tr><th>المدفوع</th><td dir="ltr">' + ((shu || shl) ? balTxt(shu, shl) : '0') + '</td></tr>' +
      '<tr class="cp-due"><th>الباقي عليه</th><td dir="ltr">' + (owes(c) ? balTxt(c.usd, c.lbp) : '0') + '</td></tr></table></div></div></div>' +
      CP_CSS;
    document.getElementById('cpd').oninput = (e) => { ui.custPrintDate = e.target.value; document.getElementById('cpdt').textContent = e.target.value; };
    document.getElementById('cpa').onchange = (e) => { ui.custPrintAll = e.target.checked; viewCustPrint(id); };
    document.getElementById('cpp').onclick = () => window.print();
    document.getElementById('cdl').onclick = (e) => savePdf(document.getElementById('cpdoc').outerHTML + CP_CSS, 'فاتورة دين ' + c.name + ' ' + document.getElementById('cpd').value.replace(/\//g, '-'), document.getElementById('cdlmsg'), e.currentTarget);
  }

  // ---------- profile (profit numbers) ----------
  const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTHS_AR = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];
  const monthTxt = (ym) => { const m = Number(String(ym).slice(5, 7)) - 1; return (MONTHS_EN[m] || '') + ' ' + String(ym).slice(0, 4) + ' · ' + (MONTHS_AR[m] || ''); };
  // last sold / bought invoices, for the Profile page
  function invList(list, kind) {
    if (!list.length) return '<p class="muted">None yet. · ما في بعد</p>';
    const tot = (r) => [r.total_usd ? money(r.total_usd, 'USD') : '', r.total_lbp ? money(r.total_lbp, 'LBP') : ''].filter(Boolean).join(' + ') || money(0, 'USD');
    return '<div class="scroll"><table><thead><tr><th>Date · التاريخ</th><th>' + (kind === 'buy' ? 'Supplier · المورّد' : 'Customer · الزبون') + '</th><th class="num">Total · المجموع</th></tr></thead><tbody>' +
      list.map((r) => {
        const href = kind === 'buy' ? '#purchase-' + r.id : (r.pay === 'credit' && !r.paid_date ? '#cust-' + (r.customer_id || '') : '#inv-' + r.id);
        const tag = kind === 'buy' ? (r.lines + ' lines') : r.kind === 'refund' ? '<span class="pill red">refund · مرتجع</span>' : r.pay === 'credit' && !r.paid_date ? '<span class="pill orange">داين</span>' : '';
        return '<tr><td><a href="' + (kind === 'buy' || !(r.pay === 'credit' && !r.paid_date) ? href : '#inv-' + r.id) + '" style="text-decoration:underline">' + esc(String(r.date || '').slice(0, 16)) + '</a></td><td dir="auto">' + esc((kind === 'buy' ? r.supplier : r.customer) || '—') + ' ' + tag + '</td><td class="num"><b>' + (r.kind === 'refund' ? '−' : '') + tot(r) + '</b></td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  // the profit numbers, shown on the Profile page and inside Settings (both need the PIN)
  function profitHtml(p) {
    const $ = (v) => money(v, 'USD');
    const max = Math.max(1, ...p.days.map((d) => Math.abs(d.sales)));
    const card = (title, t, cls, style) => '<div class="card ' + cls + '"' + (style ? ' style="' + style + '"' : '') + '><div>' + title + '</div><div class="v">' + $(t.profit) + '</div><div class="small">profit · ربح<br>sales ' + $(t.sales) + ' · cost ' + $(t.cost) + '</div></div>';
    const tbl = (rows, col, empty) => rows.length ? '<div class="scroll"><table><thead><tr><th>Item · الصنف</th><th class="num">Sold</th><th class="num">' + col + '</th><th class="num">Left</th></tr></thead><tbody>' +
      rows.map((r) => '<tr><td><a href="#item-' + r.id + '" dir="rtl" style="text-decoration:underline">' + esc(r.name) + '</a></td><td class="num">' + qtyTxt(r.qty) + '</td><td class="num"><b>' + (col === 'Profit' ? $(r.profit) : $(r.sales)) + '</b></td><td class="num' + (r.stock <= 0 ? ' neg' : '') + '">' + qtyTxt(r.stock) + '</td></tr>').join('') + '</tbody></table></div>'
      : '<p class="muted">' + empty + '</p>';
    const icon = { reorder: 'Buy more · اشتري', push: 'Best profit · أربح', cost: 'Add cost · رأسمال', count: 'Count · عدّ' };
    const bm = p.best_month;
    return '<p class="muted">From your saved invoices (paid and داين). Lira is turned into dollars at each invoice\'s rate.' + (p.no_cost_lines ? ' <b>' + p.no_cost_lines + ' sold lines this month have no cost, so their profit is not counted.</b>' : '') + '</p>' +
      '<div class="cards" style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr))">' + card('Today · اليوم', p.today, 'c1') + card('This month · هالشهر', p.month, 'c2') + card('This year · هالسنة', p.year, 'c3', 'background:#0f766e') +
      '<div class="card" style="background:#b45309"><div>Best month · أحسن شهر</div><div class="v">' + (bm && bm.profit > 0 ? $(bm.profit) : '—') + '</div><div class="small">' + (bm && bm.profit > 0 ? esc(monthTxt(bm.month)) + '<br>sales ' + $(bm.sales) : 'after the first sales') + '</div></div>' +
      '<div class="card" style="background:#6b21a8"><div>Stock value at cost · قيمة البضاعة</div><div class="v" style="font-size:clamp(24px,2.6vw,34px)">' + $(p.stock_value) + '</div><div class="small">items with a known cost</div></div></div>' +
      // money in minus money paid to suppliers
      '<h2 style="margin-top:22px">After buying from suppliers · بعد ما اشترينا</h2>' +
      '<p class="muted" style="margin-top:0"><b>Profit · ربح</b> = what you sold minus what those sold items cost you. <b>After buying · بعد الشراء</b> = all the money from sales minus all the money paid on supplier invoices (the cash left in your hand). Lira supplier invoices are counted at today\'s rate.</p>' +
      '<div class="cards" style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr))">' +
      [['Today · اليوم', p.today], ['This month · هالشهر', p.month], ['This year · هالسنة', p.year]].map(([t, v]) =>
        '<div class="card" style="background:' + ((v.after_buying || 0) < 0 ? '#9f1239' : '#1d3f8f') + '"><div>' + t + '</div><div class="v">' + $(v.after_buying || 0) + '</div><div class="small">after buying · بعد الشراء<br>sold ' + $(v.sales) + ' · paid suppliers ' + $(v.bought || 0) + '</div></div>').join('') + '</div>' +
      '<h2 style="margin-top:22px">Last 30 days · آخر 30 يوم</h2><div class="box" style="margin-top:0"><div style="display:flex;align-items:flex-end;gap:3px;height:160px">' +
      p.days.map((d) => '<div title="' + esc(d.date) + ': sales ' + $(d.sales) + ', profit ' + $(d.profit) + '" style="flex:1;display:flex;flex-direction:column;justify-content:flex-end;height:100%">' +
        '<div style="height:' + Math.max(0, d.sales / max * 100) + '%;background:#bcd0f5;position:relative"><div style="position:absolute;bottom:0;left:0;right:0;height:' + (d.sales > 0 ? Math.max(0, Math.min(100, d.profit / d.sales * 100)) : 0) + '%;background:var(--teal)"></div></div></div>').join('') +
      '</div><div class="row small muted" style="justify-content:space-between"><span>' + esc(p.days[0].date) + '</span><span><b style="color:#7a93c9">■</b> sales <b style="color:var(--teal)">■</b> profit</span><span>' + esc(p.days[p.days.length - 1].date) + '</span></div></div>' +
      '<h2 style="margin-top:22px">Profit by month · الربح كل شهر</h2>' + (p.months.length ? '<div class="scroll"><table><thead><tr><th>Month · الشهر</th><th class="num">Sales · مبيع</th><th class="num">Cost · رأسمال</th><th class="num">Profit · ربح</th><th class="num">Bought · شراء</th><th class="num">After buying · بعد الشراء</th></tr></thead><tbody>' +
        p.months.map((m) => '<tr' + (bm && m.month === bm.month && bm.profit > 0 ? ' style="background:#fff4d6;font-weight:700"' : '') + '><td>' + esc(monthTxt(m.month)) + (bm && m.month === bm.month && bm.profit > 0 ? ' 🏆' : '') + '</td><td class="num">' + $(m.sales) + '</td><td class="num">' + $(m.cost) + '</td><td class="num"><b>' + $(m.profit) + '</b></td><td class="num">' + $(m.bought || 0) + '</td><td class="num"' + ((m.after_buying || 0) < 0 ? ' style="color:#9f1239"' : '') + '><b>' + $(m.after_buying || 0) + '</b></td></tr>').join('') + '</tbody></table></div>' : '<p class="muted">No sales yet. · ما في مبيع بعد</p>') +
      '<div class="cols"><section class="colmain" style="flex-basis:420px"><h2>Most profit this month · الأربح هالشهر</h2>' + tbl(p.top_profit, 'Profit', 'No sales yet this month.') + '</section>' +
      '<section class="colmain" style="flex-basis:420px"><h2>Most profit this year · الأربح هالسنة</h2>' + tbl(p.top_profit_year || [], 'Profit', 'No sales yet this year.') + '</section></div>' +
      '<div class="cols"><section class="colmain" style="flex-basis:420px"><h2>Most sold this month · الأكثر مبيعاً</h2>' + tbl(p.top_qty, 'Sales', 'No sales yet this month.') + '</section>' +
      '<section class="colmain" style="flex-basis:420px"><h2>Suggestions · نصائح</h2><div class="list">' + (p.tips.length ? p.tips.map((x) => '<div class="li" style="justify-content:flex-start;font-size:16px"><b style="min-width:150px">' + icon[x.kind] + '</b><span>' + (x.id ? '<a href="#item-' + x.id + '" dir="rtl" style="text-decoration:underline;font-weight:700">' + esc(x.name) + '</a>: ' : '') + esc(x.text) + '</span></div>').join('') : '<div class="li muted">Suggestions appear after you sell for a few days.</div>') + '</div></section></div>' +
      '<div class="cols"><section class="colmain" style="flex-basis:420px"><h2>Sold · فواتير البيع</h2>' + invList(p.recent_sales || [], 'sale') + '</section>' +
      '<section class="colmain" style="flex-basis:420px"><h2>Bought from suppliers · فواتير الشراء</h2>' + invList(p.recent_buys || [], 'buy') + '</section></div>';
  }
  async function viewProfile() {
    if (!pinTok) return pinScreen();
    let p;
    try { p = await api('GET', 'profile'); } catch (e) { pinTok = null; V.innerHTML = errBox(e); return; }
    V.innerHTML = '<div class="row"><h1 class="grow">Profile · الأرباح</h1><button class="btn" id="lock" type="button">Lock · قفل</button><button class="btn" id="chpin" type="button">Change PIN · غيّر الرقم</button></div>' + profitHtml(p);
    document.getElementById('lock').onclick = () => { pinTok = null; location.hash = '#home'; };
    document.getElementById('chpin').onclick = () => pinScreen(true);
  }
  // inside Settings: a small PIN box, then the same profit numbers
  async function settingsProfit() {
    const box = document.getElementById('sprof');
    if (!box) return;
    if (pinTok) {
      try {
        const p = await api('GET', 'profile');
        box.innerHTML = '<div class="row"><h2 class="grow" style="margin:0">💰 Profit · الأرباح</h2><button class="btn" id="slock" type="button">🔒 Lock · قفل</button></div>' + profitHtml(p);
        document.getElementById('slock').onclick = () => { pinTok = null; settingsProfit(); };
        return;
      } catch (e) { pinTok = null; }
    }
    let st = { set: true };
    try { st = await api('GET', 'pin'); } catch (e) { /* ignore */ }
    if (!st.set) { box.innerHTML = '<h2 style="margin-top:0">💰 Profit · الأرباح</h2><p>First choose your 4-number PIN. · اختار رقم سري</p><a class="btn big teal" href="#profile">Choose PIN · اختار الرقم</a>'; return; }
    box.innerHTML = '<h2 style="margin-top:0">💰 Profit · الأرباح</h2><p class="muted">Enter your 4-number PIN to see the profit. · أدخل الرقم السري</p>' +
      '<form id="spf" class="row" style="gap:10px"><input id="spin" type="password" inputmode="numeric" maxlength="4" autocomplete="off" aria-label="PIN" style="font-size:30px;letter-spacing:10px;text-align:center;max-width:200px"><button class="btn big teal" type="submit">Open · فتح</button></form><div id="spe"></div>';
    document.getElementById('spf').onsubmit = async (e) => {
      e.preventDefault();
      try { const r = await api('POST', 'pin/open', { pin: document.getElementById('spin').value }); pinTok = r.token; settingsProfit(); } catch (err) { document.getElementById('spe').innerHTML = errBox(err); }
    };
  }
  async function pinScreen(change) {
    let st;
    try { st = await api('GET', 'pin'); } catch (e) { V.innerHTML = errBox(e); return; }
    const setting = change || !st.set;
    const box = (id, label) => '<label>' + label + '<input id="' + id + '" type="password" inputmode="numeric" maxlength="4" autocomplete="off" style="font-size:34px;letter-spacing:12px;text-align:center;max-width:220px"></label>';
    V.innerHTML = '<div style="max-width:420px;margin:30px auto;text-align:center"><svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="var(--navy)" stroke-width="2" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>' +
      '<h1>' + (setting ? (st.set ? 'Change PIN · غيّر الرقم' : 'Choose a 4-number PIN · اختار رقم سري') : 'Profile · الأرباح') + '</h1>' +
      '<p class="muted">' + (setting ? 'Only you will know it. You need it to see profit. Write it somewhere safe.' : 'Enter your 4-number PIN · أدخل الرقم السري') + '</p>' +
      '<form id="pf" class="form" style="grid-template-columns:minmax(0,1fr);justify-items:center">' +
      (setting && st.set ? box('p0', 'Old PIN · الرقم القديم') : '') +
      (setting ? box('p1', 'New PIN · الرقم الجديد') + box('p2', 'Again · مرة تانية') : box('p1', '')) +
      '<div id="pe" style="width:100%"></div><button class="btn big teal" type="submit">' + (setting ? 'Save PIN · حفظ' : 'Open · فتح') + '</button></form></div>';
    const f = document.getElementById('pf');
    f.querySelector('input').focus();
    f.onsubmit = async (e) => {
      e.preventDefault();
      const v = (id) => (document.getElementById(id) || {}).value || '';
      try {
        if (setting) {
          if (!/^\d{4}$/.test(v('p1'))) throw new Error('The PIN must be exactly 4 numbers · 4 أرقام');
          if (v('p1') !== v('p2')) throw new Error('The two PINs are not the same · الرقمين مش متل بعض');
          await api('POST', 'pin/set', { pin: v('p1'), old_pin: v('p0') });
        }
        const r = await api('POST', 'pin/open', { pin: v('p1') });
        pinTok = r.token;
        viewProfile();
      } catch (err) { document.getElementById('pe').innerHTML = errBox(err); }
    };
  }

  // ---------- to order (low stock) ----------
  function viewOrder() {
    const lim = Number(S.settings.low_stock) || 5;
    V.innerHTML = '<div class="row noprint"><h1 class="grow">To order · لازم نطلب</h1><a class="btn primary" href="#purchase">Supplier invoice · فاتورة مورّد</a><button class="btn" id="opr" type="button">Print · طباعة</button></div>' +
      '<h1 class="printonly">To order · لازم نطلب</h1>' +
      '<div class="row noprint" style="margin:10px 0"><label class="row" style="gap:8px"><b>Warn me at · نبّهني عند</b><input id="olim" type="text" inputmode="decimal" dir="ltr" autocomplete="off" min="0" step="1" value="' + lim + '" style="width:90px"> <span>pieces or less</span></label>' +
      '<select id="ocat" aria-label="Category" style="max-width:340px"><option value="">All categories · كل الفئات</option>' + S.cats.map((c) => '<option value="' + esc(c.code) + '">' + esc(c.ar + ' · ' + c.en) + '</option>').join('') + '</select></div>' +
      '<div class="row noprint" style="gap:10px;margin:6px 0 12px" id="oshow">' +
      '<button class="btn big" type="button" data-show="both">Both · الكل</button>' +
      '<button class="btn big" type="button" data-show="few" style="border-color:#c2410c">🟠 Few left only · قربو يخلصو</button>' +
      '<button class="btn big" type="button" data-show="zero" style="border-color:#9f1239">🔴 Finished only · خالصين</button></div>' +
      '<h2 class="printonly" id="otitle"></h2>' +
      '<div class="scroll"><table><thead><tr><th>Item · الصنف</th><th>Brand</th><th>Code</th><th class="num">Left · الباقي</th><th class="num">Price</th><th>Shelf</th></tr></thead><tbody id="ol"></tbody></table></div><p id="on" class="muted"></p>';
    const draw = () => {
      const l = Number(document.getElementById('olim').value) || 0;
      const cat = document.getElementById('ocat').value;
      const show = ui.orderShow || 'both';
      for (const b of document.querySelectorAll('#oshow [data-show]')) b.classList.toggle('primary', b.dataset.show === show);
      document.getElementById('otitle').textContent = { both: 'Finished and few left · خالصين وقربو يخلصو', few: 'Few left · قربو يخلصو', zero: 'Finished · خالصين' }[show];
      const list = S.items.filter((x) => x.qty <= l && !(x.never && x.qty <= 0) && (!cat || x.cat === cat) && (show === 'both' || (show === 'zero' ? x.qty <= 0 : x.qty > 0))).sort((a, b) => a.qty - b.qty || a.code.localeCompare(b.code));
      document.getElementById('ol').innerHTML = list.map((x) => '<tr><td><a href="#item-' + x.id + '" dir="rtl" style="text-decoration:underline;font-weight:700">' + esc(x.name) + '</a></td><td>' + esc(x.brand) + '</td><td>' + esc(x.code) + '</td>' +
        '<td class="num"><span class="pill ' + (x.qty <= 0 ? 'red' : 'orange') + '">' + qtyTxt(x.qty) + '</span></td><td class="num">' + money(x.price, x.currency) + '</td><td>' + esc(locTxt(x.location)) + '</td></tr>').join('');
      document.getElementById('on').textContent = list.length + ' items · ' + list.filter((x) => x.qty <= 0).length + ' finished';
    };
    document.getElementById('olim').addEventListener('change', async (e) => {
      try { S.settings = await api('POST', 'settings', { low_stock: String(Math.max(0, Math.round(Number(e.target.value) || 0))) }); } catch (err) { /* keep showing */ }
      draw();
    });
    document.getElementById('olim').addEventListener('input', draw);
    document.getElementById('ocat').onchange = draw;
    document.getElementById('oshow').onclick = (e) => { const b = e.target.closest('[data-show]'); if (b) { ui.orderShow = b.dataset.show; draw(); } };
    document.getElementById('opr').onclick = () => window.print();
    draw();
  }

  // ---------- supplier invoice (purchase) ----------
  let draft;
  try { draft = JSON.parse(localStorage.getItem('purchaseDraft')); } catch (e) { draft = null; }
  const newDraft = () => ({ supplier: '', ref: '', paper: '', photo: '', lines: [] });
  if (!draft) draft = newDraft();
  const keepDraft = () => { try { localStorage.setItem('purchaseDraft', JSON.stringify(draft)); } catch (e) { /* ignore */ } };
  let lineKey = Date.now();
  function lineFromItem(it) { return { key: lineKey++, action: 'existing', item_id: it.id, qty: 1, cost: it.cost == null ? '' : it.cost, text: '', candidates: [] }; }
  async function viewPurchase() {
    let ph = { photos: [], folder: '', ocr: false };
    try { ph = await api('GET', 'photos'); } catch (e) { /* folder list optional */ }
    const pmode = draft.photo ? 'photo' : (draft.mode || 'pick');
    V.innerHTML = '<div class="row"><h1 class="grow">Supplier invoice · فاتورة مورّد</h1><a class="btn" href="#purchases">Past supplier invoices</a></div>' +
      '<p class="muted">Nothing changes in your stock until you press <b>Confirm</b>. Check every line against the photo: printed invoices read well, handwriting needs more fixing.</p>' +
      '<div id="pmsg"></div><div class="inv"><section class="left" style="flex-basis:380px">' +
      '<div class="row" style="flex-wrap:nowrap;gap:8px;margin-bottom:10px"><button class="btn big grow' + (pmode === 'pick' ? ' primary' : '') + '" type="button" data-mode="pick">✍ Pick items<br>اختار</button><button class="btn big grow' + (pmode === 'photo' ? ' primary' : '') + '" type="button" data-mode="photo">📷 Photo<br>من صورة</button></div>' +
      '<div id="ppick"' + (pmode === 'pick' ? '' : ' hidden') + '><h2>1. Pick what you bought · اختار شو اشتريت</h2>' +
      '<p class="small muted">Items you already have: press <b>+ Add</b>, then write the quantity and the new cost. New items: press the green button.</p>' +
      '<div class="search"><input id="pk" type="text" dir="rtl" placeholder="ابحث عن صنف" autocomplete="off"></div>' +
      '<select id="pkcat" aria-label="Category" style="width:100%;margin-top:8px"><option value="">Or choose a category · أو اختار فئة</option>' + S.cats.map((c) => '<option value="' + esc(c.code) + '">' + esc(c.ar + ' · ' + c.en) + '</option>').join('') + '</select>' +
      '<div id="pkmsg"></div><div id="pkres" class="results" style="max-height:62vh;overflow:auto"></div>' +
      '<button class="btn big teal" id="pknew" type="button" style="width:100%;margin-top:10px">+ New item (not in my list) · صنف جديد</button></div>' +
      '<div id="pphoto"' + (pmode === 'photo' ? '' : ' hidden') + '><h2>1. Photo · الصورة</h2>' +
      '<div class="box" style="margin-top:0"><b>From USB / flash drive:</b> copy the photos into the folder <b>invoice-photos</b> inside <b>shop-program</b>, then press it here.' +
      '<div class="list" style="margin-top:8px;max-height:220px;overflow:auto">' + (ph.photos.length ? ph.photos.map((f) => '<div class="row" style="gap:6px;flex-wrap:nowrap"><button class="btn grow" type="button" data-photo="' + esc(f.name) + '" style="justify-content:space-between">' + esc(f.name) + ' <span class="small muted">' + esc(f.date) + '</span></button><button class="btn" type="button" data-delphoto="' + esc(f.name) + '" title="Remove this photo · شيل الصورة" aria-label="Remove ' + esc(f.name) + '">🗑</button></div>').join('') : '<span class="muted small">No photos in the folder yet.</span>') + '</div>' +
      '<label class="btn" style="margin-top:8px">Or choose a photo… · اختار صورة<input id="pfile" type="file" accept="image/*" hidden></label></div>' +
      (ph.ocr ? '' : '<div class="msg err">The text reader is missing, so photos can\'t be read. You can still type the lines.</div>') +
      '<div id="pread"></div><div id="pimg"></div></div></section>' +
      '<section class="right"><h2>2. Check the lines · راجع</h2>' +
      '<div class="form" style="grid-template-columns:repeat(3,minmax(0,1fr))"><label>المورّد<input id="psup" type="text" dir="rtl" value="' + esc(draft.supplier) + '"></label>' +
      '<label>رقم الفاتورة<input id="pref" type="text" value="' + esc(draft.ref) + '"></label>' +
      '<label>المجموع عالورقة<input id="ppaper" type="text" inputmode="decimal" dir="ltr" autocomplete="off" step="any" value="' + esc(draft.paper) + '"></label></div>' +
      '<div id="plines" style="display:flex;flex-direction:column;gap:10px;margin-top:14px"></div>' +
      '<div class="box" id="paddbox"' + (pmode === 'pick' ? ' hidden' : '') + '><b>Add a line · زيد سطر:</b><div class="search" style="margin-top:6px"><input id="padd" type="text" placeholder="Search your items · ابحث" autocomplete="off"></div><div id="paddres" class="results"></div>' +
      '<button class="btn" id="pnew" type="button">+ New item (not in the list) · صنف جديد</button></div>' +
      '<div id="ptot"></div><div class="actions"><button class="btn big primary" id="pok" type="button">Confirm and add to stock · تأكيد</button><button class="btn big" id="pclr" type="button">Start again · من جديد</button></div></section></div>';
    const by = (id) => document.getElementById(id);
    const showPhoto = () => { by('pimg').innerHTML = draft.photo ? '<a href="/photo/' + encodeURIComponent(draft.photo) + '" target="_blank"><img src="/photo/' + encodeURIComponent(draft.photo) + '" alt="Invoice photo" style="width:100%;border-radius:12px;border:2px solid var(--line);margin-top:10px"></a><div class="small muted">Press the photo to open it big.</div><button class="btn" type="button" id="punphoto" style="margin-top:8px">✕ Wrong photo, take it off · مش هيدي الصورة</button>' : ''; };
    showPhoto();
    async function readPhoto(body) {
      by('pread').innerHTML = '<div class="msg" style="background:#eef3fb">Reading the photo… this can take up to a minute on an old computer. · عم نقرا الصورة</div>';
      try {
        const r = await api('POST', 'ocr', body);
        draft.photo = r.photo; draft.mode = 'photo';
        for (const l of r.lines) {
          draft.lines.push({ key: lineKey++, photo: r.photo, read: l.name, text: l.text, name: l.name, qty: l.qty == null ? '' : l.qty, cost: l.cost == null ? '' : l.cost,
            item_id: l.item_id, action: l.item_id ? 'existing' : 'new', check: !l.item_id && l.candidates.length > 0, candidates: l.candidates, cat: l.cat || 'OTH', brand: '', price: '',
            disc: l.price && l.cost && Math.abs(l.price - l.cost) > 0.01 * l.price ? 'Paper price ' + l.price + ', after discount ' + (+l.cost).toFixed(3) + ' · بعد الحسم' : '' });
        }
        keepDraft();
        by('pread').innerHTML = '<div class="msg good">Read ' + r.lines.length + ' lines' + (r.table ? ' from the table (name, qty, price, total)' : '') + '. Please check each one. · راجع كل سطر</div>';
        showPhoto(); drawLines();
      } catch (e) { by('pread').innerHTML = errBox(e); }
    }
    V.querySelector('.left').addEventListener('click', (e) => {
      const b = e.target.closest('[data-photo]');
      if (b) return readPhoto({ file: b.dataset.photo });
      if (e.target.closest('#punphoto')) {  // take the photo and the lines read from it off this invoice
        const n = draft.lines.filter((l) => l.photo === draft.photo).length;
        draft.lines = draft.lines.filter((l) => l.photo !== draft.photo);
        draft.photo = '';
        keepDraft(); showPhoto(); drawLines();
        by('pread').innerHTML = '<div class="msg good">Photo taken off' + (n ? ' with the ' + n + ' lines read from it' : '') + '. Lines you typed are kept. · انشالت الصورة</div>';
        return;
      }
      const del = e.target.closest('[data-delphoto]');
      if (del) {
        const name = del.dataset.delphoto;
        const d = dialog('<h2>Remove this photo? · نشيل الصورة؟</h2><p dir="auto"><b>' + esc(name) + '</b></p><p class="small muted">It goes into the folder invoice-photos\\removed, so you can bring it back if you need it.</p><div id="dmsg"></div><div class="actions"><button class="btn primary" type="button" id="dyes">Remove · شيل</button><button class="btn" type="button" id="dno">Keep · خلّي</button></div>');
        d.querySelector('#dno').onclick = closeDialog;
        d.querySelector('#dyes').onclick = async () => {
          try {
            await api('POST', 'photo-remove', { file: name });
            if (draft.photo === name) { draft.lines = draft.lines.filter((l) => l.photo !== name); draft.photo = ''; keepDraft(); }
            closeDialog(); viewPurchase();
          } catch (err) { d.querySelector('#dmsg').innerHTML = errBox(err); }
        };
      }
    });
    by('pfile').onchange = (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const rd = new FileReader();
      rd.onload = () => readPhoto({ name: f.name, data: rd.result });
      rd.readAsDataURL(f);
    };
    for (const [id, k] of [['psup', 'supplier'], ['pref', 'ref'], ['ppaper', 'paper']]) by(id).oninput = (e) => { draft[k] = e.target.value; keepDraft(); drawTot(); };
    function lineCur(l) { const it = S.byId[l.item_id]; return l.action === 'existing' || l.action === 'brand' ? ((it && it.currency) || 'USD') : (l.currency || 'USD'); }
    function drawTot() {
      let u = 0, lb = 0, n = 0;
      for (const l of draft.lines) {
        if (l.action === 'ignore') continue;
        n++;
        const v = (Number(l.qty) || 0) * (Number(l.cost) || 0);
        if (lineCur(l) === 'LBP') lb += v; else u += v;
      }
      const paper = Number(draft.paper) || 0;
      const diff = paper ? Math.abs(paper - u) : 0;
      by('ptot').innerHTML = '<div class="totals"><div>' + n + ' lines · Total · المجموع</div><div class="big">' + balTxt(u, lb) + '</div>' +
        (paper ? (diff < 0.01 ? '<div>✓ Same as the paper total</div>' : '<div style="background:#fde8e8;color:#8b1414;padding:6px 10px;border-radius:8px;margin-top:6px;font-weight:700">Paper says ' + money(paper, 'USD') + '. Difference ' + money(paper - u, 'USD') + '. Check the lines.</div>') : '') + '</div>';
    }
    function drawLines() {
      const box = by('plines');
      box.innerHTML = draft.lines.length ? draft.lines.map((l, i) => {
        const it = S.byId[l.item_id];
        if (l.action === 'ignore') return '<div class="cl" style="opacity:.6"><span class="small">متجاهل: ' + esc(l.text || l.name || '') + '</span> <button class="btn" type="button" data-undo="' + i + '">رجّعو</button></div>';
        let head;
        if (l.action === 'existing' && it) head = '<div class="nm" dir="rtl">' + esc(it.name) + '</div><div class="small muted">' + esc(it.code) + (it.brand && it.brand !== 'عام' ? ' · ' + esc(it.brand) : '') + ' · موجود هلق: ' + qtyTxt(it.qty) + '</div>' +
          (l.oldCost === undefined ? '' : '<div style="margin:4px 0;font-size:16px"><b>الرأسمال القديم</b>: <b dir="ltr">' + (l.oldCost == null ? 'مش معروف' : money(l.oldCost, it.currency)) + '</b>' + (l.oldCost == null ? '' : ' <span class="small muted">(خلّيه أو اكتب الجديد)</span>') + '</div>');
        else if (l.action === 'brand' && it) head = '<div class="nm"><span class="pill orange">ماركة جديدة</span> لـ <bdi>' + esc(it.name) + '</bdi></div><div class="r"><input type="text" data-i="' + i + '" data-f="brand" dir="rtl" placeholder="الماركة" value="' + esc(l.brand) + '"><input type="text" inputmode="decimal" dir="ltr" autocomplete="off" step="any" data-i="' + i + '" data-f="price" placeholder="سعر المبيع" value="' + esc(l.price) + '"></div>';
        else head = '<div class="nm"><span class="pill orange">صنف جديد</span></div>' +
          '<div class="r"><input type="text" dir="rtl" data-i="' + i + '" data-f="name" placeholder="اسم الصنف" value="' + esc(l.name) + '" style="flex:2 1 220px">' +
          '<select data-i="' + i + '" data-f="cat" style="flex:1 1 160px">' + S.cats.map((c) => '<option value="' + esc(c.code) + '"' + (c.code === l.cat ? ' selected' : '') + '>' + esc(c.ar) + '</option>').join('') + '</select></div>' +
          '<div class="r"><input type="text" data-i="' + i + '" data-f="brand" dir="rtl" placeholder="الماركة" value="' + esc(l.brand) + '"><input type="text" inputmode="decimal" dir="ltr" autocomplete="off" step="any" data-i="' + i + '" data-f="price" placeholder="سعر المبيع" value="' + esc(l.price) + '">' +
          '<select data-i="' + i + '" data-f="currency"><option value="USD">$</option><option value="LBP"' + (l.currency === 'LBP' ? ' selected' : '') + '>ل.ل</option></select></div>' +
          (l.cat === 'HRD' ? '<div class="r"><input type="text" dir="ltr" autocomplete="off" data-i="' + i + '" data-f="code" placeholder="كود الصنف (هاردن)" value="' + esc(l.code || '') + '" style="font-size:20px"></div><div id="pcm' + i + '">' + codeMsg(l.code) + '</div>' : '') +
          (l.check ? '<div class="msg" style="background:#fff3e0;color:#7a3e00;margin:6px 0">يمكن عندك هالصنف: <b dir="rtl">' + esc(l.candidates[0].name) + '</b></div>' : '');
        return '<div class="cl' + (l.check ? ' flash' : '') + '">' + (l.text ? '<div class="small muted">من الصورة: <bdi>' + esc(l.text) + '</bdi></div>' : '') + head + (l.disc ? '<div class="small" style="color:#1b5e20">' + esc(l.disc) + '</div>' : '') +
          '<div class="r"><span class="small">العدد</span><input class="qty" type="text" inputmode="decimal" dir="ltr" autocomplete="off" step="any" data-i="' + i + '" data-f="qty" value="' + esc(l.qty) + '">' +
          '<span class="small">الرأسمال للقطعة</span><input class="price" type="text" inputmode="decimal" dir="ltr" autocomplete="off" step="any" data-i="' + i + '" data-f="cost" value="' + esc(l.cost) + '"><span class="small">' + (lineCur(l) === 'LBP' ? 'ل.ل' : '$') + '</span>' +
          '<span class="lt" id="plt' + i + '">' + money((Number(l.qty) || 0) * (Number(l.cost) || 0), lineCur(l)) + '</span></div>' +
          '<div class="r"><button class="btn" type="button" data-pick="' + i + '">' + (l.action === 'existing' ? 'غيّر الصنف' : 'شو هو الصنف؟') + '</button><button class="btn" type="button" data-ign="' + i + '">✕ تجاهل</button></div></div>';
      }).join('') : '<p class="muted" dir="rtl">ما في شي بعد. اختار صورة، أو زيد من تحت.</p>';
      drawTot();
      // fetch the old cost of items on the invoice (costs are not in the item list)
      const need = draft.lines.filter((l) => l.action === 'existing' && l.item_id && l.oldCost === undefined && !l.costAsked);
      if (need.length) {
        need.forEach((l) => { l.costAsked = true; });
        Promise.all(need.map((l) => api('GET', 'item/' + l.item_id).then((r) => {
          l.oldCost = r.cost == null ? null : r.cost;
          if ((l.cost === '' || l.cost == null) && r.cost != null) l.cost = r.cost;
        }).catch(() => { l.costAsked = false; }))).then(() => { keepDraft(); if (document.getElementById('plines')) drawLines(); });
      }
    }
    const plines = by('plines');
    plines.addEventListener('input', (e) => {
      const x = e.target;
      if (!x.dataset.f) return;
      const l = draft.lines[Number(x.dataset.i)];
      l[x.dataset.f] = x.value; keepDraft();
      if (x.dataset.f === 'qty' || x.dataset.f === 'cost') { const el = by('plt' + x.dataset.i); if (el) el.textContent = money((Number(l.qty) || 0) * (Number(l.cost) || 0), lineCur(l)); drawTot(); }
      if (x.dataset.f === 'currency') drawLines();
      if (x.dataset.f === 'code') { const m = by('pcm' + x.dataset.i); if (m) m.innerHTML = codeMsg(x.value); }
    });
    plines.addEventListener('change', (e) => { if (e.target.tagName === 'SELECT') { const l = draft.lines[Number(e.target.dataset.i)]; l[e.target.dataset.f] = e.target.value; if (e.target.dataset.f === 'cat' && l.cat === 'HRD' && !String(l.brand || '').trim()) l.brand = 'Harden'; keepDraft(); drawLines(); } });
    plines.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.ign) { draft.lines[Number(b.dataset.ign)].action = 'ignore'; keepDraft(); drawLines(); }
      if (b.dataset.undo) { const l = draft.lines[Number(b.dataset.undo)]; l.action = l.item_id ? 'existing' : 'new'; keepDraft(); drawLines(); }
      if (b.dataset.pick) pickDialog(Number(b.dataset.pick));
    });
    function pickDialog(i) {
      const l = draft.lines[i];
      const d = dialog('<h2>Which item is this? · شو هالصنف؟</h2>' + (l.text || l.name ? '<p class="small muted">Read: <bdi>' + esc(l.text || l.name) + '</bdi></p>' : '') +
        '<div class="search"><input id="dq" type="text" placeholder="Search · ابحث" value="' + esc(l.candidates && l.candidates.length ? '' : (l.name || '')) + '"></div><div id="dres" class="list" style="max-height:300px;overflow:auto"></div>' +
        '<div class="actions"><button class="btn" id="dnew" type="button">It\'s a new item · صنف جديد</button><button class="btn" id="dign" type="button">Ignore this line · تجاهل</button><button class="btn" id="dx" type="button">Cancel</button></div>');
      const draw = () => {
        const q = d.querySelector('#dq').value.trim();
        const list = q ? search(q, '').slice(0, 12) : (l.candidates || []).map((c) => S.byId[c.id]).filter(Boolean);
        d.querySelector('#dres').innerHTML = list.length ? list.map((it) => '<div class="cl"><div class="nm" dir="rtl">' + esc(it.name) + '</div><div class="small muted">' + esc(it.code) + (it.brand ? ' · ' + esc(it.brand) : '') + ' · ' + money(it.price, it.currency) + '</div>' +
          '<div class="r"><button class="btn teal" type="button" data-same="' + it.id + '">Same item, add to it · نفس الصنف</button><button class="btn" type="button" data-brand="' + it.id + '">New brand of it · ماركة جديدة</button></div></div>').join('') : '<p class="muted">Type to search your items.</p>';
      };
      d.querySelector('#dq').oninput = draw;
      draw();
      d.firstElementChild.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.id === 'dx') return closeDialog();
        if (b.dataset.same) { l.item_id = Number(b.dataset.same); l.action = 'existing'; }
        else if (b.dataset.brand) { l.item_id = Number(b.dataset.brand); l.action = 'brand'; }
        else if (b.id === 'dnew') { l.action = 'new'; l.item_id = null; }
        else if (b.id === 'dign') l.action = 'ignore';
        else return;
        l.check = false; keepDraft(); closeDialog(); drawLines();
      });
    }
    const addq = by('padd');
    addq.oninput = () => { const q = addq.value.trim(); if (!q) { by('paddres').innerHTML = ''; return; } showResults(by('paddres'), search(q, ''), 15); };
    by('paddres').onclick = (e) => {
      const b = e.target.closest('[data-add],[data-id]');
      if (!b) return;
      const it = S.byId[Number(b.dataset.add || b.dataset.id)];
      draft.lines.push(lineFromItem(it)); keepDraft();
      addq.value = ''; by('paddres').innerHTML = ''; drawLines();
    };
    const newLine = (cat) => {
      draft.lines.push({ key: lineKey++, action: 'new', name: '', qty: 1, cost: '', cat: cat || 'OTH', brand: '', price: '', candidates: [] }); keepDraft(); drawLines();
      const el = [...document.querySelectorAll('#plines [data-f="name"]')].pop();
      if (el) { el.scrollIntoView({ block: 'center' }); el.focus(); }
    };
    by('pnew').onclick = () => newLine();
    by('pknew').onclick = () => newLine(by('pkcat').value);
    // pick mode: search or browse a category, + Add puts the item on the invoice (again = one more)
    const pk = by('pk'), pkcat = by('pkcat');
    const drawPick = () => {
      const q = pk.value.trim(), c = pkcat.value;
      if (!q && !c) { by('pkres').innerHTML = '<p class="muted small">Type a name, or choose a category to see its items.</p>'; return; }
      showResults(by('pkres'), search(q, c), 120);
    };
    pk.oninput = drawPick; pkcat.onchange = drawPick; drawPick();
    by('pkres').onclick = (e) => {
      const b = e.target.closest('[data-add],[data-id]');
      if (!b) return;
      const it = S.byId[Number(b.dataset.add || b.dataset.id)];
      const old = draft.lines.find((l) => l.action === 'existing' && l.item_id === it.id);
      if (old) old.qty = (Number(old.qty) || 0) + 1; else draft.lines.push(lineFromItem(it));
      keepDraft(); drawLines();
      by('pkmsg').innerHTML = '<div class="msg good" style="margin-top:8px">Added <bdi>' + esc(it.name) + '</bdi>' + (old ? ' (now ' + old.qty + ')' : '') + '. Write its quantity and new cost on the right. · انضاف</div>';
    };
    V.querySelector('.left').addEventListener('click', (e) => {
      const m = e.target.closest('[data-mode]');
      if (!m) return;
      draft.mode = m.dataset.mode; keepDraft();
      for (const x of V.querySelectorAll('[data-mode]')) x.classList.toggle('primary', x === m);
      by('ppick').hidden = draft.mode !== 'pick'; by('pphoto').hidden = draft.mode !== 'photo'; by('paddbox').hidden = draft.mode === 'pick';
    });
    by('pclr').onclick = () => { draft = newDraft(); keepDraft(); viewPurchase(); };
    by('pok').onclick = async () => {
      const unsure = draft.lines.findIndex((l) => l.check && l.action === 'new');
      if (unsure >= 0) return pickDialog(unsure);
      const taken = draft.lines.findIndex((l) => l.action === 'new' && l.cat === 'HRD' && codeUsed(l.code));
      if (taken >= 0) { const m = by('pcm' + taken); if (m) { m.innerHTML = codeMsg(draft.lines[taken].code); m.scrollIntoView({ block: 'center' }); } return; }
      const btn = by('pok');
      btn.disabled = true;
      try {
        const r = await api('POST', 'purchase', { supplier: draft.supplier, ref: draft.ref, paper_total: draft.paper, photo: draft.photo,
          lines: draft.lines.map((l) => ({ action: l.action, item_id: l.item_id, name: l.name, cat: l.cat, code: l.cat === 'HRD' ? l.code : '', brand: l.brand, price: l.price, currency: l.currency, qty: l.qty, cost: l.cost, read: l.read })) });
        draft = newDraft(); keepDraft();
        await boot();
        await viewPurchase();
        by('pmsg').innerHTML = '<div class="msg good">Supplier invoice <a href="#purchase-' + r.id + '" style="text-decoration:underline">#' + r.id + '</a> saved. Stock and costs updated. · انحفظت</div>';
      } catch (e) { by('pmsg').innerHTML = errBox(e); window.scrollTo(0, 0); btn.disabled = false; }
    };
    drawLines();
  }
  async function viewPurchases() {
    let list;
    try { list = await api('GET', 'purchases'); } catch (e) { V.innerHTML = errBox(e); return; }
    V.innerHTML = '<div class="row"><h1 class="grow">Supplier invoices · فواتير الموردين</h1><a class="btn primary" href="#purchase">+ New · جديدة</a></div><div class="scroll"><table><thead><tr><th>#</th><th>Date</th><th>Supplier</th><th>No.</th><th class="num">Lines</th><th class="num">Total</th></tr></thead><tbody>' +
      (list.length ? list.map((p) => '<tr><td><a class="btn" href="#purchase-' + p.id + '">#' + p.id + '</a> <a class="btn" href="#purchase-' + p.id + '-edit">✏️ Edit · عدّل</a></td><td>' + esc(p.date.slice(0, 16)) + '</td><td>' + esc(p.supplier) + '</td><td>' + esc(p.ref) + '</td><td class="num">' + p.lines + '</td><td class="num">' + balTxt(p.total_usd, p.total_lbp) + '</td></tr>').join('') : '<tr><td colspan="6" class="muted">None yet</td></tr>') + '</tbody></table></div>';
  }
  async function viewPurchaseOne(id) {
    let p;
    try { p = await api('GET', 'purchase/' + id); } catch (e) { V.innerHTML = errBox(e); return; }
    V.innerHTML = '<div class="row"><h1 class="grow">Supplier invoice #' + p.id + '</h1><a class="btn big primary" href="#purchase-' + p.id + '-edit">✏️ Edit / fix · عدّل</a></div><p class="muted">' + esc(p.date) + ' · ' + esc(p.supplier) + (p.ref ? ' · no. ' + esc(p.ref) : '') + (p.paper_total ? ' · paper total ' + esc(p.paper_total) : '') + '</p>' +
      '<div class="inv"><section class="right"><div class="scroll"><table><thead><tr><th>Item</th><th class="num">Qty</th><th class="num">Cost</th><th class="num">Total</th></tr></thead><tbody>' +
      p.lines.map((l) => '<tr><td><a href="#item-' + l.item_id + '" dir="rtl" style="text-decoration:underline">' + esc(l.name) + '</a>' + (l.action === 'new' ? ' <span class="pill orange">new</span>' : l.action === 'brand' ? ' <span class="pill orange">new brand</span>' : '') + '</td><td class="num">' + qtyTxt(l.qty) + '</td><td class="num">' + money(l.cost, l.currency) + '</td><td class="num">' + money(l.qty * (l.cost || 0), l.currency) + '</td></tr>').join('') +
      '</tbody></table></div><div class="totals"><div class="big">' + balTxt(p.total_usd, p.total_lbp) + '</div></div></section>' +
      (p.photo ? '<section class="left"><a href="/photo/' + encodeURIComponent(p.photo) + '" target="_blank"><img src="/photo/' + encodeURIComponent(p.photo) + '" alt="Invoice photo" style="width:100%;border-radius:12px"></a></section>' : '') + '</div>';
  }

  async function viewPurchaseEdit(id) {
    const by = (i) => document.getElementById(i);
    let p;
    try { p = await api('GET', 'purchase/' + id); } catch (e) { V.innerHTML = errBox(e); return; }
    const L = p.lines.map((l) => ({ id: l.id, item_id: l.item_id, name: l.name, qty: l.qty, cost: l.cost == null ? '' : l.cost, currency: l.currency }));
    V.innerHTML = '<h1>Fix supplier invoice #' + p.id + ' · تعديل فاتورة الشراء</h1><p class="muted">' + esc(p.date.slice(0, 16)) + '. Change a number, take a line off with ✕, or add a missing item. Stock is fixed by the difference when you press Save. · غيّر الأرقام، شيل سطر بـ ✕، أو زيد صنف، وبعدين احفظ.</p>' +
      '<div id="pmsg"></div><div class="form" style="max-width:900px"><label>Supplier · المورّد<input type="text" id="esup" value="' + esc(p.supplier) + '"></label><label>Invoice no. · رقم الفاتورة<input type="text" id="eref" dir="ltr" value="' + esc(p.ref) + '"></label></div>' +
      '<div class="scroll"><table><thead><tr><th>Item · الصنف</th><th class="num">Qty · العدد</th><th class="num">Cost · الرأسمال</th><th class="num">Total</th><th></th></tr></thead><tbody id="elines"></tbody></table></div>' +
      '<div class="big" id="etot" style="margin:10px 0;font-size:24px;font-weight:800"></div>' +
      '<div class="box" style="max-width:900px"><b>➕ Add a missing item · زيد صنف</b><input type="search" id="eq" placeholder="Search · دوّر" style="width:100%;margin-top:8px;font-size:20px;padding:10px 14px;border-radius:10px"><div id="eres"></div></div>' +
      '<div class="actions" style="margin-top:18px;gap:12px;display:flex;flex-wrap:wrap"><button class="btn big teal" id="esave" type="button">💾 Save changes · احفظ التعديل</button><a class="btn big" href="#purchase-' + p.id + '">Cancel · إلغاء</a>' +
      '<button class="btn big" id="edel" type="button" style="color:#9f1239;border-color:#f3c2cc;margin-inline-start:auto">🗑 Delete this invoice · امسح الفاتورة</button></div>';
    const tb = by('elines');
    const draw = () => {
      let tu = 0, tl = 0;
      tb.innerHTML = L.map((l, i) => {
        const t = (Number(l.qty) || 0) * (Number(l.cost) || 0);
        if (l.currency === 'LBP') tl += t; else tu += t;
        return '<tr><td dir="rtl">' + esc(l.name) + (l.id ? '' : ' <span class="pill orange">added</span>') + '</td>' +
          '<td class="num"><input class="qty" data-i="' + i + '" data-f="qty" type="text" inputmode="decimal" dir="ltr" autocomplete="off" value="' + esc(l.qty) + '" style="width:90px"></td>' +
          '<td class="num"><input class="price" data-i="' + i + '" data-f="cost" type="text" inputmode="decimal" dir="ltr" autocomplete="off" value="' + esc(l.cost) + '" style="width:110px"> ' + (l.currency === 'LBP' ? 'ل.ل' : '$') + '</td>' +
          '<td class="num">' + money(t, l.currency) + '</td><td><button class="btn" type="button" data-x="' + i + '" title="Take this line off" style="color:#9f1239">✕</button></td></tr>';
      }).join('') || '<tr><td colspan="5" class="muted">No lines. Add an item, or delete the invoice.</td></tr>';
      by('etot').innerHTML = 'Total · المجموع: ' + balTxt(tu, tl);
    };
    tb.addEventListener('change', (e) => { const el = e.target; if (el.dataset.f) { L[el.dataset.i][el.dataset.f] = el.value.trim(); draw(); } });
    tb.addEventListener('click', (e) => { const x = e.target.closest('[data-x]'); if (x) { L.splice(Number(x.dataset.x), 1); draw(); } });
    const eq = by('eq'), er = by('eres');
    eq.oninput = () => {
      const q = eq.value.trim();
      er.innerHTML = q ? search(q).slice(0, 15).map((it) => '<div class="row" style="padding:6px 0;border-bottom:1px solid #e5e7eb"><span class="grow" dir="rtl">' + esc(it.name) + (it.brand && it.brand !== 'عام' ? ' · ' + esc(it.brand) : '') + '</span><button class="btn primary" type="button" data-add="' + it.id + '">+ Add · زيد</button></div>').join('') : '';
    };
    er.onclick = async (e) => {
      const b = e.target.closest('[data-add]'); if (!b) return;
      const it = S.items.find((x) => x.id === Number(b.dataset.add)); if (!it) return;
      let cost = '';
      try { const full = await api('GET', 'item/' + it.id); if (full.cost != null) cost = full.cost; } catch (_) {}
      L.push({ item_id: it.id, name: it.name, qty: 1, cost: cost, currency: it.currency || 'USD' });
      eq.value = ''; er.innerHTML = ''; draw();
    };
    by('esave').onclick = async () => {
      const btn = by('esave'); btn.disabled = true;
      try {
        await api('POST', 'purchase/' + p.id + '/edit', { supplier: by('esup').value, ref: by('eref').value, lines: L.map((l) => ({ id: l.id, item_id: l.item_id, name: l.name, qty: l.qty, cost: l.cost })) });
        await boot(); location.hash = '#purchase-' + p.id;
      } catch (e) { by('pmsg').innerHTML = errBox(e); window.scrollTo(0, 0); btn.disabled = false; }
    };
    by('edel').onclick = () => {
      const d = dialog('<h2>Delete this supplier invoice? · بدك تمسح هالفاتورة؟</h2><p>#' + p.id + ' · ' + esc(p.supplier) + ' · ' + balTxt(p.total_usd, p.total_lbp) + '</p><p class="small muted">The items it added are taken off the stock again. · البضاعة يلي زادتها بتنشال من المخزون.</p><div id="de"></div>' +
        '<div class="actions"><button class="btn big" type="button" id="dno">No, keep it · لا، خلّيها</button><button class="btn big" type="button" id="dyes" style="background:#9f1239;border-color:#9f1239;color:#fff">Yes, delete · إيه، امسح</button></div>');
      d.querySelector('#dno').onclick = closeDialog;
      d.querySelector('#dyes').onclick = async () => {
        try { await api('POST', 'purchase/' + p.id + '/edit', { delete: true }); closeDialog(); await boot(); location.hash = '#purchases'; } catch (e) { d.querySelector('#de').innerHTML = errBox(e); }
      };
    };
    draw();
  }

  // ---------- settings ----------
  function viewSettings() {
    const st = S.settings;
    V.innerHTML = '<h1>Settings · الإعدادات</h1><form class="form" id="sf">' +
      '<label>Shop name · اسم المحل<input type="text" name="shop_name" value="' + esc(st.shop_name) + '"></label>' +
      '<label>Shop name (Arabic)<input type="text" name="shop_name_ar" dir="rtl" value="' + esc(st.shop_name_ar) + '"></label>' +
      '<label>Dollar rate (lira for $1) · سعر الدولار<input type="text" inputmode="decimal" dir="ltr" autocomplete="off" step="any" name="lbp_rate" value="' + esc(st.lbp_rate) + '"></label><div></div>' +
      '<div class="wide" id="se"></div><div class="wide actions"><button class="btn big teal" type="submit">Save · حفظ</button></div></form>' +
      '<div class="box" style="max-width:900px"><a class="btn big primary" href="#sync">🔄 Sync with phone · مزامنة مع التلفون</a></div>' +
      '<div class="box" id="sprof" style="margin-top:22px"></div>' +
      '<div class="box muted small" style="max-width:900px">Barcode scanner and label printing: switched off for now (later phase).</div>';
    settingsProfit();
    document.getElementById('sf').onsubmit = async (e) => {
      e.preventDefault();
      try {
        S.settings = await api('POST', 'settings', Object.fromEntries(new FormData(e.target).entries()));
        await boot();
        document.getElementById('se').innerHTML = '<div class="msg good">Saved · انحفظ</div>';
      } catch (err) { document.getElementById('se').innerHTML = errBox(err); }
    };
  }

  // ---------- router ----------
  // ---------- shop map (editable) ----------
  const MAP_COLORS = ['#1d4ed8', '#0f766e', '#7c3aed', '#9f1239', '#c2410c', '#ca8a04', '#475569', '#14212b'];
  const MAP_KINDS = {
    shelf: { en: 'Shelf', ar: 'رف', w: 180, h: 60 },
    door: { en: 'Door', ar: 'باب', w: 160, h: 18, color: '#ffffff' },
    counter: { en: 'Counter', ar: 'الكونتوار', w: 160, h: 30, color: '#14212b' },
    stairs: { en: 'Stairs', ar: 'درج', w: 100, h: 300, color: '#ffffff' },
    note: { en: 'Note', ar: 'ملاحظة', w: 160, h: 50, color: 'none' },
  };
  const MAP_DEFAULT = [
    { kind: 'shelf', letter: 'A', name: 'رفوف الحيط الخلفي', x: 300, y: 18, w: 460, h: 60, color: '#1d4ed8' },
    { kind: 'shelf', letter: 'B', name: 'رفوف الحيط اليمين', x: 912, y: 180, w: 70, h: 380, color: '#0f766e' },
    { kind: 'shelf', letter: 'C', name: 'ستاند النص', x: 420, y: 190, w: 200, h: 70, color: '#7c3aed' },
    { kind: 'shelf', letter: 'D', name: 'ستاند القساطل', x: 640, y: 340, w: 70, h: 200, color: '#9f1239' },
    { kind: 'shelf', letter: 'E', name: 'عدة معلقة', x: 790, y: 18, w: 190, h: 40, color: '#c2410c' },
    { kind: 'shelf', letter: 'F', name: 'تحت الدرج', x: 135, y: 270, w: 90, h: 240, color: '#ca8a04' },
    { kind: 'shelf', letter: 'G', name: 'رفوش وفؤوس', x: 135, y: 520, w: 130, h: 50, color: '#475569' },
    { kind: 'stairs', name: 'الدرج', x: 18, y: 90, w: 110, h: 420, color: '#ffffff' },
    { kind: 'counter', name: 'الكونتوار', x: 130, y: 600, w: 170, h: 30, color: '#14212b' },
    { kind: 'door', name: 'المدخل', x: 420, y: 662, w: 180, h: 18, color: '#ffffff' },
  ];
  // draft for the second garage: Nidaa moves and renames these in the editor
  // Garage 2, laid out from Nidaa's photos (18 Dec): front wall: glass front on the left, roller door on the right; black parts cabinet on the right wall next to E; side door to Garage 1 between H and B
  const GARAGE2_DEFAULT = [
    { kind: 'shelf', letter: 'A', name: 'رفوف الحيط الخلفي', x: 250, y: 0, w: 235, h: 50, color: '#0f766e', levels: 4 },
    { kind: 'shelf', letter: 'F', name: 'رفوف الخلفي', x: 505, y: 0, w: 245, h: 50, color: '#7c3aed', levels: 4 },
    { kind: 'shelf', letter: 'B', name: 'رفوف الحيط الشمال', x: 250, y: 50, w: 50, h: 335, color: '#15803d', levels: 5 },
    { kind: 'shelf', letter: 'H', name: 'رفوف الحيط الشمال', x: 250, y: 490, w: 50, h: 192, color: '#1d4ed8', levels: 6 },
    { kind: 'shelf', letter: 'C', name: 'رفوف الحيط اليمين', x: 700, y: 60, w: 50, h: 220, color: '#9f1239', levels: 6 },
    { kind: 'shelf', letter: 'E', name: 'رفوف الحيط اليمين', x: 700, y: 290, w: 50, h: 205, color: '#c2410c', levels: 6 },
    { kind: 'shelf', letter: 'G', name: 'ستاند النص', x: 440, y: 170, w: 55, h: 280, color: '#db2777', levels: 5 },
    { kind: 'shelf', letter: 'D', name: 'ستاند النص', x: 500, y: 170, w: 55, h: 280, color: '#b45309', levels: 5 },
    { kind: 'shelf', letter: 'K', name: 'خزانة القطع', x: 690, y: 505, w: 60, h: 170, color: '#14212b', levels: 4 },
    { kind: 'door', name: 'باب للكاراج 1', x: 250, y: 393, w: 14, h: 92, color: '#ffffff' },
  { kind: 'door', name: 'شباك إزاز · Window', x: 305, y: 682, w: 305, h: 18, color: '#ffffff' },
  { kind: 'door', name: 'باب إزاز · Glass door', x: 610, y: 682, w: 135, h: 18, color: '#ffffff' },
  ];
  // the store upstairs over both garages (Nidaa's video, 19 Dec): a third place to put items
  const UPSTAIRS_DEFAULT = [
    { kind: 'shelf', letter: 'P', name: 'ستاند القساطل · Pipe stand', x: 250, y: 560, w: 500, h: 80, color: '#16a34a', levels: 4 },
    { kind: 'shelf', letter: 'A', name: 'رفوف الحيط الخلفي', x: 20, y: 10, w: 600, h: 50, color: '#0f766e', levels: 5 },
    { kind: 'shelf', letter: 'B', name: 'رفوف الحيط الشمال', x: 10, y: 80, w: 50, h: 200, color: '#15803d', levels: 5 },
    { kind: 'shelf', letter: 'C', name: 'رفوف الحيط اليمين', x: 940, y: 280, w: 50, h: 300, color: '#9f1239', levels: 5 },
    { kind: 'shelf', letter: 'D', name: 'ستاند النص', x: 300, y: 200, w: 360, h: 55, color: '#b45309', levels: 5 },
    { kind: 'shelf', letter: 'E', name: 'ستاند النص', x: 300, y: 260, w: 360, h: 55, color: '#db2777', levels: 5 },
    { kind: 'door', name: 'الباب · Door', x: 0, y: 600, w: 14, h: 85, color: '#ffffff' },
    { kind: 'door', name: 'شباك · Window', x: 330, y: 682, w: 120, h: 18, color: '#ffffff' },
    { kind: 'door', name: 'شباك · Window', x: 550, y: 682, w: 120, h: 18, color: '#ffffff' },
  ];
  const AR_NUM = (n) => String(n); // Nidaa: all numbers in 1 2 3, also next to Arabic words
  const garageName = (n) => 'Garage ' + n + ' · الكاراج ' + AR_NUM(n);
  // maps = [{id:'g1', name, shapes}, ...]; an old single map becomes Garage 1
  function mapsFrom(m) {
    let maps = [];
    if (m && Array.isArray(m.maps)) maps = m.maps.filter((g) => g && g.id && Array.isArray(g.shapes));
    else if (m && Array.isArray(m.shapes) && m.shapes.length) maps = [{ id: 'g1', name: garageName(1), shapes: m.shapes }];
    if (!maps.length) maps = [{ id: 'g1', name: garageName(1), shapes: JSON.parse(JSON.stringify(MAP_DEFAULT)) }];
    if (maps.length === 1 && !(m && m.maps)) maps.push({ id: 'g2', name: garageName(2), shapes: JSON.parse(JSON.stringify(GARAGE2_DEFAULT)) });
    if (!maps.some((g) => g.id === 'g3')) maps.push({ id: 'g3', name: 'Upstairs · الطابق الفوق', shapes: JSON.parse(JSON.stringify(UPSTAIRS_DEFAULT)) });
    return maps;
  }
  async function viewMap() {
    let maps;
    try { const r = await api('GET', 'map'); maps = mapsFrom(r.map); } catch (e) { maps = mapsFrom(null); }
    maps = JSON.parse(JSON.stringify(maps));
    let nextId = 1;
    maps.forEach((g) => g.shapes.forEach((s) => { s.id = nextId++; }));
    let cur = Math.max(0, maps.findIndex((g) => g.id === ui.mapGarage)), shapes = maps[cur].shapes, sel = null, dirty = false;
    V.innerHTML = '<div class="row"><h1 class="grow">Shop map · خريطة المحل</h1>' +
      '<a class="btn big" href="#places">📍 Put items on shelves · رتّب</a><button class="btn big primary" id="msave" type="button">💾 Save · احفظ</button></div>' +
      '<div class="row" id="mtabs" style="gap:8px;margin:10px 0"></div>' +
      '<p class="muted">Drag a box to move it. Drag its round corner to make it bigger or smaller. Press a box to change its name, levels or colour. · اسحب لتحرّك، والزاوية لتكبّر</p>' +
      '<div class="row" style="gap:8px;margin:10px 0">' + Object.keys(MAP_KINDS).map((k) => '<button class="btn" type="button" data-addk="' + k + '">+ ' + MAP_KINDS[k].en + ' · ' + MAP_KINDS[k].ar + '</button>').join('') + '</div>' +
      '<div id="mmsg"></div><div class="inv"><section class="right" style="flex:1 1 640px"><svg id="msvg" viewBox="0 0 1000 700" style="width:100%;background:#f3e3cf;border:8px solid #14212b;border-radius:6px;touch-action:none;user-select:none"></svg></section>' +
      '<section class="left" style="flex-basis:300px" id="mpanel"></section></div>';
    const svg = document.getElementById('msvg'), panel = document.getElementById('mpanel');
    const mark = () => { dirty = true; document.getElementById('msave').textContent = '💾 Save changes · احفظ'; };
    function drawTabs() {
      document.getElementById('mtabs').innerHTML = maps.map((g, i) => '<button class="btn big' + (i === cur ? ' primary' : '') + '" type="button" data-gt="' + i + '">🏠 ' + esc(g.name) + '</button>').join('') +
        '<button class="btn" type="button" id="mgadd">+ New garage · كاراج جديد</button>' +
        '<label class="row" style="gap:6px;margin-inline-start:auto">Garage name · اسم الكاراج <input id="mgname" type="text" dir="auto" value="' + esc(maps[cur].name) + '" style="max-width:260px"></label>';
      document.getElementById('mgname').oninput = (e) => { maps[cur].name = e.target.value; mark(); const b = document.querySelector('[data-gt="' + cur + '"]'); if (b) b.textContent = '🏠 ' + e.target.value; };
      document.getElementById('mgadd').onclick = () => {
        let n = maps.length + 1; while (maps.some((g) => g.id === 'g' + n)) n++;
        maps.push({ id: 'g' + n, name: garageName(n), shapes: [{ id: nextId++, kind: 'door', name: 'الباب', x: 420, y: 662, w: 180, h: 18, color: '#ffffff' }] });
        cur = maps.length - 1; shapes = maps[cur].shapes; sel = null; mark(); drawTabs(); draw();
      };
    }
    document.getElementById('mtabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-gt]');
      if (!b) return;
      cur = Number(b.dataset.gt); ui.mapGarage = maps[cur].id; shapes = maps[cur].shapes; sel = null; drawTabs(); draw();
    });
    const label = (s) => s.kind === 'shelf' ? (s.name || s.letter || '') : (s.name || MAP_KINDS[s.kind].ar);
    function draw() {
      svg.innerHTML = shapes.map((s) => {
        const on = sel === s.id, fill = s.color || '#1d4ed8', light = fill === '#ffffff' || fill === 'none';
        const tx = light ? '#14212b' : '#fff', vert = s.h > s.w * 1.4;
        const cx = s.x + s.w / 2, cy = s.y + s.h / 2;
        let extra = '';
        if (s.kind === 'stairs') for (let k = 1; k < 10; k++) extra += vert ? '<line x1="' + s.x + '" x2="' + (s.x + s.w) + '" y1="' + (s.y + s.h * k / 10) + '" y2="' + (s.y + s.h * k / 10) + '" stroke="#9aa5b1" stroke-width="3"/>' : '<line y1="' + s.y + '" y2="' + (s.y + s.h) + '" x1="' + (s.x + s.w * k / 10) + '" x2="' + (s.x + s.w * k / 10) + '" stroke="#9aa5b1" stroke-width="3"/>';
        const fs = Math.max(12, Math.min(22, (vert ? s.h : s.w) / Math.max(6, label(s).length * 0.62)));
        return '<g data-sid="' + s.id + '" style="cursor:move">' +
          '<rect x="' + s.x + '" y="' + s.y + '" width="' + s.w + '" height="' + s.h + '" rx="6" fill="' + (fill === 'none' ? 'transparent' : fill) + '" stroke="' + (on ? '#f59e0b' : (light ? '#9aa5b1' : 'none')) + '" stroke-width="' + (on ? 6 : 3) + '"' + (s.kind === 'note' ? ' stroke-dasharray="8 6"' : '') + '/>' + extra +
          '<text x="' + cx + '" y="' + cy + '" text-anchor="middle" dominant-baseline="central" font-size="' + fs + '" font-weight="700" fill="' + tx + '"' + (vert ? ' transform="rotate(90 ' + cx + ' ' + cy + ')"' : '') + ' style="pointer-events:none">' + esc(label(s)) + '</text>' +
          (on ? '<circle data-rs="' + s.id + '" cx="' + (s.x + s.w) + '" cy="' + (s.y + s.h) + '" r="16" fill="#f59e0b" stroke="#fff" stroke-width="3" style="cursor:nwse-resize"/>' : '') + '</g>';
      }).join('');
      drawPanel();
    }
    function drawPanel() {
      const s = shapes.find((x) => x.id === sel);
      if (!s) { panel.innerHTML = '<div class="box" style="margin-top:0"><b>Press a box on the map to change it.</b><br><span class="small muted">اكبس على مربّع لتغيّرو</span><p class="small muted" style="margin-top:10px">' + shapes.filter((x) => x.kind === 'shelf').length + ' shelves in ' + esc(maps[cur].name) + '.</p></div>'; return; }
      panel.innerHTML = '<div class="box" style="margin-top:0"><h2 style="margin-top:0">' + MAP_KINDS[s.kind].en + ' · ' + MAP_KINDS[s.kind].ar + '</h2><div class="form" style="grid-template-columns:1fr">' +
        '<label>Name · الاسم<input id="mname" type="text" dir="auto" value="' + esc(s.name || '') + '" style="font-size:20px;font-weight:700"></label>' +
        (s.kind === 'shelf' ? '<label>Highest level? · أعلى طبقة؟ <span class="small muted">(0 = floor · الأرض)</span><input id="mlev" type="text" inputmode="decimal" dir="ltr" autocomplete="off" min="1" max="20" value="' + esc(s.levels || 6) + '" style="font-size:22px;font-weight:700"></label>' +
          '<label style="flex-direction:row;align-items:center;gap:10px;font-size:18px"><input id="mfloor" type="checkbox" style="width:28px;height:28px"' + (s.nofloor ? '' : ' checked') + '> Floor under it (level 0) · في أرض تحتو</label>' +
          '<label>Short letter (for the computer) · حرف<input id="mlet" type="text" maxlength="4" value="' + esc(s.letter || '') + '" style="text-transform:uppercase"></label>' : '') + '</div>' +
        (s.kind === 'shelf' || s.kind === 'note' ? '<div class="small" style="margin-top:8px">Colour · اللون</div><div class="row" style="gap:6px;margin-top:4px">' + MAP_COLORS.map((c) => '<button type="button" data-col="' + c + '" aria-label="Colour ' + c + '" style="width:40px;height:40px;border-radius:10px;background:' + c + ';border:' + (s.color === c ? '4px solid #f59e0b' : '2px solid #dfe5ea') + ';cursor:pointer"></button>').join('') + '</div>' : '') +
        '<div class="row" style="gap:8px;margin-top:12px"><button class="btn" type="button" id="mturn">↻ Turn · لفّ</button><button class="btn" type="button" id="mdup">⧉ Copy · نسخة</button><button class="btn" type="button" id="mdel" style="color:#9f1239">🗑 Delete · امسح</button></div>' +
        '<button class="btn" type="button" id="mdone" style="margin-top:10px;width:100%">Done · خلصت</button></div>';
      const upd = () => { draw(); mark(); };
      const L = document.getElementById('mlet');
      if (L) L.oninput = () => { s.letter = L.value.toUpperCase().trim(); mark(); redrawOnly(); };
      document.getElementById('mname').oninput = (e) => { s.name = e.target.value; mark(); redrawOnly(); };
      const LV = document.getElementById('mlev');
      const FL = document.getElementById('mfloor');
      if (FL) FL.onchange = () => { s.nofloor = !FL.checked; mark(); };
      if (LV) LV.oninput = () => { const n = Math.round(Number(LV.value)); if (n >= 1 && n <= 20) { s.levels = n; mark(); } };
      panel.querySelectorAll('[data-col]').forEach((b) => { b.onclick = () => { s.color = b.dataset.col; upd(); }; });
      document.getElementById('mturn').onclick = () => { const cx = s.x + s.w / 2, cy = s.y + s.h / 2; [s.w, s.h] = [s.h, s.w]; s.x = clampX(cx - s.w / 2, s.w); s.y = clampY(cy - s.h / 2, s.h); upd(); };
      document.getElementById('mdup').onclick = () => { const c = Object.assign({}, s, { id: nextId++, x: clampX(s.x + 30, s.w), y: clampY(s.y + 30, s.h) }); if (c.kind === 'shelf') c.letter = nextLetter(); shapes.push(c); sel = c.id; upd(); };
      document.getElementById('mdel').onclick = () => { shapes.splice(shapes.indexOf(s), 1); sel = null; upd(); };
      document.getElementById('mdone').onclick = () => { sel = null; draw(); };
    }
    function redrawOnly() { const keep = document.activeElement && document.activeElement.id; const pos = keep && document.activeElement.selectionStart; draw(); if (keep) { const el = document.getElementById(keep); if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch (e) { /* ignore */ } } } }
    const clampX = (x, w) => Math.max(0, Math.min(1000 - w, Math.round(x / 5) * 5));
    const clampY = (y, h) => Math.max(0, Math.min(700 - h, Math.round(y / 5) * 5));
    function nextLetter() { const used = new Set(shapes.map((x) => x.letter)); for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') if (!used.has(c)) return c; for (let i = 1; i < 99; i++) if (!used.has('S' + i)) return 'S' + i; return ''; }
    const pt = (e) => { const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; return p.matrixTransform(svg.getScreenCTM().inverse()); };
    let drag = null;
    svg.addEventListener('pointerdown', (e) => {
      const rs = e.target.closest('[data-rs]'), g = e.target.closest('[data-sid]');
      if (!g) { if (sel) { sel = null; draw(); } return; }
      const s = shapes.find((x) => x.id === Number(g.dataset.sid)), p = pt(e);
      if (sel !== s.id) { sel = s.id; draw(); }
      drag = { s: s, mode: rs ? 'size' : 'move', dx: p.x - s.x, dy: p.y - s.y, moved: false };
      svg.setPointerCapture(e.pointerId); e.preventDefault();
    });
    svg.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const p = pt(e), s = drag.s;
      if (drag.mode === 'move') { s.x = clampX(p.x - drag.dx, s.w); s.y = clampY(p.y - drag.dy, s.h); }
      else { s.w = Math.max(20, Math.min(1000 - s.x, Math.round((p.x - s.x) / 5) * 5)); s.h = Math.max(14, Math.min(700 - s.y, Math.round((p.y - s.y) / 5) * 5)); }
      drag.moved = true; draw();
    });
    const end = () => { if (drag && drag.moved) mark(); drag = null; };
    svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
    V.querySelectorAll('[data-addk]').forEach((b) => {
      b.onclick = () => {
        const k = b.dataset.addk, d = MAP_KINDS[k];
        const s = { id: nextId++, kind: k, name: k === 'shelf' ? 'رف جديد' : d.ar, x: 420, y: 310, w: d.w, h: d.h, color: d.color || MAP_COLORS[shapes.length % MAP_COLORS.length] };
        if (k === 'shelf') { s.letter = nextLetter(); s.levels = 6; }
        shapes.push(s); sel = s.id; draw(); mark();
        document.getElementById('mmsg').innerHTML = '<div class="msg good">Added a new ' + d.en.toLowerCase() + ' in the middle. Drag it to its place and give it a name. · انضاف بالنص، اسحبو لمحلّو وسمّيه</div>';
      };
    });
    document.getElementById('msave').onclick = async () => {
      for (const g of maps) {
        g.shapes.forEach((x) => { if (x.kind === 'shelf' && !x.letter) { const used = new Set(g.shapes.map((y) => y.letter)); for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') if (!used.has(c)) { x.letter = c; break; } } });
        const letters = g.shapes.filter((x) => x.kind === 'shelf' && x.letter).map((x) => x.letter);
        const twice = letters.filter((l, i) => letters.indexOf(l) !== i);
        if (twice.length) { document.getElementById('mmsg').innerHTML = '<div class="msg err">In ' + esc(g.name) + ', two shelves have the letter ' + esc(twice[0]) + '. Give each shelf its own letter. · كل رف إلو حرف</div>'; return; }
      }
      try {
        await api('POST', 'map', { maps: maps.map((g) => ({ id: g.id, name: g.name || g.id, shapes: g.shapes.map((s) => ({ kind: s.kind, letter: s.letter || '', name: s.name || '', x: s.x, y: s.y, w: s.w, h: s.h, color: s.color, levels: s.kind === 'shelf' ? (Number(s.levels) || 6) : undefined, nofloor: s.kind === 'shelf' && s.nofloor ? true : undefined })) })) });
        dirty = false; await loadMap(true); document.getElementById('msave').textContent = '💾 Save · احفظ';
        document.getElementById('mmsg').innerHTML = '<div class="msg good">Map saved. · انحفظت الخريطة</div>';
      } catch (e) { document.getElementById('mmsg').innerHTML = errBox(e); }
    };
    window.onbeforeunload = () => (dirty ? true : undefined);
    drawTabs(); draw();
  }

  // ---------- shelf places: garage + shelf + level (0 = floor), shown on the map ----------
  // stored in items.location: "C-3" in garage 1, "G2:C-3" in garage 2
  let MAPS = null;
  async function loadMap(force) {
    if (MAPS && !force) return MAPS;
    try { const r = await api('GET', 'map'); MAPS = mapsFrom(r.map); } catch (e) { MAPS = mapsFrom(null); }
    return MAPS;
  }
  const parseLoc = (s) => {
    s = String(s || '').trim();
    if (!s) return null;
    let g = 'g1';
    const gm = s.match(/^G(\d+)\s*:\s*(.*)$/i);
    if (gm) { g = 'g' + gm[1]; s = gm[2]; }
    const m = s.match(/^([A-Za-z0-9]+)\s*-\s*(\d+)$/);
    return m ? { g: g, letter: m[1].toUpperCase(), level: Number(m[2]) } : { g: g, letter: s.toUpperCase(), level: null };
  };
  const mkLoc = (g, letter, level) => (g && g !== 'g1' ? g.toUpperCase() + ':' : '') + letter + (level != null && level >= 0 ? '-' + level : '');
  const garageOf = (g) => (MAPS || []).find((x) => x.id === g);
  const shelfOf = (g, letter) => { const m = garageOf(g); return m ? m.shapes.find((x) => x.kind === 'shelf' && (x.letter || '').toUpperCase() === letter) : null; };
  // a shelf's name; when two shelves share a name, its letter tells them apart
  const shelfName = (g, sh) => {
    if (!sh) return '';
    const m = garageOf(g), nm = sh.name || '';
    if (!nm) return 'Shelf ' + sh.letter;
    const dup = m && m.shapes.filter((x) => x.kind === 'shelf' && (x.name || '') === nm).length > 1;
    return nm + (dup ? ' (' + sh.letter + ')' : '');
  };
  const levelTxt = (n) => n === 0 ? 'floor · عالأرض' : 'level ' + n + ' · طبقة ' + AR_NUM(n);
  const shortG = (g) => { const m = garageOf(g); return m ? String(m.name || '').split(' · ')[0] : g; };
  function locTxt(s) {
    const p = parseLoc(s);
    if (!p) return '';
    const sh = shelfOf(p.g, p.letter);
    if (!sh) return String(s);
    return ((MAPS || []).length > 1 ? shortG(p.g) + ' · ' : '') + shelfName(p.g, sh) + (p.level != null ? ' · ' + levelTxt(p.level) : '');
  }
  function mapSvg(shapes, hi, clickable) {
    return '<svg viewBox="0 0 1000 700" style="width:100%;background:#f3e3cf;border:6px solid #14212b;border-radius:6px;display:block">' + shapes.map((s) => {
      const fill = s.color || '#1d4ed8', light = fill === '#ffffff' || fill === 'none', on = hi && s.kind === 'shelf' && s.letter === hi;
      const vert = s.h > s.w * 1.4, cx = s.x + s.w / 2, cy = s.y + s.h / 2;
      const lab = s.name || s.letter || '';
      const fs = Math.max(14, Math.min(30, (vert ? s.h : s.w) / Math.max(4, lab.length * 0.6), (vert ? s.w : s.h) * 0.6));
      const dim = hi && !on && s.kind === 'shelf';
      return '<g' + (clickable && s.kind === 'shelf' && s.letter ? ' data-shelf="' + esc(s.letter) + '" style="cursor:pointer"' : '') + (dim ? ' opacity=".35"' : '') + '>' +
        '<rect x="' + s.x + '" y="' + s.y + '" width="' + s.w + '" height="' + s.h + '" rx="6" fill="' + (fill === 'none' ? 'transparent' : fill) + '" stroke="' + (on ? '#f59e0b' : (light ? '#9aa5b1' : 'none')) + '" stroke-width="' + (on ? 12 : 3) + '"/>' +
        '<text x="' + cx + '" y="' + cy + '" text-anchor="middle" dominant-baseline="central" font-size="' + fs + '" font-weight="800" fill="' + (light ? '#14212b' : '#fff') + '"' + (vert ? ' transform="rotate(90 ' + cx + ' ' + cy + ')"' : '') + ' style="pointer-events:none">' + esc(lab) + '</text></g>';
    }).join('') + '</svg>';
  }
  // the three steps, used by the "Set place" dialog and the "Put items on shelves" page
  function garageBtns(g) {
    return '<div class="row" style="gap:8px">' + MAPS.map((m) => '<button class="btn big' + (m.id === g ? ' primary' : '') + '" type="button" data-gar="' + esc(m.id) + '">🏠 ' + esc(m.name) + '</button>').join('') + '</div>';
  }
  function shelfBtns(g, letter) {
    const m = garageOf(g);
    if (!m) return '';
    const list = m.shapes.filter((x) => x.kind === 'shelf' && x.letter);
    return '<div class="row" style="gap:8px">' + list.map((s) => '<button class="btn big' + (s.letter === letter ? ' primary' : '') + '" type="button" data-shelf="' + esc(s.letter) + '" dir="auto" style="border-inline-start:10px solid ' + esc(s.color || '#1d4ed8') + '">' + esc(shelfName(g, s)) + '</button>').join('') + (list.length ? '' : '<span class="muted">No shelves in this garage yet. Add them in the map. · ما في رفوف</span>') + '</div>';
  }
  function levelBtns(sh, level) {
    return '<div class="row" style="gap:8px">' + Array.from({ length: (Number(sh.levels) || 6) + 1 }, (_, i) => i).filter((i) => !(sh.nofloor && i === 0)).map((i) => '<button class="btn big' + (level === i ? ' primary' : '') + '" type="button" data-lev="' + i + '" style="min-width:64px;font-size:24px">' + (i === 0 ? '0 <span class="small">floor · أرض</span>' : i) + '</button>').join('') + '</div>';
  }
  // one dialog: garage, then shelf by its name (or on the map), then its level
  async function placeDialog(it, done) {
    await loadMap();
    const cur = parseLoc(it.location);
    let g = (cur && garageOf(cur.g) && cur.g) || ui.lastGarage || MAPS[0].id;
    let letter = (cur && shelfOf(cur.g, cur.letter) && cur.letter) || (g === ui.lastGarage && ui.lastShelf) || '';
    const d = dialog('<h2>Where is it? · وين موجود؟</h2><p dir="rtl" style="text-align:start"><b>' + esc(it.name) + '</b></p><div id="pbody"></div><div id="pe"></div>' +
      '<div class="actions"><button class="btn" type="button" id="pnolev">Shelf only, no level · بلا طبقة</button><button class="btn" type="button" id="pclear">Clear place · امسح المكان</button><button class="btn" type="button" id="pcx">Cancel · إلغاء</button></div>');
    d.firstElementChild.style.maxWidth = '1100px';
    const draw = () => {
      const sh = shelfOf(g, letter);
      d.querySelector('#pbody').innerHTML = (MAPS.length > 1 ? '<p style="margin:6px 0"><b>1. Which garage? · أي كاراج؟</b></p>' + garageBtns(g) : '') +
        '<div style="display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start"><div style="flex:1 1 380px">' +
        '<p style="margin:14px 0 6px"><b>' + (MAPS.length > 1 ? '2' : '1') + '. Which shelf? · أي رف؟</b> <span class="small muted">(press its name or on the map)</span></p>' + shelfBtns(g, letter) +
        (sh ? '<p id="plevs" style="margin:14px 0 6px"><b>' + (MAPS.length > 1 ? '3' : '2') + '. ' + esc(shelfName(g, sh)) + ': which level? · أي طبقة؟</b> <span class="small muted">(0 = on the floor · 0 = عالأرض)</span></p>' + levelBtns(sh, cur && cur.g === g && cur.letter === letter ? cur.level : null) : '') +
        '</div><div style="flex:1 1 380px;margin-top:14px">' + mapSvg(garageOf(g).shapes, letter, true) + '</div></div>';
      d.querySelector('#pnolev').hidden = !sh;
    };
    const save = async (loc) => {
      try {
        const r = await api('POST', 'item/' + it.id + '/place', { location: loc });
        if (loc) { ui.lastGarage = g; ui.lastShelf = letter; }
        it.location = r.location;
        if (S.byId[it.id]) S.byId[it.id].location = r.location;
        closeDialog(); if (done) done(r.location);
      } catch (err) { d.querySelector('#pe').innerHTML = errBox(err); }
    };
    draw();
    d.firstElementChild.addEventListener('click', (e) => {
      const ga = e.target.closest('[data-gar]');
      if (ga) { if (g !== ga.dataset.gar) { g = ga.dataset.gar; letter = ''; } draw(); return; }
      const s = e.target.closest('[data-shelf]');
      if (s) { letter = s.dataset.shelf; draw(); const lv = d.querySelector('#plevs'); if (lv) lv.scrollIntoView({ block: 'nearest' }); return; }
      const b = e.target.closest('[data-lev]');
      if (b) save(mkLoc(g, letter, Number(b.dataset.lev)));
    });
    d.querySelector('#pnolev').onclick = () => save(mkLoc(g, letter, null));
    d.querySelector('#pcx').onclick = closeDialog;
    d.querySelector('#pclear').onclick = () => save('');
  }
  // fast way while counting: choose garage + shelf + level once, then tap items to put them there
  async function viewPlaces() {
    await loadMap();
    let g = (ui.lastGarage && garageOf(ui.lastGarage)) ? ui.lastGarage : MAPS[0].id;
    let letter = ui.lastShelf || '', level = ui.lastLevel == null ? null : ui.lastLevel;
    // coming from the 3D garage: start at the shelf and level pressed there
    try { const at = JSON.parse(localStorage.getItem('placeAt') || 'null'); localStorage.removeItem('placeAt');
      if (at && garageOf(at.g) && shelfOf(at.g, at.letter)) { g = at.g; letter = at.letter; level = at.level == null ? null : Number(at.level); ui.lastGarage = g; ui.lastShelf = letter; ui.lastLevel = level; } } catch (e) { /* ignore */ }
    if (!shelfOf(g, letter)) { letter = ''; level = null; }
    const ticked = new Set(); let undo = null;
    V.innerHTML = '<h1>Put items on shelves · رتّب الأصناف عالرفوف</h1><p class="muted">Choose the garage, the shelf and the level you are standing at. Then tick the items that are there (or press <b>☑ Tick all</b> for a whole category) and press <b>📍 Put ticked here</b>. · اختار الرف والطبقة، علّم عالأصناف وكبس "حطّهن هون"</p>' +
      '<div class="inv"><section class="left" style="flex-basis:480px"><div id="qside"></div></section>' +
      '<section class="right"><div id="qnow"></div><div class="search"><input id="qq" type="search" placeholder="🔍 Search an item · ابحث" autocomplete="off"></div>' +
      '<div class="row" style="margin:8px 0"><select id="qcat" style="max-width:320px"><option value="">All categories · كل الفئات</option>' + S.cats.map((c) => '<option value="' + esc(c.code) + '">' + esc(c.ar + ' · ' + c.en) + '</option>').join('') + '</select>' +
      '<label class="row" style="gap:6px"><input id="qno" type="checkbox" checked style="width:24px;height:24px"> Only items with no place yet · بلا مكان</label></div>' +
      '<div id="qmsg"></div><div id="qbar" class="row" style="gap:8px;margin:8px 0;position:sticky;top:0;background:#f6f8fb;z-index:2;padding:6px 0"></div><div id="qlist" class="list"></div></section></div>';
    const by = (id) => document.getElementById(id);
    const here = () => (letter && level != null ? mkLoc(g, letter, level) : '');
    const drawSide = () => {
      const sh = shelfOf(g, letter);
      by('qside').innerHTML = (MAPS.length > 1 ? '<p style="margin:0 0 6px"><b>1. Garage · الكاراج</b></p>' + garageBtns(g) : '') +
        '<p style="margin:12px 0 6px"><b>' + (MAPS.length > 1 ? '2' : '1') + '. Shelf · الرف</b></p>' + shelfBtns(g, letter) +
        '<div style="margin-top:10px">' + mapSvg(garageOf(g).shapes, letter, true) + '</div>' +
        (sh ? '<p style="margin:12px 0 6px"><b>' + (MAPS.length > 1 ? '3' : '2') + '. ' + esc(shelfName(g, sh)) + ', level · الطبقة:</b> <span class="small muted">(0 = floor)</span></p>' + levelBtns(sh, level) : '');
      const h = here();
      by('qnow').innerHTML = '<div class="box" style="margin-top:0;font-size:20px">' + (h ? 'Putting items on: <b>' + esc(locTxt(h)) + '</b> · ' + S.items.filter((x) => x.location === h).length + ' items there' : '<span class="muted">First choose a shelf and a level on the left.</span>') + '</div>';
      drawList();
    };
    const drawList = () => {
      const h = here();
      const q = by('qq').value.trim(), c = by('qcat').value, onlyNo = by('qno').checked;
      if (!q && !c && !onlyNo) { by('qlist').innerHTML = ''; return; }
      let list = search(q, c);
      if (onlyNo) list = list.filter((x) => !x.location);
      shown = list.slice(0, 200).filter((it) => !(h && it.location === h));
      by('qlist').innerHTML = list.slice(0, 200).map((it) => {
        const here0 = h && it.location === h, on = ticked.has(it.id);
        return '<label class="li" style="cursor:pointer;gap:10px' + (on ? ';background:#fff4d6' : '') + '">' +
          (here0 ? '<span class="pill">✓ here</span>' : '<input type="checkbox" data-tick="' + it.id + '"' + (on ? ' checked' : '') + ' style="width:30px;height:30px;flex:none">') +
          '<span style="flex:1"><b dir="rtl">' + esc(it.name) + '</b> <span class="small muted">' + esc(it.code) + (it.location ? ' · 📍 ' + esc(locTxt(it.location)) : '') + '</span></span>' +
          (here0 ? '' : '<button class="btn" type="button" data-here="' + it.id + '"' + (h ? '' : ' disabled') + '>📍 Here · هون</button>') + '</label>';
      }).join('') +
        (list.length > 200 ? '<p class="muted small">' + (list.length - 200) + ' more. Search or choose a category.</p>' : '') + (list.length ? '' : '<p class="muted">Nothing found.</p>');
      drawBar();
    };
    let shown = [];
    const drawBar = () => {
      const h = here(), n = ticked.size;
      by('qbar').innerHTML = (shown.length ? '<button class="btn" type="button" id="qall">☑ Tick all shown · علّم الكل (' + shown.length + ')</button>' : '') +
        (n ? '<button class="btn" type="button" id="qnone">☐ Untick · شيل العلامات</button>' : '') +
        '<button class="btn big primary" type="button" id="qput"' + (h && n ? '' : ' disabled') + '>📍 Put ' + n + ' ticked here · حطّهن هون</button>' +
        (undo ? '<button class="btn" type="button" id="qundo">↩ Undo last · رجّع</button>' : '') +
        (!h && n ? '<span class="small muted">Choose a shelf and a level first.</span>' : '');
    };
    by('qbar').onclick = async (e) => {
      const t = e.target.closest('button'); if (!t) return;
      if (t.id === 'qall') { shown.forEach((it) => ticked.add(it.id)); drawList(); return; }
      if (t.id === 'qnone') { ticked.clear(); drawList(); return; }
      if (t.id === 'qundo' && undo) {
        const u = undo; undo = null; t.disabled = true;
        for (const [id, loc] of u) { try { const r = await api('POST', 'item/' + id + '/place', { location: loc }); S.byId[id].location = r.location; } catch (err) { by('qmsg').innerHTML = errBox(err); break; } }
        by('qmsg').innerHTML = '<div class="msg good">↩ Put back ' + u.length + ' items where they were. · رجعوا لمحلّن</div>'; drawSide(); return;
      }
      if (t.id === 'qput') {
        const h = here(); if (!h || !ticked.size) return;
        const ids = [...ticked], before = []; t.disabled = true;
        let done = 0;
        for (const id of ids) {
          const it = S.byId[id]; if (!it) continue;
          try { before.push([id, it.location || '']); const r = await api('POST', 'item/' + id + '/place', { location: h }); it.location = r.location; done++;
            if (done % 5 === 0) by('qmsg').innerHTML = '<div class="msg">Putting… ' + done + ' / ' + ids.length + '</div>';
          } catch (err) { by('qmsg').innerHTML = errBox(err); break; }
        }
        ticked.clear(); undo = before;
        by('qmsg').innerHTML = '<div class="msg good">📍 ' + done + ' items → ' + esc(locTxt(h)) + ' · انحطّو</div>';
        drawSide();
      }
    };
    V.querySelector('.left').addEventListener('click', (e) => {
      const ga = e.target.closest('[data-gar]');
      if (ga) { if (g !== ga.dataset.gar) { g = ga.dataset.gar; letter = ''; level = null; ui.lastGarage = g; } drawSide(); return; }
      const s = e.target.closest('[data-shelf]');
      if (s) { letter = s.dataset.shelf; level = null; ui.lastGarage = g; ui.lastShelf = letter; drawSide(); return; }
      const b = e.target.closest('[data-lev]');
      if (b) { level = Number(b.dataset.lev); ui.lastLevel = level; drawSide(); }
    });
    by('qlist').addEventListener('change', (e) => {
      const c = e.target.closest('[data-tick]'); if (!c) return;
      const id = Number(c.dataset.tick); if (c.checked) ticked.add(id); else ticked.delete(id);
      c.closest('.li').style.background = c.checked ? '#fff4d6' : ''; drawBar();
    });
    by('qlist').onclick = async (e) => {
      const b = e.target.closest('[data-here]');
      if (!b) return;
      e.preventDefault();
      const it = S.byId[Number(b.dataset.here)], h = here();
      b.disabled = true;
      try {
        const r = await api('POST', 'item/' + it.id + '/place', { location: h });
        undo = [[it.id, it.location || '']]; it.location = r.location; ticked.delete(it.id);
        by('qmsg').innerHTML = '<div class="msg good">📍 <bdi>' + esc(it.name) + '</bdi> → ' + esc(locTxt(h)) + '</div>';
        drawSide();
      } catch (err) { b.disabled = false; by('qmsg').innerHTML = errBox(err); }
    };
    by('qq').oninput = drawList; by('qcat').onchange = drawList; by('qno').onchange = drawList;
    drawSide();
    // places Claude prepared from Nidaa's voice notes: app/web/claude-places.json
    try {
      const r = await fetch('claude-places.json', { cache: 'no-store' });
      if (r.ok) {
        const d = await r.json(), key = 'claudePlaces:' + d.id;
        const lines = (d.lines || []).filter((l) => S.byId[l.id] && S.byId[l.id].location !== l.location);
        if (lines.length && !localStorage.getItem(key)) {
          const box = document.createElement('div'); box.className = 'box'; box.style.cssText = 'margin:0 0 14px;border:3px solid #16a34a';
          const groups = {}; lines.forEach((l) => { (groups[l.location] = groups[l.location] || []).push(l); });
          box.innerHTML = '<h2 style="margin-top:0">🎙 Places from your voice notes · من رسايلك الصوتية</h2><p>' + lines.length + ' items are ready to put on their shelves. · جاهزين ينحطّو</p>' +
            Object.keys(groups).map((loc) => '<details><summary><b>📍 ' + esc(locTxt(loc)) + '</b> · ' + groups[loc].length + ' items</summary><div class="small" dir="rtl">' + groups[loc].map((l) => esc(S.byId[l.id].name)).join('<br>') + '</div></details>').join('') +
            '<div class="row" style="gap:8px;margin-top:10px"><button class="btn big primary" type="button" id="cpgo">✅ Put them all · حطّهن كلّن</button></div><div id="cpmsg"></div>';
          V.insertBefore(box, V.querySelector('.inv'));
          box.querySelector('#cpgo').onclick = async (e) => {
            e.target.disabled = true; const before = []; let done = 0;
            for (const l of lines) {
              const it = S.byId[l.id];
              try { before.push([l.id, it.location || '']); const r2 = await api('POST', 'item/' + l.id + '/place', { location: l.location }); it.location = r2.location; done++;
                if (done % 10 === 0) box.querySelector('#cpmsg').innerHTML = '<div class="msg">Putting… ' + done + ' / ' + lines.length + '</div>';
              } catch (err) { box.querySelector('#cpmsg').innerHTML = errBox(err); break; }
            }
            if (done === lines.length) localStorage.setItem(key, String(Date.now()));
            undo = before;
            box.querySelector('#cpmsg').innerHTML = '<div class="msg good">📍 ' + done + ' items are on their shelves. Press ↩ Undo below if something is wrong. · انحطّو</div>';
            drawSide();
          };
        }
      }
    } catch (e) { /* no file: nothing to show */ }
  }


  // ---------- phone: check price and place only (the server refuses any change from a phone) ----------
  function viewCheck() {
    V.innerHTML = '<h1 style="font-size:26px">Check price · فحص السعر</h1>' +
      '<div class="search"><input id="kq" type="search" placeholder="🔍 Item name · اسم الصنف" autocomplete="off" style="font-size:20px"></div>' +
      '<select id="kc" style="width:100%;margin-top:8px"><option value="">All categories · كل الفئات</option>' + S.cats.map((c) => '<option value="' + esc(c.code) + '">' + esc(c.ar + ' · ' + c.en) + '</option>').join('') + '</select>' +
      '<div id="kl" style="display:flex;flex-direction:column;gap:10px;margin-top:12px"></div>';
    const draw = () => {
      const q = document.getElementById('kq').value.trim(), c = document.getElementById('kc').value;
      if (!q && !c) { document.getElementById('kl').innerHTML = '<p class="muted">Type a name to see its price and place. · اكتب اسم الصنف</p>'; return; }
      const list = search(q, c);
      document.getElementById('kl').innerHTML = list.slice(0, 40).map((it) => {
        const other = it.currency === 'LBP' ? '≈ ' + money(it.price / rate(), 'USD') : '≈ ' + money(it.price * rate(), 'LBP');
        return '<button type="button" class="box" data-k="' + it.id + '" style="margin:0;text-align:start;width:100%;cursor:pointer;font:inherit">' +
          '<div dir="rtl" style="font-size:20px;font-weight:700">' + esc(it.name) + '</div>' +
          '<div class="small muted">' + esc(it.code) + (it.brand && it.brand !== 'عام' ? ' · ' + esc(it.brand) : '') + ' · ' + qtyTxt(it.qty) + ' in stock</div>' +
          '<div class="row" style="justify-content:space-between;align-items:flex-end;margin-top:6px"><span><b style="font-size:28px;color:#1d3f8f">' + money(it.price, it.currency) + '</b> <span class="small muted">' + other + '</span></span>' +
          '<b style="font-size:20px">' + (it.location ? '📍 ' + esc(locTxt(it.location)) : '<span class="muted small">No place yet</span>') + '</b></div>' +
          '<div class="kmap" data-km="' + it.id + '"></div></button>';
      }).join('') + (list.length > 40 ? '<p class="muted small">' + (list.length - 40) + ' more. Type more letters.</p>' : '') + (list.length ? '' : '<p class="muted">Nothing found. · ما في شي</p>');
    };
    document.getElementById('kl').onclick = (e) => {
      const b = e.target.closest('[data-k]');
      if (!b) return;
      const it = S.byId[Number(b.dataset.k)], box = b.querySelector('.kmap'), p = parseLoc(it.location);
      box.innerHTML = box.innerHTML ? '' : (p && shelfOf(p.g, p.letter) ? '<div style="margin-top:8px">' + mapSvg(garageOf(p.g).shapes, p.letter, false) + '</div>' : '<p class="small muted">This item has no place on the map yet.</p>');
    };
    document.getElementById('kq').oninput = draw; document.getElementById('kc').onchange = draw;
    draw();
  }

  async function viewDeleted() {
    const list = await api('GET', 'deleted');
    V.innerHTML = '<h1>Deleted items · الأصناف الممسوحة</h1><p class="muted">These are hidden, not lost. Press <b>Bring back</b> to return one to stock. · مخبّايين مش ضايعين</p><div class="list">' +
      (list.length ? list.map((x) => '<div class="li"><span><a href="#item-' + x.id + '" dir="rtl" style="font-weight:700;text-decoration:underline">' + esc(x.name) + '</a> <span class="small muted">' + esc(x.code) + (x.brand ? ' · ' + esc(x.brand) : '') + ' · ' + qtyTxt(x.qty) + ' · deleted ' + esc((x.updated || '').slice(0, 16)) + '</span></span><button class="btn" type="button" data-back="' + x.id + '">↩ Bring back · رجّع</button></div>').join('') : '<div class="li muted">No deleted items. · ما في شي ممسوح</div>') + '</div>';
    V.querySelector('.list').onclick = async (e) => { const b = e.target.closest('[data-back]'); if (!b) return; await api('POST', 'item/' + b.dataset.back + '/restore'); await boot(); viewDeleted(); };
  }

  // ---------- sync with the phone (USB cable) ----------
  async function viewSync() {
    if (window.IPHONE) return window.IPHONE.viewSync(V, { api: api, boot: boot, esc: esc, APP_VERSION: APP_VERSION });
    let s;
    try { s = await api('GET', 'sync/status'); } catch (e) { V.innerHTML = errBox(e); return; }
    const phone = s.device.name === 'Phone', last = s.peers[0];
    if (s.device.fresh) { V.innerHTML = '<h1>🔄 Sync · مزامنة</h1>' + '<div class="msg" style="background:#fff4d6;border:2px solid #f59e0b;font-size:20px;line-height:1.6;margin-bottom:16px"><b>📱 New phone: get the shop data from the computer first · أول مرة</b><ol style="margin:6px 0 0;padding-inline-start:24px"><li>Open the shop program on the computer.</li><li>Connect the phone to the computer with the USB cable.</li><li>On the phone: Settings → Hotspot &amp; tethering → <b>USB tethering ON</b>.</li><li>On the computer: Sync → <b>🔄 Sync now</b>. Keep this app open.</li></ol></div>' + '<button class="btn big" type="button" id="sre">↻ Check again · شوف إذا وصلت</button>'; document.getElementById('sre').onclick = async () => { await boot(); viewSync(); }; return; }
    V.innerHTML = '<h1>🔄 Sync · مزامنة</h1>' +
      '<p class="muted">This is the <b>' + esc(s.device.name) + '</b>. Sync puts the changes of the phone and the computer together, both ways. Nothing is lost, and it does not matter which one changed first. · بيجمع تغييرات التلفون والكمبيوتر سوا</p>' +
      '<div class="box" style="font-size:18px;max-width:760px"><b>Before you press Sync · قبل ما تكبس:</b><ol style="margin:8px 0 0;padding-inline-start:22px;line-height:1.8">' +
      '<li>The shop program is open on <b>both</b> the phone and the computer.</li>' +
      '<li>The USB cable is connected.</li>' +
      '<li>On the phone: Settings → Hotspot &amp; tethering → <b>USB tethering ON</b>.</li></ol>' +
      (phone ? '<p class="small muted" style="margin-top:8px">Tip: if Sync from the phone does not find the computer, press Sync on the computer instead.</p>' : '') + '</div>' +
      '<button class="btn big primary" id="sgo" type="button" style="font-size:24px;min-height:70px;padding:0 40px;margin:14px 0">🔄 Sync now · زامن هلق</button>' +
      '<div id="smsg"></div>' +
      '<p class="muted">' + (last ? 'Last sync with the ' + esc(last.name || 'other device') + ': <b>' + esc((last.last || '').slice(0, 16)) + '</b>' : 'Never synced yet. · ما صار في مزامنة بعد') + '</p>' +
      (phone ? '' : '<div class="box" style="max-width:760px;margin-top:22px"><b>First time on a new phone · أول مرة:</b> press the button, then follow the steps in the file <b>HOW TO - phone</b> in the folder <b>shop-program\\phone system</b>.<br>' +
        '<button class="btn" id="scopy" type="button" style="margin-top:8px">📦 Make phone copy · نسخة للتلفون</button><div id="scm"></div></div>' +
        '<div class="box" style="max-width:760px;margin-top:22px;font-size:18px;line-height:1.7"><b>🍏 iPhone · آيفون</b><br>The iPhone syncs from its own Sync page. Turn on <b>Personal Hotspot</b> on the iPhone and connect this computer to it (Wi-Fi). ' +
        'The iPhone then asks for this computer\'s number: <b dir="ltr">' + esc((S.ips || []).join('  or  ') || '—') + '</b><br>' +
        '<button class="btn" id="sipc" type="button" style="margin-top:8px">🍏 Add a new iPhone · زيد آيفون</button><div id="sipm"></div></div>');
    document.getElementById('sgo').onclick = async () => {
      const b = document.getElementById('sgo'), m = document.getElementById('smsg');
      b.disabled = true; m.innerHTML = '<div class="msg" style="background:#eef3fb;font-size:18px">Looking for the other device and syncing… this can take up to a minute. · عم نزامن</div>';
      try {
        const r = await api('POST', 'sync/now');
        const got = (r.here.new || 0) + (r.here.changed || 0), sent = (r.there.new || 0) + (r.there.changed || 0);
        m.innerHTML = '<div class="msg good" style="font-size:20px">✓ Synced with the ' + esc(r.other) + '. · تمّت المزامنة<br><span style="font-size:16px">' + got + ' changes came here, ' + sent + ' changes went there.' +
          (r.here.renamed || r.there.renamed ? ' Some new items had the same code: they got the next free code.' : '') +
          (r.version_other !== APP_VERSION ? '<br><b>The two programs are different versions. Update the phone (Make phone copy).</b>' : '') + '</span></div>';
        await boot();
      } catch (e) { m.innerHTML = errBox(e); }
      b.disabled = false;
    };
    const ipc = document.getElementById('sipc');
    if (ipc) ipc.onclick = async () => {
      try {
        const r = await api('POST', 'sync/iphone-code');
        document.getElementById('sipm').innerHTML = '<div class="msg good" style="font-size:20px">On the iPhone type this code · اكتب هالرمز عالآيفون:<div dir="ltr" style="font-size:44px;font-weight:800;letter-spacing:8px">' + esc(r.code) + '</div>' +
          'Computer number · رقم الكمبيوتر: <b dir="ltr">' + esc((r.ips || []).join('  or  ')) + '</b><br><span class="small">The code works once, for ' + r.minutes + ' minutes.</span></div>';
      } catch (e) { document.getElementById('sipm').innerHTML = errBox(e); }
    };
    const sc = document.getElementById('scopy');
    if (sc) sc.onclick = async () => {
      sc.disabled = true; document.getElementById('scm').innerHTML = '<p class="muted">Making the copy… · عم نعمل النسخة</p>';
      try { const r = await api('POST', 'sync/phone-copy'); document.getElementById('scm').innerHTML = '<div class="msg good">Ready (' + r.size_mb + ' MB): copy <b>shop-phone.zip</b> and <b>phone-setup.sh</b> from <b>shop-program\\phone system</b> to the phone\'s Download folder.</div>'; }
      catch (e) { document.getElementById('scm').innerHTML = errBox(e); }
      sc.disabled = false;
    };
  }
  async function route() {
    closeDialog();
    drawCart();
    const h = (location.hash || '#home').slice(1);
    document.getElementById('homeBtn').style.display = h === 'home' || h === 'find' ? 'none' : '';
    document.getElementById('backBar').style.display = h === 'home' || h === 'find' ? 'none' : '';
    trailAdd(h || 'home');
    window.scrollTo(0, 0);
    let m;
    if (h !== 'profile') pinTok = null;
    if (h !== 'map') window.onbeforeunload = null;
    if (h === 'home' || h === 'find' || !h) viewHome();
    else if ((m = h.match(/^item-(\d+)$/))) await viewItem(Number(m[1]));
    else if ((m = h.match(/^edit-(\d+)$/))) await viewEdit(Number(m[1]));
    else if (h === 'new') await viewEdit(null);
    else if (h === 'invoice') { ui.cartOpen = true; location.replace('#home'); return; }
    else if (h === 'refund') viewInvoice('refund');
    else if (h === 'invoices') await viewInvoices();
    else if ((m = h.match(/^inv-(\d+)$/))) await viewInv(Number(m[1]));
    else if ((m = h.match(/^inv-(\d+)-edit$/))) await viewInvEdit(Number(m[1]));
    else if (h === 'stock') await viewStock();
    else if (h === 'settings') viewSettings();
    else if (h === 'customers') await viewCustomers();
    else if (h === 'profile') await viewProfile();
    else if (h === 'order') viewOrder();
    else if (h === 'purchase') await viewPurchase();
    else if (h === 'purchases') await viewPurchases();
    else if ((m = h.match(/^purchase-(\d+)$/))) await viewPurchaseOne(Number(m[1]));
    else if ((m = h.match(/^purchase-(\d+)-edit$/))) await viewPurchaseEdit(Number(m[1]));
    else if (h === 'map') await viewMap();
    else if (h === 'places') await viewPlaces();
    else if (h === 'deleted') await viewDeleted();
    else if (h === 'sync') await viewSync();
    else if (h === 'cust-new') await viewCustEdit(null);
    else if ((m = h.match(/^cust-edit-(\d+)$/))) await viewCustEdit(Number(m[1]));
    else if ((m = h.match(/^cust-(\d+)$/))) await viewCust(Number(m[1]));
    else if ((m = h.match(/^cust-(\d+)-print$/))) await viewCustPrint(Number(m[1]));
    else viewHome();
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDialog(); });
  // Back · رجوع goes one step up, not through everything opened before:
  // edit -> its item -> the list it was opened from (Stock, a customer, an invoice...) -> Home
  function pageLevel(h) {
    if (h === 'home' || h === 'find' || h === 'invoice') return 0;
    if (/^edit-\d+$/.test(h) || /^cust-edit-\d+$/.test(h) || /^purchase-\d+-edit$/.test(h) || /^inv-\d+-edit$/.test(h)) return 4;
    if (/^(item|inv|purchase)-\d+$/.test(h) || /^cust-\d+-print$/.test(h)) return 3;
    if (['stock', 'settings', 'customers', 'profile', 'order', 'refund'].includes(h)) return 1;
    return 2;  // invoices, supplier invoices, map, places, deleted, sync, a customer, new item...
  }
  let trail = [];
  function trailAdd(h) {
    const L = pageLevel(h);
    trail = trail.filter((x) => pageLevel(x) < L);
    if (L > 0) trail.push(h);
  }
  function shopBack() {
    const h = (location.hash || '#home').slice(1);
    if (pageLevel(h) === 0) return 'home';
    const up = trail.length > 1 ? trail[trail.length - 2] : 'home';
    location.hash = '#' + up;
    return 'moved';
  }
  window.shopBack = shopBack;  // the phone's own back key uses it too
  document.getElementById('backBtn').onclick = shopBack;
  window.addEventListener('hashchange', route);
  // a new phone: reload by itself once the computer's data has arrived
  setInterval(async () => { if (!S.fresh) return; try { const d = await api('GET', 'boot'); if (!d.fresh) location.reload(); } catch (e) { /* ignore */ } }, 4000);
  boot().then(() => { drawCart(); return loadMap(); }).then(() => route()).catch((e) => { V.innerHTML = errBox(e); });
})();
