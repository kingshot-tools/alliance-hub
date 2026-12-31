/* register.js - Flamedragon registration form. Talks to the database function fd_register (spam checks live there). */
const TIERS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
const TROOPS = [['infantry', 'fInf'], ['cavalry', 'fCav'], ['archer', 'fArc']];
let RS = null;     // form state, kept while the language changes

function newState(eventId) {
  return { eventId: eventId, name: '', ally: '', all: false, hours: [], tele: false, obj: '', troops: { infantry: {}, cavalry: {}, archer: {} },
           token: null, saved: null, shownAt: Date.now(), busy: false, msg: null, loaded: false };
}
function storeKey(id) { return 'hub_reg_' + id; }
function readStore(id) { try { return JSON.parse(localStorage.getItem(storeKey(id)) || 'null'); } catch (e) { return null; } }
function writeStore(id, v) { try { if (v) localStorage.setItem(storeKey(id), JSON.stringify(v)); else localStorage.removeItem(storeKey(id)); } catch (e) {} }

function renderRegister(eventId, server) {
  const app = document.getElementById('app');
  if (!RS || RS.eventId !== eventId) { RS = newState(eventId); if (window.PL_NAME) RS.name = window.PL_NAME; }
  if (server) RS.server = server;
  if (RS.tc && TCV && TCV.id === eventId) { renderTc(TCV.ev, server || TCV.server); return; }
  if (RS.kvk && KV && KV.id === eventId) { renderKvk(KV.ev, server || KV.server); return; }
  if (RS.sw) { drawSwSignup(document.getElementById('app')); return; }
  if (RS.data) { drawRegister(app); return; }
  app.textContent = ''; app.appendChild(el('p', 'muted', t('loading')));
  DB.event(eventId).then(function (ev) {
    if (ev && ev.type === 'triclash') { RS.tc = true; return DB.communityById(ev.community_id).then(function (c) { renderTc(ev, c && c.server_number ? c.server_number : server); }); }
    if (ev && ev.type === 'kvk') { RS.kvk = true; return DB.communityById(ev.community_id).then(function (c) { renderKvk(ev, c && c.server_number ? c.server_number : server); }); }
    if (ev && ev.type === 'swordland') { RS.sw = ev; return DB.communityById(ev.community_id).then(function (c) { if (c && c.server_number) RS.server = c.server_number; initSwSignup(ev); }); }
    if (!ev || ev.type !== 'flamedragon') { app.textContent = ''; app.appendChild(el('p', 'msg err', t('rgNotFound'))); return; }
    return DB.communityById(ev.community_id).then(function (c) {
      if (c && c.server_number) RS.server = c.server_number;
      return DB.alliances(ev.community_id);
    }).then(function (al) {
      RS.data = { ev: ev, alliances: ev.alliance_id ? al.filter(function (a) { return a.id === ev.alliance_id; }) : al };
      RS.shownAt = Date.now();
      const st = readStore(eventId);
      if (st && st.token) {
        return API.rpc('fd_my_registration', { p_event: eventId, p_name: st.name, p_token: st.token }).then(function (r) {
          if (r && r.ok) {
            RS.token = st.token; RS.saved = r.name; RS.name = r.name; RS.ally = r.alliance; RS.all = !!r.all; RS.hours = (r.hours || []).slice();
            RS.tele = !!r.teleport; RS.obj = r.objective;
            TROOPS.forEach(function (x) { const v = (r.troops || {})[x[0]] || {}; RS.troops[x[0]] = { tg: v.tg, tier: v.tier }; });
          } else writeStore(eventId, null);
        }).catch(function () {});
      }
    }).then(function () { return ptPrefill(RS, RS.server || server); }).then(function () { if (location.hash.indexOf(eventId) !== -1) drawRegister(app); });
  }).catch(function (e) { app.textContent = ''; app.appendChild(loadFail(e)); });
}

function chip(label, on, role, fn) {
  const b = el('button', 'chipbtn', label); b.type = 'button'; b.setAttribute('role', role); b.setAttribute('aria-checked', String(on));
  b.addEventListener('click', fn); return b;
}
function card(titleKey, hintKey) {
  const c = el('div', 'card'); c.appendChild(el('label', 'lbl', t(titleKey)));
  if (hintKey) c.appendChild(el('p', 'hint', t(hintKey)));
  return c;
}

