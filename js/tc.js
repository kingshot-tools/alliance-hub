/* tc.js - Tri-Alliance Clash for players: register with one tap, then see the published plan (my team, my buildings, the way to go). Talks to tc_register / tc_unregister / tc_my. */
let TCV = null;
const TC_ERR = { closed: 'fErrClosed', too_fast: 'suErr_too_fast', busy: 'suErr_busy', full_event: 'suErr_full', not_member: 'plErrMember' };
const TC_TEAM_KEY = { center: 'tacCenter', left: 'tacLeft', right: 'tacRight' };

function renderTc(ev, server) {
  const app = document.getElementById('app');
  if (!TCV || TCV.id !== ev.id) TCV = { id: ev.id, pick: null, msg: null };
  TCV.ev = ev; if (server) TCV.server = server;
  app.textContent = ''; app.appendChild(el('p', 'muted', t('loading')));
  Promise.all([
    API.rpc('tc_my', { p_event: ev.id }).catch(function () { return { ok: false }; }),
    API.get('/tc_published?select=snapshot,published_at&event_id=eq.' + encodeURIComponent(ev.id)).catch(function () { return []; }),
    API.get('/tc_routes?select=edges&id=eq.1').catch(function () { return []; })
  ]).then(function (x) {
    TCV.me = x[0] && x[0].ok && x[0].found ? x[0].name : null; TCV.pub = x[1][0] ? x[1][0].snapshot : null;
    if (x[2][0]) TCM.setEdges(x[2][0].edges);
    if (location.hash.indexOf(ev.id) !== -1) drawTc();
  }).catch(function (e) { app.textContent = ''; app.appendChild(loadFail(e)); });
}
function tcMyTeam(snap, me) {
  if (!snap || !me) return null; const k = KVR.key(me);
  for (let i = 0; i < TCR.KEYS.length; i++) { const key = TCR.KEYS[i]; if ((snap.teams[key] || []).some(function (n) { return KVR.key(n) === k; })) return key; }
  return null;
}
function tcRouteText(path) { return path.join(' → '); }

function drawTc() {
  const app = document.getElementById('app'); app.textContent = ''; app.classList.add(TCV.pub ? 'wide' : 'narrow');
  const ev = TCV.ev, st = regState(ev);
  const back = el('a', 'back', t('back')); back.href = TCV.server ? '#/' + TCV.server + '/' : '#/'; app.appendChild(back);
  app.appendChild(el('h1', '', ev.name));
  if (TCV.pub) { tcPlan(app); }
  else {
    app.appendChild(el('p', 'muted', t('tacIntro')));
    const status = st === 'open' ? (ev.closes_at ? t('fStOpen', { t: fmtUtc(ev.closes_at) }) : '') : st === 'soon' ? t('fStBefore', { t: fmtUtc(ev.opens_at) }) : t('fStClosed');
    if (status) app.appendChild(el('p', 'status ' + (st === 'open' ? 'ok' : 'warn'), status));
    if (TCV.me) app.appendChild(el('p', 'msg ok', t('tacRegistered', { n: TCV.me })));
    if (TCV.msg) app.appendChild(el('p', 'msg ' + TCV.msg.kind, TCV.msg.text));
    if (st === 'open') {
      const b = el('button', 'btn', TCV.me ? t('tacLeave') : t('tacJoin')); b.type = 'button'; app.appendChild(b);
      b.addEventListener('click', function () {
        b.disabled = true;
        API.rpc(TCV.me ? 'tc_unregister' : 'tc_register', TCV.me ? { p_event: ev.id } : { p_event: ev.id, p_hp: '', p_ms: Date.now() - 0 }).then(function (r) {
          if (r && r.ok) { TCV.msg = { kind: 'ok', text: t(TCV.me ? 'tacLeft2' : 'tacDone') }; return renderTc(ev, TCV.server); }
          TCV.msg = { kind: 'err', text: t(TC_ERR[r && r.error] || 'suErr_busy') }; drawTc();
        }).catch(function (e) { TCV.msg = { kind: 'err', text: (e && e.message) || 'failed' }; drawTc(); });
      });
    } else if (!TCV.me) app.appendChild(el('p', 'hint', t('tacNoPlan')));
    else app.appendChild(el('p', 'hint', t('tacWait')));
  }
}

