/* leadkvk.js - leadership screens for KvK (English only): Registration (dates), Players, Rallies (who leads), Teams (automatic + hand moves, publish), Attendance.
 * The rules that build the teams live in kvkrules.js. */
let KL = null;
function klAvailTxt(a) { return !a ? 'all the time' : a + (a === 1 ? ' hour' : ' hours') + ' from the start'; }
const KL_TABS = [['reg', 'Registration'], ['pl', 'Players'], ['ral', 'Rallies'], ['team', 'Teams'], ['map', 'Teleport map'], ['opp', 'Opponent'], ['post', 'Poster'], ['att', 'Attendance']];
function klSay(text, kind) { KL.msg = text ? { text: text, kind: kind || 'ok' } : null; if (text) uiToast(text, kind); }
function klErr(e) { return e && e.status === 401 ? 'Please log in again.' : (e && e.message) || 'failed'; }
function klId() { return 'r' + Math.random().toString(36).slice(2, 8); }
function upTxt(u) {
  const k = Object.keys(u || {}); if (!k.length) return '';
  return 'Upgrading: ' + k.map(function (x) { return x.charAt(0).toUpperCase() + x.slice(1) + ' → ' + tgTxt(u[x].tg) + ' T' + ROMAN[u[x].tier - 1]; }).join(', ');
}

function renderKvkLead(server, ev, app) {
  if (!KL || KL.id !== ev.id) KL = { server: server, id: ev.id, tab: 'reg', dirty: false, msg: null, filter: '', att: {}, attDel: {}, hour: 1 };
  return klLoad().then(function () { klDraw(); });
}
function klLoad() {
  const q = encodeURIComponent(KL.id);
  return API.get('/events?select=' + EV_COLS + '&id=eq.' + q).then(function (x) {
    const ev = x[0]; if (!ev) throw new Error('event not found'); KL.ev = ev;
    return Promise.all([
      API.get('/kv_regs?select=id,player_name,name_key,prev_name,alliance_id,troops,upgrade,avail,created_at,src,verified&event_id=eq.' + q + '&order=player_name'),
      API.get('/kv_state?select=state&event_id=eq.' + q), API.get('/kv_attendance?select=name_key,player_name,present&event_id=eq.' + q),
      API.rpc('kv_history', { p_community: ev.community_id }), API.rpc('kv_aliases', { p_community: ev.community_id }),
      API.get('/alliances?select=id,tag&community_id=eq.' + encodeURIComponent(ev.community_id)), API.rpc('is_leader', { p_community: ev.community_id }),
      API.get('/kv_published?select=published_at&event_id=eq.' + q),
      API.get('/kv_map?select=zone,cells,groups,stats,kingdom&event_id=eq.' + q), API.get('/kv_opponents?select=id,name,alliance,threat,vals,note,img,created_at&event_id=eq.' + q + '&order=created_at.desc')
    ]);
  }).then(function (y) {
    if (!y[6]) throw new Error('not leadership of this server');
    const allies = {}; y[5].forEach(function (a) { allies[a.id] = a.tag; });
    KL.regs = y[0].map(function (r) {
      return { key: r.name_key, name: r.player_name, prev: r.prev_name || '', ally: allies[r.alliance_id] || '', troops: r.troops, upgrade: r.upgrade || {}, avail: r.avail || 0, at: Date.parse(r.created_at) || 0, id: r.id, quick: r.src === 'quick', verified: r.verified !== false, aid: r.alliance_id };
    });
    const st = (y[1][0] && y[1][0].state) || {};
    KL.state = { rallies: st.rallies || [], overrides: st.overrides || {} };
    KL.att = {}; (y[2] || []).forEach(function (a) { KL.att[a.name_key] = !!a.present; }); KL.attDel = {};
    KL.rows = (y[3] || []).map(function (r) { return { key: r.name_key, name: r.player_name, present: !!r.present, event: r.event_id }; });
    KL.alias = KVR.aliasMap((y[4] || []).map(function (r) { return { key: r.name_key, prev: r.prev_name }; }));
    KL.published = !!y[7][0]; KL.dirty = false;
    KL.opps = y[9] || []; kvmLoadMap(y[8][0]); KL.allies = y[5];
    return Promise.all([API.rpc('kq_settings_get', { p_event: KL.id }).catch(function () { return null; }), API.rpc('kq_pending', { p_event: KL.id }).catch(function () { return []; })]).then(function (z) { KL.kq = z[0]; KL.kqPending = z[1] || []; });
  });
}
function klHist(includeThis) { return KVR.history(KL.rows.filter(function (r) { return includeThis || r.event !== KL.id; }), KL.alias); }
function klPlan() { return KVR.plan(KL.regs, { rallies: KL.state.rallies, overrides: KL.state.overrides }, { history: klHist(false) }); }
function klDirty() { KL.dirty = true; klBar(); }
function klBar() {
  const b = document.getElementById('klbar'); if (!b) return;
  b.querySelector('.dirty').textContent = KL.dirty ? 'Unsaved changes' : 'Everything is saved'; b.querySelector('.dirty').style.color = KL.dirty ? '' : 'var(--ok)'; b.querySelector('button').disabled = !KL.dirty;
}
function klSave() {
  return API.request('POST', '/kv_state?on_conflict=event_id', { event_id: KL.id, state: KL.state, updated_at: new Date().toISOString() }, { Prefer: 'resolution=merge-duplicates,return=minimal' })
    .then(function () { KL.dirty = false; klBar(); });
}
function klSaveBar(parent) {
  const b = el('div', 'card savebar'); b.id = 'klbar'; parent.appendChild(b);
  b.appendChild(el('span', 'dirty', '')); const s = el('button', 'btn', 'Save'); s.type = 'button'; b.appendChild(s);
  s.addEventListener('click', function () { klSave().then(function () { klSay('Saved.'); klDraw(); }).catch(function (e) { klSay('Not saved: ' + klErr(e), 'err'); klDraw(); }); });
  klBar();
}

