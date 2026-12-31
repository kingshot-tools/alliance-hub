/* leadlookup.js - leadership page "Player lookup" (English only). Asks the MightPulse API (through the mp-lookup Edge Function, which holds the key)
 * about a governor ID and lets leadership keep the fields that matter. Leadership of the server only; never shown to players. */
const LK = { server: 0, list: [], res: null, id: '', sel: {}, note: '', busy: false, msg: null, filter: '' };
const LK_ERR = { not_configured: 'The lookup is not set up yet: the key is missing in Supabase (secret MIGHTPULSE_KEY).', not_allowed: 'Only leadership of this server can use the lookup.', busy: 'Too many lookups in a minute. Wait a little.',
  bad_input: 'Write the governor ID: digits only.', not_found: 'No player with this ID.', rate_limited: 'MightPulse says too many requests. Try again in a minute.', key_rejected: 'MightPulse refused the key. Check the secret in Supabase.',
  upstream: 'MightPulse had a problem. Try again later.', failed: 'The lookup failed. Try again.' };
const LK_HIDE = /(^|\.)(online|last_active_at|last_login|ok|fresh|age_seconds|cached_at|fid|flag_url|eid|sid|quality_key)$/;
const LK_META = { ok: 1, fresh: 1, age_seconds: 1, cached_at: 1, error: 1, message: 1 };
function lkFlat(o, pre, out, d) {
  if (out.length > 3000 || d > 8 || o == null) return;
  if (Array.isArray(o)) {
    if (o.every(function (x) { return x == null || typeof x !== 'object'; })) { if (o.length) out.push([pre, o.join(', ')]); return; }
    const seen = {}; o.forEach(function (x, i) { let nm = x && typeof x === 'object' ? (x.name || x.nick_name || x.hero || x.hero_name || x.slot_name || x.slot_label || x.title || x.slot || x.type || x.id || i + 1) : i + 1; nm = String(nm).replace(/[\[\]]/g, ''); if (seen[nm]) nm += ' #' + (seen[nm] + 1); seen[nm] = (seen[nm] || 0) + 1; lkFlat(x, pre + '[' + nm + ']', out, d + 1); }); return;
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
const LK_IMG = /(^|\.)(avatar_url|icon|icon_url|image|image_url|img)$/;
function lkIsUrl(v) { return typeof v === 'string' && /^https:\/\/[^\s]+$/.test(v) && v.length < 400; }
function lkPic(url, cls) { const i = document.createElement('img'); i.src = url; i.alt = ''; i.loading = 'lazy'; i.referrerPolicy = 'no-referrer'; i.className = cls || 'lkpic'; i.addEventListener('error', function () { i.style.display = 'none'; }); return i; }
function lkEntries(j) {
  const root = j && j.data != null ? j.data : j, out = [];
  if (root && root.player && typeof root.player === 'object') {   /* the player block, then the other parts (heroes, ranks, gear, troops) that sit beside it */
    lkFlat(root.player, '', out, 0);
    Object.keys(root).forEach(function (k) { if (k !== 'player' && !LK_META[k]) lkFlat(root[k], k, out, 0); });
  } else lkFlat(root, '', out, 0);
  return out.filter(function (e) { return e[0] && !LK_HIDE.test(e[0]) && e[1] !== '' && e[1] != null && !(LK_IMG.test(e[0]) && !lkIsUrl(e[1])); });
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
    LK.server = server; LK.res = null; LK.msg = null; LK.after = null; app.classList.add('wide');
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
function lkBuild(r, id) {
    const entries = lkEntries(r.data), meta = r.data || {};
    const old = LK.list.filter(function (x) { return x.governor_id === id; })[0], sel = {};
    if (old && old.kept && Object.keys(old.kept).length) Object.keys(old.kept).forEach(function (p) { sel[p] = true; });
    else entries.forEach(function (e) {
      const top = e[0].split(/[.\[]/)[0];
      if (/^(nick_name|kid|power|kills|town_center_level|vip|avatar_url)$/.test(e[0]) || /^alliance\.(abbr|name|rank_label)$/.test(e[0])) sel[e[0]] = true;
      else if (top === 'heroes' || top === 'gov_gear' || top === 'troops') { if (!/(^|[.\]])(id|eid|sid|skill_levels|star|quality_key)\b/.test(e[0].replace(/^[^.]*\[[^\]]*\]/, ''))) sel[e[0]] = true; }
    });
    LK.res = { id: id, entries: entries, raw: r.data, age: meta.age_seconds, name: lkGet(entries, /(^|\.)nick_name$/), kid: lkGet(entries, /(^|\.)kid$/) }; LK.sel = sel; LK.note = old && old.note ? old.note : '';
}
function lkOpen(id, host, after) {
  LK.after = after; LK.msg = null; host.textContent = ''; host.appendChild(el('p', 'muted', 'Looking up…'));
  return lkCall(id).then(function (r) { host.textContent = ''; if (!r || !r.ok) { host.appendChild(el('p', 'msg err', lkWhy(r))); return; } lkBuild(r, id); lkResult(host); }).catch(function () { host.textContent = ''; host.appendChild(el('p', 'msg err', LK_ERR.failed)); });
}
function lkRe() { if (LK.after) return LK.after(); lkDraw(); return window.scrollTo(0, 0); }
function lkLookup(id) {
  if (!/^[0-9]{3,12}$/.test(id)) { LK.msg = LK_ERR.bad_input; return lkDraw(); }
  LK.busy = true; LK.msg = null; LK.res = null; lkDraw();
  return lkCall(id).then(function (r) {
    LK.busy = false;
    if (!r || !r.ok) { LK.msg = lkWhy(r); return lkDraw(); }
    lkBuild(r, id); lkDraw();
  }).catch(function () { LK.busy = false; LK.msg = LK_ERR.failed; lkDraw(); });
}
/* ---- reading the data as blocks: player, alliance, one block per hero / gear piece / troop line ... ---- */
function lkTok(path) { const t = []; path.replace(/([^.\[\]]+)|\[([^\]]*)\]/g, function (m, a, b) { t.push(a != null ? a : b); return m; }); return t; }
function lkBlockOf(path) {
  const m = path.match(/^([^.\[]+)\[([^\]]+)\]/);
  if (m) return { id: m[1] + '[' + m[2] + ']', group: m[1], title: m[2] };
  if (path.indexOf('.') === -1) return { id: 'player', group: 'player', title: 'Player' };
  const g = path.split('.')[0]; return { id: g, group: g === 'alliance' ? 'player' : g, title: g === 'alliance' ? 'Alliance' : lkLabel(g) };
}
function lkBlocks(entries) {
  const map = {}, order = [];
  entries.forEach(function (e) { const b = lkBlockOf(e[0]); if (!map[b.id]) { map[b.id] = { id: b.id, group: b.group, title: b.title, items: [] }; order.push(map[b.id]); } map[b.id].items.push(e); });
  return order;
}
function lkTree(items, strip) {
  const root = {}; items.forEach(function (e) { const tk = lkTok(e[0]).slice(strip); let o = root; tk.forEach(function (k, i) { if (i === tk.length - 1) o[k] = e[1]; else o = (o[k] && typeof o[k] === 'object') ? o[k] : (o[k] = {}); }); return 0; }); return root;
}
const LK_FIRST = ['name', 'level', 'stars', 'star_label', 'quality_label', 'quality', 'power', 'position', 'slot', 'tier'];
function lkNode(o, path) {
  const box = el('div', 'lknode'), keys = Object.keys(o).sort(function (a, b) { const x = LK_FIRST.indexOf(a), y = LK_FIRST.indexOf(b); return (x < 0 ? 99 : x) - (y < 0 ? 99 : y); });
  const chips = el('div', 'lkchips'); box.appendChild(chips);
  keys.forEach(function (k) {
    const v = o[k]; const full = (path ? path + '.' : '') + k;
    if (LK_IMG.test(k) && lkIsUrl(v)) { box.insertBefore(lkPic(v, k === 'avatar_url' ? 'lkpic big' : 'lkpic'), box.firstChild); return; }
    if (v != null && typeof v === 'object') { const sub = el('div', 'lksub'); sub.appendChild(el('b', '', lkLabel(k))); sub.appendChild(lkNode(v, full)); box.appendChild(sub); }
    else { const c = el('span', 'lkchip'); c.appendChild(el('i', '', lkLabel(k))); c.appendChild(document.createTextNode(lkShow(k, v))); chips.appendChild(c); }
  });
  if (!chips.childNodes.length) chips.remove();
  return box;
}
function lkQual(items) { for (let i = 0; i < items.length; i++) if (/quality|colou?r/.test(items[i][0])) { const m = String(items[i][1]).match(/(gold|red|purple|blue|green|white|orange|mythic|legendary|epic)/i); if (m) return m[1].toLowerCase(); } return ''; }
function lkBlockView(b, vals) {   /* b.items = [path, value]; vals = what to show (all, or only the kept ones) */
  const card = el('div', 'lkblock'); const q = lkQual(vals); if (q) card.setAttribute('data-q', q);
  card.appendChild(lkNode(lkTree(vals, b.id === 'player' ? 0 : lkTok(b.id).length), ''));
  return card;
}

/* ---- rich view: player header, heroes (strip + detail on phones, comparison table on wide screens), gear, troops ---- */
const LK_TOPS = { heroes: 1, gov_gear: 1, troops: 1 };
function lkSync() { (LK.refs || []).forEach(function (f) { f(); }); }
function lkCheckbox(entries, test, label, cls) {
  const l = el('label', cls || 'lkkeep'), k = document.createElement('input'); k.type = 'checkbox'; l.appendChild(k); if (label) l.appendChild(document.createTextNode(' ' + label));
  const ps = entries.filter(function (e) { return test(e[0]); }).map(function (e) { return e[0]; });
  function ref() { const n = ps.filter(function (p) { return LK.sel[p]; }).length; k.checked = ps.length > 0 && n === ps.length; k.indeterminate = n > 0 && n < ps.length; }
  k.addEventListener('change', function () { ps.forEach(function (p) { if (k.checked) LK.sel[p] = true; else delete LK.sel[p]; }); lkSync(); });
  l.addEventListener('click', function (ev) { ev.stopPropagation(); });
  (LK.refs = LK.refs || []).push(ref); ref(); return l;
}
function lkQc(g) { const q = String(g.quality_label || g.quality || '').toLowerCase(); return (g.red === true || g.red === 'yes' || /red/.test(q)) ? 'r' : /mythic|gold|legend|orange/.test(q) ? 'y' : ''; }
function lkObjs(o) { return o && typeof o === 'object' ? Object.keys(o).filter(function (k) { return o[k] && typeof o[k] === 'object'; }) : []; }
function lkImgOf(o) { if (!o || typeof o !== 'object') return null; const ks = Object.keys(o); for (let i = 0; i < ks.length; i++) if (LK_IMG.test(ks[i]) && lkIsUrl(o[ks[i]])) return o[ks[i]]; return null; }
function lkNum(v) { return v != null && isFinite(Number(v)) ? Number(v).toLocaleString() : (v == null ? '' : String(v)); }
function lkShort(v) { v = Number(v); if (!isFinite(v)) return ''; return v >= 1e9 ? (v / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B' : v >= 1e6 ? (v / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : v.toLocaleString(); }
function lkSlots(h) { const m = {}; const gg = h.gear || {}; Object.keys(gg).forEach(function (k) { const g = gg[k]; if (g && typeof g === 'object') m[g.slot || k] = g; }); return m; }
function lkRich(host, entries, selectable) {
  LK.refs = []; const tree = lkTree(entries, 0), wrap = el('div', 'lkrich'); host.appendChild(wrap);
  const heroes = tree.heroes || {}, names = Object.keys(heroes).sort(function (a, b) { const x = Number(heroes[a].position), y = Number(heroes[b].position); return (isFinite(x) ? x : 99) - (isFinite(y) ? y : 99); });
  /* player header */
  const hd = el('div', 'lkhead'); wrap.appendChild(hd);
  if (lkIsUrl(tree.avatar_url)) hd.appendChild(lkPic(tree.avatar_url, 'lkpic big'));
  const hb = el('div'); hd.appendChild(hb);
  const al = tree.alliance || {};
  hb.appendChild(el('strong', '', (tree.nick_name || 'Governor') + (tree.kid != null ? ' · K' + tree.kid : '')));
  hb.appendChild(el('div', 'muted', [al.abbr, al.rank_label, al.name].filter(Boolean).join(' · ')));
  const st = el('div', 'lkchips'); hb.appendChild(st);
  [['power', 'power'], ['kills', 'kills'], ['town_center_level', 'TC'], ['vip', 'VIP']].forEach(function (x) { if (tree[x[0]] != null) { const c = el('span', 'lkchip'); c.appendChild(el('i', '', x[1])); c.appendChild(document.createTextNode(x[0] === 'power' || x[0] === 'kills' ? lkShort(tree[x[0]]) : String(tree[x[0]]))); st.appendChild(c); } });
  if (selectable) hd.appendChild(lkCheckbox(entries, function (p) { return lkBlockOf(p).group === 'player'; }, 'Keep', 'lkkeep right'));
  /* heroes */
  if (names.length) {
    wrap.appendChild(el('h3', 'lkgh', 'Heroes (' + names.length + ')'));
    const slots = []; names.forEach(function (n) { Object.keys(lkSlots(heroes[n])).forEach(function (sl) { if (slots.indexOf(sl) === -1) slots.push(sl); }); });
    const hid = function (n) { return function (p) { return p.indexOf('heroes[' + n + ']') === 0; }; };
    if (selectable) { const ctl = el('div', 'lkall'); ['all', 'none'].forEach(function (w) { const a = el('a', '', w); a.href = '#'; a.addEventListener('click', function (ev) { ev.preventDefault(); entries.forEach(function (e) { if (lkBlockOf(e[0]).group === 'heroes') { if (w === 'all') LK.sel[e[0]] = true; else delete LK.sel[e[0]]; } }); lkSync(); }); ctl.appendChild(a); ctl.appendChild(document.createTextNode(' ')); }); ctl.insertBefore(document.createTextNode('Keep: '), ctl.firstChild); wrap.appendChild(ctl); }
    /* A: strip + detail (phones) */
    const A = el('div', 'lkA'); wrap.appendChild(A);
    const strip = el('div', 'lkstrip'); A.appendChild(strip); const det = el('div', 'lkdet'); A.appendChild(det);
    let cur = names[0]; const tiles = {};
    names.forEach(function (n) {
      const h = heroes[n], b = el('button', 'lktile'); b.type = 'button'; b.setAttribute('aria-pressed', 'false');
      const im = lkImgOf(h); if (im) b.appendChild(lkPic(im, 'lkpic')); b.appendChild(el('b', '', n)); b.appendChild(el('span', 'muted', (h.level != null ? h.level : '') + (h.stars != null ? ' · ' + h.stars + '★' : '')));
      b.addEventListener('click', function () { cur = n; draw(); }); strip.appendChild(b); tiles[n] = b;
      if (selectable) (LK.refs).push(function () { const on = Object.keys(LK.sel).some(function (p) { return p.indexOf('heroes[' + n + ']') === 0; }); b.classList.toggle('kept', on); });
    });
    function draw() {
      Object.keys(tiles).forEach(function (n) { tiles[n].classList.toggle('on', n === cur); tiles[n].setAttribute('aria-pressed', n === cur ? 'true' : 'false'); });
      det.textContent = ''; const h = heroes[cur]; if (!h) return;
      const top = el('div', 'lkdh'); det.appendChild(top);
      top.appendChild(el('strong', '', cur + (h.position != null ? ' · position ' + h.position : '')));
      if (selectable) top.appendChild(lkCheckbox(entries, hid(cur), 'Keep this hero'));
      const ch = el('div', 'lkchips'); det.appendChild(ch);
      [['level', 'level'], ['stars', 'stars'], ['star_label', ''], ['widget_level', 'widget']].forEach(function (x) { if (h[x[0]] != null) { const c = el('span', 'lkchip'); if (x[1]) c.appendChild(el('i', '', x[1])); c.appendChild(document.createTextNode(String(h[x[0]]))); ch.appendChild(c); } });
      const gr = el('div', 'lkgear'); det.appendChild(gr);
      const ex = h.exclusive_gear; if (ex) { const c = el('div', 'gc ex'); c.appendChild(el('i', '', 'Exclusive')); c.appendChild(document.createTextNode((ex.name ? ex.name + ' ' : '') + (ex.level != null ? ex.level : ''))); gr.appendChild(c); }
      const hs = lkSlots(h); Object.keys(hs).forEach(function (sl) {
        const g = hs[sl]; const c = el('div', 'gc ' + lkQc(g)); c.title = [g.name, g.quality_label].filter(Boolean).join(' · ');
        const im = lkImgOf(g); if (im) c.appendChild(lkPic(im, 'lkpic sm'));
        c.appendChild(el('i', '', g.slot || sl)); c.appendChild(document.createTextNode((g.gear_level != null ? g.gear_level : (g.enhancement_level != null ? g.enhancement_level : '')) + (g.refine_level != null ? ' / ' + g.refine_level : ''))); gr.appendChild(c);
      });
      const more = {}; Object.keys(h).forEach(function (k) { if (['gear', 'exclusive_gear', 'level', 'stars', 'star_label', 'name', 'position', 'widget_level'].indexOf(k) === -1 && !LK_IMG.test(k)) more[k] = h[k]; });
      if (Object.keys(more).length) { const dt = document.createElement('details'); dt.className = 'lkpick'; const sm = document.createElement('summary'); sm.textContent = 'More details'; dt.appendChild(sm); dt.appendChild(lkNode(more, 'heroes.' + cur)); det.appendChild(dt); }
    }
    draw();
    /* C: comparison table (wide screens) */
    const C = el('div', 'lkC'); wrap.appendChild(C); const tb = document.createElement('table'); tb.className = 'lkt'; C.appendChild(tb);
    const tr0 = document.createElement('tr'); tb.appendChild(tr0);
    (selectable ? ['', 'Hero', 'Lv', 'Stars', 'Excl.'] : ['Hero', 'Lv', 'Stars', 'Excl.']).concat(slots).forEach(function (x) { const th = document.createElement('th'); th.textContent = x; tr0.appendChild(th); });
    names.forEach(function (n) {
      const h = heroes[n], tr = document.createElement('tr'); tb.appendChild(tr);
      function td(t, cls) { const d = document.createElement('td'); if (cls) d.className = cls; if (t != null) d.textContent = t; tr.appendChild(d); return d; }
      if (selectable) td().appendChild(lkCheckbox(entries, hid(n), '', 'lkkeep'));
      const nd = td(); const im = lkImgOf(h); if (im) nd.appendChild(lkPic(im, 'lkpic sm')); nd.appendChild(document.createTextNode(n));
      td(h.level); td(h.stars); td(h.exclusive_gear && h.exclusive_gear.level);
      slots.forEach(function (sl) { const g = lkSlots(h)[sl]; if (!g) return td('', ''); const d = td((g.gear_level != null ? g.gear_level : g.enhancement_level) + (g.refine_level != null ? ' · ' + g.refine_level : ''), 'q ' + lkQc(g)); d.title = [g.name, g.quality_label].filter(Boolean).join(' · '); });
    });
    C.appendChild(el('p', 'hint', 'Gear level · refine level. Red edge = red gear, amber edge = mythic or gold.'));
  }
  /* governor gear, troops, ranks, anything else */
  function section(key, title, test, build, open) {
    const dt = document.createElement('details'); dt.className = 'lksec'; if (open) dt.open = true;
    const sm = document.createElement('summary'); sm.appendChild(document.createTextNode(title)); if (selectable) sm.appendChild(lkCheckbox(entries, test, 'Keep', 'lkkeep right')); dt.appendChild(sm); dt.appendChild(build()); wrap.appendChild(dt);
  }
  const grp = function (g) { return function (p) { return lkBlockOf(p).group === g; }; };
  if (tree.gov_gear) section('gov_gear', 'Governor gear and charms', grp('gov_gear'), function () {
    const g = tree.gov_gear, d = el('div');
    if (g.hidden === true || g.hidden === 'yes' || g.hidden === 'true') { d.appendChild(el('p', 'muted', g.message || 'This player hides their governor gear.')); return d; }
    const pcs = lkObjs(g);
    if (pcs.length) { const gr = el('div', 'lkgear'); pcs.forEach(function (k) { const o = g[k], c = el('div', 'gc ' + lkQc(o)); c.title = [o.name, o.quality_label].filter(Boolean).join(' · '); const im = lkImgOf(o); if (im) c.appendChild(lkPic(im, 'lkpic sm')); c.appendChild(el('i', '', o.slot || k)); c.appendChild(document.createTextNode([o.tier, o.level != null ? o.level : null].filter(function (x) { return x != null; }).join(' · '))); gr.appendChild(c); }); d.appendChild(gr); }
    d.appendChild(lkNode(g, 'gov_gear')); return d;
  }, true);
  if (tree.troops) section('troops', 'Troops', grp('troops'), function () {
    const t = tree.troops, d = el('div', 'lkchips');
    lkObjs(t).forEach(function (k) { const o = t[k], c = el('span', 'lkchip'); c.appendChild(el('i', '', k)); c.appendChild(document.createTextNode((o.tier != null ? 'T' + o.tier : '') + (o.truegold_level != null ? ' · TG' + o.truegold_level : o.truegold ? ' · TG' : ''))); d.appendChild(c); });
    if (t.updated_at != null) { const c = el('span', 'lkchip'); c.appendChild(el('i', '', 'updated')); c.appendChild(document.createTextNode(lkShow('updated_at', t.updated_at))); d.appendChild(c); }
    return d;
  }, true);
  Object.keys(tree).forEach(function (k) {
    if (LK_TOPS[k] || tree[k] == null || typeof tree[k] !== 'object' || k === 'alliance') return;
    section(k, lkLabel(k), grp(k), function () { return lkNode(tree[k], k); }, false);
  });
  const pl = {}; Object.keys(tree).forEach(function (k) { if (tree[k] != null && (typeof tree[k] !== 'object' || k === 'alliance')) pl[k] = tree[k]; });
  section('player', 'All player details', grp('player'), function () { return lkNode(pl, ''); }, false);
  if (selectable) lkSync();
}
function lkResult(host) {
  const R = LK.res, c = el('div', 'card'); host.appendChild(c);
  c.appendChild(el('p', 'hint', 'ID ' + R.id + (R.age != null ? ' · data age ' + Math.round(Number(R.age) / 60) + ' min' : '') + '. Tick "Keep" on what you want to save.'));
  if (!R.entries.length) { c.appendChild(el('p', 'muted', 'MightPulse returned nothing to keep for this player.')); return; }
  lkRich(c, R.entries, true);
  const adv = document.createElement('details'); adv.className = 'lkadv'; const asm = document.createElement('summary'); asm.textContent = 'Advanced: pick single fields'; adv.appendChild(asm); c.appendChild(adv);
  const blocks = lkBlocks(R.entries), groups = {}, gorder = [];
  blocks.forEach(function (b) { if (!groups[b.group]) { groups[b.group] = []; gorder.push(b.group); } groups[b.group].push(b); });
  const syncs = [];
  gorder.forEach(function (g) {
    adv.appendChild(el('h3', 'lkgh', g === 'player' ? 'Player and alliance' : lkLabel(g)));
    groups[g].forEach(function (b) {
      const bx = el('div', 'lkbx'); adv.appendChild(bx);
      const hd = el('label', 'lkbh'); const cb = document.createElement('input'); cb.type = 'checkbox'; hd.appendChild(cb); hd.appendChild(el('strong', '', b.title)); bx.appendChild(hd);
      bx.appendChild(lkBlockView(b, b.items));
      const dt = document.createElement('details'); dt.className = 'lkpick'; const sm = document.createElement('summary'); sm.textContent = 'Pick fields (' + b.items.length + ')'; dt.appendChild(sm); bx.appendChild(dt);
      const boxes = [];
      b.items.forEach(function (e) {
        const l = el('label', 'lkrow'); const k = document.createElement('input'); k.type = 'checkbox'; k.checked = !!LK.sel[e[0]];
        k.addEventListener('change', function () { if (k.checked) LK.sel[e[0]] = true; else delete LK.sel[e[0]]; lkSync(); });
        l.appendChild(k); l.appendChild(el('span', 'lkk', lkLabel(e[0]))); l.appendChild(el('span', 'lkv', lkShow(e[0], e[1]))); dt.appendChild(l); boxes.push([k, e[0]]);
      });
      function sync() { boxes.forEach(function (x) { x[0].checked = !!LK.sel[x[1]]; }); const n = boxes.filter(function (x) { return x[0].checked; }).length; cb.checked = n === boxes.length; cb.indeterminate = n > 0 && n < boxes.length; bx.classList.toggle('on', n > 0); }
      cb.addEventListener('change', function () { boxes.forEach(function (x) { x[0].checked = cb.checked; if (cb.checked) LK.sel[x[1]] = true; else delete LK.sel[x[1]]; }); lkSync(); });
      LK.refs.push(sync); sync();
    });
  });
  c.appendChild(el('label', 'lbl', 'Note (optional)')); const nt = document.createElement('input'); nt.type = 'text'; nt.maxLength = 300; nt.value = LK.note; nt.addEventListener('input', function () { LK.note = nt.value; }); c.appendChild(nt);
  if (LK.after && LK.msg) c.appendChild(el('p', 'msg err', LK.msg));
  const br = el('div', 'btnrow'); c.appendChild(br);
  const sv = el('button', 'btn', 'Save the ticked information'); sv.type = 'button'; sv.addEventListener('click', function () { lkSave(R.entries, R); }); br.appendChild(sv);
  const rw = el('button', 'btn ghost small', 'Copy raw data'); rw.type = 'button'; rw.addEventListener('click', function () { try { navigator.clipboard.writeText(JSON.stringify(R.raw, null, 1)); rw.textContent = 'Copied'; } catch (e) { rw.textContent = 'Not copied'; } }); br.appendChild(rw);
}
function lkSave(entries, R) {
  const paths = Object.keys(LK.sel).filter(function (p) { return entries.some(function (e) { return e[0] === p; }); });
  if (!paths.length) { LK.msg = 'Tick at least one piece of information.'; return lkRe(); }
  const kept = {}; entries.forEach(function (e) { if (LK.sel[e[0]]) kept[e[0]] = e[1]; });
  return API.rpc('mp_save', { p_server: LK.server, p_governor: R.id, p_name: R.name == null ? null : String(R.name), p_kid: R.kid != null && isFinite(Number(R.kid)) ? Number(R.kid) : null, p_kept: kept, p_paths: [], p_note: LK.note || null }).then(function (r) {
    if (r && r.ok === false) { LK.msg = r.error === 'full' ? 'The list is full (2000).' : r.error === 'too_big' ? 'Too much ticked to save. Untick some blocks (or run migration 036 in Supabase).' : 'Not saved (' + (r.error || 'unknown') + ').'; return lkRe(); }
    return API.rpc('mp_list', { p_server: LK.server }).then(function (l) { LK.list = l || []; LK.res = null; LK.id = ''; LK.msg = null; return lkRe(); });
  }).catch(function (e) { LK.msg = 'Not saved: ' + (e.message || e.code || 'unknown error'); return lkRe(); });
}
function lkSaved(host) { lkCards(host, LK.list, { title: 'Kept players', redraw: lkDraw, open: function (id) { LK.id = id; lkLookup(id).then(function () { window.scrollTo(0, 0); }); } }); }
function lkCards(host, list, opt) {
  const c = el('div', 'card'); host.appendChild(c); c.appendChild(el('strong', '', opt.title + ' (' + list.length + ')'));
  if (!list.length) { c.appendChild(el('p', 'muted', 'Nothing kept yet.')); return; }
  const f = document.createElement('input'); f.type = 'search'; f.placeholder = 'Search name or ID'; f.value = LK.filter; f.setAttribute('aria-label', 'Search kept players'); f.className = 'lksearch'; c.appendChild(f);
  const box = el('div', 'plgrid'); c.appendChild(box);
  function draw() {
    box.textContent = ''; const q = LK.filter.trim().toLowerCase();
    list.filter(function (x) { return !q || (x.name || '').toLowerCase().indexOf(q) !== -1 || x.governor_id.indexOf(q) !== -1; }).forEach(function (x) {
      const r = el('div', 'card prow lkcard'); box.appendChild(r);
      const idl = el('p', 'muted', 'ID ' + x.governor_id + ' · saved ' + new Date(x.fetched_at).toISOString().slice(0, 10)); r.appendChild(idl);
      const kv = Object.keys(x.kept || {}).map(function (k) { return [k, x.kept[k]]; }); const sv = LK.refs; lkRich(r, kv, false); LK.refs = sv;
      const wr = r.querySelector('.lkrich'), more = el('div', 'lkmore'); LK.openIds = LK.openIds || {}; const hdr = wr.firstChild;
      while (hdr.nextSibling) more.appendChild(hdr.nextSibling); wr.appendChild(more);
      const tg = el('button', 'lktoggle', ''); tg.type = 'button'; hdr.appendChild(tg); hdr.classList.add('lkhdr'); hdr.tabIndex = 0; hdr.setAttribute('role', 'button');
      function setOpen(o) { LK.openIds[x.id] = o; more.hidden = !o; r.classList.toggle('open', o); tg.textContent = o ? 'Hide' : 'Show'; hdr.setAttribute('aria-expanded', String(o)); }
      hdr.addEventListener('click', function () { setOpen(!LK.openIds[x.id]); }); hdr.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(!LK.openIds[x.id]); } });
      if (x.note) more.appendChild(el('p', 'hint', x.note));
      const br = el('div', 'btnrow'); more.appendChild(br);
      const rf = el('button', 'btn small', 'Refresh'); rf.type = 'button'; rf.addEventListener('click', function () { opt.refresh ? opt.refresh(x.governor_id) : (LK.id = x.governor_id, lkLookup(x.governor_id).then(function () { if (LK.res) lkSave(LK.res.entries, LK.res); })); }); br.appendChild(rf);
      const op = el('button', 'btn small ghost', 'Change what is kept'); op.type = 'button'; op.addEventListener('click', function () { opt.open(x.governor_id); }); br.appendChild(op);
      const dl = el('button', 'btn small danger', 'Delete'); dl.type = 'button'; dl.addEventListener('click', function () { uiConfirm('Delete ' + (x.name || x.governor_id) + ' from the list?', function () { API.rpc('mp_delete', { p_id: x.id }).then(function () { LK.list = LK.list.filter(function (y) { return y.id !== x.id; }); opt.redraw(); }); }); }); br.appendChild(dl); setOpen(!!LK.openIds[x.id]);
    });
  }
  f.addEventListener('input', function () { LK.filter = f.value; draw(); }); draw();
}
