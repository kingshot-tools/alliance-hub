/* buffs.js - Buffs for players: the poll of the week and the players chosen. Every group of alliances has its own rules (set by leadership). */
const BF_DEF = { slots_normal: 3, slots_busy: 5, rest_weeks: 1, mode: 'poll', visibility: 'public', destinations: true,
  poll: { auto: true, open_dow: 1, open_time: '00:00', close_dow: 5, close_time: '01:00', votes_normal: 7, votes_busy: 5, close_when_full: true } };
function bfSettings(g) { const s = (g && g.settings) || {}; return Object.assign({}, BF_DEF, s, { poll: Object.assign({}, BF_DEF.poll, s.poll || {}) }); }
function bfKey(n) { return String(n || '').toLowerCase().replace(/[\s_.'’\-]/g, ''); }
function bfDay(d) { return d + 'T00:00:00Z'; }

let BF = null;
function renderBuffs(server) {
  const app = document.getElementById('app'); app.textContent = ''; app.classList.add('narrow');
  if (!BF || BF.server !== server) BF = { server: server, gid: null, shownAt: Date.now(), name: '', msg: null, busy: false };
  const box = el('div'); app.appendChild(box); box.appendChild(el('p', 'muted', t('loading')));
  DB.communityByNumber(server).then(function (c) {
    if (!c) throw new Error('nosrv');
    BF.community = c;
    return Promise.all([API.get('/bf_groups?select=id,name,alliance_ids,settings&community_id=eq.' + encodeURIComponent(c.id) + '&order=created_at'), DB.alliances(c.id)]);
  }).then(function (x) {
    BF.groups = x[0]; BF.allies = {}; x[1].forEach(function (a) { BF.allies[a.id] = a.tag; });
    if (!BF.groups.length) { box.textContent = ''; box.appendChild(el('h1', '', t('bfTitle'))); box.appendChild(el('p', 'muted', t('bfNotSetup'))); acHomeCard(box, BF.community); return; }
    if (!BF.gid || !BF.groups.some(function (g) { return g.id === BF.gid; })) BF.gid = BF.groups[0].id;
    return loadBuffsRound().then(function () { drawBuffs(); });
  }).catch(function (e) { box.textContent = ''; box.appendChild(e.message === 'nosrv' ? el('p', 'msg err', t('srvNotFound')) : loadFail(e)); });
}
function bfGroup() { return BF.groups.filter(function (g) { return g.id === BF.gid; })[0]; }
function loadBuffsRound() {
  return API.rpc('bf_round_ensure', { p_group: BF.gid }).then(function (rid) {
    BF.rid = rid;
    return Promise.all([API.rpc('bf_status', { p_round: rid }), API.get('/bf_votes?select=player_name,voted_at&round_id=eq.' + encodeURIComponent(rid) + '&order=voted_at'),
      API.get('/bf_picks?select=player_name,dest_alliance_id&round_id=eq.' + encodeURIComponent(rid) + '&order=created_at')]);
  }).then(function (y) { BF.st = y[0]; BF.votes = y[1]; BF.picks = y[2]; BF.shownAt = Date.now(); });
}
function drawBuffs() {
  const app = document.getElementById('app'); app.textContent = ''; app.classList.add('narrow');
  const g = bfGroup(), s = bfSettings(g), st = BF.st || {};
  app.appendChild(el('h1', '', t('bfTitle')));
  if (BF.groups.length > 1) {
    const row = el('div', 'chips'); row.setAttribute('role', 'radiogroup');
    BF.groups.forEach(function (x) { row.appendChild(swChip(x.name, x.id === BF.gid, function () { BF.gid = x.id; BF.msg = null; loadBuffsRound().then(drawBuffs).catch(function (e) { app.appendChild(loadFail(e)); }); })); });
    app.appendChild(row);
  } else app.appendChild(el('p', 'muted', g.name));
  const tags = (g.alliance_ids || []).map(function (id) { return BF.allies[id]; }).filter(Boolean).join(' · ');
  app.appendChild(el('p', 'muted', t('bfWeek', { d: st.week_start || '' }) + (tags ? ' · ' + tags : '')));

  // state of the poll
  let line = '', cls = 'warn';
  if (st.reason === 'none') line = t('bfNoBuffs');
  else if (st.mode === 'manual') line = t('bfManual');
  else if (st.open) { line = t('bfOpenNow') + (st.closes_at ? ' ' + t('bfClosesAt', { t: fmtUtc(st.closes_at) }) : ''); cls = 'ok'; }
  else if (st.reason === 'not_yet') line = t('bfClosedNow') + ' ' + t('bfOpensAt', { t: fmtUtc(st.opens_at) });
  else if (st.reason === 'full') line = t('bfFull');
  else if (st.reason === 'hand_closed') line = t('bfHandClosed');
  else line = t('bfClosedNow');
  app.appendChild(el('p', 'status ' + cls, line));
  if (st.reason !== 'none') app.appendChild(el('p', 'muted', t('bfSlots', { n: st.slots }) + (s.rest_weeks > 0 ? ' ' + t('bfRest', { n: s.rest_weeks }) : '')));

  const poll = st.mode !== 'manual' && st.reason !== 'none';
  if (poll) {
    const c = el('div', 'card'); app.appendChild(c);
    c.appendChild(el('strong', '', t('bfVotes', { n: st.count, m: st.limit })));
    const bar = el('div', 'bfprog'); const fill = el('span'); fill.style.width = Math.min(100, Math.round(100 * st.count / Math.max(1, st.limit))) + '%'; bar.appendChild(fill); c.appendChild(bar);
    if (!BF.votes.length) c.appendChild(el('p', 'muted', t('bfNoVotes')));
    else { const ol = el('ol', 'bflist'); BF.votes.forEach(function (v) { ol.appendChild(el('li', '', v.player_name)); }); c.appendChild(ol); }
    if (st.open) {
      const form = el('form', 'bfform'); form.noValidate = true;
      form.appendChild(el('label', 'lbl', t('bfYourName')));
      const nm = document.createElement('input'); nm.type = 'text'; nm.maxLength = 40; nm.value = BF.name; nm.autocomplete = 'off'; nm.autocapitalize = 'off'; nm.spellcheck = false; nm.setAttribute('aria-label', t('bfYourName'));
      nm.addEventListener('input', function () { BF.name = nm.value; }); form.appendChild(nm);
      const trap = document.createElement('input'); trap.type = 'text'; trap.name = 'website'; trap.tabIndex = -1; trap.autocomplete = 'off'; trap.className = 'trap'; trap.setAttribute('aria-hidden', 'true'); form.appendChild(trap);
      const msg = el('p', 'msg' + (BF.msg ? ' ' + BF.msg.kind : ''), BF.msg ? BF.msg.text : ''); msg.setAttribute('role', 'status'); msg.hidden = !BF.msg; form.appendChild(msg);
      const send = el('button', 'send', BF.busy ? t('bfSending') : t('bfVote')); send.type = 'submit'; send.disabled = BF.busy; form.appendChild(send);
      form.addEventListener('submit', function (e) { e.preventDefault(); submitBuffsVote(trap.value); });
      c.appendChild(form);
    }
  }
  // players chosen
  if (st.reason !== 'none') {
    const c = el('div', 'card'); app.appendChild(c); c.appendChild(el('strong', '', t('bfChosen')));
    if (s.visibility === 'leaders') c.appendChild(el('p', 'muted', t('bfHidden')));
    else if (!BF.picks.length) c.appendChild(el('p', 'muted', t('bfNoPicks')));
    else {
      const ol = el('ol', 'bflist');
      BF.picks.forEach(function (p) {
        const li = el('li'); li.appendChild(el('span', '', p.player_name));
        const a = s.destinations && p.dest_alliance_id ? BF.allies[p.dest_alliance_id] : '';
        if (a) li.appendChild(el('span', 'chip', t('bfTravelsTo', { a: a })));
        ol.appendChild(li);
      });
      c.appendChild(ol);
    }
  }
}
const BF_ERR = { empty: 'bfErrEmpty', too_long: 'bfErrLong', too_fast: 'bfErrFast', busy: 'bfErrBusy', closed: 'bfClosedNow', full: 'bfFull', none: 'bfNoBuffs', not_eligible: 'bfNotEligible', no_poll: 'bfErrServer', need_code: 'acNeedShort' };
function submitBuffsVote(trap) {
  if (BF.busy) return;
  const name = BF.name.trim();
  if (!name) { BF.msg = { text: t('bfErrEmpty'), kind: 'err' }; return drawBuffs(); }
  BF.busy = true; BF.msg = null; drawBuffs();
  API.rpc('bf_vote', { p_round: BF.rid, p_name: name, p_hp: trap || '', p_ms: Date.now() - BF.shownAt }).then(function (r) {
    BF.busy = false;
    if (r && r.ok) { BF.msg = { text: t(r.duplicate ? 'bfAlready' : 'bfThanks', { n: name }), kind: 'ok' }; if (!r.duplicate) BF.name = ''; }
    else BF.msg = { text: t(BF_ERR[r && r.error] || 'bfErrServer'), kind: 'err' };
    return loadBuffsRound();
  }).catch(function () { BF.busy = false; BF.msg = BF.msg || { text: t('bfErrNet'), kind: 'err' }; }).then(drawBuffs);
}