/* the rallies of every hour as short chat messages (see share.js). Troops are never included. */
function klShareItems(plan) {
  const it = [], list = KL.state.rallies;
  KVR.HOURS.forEach(function (h) {
    const d = plan.hours[h], g = 'Hour ' + h, active = d.rallies.filter(function (r) { return r.leader || r.members.length; });
    active.forEach(function (r) {
      const nm = klRallyName(r, list), mem = r.members.map(function (m) { return m.name; });
      it.push({ label: nm, group: g, head: 'KVK H' + h + ' ' + nm.toUpperCase(), body: Share.join([r.leader && 'Rally lead: ' + r.leader + '.', mem.length ? 'Players (' + mem.length + '): ' + mem.join(', ') + '.' : 'No players yet.']) });
    });
    if (!active.length) it.push({ label: 'Nothing planned', group: g, text: 'KVK H' + h + ': nothing planned.' });
  });
  return it;
}
function klRallyName(r, list) {
  if (r.kind === 'castle') { let n = 0; list.filter(function (x) { return x.kind === 'castle'; }).forEach(function (x, i) { if (x.id === r.id) n = i; }); return 'Castle ' + (n + 1); }
  return 'Turret ' + (r.turret || '?');
}

function klDraw() {
  const app = document.getElementById('app'), keepY = window.scrollY; app.textContent = ''; app.classList.add('wide');
  const back = el('a', 'back', 'Events'); back.href = '#/' + KL.server + '/lead'; app.appendChild(back);
  const head = el('div', 'ev-head'); head.appendChild(el('h1', '', Shell.evLabel(KL.ev))); head.appendChild(el('span', 'chip ' + (KL.ev.status === 'open' || KL.ev.status === 'published' ? 'ok' : ''), KL.ev.status)); app.appendChild(head);
  const tabs = el('div', 'tabs'); app.appendChild(tabs);
  KL_TABS.forEach(function (x) {
    const b = el('button', 'tab', x[1] + (x[0] === 'pl' ? ' (' + KL.regs.length + ')' : '')); b.type = 'button'; b.setAttribute('aria-selected', String(KL.tab === x[0]));
    b.addEventListener('click', function () { KL.tab = x[0]; KL.msg = null; klDraw(); }); tabs.appendChild(b);
  });
  if (KL.msg) { const m = el('p', 'msg ' + KL.msg.kind, KL.msg.text); m.setAttribute('role', 'status'); app.appendChild(m); }
  const body = el('div', 'leadbody'); app.appendChild(body);
  ({ reg: klRegTab, pl: klPlayersTab, ral: klRalliesTab, team: klTeamsTab, map: klMapTab, opp: klOppTab, post: klPosterTab, att: klAttTab }[KL.tab])(body);
  window.scrollTo(0, keepY);
}

