/* kvquick.js - the KvK quick form: opened from a link (#/kq/<server>/<token>), no account. Leadership switches it on per KvK event. */
let KQ = null;
const KQ_ERR = { closed: 'fErrClosed', too_fast: 'suErr_too_fast', busy: 'suErr_busy', bad_name: 'suNameBad', bad_troops: 'fErrTroops', bad_avail: 'kvErrAvail', bad_prev: 'kvErrPrev',
                 full_event: 'suErr_full', bad_alliance: 'kqErrAlliance', no_link: 'kqNoLink' };
function renderKvQuick(server, token) {
  const app = document.getElementById('app'); app.classList.add('narrow');
  if (!KQ || KQ.server !== server || KQ.token !== token) KQ = { server: server, token: token, info: null, name: '', prev: '', showPrev: false, ally: null, troops: { infantry: {}, cavalry: {}, archer: {} }, avail: null, done: null, busy: false, msg: null, shownAt: Date.now() };
  app.textContent = ''; app.appendChild(el('p', 'muted', t('loading')));
  API.rpc('kq_info', { p_server: server, p_token: token }).then(function (r) { KQ.info = r; kqDraw(); }).catch(function () { app.textContent = ''; app.appendChild(el('p', 'msg err', t('suErr_net'))); });
}
function kqDraw() {
  const app = document.getElementById('app'), I = KQ.info; app.textContent = '';
  app.appendChild(el('h1', '', t('kqTitle'))); app.appendChild(el('p', 'muted', t('kqServer', { n: KQ.server })));
  if (!I || !I.ok) { app.appendChild(el('p', 'msg err', t(I && I.error === 'busy' ? 'suErr_busy' : 'kqNoLink'))); return; }
  if (KQ.done) {
    const c = el('div', 'card'); app.appendChild(c);
    c.appendChild(el('p', 'msg ok', t(KQ.done.status === 'pending' ? 'kqPending' : 'kqSent', { name: KQ.done.name })));
    const b = el('button', 'btn', t('kqAgain')); b.type = 'button'; b.addEventListener('click', function () { KQ.done = null; KQ.shownAt = Date.now(); kqDraw(); }); c.appendChild(b); return;
  }
  if (!I.open) { app.appendChild(el('p', 'msg warn', t('fErrClosed'))); return; }
  app.appendChild(el('p', 'muted', t('kqIntro')));
  const form = el('form', 'regform'); form.noValidate = true; app.appendChild(form);
  const left = el('div', 'col'), right = el('div', 'col'); form.appendChild(left); form.appendChild(right);
  const card = function (title) { const c = el('div', 'card'); c.appendChild(el('label', 'lbl', title)); return c; };

  let c = card(t('suName'));
  const nm = document.createElement('input'); nm.type = 'text'; nm.maxLength = 30; nm.value = KQ.name; nm.autocomplete = 'off'; nm.autocapitalize = 'off'; nm.spellcheck = false; nm.setAttribute('aria-label', t('suName'));
  nm.addEventListener('input', function () { KQ.name = nm.value; }); c.appendChild(nm);
  const trap = document.createElement('input'); trap.type = 'text'; trap.name = 'website'; trap.tabIndex = -1; trap.autocomplete = 'off'; trap.className = 'trap'; trap.setAttribute('aria-hidden', 'true'); c.appendChild(trap);
  const pv = el('button', 'linkbtn', t('suPrev') + ' ' + t('suPrevOpt')); pv.type = 'button'; pv.addEventListener('click', function () { KQ.showPrev = !KQ.showPrev; kqDraw(); }); c.appendChild(pv);
  if (KQ.showPrev) { const pi = document.createElement('input'); pi.type = 'text'; pi.maxLength = 30; pi.value = KQ.prev; pi.autocomplete = 'off'; pi.setAttribute('aria-label', t('suPrev')); pi.addEventListener('input', function () { KQ.prev = pi.value; }); c.appendChild(pi); }
  left.appendChild(c);

  c = card(t('kqAlliance')); const al = el('div', 'chips'); al.setAttribute('role', 'radiogroup');
  I.alliances.forEach(function (a) { al.appendChild(swChip(a.tag, KQ.ally === a.id, function () { KQ.ally = a.id; kqDraw(); })); });
  c.appendChild(al); left.appendChild(c);

  c = card(t('kvTroopsNow')); const tr = el('div', 'troops');
  KV_TYPES.forEach(function (x) {
    const row = el('div', 'trow'); row.appendChild(el('span', 'tname', t(x[1])));
    row.appendChild(kvSel(t(x[1]) + ' · ' + t('fTG'), KQ.troops[x[0]].tg, KV_TGS, function (v) { KQ.troops[x[0]].tg = v; }));
    row.appendChild(kvSel(t(x[1]) + ' · ' + t('fTier'), KQ.troops[x[0]].tier, KV_TIERS, function (v) { KQ.troops[x[0]].tier = v; }));
    tr.appendChild(row);
  });
  c.appendChild(tr); right.appendChild(c);

  c = card(t('kvAvailQ')); c.appendChild(el('p', 'hint', t('kvAvailHelp'))); const av = el('div', 'chips'); av.setAttribute('role', 'radiogroup');
  [0, 1, 2, 3, 4, 5].forEach(function (n) { av.appendChild(swChip(n === 0 ? t('fAll') : n === 1 ? t('kvHour1') : t('kvHoursN', { n: n }), KQ.avail === n, function () { KQ.avail = n; kqDraw(); })); });
  c.appendChild(av); right.appendChild(c);

  const msg = el('p', 'msg' + (KQ.msg ? ' err' : ''), KQ.msg || ''); msg.setAttribute('role', 'status'); msg.hidden = !KQ.msg;
  const send = el('button', 'send', KQ.busy ? t('suSending') : t('suSend')); send.type = 'submit'; send.disabled = KQ.busy;
  const foot = el('div', 'formfoot'); foot.appendChild(msg); foot.appendChild(send); form.appendChild(foot);
  app.appendChild(el('p', 'hint', t('kqPrivacy')));
  form.addEventListener('submit', function (e) { e.preventDefault(); kqSubmit(trap.value); });
}
function kqFail(key) { KQ.msg = t(key); kqDraw(); }
function kqSubmit(trapValue) {
  if (KQ.busy) return;
  const name = KQ.name.trim();
  if (name.length < 2) return kqFail('suNameBad');
  if (!KQ.ally) return kqFail('kqErrAlliance');
  const tp = {};
  for (let i = 0; i < KV_TYPES.length; i++) { const v = KQ.troops[KV_TYPES[i][0]]; if (v.tg == null || v.tier == null) return kqFail('fErrTroops'); tp[KV_TYPES[i][0]] = { tg: v.tg, tier: v.tier }; }
  if (KQ.avail == null) return kqFail('kvErrAvail');
  KQ.busy = true; KQ.msg = null; kqDraw();
  API.rpc('kq_submit', { p_server: KQ.server, p_token: KQ.token, p_name: name, p_prev: KQ.showPrev ? KQ.prev.trim() : '', p_alliance: KQ.ally, p_troops: tp, p_avail: KQ.avail, p_hp: trapValue || '', p_ms: Date.now() - KQ.shownAt }).then(function (r) {
    KQ.busy = false;
    if (r && r.ok) { KQ.done = { name: name, status: r.status }; kqDraw(); }
    else kqFail(KQ_ERR[r && r.error] || 'suErr_server');
  }).catch(function () { KQ.busy = false; kqFail('suErr_net'); });
}
