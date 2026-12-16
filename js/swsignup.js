/* swsignup.js - Swordland: the weekly sign-up of a player (legion, teleports, squad power). Calls sw_signup in the database. */
let SW = null;
function swKey(id) { return 'hub_sw_' + id; }
function swStored(id) { try { return JSON.parse(localStorage.getItem(swKey(id)) || 'null'); } catch (e) { return null; } }
function swStore(id, v) { try { if (v) localStorage.setItem(swKey(id), JSON.stringify(v)); else localStorage.removeItem(swKey(id)); } catch (e) {} }
/* "12500000", "12.5m", "800k" -> number. Returns -1 when it is not a number. */
function parseSquad(txt) {
  const s = String(txt || '').trim().toLowerCase().replace(/\s/g, '');
  if (!s) return 0;
  const m = s.match(/^([\d.,]+)([km])?$/);
  if (!m) return -1;
  let n;
  if (m[2]) n = parseFloat(m[1].replace(',', '.')) * (m[2] === 'k' ? 1e3 : 1e6);
  else n = parseInt(m[1].replace(/[.,]/g, ''), 10);
  return isFinite(n) && n >= 0 && n <= 2e9 ? Math.round(n) : -1;
}
function swTypeName(ty) { return ty === 'Summit' ? t('swSummit') : ty === 'Showdown' ? t('swShowdown') : ''; }
function swHourTxt(h) { h = String(h || '').trim(); return h && !/utc/i.test(h) ? h + ' UTC' : h; }

function initSwSignup(ev) {
  if (!SW || SW.eventId !== ev.id) { SW = { eventId: ev.id, name: '', prev: '', showPrev: false, legion: null, tele: 0, squad: '', token: null, saved: null, shownAt: Date.now(), busy: false, msg: null }; if (window.PL_NAME) SW.name = window.PL_NAME; }
  SW.ev = ev; SW.shownAt = Date.now();
  const st = swStored(ev.id), app = document.getElementById('app');
  if (st && st.token) {
    API.rpc('sw_my_answer', { p_event: ev.id, p_name: st.name, p_token: st.token }).then(function (r) {
      if (r && r.ok) { SW.token = st.token; SW.saved = r.name; SW.name = r.name; SW.legion = r.legion; SW.tele = r.tele || 0; SW.squad = r.squad ? String(r.squad) : ''; }
      else swStore(ev.id, null);
    }).catch(function () {}).then(function () { if (location.hash.indexOf(ev.id) !== -1) drawSwSignup(app); });
  } else drawSwSignup(app);
}

function swChip(label, on, fn) {
  const b = el('button', 'chipbtn', label); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(on)); b.addEventListener('click', fn); return b;
}
function swCard(titleKey) { const c = el('div', 'card'); c.appendChild(el('label', 'lbl', t(titleKey))); return c; }

