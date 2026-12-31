/* leadkvmap.js - leadership: the KvK teleport map (the opponent tab is in kvkingdom.js) (English only). Everything here is shown, read only,
 * to the confirmed players of the server. */
const KM = { mode: 'zone', cur: 0, dirty: false, msg: null, opp: null, shot: null, shotName: '' };

function kvmLoadMap(row) {
  const zone = {}; ((row && row.zone) || []).forEach(function (k) { zone[k] = 1; });
  KL.map = { exists: !!row, zone: {}, cells: KVB.clean(row && row.cells), groups: (row && row.groups && row.groups.length) ? row.groups : KVB.DEFAULT_GROUPS.map(function (g) { return { k: g.k, c: g.c }; }),
    stats: (row && row.stats) || ['Power', 'Kills', 'Troop Power', 'Hero Power', 'Hero Gear Power'], kingdom: (row && row.kingdom) || '' };
  KL.opps = KL.opps || [];
}
function kvmSave(fields) {
  const body = Object.assign({ event_id: KL.id, updated_at: new Date().toISOString() }, fields);
  return API.request('POST', '/kv_map?on_conflict=event_id', body, { Prefer: 'resolution=merge-duplicates,return=minimal' }).then(function () { KL.map.exists = true; });
}

/* ---- tab: teleport map */
function klMapTab(body) {
  const M = KL.map, lay = el('div', 'kvmaplay'); body.appendChild(lay);
  const tools = el('div', 'card kvtools'); lay.appendChild(tools);
  const right = el('div', 'card'); right.style.padding = '8px'; lay.appendChild(right);
  tools.appendChild(el('strong', '', 'Where everybody teleports'));
  tools.appendChild(el('p', 'hint', 'A town takes 4 squares. Each side of the castle has 6 towns along it and 4 rows behind it, and each corner holds 4 x 4 towns, so there are 160 slots. Pick a group, then tap a blue slot to place a town. Tap a town again to clear it. You can drag to place several.'));
  const ch = el('div', 'kvgroups'); tools.appendChild(ch);
  M.groups.forEach(function (g, i) {
    const b = el('button', 'chipbtn', ''); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(KM.cur === i));
    const d = el('span', 'kvdot'); d.style.background = g.c; b.appendChild(d); b.appendChild(document.createTextNode(g.k));
    b.addEventListener('click', function () { KM.cur = i; klDraw(); }); ch.appendChild(b);
  });
  const l = el('label', 'lbl', 'Name on the town (optional)'); const nameInp = document.createElement('input'); nameInp.type = 'text'; nameInp.maxLength = 20; nameInp.placeholder = 'e.g. Rex'; l.appendChild(nameInp); tools.appendChild(l);
  tools.appendChild(el('p', 'hint', 'Empty means the group name is written on the town.'));
  const hov = el('p', 'hint', 'The map is drawn by the site: the castle square with the King\'s Castle and the four turrets, and the ring of slots around it.');
  const board = KVB.make({ cells: M.cells, groups: M.groups, mode: 'towns', cur: KM.cur, nameOf: function () { return nameInp.value; }, onHint: function (s) { hov.textContent = s; }, onChange: function () { KM.dirty = true; kvmBar(); counts(); } });
  board.el.classList.add('editing'); right.appendChild(board.el); right.appendChild(hov);
  const det = document.createElement('details'); tools.appendChild(det); det.appendChild(el('summary', '', 'Edit the groups'));
  M.groups.forEach(function (g, i) {
    const r = el('div', 'kvrow'); det.appendChild(r);
    const ni = document.createElement('input'); ni.type = 'text'; ni.maxLength = 20; ni.value = g.k; ni.setAttribute('aria-label', 'Group name');
    ni.addEventListener('input', function () { g.k = ni.value.trim() || 'Group'; KM.dirty = true; kvmBar(); }); r.appendChild(ni);
    const ci = document.createElement('input'); ci.type = 'color'; ci.value = g.c; ci.setAttribute('aria-label', 'Group colour'); ci.addEventListener('input', function () { g.c = ci.value; KM.dirty = true; board.refresh(); kvmBar(); }); r.appendChild(ci);
    const d = el('button', 'btn small danger', 'Remove'); d.type = 'button';
    d.addEventListener('click', function () {
      uiConfirm('Remove the group ' + g.k + ' and its towns?', () => { M.groups.splice(i, 1);
      Object.keys(M.cells).forEach(function (k) { const x = M.cells[k]; if (x.g === i) delete M.cells[k]; else if (x.g > i) x.g--; });
      KM.cur = 0; KM.dirty = true; klDraw(); }); }); r.appendChild(d);
  });
  if (M.groups.length < 12) {
    const a = el('button', 'btn small ghost', 'Add a group'); a.type = 'button';
    a.addEventListener('click', function () { M.groups.push({ k: 'Group ' + (M.groups.length + 1), c: KVB.PALETTE[M.groups.length % KVB.PALETTE.length] }); KM.dirty = true; klDraw(); }); det.appendChild(a);
  }
  const cn = el('div', ''); cn.id = 'kvcounts'; tools.appendChild(cn);
  function counts() {
    cn.textContent = ''; const n = KVB.counts(M.cells, M.groups), total = n.reduce(function (a, b) { return a + b; }, 0);
    M.groups.forEach(function (g, i) { const r = el('div', 'kvcnt'); const s = el('span', ''); const d = el('span', 'kvdot'); d.style.background = g.c; s.appendChild(d); s.appendChild(document.createTextNode(' ' + g.k)); r.appendChild(s); r.appendChild(el('b', '', String(n[i]))); cn.appendChild(r); });
    const t1 = el('div', 'kvcnt'); t1.appendChild(el('span', '', 'Towns placed')); t1.appendChild(el('b', '', String(total))); cn.appendChild(t1);
    const t2 = el('div', 'kvcnt'); t2.appendChild(el('span', '', 'Free slots')); t2.appendChild(el('b', '', String(KVB.SLOTS.length - total))); cn.appendChild(t2);
  }
  counts();
  const bar = el('div', 'btnrow'); bar.id = 'kvmbar'; tools.appendChild(bar);
  const sv = el('button', 'btn', 'Save the map'); sv.type = 'button'; bar.appendChild(sv);
  const cl = el('button', 'btn ghost', 'Clear all towns'); cl.type = 'button'; bar.appendChild(cl);
  cl.addEventListener('click', function () { uiConfirm('Remove all towns from the map?', () => { Object.keys(M.cells).forEach(function (k) { delete M.cells[k]; }); KM.dirty = true; klDraw(); }); });
  const st = el('span', 'dirty', ''); bar.appendChild(st);
  tools.appendChild(el('p', 'hint', 'Leadership of the server edit the map. Every confirmed player of the server sees it, read only.'));
  function kvmBar() { st.textContent = KM.dirty ? 'Unsaved changes' : (KM.msg || ''); st.style.color = KM.dirty ? '' : 'var(--ok)'; sv.disabled = !KM.dirty; }
  kvmBar();
  sv.addEventListener('click', function () {
    sv.disabled = true;
    kvmSave({ zone: [], cells: M.cells, groups: M.groups }).then(function () { KM.dirty = false; KM.msg = 'Saved.'; kvmBar(); })
      .catch(function (e) { KM.dirty = true; st.textContent = 'Not saved: ' + klErr(e); st.style.color = 'var(--bad)'; sv.disabled = false; });
  });
}