/* ---- tab: registration dates */
function klRegTab(body) {
  const ev = KL.ev, c = el('div', 'card'); body.appendChild(c);
  c.appendChild(el('strong', '', 'Registration (times are UTC)'));
  const st = regState(ev);
  c.appendChild(el('p', 'status ' + (st === 'open' ? 'ok' : 'warn'), { open: 'Registration is open now.', soon: 'Opens at the time below.', closed: 'Registration is closed.', published: 'Teams are published, registration is closed.' }[st]));
  c.appendChild(el('p', 'hint', 'Players of this server (confirmed players and leadership) register between these two times. Registration is also closed while the status is not "open".'));
  c.appendChild(el('label', 'lbl', 'Opens')); const o = document.createElement('input'); o.type = 'datetime-local'; o.value = toLocalUtc(ev.opens_at); c.appendChild(o);
  c.appendChild(el('label', 'lbl', 'Closes')); const cl = document.createElement('input'); cl.type = 'datetime-local'; cl.value = toLocalUtc(ev.closes_at); c.appendChild(cl);
  c.appendChild(el('label', 'lbl', 'Players per rally (suggested when you add a rally)')); const sz = document.createElement('input'); sz.type = 'text'; sz.inputMode = 'numeric'; sz.value = String(klDefCap()); c.appendChild(sz);
  function settings() { const s = Object.assign({}, ev.settings || {}); const n = Number(sz.value); s.rally_size = n >= 1 && n <= 200 ? Math.floor(n) : 8; return s; }
  function patch(fields, okText) {
    API.patch('/events?id=eq.' + encodeURIComponent(ev.id), fields).then(function (r) { KL.ev = r[0] || KL.ev; klSay(okText); klDraw(); }).catch(function (e) { klSay('Not saved: ' + klErr(e), 'err'); klDraw(); });
  }
  const row = el('div', 'btnrow'); c.appendChild(row);
  const open = el('button', 'btn', 'Open registration now'); open.type = 'button';
  open.addEventListener('click', function () { patch({ status: 'open', opens_at: new Date().toISOString(), closes_at: fromLocalUtc(cl.value), settings: settings() }, 'Registration is open.'); });
  const close = el('button', 'btn', 'Close registration now'); close.type = 'button';
  close.addEventListener('click', function () { patch({ status: 'closed' }, 'Registration closed.'); });
  const save = el('button', 'btn', 'Save dates and settings'); save.type = 'button';
  save.addEventListener('click', function () {
    const a = fromLocalUtc(o.value), b = fromLocalUtc(cl.value);
    if (a && b && b <= a) { klSay('The closing time must be after the opening time.', 'err'); return klDraw(); }
    patch(Object.assign({ opens_at: a, closes_at: b, settings: settings() }, (ev.status === 'draft' && a ? { status: 'open' } : {})), a && ev.status === 'draft' ? 'Saved. Registration opens at the time you set.' : 'Saved.');
  });
  row.appendChild(open); row.appendChild(close); row.appendChild(save);
  klQuickCard(body);
  const n = el('div', 'card'); body.appendChild(n);
  n.appendChild(el('strong', '', KL.regs.length + ' registered'));
  n.appendChild(el('p', 'muted', 'Next: choose the rally leaders in "Rallies", then check the automatic teams in "Teams".'));
}
function klDefCap() { const n = Number((KL.ev.settings || {}).rally_size); return n >= 1 && n <= 200 ? n : 8; }

