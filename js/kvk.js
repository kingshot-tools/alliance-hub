/* kvk.js - KvK for players: register your troops (and planned upgrades), then see the published rallies. Talks to kv_register / kv_my. */
let KV = null;
const KV_TYPES = [['infantry', 'fInf'], ['cavalry', 'fCav'], ['archer', 'fArc']];
const KV_ERR = { closed: 'fErrClosed', too_fast: 'suErr_too_fast', busy: 'suErr_busy', bad_name: 'suNameBad', name_taken: 'kvErrTaken', bad_troops: 'fErrTroops',
                 bad_upgrade: 'kvErrUpgrade', bad_avail: 'kvErrAvail', bad_prev: 'kvErrPrev', full_event: 'suErr_full', not_member: 'plErrMember' };

function kvNew(ev, server) {
  return { id: ev.id, ev: ev, server: server, name: window.PL_NAME || '', prev: '', showPrev: false, troops: { infantry: {}, cavalry: {}, archer: {} },
           avail: null, hour: 1, upg: false, up: { infantry: {}, cavalry: {}, archer: {} }, saved: null, pub: null, shownAt: Date.now(), busy: false, msg: null };
}
function renderKvk(ev, server) {
  const app = document.getElementById('app');
  if (!KV || KV.id !== ev.id) KV = kvNew(ev, server);
  KV.ev = ev; if (server) KV.server = server; KV.shownAt = Date.now();
  app.textContent = ''; app.appendChild(el('p', 'muted', t('loading')));
  Promise.all([
    API.rpc('kv_my', { p_event: ev.id }).catch(function () { return { ok: false }; }),
    API.get('/kv_published?select=snapshot,published_at&event_id=eq.' + encodeURIComponent(ev.id)).catch(function () { return []; }),
    API.get('/kv_map?select=zone,cells,groups,stats,kingdom&event_id=eq.' + encodeURIComponent(ev.id)).catch(function () { return []; }),
    API.get('/kv_opponents?select=id,name,alliance,threat,vals,note,img&event_id=eq.' + encodeURIComponent(ev.id) + '&order=created_at.desc').catch(function () { return []; })
  ]).then(function (x) {
    const r = x[0];
    if (r && r.ok && r.found) {
      KV.saved = r.name; KV.name = r.name; KV.avail = r.avail == null ? 0 : r.avail; KV.prev = r.prev || ''; KV.showPrev = !!r.prev;
      KV_TYPES.forEach(function (k) { const v = (r.troops || {})[k[0]] || {}; KV.troops[k[0]] = { tg: v.tg, tier: v.tier }; });
      const up = r.upgrade || {}; KV.upg = Object.keys(up).length > 0;
      KV_TYPES.forEach(function (k) { const v = up[k[0]]; KV.up[k[0]] = v ? { on: true, tg: v.tg, tier: v.tier } : {}; });
    }
    KV.pub = x[1][0] || null; KV.map = x[2][0] || null; KV.opps = x[3] || [];
    if (location.hash.indexOf(ev.id) !== -1) drawKvk();
  }).catch(function (e) { app.textContent = ''; app.appendChild(loadFail(e)); });
}

function kvSel(label, value, opts, fn) {
  const s = document.createElement('select'); s.setAttribute('aria-label', label); s.appendChild(new Option(label, ''));
  opts.forEach(function (o) { s.appendChild(new Option(o[1], String(o[0]))); });
  s.value = value == null ? '' : String(value); s.addEventListener('change', function () { fn(s.value === '' ? undefined : Number(s.value)); }); return s;
}
const KV_TGS = (function () { const a = []; for (let g = 0; g <= 8; g++) a.push([g, g === 0 ? 'TC30' : 'TG' + g]); return a; })();
const KV_TIERS = TIERS.map(function (r, i) { return [i + 1, 'T ' + r]; });

