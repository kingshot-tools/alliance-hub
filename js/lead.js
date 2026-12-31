/* lead.js - leadership screens (English only): event list, registration settings, players, plan editor. */
const EV_COLS = 'id,community_id,alliance_id,type,name,status,opens_at,closes_at,settings';
const REG_COLS = 'id,player_name,name_key,alliance_id,avail_all,hours,teleport,objective,troops,created_at,src,verified';
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
function tgTxt(n) { return n === 0 ? 'TC30' : 'TG' + n; }
function availTxt(r) { return r.avail_all ? 'All the time' : (r.hours.length ? 'Hours ' + r.hours.slice().sort().join(',') : 'No hours') + (r.teleport ? ' + teleport' : ''); }
function troopsTxt(tr) { return ['infantry', 'cavalry', 'archer'].map(function (k) { return tgTxt(tr[k].tg) + ' T' + ROMAN[tr[k].tier - 1]; }).join(' · '); }
function toLocalUtc(iso) { return iso ? new Date(iso).toISOString().slice(0, 16) : ''; }          // value for <input type=datetime-local>, shown as UTC
function fromLocalUtc(v) { return v ? new Date(v + ':00Z').toISOString() : null; }

/* ------------------------------------------------------------------ list of events */
function leadGate(app, then) {
  const top = el('a', 'back', t('back')); top.href = '#/'; app.appendChild(top);
  API.hasSession().then(function (ok) {
    if (ok) return API.mustChange() ? drawChangePw(app, then, true) : then();
    app.appendChild(el('h1', 'logintitle', 'Leadership'));
    loginForm(app, { keep: true }, route);
  });
}
function renderLeadHome(server) {
  const app = document.getElementById('app'); app.textContent = '';
  leadGate(app, function () {
    app.appendChild(el('h1', '', 'Leadership · server ' + server));
    const box = el('div', 'events'); app.appendChild(box); box.appendChild(el('p', 'muted', t('loading')));
    DB.communityByNumber(server).then(function (c) {
      if (!c) throw new Error('nosrv');
      /* a leader of only one alliance is leadership too: check each alliance, and each event by its own alliance */
      return Promise.all([DB.events(c.id), DB.alliances(c.id), API.rpc('can_manage', { p_community: c.id, p_alliance: null })]).then(function (x) {
        const ids = x[1].map(function (a) { return a.id; });
        return Promise.all(ids.map(function (id) { return API.rpc('can_manage', { p_community: c.id, p_alliance: id }); })).then(function (oks) {
          const mine = {}; ids.forEach(function (id, i) { mine[id] = !!oks[i]; });
          const all = !!x[2], any = all || oks.some(Boolean);
          return { c: c, events: x[0], allies: x[1], mine: mine, all: all, any: any };
        });
      });
    }).then(function (r) {
      box.textContent = '';
      if (!r.any) { box.appendChild(el('p', 'msg err', 'This login is not leadership of server ' + server + '.')); return; }
      const manageable = r.allies.filter(function (a) { return r.all || r.mine[a.id]; });
      if (manageable.length) swCreateCard(box, server, r.c.id, manageable);
      klCreateCard(box, server, r.c.id);
      if (manageable.length) tcCreateCard(box, server, r.c.id, manageable);
      { const cc = el('div', 'card ev'); const ch = el('div', 'ev-head'); ch.appendChild(el('strong', '', 'Crests')); cc.appendChild(ch); const ca = el('a', 'btn', 'Set crests'); ca.href = '#/' + server + '/lead/crests'; cc.appendChild(ca); box.appendChild(cc); }
      { const tc = el('div', 'card ev'); const th = el('div', 'ev-head'); th.appendChild(el('strong', '', 'Transfer season')); tc.appendChild(th); tc.appendChild(el('p', 'muted', 'Scouted players for the transfer weeks, approvals, invites and tickets.')); const ta = el('a', 'btn', 'Open transfers'); ta.href = '#/' + server + '/lead/transfers'; tc.appendChild(ta); box.appendChild(tc); }
      { const mc = el('div', 'card ev'); const mh = el('div', 'ev-head'); mh.appendChild(el('strong', '', 'Modules')); mc.appendChild(mh); mc.appendChild(el('p', 'muted', 'Choose which features and events your players see.')); const ma = el('a', 'btn', 'Set modules'); ma.href = '#/' + server + '/lead/modules'; mc.appendChild(ma); box.appendChild(mc); }
      { const bc = el('div', 'card ev'); const bh = el('div', 'ev-head'); bh.appendChild(el('strong', '', 'Buffs')); bc.appendChild(bh); const ba = el('a', 'btn', 'Open Buffs'); ba.href = '#/' + server + '/lead/buffs'; bc.appendChild(ba); box.appendChild(bc); }
      { const pc = el('div', 'card ev'); const ph = el('div', 'ev-head'); ph.appendChild(el('strong', '', 'Players')); const pb = el('span', 'chip', '…'); ph.appendChild(pb); pc.appendChild(ph); const pa = el('a', 'btn', 'Confirm players'); pa.href = '#/' + server + '/lead/players'; pc.appendChild(pa); box.appendChild(pc);
        API.rpc('pl_list', { p_community: r.c.id }).then(function (l) { const n = l.filter(function (p) { return p.status === 'pending'; }).length; pb.textContent = n ? n + ' waiting' : 'none waiting'; pb.className = 'chip ' + (n ? 'warn' : 'ok'); }).catch(function () { pb.remove(); }); }
      r.events.forEach(function (ev) {
        if (ev.alliance_id && !(r.all || r.mine[ev.alliance_id])) return;
        const card = el('div', 'card ev'); const head = el('div', 'ev-head'); head.appendChild(el('strong', '', Shell.evLabel(ev)));
        head.appendChild(el('span', 'chip ' + (ev.status === 'open' ? 'ok' : ev.status === 'published' ? 'ok' : ''), ev.status)); card.appendChild(head);
        const a = el('a', 'btn', 'Manage'); a.href = '#/' + server + '/lead/' + ev.id; card.appendChild(a);
        box.appendChild(card);
      });
    }).catch(function (e) { box.textContent = ''; box.appendChild(e.message === 'nosrv' ? el('p', 'msg err', t('srvNotFound')) : loadFail(e)); });
    const lo = el('button', 'btn', 'Log out'); lo.type = 'button'; lo.addEventListener('click', function () { API.logout(); route(); }); app.appendChild(lo);
  });
}