/* ---- tab: players */
/* the optional quick form: a link without accounts. Leadership chooses the alliances. */
function klQuickCard(body) {
  const c = el('div', 'card'); body.appendChild(c); c.appendChild(el('strong', '', 'Quick form (optional)'));
  const q = KL.kq;
  if (!q) { c.appendChild(el('p', 'hint', 'Not available yet: the database update (migration 034) has not been run.')); return; }
  c.appendChild(el('p', 'hint', 'A link players open without an account to send their name, alliance, troops and availability. New names wait in the Players tab as "not verified" until you confirm them. A name that is already registered is never changed directly: the new answers wait for you to accept them.'));
  const picked = {}; (q.alliances || []).forEach(function (id) { picked[id] = true; });
  c.appendChild(el('label', 'lbl', 'Alliances shown in the form'));
  const row = el('div', 'chips'); c.appendChild(row);
  (KL.allies || []).forEach(function (a) { row.appendChild(swChip(a.tag, !!picked[a.id], function () { picked[a.id] = !picked[a.id]; klDraw(); })); });
  function save(on, newTok) {
    const ids = Object.keys(picked).filter(function (k) { return picked[k]; });
    API.rpc('kq_settings_save', { p_event: KL.id, p_enabled: on, p_alliances: ids, p_new_token: !!newTok }).then(function (r) {
      if (r && r.ok === false) { klSay(r.error === 'no_alliance' ? 'Choose at least one alliance.' : 'Not saved.', 'err'); return klDraw(); }
      KL.kq = r; klSay(on ? 'Quick form is on.' : 'Quick form is off.'); klDraw();
    }).catch(function (e) { klSay('Not saved: ' + klErr(e), 'err'); klDraw(); });
  }
  const br = el('div', 'btnrow'); c.appendChild(br);
  const on = el('button', 'btn', q.enabled ? 'Save alliances' : 'Turn the quick form on'); on.type = 'button'; on.addEventListener('click', function () { save(true, false); }); br.appendChild(on);
  if (q.enabled) {
    const off = el('button', 'btn ghost', 'Turn off'); off.type = 'button'; off.addEventListener('click', function () { save(false, false); }); br.appendChild(off);
    const link = location.origin + location.pathname + '#/kq/' + KL.server + '/' + q.token;
    c.appendChild(el('label', 'lbl', 'Link for the players (server ' + KL.server + ')'));
    const li = document.createElement('input'); li.type = 'text'; li.readOnly = true; li.value = link; li.setAttribute('aria-label', 'Quick form link'); li.addEventListener('focus', function () { li.select(); }); c.appendChild(li);
    const b2 = el('div', 'btnrow'); c.appendChild(b2);
    const cp = el('button', 'btn', 'Copy link'); cp.type = 'button';
    cp.addEventListener('click', function () { (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(function () { klSay('Link copied.'); }, function () { li.select(); klSay('Select the link and copy it.'); }); }); b2.appendChild(cp);
    const nw = el('button', 'btn ghost', 'Replace the link'); nw.type = 'button';
    nw.addEventListener('click', function () { uiConfirm('Replace the link? The old link stops working at once. Answers already sent stay.', function () { save(true, true); }); }); b2.appendChild(nw);
  }
}
/* answers sent through the quick form for a name that is already registered */
function klPendingCard(body) {
  if (!KL.kqPending || !KL.kqPending.length) return;
  const c = el('div', 'card'); body.appendChild(c); c.appendChild(el('strong', '', KL.kqPending.length + ' proposed change(s) from the quick form'));
  c.appendChild(el('p', 'hint', 'These names are already registered. Accepting replaces their answers; ignoring keeps what they have.'));
  const tag = function (id) { const a = (KL.allies || []).filter(function (x) { return x.id === id; })[0]; return a ? a.tag : '?'; };
  KL.kqPending.forEach(function (p) {
    const r = el('div', 'card prow'); c.appendChild(r); r.appendChild(el('strong', '', p.player_name + ' · ' + tag(p.alliance_id)));
    r.appendChild(el('p', 'muted', 'Now: ' + troopsTxt(p.cur_troops || {}) + ' · plays ' + klAvailTxt(p.cur_avail || 0)));
    r.appendChild(el('p', 'muted', 'New: ' + troopsTxt(p.troops) + ' · plays ' + klAvailTxt(p.avail || 0)));
    const br = el('div', 'btnrow'); r.appendChild(br);
    function decide(ok) { API.rpc('kq_decide', { p_change: p.id, p_accept: ok }).then(function () { return klLoad(); }).then(function () { klSay(ok ? 'Accepted.' : 'Ignored.'); klDraw(); }).catch(function (e) { klSay('Failed: ' + klErr(e), 'err'); klDraw(); }); }
    const a = el('button', 'btn small', 'Accept'); a.type = 'button'; a.addEventListener('click', function () { decide(true); }); br.appendChild(a);
    const i = el('button', 'btn small ghost', 'Ignore'); i.type = 'button'; i.addEventListener('click', function () { decide(false); }); br.appendChild(i);
  });
}
function klPlayersTab(body) {
  klPendingCard(body);
  const f = document.createElement('input'); f.type = 'text'; f.placeholder = 'Search name…'; f.value = KL.filter; f.setAttribute('aria-label', 'Search'); body.appendChild(f);
  const list = el('div', 'plist'); body.appendChild(list);
  function fill() {
    list.textContent = ''; const q = KL.filter.toLowerCase(); let n = 0;
    KL.regs.forEach(function (p) {
      if (q && p.name.toLowerCase().indexOf(q) === -1 && p.prev.toLowerCase().indexOf(q) === -1) return; n++;
      const g = KVR.castleGroup(p), c = el('div', 'card prow'), top = el('div', 'ev-head');
      top.appendChild(el('strong', '', p.name + (p.ally ? ' · ' + p.ally : ''))); const ch = el('span', 'chip ' + (g === 1 ? 'ok' : g ? '' : 'warn'), g ? 'G' + g : 'Turrets'); ch.title = KVR.TIER_LABEL[g]; top.appendChild(ch); c.appendChild(top);
      if (p.quick) {
        const qc = el('span', 'chip ' + (p.verified ? '' : 'warn'), p.verified ? 'Quick form' : 'Quick form · not verified'); top.appendChild(qc);
      }
      if (p.prev) c.appendChild(el('p', 'muted', 'Before: ' + p.prev));
      c.appendChild(el('p', 'muted', troopsTxt(p.troops)));
      c.appendChild(el('p', 'muted', 'Plays ' + klAvailTxt(p.avail) + (p.avail ? ' · Castle only if it is not full' : '')));
      if (upTxt(p.upgrade)) c.appendChild(el('p', 'muted', upTxt(p.upgrade)));
      c.appendChild(el('p', 'hint', KVR.TIER_LABEL[g]));
      if (p.quick && !p.verified) {
        const v = el('button', 'btn small', 'Confirm name'); v.type = 'button';
        v.addEventListener('click', function () { API.patch('/kv_regs?id=eq.' + encodeURIComponent(p.id), { verified: true }).then(function () { p.verified = true; klSay(p.name + ' confirmed.'); klDraw(); }).catch(function (e) { klSay('Not saved: ' + klErr(e), 'err'); klDraw(); }); });
        c.appendChild(v);
      }
      const d = el('button', 'btn small danger', 'Delete'); d.type = 'button';
      d.addEventListener('click', function () {
        uiConfirm('Delete the registration of ' + p.name + '? The player can register again while registration is open.', () => { API.del('/kv_regs?id=eq.' + encodeURIComponent(p.id)).then(function () {
          KL.regs = KL.regs.filter(function (x) { return x.id !== p.id; }); delete KL.state.overrides[p.key]; klSay(p.name + ' deleted.'); klDraw();
        }).catch(function (e) { klSay('Not deleted: ' + klErr(e), 'err'); klDraw(); }); }); });
      c.appendChild(d); list.appendChild(c);
    });
    if (!n) list.appendChild(el('p', 'muted', KL.regs.length ? 'Nobody matches.' : 'Nobody registered yet.'));
  }
  f.addEventListener('input', function () { KL.filter = f.value; fill(); }); fill();
}

/* ---- tab: rallies (who leads, how many) */
function klRalliesTab(body) {
  const dl = document.createElement('datalist'); dl.id = 'kvnames'; KL.regs.forEach(function (r) { const o = document.createElement('option'); o.value = r.name; dl.appendChild(o); }); body.appendChild(dl);
  const intro = el('div', 'card'); body.appendChild(intro);
  intro.appendChild(el('strong', '', 'Who leads the rallies'));
  intro.appendChild(el('p', 'muted', 'Choose the leader of each rally (a registered player, or type any name) and how many players can join it. The Castle rallies take players in the order of the rules; the turret rallies take everybody who is left.'));
  const rules = el('ol', 'kvrules'); KVR.TIER_LABEL.slice(1).forEach(function (x) { rules.appendChild(el('li', '', x)); }); intro.appendChild(rules);
  { const mc = el('div', 'card'); body.appendChild(mc);
    mc.appendChild(el('p', 'muted', 'Click a building on the map to add a rally there. A building can have as many rallies as you want. Use the lists below to set the leader and size, or to remove a rally.'));
    const mo = { sel: null, rallies: KL.state.rallies.map(function (r) { return { id: r.id, kind: r.kind, turret: r.turret, leader: r.leader || '?', count: null }; }) };
    mo.onBuilding = function (k) { KL.state.rallies.push({ id: klId(), kind: k === 'castle' ? 'castle' : 'turret', turret: k === 'castle' ? null : k, leader: '', cap: klDefCap() }); klDirty(); const y = window.scrollY; klDraw(); window.scrollTo(0, y); };
    mc.appendChild(KVM.make(mo).el); }
  const cols = el('div', 'kvcols'); body.appendChild(cols);
  function section(title, kind, turret) {
    const c = el('div', 'card'); cols.appendChild(c); c.appendChild(el('strong', '', title));
    KL.state.rallies.filter(function (r) { return r.kind === kind && (kind === 'castle' || r.turret === turret); }).forEach(function (r) {
      const row = el('div', 'kvrow'); c.appendChild(row);
      const l = document.createElement('input'); l.type = 'text'; l.setAttribute('list', 'kvnames'); l.value = r.leader || ''; l.placeholder = 'Leader name'; l.maxLength = 30; l.setAttribute('aria-label', 'Leader');
      l.addEventListener('input', function () { r.leader = l.value.trim(); klDirty(); }); row.appendChild(l);
      const n = document.createElement('input'); n.type = 'number'; n.min = '0'; n.max = '200'; n.value = String(r.cap); n.setAttribute('aria-label', 'Players in this rally'); n.className = 'kvcap';
      n.addEventListener('input', function () { r.cap = Math.max(0, Math.min(200, Math.floor(Number(n.value) || 0))); klDirty(); }); row.appendChild(n);
      const d = el('button', 'btn small danger', 'Remove'); d.type = 'button';
      d.addEventListener('click', function () {
        KL.state.rallies = KL.state.rallies.filter(function (x) { return x !== r; });
        Object.keys(KL.state.overrides).forEach(function (k) { if (KL.state.overrides[k] === r.id) delete KL.state.overrides[k]; }); klDirty(); klDraw();
      }); row.appendChild(d);
    });
    const a = el('button', 'btn small ghost', 'Add a rally'); a.type = 'button';
    a.addEventListener('click', function () { KL.state.rallies.push({ id: klId(), kind: kind, turret: kind === 'turret' ? turret : null, leader: '', cap: klDefCap() }); klDirty(); klDraw(); }); c.appendChild(a);
  }
  section('Castle rallies', 'castle', null);
  KVR.TURRETS.forEach(function (t0) { section('Turret ' + t0, 'turret', t0); });
  klSaveBar(body);
}

/* ---- tab: teams */
function klGroupChip(g, pinned) {
  const c = el('span', 'kvg g' + g, g ? 'G' + g : '–'); c.title = KVR.TIER_LABEL[g]; if (pinned) c.appendChild(el('span', 'pin', ' ✎')); return c;
}
function klTeamsTab(body) {
  const list = KL.state.rallies;
  if (!list.length) { const c = el('div', 'card'); body.appendChild(c); c.appendChild(el('p', 'muted', 'Add the rallies first (tab "Rallies").')); return; }
  const plan = klPlan(), cur = plan.hours[KL.hour];
  const info = el('div', 'card'); body.appendChild(info);
  const hrs = el('div', 'chips'); hrs.setAttribute('role', 'radiogroup'); info.appendChild(hrs);
  KVR.HOURS.forEach(function (h) { hrs.appendChild(swChip('Hour ' + h, KL.hour === h, function () { KL.hour = h; klDraw(); })); });
  info.appendChild(el('strong', '', 'Hour ' + KL.hour + ': ' + KL.regs.filter(function (r) { return KVR.availIn(r, KL.hour); }).length + ' available · ' + cur.rallies.reduce(function (s, r) { return s + r.members.length; }, 0) + ' in rallies · ' + cur.bench.length + ' waiting'));
  const lg = el('p', 'hint', 'Castle: players who can play all the time first; if it is still not full, part-time players who fit the groups fill it for the hours they can play. The others go to the turrets. G1 full TG8 T11 · G2 upgrading to full · G3 two types T11 · G4 one type T11 · G5 T10 · – none (turrets). ✎ = moved by hand.'); info.appendChild(lg);
  plan.warnings.forEach(function (w) { info.appendChild(el('p', 'warnmark', w)); });
  const moves = Object.keys(KL.state.overrides).length;
  if (moves) {
    const r = el('button', 'btn small ghost', 'Undo all hand moves (' + moves + ')'); r.type = 'button';
    r.addEventListener('click', function () { uiConfirm('Go back to the automatic teams?', () => { KL.state.overrides = {}; klDirty(); klDraw(); }); }); info.appendChild(r);
  }
  { const mc = el('div', 'card'); body.appendChild(mc);
    const mo = { sel: null, rallies: cur.rallies.map(function (r) { return { id: r.id, kind: r.kind, turret: r.turret, leader: r.leader || '?', count: r.members.length }; }) };
    mo.onRally = function (r) { const t0 = document.getElementById('kvr-' + r.id); if (t0) { t0.scrollIntoView({ behavior: 'smooth', block: 'center' }); t0.classList.add('pick'); setTimeout(function () { t0.classList.remove('pick'); }, 1600); } };
    mc.appendChild(KVM.make(mo).el); mc.appendChild(el('p', 'hint', 'Click a rally tag on the map to jump to its players.')); }
  const grid = el('div', 'kvgrid'); body.appendChild(grid);
  function moveSel(m, from) {
    const s = document.createElement('select'); s.setAttribute('aria-label', 'Move ' + m.name);
    s.appendChild(new Option(m.pinned ? 'Back to automatic' : 'Move to…', ''));
    cur.rallies.forEach(function (r) { if (r.id !== from) s.appendChild(new Option(klRallyName(r, list) + ' · ' + (r.leader || '?'), r.id)); });
    if (from !== 'bench') s.appendChild(new Option('Waiting list', 'bench'));
    s.addEventListener('change', function () { if (s.value) KL.state.overrides[m.key] = s.value; else delete KL.state.overrides[m.key]; klDirty(); klDraw(); }); return s;
  }
  cur.rallies.forEach(function (r) {
    const c = el('div', 'card kvrally'); c.id = 'kvr-' + r.id; grid.appendChild(c);
    const h = el('div', 'ev-head'); h.appendChild(el('strong', '', klRallyName(r, list) + ' · ' + (r.leader || 'no leader')));
    h.appendChild(el('span', 'chip ' + (r.free < 0 ? 'warn' : r.free === 0 ? 'ok' : ''), r.members.length + '/' + r.cap)); c.appendChild(h);
    r.members.forEach(function (m) {
      const row = el('div', 'kvm'); row.appendChild(klGroupChip(m.group, m.pinned)); row.appendChild(el('span', 'nm', m.name));
      row.appendChild(moveSel(m, r.id)); c.appendChild(row);
    });
    if (!r.members.length) c.appendChild(el('p', 'muted', 'Nobody yet.'));
  });
  if (cur.bench.length) {
    const c = el('div', 'card kvrally'); grid.appendChild(c); c.appendChild(el('strong', '', 'Waiting list (' + cur.bench.length + ')'));
    cur.bench.forEach(function (m) { const row = el('div', 'kvm'); row.appendChild(klGroupChip(m.group, m.pinned)); row.appendChild(el('span', 'nm', m.name)); row.appendChild(moveSel(m, 'bench')); c.appendChild(row); });
  }
  Share.card(body, klShareItems(plan), { title: 'Share summary', group: KL.shareHour || ('Hour ' + KL.hour), onGroup: function (g) { KL.shareHour = g; } });
  klSaveBar(body);
  const pub = el('div', 'card'); body.appendChild(pub);
  pub.appendChild(el('strong', '', 'Publish'));
  pub.appendChild(el('p', 'muted', 'Players of the server then see the rallies, their leaders and who is in them. Troops are never shown. Publishing closes registration. You can publish again after changes.'));
  const row = el('div', 'btnrow'); pub.appendChild(row);
  const b = el('button', 'btn', KL.published ? 'Publish the changes' : 'Publish the teams'); b.type = 'button';
  b.addEventListener('click', function () { klPublish(plan); }); row.appendChild(b);
  if (KL.published) {
    const u = el('button', 'btn ghost', 'Unpublish'); u.type = 'button'; u.addEventListener('click', klUnpublish); row.appendChild(u);
  }
}
function klSnapshot(plan) {
  const hours = {};
  KVR.HOURS.forEach(function (h) {
    const d = plan.hours[h];
    hours[h] = { rallies: d.rallies.map(function (r) { return { id: r.id, kind: r.kind, turret: r.turret || null, leader: r.leader || '', cap: r.cap, members: r.members.map(function (m) { return m.name; }) }; }), bench: d.bench.map(function (m) { return m.name; }) };
  });
  return { hours: hours, at: new Date().toISOString() };
}
function klPublish(plan) {
  uiConfirm('Publish the teams to the players of this server?', () => { klSave().then(function () {
    return API.request('POST', '/kv_published?on_conflict=event_id', { event_id: KL.id, snapshot: klSnapshot(plan), published_at: new Date().toISOString() }, { Prefer: 'resolution=merge-duplicates,return=minimal' });
  }).then(function () { return API.patch('/events?id=eq.' + encodeURIComponent(KL.id), { status: 'published' }); })
    .then(function (r) { KL.ev = r[0] || Object.assign(KL.ev, { status: 'published' }); KL.published = true; klSay('Published. Players can see their rally now.'); klDraw(); })
    .catch(function (e) { klSay('Not published: ' + klErr(e), 'err'); klDraw(); }); });}
function klUnpublish() {
  API.del('/kv_published?event_id=eq.' + encodeURIComponent(KL.id)).then(function () { return API.patch('/events?id=eq.' + encodeURIComponent(KL.id), { status: 'closed' }); })
    .then(function (r) { KL.ev = r[0] || Object.assign(KL.ev, { status: 'closed' }); KL.published = false; klSay('Unpublished.'); klDraw(); })
    .catch(function (e) { klSay('Not done: ' + klErr(e), 'err'); klDraw(); });
}

/* ---- tab: attendance */
function klAttTab(body) {
  const list = KL.state.rallies, plan = klPlan(), hist = klHist(true);
  const roster = [];
  const seen = {};
  KVR.HOURS.forEach(function (h) {
    plan.hours[h].rallies.forEach(function (r) {
      const nm = klRallyName(r, list);
      if (r.leader && !seen[KVR.key(r.leader)]) { seen[KVR.key(r.leader)] = true; roster.push({ key: KVR.key(r.leader), name: r.leader, rally: nm, lead: true }); }
      r.members.forEach(function (m) { if (!seen[m.key]) { seen[m.key] = true; roster.push({ key: m.key, name: m.name, rally: nm }); } });
    });
  });
  roster.sort(function (a, b) { return a.rally === b.rally ? 0 : a.rally < b.rally ? -1 : 1; });
  const c = el('div', 'card'); body.appendChild(c);
  c.appendChild(el('strong', '', 'Who came to the battle'));
  c.appendChild(el('p', 'muted', 'Mark each player of the rallies as came or missed. The record is kept from one KvK to the next and is used to put the most reliable players first. Players never see it.'));
  if (!roster.length) { c.appendChild(el('p', 'muted', 'No rallies yet. Choose the leaders in "Rallies" first.')); }
  const row = el('div', 'btnrow'); c.appendChild(row);
  const all = el('button', 'btn small ghost', 'Mark everybody as came'); all.type = 'button';
  all.addEventListener('click', function () { roster.forEach(function (p) { KL.att[p.key] = true; delete KL.attDel[p.key]; }); klDirty(); klDraw(); }); row.appendChild(all);
  const grid = el('div', 'kvgrid'); body.appendChild(grid);
  let cur = null, box = null;
  roster.forEach(function (p) {
    if (p.rally !== cur) { cur = p.rally; box = el('div', 'card kvrally'); grid.appendChild(box); box.appendChild(el('strong', '', cur)); }
    const r = el('div', 'kvm att'); box.appendChild(r);
    let ck = p.key, hops = 0; while (KL.alias[ck] && hops++ < 10) ck = KL.alias[ck];
    const h = hist[ck];
    r.appendChild(el('span', 'nm', p.name + (p.lead ? ' (leader)' : '')));
    r.appendChild(el('span', 'hint', h ? h.present + '/' + h.assigned : 'new'));
    [['came', true], ['missed', false]].forEach(function (x) {
      const b = el('button', 'chipbtn ' + (x[1] ? 'came' : 'missed'), x[0] === 'came' ? 'Came' : 'Missed'); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(KL.att[p.key] === x[1]));
      b.addEventListener('click', function () {
        if (KL.att[p.key] === x[1]) { delete KL.att[p.key]; KL.attDel[p.key] = true; } else { KL.att[p.key] = x[1]; delete KL.attDel[p.key]; }
        klDirty(); klDraw();
      }); r.appendChild(b);
    });
  });
  // save
  const bar = el('div', 'card savebar'); bar.id = 'klbar'; body.appendChild(bar);
  bar.appendChild(el('span', 'dirty', '')); const s = el('button', 'btn', 'Save attendance'); s.type = 'button'; bar.appendChild(s); klBar();
  s.addEventListener('click', function () {
    const rows = []; roster.forEach(function (p) { if (KL.att[p.key] !== undefined) rows.push({ event_id: KL.id, name_key: p.key, player_name: p.name.slice(0, 30), rally: p.rally, present: KL.att[p.key], marked_at: new Date().toISOString() }); });
    const dels = Object.keys(KL.attDel);
    const p1 = rows.length ? API.request('POST', '/kv_attendance?on_conflict=event_id,name_key', rows, { Prefer: 'resolution=merge-duplicates,return=minimal' }) : Promise.resolve();
    p1.then(function () { return Promise.all(dels.map(function (k) { return API.del('/kv_attendance?event_id=eq.' + encodeURIComponent(KL.id) + '&name_key=eq.' + encodeURIComponent(k)); })); })
      .then(function () { return API.rpc('kv_history', { p_community: KL.ev.community_id }); })
      .then(function (h) { KL.rows = (h || []).map(function (r) { return { key: r.name_key, name: r.player_name, present: !!r.present, event: r.event_id }; }); KL.attDel = {}; KL.dirty = false; klSay('Attendance saved.'); klDraw(); })
      .catch(function (e) { klSay('Not saved: ' + klErr(e), 'err'); klDraw(); });
  });
  // the long record
  const hc = el('div', 'card'); body.appendChild(hc); hc.appendChild(el('strong', '', 'Attendance record (all KvK of this server)'));
  const arr = Object.keys(hist).map(function (k) { return hist[k]; }).sort(function (a, b) { return (b.rate - a.rate) || (b.assigned - a.assigned) || String(a.name).localeCompare(b.name); });
  if (!arr.length) hc.appendChild(el('p', 'muted', 'Nothing recorded yet.'));
  const g2 = el('div', 'kvhist'); hc.appendChild(g2);
  arr.forEach(function (x) {
    const r = el('div', 'kvh'); g2.appendChild(r);
    r.appendChild(el('span', 'nm', x.name)); r.appendChild(el('span', 'muted', x.present + ' of ' + x.assigned));
    const bar = el('span', 'kvbar'); const f = el('i', ''); f.style.width = Math.round((x.rate || 0) * 100) + '%'; bar.appendChild(f); r.appendChild(bar);
    r.appendChild(el('b', '', Math.round((x.rate || 0) * 100) + '%'));
  });
}

