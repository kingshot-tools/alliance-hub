/* leadsw.js - leadership screens for Swordland (English only): Event, Players, Teams, Plan & publish. Rules live in swplan.js. */
let SL = null;
const SW_TELE = ['', '< 5', '5 to 10', '10 to 20', '20 to 30', 'More than 30'];
const SW_TYPES = ['Summit', 'Showdown', 'Not playing'];
function shortPow(n) { return n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'm' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(n || 0); }
function swSay(text, kind) { SL.msg = text ? { text: text, kind: kind || 'ok' } : null; if (text) uiToast(text, kind); }

function renderSwLead(server, ev, app) {
  if (!SL || SL.id !== ev.id) SL = { server: server, id: ev.id, tab: 'week', leg: 1, sel: null, filter: 'all', planView: null, keepLeads: true, dirty: false, msg: null, teamView: (function () { try { return localStorage.getItem('hub_swl_view') === 'one' ? 'one' : 'all'; } catch (e) { return 'all'; } })(), teamPick: 0, cards: (function () { try { return localStorage.getItem('hub_swl_cards') === 'cards'; } catch (e) { return false; } })() };
  return loadSL().then(function () { drawSL(); });
}
function loadSL() {
  const q = encodeURIComponent(SL.id);
  return API.get('/events?select=' + EV_COLS + '&id=eq.' + q).then(function (x) {
    const ev = x[0]; if (!ev) throw new Error('event not found'); SL.ev = ev;
    const pq = '/sw_power?select=id,name_key,power&community_id=eq.' + encodeURIComponent(ev.community_id) + '&alliance_id=' + (ev.alliance_id ? 'eq.' + encodeURIComponent(ev.alliance_id) : 'is.null');
    return Promise.all([
      API.get('/sw_answers?select=id,player_name,name_key,legion,tele,squad,by_leader,src,verified&event_id=eq.' + q + '&order=player_name'), API.get(pq),
      API.get('/sw_state?select=state&event_id=eq.' + q), API.rpc('can_manage', { p_community: ev.community_id, p_alliance: ev.alliance_id })
    ]);
  }).then(function (y) {
    if (!y[3]) throw new Error('not leadership of this server');
    SL.answers = y[0]; SL.power = {}; y[1].forEach(function (r) { SL.power[r.name_key] = Number(r.power); });
    const st = (y[2][0] && y[2][0].state) || {};
    SL.state = { settings: Object.assign({}, st.settings), override: st.override || {}, legions: st.legions || {} };
    SL.dirty = false;
  });
}
function SS() { return SWP.settingsOf(SL.state.settings); }
function LG(i) {
  const L = SL.state.legions, k = String(i);
  if (!L[k]) L[k] = {};
  const g = L[k]; ['teams', 'subs', 'out', 'carts', 'leads'].forEach(function (f) { if (!g[f]) g[f] = []; });
  if (!g.bld) g.bld = { A: {}, B: {} }; if (!g.bld.A) g.bld.A = {}; if (!g.bld.B) g.bld.B = {};
  if (!g.notes) g.notes = { A: {}, B: {} }; if (!g.notes.A) g.notes.A = {}; if (!g.notes.B) g.notes.B = {};
  return g;
}
function typeOfLeg(i) { return ((SL.ev.settings || {}).types || [])[i - 1] || (i === 1 ? 'Summit' : 'Showdown'); }
function hourOfLeg(i) { return ((SL.ev.settings || {}).hours || [])[i - 1] || ''; }
function legPlays(i) { return typeOfLeg(i) !== SWP.OFF; }
function plist(i) {
  return SL.answers.filter(function (a) { return a.legion === i; }).map(function (a) {
    return { key: a.name_key, name: a.player_name, power: SL.power[a.name_key] || 0, tele: a.tele || 0, squad: Number(a.squad) || 0, override: SL.state.override[a.name_key] || '', id: a.id };
  });
}
function byKeyOf(i) { const m = {}; plist(i).forEach(function (p) { m[p.key] = p; }); return m; }
function swDirty() { SL.dirty = true; swBar(); }
function swBar() {
  const b = document.getElementById('swbar'); if (!b) return;
  b.querySelector('.dirty').textContent = SL.dirty ? 'Unsaved changes' : 'Everything is saved'; b.querySelector('.dirty').style.color = SL.dirty ? '' : 'var(--ok)';
  b.querySelector('button').disabled = !SL.dirty;
}
function saveState() {
  return API.request('POST', '/sw_state?on_conflict=event_id', { event_id: SL.id, state: SL.state, updated_at: new Date().toISOString() }, { Prefer: 'resolution=merge-duplicates,return=minimal' })
    .then(function () { SL.dirty = false; swBar(); });
}
function swErr(e) { return e && e.status === 401 ? 'Please log in again.' : (e && e.message) || 'failed'; }

function drawSL() {
  const app = document.getElementById('app'), keepY = window.scrollY; app.textContent = '';
  const back = el('a', 'back', 'Events'); back.href = '#/' + SL.server + '/lead'; app.appendChild(back);
  const head = el('div', 'ev-head'); head.appendChild(el('h1', '', Shell.evLabel(SL.ev))); head.appendChild(el('span', 'chip ' + (SL.ev.status === 'open' || SL.ev.status === 'published' ? 'ok' : ''), SL.ev.status)); app.appendChild(head);
  const tabs = el('div', 'tabs'); app.appendChild(tabs);
  [['week', 'Event'], ['players', 'Players (' + SL.answers.filter(function (a) { return a.legion > 0; }).length + ')'], ['teams', 'Teams'], ['plan', 'Plan & Publish']].forEach(function (x) {
    const b = el('button', 'tab', x[1]); b.type = 'button'; b.setAttribute('aria-selected', String(SL.tab === x[0]));
    b.addEventListener('click', function () { SL.tab = x[0]; SL.sel = null; SL.msg = null; drawSL(); }); tabs.appendChild(b);
  });
  if (SL.msg) { const m = el('p', 'msg ' + SL.msg.kind, SL.msg.text); m.setAttribute('role', 'status'); app.appendChild(m); }
  const body = el('div', 'leadbody'); app.appendChild(body);
  ({ week: swWeekTab, players: swPlayersTab, teams: swTeamsTab, plan: swPlanTab })[SL.tab](body);
  const bar = el('div', 'savebar'); bar.id = 'swbar'; bar.appendChild(el('span', 'dirty', ''));
  const sv = el('button', 'send', 'Save'); sv.type = 'button';
  sv.addEventListener('click', function () { if (SL.tab === 'week') { SL.weekSave(); return; } sv.disabled = true; saveState().then(function () { swSay('Saved.'); drawSL(); }).catch(function (e) { swSay('Not saved: ' + swErr(e), 'err'); drawSL(); }); });
  bar.appendChild(sv); app.appendChild(bar); swBar();
  if (SL.tab === 'week') { bar.querySelector('.dirty').textContent = 'Press Save to keep the event settings'; bar.querySelector('.dirty').style.color = ''; sv.textContent = 'Save event settings'; sv.disabled = false; }
  window.scrollTo(0, keepY);
}