/* ------------------------------------------------------------------ one event */
let LE = null;     // state of the event being managed
function newLE(server, id) { return { server: server, id: id, tab: 'reg', hour: 1, sel: null, sameHours: true, fillWeak: false, dirty: false, msg: null, filter: '' }; }

function renderLeadEvent(server, id) {
  const app = document.getElementById('app'); app.textContent = '';
  if (!LE || LE.id !== id) LE = newLE(server, id);
  leadGate(app, function () {
    app.appendChild(el('p', 'muted', t('loading')));
    DB.event(id).then(function (ev) {
      if (ev && ev.type === 'swordland') return renderSwLead(server, ev, app);
      if (ev && ev.type === 'kvk') return renderKvkLead(server, ev, app);
      if (ev && ev.type === 'triclash') return renderTcLead(server, ev, app);
      return loadLE().then(function () { drawLE(); });
    }).catch(function (e) { app.textContent = ''; app.appendChild(el('p', 'msg err', e.status === 401 ? 'Please log in again.' : 'Could not load: ' + e.message)); });
  });
}
function loadLE() {
  const q = encodeURIComponent(LE.id);
  return Promise.all([
    API.get('/events?select=' + EV_COLS + '&id=eq.' + q), API.get('/fd_registrations?select=' + REG_COLS + '&event_id=eq.' + q + '&order=player_name'),
    API.get('/fd_rallies?select=id,leader_id,rule,hours,sort&event_id=eq.' + q + '&order=sort'),
    API.get('/fd_assignments?select=registration_id,hour,rally_id&event_id=eq.' + q), API.get('/fd_notes?select=rally_id,body&event_id=eq.' + q)
  ]).then(function (x) {
    LE.ev = x[0][0]; if (!LE.ev) throw new Error('event not found');
    return Promise.all([API.get('/alliances?select=id,tag&community_id=eq.' + encodeURIComponent(LE.ev.community_id)), API.rpc('can_manage_event', { p_event: LE.id })]).then(function (y) {
      if (!y[1]) throw new Error('not leadership of this server');
      LE.allies = {}; y[0].forEach(function (a) { LE.allies[a.id] = a.tag; });
      LE.players = x[1].map(function (r) {
        return { id: r.id, name: r.player_name, ally: LE.allies[r.alliance_id] || '?', all: r.avail_all, hours: (r.hours || []).map(Number), tele: r.teleport, obj: r.objective, raw: r,
                 troops: [r.troops.infantry, r.troops.cavalry, r.troops.archer] };
      });
      LE.rallies = x[2].map(function (r) { return { id: r.leader_id, rule: r.rule, hours: r.hours.map(Number), name: (pById(r.leader_id) || {}).name || '?' }; });
      LE.assign = {}; Plan.HOURS.forEach(function (h) { LE.assign[h] = {}; });
      const leaderOf = {}; x[2].forEach(function (r) { leaderOf[r.id] = r.leader_id; });
      x[3].forEach(function (a) { LE.assign[a.hour][a.registration_id] = leaderOf[a.rally_id]; });
      LE.notes = { general: '', rallies: {} };
      x[4].forEach(function (n) { if (n.rally_id) LE.notes.rallies[leaderOf[n.rally_id]] = n.body; else LE.notes.general = n.body; });
      LE.dirty = false;
    }).then(function () { return API.get('/fd_map?select=data&event_id=eq.' + q).catch(function () { return []; }); }).then(function (m) { LE.map = (m && m[0] && m[0].data) || {}; LE.mapDirty = false; });
  });
}
function pById(id) { return LE.players.filter(function (p) { return p.id === id; })[0]; }
function sizeOf() { const n = Number((LE.ev.settings || {}).rally_size); return n >= 1 && n <= 30 ? n : 8; }
function planOpt() { return { partialFirst: (LE.ev.settings || {}).partial_needs_first_hour !== false, fillWeak: LE.fillWeak }; }
function say(text, kind) { LE.msg = text ? { text: text, kind: kind || 'ok' } : null; if (text) uiToast(text, kind); }