/* ---- screenshots */
function kvmShrink(file) {   // -> jpeg data url, at most ~200 kB
  return new Promise(function (ok, no) {
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = function () {
      const k = Math.min(1, 900 / im.width), c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      let q = 0.7, d = c.toDataURL('image/jpeg', q); while (d.length > 200000 && q > 0.25) { q -= 0.1; d = c.toDataURL('image/jpeg', q); }
      d.length > 215000 ? no(new Error('That picture is too big.')) : ok(d);
    };
    im.onerror = function () { URL.revokeObjectURL(url); no(new Error('That file could not be read as a picture.')); };
    im.src = url;
  });
}
function kvmOcr(file, progress) {   // -> text. The reader (Tesseract) is loaded only when it is needed.
  if (window.KL_OCR) return window.KL_OCR(file, progress);
  function load() {
    if (window.Tesseract) return Promise.resolve();
    return new Promise(function (ok, no) { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js'; s.onload = ok; s.onerror = function () { no(new Error('The reader could not be loaded. Check the connection.')); }; document.head.appendChild(s); });
  }
  return load().then(function () { return window.Tesseract.recognize(file, 'eng', { logger: function (m) { if (progress && m.status === 'recognizing text') progress(Math.round(m.progress * 100)); } }); }).then(function (r) { return r.data.text; });
}