function drawKvk() {
  const app = document.getElementById('app'); app.textContent = ''; app.classList.add(KV.pub || (KV.map && KV.tab) ? 'wide' : 'narrow');
  const ev = KV.ev, st = regState(ev), open = st === 'open';
  const back = el('a', 'back', t('back')); back.href = KV.server ? '#/' + KV.server + '/' : '#/'; app.appendChild(back);
  app.appendChild(el('h1', '', ev.name));
  const status = st === 'open' ? (ev.closes_at ? t('fStOpen', { t: fmtUtc(ev.closes_at) }) : '') : st === 'soon' ? t('fStBefore', { t: fmtUtc(ev.opens_at) }) : t('fStClosed');
  if (status) app.appendChild(el('p', 'status ' + (open ? 'ok' : 'warn'), status));
  const hasMap = !!(KV.map && Object.keys(KVB.clean(KV.map.cells)).length), hasOpp = !!(KV.opps && KV.opps.length);
  if (!hasMap && !hasOpp) KV.tab = 'plan';
  else {
    const tb = el('div', 'tabs'); app.appendChild(tb);
    [['plan', t('kvTabPlan'), true], ['map', t('kvTabMap'), hasMap], ['opp', t('kvTabOpp'), hasOpp]].forEach(function (x) {
      if (!x[2]) return; const b = el('button', 'tab', x[1]); b.type = 'button'; b.setAttribute('aria-selected', String((KV.tab || 'plan') === x[0]));
      b.addEventListener('click', function () { KV.tab = x[0]; drawKvk(); }); tb.appendChild(b);
    });
    if (KV.tab === 'map' && hasMap) { kvMapView(app); return; }
    if (KV.tab === 'opp' && hasOpp) { kvOppView(app); return; }
  }
  if (KV.pub) kvPlan(app);
  else if (st === 'published' || st === 'closed') app.appendChild(el('p', 'muted', t('kvNoPlan')));
  if (!open && !KV.saved) { app.appendChild(el('p', 'hint', t('kvOnlyShown'))); return; }

  app.appendChild(el('p', 'muted', t('kvIntro')));
  if (KV.saved) app.appendChild(el('p', 'msg ok', t('rgYouAre', { n: KV.saved })));
  const form = el('form', 'regform'); form.noValidate = true; app.appendChild(form);
  const left = el('div', 'col'), right = el('div', 'col'); form.appendChild(left); form.appendChild(right);
  const card = function (title) { const c = el('div', 'card'); c.appendChild(el('label', 'lbl', title)); return c; };

  let c = card(t('suName'));
  const nm = document.createElement('input'); nm.type = 'text'; nm.maxLength = 30; nm.value = KV.name; nm.autocomplete = 'off'; nm.autocapitalize = 'off'; nm.spellcheck = false; nm.setAttribute('aria-label', t('suName'));
  nm.addEventListener('input', function () { KV.name = nm.value; }); c.appendChild(nm);
  const trap = document.createElement('input'); trap.type = 'text'; trap.name = 'website'; trap.tabIndex = -1; trap.autocomplete = 'off'; trap.className = 'trap'; trap.setAttribute('aria-hidden', 'true'); c.appendChild(trap);
  const pv = el('button', 'linkbtn', t('suPrev') + ' ' + t('suPrevOpt')); pv.type = 'button'; pv.addEventListener('click', function () { KV.showPrev = !KV.showPrev; drawKvk(); }); c.appendChild(pv);
  if (KV.showPrev) {
    const pi = document.createElement('input'); pi.type = 'text'; pi.maxLength = 30; pi.value = KV.prev; pi.autocomplete = 'off'; pi.setAttribute('aria-label', t('suPrev'));
    pi.addEventListener('input', function () { KV.prev = pi.value; }); c.appendChild(pi);
  }
  left.appendChild(c);

  c = card(t('kvTroopsNow')); const tr = el('div', 'troops');
  KV_TYPES.forEach(function (x) {
    const row = el('div', 'trow'); row.appendChild(el('span', 'tname', t(x[1])));
    row.appendChild(kvSel(t(x[1]) + ' · ' + t('fTG'), KV.troops[x[0]].tg, KV_TGS, function (v) { KV.troops[x[0]].tg = v; }));
    row.appendChild(kvSel(t(x[1]) + ' · ' + t('fTier'), KV.troops[x[0]].tier, KV_TIERS, function (v) { KV.troops[x[0]].tier = v; }));
    tr.appendChild(row);
  });
  c.appendChild(tr); left.appendChild(c);

  c = card(t('kvAvailQ')); c.appendChild(el('p', 'hint', t('kvAvailHelp'))); const av = el('div', 'chips'); av.setAttribute('role', 'radiogroup');
  [0, 1, 2, 3, 4, 5].forEach(function (n) {
    av.appendChild(swChip(n === 0 ? t('fAll') : n === 1 ? t('kvHour1') : t('kvHoursN', { n: n }), KV.avail === n, function () { KV.avail = n; drawKvk(); }));
  });
  c.appendChild(av); left.appendChild(c);

  c = card(t('kvUpgQ')); const yn = el('div', 'chips'); yn.setAttribute('role', 'radiogroup');
  yn.appendChild(swChip(t('kvUpgNo'), !KV.upg, function () { KV.upg = false; drawKvk(); }));
  yn.appendChild(swChip(t('kvUpgYes'), KV.upg, function () { KV.upg = true; drawKvk(); }));
  c.appendChild(yn);
  if (KV.upg) {
    c.appendChild(el('p', 'hint', t('kvUpgPick')));
    KV_TYPES.forEach(function (x) {
      const u = KV.up[x[0]], blk = el('div', 'upgrow');
      const l = el('label', 'chk'); const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!u.on;
      cb.addEventListener('change', function () { u.on = cb.checked; drawKvk(); }); l.appendChild(cb); l.appendChild(el('span', '', t(x[1]) + ' · ' + t('kvUpgType'))); blk.appendChild(l);
      if (u.on) {
        const row = el('div', 'trow'); row.appendChild(el('span', 'tname', t('kvUpgAfter')));
        row.appendChild(kvSel(t('fTG'), u.tg, KV_TGS, function (v) { u.tg = v; }));
        row.appendChild(kvSel(t('fTier'), u.tier, KV_TIERS, function (v) { u.tier = v; }));
        blk.appendChild(row);
      }
      c.appendChild(blk);
    });
  }
  right.appendChild(c);

  const msg = el('p', 'msg' + (KV.msg ? ' ' + KV.msg.kind : ''), KV.msg ? KV.msg.text : ''); msg.setAttribute('role', 'status'); msg.hidden = !KV.msg;
  const send = el('button', 'send', KV.busy ? t('suSending') : KV.saved ? t('suChange') : t('suSend')); send.type = 'submit'; send.disabled = !open || KV.busy;
  const foot = el('div', 'formfoot'); foot.appendChild(msg); foot.appendChild(send); form.appendChild(foot);
  form.addEventListener('submit', function (e) { e.preventDefault(); kvSubmit(trap.value); });
}
function kvMsg(key, kind, vars) { KV.msg = key ? { text: t(key, vars), kind: kind || 'err' } : null; }