/* ------------------------------------------------------------------ Week */
function swInput(card, label, value, hint) {
  card.appendChild(el('label', 'lbl', label)); if (hint) card.appendChild(el('p', 'hint', hint));
  const i = document.createElement('input'); i.type = 'text'; i.value = value; i.autocomplete = 'off'; card.appendChild(i); return i;
}
function swWeekTab(body) {
  const ev = SL.ev, S = SS(), c = el('div', 'card'); body.appendChild(c);
  c.appendChild(el('strong', '', 'Registration (times are UTC)'));
  const st = regState(ev);
  c.appendChild(el('p', 'status ' + (st === 'open' ? 'ok' : 'warn'), { open: 'Registration is open now.', soon: 'Opens at the time below.', closed: 'Registration is closed.', published: 'Plan is published.' }[st]));
  const nm = swInput(c, 'Name of this event', ev.name);
  c.appendChild(el('label', 'lbl', 'Event date (UTC)')); const dt = document.createElement('input'); dt.type = 'date'; dt.value = (ev.settings || {}).date || ''; c.appendChild(dt);
  c.appendChild(el('label', 'lbl', 'Opens')); const o = document.createElement('input'); o.type = 'datetime-local'; o.value = toLocalUtc(ev.opens_at); c.appendChild(o);
  c.appendChild(el('label', 'lbl', 'Closes')); const cl = document.createElement('input'); cl.type = 'datetime-local'; cl.value = toLocalUtc(ev.closes_at); c.appendChild(cl);

  const lc = el('div', 'card'); body.appendChild(lc); lc.appendChild(el('strong', '', 'Legions'));
  const types = [], hours = [];
  [1, 2].forEach(function (i) {
    lc.appendChild(el('label', 'lbl', 'Legion ' + i));
    const sel = document.createElement('select'); SW_TYPES.forEach(function (x) { const op = document.createElement('option'); op.value = x; op.textContent = x === 'Not playing' ? 'Not playing this week' : 'Swordland ' + x; sel.appendChild(op); });
    sel.value = typeOfLeg(i); lc.appendChild(sel); types.push(sel);
    const h = swInput(lc, 'Hour (UTC) of Legion ' + i, hourOfLeg(i)); h.placeholder = '12:00'; hours.push(h);
  });

  const tc = el('div', 'card'); body.appendChild(tc); tc.appendChild(el('strong', '', 'Teams'));
  const f = {};
  f.teams = swInput(tc, 'Number of teams', S.teams); f.active = swInput(tc, 'Active players per legion', S.active); f.subs = swInput(tc, 'Substitutes per legion', S.subs); f.carts = swInput(tc, 'Players in the cart team', S.carts);
  f.regMin = swInput(tc, 'Minute when the normal buildings open', S.regMin, 'The event clock counts down from 60:00.'); f.topMin = swInput(tc, 'Minute when the top buildings open (Plan A)', S.topMin); f.bMin = swInput(tc, 'Plan B: last minutes for the Swordshrine final rally', S.bMin);
  f.wait = swInput(tc, 'Where waiting teams hold', S.wait);

  const msg = el('p', 'msg err'); msg.hidden = true; body.appendChild(msg);
  function collect() {
    const num = function (k, lo, hi) { const v = Number(String(f[k].value).trim()); if (!isFinite(v) || v < lo || v > hi || Math.floor(v) !== v) throw new Error(k + ': a whole number from ' + lo + ' to ' + hi); return v; };
    const s = SL.state.settings;
    s.teams = num('teams', 1, 12); s.active = num('active', 1, 100); s.subs = num('subs', 0, 100); s.carts = num('carts', 0, 100);
    s.regMin = num('regMin', 1, 60); s.topMin = num('topMin', 1, 60); s.bMin = num('bMin', 1, 60); s.wait = f.wait.value.trim() || SWP.DEFAULTS.wait;
    return Object.assign({}, ev.settings || {}, { types: types.map(function (x) { return x.value; }), hours: hours.map(function (x) { return x.value.trim(); }), date: dt.value || '' });
  }
  function patch(extra, okText) {
    let evSettings; try { evSettings = collect(); } catch (e) { msg.textContent = 'Not saved. ' + e.message; msg.hidden = false; return; }
    const fields = Object.assign({ name: nm.value.trim() || ev.name, opens_at: fromLocalUtc(o.value), closes_at: fromLocalUtc(cl.value), settings: evSettings }, (ev.status === 'draft' && fromLocalUtc(o.value) ? { status: 'open' } : {}), extra || {});
    API.patch('/events?id=eq.' + encodeURIComponent(ev.id), fields).then(function (r) { SL.ev = r[0] || SL.ev; return saveState(); })
      .then(function () { swSay(okText || 'Saved.'); drawSL(); }).catch(function (e) { msg.textContent = 'Not saved: ' + swErr(e); msg.hidden = false; });
  }
  const row = el('div', 'btnrow'); body.appendChild(row);
  const open = el('button', 'btn', 'Open registration now'); open.type = 'button'; open.addEventListener('click', function () { const cz = fromLocalUtc(cl.value); if (cz && new Date(cz) <= new Date()) { msg.textContent = 'Not opened: the closing time above is already in the past. Set a later closing time, or clear it, then try again.'; msg.hidden = false; return; } patch({ status: 'open', opens_at: new Date().toISOString(), closes_at: cz }, 'Registration is open.'); });
  const close = el('button', 'btn', 'Close registration now'); close.type = 'button'; close.addEventListener('click', function () { patch({ status: 'closed' }, 'Registration closed.'); });
  SL.weekSave = function () { patch(); };
  row.appendChild(open); row.appendChild(close);
  const link = location.origin + location.pathname + '#/' + SL.server + '/e/' + ev.id;
  eqCard(body, { ev: ev, server: SL.server, say: swSay });
  const lk = el('div', 'card'); body.appendChild(lk); lk.appendChild(el('strong', '', 'Link for players')); lk.appendChild(el('p', 'linkbox', link));
  const cp = el('button', 'btn', 'Copy link'); cp.type = 'button'; cp.addEventListener('click', function () { try { navigator.clipboard.writeText(link); swSay('Link copied.'); drawSL(); } catch (e) {} }); lk.appendChild(cp);
}