function tcPlan(app) {
  const snap = TCV.pub, mine = tcMyTeam(snap, TCV.me), home = snap.home || 'A';
  const homeNode = home + '1';
  const prio = snap.prio || {}, owner = snap.owner || {};
  if (mine) {
    const h = el('div', 'card tcmine'); h.style.borderLeft = '8px solid ' + TCM.colors[mine]; app.appendChild(h);
    h.appendChild(el('p', 'muted', t('tacYourTeam'))); h.appendChild(el('strong', 'tcbig', t(TC_TEAM_KEY[mine])));
    if ((prio[mine] || []).length) {
      h.appendChild(el('p', 'lbl', t('tacTargets')));
      const ol = el('ol', 'tcprio'); h.appendChild(ol);
      prio[mine].forEach(function (b, i) {
        const li = el('li', ''); const bt = el('button', 'btn small ghost', b); bt.type = 'button'; bt.addEventListener('click', function () { TCV.pick = b; drawTc(); }); li.appendChild(bt);
        const pth = TCM.path(homeNode, b); if (pth.length) li.appendChild(el('span', 'muted', ' ' + tcRouteText(pth))); ol.appendChild(li);
      });
    }
  } else app.appendChild(el('p', 'msg', TCV.me ? t('tacNotInTeam') : t('tacNotReg')));
  if ((snap.notes || {}).general) { const c = el('div', 'card'); c.appendChild(el('strong', '', t('tacGeneral'))); c.appendChild(el('p', 'pre', snap.notes.general)); app.appendChild(c); }
  if (mine && (snap.notes || {})[mine]) { const c = el('div', 'card'); c.appendChild(el('strong', '', t('tacTeamNote'))); c.appendChild(el('p', 'pre', snap.notes[mine])); app.appendChild(c); }
  const mc = el('div', 'card tcmapcard'); app.appendChild(mc);
  const leg = el('div', 'tcleg'); mc.appendChild(leg);
  TCR.KEYS.forEach(function (k) { const s = el('span', 'tcdot'); s.style.background = TCM.colors[k]; leg.appendChild(s); leg.appendChild(el('span', '', t(TC_TEAM_KEY[k]) + '  ')); });
  mc.appendChild(el('p', 'hint', t('tacTapHint')));
  const svg = TCM.mount(mc, drawTc); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', t('tacMap'));
  const route = TCV.pick ? TCM.path(homeNode, TCV.pick) : [];
  TCM.draw(svg, { assign: owner, prio: prio, home: home, route: route, mine: mine || null, pick: TCV.pick, onTap: function (k) { TCV.pick = TCV.pick === k ? null : k; drawTc(); } });
  if (TCV.pick) { const p = el('p', 'tcroute'); p.appendChild(el('strong', '', t('tacRouteTo', { b: TCV.pick }) + ' ')); p.appendChild(document.createTextNode(route.length ? tcRouteText(route) : t('tacNoRoute'))); mc.appendChild(p); }
  const tm = el('div', 'card'); app.appendChild(tm);
  const hd = el('div', 'ev-head'); hd.appendChild(el('strong', '', t('tacTeams'))); hd.appendChild(TC.toggle(drawTc)); tm.appendChild(hd); TC.warm(TCV.server, drawTc);
  TCR.KEYS.forEach(function (k) {
    const list = (snap.teams || {})[k] || []; const sec = el('div', 'tcteam'); tm.appendChild(sec);
    const t1 = el('p', 'lbl'); const dot = el('span', 'tcdot'); dot.style.background = TCM.colors[k]; t1.appendChild(dot); t1.appendChild(document.createTextNode(t(TC_TEAM_KEY[k]) + ' (' + list.length + ')')); sec.appendChild(t1);
    if (TC.mode() === 'cards') sec.appendChild(TC.cards(TCV.server, list.map(function (n) { return { n: n, me: TCV.me && KVR.key(n) === KVR.key(TCV.me) }; })));
    else sec.appendChild(el('p', '', list.join(', ')));
  });
}
