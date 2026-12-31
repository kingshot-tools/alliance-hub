/* leadtc.js - leadership screens for Tri-Alliance Clash (English only): Registration, Players, Teams (balanced by strength), Map plan, and Routes (platform owner only).
 * The balancing rules live in tcrules.js, the map in tcmap.js. Strength comes from Swordland data and is never published. */
let TL = null;
const TL_TABS = [['reg', 'Registration'], ['pl', 'Players'], ['team', 'Teams'], ['map', 'Map plan']];
const TL_NAMES = { center: 'Center', left: 'Left', right: 'Right' };
function tlSay(text, kind) { TL.msg = text ? { text: text, kind: kind || 'ok' } : null; if (text) uiToast(text, kind); }
function tlErr(e) { return e && e.status === 401 ? 'Please log in again.' : (e && e.message) || 'failed'; }

function renderTcLead(server, ev, app) {
  if (!TL || TL.id !== ev.id) TL = { server: server, id: ev.id, leg: 1, tab: 'reg', dirty: false, msg: null, pickTeam: 'center', mode: 'paint', routeA: null };
  return tlLoad().then(function () { tlDraw(); });
}
function tlLoad() {
  const q = encodeURIComponent(TL.id);
  return API.get('/events?select=' + EV_COLS + '&id=eq.' + q).then(function (x) {
    const ev = x[0]; if (!ev) throw new Error('event not found'); TL.ev = ev;
    return Promise.all([
      API.get('/tc_regs?select=id,player_name,name_key,created_at,by_leader,legion,src,verified&event_id=eq.' + q + '&order=player_name'), API.get('/tc_state?select=state&event_id=eq.' + q),
      API.rpc('tc_strengths', { p_event: TL.id }), API.get('/tc_published?select=published_at&event_id=eq.' + q), API.get('/tc_routes?select=edges&id=eq.1'),
      API.rpc('is_admin_me', {}).catch(function () { return false; })
    ]);
  }).then(function (y) {
    TL.regs = y[0].map(tlRegRow);
    const st = (y[1][0] && y[1][0].state) || {};
    const norm = function (o) { o = o || {}; return { teams: o.teams || {}, locked: o.locked || {}, owner: o.owner || {}, prio: o.prio || { center: [], left: [], right: [] }, notes: o.notes || {}, home: o.home || 'A' }; };
    // one block per legion; an older plan (no legs) is the plan of Legion 1
    TL.states = st.legs ? { 1: norm(st.legs['1']), 2: norm(st.legs['2']) } : { 1: norm(st), 2: norm(null) };
    TL.state = TL.states[TL.leg || 1];
    TL.str = {}; TL.src = {}; (y[2] || []).forEach(function (s) { TL.str[s.name_key] = Number(s.power) || 0; TL.src[s.name_key] = s.source; });
    TL.published = !!y[3][0]; TL.admin = !!y[5]; TL.dirty = false;
    TL.edges = y[4][0] ? y[4][0].edges : null; TCM.setEdges(TL.edges);
  });
}
function tlRegRow(r) { return { id: r.id, name: r.player_name, key: r.name_key, name_key: r.name_key, src: r.src, verified: r.verified, by: !!r.by_leader, leg: Number(r.legion) || 1 }; }
function tlRegsLeg(leg) { return TL.regs.filter(function (r) { return r.leg === (leg || TL.leg); }); }
function tlLegName(i) { const h = ((TL.ev.settings || {}).hours || [])[i - 1]; return 'Legion ' + i + (h ? ' · ' + h + ' UTC' : ''); }
function tlLegBar(parent) {
  const ch = el('div', 'chips'); ch.setAttribute('role', 'radiogroup'); parent.appendChild(ch);
  [1, 2].forEach(function (i) { const b = el('button', 'chipbtn', tlLegName(i) + ' (' + tlRegsLeg(i).length + ')'); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(TL.leg === i)); b.addEventListener('click', function () { TL.leg = i; TL.state = TL.states[i]; tlDraw(); }); ch.appendChild(b); });
  parent.appendChild(el('p', 'hint', 'Each legion has its own teams and its own map plan.'));
}
function tlStrengths() { return API.rpc('tc_strengths', { p_event: TL.id }).then(function (rows) { TL.str = {}; TL.src = {}; (rows || []).forEach(function (s) { TL.str[s.name_key] = Number(s.power) || 0; TL.src[s.name_key] = s.source; }); }); }
function tlStr() { const o = {}; tlRegsLeg().forEach(function (r) { o[r.name] = TL.str[r.key] || 0; }); return o; }
function tlDirty() { TL.dirty = true; tlBar(); }
function tlBar() { const b = document.getElementById('tlbar'); if (!b) return; b.querySelector('.dirty').textContent = TL.dirty ? 'Unsaved changes' : 'Everything is saved'; b.querySelector('.dirty').style.color = TL.dirty ? '' : 'var(--ok)'; b.querySelector('button').disabled = !TL.dirty; }
function tlSave() {
  return API.request('POST', '/tc_state?on_conflict=event_id', { event_id: TL.id, state: { legs: { 1: TL.states[1], 2: TL.states[2] } }, updated_at: new Date().toISOString() }, { Prefer: 'resolution=merge-duplicates,return=minimal' }).then(function () { TL.dirty = false; tlBar(); });
}
function tlSaveBar(parent) {
  const b = el('div', 'card savebar'); b.id = 'tlbar'; parent.appendChild(b); b.appendChild(el('span', 'dirty', '')); const s = el('button', 'btn', 'Save'); s.type = 'button'; b.appendChild(s);
  s.addEventListener('click', function () { tlSave().then(function () { tlSay('Saved.'); tlDraw(); }).catch(function (e) { tlSay('Not saved: ' + tlErr(e), 'err'); tlDraw(); }); });
  if (TL.published) { const u = el('button', 'btn ghost', 'Unpublish'); u.type = 'button'; u.addEventListener('click', tlUnpublish); b.appendChild(u); }
  tlBar();
}
function tlTeamsNow(leg) {
  leg = leg || TL.leg; const st = TL.states[leg], t = { center: [], left: [], right: [], sub: [] }, names = {}; tlRegsLeg(leg).forEach(function (r) { names[r.name] = 1; });
  Object.keys(st.teams).forEach(function (n) { const k = st.teams[n]; if (names[n] && t[k]) t[k].push(n); });
  return t;
}
function tlSnapshot() {
  const legs = {};
  [1, 2].forEach(function (i) {
    const teams = tlTeamsNow(i), st = TL.states[i]; TCR.KEYS.concat(['sub']).forEach(function (k) { teams[k].sort(function (a, b) { return a.toLowerCase() < b.toLowerCase() ? -1 : 1; }); });
    legs[i] = { teams: { center: teams.center, left: teams.left, right: teams.right }, subs: teams.sub, owner: st.owner, prio: st.prio, notes: st.notes, home: st.home };
  });
  return { legs: legs, at: new Date().toISOString() };
}
function tlPublish() {
  uiConfirm('Publish the teams and the plan to the players of this alliance?', () => { tlSave().then(function () {
    return API.request('POST', '/tc_published?on_conflict=event_id', { event_id: TL.id, snapshot: tlSnapshot(), published_at: new Date().toISOString() }, { Prefer: 'resolution=merge-duplicates,return=minimal' });
  }).then(function () { return API.patch('/events?id=eq.' + encodeURIComponent(TL.id), { status: 'published' }); })
    .then(function (r) { TL.ev = r[0] || Object.assign(TL.ev, { status: 'published' }); TL.published = true; tlSay('Published. Players can see their team now.'); tlDraw(); })
    .catch(function (e) { tlSay('Not published: ' + tlErr(e), 'err'); tlDraw(); }); });
}
function tlUnpublish() {
  API.del('/tc_published?event_id=eq.' + encodeURIComponent(TL.id)).then(function () { return API.patch('/events?id=eq.' + encodeURIComponent(TL.id), { status: 'closed' }); })
    .then(function (r) { TL.ev = r[0] || Object.assign(TL.ev, { status: 'closed' }); TL.published = false; tlSay('Unpublished.'); tlDraw(); })
    .catch(function (e) { tlSay('Not done: ' + tlErr(e), 'err'); tlDraw(); });
}