/* ------------------------------------------------------------------ Players */
function swPlayersTab(body) {
  const all = SL.answers.map(function (a) { return a; });
  const miss = all.filter(function (a) { return a.legion > 0 && !SL.power[a.name_key]; }).length;
  const taken = {}; all.forEach(function (a) { taken[a.name_key] = 1; });
  LeadAdd.card(body, SL.ev, taken, function (c) {
    const row = el('div', 'btnrow'); c.appendChild(row);
    const lg = document.createElement('select'); lg.setAttribute('aria-label', 'Legion');
    [[1, 'Legion 1 · ' + typeOfLeg(1)], [2, 'Legion 2 · ' + typeOfLeg(2)], [0, 'Not present']].forEach(function (x) { const op = document.createElement('option'); op.value = String(x[0]); op.textContent = x[1]; lg.appendChild(op); });
    const tl = document.createElement('select'); tl.setAttribute('aria-label', 'Teleports');
    for (let i = 1; i <= 5; i++) { const op = document.createElement('option'); op.value = String(i); op.textContent = 'Teleports ' + SW_TELE[i]; tl.appendChild(op); }
    tl.value = '3'; lg.addEventListener('change', function () { tl.hidden = lg.value === '0'; }); row.appendChild(lg); row.appendChild(tl);
    return function () { return { legion: Number(lg.value), tele: lg.value === '0' ? null : Number(tl.value) }; };
  }, function (name, x) { return API.rpc('sw_leader_add', { p_event: SL.id, p_name: name, p_legion: x.legion, p_tele: x.tele, p_squad: 0 }); }, function (name) {
    return API.get('/sw_answers?select=id,player_name,name_key,legion,tele,squad,by_leader,src,verified&event_id=eq.' + encodeURIComponent(SL.id) + '&order=player_name').then(function (rows) { SL.answers = rows; swSay(name + ' added. Type his power below.'); drawSL(); });
  });
  const top = el('div', 'card'); body.appendChild(top);
  top.appendChild(el('strong', '', all.length + ' answers'));
  top.appendChild(el('p', miss ? 'warnmark' : 'muted', miss ? miss + ' playing player(s) have no power yet. Type it as 12.5m, 800k or 12500000. Power is kept for the next weeks and is never shown to players.' : 'Power is set for everybody. It is kept for the next weeks and is never shown to players.'));
  const chips = el('div', 'chips mini'); top.appendChild(chips);
  [['all', 'All'], ['1', 'Legion 1'], ['2', 'Legion 2'], ['0', 'Not present']].forEach(function (x) {
    const b = el('button', 'chipbtn', x[1]); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(SL.filter === x[0])); b.addEventListener('click', function () { SL.filter = x[0]; drawSL(); }); chips.appendChild(b);
  });
  const list = el('div', 'swgrid'); body.appendChild(list);
  if (!Faces.at[SL.server]) Faces.load(SL.server).then(function () { if (list.isConnected) drawSL(); });
  const rows = all.filter(function (a) { return SL.filter === 'all' || String(a.legion) === SL.filter; });
  if (!rows.length) list.appendChild(el('p', 'muted', all.length ? 'Nobody in this list.' : 'No answers yet.'));
  rows.forEach(function (a) {
    const r = el('div', 'card lrow swcard'); list.appendChild(r);
    const hd = el('div', 'swhead'); r.appendChild(hd); hd.appendChild(Faces.el(SL.server, a.name_key, a.player_name)); hd.appendChild(el('span', 'lname', a.player_name));
    const tags = el('div', 'swtags'); r.appendChild(tags);
    if (a.by_leader) tags.appendChild(el('span', 'chip', 'Added by leadership'));
    tags.appendChild(el('span', 'chip ' + (a.legion ? 'ok' : ''), a.legion ? 'Legion ' + a.legion : 'Not present'));
    eqMark(tags, a, SL.ev, drawSL);
    r.appendChild(el('span', 'muted swinfo', a.legion ? 'Teleports ' + SW_TELE[a.tele] + (Number(a.squad) ? ' · squad ' + shortPow(Number(a.squad)) : '') : ' '));
    const ctl = el('div', 'swctl'); r.appendChild(ctl);
    if (a.legion) {
      const pw = document.createElement('input'); pw.type = 'text'; pw.inputMode = 'decimal'; pw.placeholder = 'Power'; pw.setAttribute('aria-label', 'Power of ' + a.player_name);
      pw.value = SL.power[a.name_key] ? SWP.fmt(SL.power[a.name_key]) : '';
      pw.addEventListener('change', function () { savePower(a, pw); }); ctl.appendChild(pw);
      const ro = document.createElement('select'); ro.setAttribute('aria-label', 'Role of ' + a.player_name);
      [['', 'Auto'], ['active', 'Always active'], ['sub', 'Substitute'], ['out', 'Not selected']].forEach(function (x) { const op = document.createElement('option'); op.value = x[0]; op.textContent = x[1]; ro.appendChild(op); });
      ro.value = SL.state.override[a.name_key] || '';
      ro.addEventListener('change', function () { if (ro.value) SL.state.override[a.name_key] = ro.value; else delete SL.state.override[a.name_key]; swDirty(); }); ctl.appendChild(ro);
    }
    const d = el('button', 'btn small danger', 'Delete'); d.type = 'button';
    d.addEventListener('click', function () {
      uiConfirm('Delete the answer of ' + a.player_name + '? The player can answer again.', () => { API.del('/sw_answers?id=eq.' + encodeURIComponent(a.id)).then(function () {
        SL.answers = SL.answers.filter(function (x) { return x.id !== a.id; });
        [1, 2].forEach(function (i) { const g = LG(i); ['teams'].forEach(function () { g.teams = g.teams.map(function (t) { return t.filter(function (k) { return k !== a.name_key; }); }); }); ['subs', 'out', 'carts', 'leads'].forEach(function (f) { g[f] = g[f].filter(function (k) { return k !== a.name_key; }); }); });
        delete SL.state.override[a.name_key]; swSay(a.player_name + ' deleted. Press Save to keep the teams without this player.'); swDirty(); drawSL();
      }).catch(function (e) { swSay('Not deleted: ' + swErr(e), 'err'); drawSL(); }); }); });
    d.classList.add('swdel'); r.appendChild(d);
  });
}
function savePower(a, input) {
  const v = SWP.parsePower(input.value), ev = SL.ev;
  const done = function () { if (v) SL.power[a.name_key] = v; else delete SL.power[a.name_key]; input.value = v ? SWP.fmt(v) : ''; input.style.borderColor = 'var(--ok)'; };
  const fail = function (e) { input.style.borderColor = 'var(--bad)'; swSay('Power not saved: ' + swErr(e), 'err'); };
  if (!v) { // empty = forget the power
    API.del('/sw_power?community_id=eq.' + encodeURIComponent(ev.community_id) + '&alliance_id=' + (ev.alliance_id ? 'eq.' + encodeURIComponent(ev.alliance_id) : 'is.null') + '&name_key=eq.' + encodeURIComponent(a.name_key)).then(done, fail); return;
  }
  API.request('POST', '/sw_power?on_conflict=community_id,alliance_id,name_key', { community_id: ev.community_id, alliance_id: ev.alliance_id, name_key: a.name_key, player_name: a.player_name, power: v, updated_at: new Date().toISOString() },
    { Prefer: 'resolution=merge-duplicates,return=minimal' }).then(done, fail);
}

