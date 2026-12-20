/* planview.js - what players see after leadership published the plan (#/<server>/p/<event id>). */
let PV = null;
function renderPlanView(eventId, server) {
  const app = document.getElementById('app');
  if (!PV || PV.id !== eventId) PV = { id: eventId, hour: 1, server: server, data: null };
  if (server) PV.server = server;
  if (PV.data) return drawPlanView(app);
  app.textContent = ''; app.appendChild(el('p', 'muted', t('loading')));
  const q = encodeURIComponent(eventId);
  Promise.all([DB.event(eventId), API.get('/fd_published?select=plan,published_at&event_id=eq.' + q), API.get('/fd_notes?select=rally_id,body&event_id=eq.' + q)]).then(function (x) {
    if (!x[0]) { app.textContent = ''; app.appendChild(el('p', 'msg err', t('rgNotFound'))); return; }
    return DB.communityById(x[0].community_id).then(function (c) {
      if (c && c.server_number) PV.server = c.server_number;
      if (x[0].type === 'swordland') return renderSwView(x[0], PV.server, app);
      if (x[0].type === 'kvk') return renderKvk(x[0], PV.server);
      if (x[0].type === 'triclash') return renderTc(x[0], PV.server);
      PV.data = { ev: x[0], pub: x[1][0] || null, notes: x[2] || [] };
      if (location.hash.indexOf(eventId) !== -1) drawPlanView(document.getElementById('app'));
    });
  }).catch(function (e) { app.textContent = ''; app.appendChild(loadFail(e)); });
}
function myName(eventId) { try { const s = JSON.parse(localStorage.getItem('hub_reg_' + eventId) || 'null'); return s && s.name ? String(s.name).toLowerCase().replace(/\s+/g, '') : ''; } catch (e) { return ''; } }
function drawPlanView(app) {
  app.textContent = '';
  const d = PV.data, back = el('a', 'back', t('back')); back.href = PV.server ? '#/' + PV.server + '/' : '#/'; app.appendChild(back);
  app.appendChild(el('h1', '', d.ev.name + ' · ' + t('plTitle')));
  if (!d.pub) { app.appendChild(el('p', 'msg', t('plNone'))); return; }
  const plan = d.pub.plan, me = myName(PV.id);
  const isMe = function (n) { return me && String(n).toLowerCase().replace(/\s+/g, '') === me; };
  const notes = {}; let general = '';
  d.notes.forEach(function (n) { if (n.rally_id) notes[n.rally_id] = n.body; else general = n.body; });
  app.appendChild(el('p', 'muted', fmtUtc(d.pub.published_at)));
  if (general) { const g = el('div', 'card'); g.appendChild(el('strong', '', t('plNote'))); g.appendChild(el('p', 'notetext', general)); app.appendChild(g); }
  const tabs = el('div', 'hourtabs'); tabs.setAttribute('role', 'tablist'); app.appendChild(tabs);
  for (let hh = 1; hh <= 6; hh++) (function (h) {
    const b = el('button', 'tab', t('hourN', { n: h })); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(h === PV.hour));
    b.addEventListener('click', function () { PV.hour = h; drawPlanView(document.getElementById('app')); }); tabs.appendChild(b);
  })(hh);
  { const tr = el('div'); tr.appendChild(TC.toggle(function () { drawPlanView(document.getElementById('app')); })); app.appendChild(tr); TC.warm(PV.server, function () { drawPlanView(document.getElementById('app')); }); }
  const h = PV.hour; if (plan.map) FDM.viewer(app, plan.map, h);
  const board = el('div', 'board'); app.appendChild(board);
  function person(x) { const li = el('div', 'pn2' + (isMe(x.n) ? ' me' : ''), ''); li.appendChild(el('span', '', x.n)); li.appendChild(el('small', '', x.a)); if (isMe(x.n)) li.title = t('plMe'); return li; }
  let any = false;
  plan.rallies.forEach(function (r) {
    if (r.hours.indexOf(h) === -1) return; any = true;
    const members = ((plan.plan[String(h)] || {})[r.id]) || [];
    const c = el('div', 'rcard'); const hd = el('div', 'rhead');
    hd.appendChild(el('strong', '', t('plLeader') + ': ' + r.leader + ' · ' + r.alliance)); hd.appendChild(el('span', 'chip', members.length + '/' + plan.size));
    if (r.rule === 'tg8t11') hd.appendChild(el('span', 'chip', t('plRule8'))); c.appendChild(hd);
    if (TC.mode() === 'cards') c.appendChild(TC.cards(PV.server, members.map(function (m) { return { n: m.n, sub: m.a, me: isMe(m.n) }; })));
    else { const ul = el('div', 'members col1'); members.forEach(function (m) { ul.appendChild(person(m)); }); c.appendChild(ul); }
    if (notes[r.id]) c.appendChild(el('p', 'notetext', notes[r.id]));
    board.appendChild(c);
  });
  if (!any) board.appendChild(el('p', 'muted', t('plNoRally')));
  const rs = (plan.reserve || {})[String(h)] || [];
  if (rs.length) { const c = el('div', 'rcard reserve'); c.appendChild(el('strong', '', t('plReserve'))); if (TC.mode() === 'cards') c.appendChild(TC.cards(PV.server, rs.map(function (m) { return { n: m.n, sub: m.a, me: isMe(m.n) }; }))); else { const ul = el('div', 'members col1'); rs.forEach(function (m) { ul.appendChild(person(m)); }); c.appendChild(ul); } board.appendChild(c); }
  const pts = plan.points || [];
  if (pts.length) {
    const det = document.createElement('details'); det.className = 'card'; det.appendChild(el('summary', '', t('plPoints') + ' (' + pts.length + ')'));
    pts.forEach(function (x) { const row = person(x); row.appendChild(el('small', 'muted', t({ p: 'plWhyP', n: 'plWhyN', t: 'plWhyT' }[x.why]))); det.appendChild(row); });
    app.appendChild(det);
  }
}
