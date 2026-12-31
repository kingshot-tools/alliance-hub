/* leadlookup.js - leadership page "Player lookup" (English only). Asks the MightPulse API (through the mp-lookup Edge Function, which holds the key)
 * about a governor ID and lets leadership keep the fields that matter. Leadership of the server only; never shown to players. */
const LK = { server: 0, list: [], res: null, id: '', sel: {}, note: '', busy: false, msg: null, filter: '' };
const LK_ERR = { not_configured: 'The lookup is not set up yet: the key is missing in Supabase (secret MIGHTPULSE_KEY).', not_allowed: 'Only leadership of this server can use the lookup.', busy: 'Too many lookups in a minute. Wait a little.',
  bad_input: 'Write the governor ID: digits only.', not_found: 'No player with this ID.', rate_limited: 'MightPulse says too many requests. Try again in a minute.', key_rejected: 'MightPulse refused the key. Check the secret in Supabase.',
  upstream: 'MightPulse had a problem. Try again later.', failed: 'The lookup failed. Try again.' };
const LK_HIDE = /(^|\.)(online|last_active_at|last_login|ok|fresh|age_seconds|cached_at|fid|avatar_url|flag_url|icon|eid|sid|quality_key)$/;
const LK_META = { ok: 1, fresh: 1, age_seconds: 1, cached_at: 1, error: 1, message: 1 };
function lkFlat(o, pre, out, d) {
  if (out.length > 900 || d > 6 || o == null) return;
  if (Array.isArray(o)) {
    if (o.every(function (x) { return x == null || typeof x !== 'object'; })) { if (o.length) out.push([pre, o.join(', ')]); return; }
    o.forEach(function (x, i) { const nm = x && typeof x === 'object' ? (x.name || x.nick_name || x.hero || x.hero_name || x.id || i + 1) : i + 1; lkFlat(x, pre + '[' + nm + ']', out, d + 1); }); return;
  }
  if (typeof o === 'object') { Object.keys(o).forEach(function (k) { lkFlat(o[k], pre ? pre + '.' + k : k, out, d + 1); }); return; }
  out.push([pre, o]);
}
function lkShow(path, v) {
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  if (typeof v === 'number') { if (/(endtime|_at|_time)$/.test(path) && v > 1e9) { return v > 1e12 ? new Date(v).toISOString().slice(0, 16).replace('T', ' ') : new Date(v * 1000).toISOString().slice(0, 16).replace('T', ' '); } return v.toLocaleString(); }
  return String(v);
}
function lkLabel(p) { return p.replace(/_/g, ' ').replace(/\./g, ' › '); }
function lkEntries(j) {
  const root = j && j.data != null ? j.data : j, out = [];
  if (root && root.player && typeof root.player === 'object') {   /* the player block, then the other parts (heroes, ranks, gear, troops) that sit beside it */
    lkFlat(root.player, '', out, 0);
    Object.keys(root).forEach(function (k) { if (k !== 'player' && !LK_META[k]) lkFlat(root[k], k, out, 0); });
  } else lkFlat(root, '', out, 0);
  return out.filter(function (e) { return e[0] && !LK_HIDE.test(e[0]) && e[1] !== '' && e[1] != null; });
}
function lkGet(entries, re) { for (let i = 0; i < entries.length; i++) if (re.test(entries[i][0])) return entries[i][1]; return null; }
function lkWhy(r) {
  const e = r && r.error;
  if (e === 'network') return 'Cannot reach the lookup function. Check that it is deployed with the exact name mp-lookup.';
  if (e === 'http') return r.status === 404 ? 'The function mp-lookup was not found. Deploy it with exactly this name.' : (r.status === 401 || r.status === 403) ? 'Supabase refused the call (HTTP ' + r.status + '). Turn "Verify JWT" off on the function.' : 'The function answered HTTP ' + r.status + (r.detail ? ': ' + r.detail : '') + '.';
  return (LK_ERR[e] || LK_ERR.failed) + (r && r.detail ? ' (' + r.detail + ')' : '');
}
function lkCall(id) {
  return fetch(String(APP_CONFIG.supabaseUrl).replace(/\/$/, '') + '/functions/v1/mp-lookup', { method: 'POST', headers: API.headers(), body: JSON.stringify({ server: LK.server, id: id }) })
    .then(function (r) { return r.json().then(function (j) { if (j && j.ok === undefined) { j = { ok: false, error: 'http', status: r.status, detail: j.message || j.msg || j.error || '' }; } return j; }, function () { return { ok: false, error: 'http', status: r.status, detail: '' }; }); }, function () { return { ok: false, error: 'network' }; });
}
function renderLeadLookup(server) {
  const app = document.getElementById('app'); app.textContent = '';
  leadGate(app, function () {
    LK.server = server; LK.res = null; LK.msg = null; app.classList.add('wide');
    const bk = el('a', 'back', 'Leadership'); bk.href = '#/' + server + '/lead'; app.appendChild(bk);
    app.appendChild(el('h1', '', 'Player lookup')); const host = el('div'); host.id = 'lkhost'; app.appendChild(host); host.appendChild(el('p', 'muted', t('loading')));
    API.rpc('mp_list', { p_server: server }).then(function (l) { LK.list = l || []; lkDraw(); })
      .catch(function () { host.textContent = ''; host.appendChild(el('p', 'msg err', 'Not available yet: the database update (migration 035) has not been run.')); });
  });
}
function lkDraw() {
  const host = document.getElementById('lkhost'); if (!host) return; host.textContent = '';
  host.appendChild(el('p', 'hint', 'Write a governor ID and the page brings what MightPulse knows about the player. Tick the information you want to keep. Only leadership of this server sees it. The data can be up to an hour old, and online or last-login times are not reliable, so they are left out.'));
  const c = el('div', 'card'); host.appendChild(c);
  const row = el('div', 'btnrow'); c.appendChild(row);
  const inp = document.createElement('input'); inp.type = 'text'; inp.inputMode = 'numeric'; inp.maxLength = 12; inp.placeholder = 'Governor ID'; inp.value = LK.id; inp.setAttribute('aria-label', 'Governor ID'); inp.style.maxWidth = '240px';
  row.appendChild(inp); const go = el('button', 'btn', LK.busy ? 'Looking up…' : 'Look up'); go.type = 'button'; go.disabled = LK.busy; row.appendChild(go);
  const msg = el('p', 'msg' + (LK.msg ? ' err' : ''), LK.msg || ''); msg.hidden = !LK.msg; msg.setAttribute('role', 'status'); c.appendChild(msg);
  inp.addEventListener('input', function () { LK.id = inp.value.replace(/\D/g, ''); inp.value = LK.id; });
  function run() { lkLookup(LK.id); } go.addEventListener('click', run); inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') run(); });
  if (LK.res) lkResult(host);
  lkSaved(host);
}
function lkLookup(id) {
  if (!/^[0-9]{3,12}$/.test(id)) { LK.msg = LK_ERR.bad_input; return lkDraw(); }
  LK.busy = true; LK.msg = null; LK.res = null; lkDraw();
  return lkCall(id).then(function (r) {
    LK.busy = false;
    if (!r || !r.ok) { LK.msg = lkWhy(r); return lkDraw(); }
    const entries = lkEntries(r.data), meta = r.data || {};
    const old = LK.list.filter(function (x) { return x.governor_id === id; })[0], sel = {};
    if (old && old.paths.length) old.paths.forEach(function (p) { sel[p] = true; });
    else entries.forEach(function (e) { if (/^(base\.)?(nick_name|kid|power|kills)$/.test(e[0]) || /^(base\.)?alliance\.(abbr|name)$/.test(e[0])) sel[e[0]] = true; });
    LK.res = { id: id, entries: entries, age: meta.age_seconds, name: lkGet(entries, /(^|\.)nick_name$/), kid: lkGet(entries, /(^|\.)kid$/) }; LK.sel = sel; LK.note = old && old.note ? old.note : ''; lkDraw();
  }).catch(function () { LK.busy = false; LK.msg = LK_ERR.failed; lkDraw(); });
}
function lkResult(host) {
  const R = LK.res, c = el('div', 'card'); host.appendChild(c);
  c.appendChild(el('strong', '', (R.name || 'Governor ' + R.id) + (R.kid != null ? ' · kingdom ' + R.kid : '') + ' · ID ' + R.id));
  if (R.age != null) c.appendChild(el('p', 'hint', 'Data age: ' + Math.round(Number(R.age) / 60) + ' min'));
  if (!R.entries.length) { c.appendChild(el('p', 'muted', 'MightPulse returned nothing to keep for this player.')); return; }
  const groups = {}, order = [];
  R.entries.forEach(function (e) { const top = e[0].split(/[.\[]/)[0], g = e[0].indexOf('.') === -1 && e[0].indexOf('[') === -1 ? 'player' : top; if (!groups[g]) { groups[g] = []; order.push(g); } groups[g].push(e); });
  order.forEach(function (g) {
    const fold = g !== 'player' && g !== 'alliance', box = document.createElement(fold ? 'details' : 'div'); box.className = 'lkgrp'; c.appendChild(box);
    if (fold) { const sm = document.createElement('summary'); sm.textContent = lkLabel(g) + ' (' + groups[g].length + ')'; box.appendChild(sm); }
    const hd = el('div', 'lkhd'); box.appendChild(hd); if (!fold) hd.appendChild(el('strong', '', g === 'player' ? 'Player' : lkLabel(g)));
    const all = el('button', 'linkbtn', 'all'), none = el('button', 'linkbtn', 'none'); all.type = none.type = 'button'; hd.appendChild(all); hd.appendChild(none);
    const boxes = [];
    groups[g].forEach(function (e) {
      const l = el('label', 'lkrow'); const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!LK.sel[e[0]]; cb.addEventListener('change', function () { if (cb.checked) LK.sel[e[0]] = true; else delete LK.sel[e[0]]; });
      l.appendChild(cb); l.appendChild(el('span', 'lkk', lkLabel(g === 'player' ? e[0] : e[0].slice(g.length).replace(/^\./, '') || e[0]))); l.appendChild(el('span', 'lkv', lkShow(e[0], e[1]))); box.appendChild(l); boxes.push([cb, e[0]]);
    });
    all.addEventListener('click', function () { boxes.forEach(function (b) { b[0].checked = true; LK.sel[b[1]] = true; }); });
    none.addEventListener('click', function () { boxes.forEach(function (b) { b[0].checked = false; delete LK.sel[b[1]]; }); });
  });
  c.appendChild(el('label', 'lbl', 'Note (optional)')); const nt = document.createElement('input'); nt.type = 'text'; nt.maxLength = 300; nt.value = LK.note; nt.addEventListener('input', function () { LK.note = nt.value; }); c.appendChild(nt);
  const sv = el('button', 'btn', 'Save the ticked information'); sv.type = 'button'; sv.addEventListener('click', function () { lkSave(R.entries, R); }); c.appendChild(sv);
}
function lkSave(entries, R) {
  const paths = Object.keys(LK.sel).filter(function (p) { return entries.some(function (e) { return e[0] === p; }); });
  if (!paths.length) { LK.msg = 'Tick at least one piece of information.'; return lkDraw(); }
  const kept = {}; entries.forEach(function (e) { if (LK.sel[e[0]]) kept[e[0]] = e[1]; });
  return API.rpc('mp_save', { p_server: LK.server, p_governor: R.id, p_name: R.name == null ? null : String(R.name), p_kid: R.kid != null && isFinite(Number(R.kid)) ? Number(R.kid) : null, p_kept: kept, p_paths: paths, p_note: LK.note || null }).then(function (r) {
    if (r && r.ok === false) { LK.msg = r.error === 'full' ? 'The list is full (2000).' : 'Not saved.'; return lkDraw(); }
    return API.rpc('mp_list', { p_server: LK.server }).then(function (l) { LK.list = l || []; LK.res = null; LK.id = ''; LK.msg = null; lkDraw(); });
  }).catch(function (e) { LK.msg = 'Not saved: ' + (e.message || ''); lkDraw(); });
}
function lkSaved(host) {
  const c = el('div', 'card'); host.appendChild(c); c.appendChild(el('strong', '', 'Kept players (' + LK.list.length + ')'));
  if (!LK.list.length) { c.appendChild(el('p', 'muted', 'Nothing kept yet.')); return; }
  const f = document.createElement('input'); f.type = 'search'; f.placeholder = 'Search name or ID'; f.value = LK.filter; f.setAttribute('aria-label', 'Search kept players'); c.appendChild(f);
  const box = el('div', 'plgrid'); c.appendChild(box);
  function draw() {
    box.textContent = ''; const q = LK.filter.trim().toLowerCase();
    LK.list.filter(function (x) { return !q || (x.name || '').toLowerCase().indexOf(q) !== -1 || x.governor_id.indexOf(q) !== -1; }).forEach(function (x) {
      const r = el('div', 'card prow lkcard'); box.appendChild(r);
      r.appendChild(el('strong', '', (x.name || 'Governor') + (x.kid != null ? ' · K' + x.kid : '')));
      r.appendChild(el('p', 'muted', 'ID ' + x.governor_id + ' · ' + new Date(x.fetched_at).toISOString().slice(0, 10)));
      Object.keys(x.kept || {}).forEach(function (k) { if (/(^|\.)nick_name$/.test(k)) return; const p = el('p', 'lkline'); p.appendChild(el('span', 'lkk', lkLabel(k))); p.appendChild(el('span', 'lkv', lkShow(k, x.kept[k]))); r.appendChild(p); });
      if (x.note) r.appendChild(el('p', 'hint', x.note));
      const br = el('div', 'btnrow'); r.appendChild(br);
      const rf = el('button', 'btn small', 'Refresh'); rf.type = 'button'; rf.addEventListener('click', function () { LK.id = x.governor_id; lkLookup(x.governor_id).then(function () { if (LK.res) lkSave(LK.res.entries, LK.res); }); }); br.appendChild(rf);
      const op = el('button', 'btn small ghost', 'Change what is kept'); op.type = 'button'; op.addEventListener('click', function () { LK.id = x.governor_id; lkLookup(x.governor_id); window.scrollTo(0, 0); }); br.appendChild(op);
      const dl = el('button', 'btn small danger', 'Delete'); dl.type = 'button'; dl.addEventListener('click', function () { uiConfirm('Delete ' + (x.name || x.governor_id) + ' from the list?', function () { API.rpc('mp_delete', { p_id: x.id }).then(function () { LK.list = LK.list.filter(function (y) { return y.id !== x.id; }); lkDraw(); }); }); }); br.appendChild(dl);
    });
  }
  f.addEventListener('input', function () { LK.filter = f.value; draw(); }); draw();
}