/* ------------------------------------------------------------------ Teams */
function legTabs(body) {
  const tabs = el('div', 'tabs'); body.appendChild(tabs);
  [1, 2].forEach(function (i) {
    if (!legPlays(i)) return;
    const b = el('button', 'tab', 'Legion ' + i); b.appendChild(el('small', '', typeOfLeg(i) + (hourOfLeg(i) ? ' · ' + hourOfLeg(i) + ' UTC' : '')));
    b.type = 'button'; b.setAttribute('aria-selected', String(SL.leg === i)); b.addEventListener('click', function () { SL.leg = i; SL.sel = null; drawSL(); }); tabs.appendChild(b);
  });
}
function legionNow(body) {
  if (!legPlays(SL.leg)) SL.leg = legPlays(1) ? 1 : 2;
  if (!legPlays(1) && !legPlays(2)) { body.appendChild(el('p', 'muted', 'Both legions are set to "Not playing". Change it in the Event tab.')); return false; }
  legTabs(body); return true;
}
function swBuild() {
  const i = SL.leg, g = LG(i), S = SS(), pl = plist(i);
  const r = SWP.build(pl, S, SL.keepLeads ? g.leads : []);
  const oldN = g.teams.length;
  g.teams = r.teams; g.subs = r.subs; g.out = r.out; g.carts = r.carts; g.leads = r.leads;
  ['A', 'B'].forEach(function (p) { const nb = {}; Object.keys(g.bld[p]).forEach(function (k) { if (Number(k) < r.teams.length) nb[k] = g.bld[p][k]; }); g.bld[p] = nb; });
  const nn = {}; ['A', 'B'].forEach(function (p) { nn[p] = {}; Object.keys(g.notes[p]).forEach(function (k) { if (k === 'g' || Number(k) < r.teams.length) nn[p][k] = g.notes[p][k]; }); }); g.notes = nn;
  swDirty(); swSay('Teams built' + (oldN ? ' (earlier moves were replaced; buildings and notes of teams that still exist were kept)' : '') + '. Check them, then Save.');
}
function sortKeys(list, byKey) { list.sort(function (a, b) { const x = byKey[a], y = byKey[b]; return (y ? y.power : 0) - (x ? x.power : 0) || String(a).localeCompare(String(b)); }); }
function swPlace(g, key, dest, byKey) {
  const wasTeam = g.teams.some(function (t) { return t.indexOf(key) !== -1; });
  g.teams = g.teams.map(function (t) { return t.filter(function (k) { return k !== key; }); });
  g.subs = g.subs.filter(function (k) { return k !== key; }); g.out = g.out.filter(function (k) { return k !== key; });
  if (dest === 'sub') { g.subs.push(key); sortKeys(g.subs, byKey); } else if (dest === 'out') { g.out.push(key); sortKeys(g.out, byKey); } else { const t = g.teams[Number(dest)]; t.push(key); sortKeys(t, byKey); }
  if (dest === 'sub' || dest === 'out') g.leads = g.leads.filter(function (k) { return k !== key; });
  else if (wasTeam) { /* a lead who moves to another team stays a lead there */ }
}
function toggleIn(list, key) { const i = list.indexOf(key); if (i === -1) list.push(key); else list.splice(i, 1); }