function drawLE() {
  const app = document.getElementById('app'); const keepY = window.scrollY; app.textContent = '';
  const back = el('a', 'back', 'Events'); back.href = '#/' + LE.server + '/lead'; app.appendChild(back);
  const head = el('div', 'ev-head'); head.appendChild(el('h1', '', Shell.evLabel(LE.ev))); head.appendChild(el('span', 'chip ' + (LE.ev.status === 'open' || LE.ev.status === 'published' ? 'ok' : ''), LE.ev.status)); app.appendChild(head);
  const tabs = el('div', 'tabs'); app.appendChild(tabs);
  [['reg', 'Registration'], ['pl', 'Players (' + LE.players.length + ')'], ['plan', 'Plan'], ['map', 'Map']].forEach(function (x) {
    const b = el('button', 'tab', x[1]); b.type = 'button'; b.setAttribute('aria-selected', String(LE.tab === x[0]));
    b.addEventListener('click', function () { LE.tab = x[0]; LE.msg = null; drawLE(); }); tabs.appendChild(b);
  });
  if (LE.msg) { const m = el('p', 'msg ' + LE.msg.kind, LE.msg.text); m.setAttribute('role', 'status'); app.appendChild(m); }
  LE.wideDrawn = isWideLE();
  app.classList.toggle('wide', LE.tab === 'plan' && LE.wideDrawn);
  const body = el('div', 'leadbody'); app.appendChild(body);
  if (LE.tab === 'reg') drawRegTab(body); else if (LE.tab === 'pl') drawPlayersTab(body); else if (LE.tab === 'map') drawMapTab(body); else drawPlanTab(body);
  window.scrollTo(0, keepY);
}