function drawRegister(app) {
  app.textContent = '';
  const ev = RS.data.ev, st = regState(ev), open = st === 'open';
  const back = el('a', 'back', t('back')); back.href = RS.server ? '#/' + RS.server + '/' : '#/'; app.appendChild(back);
  app.appendChild(el('h1', '', ev.name));
  const status = st === 'open' ? (ev.closes_at ? t('fStOpen', { t: fmtUtc(ev.closes_at) }) : '') : st === 'soon' ? t('fStBefore', { t: fmtUtc(ev.opens_at) }) : t('fStClosed');
  if (status) app.appendChild(el('p', 'status ' + (open ? 'ok' : 'warn'), status));
  if (RS.saved) app.appendChild(el('p', 'msg ok', t('rgYouAre', { n: RS.saved })));

  if (st === 'published') { const pl = el('a', 'btn', t('plSee')); pl.href = '#/' + (RS.server ? RS.server + '/' : '') + 'p/' + RS.eventId; app.appendChild(pl); }
  const form = el('form', 'regform'); form.noValidate = true; app.appendChild(form);
  const left = el('div', 'col'), right = el('div', 'col'); form.appendChild(left); form.appendChild(right);

  // name (+ hidden trap field for robots)
  let c = card('fGameName');
  const nm = document.createElement('input'); nm.type = 'text'; nm.maxLength = 30; nm.value = RS.name; nm.autocomplete = 'off'; nm.autocapitalize = 'off'; nm.spellcheck = false; nm.setAttribute('aria-label', t('fGameName'));
  nm.addEventListener('input', function () { RS.name = nm.value; });
  c.appendChild(nm);
  const trap = document.createElement('input'); trap.type = 'text'; trap.name = 'website'; trap.tabIndex = -1; trap.autocomplete = 'off'; trap.className = 'trap'; trap.setAttribute('aria-hidden', 'true');
  c.appendChild(trap);
  left.appendChild(c);

  // alliance
  c = card('fAlliance'); const ag = el('div', 'chips'); ag.setAttribute('role', 'radiogroup');
  RS.data.alliances.forEach(function (a) { ag.appendChild(chip(a.tag, RS.ally === a.tag, 'radio', function () { RS.ally = a.tag; drawRegister(app); })); });
  if (RS.data.alliances.length === 1 && !RS.ally) RS.ally = RS.data.alliances[0].tag;
  c.appendChild(ag); left.appendChild(c);

  // objective
  c = card('fObjective', 'fObjHint'); const og = el('div', 'chips'); og.setAttribute('role', 'radiogroup');
  [['max', 'fObjMax'], ['min', 'fObjMin']].forEach(function (o) { og.appendChild(chip(t(o[1]), RS.obj === o[0], 'radio', function () { RS.obj = o[0]; drawRegister(app); })); });
  c.appendChild(og); if (RS.obj === 'min') c.appendChild(el('p', 'hint', t('fObjMinHint'))); left.appendChild(c);

  // availability
  c = card('fAvail', 'fAvailHint'); const vg = el('div', 'chips');
  vg.appendChild(chip(t('fAll'), RS.all, 'checkbox', function () { RS.all = !RS.all; if (RS.all) { RS.hours = []; RS.tele = false; } drawRegister(app); }));
  for (let h = 1; h <= 6; h++) (function (h) {
    vg.appendChild(chip(t('hourN', { n: h }), RS.hours.indexOf(h) !== -1, 'checkbox', function () {
      const i = RS.hours.indexOf(h); if (i === -1) { RS.hours.push(h); RS.all = false; } else RS.hours.splice(i, 1); drawRegister(app);
    }));
  })(h);
  vg.appendChild(chip(t('fTeleport'), RS.tele, 'checkbox', function () { RS.tele = !RS.tele; if (RS.tele) RS.all = false; drawRegister(app); }));
  c.appendChild(vg); c.appendChild(el('p', 'hint', t('fTeleHint'))); right.appendChild(c);

  // troops
  c = card('fTroops'); const tr = el('div', 'troops');
  TROOPS.forEach(function (x) {
    const row = el('div', 'trow'); row.appendChild(el('span', 'tname', t(x[1])));
    const sg = document.createElement('select'); sg.setAttribute('aria-label', t(x[1]) + ' · ' + t('fTG'));
    sg.appendChild(new Option(t('fTG'), ''));
    for (let g = 0; g <= 8; g++) sg.appendChild(new Option(g === 0 ? 'TC30' : 'TG' + g, String(g)));
    sg.value = RS.troops[x[0]].tg == null ? '' : String(RS.troops[x[0]].tg);
    sg.addEventListener('change', function () { RS.troops[x[0]].tg = sg.value === '' ? undefined : Number(sg.value); });
    const si = document.createElement('select'); si.setAttribute('aria-label', t(x[1]) + ' · ' + t('fTier'));
    si.appendChild(new Option(t('fTier'), ''));
    TIERS.forEach(function (r, i) { si.appendChild(new Option('T ' + r, String(i + 1))); });
    si.value = RS.troops[x[0]].tier == null ? '' : String(RS.troops[x[0]].tier);
    si.addEventListener('change', function () { RS.troops[x[0]].tier = si.value === '' ? undefined : Number(si.value); });
    row.appendChild(sg); row.appendChild(si); tr.appendChild(row);
  });
  c.appendChild(tr); ptFormExtras(RS, c); right.appendChild(c);

  const msg = el('p', 'msg' + (RS.msg ? ' ' + RS.msg.kind : ''), RS.msg ? RS.msg.text : ''); msg.setAttribute('role', 'status'); msg.hidden = !RS.msg;
  const send = el('button', 'send', RS.busy ? t('fSending') : RS.saved ? t('rgUpdate') : t('fSend')); send.type = 'submit'; send.disabled = !open || RS.busy;
  const foot = el('div', 'formfoot'); foot.appendChild(msg); foot.appendChild(send); form.appendChild(foot);
  form.addEventListener('submit', function (e) { e.preventDefault(); submitRegister(trap.value); });
}