function tlDraw() {
  TL.state = TL.states[TL.leg];
  const app = document.getElementById('app'), keepY = window.scrollY; app.textContent = ''; app.classList.add('wide');
  const back = el('a', 'back', 'Events'); back.href = '#/' + TL.server + '/lead'; app.appendChild(back);
  const head = el('div', 'ev-head'); head.appendChild(el('h1', '', Shell.evLabel(TL.ev))); head.appendChild(el('span', 'chip ' + (TL.ev.status === 'open' || TL.ev.status === 'published' ? 'ok' : ''), TL.ev.status)); app.appendChild(head);
  const tabs = el('div', 'tabs'); app.appendChild(tabs);
  TL_TABS.concat(TL.admin ? [['route', 'Routes (owner)']] : []).forEach(function (x) {
    const b = el('button', 'tab', x[1] + (x[0] === 'pl' ? ' (' + TL.regs.length + ')' : '')); b.type = 'button'; b.setAttribute('aria-selected', String(TL.tab === x[0]));
    b.addEventListener('click', function () { TL.tab = x[0]; TL.msg = null; if (x[0] === 'pl' || x[0] === 'team') tlStrengths().then(tlDraw, tlDraw); else tlDraw(); }); tabs.appendChild(b);
  });
  if (TL.msg) { const m = el('p', 'msg ' + TL.msg.kind, TL.msg.text); m.setAttribute('role', 'status'); app.appendChild(m); }
  const body = el('div', 'leadbody'); app.appendChild(body);
  ({ reg: tlRegTab, pl: tlPlayersTab, team: tlTeamsTab, map: tlMapTab, route: tlRouteTab }[TL.tab])(body);
  window.scrollTo(0, keepY);
}