function swTeamsTab(body) {
  if (!legionNow(body)) return;
  const i = SL.leg, g = LG(i), byKey = byKeyOf(i), pl = plist(i), S = SS();
  const top = el('div', 'card'); body.appendChild(top);
  const placed = {}; g.teams.forEach(function (t) { t.forEach(function (k) { placed[k] = true; }); }); g.subs.concat(g.out).forEach(function (k) { placed[k] = true; });
  const unplaced = pl.filter(function (p) { return !placed[p.key]; });
  top.appendChild(el('strong', '', pl.length + ' players answered for Legion ' + i));
  top.appendChild(el('p', 'muted', 'Settings: ' + S.teams + ' teams, ' + S.active + ' active, ' + S.subs + ' substitutes, ' + S.carts + ' in the cart team (change in the Event tab). Power is shown here for leadership only.'));
  const miss = pl.filter(function (p) { return !p.power; }).length;
  if (miss) top.appendChild(el('p', 'warnmark', miss + ' player(s) have no power yet (Players tab). They count as 0 when the teams are built.'));
  const kl = el('label', 'chk'); const kc = document.createElement('input'); kc.type = 'checkbox'; kc.checked = SL.keepLeads; kc.addEventListener('change', function () { SL.keepLeads = kc.checked; }); kl.appendChild(kc); kl.appendChild(el('span', '', 'Keep the rally leads I chose (otherwise the strongest of each team leads)')); top.appendChild(kl);
  const bb = el('button', 'btn', g.teams.length ? 'Build teams again' : 'Build teams'); bb.type = 'button';
  bb.addEventListener('click', function () { if (!pl.length) { swSay('Nobody answered for this legion yet.', 'err'); drawSL(); return; } const go = function () { swBuild(); drawSL(); }; if (g.teams.length) uiConfirm('Build the teams again? Your moves in this legion are replaced.', go); else go(); });
  top.appendChild(bb);
  if (!pl.length) return;

  if (SL.sel && byKey[SL.sel]) {
    const p = byKey[SL.sel], inTeam = g.teams.some(function (t) { return t.indexOf(p.key) !== -1; });
    const mb = el('div', 'card'); body.appendChild(mb); mb.appendChild(el('strong', '', 'Move ' + p.name + ' to:'));
    const row = el('div', 'btnrow'); mb.appendChild(row);
    const mk = function (label, fn, cls) { const b = el('button', 'btn small' + (cls ? ' ' + cls : ''), label); b.type = 'button'; b.addEventListener('click', function () { fn(); swDirty(); SL.sel = null; drawSL(); }); row.appendChild(b); };
    g.teams.forEach(function (t, ti) { mk('Team ' + (ti + 1), function () { swPlace(g, p.key, String(ti), byKey); }); });
    mk('Substitutes', function () { swPlace(g, p.key, 'sub', byKey); }); mk('Not selected', function () { swPlace(g, p.key, 'out', byKey); });
    if (inTeam) mk(g.leads.indexOf(p.key) !== -1 ? 'Remove rally lead' : 'Make rally lead', function () { toggleIn(g.leads, p.key); });
    mk(g.carts.indexOf(p.key) !== -1 ? 'Remove from carts' : 'Add to carts', function () { toggleIn(g.carts, p.key); });
    const cn = el('button', 'btn small', 'Cancel'); cn.type = 'button'; cn.addEventListener('click', function () { SL.sel = null; drawSL(); }); row.appendChild(cn);
  }

  const board = el('div', 'board'); body.appendChild(board);
  function member(p, card) {
    const isLead = g.leads.indexOf(p.key) !== -1 && g.teams.some(function (t) { return t.indexOf(p.key) !== -1; }), isCart = g.carts.indexOf(p.key) !== -1;
    if (SL.cards) {
      const b = el('button', 'tccard pl' + (isLead ? ' lead' : '') + (SL.sel === p.key ? ' sel' : '')); b.type = 'button'; b.appendChild(Faces.el(SL.server, KVR.key(p.name), p.name, true));
      b.appendChild(el('b', '', p.name)); b.appendChild(el('small', '', shortPow(p.power)));
      if (isLead) b.appendChild(el('span', 'tcrib', '★ Lead')); if (isCart) b.appendChild(el('span', 'tcrib cart', '🛒 Cart'));
      b.addEventListener('click', function () { SL.sel = SL.sel === p.key ? null : p.key; drawSL(); }); card.appendChild(b); return;
    }
    const b = el('button', 'pl' + (SL.sel === p.key ? ' sel' : '')); b.type = 'button';
    b.appendChild(el('span', '', p.name)); b.appendChild(el('small', '', shortPow(p.power)));
    if (isLead) b.appendChild(el('small', '', '★'));
    if (isCart) b.appendChild(el('small', '', '🛒'));
    b.addEventListener('click', function () { SL.sel = SL.sel === p.key ? null : p.key; drawSL(); }); card.appendChild(b);
  }
  if (SL.cards && !Faces.at[SL.server]) Faces.load(SL.server).then(function () { if (board.isConnected) drawSL(); });
  const cards = [];
  function cardOf(title, keys, extra) {
    const c = el('div', 'rcard' + (extra ? ' ' + extra : '')); const h = el('div', 'rhead'); h.appendChild(el('strong', '', title));
    const list = keys.map(function (k) { return byKey[k]; }).filter(Boolean);
    h.appendChild(el('span', 'chip', list.length + ' · ' + shortPow(list.reduce(function (a, p) { return a + p.power; }, 0)))); c.appendChild(h);
    const m = el('div', SL.cards ? 'tcgrid tcwide' : 'members col1'); c.appendChild(m); list.forEach(function (p) { member(p, m); }); if (!list.length) m.appendChild(el('span', 'muted', 'empty'));
    cards.push({ title: title, count: list.length, el: c });
  }
  g.teams.forEach(function (t, ti) { cardOf('Team ' + (ti + 1), t); });
  if (g.carts.length) cardOf('Cart team (also in a team)', g.carts, 'reserve');
  cardOf('Substitutes', g.subs, 'reserve'); cardOf('Not selected', g.out, 'reserve');
  if (unplaced.length && g.teams.length) cardOf('Not placed yet (answered after the teams were built)', unplaced.map(function (p) { return p.key; }), 'reserve');
  if (SL.teamView === 'one' && cards.length) {
    if (SL.teamPick == null || SL.teamPick >= cards.length) SL.teamPick = 0;
    const bar = el('div', 'swpick'); board.parentNode.insertBefore(bar, board); board.className = 'board one';
    const sel = document.createElement('select'); sel.className = 'swsel'; sel.setAttribute('aria-label', 'Choose a team');
    cards.forEach(function (c, k) { const o = document.createElement('option'); o.value = String(k); o.textContent = c.title + ' (' + c.count + ')'; sel.appendChild(o); }); sel.value = String(SL.teamPick);
    sel.addEventListener('change', function () { SL.teamPick = Number(sel.value); drawSL(); }); bar.appendChild(sel);
    board.appendChild(cards[SL.teamPick].el);
  } else cards.forEach(function (c) { board.appendChild(c.el); });
  const vs = el('div', 'seg'); vs.style.marginBottom = '12px'; board.parentNode.insertBefore(vs, board.previousSibling && board.previousSibling.className === 'swpick' ? board.previousSibling : board);
  const vs2 = el('div', 'seg'); vs2.style.marginBottom = '12px'; vs.parentNode.insertBefore(vs2, vs.nextSibling); vs.style.display = 'inline-flex'; vs2.style.display = 'inline-flex'; vs2.style.marginInlineStart = '12px';
  [['names', 'Names'], ['cards', 'Player cards']].forEach(function (o) {
    const on = (SL.cards ? 'cards' : 'names') === o[0], bt = el('button', on ? 'on' : '', o[1]); bt.type = 'button'; bt.setAttribute('aria-pressed', String(on));
    bt.addEventListener('click', function () { SL.cards = o[0] === 'cards'; try { localStorage.setItem('hub_swl_cards', o[0]); } catch (e) {} if (SL.cards && !Faces.at[SL.server]) Faces.load(SL.server).then(function () { drawSL(); }); drawSL(); }); vs2.appendChild(bt);
  });
  [['all', 'All teams'], ['one', 'One team at a time']].forEach(function (o) {
    const bt = el('button', (SL.teamView || 'all') === o[0] ? 'on' : '', o[1]); bt.type = 'button'; bt.setAttribute('aria-pressed', String((SL.teamView || 'all') === o[0]));
    bt.addEventListener('click', function () { SL.teamView = o[0]; try { localStorage.setItem('hub_swl_view', o[0]); } catch (e) {} drawSL(); }); vs.appendChild(bt);
  });
}