/* ---- a new KvK, from the leadership home */
function klCreateCard(box, server, communityId) {
  const c = el('div', 'card'); box.appendChild(c); c.appendChild(el('strong', '', 'New KvK'));
  c.appendChild(el('p', 'muted', 'One KvK for the whole server. Every leader of the server can manage it; confirmed players register for it.'));
  c.appendChild(el('label', 'lbl', 'Name')); const nm = document.createElement('input'); nm.type = 'text'; nm.maxLength = 80; nm.value = 'KvK ' + new Date().toISOString().slice(0, 10); c.appendChild(nm);
  const msg = el('p', 'msg err'); msg.hidden = true; c.appendChild(msg);
  const b = el('button', 'btn', 'Create KvK'); b.type = 'button'; c.appendChild(b);
  b.addEventListener('click', function () {
    const name = nm.value.trim(); if (name.length < 2 || name.length > 80) { msg.textContent = 'The name needs 2 to 80 characters.'; msg.hidden = false; return; }
    b.disabled = true; msg.hidden = true;
    API.request('POST', '/events', { community_id: communityId, alliance_id: null, type: 'kvk', name: name, status: 'draft', settings: { rally_size: 8 } }, { Prefer: 'return=representation' })
      .then(function (r) { KL = null; location.hash = '#/' + server + '/lead/' + r[0].id; })
      .catch(function (e) { b.disabled = false; msg.textContent = 'Not created: ' + klErr(e); msg.hidden = false; });
  });
}