function tlRegTab(body) {
  const ev = TL.ev, c = el('div', 'card'); body.appendChild(c);
  c.appendChild(el('strong', '', 'Registration (times are UTC)'));
  const st = regState(ev);
  c.appendChild(el('p', 'status ' + (st === 'open' ? 'ok' : 'warn'), { open: 'Registration is open now.', soon: 'Opens at the time below.', closed: 'Registration is closed.', published: 'The plan is published, registration is closed.' }[st]));
  c.appendChild(el('p', 'hint', 'Confirmed players of this alliance (and its leadership) register with one tap. Nothing else is asked.'));
  c.appendChild(el('label', 'lbl', 'Opens')); const o = document.createElement('input'); o.type = 'datetime-local'; o.value = toLocalUtc(ev.opens_at); c.appendChild(o);
  c.appendChild(el('label', 'lbl', 'Closes')); const cl = document.createElement('input'); cl.type = 'datetime-local'; cl.value = toLocalUtc(ev.closes_at); c.appendChild(cl);
  function patch(fields, okText) { API.patch('/events?id=eq.' + encodeURIComponent(ev.id), fields).then(function (r) { TL.ev = r[0] || TL.ev; tlSay(okText); tlDraw(); }).catch(function (e) { tlSay('Not saved: ' + tlErr(e), 'err'); tlDraw(); }); }
  const row = el('div', 'btnrow'); c.appendChild(row);
  const open = el('button', 'btn', 'Open registration now'); open.type = 'button'; open.addEventListener('click', function () { const cz = fromLocalUtc(cl.value); if (cz && new Date(cz) <= new Date()) { tlSay('Not opened: the closing time above is already in the past. Set a later closing time, or clear it.', 'err'); return tlDraw(); } patch({ status: 'open', opens_at: new Date().toISOString(), closes_at: fromLocalUtc(cl.value) }, 'Registration is open.'); });
  const close = el('button', 'btn', 'Close registration now'); close.type = 'button'; close.addEventListener('click', function () { patch({ status: 'closed' }, 'Registration closed.'); });
  const save = el('button', 'btn', 'Save dates'); save.type = 'button';
  save.addEventListener('click', function () { const a = fromLocalUtc(o.value), b = fromLocalUtc(cl.value); if (a && b && b <= a) { tlSay('The closing time must be after the opening time.', 'err'); return tlDraw(); } patch(Object.assign({ opens_at: a, closes_at: b }, (ev.status === 'draft' && a ? { status: 'open' } : {})), a && ev.status === 'draft' ? 'Saved. Registration opens at the time you set.' : 'Saved.'); });
  row.appendChild(open); row.appendChild(close); row.appendChild(save);
  const hc = el('div', 'card'); body.appendChild(hc); hc.appendChild(el('strong', '', 'Legions'));
  hc.appendChild(el('p', 'hint', 'Players choose Legion 1 or Legion 2 when they register (and can change it while registration is open). You can move anybody on the Players tab. The hour is shown to the players.'));
  const hi = [1, 2].map(function (i) { hc.appendChild(el('label', 'lbl', 'Hour (UTC) of Legion ' + i)); const x = document.createElement('input'); x.type = 'text'; x.maxLength = 12; x.placeholder = i === 1 ? '12:00' : '20:00'; x.value = ((ev.settings || {}).hours || [])[i - 1] || ''; hc.appendChild(x); return x; });
  const hs = el('button', 'btn', 'Save hours'); hs.type = 'button'; hc.appendChild(hs);
  hs.addEventListener('click', function () { patch({ settings: Object.assign({}, ev.settings || {}, { hours: hi.map(function (x) { return x.value.trim(); }) }) }, 'Hours saved.'); });
  const n = el('div', 'card'); body.appendChild(n); n.appendChild(el('strong', '', TL.regs.length + ' registered (Legion 1: ' + tlRegsLeg(1).length + ', Legion 2: ' + tlRegsLeg(2).length + ')'));
  n.appendChild(el('p', 'muted', 'Next: open "Teams" to build three balanced teams, then "Map plan".'));
  eqCard(body, { ev: ev, server: TL.server, say: tlSay });
}

