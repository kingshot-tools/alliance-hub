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
    API.get('/kv_published?select=snapshot,published_at&event_id=eq.' + encodeURIComponent(ev.id)).catch(function () { return []; })
  ]).then(function (x) {
    const r = x[0];
    if (r && r.ok && r.found) {
      KV.saved = r.name; KV.name = r.name; KV.avail = r.avail == null ? 0 : r.avail; KV.prev = r.prev || ''; KV.showPrev = !!r.prev;
      KV_TYPES.forEach(function (k) { const v = (r.troops || {})[k[0]] || {}; KV.troops[k[0]] = { tg: v.tg, tier: v.tier }; });
      const up = r.upgrade || {}; KV.upg = Object.keys(up).length > 0;
      KV_TYPES.forEach(function (k) { const v = up[k[0]]; KV.up[k[0]] = v ? { on: true, tg: v.tg, tier: v.tier } : {}; });
    }
    KV.pub = x[1][0] || null;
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
  const app = document.getElementById('app'); app.textContent = ''; app.classList.add('narrow');
  const ev = KV.ev, st = regState(ev), open = st === 'open';
  const back = el('a', 'back', t('back')); back.href = KV.server ? '#/' + KV.server + '/' : '#/'; app.appendChild(back);
  app.appendChild(el('h1', '', ev.name));
  const status = st === 'open' ? (ev.closes_at ? t('fStOpen', { t: fmtUtc(ev.closes_at) }) : '') : st === 'soon' ? t('fStBefore', { t: fmtUtc(ev.opens_at) }) : t('fStClosed');
  if (status) app.appendChild(el('p', 'status ' + (open ? 'ok' : 'warn'), status));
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
  const box = el('div', 'card kvmine'); app.appendChild(box);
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
  app.appendChild(el('h2', '', t('kvPlanTitle')));
  const hrs = el('div', 'chips'); hrs.setAttribute('role', 'radiogroup'); app.appendChild(hrs);
  KVR.HOURS.forEach(function (h) { hrs.appendChild(swChip(t('hourN', { n: h }), KV.hour === h, function () { KV.hour = h; drawKvk(); })); });
  const cur = H[KV.hour] || { rallies: [], bench: [] }, mine = where(KV.hour);
  const grid = el('div', 'kvgrid'); app.appendChild(grid);
  (cur.rallies || []).forEach(function (r) {
    const c = el('div', 'card kvrally' + (mine && mine.r === r ? ' mine' : '')); grid.appendChild(c);
    const h = el('div', 'ev-head'); h.appendChild(el('strong', '', label(r))); h.appendChild(el('span', 'chip', (r.members || []).length + '/' + r.cap)); c.appendChild(h);
    c.appendChild(el('p', 'muted', t('kvLeader') + ': ' + r.leader));
    const ul = el('ul', 'kvmem'); (r.members || []).forEach(function (n) { ul.appendChild(el('li', KVR.key(n) === me ? 'me' : '', n)); }); c.appendChild(ul);
  });
  if ((cur.bench || []).length) {
    const c = el('div', 'card kvrally'); grid.appendChild(c); c.appendChild(el('strong', '', t('kvWait')));
    const ul = el('ul', 'kvmem'); cur.bench.forEach(function (n) { ul.appendChild(el('li', KVR.key(n) === me ? 'me' : '', n)); }); c.appendChild(ul);
  }
}