/* ------------------------------------------------------------------ Plan & publish */
function swPlanTab(body) {
  if (!legionNow(body)) return;
  const i = SL.leg, li = i - 1, g = LG(i), byKey = byKeyOf(i), S = SS();
  if (!g.teams.length) { body.appendChild(el('p', 'msg err', 'Build the teams of this legion first (Teams tab).')); swPublishCard(body); return; }
  const an = SWP.analyse(g, byKey, S, li);
  const view = SL.planView || an.plan;

  const dc = el('div', 'card'); body.appendChild(dc); dc.appendChild(el('strong', '', 'Plan for Legion ' + i + ': Plan ' + an.plan));
  dc.appendChild(el('p', 'muted', an.note));
  dc.appendChild(el('label', 'lbl', 'Opponent power of Legion ' + i)); const op = document.createElement('input'); op.type = 'text'; op.value = S.opp[li] ? SWP.fmt(S.opp[li]) : ''; op.placeholder = 'optional, for example 3.2b or 3200m';
  op.addEventListener('change', function () { const raw = String(op.value).trim().toLowerCase(), m = raw.match(/^([\d.,]+)b$/); const v = m ? Math.round(parseFloat(m[1].replace(',', '.')) * 1e9) : SWP.parsePower(raw); const a = (SL.state.settings.opp || [0, 0]).slice(); a[li] = v; SL.state.settings.opp = a; swDirty(); drawSL(); }); dc.appendChild(op);
  dc.appendChild(el('label', 'lbl', 'Which plan?')); const md = document.createElement('select'); [['Auto', 'Automatic (Plan B when the opponent is strong)'], ['A', 'Always Plan A'], ['B', 'Always Plan B']].forEach(function (x) { const o = document.createElement('option'); o.value = x[0]; o.textContent = x[1]; md.appendChild(o); }); md.value = S.mode;
  md.addEventListener('change', function () { SL.state.settings.mode = md.value; SL.planView = null; swDirty(); drawSL(); }); dc.appendChild(md);
  dc.appendChild(el('label', 'lbl', 'Plan B when opponent power is at least this % of ours')); const th = document.createElement('input'); th.type = 'text'; th.inputMode = 'numeric'; th.value = S.thresh;
  th.addEventListener('change', function () { const v = Number(th.value); if (isFinite(v) && v > 0) { SL.state.settings.thresh = Math.round(v); swDirty(); drawSL(); } }); dc.appendChild(th);

  const chips = el('div', 'chips mini'); body.appendChild(chips);
  ['A', 'B'].forEach(function (p) { const b = el('button', 'chipbtn', 'Edit Plan ' + p + (p === an.plan ? ' (in use)' : '')); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(view === p)); b.addEventListener('click', function () { SL.planView = p; drawSL(); }); chips.appendChild(b); });

  const list = view === 'A' ? SWP.BUILD_A : SWP.BUILD_B.filter(function (b) { return b !== 'Swordshrine'; });
  const bc = el('div', 'card'); body.appendChild(bc); bc.appendChild(el('strong', '', 'Buildings of Plan ' + view + ' (first capture)'));
  if (view === 'B') bc.appendChild(el('p', 'hint', 'In Plan B the Swordshrine is taken at the end by a final rally of the 3 strongest players, so it is not given to a team.'));
  { /* the map: choose a team, then click buildings to give them to it */
    if (SL.paint == null || (SL.paint !== 'none' && SL.paint >= g.teams.length)) SL.paint = 0;
    const own = {}; g.teams.forEach(function (_, ti) { ((g.bld[view][ti]) || []).forEach(function (b) { if (list.indexOf(b) !== -1) own[b] = (own[b] || []).concat([ti]); }); });
    const bar = el('div', 'paint'); bc.appendChild(bar);
    bar.appendChild(el('span', 'muted', 'Click a building on the map to give it to:'));
    g.teams.concat([null]).forEach(function (_, ti) {
      const isNone = ti === g.teams.length, key = isNone ? 'none' : ti;
      const pb = el('button', SL.paint === key ? 'on' : '', isNone ? 'Nobody' : 'Team ' + (ti + 1)); pb.type = 'button'; pb.style.setProperty('--c', isNone ? '#8fa0ba' : SWM.COLORS[ti % SWM.COLORS.length]);
      pb.setAttribute('aria-pressed', String(SL.paint === key));
      pb.addEventListener('click', function () { SL.paint = key; const y = window.scrollY; drawSL(); window.scrollTo(0, y); }); bar.appendChild(pb);
    });
    { const sh = el('label', 'chk'), cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!SL.share; sh.appendChild(cb); sh.appendChild(document.createTextNode(' Share: add the team to a building without taking it from the others (the circle is split in colours)'));
      cb.addEventListener('change', function () { SL.share = cb.checked; }); bc.appendChild(sh); }
    const mo = { buildings: view === 'B' ? SWP.BUILD_B : SWP.BUILD_A, teams: g.teams.map(function (_, ti) { return { label: 'Team ' + (ti + 1), lead: '' }; }), own: own, sel: null, special: view === 'B' ? { 'Swordshrine': 'Final rally' } : {} };
    mo.onClick = function (b) {
      if (list.indexOf(b) === -1) return;
      const had = SL.paint !== 'none' && ((g.bld[view][SL.paint]) || []).indexOf(b) !== -1;
      if (SL.share && SL.paint !== 'none') {
        g.bld[view][SL.paint] = ((g.bld[view][SL.paint]) || []).filter(function (x) { return x !== b; });
        if (!had) g.bld[view][SL.paint].push(b);
      } else {
        g.teams.forEach(function (_, ti) { g.bld[view][ti] = ((g.bld[view][ti]) || []).filter(function (x) { return x !== b; }); });
        if (SL.paint !== 'none') (g.bld[view][SL.paint] = g.bld[view][SL.paint] || []).push(b);
      }
      swDirty(); const y = window.scrollY; drawSL(); window.scrollTo(0, y);
    };
    bc.appendChild(SWM.make(mo).el);
    bc.appendChild(el('p', 'hint', 'The table below does the same with ticks. Tick Share above to let two or more teams go for the same building.'));
  }
  const wrap = el('div', 'gridwrap'); bc.appendChild(wrap);
  const tbl = document.createElement('table'); tbl.className = 'bmatrix'; wrap.appendChild(tbl);
  const hr = tbl.insertRow(); hr.appendChild(el('th', '', 'Team')); list.forEach(function (b) { hr.appendChild(el('th', '', b)); });
  g.teams.forEach(function (t, ti) {
    const r = tbl.insertRow(); r.appendChild(el('th', '', 'Team ' + (ti + 1)));
    list.forEach(function (b) {
      const td = r.insertCell(), cb = document.createElement('input'); cb.type = 'checkbox'; cb.setAttribute('aria-label', 'Team ' + (ti + 1) + ' ' + b);
      cb.checked = ((g.bld[view][ti]) || []).indexOf(b) !== -1;
      cb.addEventListener('change', function () { const l = (g.bld[view][ti] = g.bld[view][ti] || []); if (cb.checked) { if (l.indexOf(b) === -1) l.push(b); } else g.bld[view][ti] = l.filter(function (x) { return x !== b; }); swDirty(); });
      td.appendChild(cb);
    });
  });
  const sg = el('button', 'btn small', 'Suggest an even split'); sg.type = 'button';
  sg.addEventListener('click', function () {
    const has = Object.keys(g.bld[view]).some(function (k) { return (g.bld[view][k] || []).length; });
    const go = function () { const nb = {}; g.teams.forEach(function (_, ti) { nb[ti] = []; }); list.forEach(function (b, bi) { nb[bi % g.teams.length].push(b); }); g.bld[view] = nb; swDirty(); drawSL(); };
    if (has) uiConfirm('Replace the ticks of Plan ' + view + ' with an even split?', go); else go();
  }); const sgw = el('div', 'sg-row'); bc.appendChild(sgw); sgw.appendChild(sg);

  const nc = el('div', 'card'); body.appendChild(nc); nc.appendChild(el('strong', '', 'Notes for players, Plan ' + view + ' (heroes, tips; max ' + SWP.NOTE_MAX + ' characters each)'));
  nc.appendChild(el('p', 'hint', 'Players see these notes. Do not write the word "power": publishing refuses it, to keep power private.'));
  const nts = g.notes[view];
  function noteBox(label, key) {
    nc.appendChild(el('label', 'lbl', label)); const ta = document.createElement('textarea'); ta.rows = 2; ta.maxLength = SWP.NOTE_MAX; ta.value = nts[key] || '';
    ta.addEventListener('input', function () { nts[key] = ta.value; swDirty(); }); nc.appendChild(ta);
  }
  noteBox('General', 'g'); g.teams.forEach(function (_, ti) { noteBox('Team ' + (ti + 1), String(ti)); });

  const ck = el('div', 'card'); body.appendChild(ck); ck.appendChild(el('strong', '', 'Checks (Plan ' + an.plan + ', the plan in use)'));
  if (!an.warn.length) ck.appendChild(el('p', 'msg ok', 'No problems found.')); else an.warn.forEach(function (w) { ck.appendChild(el('p', 'prob warn', '⚠ ' + w)); });
  Share.card(body, swShareItems(an, S, g, i), { title: 'Share summary: Legion ' + i + ', Plan ' + an.plan });
  swPublishCard(body);
}