const REG_ERR = { not_member: 'plErrMember', closed: 'fErrClosed', too_fast: 'fErrTooFast', busy: 'fErrBusy', bad_name: 'fErrBadName', name_taken: 'fErrNameTaken', bad_alliance: 'fErrAlliance',
                  no_avail: 'fErrAvail', no_objective: 'fErrObjective', bad_troops: 'fErrTroops', full_event: 'fErrFullEvent' };
function regMsg(key, kind) { RS.msg = key ? { text: t(key), kind: kind || 'err' } : null; }

function submitRegister(trapValue) {
  const app = document.getElementById('app');
  if (RS.busy) return;
  const name = RS.name.trim();
  if (name.length < 2) { regMsg('fErrName'); return drawRegister(app); }
  if (!RS.ally) { regMsg('fErrAlliance'); return drawRegister(app); }
  if (!RS.obj) { regMsg('fErrObjective'); return drawRegister(app); }
  if (RS.obj === 'max' && !RS.all && !RS.hours.length) { regMsg('fErrAvail'); return drawRegister(app); }
  const tp = {};
  for (let i = 0; i < TROOPS.length; i++) {
    const v = RS.troops[TROOPS[i][0]];
    if (v.tg == null || v.tier == null) { regMsg('fErrTroops'); return drawRegister(app); }
    tp[TROOPS[i][0]] = { tg: v.tg, tier: v.tier };
  }
  RS.busy = true; regMsg(null); drawRegister(app);
  const wasUpdate = !!RS.saved;
  API.rpc('fd_register', {
    p_event: RS.eventId, p_name: name, p_alliance: RS.ally, p_avail: { all: RS.all, hours: RS.hours.slice().sort() }, p_teleport: RS.tele,
    p_objective: RS.obj, p_troops: tp, p_token: RS.token, p_hp: trapValue || '', p_ms: Date.now() - RS.shownAt
  }).then(function (r) {
    RS.busy = false;
    if (r && r.ok) {
      if (r.token && r.token !== 'x') { RS.token = r.token; writeStore(RS.eventId, { name: name, token: r.token }); RS.saved = name; }
      regMsg(r.updated || wasUpdate ? 'rgUpdated' : 'rgSaved', 'ok'); ptAfterRegister(RS, RS.server, tp);
    } else regMsg(REG_ERR[r && r.error] || 'fErrOther');
    drawRegister(document.getElementById('app'));
  }).catch(function () { RS.busy = false; regMsg('fErrNet'); drawRegister(document.getElementById('app')); });
}
