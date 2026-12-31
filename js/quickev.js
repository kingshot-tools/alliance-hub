/* quickev.js - quick registration for Flamedragon, Swordland and Tri-Alliance Clash: opened from a link (#/q/<server>/<token>), no account.
 * Leadership switches it on per event (eq_settings_*). The questions are the same as in the normal registration. KvK has its own page (kvquick.js). */
let QE = null;
const QE_ERR = { closed: 'fErrClosed', too_fast: 'suErr_too_fast', busy: 'suErr_busy', bad_name: 'suNameBad', name_taken: 'qeTaken', bad_alliance: 'kqErrAlliance', no_link: 'kqNoLink',
                 no_objective: 'fErrObjective', no_avail: 'fErrAvail', bad_troops: 'fErrTroops', full_event: 'suErr_full', bad_legion: 'suPickLegion', bad_tele: 'suPickTele', bad_squad: 'suErr_bad_squad' };
function renderQuickEv(server, token) {
  const app = document.getElementById('app'); app.classList.add('narrow');
  if (!QE || QE.server !== server || QE.token !== token) QE = { server: server, token: token, info: null, name: '', ally: null, obj: '', all: false, hours: [], tele: false, troops: { infantry: {}, cavalry: {}, archer: {} },
                                                                  legion: null, tel: 0, squad: '', done: null, msg: null, busy: false, shownAt: Date.now() };
  app.textContent = ''; app.appendChild(el('p', 'muted', t('loading')));
  API.rpc('eq_info', { p_server: server, p_token: token }).then(function (r) { QE.info = r; if (r && r.ok && r.alliances.length === 1 && !QE.ally) QE.ally = r.alliances[0].id; QE.shownAt = Date.now(); qeDraw(); })
    .catch(function () { app.textContent = ''; app.appendChild(el('p', 'msg err', t('suErr_net'))); });
}
function qeCard(title, hint) { const c = el('div', 'card'); c.appendChild(el('label', 'lbl', title)); if (hint) c.appendChild(el('p', 'hint', hint)); return c; }
function qeDraw() {
  const app = document.getElementById('app'), I = QE.info; app.textContent = '';
  if (!I || !I.ok) { app.appendChild(el('h1', '', t('qeTitle'))); app.appendChild(el('p', 'msg err', t(I && I.error === 'busy' ? 'suErr_busy' : 'kqNoLink'))); return; }
  const ev = I.event;
  app.appendChild(el('h1', '', ev.name)); app.appendChild(el('p', 'muted', t('qeTitle') + ' · ' + t('kqServer', { n: QE.server })));
  if (QE.done) {
    const c = el('div', 'card'); app.appendChild(c);
    c.appendChild(el('p', 'msg ok', t('kqSent', { name: QE.done })));
    const b = el('button', 'btn', t('kqAgain')); b.type = 'button'; b.addEventListener('click', function () { QE.done = null; QE.shownAt = Date.now(); qeDraw(); }); c.appendChild(b); return;
  }
  if (!I.open) { app.appendChild(el('p', 'msg warn', t('fErrClosed'))); return; }
  app.appendChild(el('p', 'muted', t('qeIntro')));
  const form = el('form', 'regform'); form.noValidate = true; app.appendChild(form);
  const left = el('div', 'col'), right = el('div', 'col'); form.appendChild(left); form.appendChild(right);
  const again = qeDraw;

  let c = qeCard(t('fGameName'));
  const nm = document.createElement('input'); nm.type = 'text'; nm.maxLength = 30; nm.value = QE.name; nm.autocomplete = 'off'; nm.autocapitalize = 'off'; nm.spellcheck = false; nm.setAttribute('aria-label', t('fGameName'));
  nm.addEventListener('input', function () { QE.name = nm.value; }); c.appendChild(nm);
  const trap = document.createElement('input'); trap.type = 'text'; trap.name = 'website'; trap.tabIndex = -1; trap.autocomplete = 'off'; trap.className = 'trap'; trap.setAttribute('aria-hidden', 'true'); c.appendChild(trap);
  left.appendChild(c);

  if (ev.type !== 'swordland') {
    c = qeCard(t('fAlliance')); const ag = el('div', 'chips'); ag.setAttribute('role', 'radiogroup');
    I.alliances.forEach(function (a) { ag.appendChild(chip(a.tag, QE.ally === a.id, 'radio', function () { QE.ally = a.id; again(); })); });
    c.appendChild(ag); left.appendChild(c);
  }

  if (ev.type === 'flamedragon') {
    c = qeCard(t('fObjective'), t('fObjHint')); const og = el('div', 'chips'); og.setAttribute('role', 'radiogroup');
    [['max', 'fObjMax'], ['min', 'fObjMin']].forEach(function (o) { og.appendChild(chip(t(o[1]), QE.obj === o[0], 'radio', function () { QE.obj = o[0]; again(); })); });
    c.appendChild(og); if (QE.obj === 'min') c.appendChild(el('p', 'hint', t('fObjMinHint'))); left.appendChild(c);

    c = qeCard(t('fAvail'), t('fAvailHint')); const vg = el('div', 'chips');
    vg.appendChild(chip(t('fAll'), QE.all, 'checkbox', function () { QE.all = !QE.all; if (QE.all) { QE.hours = []; QE.tele = false; } again(); }));
    for (let h = 1; h <= 6; h++) (function (h) {
      vg.appendChild(chip(t('hourN', { n: h }), QE.hours.indexOf(h) !== -1, 'checkbox', function () { const i = QE.hours.indexOf(h); if (i === -1) { QE.hours.push(h); QE.all = false; } else QE.hours.splice(i, 1); again(); }));
    })(h);
    vg.appendChild(chip(t('fTeleport'), QE.tele, 'checkbox', function () { QE.tele = !QE.tele; if (QE.tele) QE.all = false; again(); }));
    c.appendChild(vg); c.appendChild(el('p', 'hint', t('fTeleHint'))); right.appendChild(c);

    c = qeCard(t('fTroops')); const tr = el('div', 'troops');
    TROOPS.forEach(function (x) {
      const row = el('div', 'trow'); row.appendChild(el('span', 'tname', t(x[1])));
      const sg = document.createElement('select'); sg.setAttribute('aria-label', t(x[1]) + ' · ' + t('fTG')); sg.appendChild(new Option(t('fTG'), ''));
      for (let g = 0; g <= 8; g++) sg.appendChild(new Option(g === 0 ? 'TC30' : 'TG' + g, String(g)));
      sg.value = QE.troops[x[0]].tg == null ? '' : String(QE.troops[x[0]].tg); sg.addEventListener('change', function () { QE.troops[x[0]].tg = sg.value === '' ? undefined : Number(sg.value); });
      const si = document.createElement('select'); si.setAttribute('aria-label', t(x[1]) + ' · ' + t('fTier')); si.appendChild(new Option(t('fTier'), ''));
      TIERS.forEach(function (r, i) { si.appendChild(new Option('T ' + r, String(i + 1))); });
      si.value = QE.troops[x[0]].tier == null ? '' : String(QE.troops[x[0]].tier); si.addEventListener('change', function () { QE.troops[x[0]].tier = si.value === '' ? undefined : Number(si.value); });
      row.appendChild(sg); row.appendChild(si); tr.appendChild(row);
    });
    c.appendChild(tr); right.appendChild(c);
  } else if (ev.type === 'swordland') {
    c = qeCard(t('suPresent')); const lg = el('div', 'chips col1'); lg.setAttribute('role', 'radiogroup');
    [0, 1].forEach(function (i) {
      const ty = ((ev.settings || {}).types || [])[i]; if (ty === 'Not playing') return;
      const label = t('legion', { n: i + 1 }) + (swTypeName(ty) ? ' · ' + swTypeName(ty) : '') + (((ev.settings || {}).hours || [])[i] ? ' · ' + swHourTxt(ev.settings.hours[i]) : '');
      lg.appendChild(swChip(label, QE.legion === i + 1, function () { QE.legion = i + 1; again(); }));
    });
    lg.appendChild(swChip(t('suNotPresent'), QE.legion === 0, function () { QE.legion = 0; again(); }));
    c.appendChild(lg); left.appendChild(c);
    if (QE.legion > 0) {
      c = qeCard(t('suTeleQ')); const tg = el('div', 'chips col1'); tg.setAttribute('role', 'radiogroup');
      for (let i = 1; i <= 5; i++) (function (i) { tg.appendChild(swChip(t('suTele' + i), QE.tel === i, function () { QE.tel = i; again(); })); })(i);
      c.appendChild(tg); right.appendChild(c);
      c = qeCard(t('suSquad'), t('suSquadOpt') + ' · ' + t('suSquadHelp'));
      const sq = document.createElement('input'); sq.type = 'text'; sq.inputMode = 'decimal'; sq.maxLength = 16; sq.value = QE.squad; sq.autocomplete = 'off'; sq.setAttribute('aria-label', t('suSquad'));
      sq.addEventListener('input', function () { QE.squad = sq.value; }); c.appendChild(sq); right.appendChild(c);
    }
  } else if (ev.type === 'triclash') {
    c = qeCard(t('tacPickLeg')); const lg = el('div', 'chips col1'); lg.setAttribute('role', 'radiogroup');
    [1, 2].forEach(function (i) { lg.appendChild(swChip(tcLegLabel(ev, i), QE.legion === i, function () { QE.legion = i; again(); })); });
    c.appendChild(lg); right.appendChild(c);
  }

  const msg = el('p', 'msg' + (QE.msg ? ' err' : ''), QE.msg || ''); msg.setAttribute('role', 'status'); msg.hidden = !QE.msg;
  const send = el('button', 'send', QE.busy ? t('suSending') : t('suSend')); send.type = 'submit'; send.disabled = QE.busy;
  const foot = el('div', 'formfoot'); foot.appendChild(msg); foot.appendChild(send); form.appendChild(foot);
  app.appendChild(el('p', 'hint', t('kqPrivacy')));
  form.addEventListener('submit', function (e) { e.preventDefault(); qeSubmit(trap.value); });
}
function qeFail(key) { QE.msg = t(key); qeDraw(); }
function qeSubmit(trapValue) {
  if (QE.busy) return;
  const ev = QE.info.event, name = QE.name.trim(); let fn, args;
  if (name.length < 2) return qeFail('suNameBad');
  const base = { p_server: QE.server, p_token: QE.token, p_name: name }, tail = { p_hp: trapValue || '', p_ms: Date.now() - QE.shownAt };
  if (ev.type === 'flamedragon') {
    if (!QE.ally) return qeFail('fErrAlliance'); if (!QE.obj) return qeFail('fErrObjective');
    if (QE.obj === 'max' && !QE.all && !QE.hours.length) return qeFail('fErrAvail');
    const tp = {}; for (let i = 0; i < TROOPS.length; i++) { const v = QE.troops[TROOPS[i][0]]; if (v.tg == null || v.tier == null) return qeFail('fErrTroops'); tp[TROOPS[i][0]] = { tg: v.tg, tier: v.tier }; }
    fn = 'fq_submit'; args = Object.assign(base, tail, { p_alliance: QE.ally, p_avail: { all: QE.all, hours: QE.hours.slice().sort() }, p_teleport: QE.tele, p_objective: QE.obj, p_troops: tp });
  } else if (ev.type === 'swordland') {
    if (QE.legion === null) return qeFail('suPickLegion'); if (QE.legion > 0 && !QE.tel) return qeFail('suPickTele');
    const squad = QE.legion > 0 ? parseSquad(QE.squad) : 0; if (squad < 0) return qeFail('suErr_bad_squad');
    fn = 'sq_submit'; args = Object.assign(base, tail, { p_legion: QE.legion, p_tele: QE.legion > 0 ? QE.tel : null, p_squad: squad });
  } else {
    if (!QE.ally) return qeFail('kqErrAlliance'); if (!QE.legion) return qeFail('suPickLegion');
    fn = 'tq_submit'; args = Object.assign(base, tail, { p_alliance: QE.ally, p_legion: QE.legion });
  }
  QE.busy = true; QE.msg = null; qeDraw();
  API.rpc(fn, args).then(function (r) {
    QE.busy = false;
    if (r && r.ok) { QE.done = name; qeDraw(); } else qeFail(QE_ERR[r && r.error] || 'suErr_server');
  }).catch(function () { QE.busy = false; qeFail('suErr_net'); });
}