function kvSubmit(trapValue) {
  if (KV.busy) return;
  const name = KV.name.trim();
  if (name.length < 2) { kvMsg('suNameBad'); return drawKvk(); }
  if (KV.avail == null) { kvMsg('kvErrAvail'); return drawKvk(); }
  const tp = {};
  for (let i = 0; i < KV_TYPES.length; i++) {
    const v = KV.troops[KV_TYPES[i][0]];
    if (v.tg == null || v.tier == null) { kvMsg('fErrTroops'); return drawKvk(); }
    tp[KV_TYPES[i][0]] = { tg: v.tg, tier: v.tier };
  }
  const up = {};
  if (KV.upg) {
    KV_TYPES.forEach(function (x) {
      const u = KV.up[x[0]], now = tp[x[0]];
      if (u.on && u.tg != null && u.tier != null && (u.tg > now.tg || u.tier > now.tier)) up[x[0]] = { tg: u.tg, tier: u.tier };
    });
    const picked = KV_TYPES.filter(function (x) { return KV.up[x[0]].on; }).length;
    if (!Object.keys(up).length || Object.keys(up).length !== picked) { kvMsg('kvErrUpgrade'); return drawKvk(); }
  }
  KV.busy = true; kvMsg(null); drawKvk();
  API.rpc('kv_register', { p_event: KV.id, p_name: name, p_prev: KV.showPrev ? KV.prev.trim() : '', p_troops: tp, p_upgrade: up, p_avail: KV.avail, p_hp: trapValue || '', p_ms: Date.now() - KV.shownAt }).then(function (r) {
    KV.busy = false;
    if (r && r.ok) { KV.saved = name; kvMsg('kvThanks', 'ok', { name: name }); }
    else kvMsg(KV_ERR[r && r.error] || 'suErr_server');
    drawKvk();
  }).catch(function () { KV.busy = false; kvMsg('suErr_net'); drawKvk(); });
}