function tlStrTxt(r) { const v = TL.str[r.key]; return v ? (TL.src[r.key] === 'power' ? 'strength ' : 'squad ') + v.toLocaleString('en') : 'strength unknown'; }
function tlPlayersTab(body) {
  body.appendChild(el('p', 'hint', 'Strength is read from your Swordland data (power you typed there, or the squad number in the player answers). Only leadership sees it; it is never published.'));
  const taken = {}; TL.regs.forEach(function (p) { taken[p.key] = 1; });
  LeadAdd.card(body, TL.ev, taken, function (c) {
    const lg = document.createElement('select'); lg.setAttribute('aria-label', 'Legion');
    [1, 2].forEach(function (i) { lg.appendChild(new Option(tlLegName(i), String(i))); }); lg.value = String(TL.addLeg || 1); c.appendChild(lg);
    return function () { TL.addLeg = Number(lg.value); return { legion: Number(lg.value) }; };
  }, function (name, x) { return API.rpc('tc_leader_add', { p_event: TL.id, p_name: name, p_legion: x.legion }); }, function (name) {
    return API.get('/tc_regs?select=id,player_name,name_key,created_at,by_leader,legion,src,verified&event_id=eq.' + encodeURIComponent(TL.id) + '&order=player_name').then(function (rows) {
      TL.regs = rows.map(tlRegRow); tlSay(name + ' added.'); tlDraw();
    });
  });
  [1, 2].forEach(function (leg) {
    const rows = tlRegsLeg(leg); TL.fold = TL.fold || {};
    const hd = el('button', 'legfold', (TL.fold[leg] ? '▸ ' : '▾ ') + tlLegName(leg) + ' (' + rows.length + ')'); hd.type = 'button'; hd.setAttribute('aria-expanded', String(!TL.fold[leg]));
    hd.addEventListener('click', function () { TL.fold[leg] = !TL.fold[leg]; tlDraw(); }); body.appendChild(hd);
    const list = el('div', 'plist'); if (TL.fold[leg]) list.hidden = true; body.appendChild(list);
    rows.forEach(function (p) {
      const c = el('div', 'card prow'), top = el('div', 'ev-head'); top.appendChild(el('strong', '', p.name)); if (p.by) top.appendChild(el('span', 'chip', 'Added by leadership')); eqMark(top, p, TL.ev, tlDraw); top.appendChild(el('span', 'chip ' + (TL.str[p.key] ? '' : 'warn'), tlStrTxt(p))); c.appendChild(top);
      const bar = el('div', 'btnrow'); c.appendChild(bar);
      const other = leg === 1 ? 2 : 1, mv = el('button', 'btn small ghost', 'Move to Legion ' + other); mv.type = 'button';
      mv.addEventListener('click', function () {
        mv.disabled = true;
        API.patch('/tc_regs?id=eq.' + encodeURIComponent(p.id), { legion: other }).then(function () {
          p.leg = other; [1, 2].forEach(function (i) { delete TL.states[i].teams[p.name]; delete TL.states[i].locked[p.name]; }); tlSay(p.name + ' is now in Legion ' + other + '. Press Save on the Teams tab to keep the teams.'); tlDirty(); tlDraw();
        }).catch(function (e) { tlSay('Not moved: ' + tlErr(e), 'err'); tlDraw(); });
      }); bar.appendChild(mv);
      const d = el('button', 'btn small danger', 'Delete'); d.type = 'button';
      d.addEventListener('click', function () { uiConfirm('Delete the registration of ' + p.name + '?', () => { API.del('/tc_regs?id=eq.' + encodeURIComponent(p.id)).then(function () { TL.regs = TL.regs.filter(function (x) { return x.id !== p.id; }); [1, 2].forEach(function (i) { delete TL.states[i].teams[p.name]; delete TL.states[i].locked[p.name]; }); tlSay(p.name + ' deleted. Press Save on the Teams tab to keep the teams without this player.'); tlDirty(); tlDraw(); }).catch(function (e) { tlSay('Not deleted: ' + tlErr(e), 'err'); tlDraw(); }); }); });
      bar.appendChild(d); list.appendChild(c);
    });
    if (!rows.length) list.appendChild(el('p', 'muted', 'Nobody in this legion yet.'));
  });
}