/* the plan of one legion as short chat messages (see share.js) */
function swShareItems(an, S, g, i) {
  const names = function (l) { return l.map(function (p) { return p.name; }).join(', '); }, notes = (g.notes && g.notes[an.plan]) || {}, it = [];
  const head = 'SWORDLAND L' + i + (hourOfLeg(i) ? ' ' + hourOfLeg(i) + ' UTC' : '') + ' PLAN ' + an.plan;
  const timing = an.isB ? 'Clock counts down from 60:00. Minute ' + S.regMin + ': buildings open. Swordshrine only in the last ' + S.bMin + ' min by the final rally.' : 'Clock counts down from 60:00. Minute ' + S.regMin + ': normal buildings open. Minute ' + S.topMin + ': top buildings open.';
  it.push({ label: 'General', head: head, body: Share.join([timing, 'Each team takes the FIRST capture of its own buildings.', String(notes.g || '').trim() && 'Note: ' + String(notes.g).trim()]) });
  an.teams.forEach(function (t) {
    const note = String(notes[t.idx] || '').trim();
    it.push({ label: t.title, head: t.title.toUpperCase(), body: Share.join(['Buildings: ' + (t.blds.length ? t.blds.join(', ') : 'none') + '.', t.leads.length && 'Rally lead: ' + names(t.leads) + '.', note && 'Note: ' + note, 'Players (' + t.members.length + '): ' + names(t.members) + '.']) });
  });
  if (an.isB && an.trio.length) it.push({ label: 'Final rally', head: 'SWORDSHRINE FINAL RALLY', body: names(an.trio) + ' stay with their team, then in the last ' + S.bMin + ' min rally the Swordshrine together.' });
  if (an.carts.length) it.push({ label: 'Cart team', head: 'CART TEAM', body: 'Collect the point carts when a building is captured. Players: ' + names(an.carts) + '.' });
  if (an.subs.length) it.push({ label: 'Substitutes', head: 'SUBS', body: 'Stay online, you replace absent players: ' + names(an.subs) + '.' });
  return it;
}
function swPublishCard(body) {
  const ev = SL.ev, c = el('div', 'card'); body.appendChild(c);
  c.appendChild(el('strong', '', 'Publish'));
  c.appendChild(el('p', 'muted', ev.status === 'published' ? 'The plan is published. Players can see names, teams, rally leads, buildings, carts, substitutes and notes. Power is never shown. After changes, publish again.' : 'Publishing shows the plan to players with the link below. Power and teleports are never shown.'));
  const row = el('div', 'btnrow'); c.appendChild(row);
  const pb = el('button', 'btn', ev.status === 'published' ? 'Publish again' : 'Publish'); pb.type = 'button';
  pb.addEventListener('click', function () {
    const legs = [1, 2].map(function (i) { return { i: i, show: legPlays(i) && LG(i).teams.length > 0, type: typeOfLeg(i), hour: hourOfLeg(i) ? hourOfLeg(i) + ' UTC' : '', lg: LG(i), byKey: byKeyOf(i) }; });
    if (!legs.some(function (l) { return l.show; })) { swSay('Build the teams first.', 'err'); drawSL(); return; }
    const snap = SWP.snapshot(legs, SS(), ev.name, new Date().toISOString());
    if (/power/i.test(JSON.stringify(snap))) { swSay('A player name or note contains the word "power". Reword it, so that nothing about power can be published by mistake.', 'err'); drawSL(); return; }
    pb.disabled = true;
    saveState().then(function () { return API.rpc('sw_publish', { p_event: ev.id, p_snapshot: snap }); })
      .then(function () { SL.ev.status = 'published'; swSay('Published. Players can open the plan with the link below.'); drawSL(); }).catch(function (e) { swSay('Not published: ' + swErr(e), 'err'); drawSL(); });
  });
  row.appendChild(pb);
  if (ev.status === 'published') {
    const ub = el('button', 'btn danger', 'Unpublish'); ub.type = 'button';
    ub.addEventListener('click', function () { API.rpc('sw_unpublish', { p_event: ev.id }).then(function () { SL.ev.status = 'closed'; swSay('Unpublished. Registration stays closed until you open it in the Event tab.'); drawSL(); }).catch(function (e) { swSay('Failed: ' + swErr(e), 'err'); drawSL(); }); });
    row.appendChild(ub);
  }
  const link = location.origin + location.pathname + '#/' + SL.server + '/p/' + ev.id;
  c.appendChild(el('p', 'linkbox', link));
  const cp = el('button', 'btn small', 'Copy plan link'); cp.type = 'button'; cp.addEventListener('click', function () { try { navigator.clipboard.writeText(link); swSay('Link copied.'); drawSL(); } catch (e) {} }); c.appendChild(cp);

  const nw = el('div', 'card'); body.appendChild(nw); nw.appendChild(el('strong', '', 'Next event'));
  nw.appendChild(el('p', 'muted', 'Creates the next Swordland event. You choose its date and the type of each legion (Showdown is normal, Summit is the special one). Hours and team settings are copied. Players\' power is kept. Answers, teams, roles and opponent power start empty. This event stays as an archive.'));
  const f = swEventForm(nw, { types: (ev.settings || {}).types, hours: (ev.settings || {}).hours }, null);
  const msg = el('p', 'msg err'); msg.hidden = true; nw.appendChild(msg);
  const nb = el('button', 'btn', 'Create new event'); nb.type = 'button'; nw.appendChild(nb);
  nb.addEventListener('click', function () {
    const v = f.get(); if (v.error) { msg.textContent = v.error; msg.hidden = false; return; }
    nb.disabled = true; msg.hidden = true;
    swCreateEvent(SL.server, ev.community_id, ev.alliance_id, v, Object.assign({}, SL.state.settings, { opp: [0, 0], mode: 'Auto' })).catch(function (e) { nb.disabled = false; msg.textContent = 'Could not create the event: ' + swErr(e); msg.hidden = false; });
  });
}
/* the form to create an event: date, type of each legion, name (suggested from them). alliances = list for the leadership home, null when the alliance is known. */
function swEventForm(card, d, alliances) {
  let sel = null;
  if (alliances) { card.appendChild(el('label', 'lbl', 'Alliance')); sel = document.createElement('select'); alliances.forEach(function (a) { const o = document.createElement('option'); o.value = a.id; o.textContent = a.tag; sel.appendChild(o); }); card.appendChild(sel); }
  card.appendChild(el('label', 'lbl', 'Event date (UTC)')); const dt = document.createElement('input'); dt.type = 'date'; card.appendChild(dt);
  const ty = [], hs = [], hrs = (d.hours && d.hours.length ? d.hours : ['12:00', '20:00']);
  [1, 2].forEach(function (i) {
    card.appendChild(el('label', 'lbl', 'Legion ' + i)); const s = document.createElement('select');
    [['Showdown', 'Swordland Showdown (normal)'], ['Summit', 'Swordland Summit (special)'], ['Not playing', 'Not playing']].forEach(function (x) { const o = document.createElement('option'); o.value = x[0]; o.textContent = x[1]; s.appendChild(o); });
    s.value = (d.types && d.types[i - 1]) || 'Showdown'; card.appendChild(s); ty.push(s);
    const h = document.createElement('input'); h.type = 'text'; h.value = hrs[i - 1] || ''; h.placeholder = 'Hour UTC, for example 12:00'; h.setAttribute('aria-label', 'Hour of Legion ' + i); card.appendChild(h); hs.push(h);
  });
  card.appendChild(el('label', 'lbl', 'Name')); const nm = document.createElement('input'); nm.type = 'text'; card.appendChild(nm);
  let edited = false; nm.addEventListener('input', function () { edited = true; });
  function suggest() {
    if (edited) return; const t0 = ty[0].value, t1 = ty[1].value, kinds = [t0, t1].filter(function (x) { return x !== 'Not playing'; });
    const kind = kinds.length && kinds.every(function (x) { return x === kinds[0]; }) ? ' ' + kinds[0] : '';
    nm.value = 'Swordland' + kind + (dt.value ? ' ' + dt.value : '');
  }
  dt.addEventListener('input', suggest); ty.forEach(function (s) { s.addEventListener('change', suggest); }); suggest();
  return { get: function () {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dt.value)) return { error: 'Choose the date of the event.' };
    const name = nm.value.trim(); if (name.length < 2 || name.length > 80) return { error: 'The name needs 2 to 80 characters.' };
    if (ty[0].value === 'Not playing' && ty[1].value === 'Not playing') return { error: 'At least one legion has to play.' };
    return { name: name, date: dt.value, types: ty.map(function (x) { return x.value; }), hours: hs.map(function (x) { return x.value.trim(); }), alliance: sel ? sel.value || null : null };
  } };
}
function swCreateEvent(server, communityId, allianceId, v, stateSettings) {
  return API.request('POST', '/events', { community_id: communityId, alliance_id: v.alliance || allianceId || null, type: 'swordland', name: v.name, status: 'draft', settings: { types: v.types, hours: v.hours, date: v.date } }, { Prefer: 'return=representation' })
    .then(function (r) { const id = r[0].id; return API.request('POST', '/sw_state', { event_id: id, state: { settings: stateSettings || {}, override: {}, legions: {} } }, { Prefer: 'return=minimal' }).then(function () { return id; }); })
    .then(function (id) { SL = null; location.hash = '#/' + server + '/lead/' + id; });
}
/* a new event from the leadership list (first event, or another alliance) */
function swCreateCard(box, server, communityId, alliances) {
  const c = el('div', 'card'); box.appendChild(c); c.appendChild(el('strong', '', 'New Swordland event'));
  const f = swEventForm(c, {}, alliances);
  const msg = el('p', 'msg err'); msg.hidden = true; c.appendChild(msg);
  const b = el('button', 'btn', 'Create event'); b.type = 'button'; c.appendChild(b);
  b.addEventListener('click', function () {
    const v = f.get(); if (v.error) { msg.textContent = v.error; msg.hidden = false; return; }
    b.disabled = true; msg.hidden = true;
    swCreateEvent(server, communityId, null, v, {}).catch(function (e) { b.disabled = false; msg.textContent = 'Not created: ' + swErr(e); msg.hidden = false; });
  });
}
