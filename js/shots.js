/* Reads a Damage Ranking screenshot on the player's own device (OCR). Nothing is uploaded or stored.
   Each ranking row = a name above "Damage Points: 1,234,567". The row whose avatar has the green flag opened the rally. */
const Shots = (function () {
  let worker = null, loading = null;
  const BASE = 'vendor/tesseract/';
  function abs(p) { return new URL(p, document.baseURI).href; }
  function loadScript() {
    return new Promise(function (ok, no) {
      if (window.Tesseract) return ok();
      const s = document.createElement('script'); s.src = abs(BASE + 'tesseract.min.js'); s.onload = function () { ok(); }; s.onerror = function () { no(new Error('load')); }; document.head.appendChild(s);
    });
  }
  function getWorker() {
    if (worker) return Promise.resolve(worker);
    if (loading) return loading;
    loading = loadScript().then(function () {
      return window.Tesseract.createWorker('eng', 1, { workerPath: abs(BASE + 'worker.min.js'), corePath: abs(BASE), langPath: abs(BASE), gzip: true });
    }).then(function (w) { worker = w; return w; }).catch(function (e) { loading = null; throw e; });
    return loading;
  }
  /* strip the decorations the game puts around fancy names and stray symbols read next to them */
  function cleanName(s) {
    let a = String(s || '').replace(/[|_]/g, ' ').split(/\s+/).filter(Boolean);
    const isWord = function (x) { return /[A-Za-z\u00C0-\u024F\u0400-\u04FF\u0E00-\u0E7F\u4E00-\u9FFF]/.test(x); };
    while (a.length > 1 && !isWord(a[0]) || a.length > 1 && a[0].length === 1 && !/[A-Za-z]/.test(a[0])) a.shift();
    while (a.length > 1 && !isWord(a[a.length - 1]) || a.length > 1 && a[a.length - 1].length === 1 && !/[A-Za-z]/.test(a[a.length - 1])) a.pop();
    return a.join(' ').replace(/^[^\w\u00C0-\uFFFF]+|[^\w\u00C0-\uFFFF]+$/g, '').slice(0, 30);
  }
  function digits(s) { const d = String(s).replace(/\D/g, ''); return d.length >= 5 && d.length <= 12 ? Number(d) : null; }
  function flagCount(ctx, x0, y0, x1, y1) {
    x0 = Math.max(0, Math.round(x0)); y0 = Math.max(0, Math.round(y0)); const w = Math.round(x1 - x0), h = Math.round(y1 - y0); if (w < 2 || h < 2) return 0;
    const px = ctx.getImageData(x0, y0, w, h).data; let c = 0;
    for (let i = 0; i < px.length; i += 4) { const r = px[i], g = px[i + 1], b = px[i + 2]; if (g > 130 && g > r + 50 && g > b + 40) c++; }
    return c;
  }
  function crop(cv, x, y, w, h, k) {
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k)); const g = c.getContext('2d');
    g.filter = 'grayscale(1)'; g.drawImage(cv, x, y, w, h, 0, 0, c.width, c.height); return c;
  }
  function toCanvas(file) {
    return createImageBitmap(file).then(function (bm) { const c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height; c.getContext('2d').drawImage(bm, 0, 0); if (bm.close) bm.close(); return c; });
  }
  /* one screenshot -> [{n, d, owner}] */
  async function readOne(file, w) {
    const cv = await toCanvas(file), s = cv.width / 655, ctx = cv.getContext('2d');
    const all = await w.recognize(cv, {}, { blocks: true }), words = [];
    ((all.data && all.data.blocks) || []).forEach(function (b) { b.paragraphs.forEach(function (p) { p.lines.forEach(function (l) { l.words.forEach(function (x) { words.push(x); }); }); }); });
    const anchors = words.filter(function (x) { return /\d[,.]\d{3}/.test(x.text) && digits(x.text) != null && digits(x.text) >= 10000; });
    await w.setParameters({ tessedit_pageseg_mode: '7' });
    const rows = [];
    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i], lab = words.filter(function (x) { return /^Dam/i.test(x.text) && Math.abs(x.bbox.y0 - a.bbox.y0) < 14 * s && x.bbox.x1 < a.bbox.x0; }).sort(function (p, q) { return q.bbox.x0 - p.bbox.x0; })[0];
      const L = lab ? lab.bbox.x0 : Math.max(0, a.bbox.x0 - 165 * s), ay = a.bbox.y0;
      const nameBox = crop(cv, L - 4 * s, Math.max(0, ay - 50 * s), Math.min(335 * s, cv.width - L), 47 * s, 3);
      const r = await w.recognize(nameBox); const name = cleanName(r.data.text);
      const flag = flagCount(ctx, L - 135 * s, ay - 85 * s, L - 85 * s, ay - 30 * s) > 25 * s * s;
      rows.push({ n: name, d: digits(a.text), owner: flag, y: ay });
    }
    /* the list is sorted by damage: a number smaller than the row below it lost a digit, so leave it empty to be typed in */
    for (let i = 0; i + 1 < rows.length; i++) if (rows[i].d != null && rows[i + 1].d != null && rows[i].d < rows[i + 1].d) { rows[i].d = null; rows[i].warn = true; }
    return rows;
  }
  /* several screenshots -> merged list without duplicates (the same damage number is the same row) */
  function merge(lists) {
    const out = [], seen = {};
    lists.forEach(function (l) { l.forEach(function (r) { const k = String(r.d); if (r.d != null && seen[k]) { if (r.owner) seen[k].owner = true; if (!seen[k].n && r.n) seen[k].n = r.n; return; } const x = { n: r.n, d: r.d, owner: !!r.owner, warn: !!r.warn }; if (r.d != null) seen[k] = x; out.push(x); }); });
    let o = false; out.forEach(function (x) { if (x.owner) { if (o) x.owner = false; o = true; } });
    return out;
  }
  /* a fresh reader for every screenshot: a reused one skipped rows from the second picture on */
  function newWorker() { return loadScript().then(function () { return window.Tesseract.createWorker('eng', 1, { workerPath: abs(BASE + 'worker.min.js'), corePath: abs(BASE), langPath: abs(BASE), gzip: true }); }); }
  async function read(files, progress) {
    const lists = [];
    for (let i = 0; i < files.length; i++) {
      if (progress) progress(i + 1, files.length);
      const w = await newWorker();
      try { lists.push(await readOne(files[i], w)); } finally { try { await w.terminate(); } catch (e) { /* ignore */ } }
    }
    return merge(lists);
  }
  return { read: read, merge: merge, cleanName: cleanName, digits: digits, getWorker: getWorker, newWorker: newWorker };
})();
if (typeof window !== 'undefined') window.Shots = Shots;