function tlTeamsTab(body) {
  tlLegBar(body);
  const names = tlRegsLeg().map(function (r) { return r.name; }), str = tlStr();
  const isSub = function (n) { return TL.state.teams[n] === 'sub'; };
  function apply(build) { const subs = names.filter(isSub), act = names.filter(function (n) { return !isSub(n); }), teams = build(act); act.forEach(function (n) { delete TL.state.teams[n]; }); TCR.KEYS.forEach(function (k) { teams[k].forEach(function (n) { TL.state.teams[n] = k; }); }); subs.forEach(function (n) { TL.state.teams[n] = 'sub'; }); tlDirty(); tlDraw(); }
  const bar = el('div', 'card'); body.appendChild(bar);
  bar.appendChild(el('p', 'hint', 'The three teams are built to have almost the same total strength. Players you move by hand stay where you put them when you press the buttons below.'));
  const row = el('div', 'btnrow'); bar.appendChild(row);
  const a = el('button', 'btn', 'Build balanced teams'); a.type = 'button'; a.addEventListener('click', function () { apply(function (act) { return TCR.balance(act, str, TL.state.locked); }); }); row.appendChild(a);
  const s = el('button', 'btn', 'Shuffle'); s.type = 'button'; s.addEventListener('click', function () { apply(function (act) { return TCR.shuffle(act, str, TL.state.locked); }); }); row.appendChild(s);
  const u = el('button', 'btn ghost', 'Release hand-placed players'); u.type = 'button'; u.addEventListener('click', function () { TL.state.locked = {}; tlDirty(); tlDraw(); }); row.appendChild(u);
  const teams = tlTeamsNow(), placed = {}; TCR.KEYS.concat(['sub']).forEach(function (k) { teams[k].forEach(function (n) { placed[n] = 1; }); });
  const tot = TCR.totals(teams, str);
  const sum = el('div', 'card'); body.appendChild(sum);
  sum.appendChild(el('p', 'status ' + (tot.gap <= 5 ? 'ok' : 'warn'), 'Difference between the strongest and the weakest team: ' + tot.gap + '%'));
  if (tot.unknown) sum.appendChild(el('p', 'hint', tot.unknown + ' player(s) without known strength count as the average.'));
  const grid = el('div', 'tcbal'); body.appendChild(grid);
  function col(k, title, list) {
    const c = el('div', 'card'); grid.appendChild(c);
    const h = el('strong', '', title + ' (' + list.length + ')'); if (TCM.colors[k]) { const dot = el('span', 'tcdot'); dot.style.background = TCM.colors[k]; c.appendChild(dot); } c.appendChild(h);
    if (k !== 'none' && k !== 'sub') c.appendChild(el('p', 'muted', 'Total ' + Math.round(tot[k].sum).toLocaleString('en')));
    list.forEach(function (n) {
      const r = el('div', 'btnrow'); r.appendChild(el('span', '', n + (TL.state.locked[n] ? ' 📌' : '') + (str[n] ? '' : ' ?')));
      const sel = document.createElement('select'); sel.setAttribute('aria-label', 'Move ' + n);
      [['', 'Move…'], ['center', 'Center'], ['left', 'Left'], ['right', 'Right'], ['sub', 'Substitute'], ['none', 'No team']].forEach(function (o) { sel.appendChild(new Option(o[1], o[0])); });
      sel.addEventListener('change', function () { if (!sel.value) return; if (sel.value === 'none') { delete TL.state.teams[n]; delete TL.state.locked[n]; } else { TL.state.teams[n] = sel.value; TL.state.locked[n] = sel.value; } tlDirty(); tlDraw(); });
      r.appendChild(sel); c.appendChild(r);
    });
  }
  TCR.KEYS.forEach(function (k) { col(k, TL_NAMES[k], teams[k]); });
  col('sub', 'Substitutes', teams.sub);
  const un = names.filter(function (n) { return !placed[n]; }); if (un.length) col('none', 'Without a team', un);
  tlSaveBar(body);
}