/* the published rallies: names only, hour by hour */
function kvPlan(app) {
  const snap = KV.pub.snapshot || {}, H = snap.hours || { 1: { rallies: snap.rallies || [], bench: snap.bench || [] } };
  const me = KVR.key(KV.saved || KV.name || window.PL_NAME || '');
  const label = function (r) { return r.kind === 'castle' ? t('kvCastle') : t('kvTurret', { t: r.turret || '' }); };
  const where = function (h) {
    const d = H[h]; if (!d) return null;
    let res = null;
    (d.rallies || []).forEach(function (r) {
      if (me && KVR.key(r.leader) === me) res = { r: r, lead: true };
      else if (me && (r.members || []).some(function (n) { return KVR.key(n) === me; })) res = { r: r };
    });
    if (!res && me && (d.bench || []).some(function (n) { return KVR.key(n) === me; })) res = { wait: true };
    return res;
  };
  const cols = el('div', 'kvcols'); app.appendChild(cols);
  const colL = el('div', 'kvcol-l'), colR = el('div', 'kvcol-r'); cols.appendChild(colL); cols.appendChild(colR);
  const box = el('div', 'card kvmine'); colL.appendChild(box);
  box.appendChild(el('strong', '', t('kvYourRally') + (KV.saved || KV.name ? ' · ' + (KV.saved || KV.name) : '')));
  let any = false;
  KVR.HOURS.forEach(function (h) {
    const w = where(h), row = el('div', 'kvhour'); box.appendChild(row);
    row.appendChild(el('b', '', t('hourN', { n: h })));
    if (w && w.r) { any = true; row.appendChild(el('span', 'kvwhat', w.lead ? t('kvYouLead') : t('kvJoin', { name: w.r.leader }))); row.appendChild(el('span', 'chip warn', label(w.r))); }
    else if (w && w.wait) { any = true; row.appendChild(el('span', 'kvwhat', t('kvWait'))); }
    else row.appendChild(el('span', 'muted kvwhat', '– ' + t('kvNotAvail')));
  });
  if (!any) box.appendChild(el('p', 'muted', t('kvNotPlaced')));
  const cur = H[KV.hour] || { rallies: [], bench: [] }, mine = where(KV.hour);
  if ((cur.bench || []).length) {
    const c = el('div', 'card kvrally'); colL.appendChild(c); c.appendChild(el('strong', '', t('kvWait')));
    const ul = el('ul', 'kvmem'); cur.bench.forEach(function (n) { ul.appendChild(el('li', KVR.key(n) === me ? 'me' : '', n)); }); c.appendChild(ul);
  }
  colR.appendChild(el('h2', '', t('kvPlanTitle')));
  const hrs = el('div', 'chips'); hrs.setAttribute('role', 'radiogroup'); colR.appendChild(hrs);
  KVR.HOURS.forEach(function (h) { hrs.appendChild(swChip(t('hourN', { n: h }), KV.hour === h, function () { KV.hour = h; KV.bld = null; drawKvk(); })); });
  // the building to look at: Castle or one of the turrets (starts on my own rally)
  const rs = cur.rallies || [];
  const bk = function (r) { return KVM.bkey(r); };
  if (!KV.bld || !KVM.B[KV.bld]) KV.bld = mine && mine.r ? bk(mine.r) : 'castle';
  const bchips = el('div', 'chips'); bchips.setAttribute('role', 'radiogroup'); colR.appendChild(bchips);
  Object.keys(KVM.B).forEach(function (k) {
    const n = rs.filter(function (r) { return bk(r) === k; }).length;
    const lb = k === 'castle' ? t('kvCastle') : t('kvTurret', { t: k });
    const ch = swChip(lb + (n ? ' · ' + n : ''), KV.bld === k, function () { KV.bld = k; drawKvk(); });
    if (mine && mine.r && bk(mine.r) === k) ch.classList.add('mine'); bchips.appendChild(ch);
  });
  let vmode = 'map'; try { vmode = localStorage.getItem('hub_kvv') === 'list' ? 'list' : 'map'; } catch (e) {}
  const vbar = el('div', 'segrow'); colR.appendChild(vbar); const vseg = el('div', 'seg'); vbar.appendChild(vseg);
  [['map', t('swvMap')], ['list', t('swvList')]].forEach(function (x) {
    const b = el('button', x[0] === vmode ? 'on' : '', x[1]); b.type = 'button'; b.setAttribute('aria-pressed', String(x[0] === vmode));
    b.addEventListener('click', function () { try { localStorage.setItem('hub_kvv', x[0]); } catch (e) {} drawKvk(); }); vseg.appendChild(b);
  });
  vbar.appendChild(TC.toggle(drawKvk)); TC.warm(KV.server, drawKvk);
  let grid;
  if (vmode === 'map') {
    const lay = el('div', 'swmaplay'); colR.appendChild(lay);
    const mo = { sel: 'b:' + KV.bld, rallies: rs.map(function (r) { return { id: r.id, kind: r.kind, turret: r.turret, leader: r.leader, count: (r.members || []).length + 1, mine: !!(mine && mine.r === r) }; }) };
    mo.onRally = function (r) { KV.bld = bk(r); drawKvk(); }; mo.onBuilding = function (k) { KV.bld = k; drawKvk(); };
    lay.appendChild(KVM.make(mo).el);
    const side = el('div', 'kvside'); lay.appendChild(side); grid = el('div', 'kvgrid'); side.appendChild(grid);
  } else { grid = el('div', 'kvgrid'); colR.appendChild(grid); }
  const shown = rs.filter(function (r) { return bk(r) === KV.bld; });
  if (!shown.length) grid.appendChild(el('p', 'muted', t('kvNoRallyHere')));
  shown.forEach(function (r) {
    const c = el('div', 'card kvrally' + (mine && mine.r === r ? ' mine' : '')); grid.appendChild(c);
    const h = el('div', 'ev-head'); h.appendChild(el('strong', '', label(r))); h.appendChild(el('span', 'chip', (r.members || []).length + '/' + r.cap)); c.appendChild(h);
    c.appendChild(el('p', 'muted', t('kvLeader') + ': ' + r.leader));
    if (TC.mode() === 'cards') c.appendChild(TC.cards(KV.server, [{ n: r.leader, lead: true, me: KVR.key(r.leader) === me }].concat((r.members || []).map(function (n) { return { n: n, me: KVR.key(n) === me }; }))));
    else { const ul = el('ul', 'kvmem'); (r.members || []).forEach(function (n) { ul.appendChild(el('li', KVR.key(n) === me ? 'me' : '', n)); }); c.appendChild(ul); }
  });
}

