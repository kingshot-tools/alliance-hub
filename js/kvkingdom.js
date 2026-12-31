/* kvkingdom.js - leadership, KvK "Opponent" tab (English only): the leaderboards of the opponent kingdom (MightPulse, all boards in one call)
 * and a player lookup from any row. Leadership of the server only. Needs js/leadlookup.js (lkCall, lkOpen, lkCards, lkRich). */
const KK = { ev: null, data: null, board: null, n: 20, view: 'score', cmpN: 20, q: '', msg: null, busy: false, panel: null };
const KK_LABELS = { alliance_power: 'Alliance power', alliance_kills: 'Alliance kills', personal_power: 'Player power', kills: 'Player kills', town_center: 'Town center', rebel_conquest: 'Rebel conquest',
  single_hero: 'Strongest hero', hero_total: 'Hero power (total)', hero_equip: 'Hero power (with gear)', hero_no_equip: 'Hero power (no gear)', troop_power: 'Troop power', building_power: 'Building power',
  research_power: 'Research power', gov_gear: 'Governor gear', gov_charm: 'Governor charms', pet_power: 'Pet power', master_power: 'Master power', island_prosperity: 'Island prosperity',
  migrant_score: 'Migrant score', mystic_trial: 'Mystic trial', coliseum: 'Coliseum', forest_of_life: 'Forest of life', crystal_cave: 'Crystal cave', knowledge_nexus: 'Knowledge nexus', molten_fort: 'Molten fort', radiant_spire: 'Radiant spire' };