/* the plan of the legion on screen as short chat messages (see share.js): what each team holds, its targets in order, its notes and its players */
function tlShareItems() {
  const st = TL.state, teams = tlTeamsNow(TL.leg), it = [], h = ((TL.ev.settings || {}).hours || [])[TL.leg - 1];
  const head = 'TRI-ALLIANCE L' + TL.leg + (h ? ' ' + h + ' UTC' : ''), gen = String(st.notes.general || '').trim();
  it.push({ label: 'General', head: head, body: Share.join(['Our home base: corner ' + st.home + '.', 'Hold the points of your team to the end, do not chase kills.', gen && 'Note: ' + gen]) });
  TCR.KEYS.forEach(function (k) {
    const hold = Object.keys(st.owner).filter(function (b) { return st.owner[b] === k; }).map(TCM.label), tg = (st.prio[k] || []).map(TCM.label), note = String(st.notes[k] || '').trim();
    it.push({ label: TL_NAMES[k] + ' team', head: TL_NAMES[k].toUpperCase() + ' TEAM', body: Share.join(['Hold: ' + (hold.length ? hold.join(', ') : 'none set') + '.', tg.length && 'Targets in order: ' + tg.join(' > ') + '.', note && 'Note: ' + note, 'Players (' + teams[k].length + '): ' + teams[k].join(', ') + '.']) });
  });
  if (teams.sub.length) it.push({ label: 'Substitutes', head: 'SUBS', body: 'Stay online, you replace absent players: ' + teams.sub.join(', ') + '.' });
  return it;
}
function tlMapTab(body) {
  tlLegBar(body);
  const c = el('div', 'card'); body.appendChild(c);
  c.appendChild(el('p', 'hint', 'Pick a team, then tap buildings. "Paint" gives a building to the team (tap again to clear it). "Target" adds it to the ordered list of priority buildings of that team.'));
  const pk = el('div', 'tcpick'); c.appendChild(pk);
  TCR.KEYS.forEach(function (k) {
    const b = el('button', 'btn', TL_NAMES[k]); b.type = 'button'; b.style.background = TCM.colors[k]; b.style.color = '#10202f'; b.setAttribute('aria-pressed', String(TL.pickTeam === k));
    b.addEventListener('click', function () { TL.pickTeam = k; tlDraw(); }); pk.appendChild(b);
  });
  [['paint', 'Paint'], ['prio', 'Target']].forEach(function (m) { const b = el('button', 'btn ghost', m[1]); b.type = 'button'; b.setAttribute('aria-pressed', String(TL.mode === m[0])); b.addEventListener('click', function () { TL.mode = m[0]; tlDraw(); }); pk.appendChild(b); });
  c.appendChild(el('label', 'lbl', 'Our home base is in corner')); const hs = document.createElement('select'); ['A', 'B', 'C'].forEach(function (x) { hs.appendChild(new Option(x, x)); }); hs.value = TL.state.home; hs.addEventListener('change', function () { TL.state.home = hs.value; tlDirty(); tlDraw(); }); c.appendChild(hs);
  const mc = el('div', 'card tcmapcard'); body.appendChild(mc);
  const svg = TCM.mount(mc, tlDraw);
  TCM.draw(svg, { assign: TL.state.owner, prio: TL.state.prio, home: TL.state.home, onTap: function (k) {
    const t = TL.pickTeam;
    if (TL.mode === 'paint') { if (TL.state.owner[k] === t) delete TL.state.owner[k]; else TL.state.owner[k] = t; }
    else { const l = TL.state.prio[t] = TL.state.prio[t] || []; const i = l.indexOf(k); if (i === -1) l.push(k); else l.splice(i, 1); }
    tlDirty(); tlDraw();
  } });
  const pr = el('div', 'card'); body.appendChild(pr); pr.appendChild(el('strong', '', 'Priority targets'));
  TCR.KEYS.forEach(function (k) {
    const l = TL.state.prio[k] || []; const p = el('p', ''); const dot = el('span', 'tcdot'); dot.style.background = TCM.colors[k]; p.appendChild(dot); p.appendChild(document.createTextNode(TL_NAMES[k] + ': ' + (l.length ? l.join(' → ') : 'none yet'))); pr.appendChild(p);
    if (l.length) { const x = el('button', 'btn small ghost', 'Clear ' + TL_NAMES[k] + ' targets'); x.type = 'button'; x.addEventListener('click', function () { TL.state.prio[k] = []; tlDirty(); tlDraw(); }); pr.appendChild(x); }
  });
  const nc = el('div', 'card'); body.appendChild(nc); nc.appendChild(el('strong', '', 'Notes for the players'));
  [['general', 'General notes (everybody sees them)'], ['center', 'Notes for the Center team'], ['left', 'Notes for the Left team'], ['right', 'Notes for the Right team']].forEach(function (n) {
    nc.appendChild(el('label', 'lbl', n[1])); const ta = document.createElement('textarea'); ta.rows = 3; ta.maxLength = 1500; ta.value = TL.state.notes[n[0]] || '';
    ta.addEventListener('input', function () { TL.state.notes[n[0]] = ta.value; tlDirty(); }); nc.appendChild(ta);
  });
  Share.card(body, tlShareItems(), { title: 'Share summary: ' + tlLegName(TL.leg) });
  const pb = el('button', 'btn', TL.published ? 'Publish again' : 'Publish the plan'); pb.type = 'button'; pb.addEventListener('click', tlPublish);
  body.appendChild(pb); tlSaveBar(body);
}