/* ---- tab: registration settings */
function drawRegTab(body) {
  const ev = LE.ev, c = el('div', 'card'); body.appendChild(c);
  c.appendChild(el('strong', '', 'Registration (times are UTC)'));
  const st = regState(ev);
  c.appendChild(el('p', 'status ' + (st === 'open' ? 'ok' : 'warn'), { open: 'Registration is open now.', soon: 'Opens at the time below.', closed: 'Registration is closed.', published: 'Plan is published.' }[st]));
  c.appendChild(el('label', 'lbl', 'Opens')); const o = document.createElement('input'); o.type = 'datetime-local'; o.value = toLocalUtc(ev.opens_at); c.appendChild(o);
  c.appendChild(el('label', 'lbl', 'Closes')); const cl = document.createElement('input'); cl.type = 'datetime-local'; cl.value = toLocalUtc(ev.closes_at); c.appendChild(cl);
  c.appendChild(el('label', 'lbl', 'Players per rally')); const sz = document.createElement('input'); sz.type = 'text'; sz.inputMode = 'numeric'; sz.value = String(sizeOf()); c.appendChild(sz);
  const l = el('label', 'chk'); const pf = document.createElement('input'); pf.type = 'checkbox'; pf.checked = (ev.settings || {}).partial_needs_first_hour !== false; l.appendChild(pf);
  l.appendChild(el('span', '', 'Partial players can join rallies only if available in hour 1')); c.appendChild(l);
  function patch(fields, okText) {
    API.patch('/events?id=eq.' + encodeURIComponent(ev.id), fields).then(function (r) { LE.ev = r[0] || LE.ev; say(okText); drawLE(); }).catch(function (e) { say('Not saved: ' + e.message, 'err'); drawLE(); });
  }
  function settings() { const s = Object.assign({}, ev.settings || {}); const n = Number(sz.value); s.rally_size = n >= 1 && n <= 30 ? Math.floor(n) : 8; s.partial_needs_first_hour = pf.checked; return s; }
  const row = el('div', 'btnrow'); c.appendChild(row);
  const save = el('button', 'btn', 'Save dates and settings'); save.type = 'button';
  save.addEventListener('click', function () { patch(Object.assign({ opens_at: fromLocalUtc(o.value), closes_at: fromLocalUtc(cl.value), settings: settings() }, (ev.status === 'draft' && o.value ? { status: 'open' } : {})), o.value && ev.status === 'draft' ? 'Saved. Registration opens at the time you set.' : 'Saved.'); });
  const open = el('button', 'btn', 'Open registration now'); open.type = 'button';
  open.addEventListener('click', function () { const cz = fromLocalUtc(cl.value); if (cz && new Date(cz) <= new Date()) { say('Not opened: the closing time above is already in the past. Set a later closing time, or clear it.', 'err'); return drawLE(); } patch({ status: 'open', opens_at: new Date().toISOString(), closes_at: fromLocalUtc(cl.value), settings: settings() }, 'Registration is open.'); });
  const close = el('button', 'btn', 'Close registration now'); close.type = 'button';
  close.addEventListener('click', function () { patch({ status: 'closed' }, 'Registration closed.'); });
  row.appendChild(open); row.appendChild(close); row.appendChild(save);
  const link = location.origin + location.pathname + '#/' + LE.server + '/e/' + ev.id;
  const lc = el('div', 'card'); body.appendChild(lc); lc.appendChild(el('strong', '', 'Link for players')); lc.appendChild(el('p', 'linkbox', link));
  const cp = el('button', 'btn', 'Copy link'); cp.type = 'button'; cp.addEventListener('click', function () { try { navigator.clipboard.writeText(link); say('Link copied.'); drawLE(); } catch (e) {} }); lc.appendChild(cp);
  eqCard(body, { ev: ev, server: LE.server, say: function (m, k) { say(m, k); } });
}

/* ---- tab: players */
function drawPlayersTab(body) {
  const f = document.createElement('input'); f.type = 'text'; f.placeholder = 'Search name…'; f.value = LE.filter; f.setAttribute('aria-label', 'Search'); body.appendChild(f);
  const list = el('div', 'plist'); body.appendChild(list);
  function fill() {
    list.textContent = ''; const q = LE.filter.toLowerCase(); let n = 0;
    LE.players.forEach(function (p) {
      if (q && p.name.toLowerCase().indexOf(q) === -1) return; n++;
      const c = el('div', 'card prow'); const top = el('div', 'ev-head');
      const nm = el('span', 'nmgrp'); nm.appendChild(Faces.el(LE.server, KVR.key(p.name), p.name)); nm.appendChild(el('strong', '', p.name + ' · ' + p.ally)); top.appendChild(nm); top.appendChild(el('span', 'chip ' + (p.obj === 'max' ? 'ok' : 'warn'), p.obj === 'max' ? 'Maximum' : 'Minimum')); c.appendChild(top);
      eqMark(top, p.raw, LE.ev, function () { fill(); });
      c.appendChild(el('p', 'muted', availTxt(p.raw))); c.appendChild(el('p', 'muted', troopsTxt(p.raw.troops)));
      const d = el('button', 'btn small danger', 'Delete'); d.type = 'button';
      d.addEventListener('click', function () {
        uiConfirm('Delete the registration of ' + p.name + '? The player can register again.', () => { API.del('/fd_registrations?id=eq.' + encodeURIComponent(p.id)).then(function () {
          LE.players = LE.players.filter(function (x) { return x.id !== p.id; });
          LE.rallies = LE.rallies.filter(function (r) { return r.id !== p.id; });
          Plan.HOURS.forEach(function (h) { delete LE.assign[h][p.id]; Object.keys(LE.assign[h]).forEach(function (k) { if (LE.assign[h][k] === p.id) delete LE.assign[h][k]; }); });
          say(p.name + ' deleted.'); drawLE();
        }).catch(function (e) { say('Not deleted: ' + e.message, 'err'); drawLE(); }); }); });
      c.appendChild(d); list.appendChild(c);
    });
    if (!n) list.appendChild(el('p', 'muted', LE.players.length ? 'Nobody matches.' : 'No registrations yet.'));
  }
  f.addEventListener('input', function () { LE.filter = f.value; fill(); }); fill();
  Faces.load(LE.server).then(function () { if (list.isConnected) fill(); });
}
