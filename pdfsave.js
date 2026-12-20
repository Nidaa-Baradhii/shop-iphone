/* Saves a printed invoice as a PDF file straight to the device, with no print screen.
   Laptop: the browser's Downloads. Android app: the phone's Download folder (ShopApp.saveFile).
   iPhone: the share sheet, where "Save to Files" keeps it. Uses html2canvas (MIT) to draw the page. */
(function () {
  'use strict';
  let h2cP = null;
  function loadH2C() {
    if (window.html2canvas) return Promise.resolve();
    if (!h2cP) h2cP = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'html2canvas.min.js';
      s.onload = res;
      s.onerror = () => { h2cP = null; rej(new Error('html2canvas did not load')); };
      document.head.appendChild(s);
    });
    return h2cP;
  }
  const enc = new TextEncoder();
  // a small PDF: one JPEG picture per A4 page
  function makePdf(pages) {
    const W = 595.28, H = 841.89;
    const parts = [], offs = [];
    let len = 0;
    const put = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
    const obj = (n, body) => { offs[n] = len; put(n + ' 0 obj\n'); body(); put('\nendobj\n'); };
    put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    const n = pages.length;
    const kids = pages.map((_, k) => (3 + k * 3) + ' 0 R').join(' ');
    obj(1, () => put('<< /Type /Catalog /Pages 2 0 R >>'));
    obj(2, () => put('<< /Type /Pages /Kids [' + kids + '] /Count ' + n + ' >>'));
    pages.forEach((p, k) => {
      const po = 3 + k * 3, co = po + 1, io = po + 2;
      const h = p.h * W / p.w;
      const cs = 'q ' + W.toFixed(2) + ' 0 0 ' + h.toFixed(2) + ' 0 ' + (H - h).toFixed(2) + ' cm /Im0 Do Q';
      obj(po, () => put('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Resources << /XObject << /Im0 ' + io + ' 0 R >> >> /Contents ' + co + ' 0 R >>'));
      obj(co, () => { put('<< /Length ' + cs.length + ' >>\nstream\n'); put(cs); put('\nendstream'); });
      obj(io, () => {
        put('<< /Type /XObject /Subtype /Image /Width ' + p.w + ' /Height ' + p.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + p.jpg.length + ' >>\nstream\n');
        put(p.jpg); put('\nendstream');
      });
    });
    const total = 3 + n * 3;
    const xref = len;
    let x = 'xref\n0 ' + total + '\n0000000000 65535 f \n';
    for (let i = 1; i < total; i++) x += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
    put(x + 'trailer\n<< /Size ' + total + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    const out = new Uint8Array(len);
    let o = 0;
    for (const b of parts) { out.set(b, o); o += b.length; }
    return out;
  }
  function jpegBytes(c) {
    const b = atob(c.toDataURL('image/jpeg', 0.9).split(',')[1]);
    const u = new Uint8Array(b.length);
    for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
    return u;
  }
  function b64(u) {
    let s = '';
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  }
  // draws html (the invoice page and its <style>) at A4 width and cuts it into pages between table rows
  async function render(html) {
    await loadH2C();
    const box = document.createElement('div');
    box.id = 'pdfbox';
    box.style.cssText = 'position:absolute;left:-30000px;top:0;width:794px;background:#fff';
    box.innerHTML = html + '<style>#pdfbox #cpdoc{border:0;margin:0;padding:34px}</style>';
    document.body.appendChild(box);
    try {
      await Promise.all([...box.querySelectorAll('img')].map((im) => (im.decode ? im.decode().catch(() => {}) : null)));
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      const doc = box.querySelector('#cpdoc') || box.firstElementChild;
      const sc = 2;
      const c = await window.html2canvas(doc, { scale: sc, backgroundColor: '#ffffff', logging: false, useCORS: true });
      const top = doc.getBoundingClientRect().top;
      const cuts = [...doc.querySelectorAll('tr, .cp-foot')].map((r) => Math.round((r.getBoundingClientRect().bottom - top) * sc));
      const pageH = Math.floor(c.width * 297 / 210);
      const gap = 34 * sc;
      const pages = [];
      let y = 0;
      while (y < c.height - 2) {
        const room = pages.length ? pageH - gap : pageH;
        let end = Math.min(c.height, y + room);
        if (end < c.height) {
          const ok = cuts.filter((v) => v > y + 40 && v <= end);
          if (ok.length) end = Math.max(...ok);
        }
        const pc = document.createElement('canvas');
        const head = pages.length ? gap : 0;
        pc.width = c.width; pc.height = end - y + head;
        const g = pc.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0, 0, pc.width, pc.height);
        g.drawImage(c, 0, y, c.width, end - y, 0, head, c.width, end - y);
        pages.push({ w: pc.width, h: pc.height, jpg: jpegBytes(pc) });
        y = end;
      }
      return makePdf(pages);
    } finally { box.remove(); }
  }
  const isIOS = () => !!window.IPHONE || /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const cleanName = (s) => String(s).replace(/[\\/:*?"<>|\n\r\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90) || 'invoice';

  /* html: the invoice (with #cpdoc) and its <style>. name: file name without .pdf. msg: element for the result. */
  window.savePdf = async function (html, name, msg, btn) {
    const file = cleanName(name) + '.pdf';
    const say = (h) => { if (msg) msg.innerHTML = h; };
    const old = btn ? btn.innerHTML : '';
    if (btn) { btn.disabled = true; btn.innerHTML = '⏳ عم يحضّر الملف…'; }
    say('');
    try {
      const pdf = await render(html);
      if (window.ShopApp && window.ShopApp.saveFile) {
        const r = String(window.ShopApp.saveFile(b64(pdf), file) || '');
        if (r.startsWith('ok')) say('✅ انحفظت الفاتورة بالتلفون، بملف <b>Download</b> (التنزيلات): <bdi>' + file.replace(/</g, '&lt;') + '</bdi>' +
          (r.length > 3 && window.ShopApp.openFile ? ' <button class="btn" type="button" id="pdfopen">📄 افتحها</button>' : ''));
        else if (r === 'perm') say('⚠️ اسمح للبرنامج يحفظ ملفات، وبعدين اكبس كمان مرة.');
        else say('⚠️ ما انحفظت: ' + r.replace(/</g, '&lt;'));
        const ob = document.getElementById('pdfopen');
        if (ob) ob.onclick = () => window.ShopApp.openFile(r.slice(3));
        return;
      }
      const blob = new Blob([pdf], { type: 'application/pdf' });
      if (isIOS() && window.File && navigator.canShare) {
        const f = new File([blob], file, { type: 'application/pdf' });
        if (navigator.canShare({ files: [f] })) {
          const share = async () => {
            try { await navigator.share({ files: [f] }); say('✅ إذا اخترت "حفظ في الملفات" (Save to Files)، الفاتورة صارت عندك بالملفات.'); }
            catch (e) {
              if (e && e.name === 'AbortError') { say(''); return; }
              say('<button class="btn big primary" type="button" id="pdfshare">📥 اكبس هون لتحفظ الفاتورة</button> <span class="muted">بعدين اختار "حفظ في الملفات"</span>');
              document.getElementById('pdfshare').onclick = share;
            }
          };
          await share();
          return;
        }
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = file; a.style.display = 'none';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      say('✅ نزلت الفاتورة: <bdi>' + file.replace(/</g, '&lt;') + '</bdi> ' + (isIOS() ? '(بالملفات ← التنزيلات)' : '(بملف التنزيلات Downloads)'));
    } catch (e) {
      say('⚠️ ما قدر يعمل الملف: ' + String(e && e.message || e).replace(/</g, '&lt;'));
    } finally {
      if (btn) { btn.disabled = false; btn.innerHTML = old; }
    }
  };
})();