/* routes: the platform owner taps two buildings to add or remove the road between them. One map for everybody. */
function tlRouteTab(body) {
  const c = el('div', 'card'); body.appendChild(c);
  c.appendChild(el('p', 'hint', 'Owner only. Tap two buildings to add the road between them, or to remove it if it exists. The roads are the same for every alliance and server.'));
  c.appendChild(el('p', 'status', TL.routeA ? 'First building: ' + TL.routeA + '. Tap the second one.' : 'Tap the first building.'));
  const mc = el('div', 'card tcmapcard'); body.appendChild(mc);
  const svg = TCM.mount(mc, tlDraw);
  TCM.draw(svg, { pick: TL.routeA, onTap: function (k) {
    if (!TL.routeA) { TL.routeA = k; return tlDraw(); }
    if (TL.routeA === k) { TL.routeA = null; return tlDraw(); }
    const a = TL.routeA, list = TCM.getEdges().map(function (e) { return [e[0], e[1]]; }); TL.routeA = null;
    const i = list.findIndex(function (e) { return (e[0] === a && e[1] === k) || (e[0] === k && e[1] === a); });
    if (i === -1) list.push([a, k]); else list.splice(i, 1);
    TCM.setEdges(list); TL.routesDirty = true; tlDraw();
  } });
  const row = el('div', 'btnrow'); body.appendChild(row);
  const s = el('button', 'btn', 'Save routes'); s.type = 'button'; s.addEventListener('click', function () {
    API.request('POST', '/tc_routes?on_conflict=id', { id: 1, edges: TCM.getEdges(), updated_at: new Date().toISOString() }, { Prefer: 'resolution=merge-duplicates,return=minimal' })
      .then(function () { TL.routesDirty = false; tlSay('Routes saved for everybody.'); tlDraw(); }).catch(function (e) { tlSay('Not saved: ' + tlErr(e), 'err'); tlDraw(); });
  }); row.appendChild(s);
  const r = el('button', 'btn ghost', 'Back to the first drawing'); r.type = 'button'; r.addEventListener('click', function () { TCM.edgeList = null; TCM.adj = null; TL.routesDirty = true; tlDraw(); }); row.appendChild(r);
  body.appendChild(el('p', 'muted', TCM.getEdges().length + ' roads' + (TL.routesDirty ? ' (not saved yet)' : '')));
}

