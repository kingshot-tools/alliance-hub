/* leadkvmap.js - leadership: the KvK teleport map and the opponent list (English only). Everything here is shown, read only,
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

/* ---- tab: opponent */
function klOppTab(body) {
  const M = KL.map;
  /* 1: stats and kingdom */
  const sc = el('div', 'card'); body.appendChild(sc);
  sc.appendChild(el('strong', '', '1 · Choose the stats you follow'));
  sc.appendChild(el('p', 'hint', 'These are the fields every opponent card has. Reading from a screenshot looks for these names, so write them as the game does.'));
  M.stats.forEach(function (s, i) {
    const r = el('div', 'kvrow'); sc.appendChild(r); r.appendChild(el('span', 'nm', s));
    [['↑', -1, 'Move up'], ['↓', 1, 'Move down']].forEach(function (x) {
      const b = el('button', 'btn small ghost', x[0]); b.type = 'button'; b.setAttribute('aria-label', x[2] + ' ' + s);
      b.addEventListener('click', function () { const j = i + x[1]; if (j < 0 || j >= M.stats.length) return; const t0 = M.stats[i]; M.stats[i] = M.stats[j]; M.stats[j] = t0; kvmSaveStats(); }); r.appendChild(b);
    });
    const d = el('button', 'btn small danger', '✕'); d.type = 'button'; d.setAttribute('aria-label', 'Remove ' + s); d.addEventListener('click', function () { M.stats.splice(i, 1); kvmSaveStats(); }); r.appendChild(d);
  });
  const ar = el('div', 'kvrow'); sc.appendChild(ar);
  const ni = document.createElement('input'); ni.type = 'text'; ni.maxLength = 40; ni.placeholder = 'Stat name, e.g. Pet Power'; ni.setAttribute('aria-label', 'New stat'); ar.appendChild(ni);
  const ab = el('button', 'btn small', 'Add'); ab.type = 'button'; ar.appendChild(ab);
  ab.addEventListener('click', function () { const v = ni.value.trim(); if (!v || M.stats.indexOf(v) !== -1 || M.stats.length >= 20) return; M.stats.push(v); kvmSaveStats(); });
  function kvmSaveStats() { kvmSave({ stats: M.stats }).then(function () { klDraw(); }).catch(function (e) { klSay('Not saved: ' + klErr(e), 'err'); klDraw(); }); }
  const kr = el('label', 'lbl', 'Opponent kingdom (free text, shown to players)'); sc.appendChild(kr);
  const ki = document.createElement('input'); ki.type = 'text'; ki.maxLength = 30; ki.value = M.kingdom; ki.placeholder = 'e.g. #412'; kr.appendChild(ki);
  ki.addEventListener('change', function () { M.kingdom = ki.value.trim(); kvmSave({ kingdom: M.kingdom || null }).catch(function (e) { klSay('Not saved: ' + klErr(e), 'err'); klDraw(); }); });

  /* 2: add / edit an opponent */
  const fc = el('div', 'card'); body.appendChild(fc);
  const O = KM.opp || (KM.opp = { id: null, name: '', alliance: '', threat: 'm', vals: {}, note: '', img: null, flags: {}, info: '' });
  fc.appendChild(el('strong', '', O.id ? '2 · Edit the opponent' : '2 · Add an opponent'));
  const drop = el('div', 'kvdrop'); fc.appendChild(drop);
  drop.appendChild(el('p', 'hint', 'Screenshot of the player\'s profile (optional). It is shrunk and shown on the card.'));
  const fi = document.createElement('input'); fi.type = 'file'; fi.accept = 'image/*'; fi.hidden = true; fi.setAttribute('aria-label', 'Screenshot'); drop.appendChild(fi);
  const pick = el('div', 'btnrow'); drop.appendChild(pick);
  const pb = el('button', 'btn small', O.img || KM.shot ? 'Choose another picture' : 'Choose a picture'); pb.type = 'button'; pick.appendChild(pb);
  const fn = el('span', 'muted', KM.shot ? KM.shot.name : 'No picture chosen'); pick.appendChild(fn);
  pb.addEventListener('click', function () { fi.click(); });
  const pv = el('div', 'kvprev'); drop.appendChild(pv); if (O.img) { const im = document.createElement('img'); im.src = O.img; im.alt = ''; pv.appendChild(im); }
  const rd = el('button', 'btn small', 'Read the stats from the screenshot'); rd.type = 'button'; rd.disabled = !KM.shot; drop.appendChild(rd);
  const note = el('p', 'hint', O.info || ''); drop.appendChild(note);
  fi.addEventListener('change', function () {
    const f = fi.files && fi.files[0]; if (!f) return; KM.shot = f; rd.disabled = false; fn.textContent = f.name;
    kvmShrink(f).then(function (d) { O.img = d; pv.textContent = ''; const im = document.createElement('img'); im.src = d; im.alt = ''; pv.appendChild(im); }).catch(function (e) { note.textContent = e.message; });
  });
  rd.addEventListener('click', function () {
    if (!KM.shot) return; rd.disabled = true; note.textContent = 'Reading… the first time the reader is downloaded (about 10 MB), then it works offline.';
    kvmOcr(KM.shot, function (p) { note.textContent = 'Reading… ' + p + '%'; }).then(function (text) {
      const r = KVO.parse(text, M.stats);
      if (r.name && !O.name) O.name = r.name; Object.keys(r.vals).forEach(function (k) { O.vals[k] = r.vals[k]; }); O.flags = r.flags;
      O.info = 'Found ' + r.found + ' of ' + M.stats.length + ' stats. Yellow = please check. Nothing is saved until you press Save.'; klDraw();
    }).catch(function (e) { rd.disabled = false; note.textContent = 'Could not read the screenshot: ' + (e.message || 'error') + '. You can type the stats by hand.'; });
  });
  function fld(label, value, fn, opt) {
    const l = el('label', 'lbl', label); const i = document.createElement('input'); i.type = 'text'; i.value = value || ''; i.maxLength = (opt && opt.max) || 40;
    if (opt && opt.chk) i.className = 'chk'; i.addEventListener('input', function () { fn(i.value); }); l.appendChild(i);
    if (opt && opt.warn) { const w = el('span', 'warnmark', opt.warn + ' '); const a = el('button', 'linkbtn', 'Change the last 8 to B'); a.type = 'button'; a.addEventListener('click', function () { fn(KVO.fix8(i.value)); delete O.flags[opt.stat]; klDraw(); }); w.appendChild(a); l.appendChild(w); }
    fc.appendChild(l); return i;
  }
  fld('Name', O.name, function (v) { O.name = v; });
  fld('Alliance tag', O.alliance, function (v) { O.alliance = v; }, { max: 10 });
  M.stats.forEach(function (s) { fld(s, O.vals[s], function (v) { O.vals[s] = v; }, { chk: !!O.flags[s], warn: O.flags[s], stat: s }); });
  const tl = el('label', 'lbl', 'Threat'); const ts = document.createElement('select'); [['h', 'High'], ['m', 'Medium'], ['l', 'Low']].forEach(function (x) { ts.appendChild(new Option(x[1], x[0])); }); ts.value = O.threat; ts.addEventListener('change', function () { O.threat = ts.value; }); tl.appendChild(ts); fc.appendChild(tl);
  fld('Notes (rally leader? shield times?)', O.note, function (v) { O.note = v; }, { max: 300 });
  const br = el('div', 'btnrow'); fc.appendChild(br);
  const sb = el('button', 'btn', O.id ? 'Save the changes' : 'Save opponent'); sb.type = 'button'; br.appendChild(sb);
  if (O.id) { const cb = el('button', 'btn ghost', 'Cancel'); cb.type = 'button'; cb.addEventListener('click', function () { KM.opp = null; KM.shot = null; klDraw(); }); br.appendChild(cb); }
  const fm = el('p', 'msg err', ''); fm.hidden = true; fc.appendChild(fm);
  sb.addEventListener('click', function () {
    const name = O.name.trim(); if (!name) { fm.textContent = 'Write the name.'; fm.hidden = false; return; }
    const vals = {}; M.stats.forEach(function (s) { if (String(O.vals[s] || '').trim()) vals[s] = String(O.vals[s]).trim().slice(0, 40); });
    const row = { event_id: KL.id, name: name.slice(0, 40), alliance: O.alliance.trim().slice(0, 10), threat: O.threat, vals: vals, note: O.note.trim().slice(0, 300), img: O.img || null };
    sb.disabled = true;
    (O.id ? API.patch('/kv_opponents?id=eq.' + encodeURIComponent(O.id), row) : API.request('POST', '/kv_opponents', row, { Prefer: 'return=representation' }))
      .then(function (r) { const saved = r && r[0]; if (saved) { KL.opps = KL.opps.filter(function (x) { return x.id !== saved.id; }); KL.opps.unshift(saved); } KM.opp = null; KM.shot = null; klSay(O.id ? 'Opponent updated.' : 'Opponent saved.'); klDraw(); })
      .catch(function (e) { sb.disabled = false; fm.textContent = 'Not saved: ' + klErr(e); fm.hidden = false; });
  });

  /* 3: the list */
  const lc = el('div', 'card'); body.appendChild(lc);
  lc.appendChild(el('strong', '', 'Opponents (' + KL.opps.length + ')'));
  lc.appendChild(el('p', 'hint', 'Everyone confirmed on the server can see this list.'));
  if (!KL.opps.length) lc.appendChild(el('p', 'muted', 'No opponent yet.'));
  const grid = el('div', 'kvopps'); lc.appendChild(grid);
  KL.opps.forEach(function (o) { grid.appendChild(kvOppCard(o, M.stats, function (c) {
    const e = el('button', 'btn small ghost', 'Edit'); e.type = 'button'; e.addEventListener('click', function () { KM.opp = { id: o.id, name: o.name, alliance: o.alliance, threat: o.threat, vals: Object.assign({}, o.vals), note: o.note, img: o.img, flags: {}, info: '' }; KM.shot = null; klDraw(); window.scrollTo(0, 0); });
    const d = el('button', 'btn small danger', 'Delete'); d.type = 'button'; d.addEventListener('click', function () {
      uiConfirm('Delete ' + o.name + '?', () => { API.del('/kv_opponents?id=eq.' + encodeURIComponent(o.id)).then(function () { KL.opps = KL.opps.filter(function (x) { return x.id !== o.id; }); klSay(o.name + ' deleted.'); klDraw(); }).catch(function (er) { klSay('Not deleted: ' + klErr(er), 'err'); klDraw(); }); }); });
    const r = el('div', 'btnrow'); r.appendChild(e); r.appendChild(d); c.appendChild(r);
  })); });
}
/* one opponent card, used by leadership and by players (the player view passes no actions) */
function kvOppCard(o, stats, actions, labels) {
  const L = labels || { h: 'High', m: 'Medium', l: 'Low' };
  const c = el('div', 'card kvopp'); c.appendChild(el('span', 'kvth ' + o.threat, L[o.threat] || ''));
  const h = el('h3', ''); if (o.alliance) h.appendChild(el('span', 'kvtag', '[' + o.alliance + '] ')); h.appendChild(document.createTextNode(o.name)); c.appendChild(h);
  if (o.img) { const im = document.createElement('img'); im.src = o.img; im.alt = ''; im.addEventListener('click', function () { kvOppZoom(o.img); }); c.appendChild(im); }
  const st = el('div', 'kvst'); stats.forEach(function (s) { const d = el('div', ''); d.appendChild(document.createTextNode(s)); d.appendChild(el('b', '', (o.vals || {})[s] || '—')); st.appendChild(d); }); c.appendChild(st);
  if (o.note) c.appendChild(el('p', 'muted', o.note));
  if (actions) actions(c);
  return c;
}
function kvOppZoom(src) {
  const d = document.createElement('dialog'); d.className = 'kvzoom'; const im = document.createElement('img'); im.src = src; im.alt = ''; d.appendChild(im);
  d.addEventListener('click', function () { d.close(); d.remove(); }); document.body.appendChild(d); d.showModal();
}