const KK_ORDER = Object.keys(KK_LABELS);
function kkLabel(k) { return KK_LABELS[k] || String(k).replace(/_/g, ' '); }
function kkRows(v) {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') { const ks = ['rows', 'entries', 'items', 'players', 'list', 'data', 'board']; for (let i = 0; i < ks.length; i++) if (Array.isArray(v[ks[i]])) return v[ks[i]]; }
  return null;
}
function kkTrim(r) {
  const o = {}; ['rank', 'governor_id', 'nick_name', 'alliance_abbr', 'avatar_url', 'aid', 'abbr', 'name', 'leader_name', 'member_count', 'score'].forEach(function (k) { if (r[k] != null && r[k] !== '') o[k] = r[k]; });
  if (o.governor_id != null) o.governor_id = String(o.governor_id);
  if (o.avatar_url && !lkIsUrl(o.avatar_url)) delete o.avatar_url;
  return o;
}
/* the answer of /kingdoms/{kid}?include=boards: find the boards whatever the exact shape is */
function kkParse(d, kid) {
  const root = d && d.data != null && typeof d.data === 'object' && !Array.isArray(d.data) ? d.data : d; if (!root || typeof root !== 'object') return null;
  let b = root.boards; const boards = {}; let cap = root.captured_at || null;
  if (Array.isArray(b)) { const m = {}; b.forEach(function (x) { if (x && (x.board || x.name || x.key)) m[x.board || x.key || x.name] = x; }); b = m; }
  if (!b || typeof b !== 'object') { b = {}; Object.keys(root).forEach(function (k) { if (KK_LABELS[k]) b[k] = root[k]; }); }
  Object.keys(b).forEach(function (k) { const rows = kkRows(b[k]); if (rows && rows.length) { boards[k] = rows.slice(0, 100).map(kkTrim); if (!cap && b[k] && b[k].captured_at) cap = b[k].captured_at; } });
  if (!Object.keys(boards).length) return null;
  const info = {}; Object.keys(root).forEach(function (k) { const v = root[k]; if (k !== 'boards' && !KK_LABELS[k] && v != null && typeof v !== 'object' && !/url|fid/.test(k)) info[k] = v; });
  return { kid: kid, info: info, boards: boards, captured_at: cap ? String(cap) : null };
}
function kkIsAlliance(rows) { return rows.length && rows[0].governor_id == null && (rows[0].abbr != null || rows[0].aid != null); }
function kkScore(v) { return v != null && isFinite(Number(v)) ? Number(v).toLocaleString('en-US') : (v == null ? '' : String(v)); }
function kkKeys() { const b = KK.data.boards, ks = Object.keys(b); return ks.sort(function (x, y) { const a = KK_ORDER.indexOf(x), c = KK_ORDER.indexOf(y); return (a < 0 ? 99 : a) - (c < 0 ? 99 : c); }); }
function kkLoad() {
  return Promise.all([API.rpc('kk_get', { p_event: KL.id }).catch(function () { return 'missing'; }), API.rpc('mp_list', { p_server: KL.server }).catch(function () { return null; })]).then(function (x) {
    KK.ev = KL.id; KK.missing = x[0] === 'missing'; KK.data = KK.missing ? null : x[0]; KK.board = null; KK.q = ''; KK.msg = null; LK.list = x[1] || []; LK.server = KL.server; LK.after = kkDraw;
  });
}
function klOppTab(body) {
  KK.body = body;
  if (KK.ev !== KL.id) { body.appendChild(el('p', 'muted', 'Loading…')); return kkLoad().then(function () { if (KL.tab === 'opp') { body.textContent = ''; kkDraw(); } }); }
  LK.server = KL.server; LK.after = kkDraw; kkDraw();
}
function kkCall(kid) {
  return fetch(String(APP_CONFIG.supabaseUrl).replace(/\/$/, '') + '/functions/v1/mp-lookup', { method: 'POST', headers: API.headers(), body: JSON.stringify({ server: KL.server, kingdom: kid }) })
    .then(function (r) { return r.json().then(function (j) { if (j && j.ok === undefined) j = { ok: false, error: 'http', status: r.status, detail: j.message || j.msg || j.error || '' }; return j; }, function () { return { ok: false, error: 'http', status: r.status }; }); }, function () { return { ok: false, error: 'network' }; })
    .then(function (r) {
      if (!r || !r.ok) return { err: r && r.error === 'bad_input' ? 'The lookup function must be updated (deploy the new mp-lookup).' : lkWhy(r) };
      const d = kkParse(r.data, Number(kid)); if (!d) return { err: 'MightPulse answered, but no leaderboards were found in it. Use "Copy raw data" and send it to Claude.', raw: r.data };
      return { d: d, raw: r.data };
    });
}
function kkFetch(kid) {
  if (!/^[0-9]{1,5}$/.test(kid)) { KK.msg = 'Write the kingdom number (digits only).'; return kkDraw(); }
  KK.busy = true; KK.msg = null; kkDraw();
  const mineKid = String(KL.server);
  return kkCall(kid).then(function (o) {
    if (o.err) { KK.busy = false; KK.msg = o.err; if (o.raw) KK.raw = o.raw; return kkDraw(); }
    const d = o.d; KK.raw = o.raw;
    return (mineKid === kid ? Promise.resolve({ err: 'This is your own kingdom.' }) : kkCall(mineKid)).then(function (m) {
      if (m.d) d.mine = { kid: Number(mineKid), boards: m.d.boards, captured_at: m.d.captured_at }; else KK.msg = 'Your own kingdom (' + mineKid + ') could not be loaded for the comparison: ' + m.err;
      const args = { p_event: KL.id, p_kid: Number(kid), p_info: d.info, p_boards: d.boards, p_captured: d.captured_at };
      if (d.mine) { args.p_mine_kid = d.mine.kid; args.p_mine_boards = d.mine.boards; args.p_mine_captured = d.mine.captured_at; }
      const done = function () { d.fetched_at = new Date().toISOString(); KK.busy = false; KK.data = d; KK.board = null; KK.q = ''; if (!d.mine && KK.view !== 'opp') KK.view = 'opp'; kkDraw(); };
      return API.rpc('kk_save', args).then(function (sv) { if (sv && sv.ok === false) KK.msg = (KK.msg ? KK.msg + ' ' : '') + 'Loaded but not saved (' + sv.error + ').'; done(); })
        .catch(function (e) { KK.msg = (KK.msg ? KK.msg + ' ' : '') + 'Loaded, but not saved: ' + ((e && e.message) || 'run migrations 037 and 038 in Supabase'); done(); });
    });
  });
}
function kkOpen(id) {
  if (!KK.panel) return; KK.panel.textContent = ''; LK.server = KL.server; LK.after = kkDraw;
  lkOpen(id, KK.panel, kkDraw); KK.panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function kkRefresh(id) {
  LK.after = kkDraw; lkCall(id).then(function (r) { if (!r || !r.ok) { KK.msg = lkWhy(r); return kkDraw(); } lkBuild(r, id); lkSave(LK.res.entries, LK.res); });
}
function kkRow(r, alliance, mark) {
  const b = el('button', 'kkrow' + (alliance ? ' ally' : ''));
  b.type = 'button'; b.appendChild(el('span', 'kkrk', String(r.rank != null ? r.rank : '')));
  const who = el('span', 'kkwho');
  if (!alliance && r.avatar_url) who.appendChild(lkPic(r.avatar_url, 'lkpic sm'));
  const nm = el('span', 'kknm'); nm.appendChild(el('b', '', alliance ? ('[' + (r.abbr || '') + '] ' + (r.name || '')) : (r.nick_name || 'Governor')));
  nm.appendChild(el('small', '', alliance ? [r.leader_name, r.member_count != null ? r.member_count + ' members' : ''].filter(Boolean).join(' · ') : [r.alliance_abbr ? '[' + r.alliance_abbr + ']' : '', 'ID ' + r.governor_id].filter(Boolean).join(' · ')));
  who.appendChild(nm); b.appendChild(who);
  b.appendChild(el('span', 'kksc', (mark ? '\u2713 ' : '') + kkScore(r.score)));
  if (alliance) b.disabled = true; else b.addEventListener('click', function () { kkOpen(r.governor_id); });
  return b;
}
function kkDraw() {
  const body = KK.body; if (!body || KL.tab !== 'opp') return; body.textContent = '';
  const kept = {}; (LK.list || []).forEach(function (x) { kept[x.governor_id] = true; });
  const c = el('div', 'card'); body.appendChild(c); c.appendChild(el('strong', '', 'Opponent kingdom'));
  c.appendChild(el('p', 'hint', 'Write the opponent kingdom number and load its leaderboards from MightPulse (all boards, top 100 each). Your own kingdom is loaded with it, so the two can be compared. Then choose one leaderboard and how many places to show. Tap a player to look him up. Only leadership of this server sees this.'));
  const row = el('div', 'btnrow'); c.appendChild(row);
  const inp = document.createElement('input'); inp.type = 'text'; inp.inputMode = 'numeric'; inp.maxLength = 5; inp.placeholder = 'Kingdom number'; inp.style.maxWidth = '180px'; inp.setAttribute('aria-label', 'Kingdom number');
  inp.value = KK.kid != null ? KK.kid : (KK.data ? String(KK.data.kid) : String((KL.map && KL.map.kingdom) || '').replace(/\D/g, '').slice(0, 5)); row.appendChild(inp);
  inp.addEventListener('input', function () { KK.kid = inp.value.replace(/\D/g, ''); inp.value = KK.kid; });
  const go = el('button', 'btn', KK.busy ? 'Loading…' : (KK.data ? 'Refresh both' : 'Load leaderboards')); go.type = 'button'; go.disabled = KK.busy; row.appendChild(go);
  go.addEventListener('click', function () { kkFetch(inp.value.trim()); }); inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') go.click(); });
  if (KK.data) { const rw = el('button', 'btn ghost small', 'Copy raw data'); rw.type = 'button'; rw.addEventListener('click', function () { try { navigator.clipboard.writeText(JSON.stringify(KK.raw || KK.data.boards, null, 1)); rw.textContent = 'Copied'; } catch (e) { rw.textContent = 'Not copied'; } }); row.appendChild(rw); }
  if (KK.missing) c.appendChild(el('p', 'msg err', 'Not saved yet: the database update (migration 037) has not been run. You can still load and look.'));
  if (KK.msg) c.appendChild(el('p', 'msg err', KK.msg));
  if (KK.data) c.appendChild(el('p', 'hint', 'Kingdom ' + KK.data.kid + ' · boards read by MightPulse ' + (KK.data.captured_at ? String(KK.data.captured_at).replace('T', ' ').slice(0, 16) + ' UTC' : '') + ' · saved ' + String(KK.data.fetched_at || '').replace('T', ' ').slice(0, 16)));
  const pr = el('div'); body.appendChild(pr); KK.panel = pr;
  /* look up by ID */
  const lc = el('div', 'card'); body.appendChild(lc);
  const lr = el('div', 'btnrow'); lc.appendChild(lr);
  const q = document.createElement('input'); q.type = 'search'; q.placeholder = 'Find a name, alliance or governor ID'; q.value = KK.q; q.setAttribute('aria-label', 'Find a player'); q.style.maxWidth = '340px'; lr.appendChild(q);
  const idb = el('button', 'btn small', 'Look up this ID'); idb.type = 'button'; idb.hidden = !/^[0-9]{3,12}$/.test(KK.q.trim()); lr.appendChild(idb); idb.addEventListener('click', function () { kkOpen(KK.q.trim()); });
  const res = el('div'); lc.appendChild(res);
  function drawFind() {
    res.textContent = ''; idb.hidden = !/^[0-9]{3,12}$/.test(KK.q.trim()); const s = KK.q.trim().toLowerCase(); if (!s || !KK.data) return;
    const m = {}, ord = [];
    [['', KK.data.boards], ['us: ', KK.data.mine && KK.data.mine.boards]].forEach(function (src) { if (!src[1]) return; Object.keys(src[1]).forEach(function (k) { const rows = src[1][k]; if (kkIsAlliance(rows)) return; rows.forEach(function (r) {
      if (String(r.nick_name || '').toLowerCase().indexOf(s) === -1 && String(r.alliance_abbr || '').toLowerCase() !== s && String(r.governor_id) !== s) return;
      if (!m[r.governor_id]) { m[r.governor_id] = { r: r, at: [] }; ord.push(m[r.governor_id]); } m[r.governor_id].at.push(src[0] + kkLabel(k) + ' #' + r.rank); }); }); });
    if (!ord.length) { res.appendChild(el('p', 'muted', 'No one found in the top 100 boards. If you know the governor ID, use "Look up this ID".')); return; }
    ord.slice(0, 30).forEach(function (x) { const b = kkRow(x.r, false, kept[x.r.governor_id]); b.querySelector('.kksc').textContent = ''; b.querySelector('.kknm').appendChild(el('small', 'kkat', x.at.slice(0, 6).join(' · ') + (x.at.length > 6 ? ' …' : ''))); res.appendChild(b); });
  }
  q.addEventListener('input', function () { KK.q = q.value; drawFind(); }); drawFind();
  if (KK.data) {
    if (!KK.board || !KK.data.boards[KK.board]) KK.board = KK.data.boards.personal_power ? 'personal_power' : kkKeys()[0];
    const hasM = !!(KK.data.mine && KK.data.mine.boards); if (!hasM) KK.view = 'opp';
    if (hasM) { const vs = el('div', 'tabs kkviews'); body.appendChild(vs); [['score', 'Scoreboard'], ['side', 'Side by side'], ['opp', 'Opponent only']].forEach(function (x) { const b = el('button', 'tab', x[1]); b.type = 'button'; b.setAttribute('aria-selected', String(KK.view === x[0])); b.addEventListener('click', function () { KK.view = x[0]; kkDraw(); }); vs.appendChild(b); }); }
    if (KK.view === 'score') kkScoreView(body); else if (KK.view === 'side') kkSideView(body, kept); else kkBoardView(body, kept);
    const mine = (LK.list || []).filter(function (x) { return Number(x.kid) === Number(KK.data.kid); });
    lkCards(body, mine, { title: 'Players kept from kingdom ' + KK.data.kid, redraw: kkDraw, open: kkOpen, refresh: kkRefresh });
  }
  const others = (LK.list || []).filter(function (x) { return !KK.data || Number(x.kid) !== Number(KK.data.kid); });
  if (others.length) lkCards(body, others, { title: 'Other kept players', redraw: kkDraw, open: kkOpen, refresh: kkRefresh });
  if (LK.after === kkDraw && LK.res && !KK.panel.firstChild && LK.keep) { /* nothing */ }
}
function kkBoardView(body, kept) {
  const k = KK.board, all = KK.data.boards[k], al = kkIsAlliance(all), c = el('div', 'card'); body.appendChild(c);
  const top = el('div', 'kkbar'); c.appendChild(top);
  const l1 = el('label', 'kkpick'); l1.appendChild(el('span', '', 'Leaderboard'));
  const sel = document.createElement('select'); sel.setAttribute('aria-label', 'Leaderboard'); kkKeys().forEach(function (x) { const o = document.createElement('option'); o.value = x; o.textContent = kkLabel(x); if (x === k) o.selected = true; sel.appendChild(o); });
  sel.addEventListener('change', function () { KK.board = sel.value; kkDraw(); }); l1.appendChild(sel); top.appendChild(l1);
  const l2 = el('label', 'kkpick small'); l2.appendChild(el('span', '', 'Show'));
  const ns = document.createElement('select'); ns.setAttribute('aria-label', 'How many to show');
  [5, 10, 15, 20, 25, 30, 40, 50, 75, 100].forEach(function (n) { const o = document.createElement('option'); o.value = n; o.textContent = 'Top ' + n; if (n === KK.n) o.selected = true; ns.appendChild(o); });
  ns.addEventListener('change', function () { KK.n = Number(ns.value); kkDraw(); }); l2.appendChild(ns); top.appendChild(l2);
  const rows = all.slice(0, KK.n);
  c.appendChild(el('strong', '', kkLabel(k) + ' · top ' + rows.length + (all.length < KK.n ? ' (MightPulse has ' + all.length + ')' : '')));
  const list = el('div', 'kklist'); c.appendChild(list); rows.forEach(function (r) { list.appendChild(kkRow(r, al, !al && kept[r.governor_id])); });
}

/* ---- comparing our kingdom with the opponent ---- */
function kkSum(rows, n) { let t = 0; rows.slice(0, n).forEach(function (r) { const v = Number(r.score); if (isFinite(v)) t += v; }); return t; }
function kkCommon() { const a = KK.data.boards, b = KK.data.mine.boards; return kkKeys().filter(function (k) { return b[k]; }); }
function kkPct(a, b) { return b > 0 ? Math.round((a - b) / b * 100) : 0; }
function kkScoreView(body) {
  const mine = KK.data.mine, A = KK.data.boards, B = mine.boards, keys = kkCommon(), N = KK.cmpN;
  const c = el('div', 'card'); body.appendChild(c);
  const bar = el('div', 'kkbar'); c.appendChild(bar);
  const l = el('label', 'kkpick small'); l.appendChild(el('span', '', 'Compare the')); const ns = document.createElement('select'); ns.setAttribute('aria-label', 'How many places to add up');
  [5, 10, 15, 20, 25, 30, 50, 100].forEach(function (n) { const o = document.createElement('option'); o.value = n; o.textContent = 'Top ' + n; if (n === N) o.selected = true; ns.appendChild(o); }); ns.addEventListener('change', function () { KK.cmpN = Number(ns.value); kkDraw(); }); l.appendChild(ns); bar.appendChild(l);
  const items = keys.map(function (k) { const us = kkSum(B[k], N), them = kkSum(A[k], N); return { k: k, us: us, them: them, p: kkPct(us, them) }; });
  const lead = items.filter(function (x) { return x.us > x.them; }).length;
  c.appendChild(el('p', 'kksum', 'K' + mine.kid + ' leads in ' + lead + ' of ' + items.length + ' boards. K' + KK.data.kid + ' leads in ' + (items.length - lead) + '. Totals of the top ' + N + ' places of each board (the whole board if it is shorter). Tap a line to see the players.'));
  const g = el('div', 'kkscore'); c.appendChild(g);
  items.forEach(function (x) {
    const b = el('button', 'kkline'); b.type = 'button'; const tot = x.us + x.them || 1;
    const h = el('div', 'kkl1'); h.appendChild(el('span', '', kkLabel(x.k))); h.appendChild(el('b', x.us >= x.them ? 'kkus' : 'kkthem', x.us >= x.them ? 'us +' + Math.abs(x.p) + '%' : 'them +' + Math.abs(kkPct(x.them, x.us)) + '%')); b.appendChild(h);
    const bb = el('div', 'kkbarx'); const i1 = el('i', 'kkbu'), i2 = el('i', 'kkbt'); i1.style.width = (x.us / tot * 100) + '%'; i2.style.width = (x.them / tot * 100) + '%'; bb.appendChild(i1); bb.appendChild(i2); b.appendChild(bb);
    const nn = el('div', 'kkl2'); nn.appendChild(el('span', 'kkus', 'K' + mine.kid + ' ' + lkShort(x.us))); nn.appendChild(el('span', 'kkthem', 'K' + KK.data.kid + ' ' + lkShort(x.them))); b.appendChild(nn);
    b.addEventListener('click', function () { KK.board = x.k; KK.view = 'side'; kkDraw(); window.scrollTo(0, 0); }); g.appendChild(b);
  });
}
function kkCell(r, al, cls, kept) {
  const b = el('button', 'kkcell ' + cls); b.type = 'button';
  if (!r) { b.disabled = true; b.appendChild(el('small', '', '-')); return b; }
  if (!al && r.avatar_url) b.appendChild(lkPic(r.avatar_url, 'lkpic sm'));
  const t = el('span', 'kknm'); t.appendChild(el('b', '', al ? ('[' + (r.abbr || '') + '] ' + (r.name || '')) : (r.nick_name || 'Governor')));
  t.appendChild(el('small', '', (al ? '' : (r.alliance_abbr ? '[' + r.alliance_abbr + '] ' : '')) + (kept ? '\u2713 ' : '') + lkShort(r.score))); b.appendChild(t);
  if (al) b.disabled = true; else b.addEventListener('click', function () { kkOpen(r.governor_id); }); return b;
}
function kkSideView(body, kept) {
  const mine = KK.data.mine, keys = kkCommon(); let k = KK.board; if (keys.indexOf(k) === -1) k = KK.board = keys[0];
  const A = KK.data.boards[k] || [], B = mine.boards[k] || [], al = kkIsAlliance(A.length ? A : B), c = el('div', 'card'); body.appendChild(c);
  const top = el('div', 'kkbar'); c.appendChild(top);
  const l1 = el('label', 'kkpick'); l1.appendChild(el('span', '', 'Leaderboard')); const sel = document.createElement('select'); sel.setAttribute('aria-label', 'Leaderboard');
  keys.forEach(function (x) { const o = document.createElement('option'); o.value = x; o.textContent = kkLabel(x); if (x === k) o.selected = true; sel.appendChild(o); }); sel.addEventListener('change', function () { KK.board = sel.value; kkDraw(); }); l1.appendChild(sel); top.appendChild(l1);
  const l2 = el('label', 'kkpick small'); l2.appendChild(el('span', '', 'Show')); const ns = document.createElement('select'); ns.setAttribute('aria-label', 'How many to show');
  [5, 10, 15, 20, 25, 30, 40, 50, 75, 100].forEach(function (n) { const o = document.createElement('option'); o.value = n; o.textContent = 'Top ' + n; if (n === KK.n) o.selected = true; ns.appendChild(o); }); ns.addEventListener('change', function () { KK.n = Number(ns.value); kkDraw(); }); l2.appendChild(ns); top.appendChild(l2);
  const sc = el('button', 'btn ghost small', '\u2039 Scoreboard'); sc.type = 'button'; sc.addEventListener('click', function () { KK.view = 'score'; kkDraw(); }); top.appendChild(sc);
  const n = Math.min(KK.n, Math.max(A.length, B.length));
  const g = el('div', 'kkpair kkhd'); g.appendChild(el('span', '')); g.appendChild(el('b', 'kkus', 'K' + mine.kid + ' (us)')); g.appendChild(el('span', 'kkdf')); g.appendChild(el('b', 'kkthem', 'K' + KK.data.kid)); c.appendChild(g);
  for (let i = 0; i < n; i++) {
    const u = B[i], t = A[i], row = el('div', 'kkpair'); row.appendChild(el('span', 'kkrk', String(i + 1)));
    row.appendChild(kkCell(u, al, 'us', u && !al && kept[u.governor_id]));
    const df = el('span', 'kkdf'); if (u && t) { const d = Number(u.score) - Number(t.score); if (isFinite(d)) { df.textContent = (d >= 0 ? '+' : '-') + lkShort(Math.abs(d)); df.className = 'kkdf ' + (d >= 0 ? 'kkus' : 'kkthem'); } } row.appendChild(df);
    row.appendChild(kkCell(t, al, 'them', t && !al && kept[t.governor_id])); c.appendChild(row);
  }
}