/* the teleport map, read only */
function kvMapView(app) {
  const m = KV.map, cells = KVB.clean(m.cells);
  const me = KVR.key(KV.saved || KV.name || window.PL_NAME || '');
  app.appendChild(el('p', 'muted', t('kvMapHint')));
  const lay = el('div', 'kvmaplay player'); app.appendChild(lay);
  const card = el('div', 'card'); card.style.padding = '8px'; lay.appendChild(card);
  const hov = el('p', 'hint', '');
  const b = KVB.make({ cells: cells, groups: m.groups || [], mode: 'view', cur: 0, me: function (n) { return me && KVR.key(n) === me; }, onHint: function (s) { hov.textContent = s; } });
  card.appendChild(b.el); card.appendChild(hov);
  const side = el('div', 'card'); lay.appendChild(side); side.appendChild(el('strong', '', t('kvTowns')));
  const n = KVB.counts(cells, m.groups || []);
  (m.groups || []).forEach(function (g, i) { if (!n[i]) return; const r = el('div', 'kvcnt'); const sp = el('span', ''); const d = el('span', 'kvdot'); d.style.background = g.c; sp.appendChild(d); sp.appendChild(document.createTextNode(' ' + g.k)); r.appendChild(sp); r.appendChild(el('b', '', String(n[i]))); side.appendChild(r); });
  if (me && Object.keys(cells).some(function (k) { return KVR.key(cells[k].n) === me; })) side.appendChild(el('p', 'msg ok', t('kvYourTown')));
}
/* the opponents, read only */
function kvOppView(app) {
  const m = KV.map || {}, stats = m.stats || [];
  if (m.kingdom) app.appendChild(el('p', 'status', t('kvKingdom') + ': ' + m.kingdom));
  app.appendChild(el('p', 'muted', t('kvOppIntro')));
  const grid = el('div', 'kvopps'); app.appendChild(grid);
  const L = { h: t('kvThreatH'), m: t('kvThreatM'), l: t('kvThreatL') };
  KV.opps.forEach(function (o) { grid.appendChild(kvOppCard(o, stats, null, L)); });
}