function tcCreateCard(box, server, communityId, alliances) {
  const c = el('div', 'card'); box.appendChild(c); c.appendChild(el('strong', '', 'New Tri-Alliance Clash'));
  c.appendChild(el('p', 'muted', 'One per alliance. Players of that alliance register, then you build three balanced teams and the plan on the map.'));
  c.appendChild(el('label', 'lbl', 'Alliance')); const sel = document.createElement('select'); alliances.forEach(function (a) { sel.appendChild(new Option(a.tag || a.name, a.id)); }); c.appendChild(sel);
  c.appendChild(el('label', 'lbl', 'Name')); const nm = document.createElement('input'); nm.type = 'text'; nm.maxLength = 80; nm.value = 'Tri-Alliance Clash ' + new Date().toISOString().slice(0, 10); c.appendChild(nm);
  const msg = el('p', 'msg err'); msg.hidden = true; c.appendChild(msg);
  const b = el('button', 'btn', 'Create Tri-Alliance Clash'); b.type = 'button'; c.appendChild(b);
  b.addEventListener('click', function () {
    const name = nm.value.trim(); if (name.length < 2 || name.length > 80) { msg.textContent = 'The name needs 2 to 80 characters.'; msg.hidden = false; return; }
    b.disabled = true; msg.hidden = true;
    API.request('POST', '/events', { community_id: communityId, alliance_id: sel.value, type: 'triclash', name: name, status: 'draft', settings: { hours: ['12:00', '20:00'] } }, { Prefer: 'return=representation' })
      .then(function (r) { TL = null; location.hash = '#/' + server + '/lead/' + r[0].id; })
      .catch(function (e) { b.disabled = false; msg.textContent = 'Not created: ' + tlErr(e); msg.hidden = false; });
  });
}