function drawSwSignup(app) {
  app.textContent = ''; app.classList.add('narrow');
  const ev = SW.ev, st = regState(ev), open = st === 'open';
  const back = el('a', 'back', t('back')); back.href = RS && RS.server ? '#/' + RS.server + '/' : '#/'; app.appendChild(back);
  app.appendChild(el('h1', '', ev.name));
  if ((ev.settings || {}).date) app.appendChild(el('p', 'muted', (ev.settings || {}).date + ' UTC'));
  const status = st === 'open' ? (ev.closes_at ? t('fStOpen', { t: fmtUtc(ev.closes_at) }) : '') : st === 'soon' ? t('fStBefore', { t: fmtUtc(ev.opens_at) }) : t('fStClosed');
  if (status) app.appendChild(el('p', 'status ' + (open ? 'ok' : 'warn'), status));
  if (st === 'published') { const pl = el('a', 'btn', t('plSee')); pl.href = '#/' + (RS.server ? RS.server + '/' : '') + 'p/' + ev.id; app.appendChild(pl); }
  app.appendChild(el('p', 'muted', t('suIntro')));
  if (SW.saved) app.appendChild(el('p', 'msg ok', t('rgYouAre', { n: SW.saved })));

  const form = el('form', 'regform'); form.noValidate = true; app.appendChild(form);
  const left = el('div', 'col'), right = el('div', 'col'); form.appendChild(left); form.appendChild(right);

  let c = swCard('suName');
  const nm = document.createElement('input'); nm.type = 'text'; nm.maxLength = 30; nm.value = SW.name; nm.autocomplete = 'off'; nm.autocapitalize = 'off'; nm.spellcheck = false; nm.setAttribute('aria-label', t('suName'));
  nm.addEventListener('input', function () { SW.name = nm.value; }); c.appendChild(nm);
  const trap = document.createElement('input'); trap.type = 'text'; trap.name = 'website'; trap.tabIndex = -1; trap.autocomplete = 'off'; trap.className = 'trap'; trap.setAttribute('aria-hidden', 'true'); c.appendChild(trap);
  const pv = el('button', 'linkbtn', t('suPrev') + ' ' + t('suPrevOpt')); pv.type = 'button'; pv.addEventListener('click', function () { SW.showPrev = !SW.showPrev; drawSwSignup(app); }); c.appendChild(pv);
  if (SW.showPrev) {
    const pi = document.createElement('input'); pi.type = 'text'; pi.maxLength = 30; pi.value = SW.prev; pi.autocomplete = 'off'; pi.setAttribute('aria-label', t('suPrev'));
    pi.addEventListener('input', function () { SW.prev = pi.value; }); c.appendChild(pi);
  }
  left.appendChild(c);

  c = swCard('suPresent'); const lg = el('div', 'chips col1'); lg.setAttribute('role', 'radiogroup');
  [0, 1].forEach(function (i) {
    const ty = (ev.settings.types || [])[i];
    if (ty === 'Not playing') return;
    const label = t('legion', { n: i + 1 }) + (swTypeName(ty) ? ' · ' + swTypeName(ty) : '') + ((ev.settings.hours || [])[i] ? ' · ' + swHourTxt(ev.settings.hours[i]) : '');
    lg.appendChild(swChip(label, SW.legion === i + 1, function () { SW.legion = i + 1; drawSwSignup(app); }));
  });
  lg.appendChild(swChip(t('suNotPresent'), SW.legion === 0, function () { SW.legion = 0; drawSwSignup(app); }));
  c.appendChild(lg); left.appendChild(c);

  if (SW.legion > 0) {
    c = swCard('suTeleQ'); const tg = el('div', 'chips col1'); tg.setAttribute('role', 'radiogroup');
    for (let i = 1; i <= 5; i++) (function (i) { tg.appendChild(swChip(t('suTele' + i), SW.tele === i, function () { SW.tele = i; drawSwSignup(app); })); })(i);
    c.appendChild(tg); right.appendChild(c);
    c = swCard('suSquad'); c.appendChild(el('p', 'hint', t('suSquadOpt') + ' · ' + t('suSquadHelp')));
    const sq = document.createElement('input'); sq.type = 'text'; sq.inputMode = 'decimal'; sq.maxLength = 16; sq.value = SW.squad; sq.autocomplete = 'off'; sq.setAttribute('aria-label', t('suSquad'));
    sq.addEventListener('input', function () { SW.squad = sq.value; }); c.appendChild(sq); right.appendChild(c);
  }

  const msg = el('p', 'msg' + (SW.msg ? ' ' + SW.msg.kind : ''), SW.msg ? SW.msg.text : ''); msg.setAttribute('role', 'status'); msg.hidden = !SW.msg;
  const send = el('button', 'send', SW.busy ? t('suSending') : SW.saved ? t('suChange') : t('suSend')); send.type = 'submit'; send.disabled = !open || SW.busy;
  const foot = el('div', 'formfoot'); foot.appendChild(msg); foot.appendChild(send); form.appendChild(foot);
  form.addEventListener('submit', function (e) { e.preventDefault(); submitSw(trap.value); });
}

const SW_ERR = { closed: 'fErrClosed', too_fast: 'suErr_too_fast', busy: 'suErr_busy', bad_name: 'suNameBad', name_taken: 'fErrNameTaken', bad_legion: 'suPickLegion', bad_tele: 'suPickTele', bad_squad: 'suErr_bad_squad', full_event: 'suErr_full', not_member: 'plErrMember' };
function swMsg(key, kind, vars) { SW.msg = key ? { text: t(key, vars), kind: kind || 'err' } : null; }

function submitSw(trapValue) {
  const app = document.getElementById('app');
  if (SW.busy) return;
  const name = SW.name.trim();
  if (name.length < 2) { swMsg('suNameBad'); return drawSwSignup(app); }
  if (SW.legion === null) { swMsg('suPickLegion'); return drawSwSignup(app); }
  if (SW.legion > 0 && !SW.tele) { swMsg('suPickTele'); return drawSwSignup(app); }
  const squad = SW.legion > 0 ? parseSquad(SW.squad) : 0;
  if (squad < 0) { swMsg('suErr_bad_squad'); return drawSwSignup(app); }
  SW.busy = true; swMsg(null); drawSwSignup(app);
  const was = !!SW.saved;
  API.rpc('sw_signup', { p_event: SW.eventId, p_name: name, p_prev: SW.showPrev ? SW.prev.trim() : '', p_legion: SW.legion, p_tele: SW.legion > 0 ? SW.tele : null, p_squad: squad,
                         p_token: SW.token, p_hp: trapValue || '', p_ms: Date.now() - SW.shownAt }).then(function (r) {
    SW.busy = false;
    if (r && r.ok) {
      if (r.token && r.token !== 'x') { SW.token = r.token; swStore(SW.eventId, { name: name, token: r.token }); SW.saved = name; SW.prev = ''; SW.showPrev = false; }
      swMsg(SW.legion === 0 ? 'suThanksNo' : (r.updated || was) ? 'suReplaced' : 'suThanks', 'ok', { name: name });
    } else swMsg(SW_ERR[r && r.error] || 'suErr_server');
    drawSwSignup(document.getElementById('app'));
  }).catch(function () { SW.busy = false; swMsg('suErr_net'); drawSwSignup(document.getElementById('app')); });
}
