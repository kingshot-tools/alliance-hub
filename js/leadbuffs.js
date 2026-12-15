/* leadbuffs.js - Buffs for leadership (English only): rules of each group, the week (poll, chosen players, who travelled) and tracking. */
let LB = null;
const BF_DOW = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const BF_STAT = { planned: 'Planned', travelled: 'Travelled', missed: 'Did not travel' };
function bfMonday(d) { const x = new Date(d.getTime()); x.setUTCHours(0, 0, 0, 0); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x; }
function bfISO(d) { return d.toISOString().slice(0, 10); }
function bfAddDays(iso, n) { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return bfISO(d); }
function bfErrText(e) { return String((e && e.message) || e || 'error').slice(0, 160); }

function renderLeadBuffs(server) {
  const app = document.getElementById('app'); app.textContent = '';
  if (!LB || LB.server !== server) LB = { server: server, tab: 'week', gid: null, msg: null, newGroup: false };
  leadGate(app, function () {
    app.appendChild(el('p', 'muted', t('loading')));
    DB.communityByNumber(server).then(function (c) {
      if (!c) throw new Error('nosrv');
      LB.community = c;
      return Promise.all([API.rpc('can_manage', { p_community: c.id, p_alliance: null }), DB.alliances(c.id), API.get('/bf_groups?select=id,name,alliance_ids,settings&community_id=eq.' + encodeURIComponent(c.id) + '&order=created_at')]).then(function (x) {
        return Promise.all(x[1].map(function (a) { return x[0] ? true : API.rpc('can_manage', { p_community: c.id, p_alliance: a.id }); })).then(function (oks) { x.push(oks); return x; });
      });
    }).then(function (x) {
      const mine = {}; x[1].forEach(function (a, i) { mine[a.id] = !!x[3][i]; });
      if (!x[0] && !x[3].some(Boolean)) throw new Error('This login is not leadership of server ' + server + '.');
      /* a leader manages the groups whose alliances he leads all of */
      x[2] = x[2].filter(function (g) { return x[0] || ((g.alliance_ids || []).length && g.alliance_ids.every(function (id) { return mine[id]; })); });
      x[1] = x[1].filter(function (a) { return x[0] || mine[a.id]; });
      LB.allies = x[1]; LB.tag = {}; x[1].forEach(function (a) { LB.tag[a.id] = a.tag; });
      LB.groups = x[2];
      if (!LB.groups.some(function (g) { return g.id === LB.gid; })) LB.gid = LB.groups.length ? LB.groups[0].id : null;
      if (!LB.groups.length) LB.newGroup = true;
      return LB.gid ? loadLB() : null;
    }).then(function () { drawLB(); }).catch(function (e) { app.textContent = ''; app.appendChild(e.message === 'nosrv' ? el('p', 'msg err', t('srvNotFound')) : el('p', 'msg err', e.status === 401 ? 'Please log in again.' : bfErrText(e))); });
  });
}
function LBG() { return LB.groups.filter(function (g) { return g.id === LB.gid; })[0]; }
/* this week's round and the history of the group (last 30 weeks) */
function loadLB() {
  return API.rpc('bf_round_ensure', { p_group: LB.gid }).then(function (rid) {
    return API.get('/bf_rounds?select=id,week_start,week_type,hand_state,rule_all,rule_allow&group_id=eq.' + encodeURIComponent(LB.gid) + '&order=week_start.desc&limit=30').then(function (rounds) {
      LB.rid = rid; LB.rounds = rounds; LB.round = rounds.filter(function (r) { return r.id === rid; })[0];
      const ids = rounds.map(function (r) { return r.id; }).join(',');
      API.rpc('pl_list', { p_community: LB.community.id }).then(function (l) { const ids = (LBG().alliance_ids || []); LB.roster = (l || []).filter(function (p) { return p.status === 'approved' && (!ids.length || ids.indexOf(p.alliance_id) !== -1); }).map(function (p) { return { name: p.name, tag: p.tag }; }); }).catch(function () { LB.roster = []; });
      return Promise.all([API.rpc('bf_status', { p_round: rid }),
        API.get('/bf_picks?select=id,round_id,player_name,name_key,dest_alliance_id,status&round_id=in.(' + ids + ')&order=created_at'),
        API.get('/bf_votes?select=id,round_id,player_name,name_key,voted_at&round_id=in.(' + ids + ')&order=voted_at')]);
    });
  }).then(function (y) {
    LB.st = y[0]; LB.picksAll = y[1]; LB.votesAll = y[2];
    LB.picks = y[1].filter(function (p) { return p.round_id === LB.rid; }).map(function (p) { return { name: p.player_name, dest: p.dest_alliance_id, status: p.status }; });
    LB.dirty = false;
  });
}
function reloadLB(msg) { return loadLB().then(function () { LB.msg = msg ? { text: msg, kind: 'ok' } : null; drawLB(); }); }
function lbFail(e) { LB.msg = { text: 'Not saved: ' + bfErrText(e), kind: 'err' }; drawLB(); }

function drawLB() {
  const app = document.getElementById('app'); app.textContent = ''; app.classList.add('wide');
  app.appendChild(el('h1', '', 'Buffs · server ' + LB.server));
  if (LB.msg) { const m = el('p', 'msg ' + LB.msg.kind, LB.msg.text); m.setAttribute('role', 'status'); app.appendChild(m); }
  const row = el('div', 'chips');
  LB.groups.forEach(function (g) { row.appendChild(swChip(g.name, g.id === LB.gid && !LB.newGroup, function () { LB.gid = g.id; LB.newGroup = false; LB.msg = null; loadLB().then(drawLB).catch(lbFail); })); });
  row.appendChild(swChip('+ New group', LB.newGroup, function () { LB.newGroup = true; LB.msg = null; drawLB(); }));
  app.appendChild(row);
  if (LB.newGroup) return lbNewGroup(app);
  const tabs = el('div', 'tabs'); tabs.setAttribute('role', 'tablist');
  [['week', 'This week'], ['rules', 'Rules'], ['track', 'Tracking']].forEach(function (x) {
    const b = el('button', 'tab', x[1]); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(LB.tab === x[0]));
    b.addEventListener('click', function () { LB.tab = x[0]; LB.msg = null; drawLB(); }); tabs.appendChild(b);
  });
  app.appendChild(tabs);
  const body = el('div', LB.tab === 'track' ? '' : 'lbgrid'); app.appendChild(body);
  (LB.tab === 'rules' ? lbRules : LB.tab === 'track' ? lbTrack : lbWeek)(body);
}

/* ------------------------------------------------------------------ helpers */
function lbField(parent, label, node, hint) { const w = el('div', 'fld'); w.appendChild(el('label', 'lbl', label)); w.appendChild(node); if (hint) w.appendChild(el('p', 'hint', hint)); parent.appendChild(w); return node; }
function lbNum(v, min, max) { const i = document.createElement('input'); i.type = 'number'; i.min = min; i.max = max; i.value = v; i.inputMode = 'numeric'; return i; }
function lbSel(opts, v) { const s = document.createElement('select'); opts.forEach(function (o) { const e = document.createElement('option'); e.value = o[0]; e.textContent = o[1]; if (String(o[0]) === String(v)) e.selected = true; s.appendChild(e); }); return s; }
function lbTime(v) { const i = document.createElement('input'); i.type = 'time'; i.value = v; return i; }
function lbAllyBoxes(parent, selected) {
  const box = el('div', 'checks'); const cbs = [];
  LB.allies.forEach(function (a) { const l = el('label', 'chk'); const cb = document.createElement('input'); cb.type = 'checkbox'; cb.value = a.id; cb.checked = selected.indexOf(a.id) !== -1; cbs.push(cb); l.appendChild(cb); l.appendChild(el('span', '', ' ' + a.tag + (a.name ? ' · ' + a.name : ''))); box.appendChild(l); });
  parent.appendChild(box); return function () { return cbs.filter(function (c) { return c.checked; }).map(function (c) { return c.value; }); };
}
function lbNewGroup(app) {
  const c = el('div', 'card'); app.appendChild(c); c.appendChild(el('strong', '', 'New group'));
  c.appendChild(el('p', 'hint', 'A group is a set of alliances that share the buffs. One alliance alone is a group too. Rules can be changed after.'));
  const nm = document.createElement('input'); nm.type = 'text'; nm.maxLength = 60; nm.placeholder = 'e.g. VAL + ICE'; lbField(c, 'Name', nm);
  c.appendChild(el('label', 'lbl', 'Alliances in this group')); const got = lbAllyBoxes(c, []);
  const msg = el('p', 'msg err'); msg.hidden = true; c.appendChild(msg);
  const b = el('button', 'btn', 'Create group'); b.type = 'button'; c.appendChild(b);
  b.addEventListener('click', function () {
    const name = nm.value.trim(), ids = got();
    if (name.length < 2) { msg.textContent = 'Write a name.'; msg.hidden = false; return; }
    if (!ids.length) { msg.textContent = 'Choose at least one alliance.'; msg.hidden = false; return; }
    b.disabled = true;
    API.request('POST', '/bf_groups', { community_id: LB.community.id, name: name, alliance_ids: ids, settings: {} }, { Prefer: 'return=representation' }).then(function (r) {
      LB.groups.push(r[0]); LB.gid = r[0].id; LB.newGroup = false; LB.tab = 'rules'; return loadLB();
    }).then(function () { LB.msg = { text: 'Group created. Check the rules below.', kind: 'ok' }; drawLB(); }).catch(function (e) { b.disabled = false; msg.textContent = 'Not created: ' + bfErrText(e); msg.hidden = false; });
  });
}

/* ------------------------------------------------------------------ Rules */
function lbRules(body) {
  const g = LBG(), s = bfSettings(g), p = s.poll;
  const rg = el('div', 'rulesgrid'); body.appendChild(rg);
  const c = el('div', 'card'); rg.appendChild(c);
  const nm = document.createElement('input'); nm.type = 'text'; nm.maxLength = 60; nm.value = g.name; lbField(c, 'Group name', nm);
  c.appendChild(el('label', 'lbl', 'Alliances that share the buffs')); const got = lbAllyBoxes(c, g.alliance_ids);
  c.appendChild(el('p', 'hint', 'Players of these alliances can vote. If you also want players to travel to a specific alliance, turn on the option below.'));
  const dest = lbSel([['1', 'Yes, each chosen player gets a destination alliance'], ['0', 'No, no destination']], s.destinations ? '1' : '0'); lbField(c, 'Destination alliance', dest);
  const sn = lbNum(s.slots_normal, 0, 30); lbField(c, 'Players who get buffs in a normal week', sn);
  const sb = lbNum(s.slots_busy, 0, 30); lbField(c, 'Players who get buffs in a busy week', sb, 'A busy week is one when the server has an event that needs more buffs. You choose the week type in "This week".');
  const rest = lbNum(s.rest_weeks, 0, 52); lbField(c, 'Rest weeks after travelling', rest, '0 = a player can get buffs every week. 1 = a player who travelled cannot be chosen the next week. A buff counts only when the player is marked Travelled.');
  const vis = lbSel([['public', 'Everyone sees the chosen players'], ['leaders', 'Only leadership sees them']], s.visibility); lbField(c, 'Who sees the chosen players', vis);
  const mode = lbSel([['poll', 'A poll: players write their own name'], ['manual', 'Leadership writes the names']], s.mode); lbField(c, 'How are players chosen', mode);
  const pc = el('div', 'card'); rg.appendChild(pc); pc.appendChild(el('strong', '', 'Poll rules (UTC)'));
  const auto = lbSel([['1', 'Opens and closes by itself'], ['0', 'Leadership opens and closes it by hand']], p.auto ? '1' : '0'); lbField(pc, 'Opening', auto);
  const od = lbSel(BF_DOW.slice(1).map(function (d, i) { return [i + 1, d]; }), p.open_dow), ot = lbTime(p.open_time);
  const r1 = el('div', 'row2'); r1.appendChild(od); r1.appendChild(ot); lbField(pc, 'Opens', r1);
  const cd = lbSel(BF_DOW.slice(1).map(function (d, i) { return [i + 1, d]; }), p.close_dow), ct = lbTime(p.close_time);
  const r2 = el('div', 'row2'); r2.appendChild(cd); r2.appendChild(ct); lbField(pc, 'Closes', r2, 'The week starts on Monday 00:00 UTC. The poll is always closed when the week ends.');
  const vn = lbNum(p.votes_normal, 1, 200); lbField(pc, 'Votes accepted in a normal week', vn);
  const vb = lbNum(p.votes_busy, 1, 200); lbField(pc, 'Votes accepted in a busy week', vb);
  const full = lbSel([['1', 'Yes, when the votes are full'], ['0', 'No, keep it open until the closing time']], p.close_when_full ? '1' : '0'); lbField(pc, 'Close the poll early', full);
  const sync = function () { pc.hidden = mode.value !== 'poll'; od.disabled = ot.disabled = cd.disabled = ct.disabled = auto.value === '0'; };
  mode.addEventListener('change', sync); auto.addEventListener('change', sync); sync();
  const foot = el('div', 'card rulesfoot'); body.appendChild(foot);
  const msg = el('p', 'msg err'); msg.hidden = true; foot.appendChild(msg);
  const bar = el('div', 'btnrow'); foot.appendChild(bar);
  const save = el('button', 'btn', 'Save rules'); save.type = 'button'; bar.appendChild(save);
  const del = el('button', 'btn ghost', 'Delete group'); del.type = 'button'; bar.appendChild(del);
  save.addEventListener('click', function () {
    const ids = got(); if (!ids.length) { msg.textContent = 'Choose at least one alliance.'; msg.hidden = false; return; }
    if (nm.value.trim().length < 2) { msg.textContent = 'Write a name.'; msg.hidden = false; return; }
    const n = function (i) { return Number(i.value); };
    const body2 = { name: nm.value.trim(), alliance_ids: ids, settings: { slots_normal: n(sn), slots_busy: n(sb), rest_weeks: n(rest), mode: mode.value, visibility: vis.value, destinations: dest.value === '1',
      poll: { auto: auto.value === '1', open_dow: n(od), open_time: ot.value || '00:00', close_dow: n(cd), close_time: ct.value || '01:00', votes_normal: n(vn), votes_busy: n(vb), close_when_full: full.value === '1' } } };
    save.disabled = true; msg.hidden = true;
    API.patch('/bf_groups?id=eq.' + encodeURIComponent(g.id), body2).then(function (r) {
      if (!r || !r[0]) throw new Error('not saved (no permission?)');
      Object.assign(g, r[0]); return reloadLB('Rules saved.');
    }).catch(function (e) { save.disabled = false; msg.textContent = 'Not saved: ' + bfErrText(e); msg.hidden = false; });
  });
  del.addEventListener('click', function () {
    uiConfirm('Delete the group "' + g.name + '" with all its votes and history? This cannot be undone.', () => { API.del('/bf_groups?id=eq.' + encodeURIComponent(g.id)).then(function () {
      LB.groups = LB.groups.filter(function (x) { return x.id !== g.id; }); LB.gid = LB.groups.length ? LB.groups[0].id : null; LB.newGroup = !LB.gid;
      return LB.gid ? loadLB() : null;
    }).then(function () { LB.msg = { text: 'Group deleted.', kind: 'ok' }; drawLB(); }).catch(lbFail); }); });
}

/* ------------------------------------------------------------------ history helpers */
/* per player (by key): last travelled week, counts */
function lbStats() {
  const wk = {}; LB.rounds.forEach(function (r) { wk[r.id] = r.week_start; });
  const P = {};
  function get(key, name) { if (!P[key]) P[key] = { key: key, name: name, tr: 0, ms: 0, vn: 0, last: null, lastDest: null, wk: {} }; return P[key]; }
  const picked = {};
  LB.picksAll.forEach(function (p) {
    const x = get(p.name_key, p.player_name), w = wk[p.round_id]; picked[p.round_id + '|' + p.name_key] = 1;
    x.wk[w] = p.status === 'travelled' ? 'T' : p.status === 'missed' ? 'M' : 'P';
    if (p.status === 'travelled') { x.tr++; if (!x.last || w > x.last) { x.last = w; x.lastDest = p.dest_alliance_id; } }
    if (p.status === 'missed') x.ms++;
  });
  LB.votesAll.forEach(function (v) { const x = get(v.name_key, v.player_name), w = wk[v.round_id]; if (!picked[v.round_id + '|' + v.name_key]) { x.vn++; if (!x.wk[w]) x.wk[w] = 'V'; } });
  return P;
}
function lbBlocked(p, rest, weekStart) { if (!p || !p.last || rest < 1) return false; return bfAddDays(p.last, (rest + 1) * 7) > weekStart; }

/* ------------------------------------------------------------------ This week */
function lbWeek(body) {
  const g = LBG(), s = bfSettings(g), r = LB.round, st = LB.st || {}, P = lbStats();
  // chosen players of earlier weeks that nobody confirmed
  const wk = {}; LB.rounds.forEach(function (x) { wk[x.id] = x.week_start; });
  const open = LB.picksAll.filter(function (p) { return p.status === 'planned' && p.round_id !== LB.rid && wk[p.round_id] < r.week_start; });
  if (open.length) { const b = el('div', 'banner warn'); b.appendChild(el('span', '', open.length + ' chosen player(s) of earlier weeks are not confirmed (travelled or not). ')); const a = el('a', '', 'Confirm them'); a.href = '#'; a.addEventListener('click', function (e) { e.preventDefault(); LB.tab = 'track'; drawLB(); }); b.appendChild(a); body.appendChild(b); }

  const c = el('div', 'card'); body.appendChild(c);
  c.appendChild(el('strong', '', 'Week of ' + r.week_start));
  const line = st.reason === 'none' ? 'No buffs this week.' : st.mode === 'manual' ? 'Leadership writes the names (no poll).' : st.open ? 'Poll is open.' + (st.closes_at ? ' Closes ' + fmtUtc(st.closes_at) + '.' : '')
    : st.reason === 'not_yet' ? 'Poll is closed. Opens ' + fmtUtc(st.opens_at) + '.' : st.reason === 'full' ? 'Poll is full.' : st.reason === 'hand_closed' ? 'Poll is closed by hand.' : 'Poll is closed.';
  c.appendChild(el('p', 'status ' + (st.open ? 'ok' : 'warn'), line + ' Votes ' + st.count + '/' + st.limit + ' · ' + st.slots + ' players get buffs.'));
  const wt = lbSel([['normal', 'Normal week (' + s.slots_normal + ' players)'], ['busy', 'Busy week (' + s.slots_busy + ' players)'], ['none', 'No buffs this week']], r.week_type); lbField(c, 'Week type', wt, 'The type stays for the next weeks until you change it.');
  wt.addEventListener('change', function () { patchRound({ week_type: wt.value }, 'Week type saved.'); });
  if (s.mode === 'poll') {
    const bar = el('div', 'btnrow');
    [['', 'Follow the rules'], ['open', 'Open now'], ['closed', 'Close now']].forEach(function (x) {
      const b = el('button', 'btn' + ((r.hand_state || '') === x[0] ? '' : ' ghost'), x[1]); b.type = 'button';
      b.addEventListener('click', function () { patchRound({ hand_state: x[0] || null }, 'Saved.'); }); bar.appendChild(b);
    });
    lbField(c, 'Poll', bar);
    if (LB.allowFor !== LB.rid) { LB.allowFor = LB.rid; LB.allow = (r.rule_allow || []).slice(); }
    const ra = el('div', 'allowbox'); (function () {
      const nm = {}; (LB.roster || []).forEach(function (p) { nm[bfKey(p.name)] = p.name; });
      const ch = el('div', 'chips mini'); ra.appendChild(ch);
      LB.allow.forEach(function (k, i) { const x = el('button', 'chipbtn', (nm[k] || k) + ' ✕'); x.type = 'button'; x.setAttribute('aria-label', 'Remove ' + (nm[k] || k)); x.addEventListener('click', function () { LB.allow.splice(i, 1); drawLB(); }); ch.appendChild(x); });
      if (!LB.allow.length) ch.appendChild(el('span', 'muted', 'Nobody added.'));
      const ap = el('button', 'btn small', '+ Add players'); ap.type = 'button'; ra.appendChild(ap);
      ap.addEventListener('click', function () { uiPick({ title: 'Players allowed to vote this week', roster: LB.roster || [], selected: LB.allow.map(function (k) { return nm[k] || k; }), onSave: function (names) { LB.allow = names.map(bfKey).filter(Boolean); drawLB(); } }); });
    })();
    const all = lbSel([['0', 'Rule on'], ['1', 'Rule off for everyone this week']], r.rule_all ? '1' : '0');
    if (s.rest_weeks > 0) {
      const w = el('div', 'row2'); w.appendChild(all); lbField(c, 'Rest rule this week', w);
      lbField(c, 'Allow these players anyway', ra, 'Players who may vote this week although they rest. Press Save rest rule to keep the list.');
      const sv = el('button', 'btn ghost', 'Save rest rule'); sv.type = 'button'; c.appendChild(sv);
      sv.addEventListener('click', function () { patchRound({ rule_all: all.value === '1', rule_allow: LB.allow.slice() }, 'Saved.'); });
    }
  }

  // votes
  const vc = el('div', 'card'); body.appendChild(vc);
  const votes = LB.votesAll.filter(function (v) { return v.round_id === LB.rid; });
  vc.appendChild(el('strong', '', 'Votes (' + votes.length + ')'));
  if (s.mode !== 'poll') vc.appendChild(el('p', 'muted', 'This group has no poll. Write the chosen players below.'));
  else if (!votes.length) vc.appendChild(el('p', 'muted', 'No votes yet.'));
  else {
    const tb = el('table', 'bftbl'); const hd = el('tr'); ['Player', 'Last buff', ''].forEach(function (h) { hd.appendChild(el('th', '', h)); }); tb.appendChild(hd);
    votes.forEach(function (v) {
      const tr = el('tr'), p = P[v.name_key], blocked = lbBlocked(p, s.rest_weeks, r.week_start) && !r.rule_all && (r.rule_allow || []).indexOf(v.name_key) === -1;
      const td = el('td'); td.appendChild(el('span', '', v.player_name)); if (blocked) td.appendChild(el('span', 'chip warn', 'resting')); tr.appendChild(td);
      tr.appendChild(el('td', 'muted', p && p.last ? p.last : 'never'));
      const ac = el('td', 'acts');
      const pick = el('button', 'btn small', 'Choose'); pick.type = 'button'; pick.disabled = LB.picks.some(function (x) { return bfKey(x.name) === v.name_key; });
      pick.addEventListener('click', function () { if (LB.picks.length >= st.slots) { LB.msg = { text: 'All ' + st.slots + ' places are taken. Remove a chosen player first.', kind: 'err' }; return drawLB(); } LB.picks.push({ name: v.player_name, dest: lbDefaultDest(), status: 'planned' }); LB.dirty = true; drawLB(); });
      const rn = el('button', 'btn small ghost', 'Rename'); rn.type = 'button';
      rn.addEventListener('click', function () { uiPrompt('New name', v.player_name, function (n) { if (!n.trim()) return; API.patch('/bf_votes?id=eq.' + encodeURIComponent(v.id), { player_name: n.trim() }).then(function () { return reloadLB('Renamed.'); }).catch(lbFail); }); });
      const rm = el('button', 'btn small ghost', 'Remove'); rm.type = 'button';
      rm.addEventListener('click', function () { API.del('/bf_votes?id=eq.' + encodeURIComponent(v.id)).then(function () { return reloadLB('Vote removed.'); }).catch(lbFail); });
      ac.appendChild(pick); ac.appendChild(rn); ac.appendChild(rm); tr.appendChild(ac); tb.appendChild(tr);
    });
    const w = el('div', 'tblwrap'); w.appendChild(tb); vc.appendChild(w);
  }

  // chosen
  const cc = el('div', 'card'); body.appendChild(cc);
  cc.appendChild(el('strong', '', 'Chosen players (' + LB.picks.length + ' of ' + st.slots + ')'));
  cc.appendChild(el('p', 'hint', 'Mark Travelled once the player has travelled. Only travelled players start their rest. Mark Did not travel for the ones who were chosen but did not go: they are tracked and do not rest.'));
  LB.picks.forEach(function (p, i) {
    const row = el('div', 'pickrow'); row.appendChild(el('strong', '', p.name));
    if (s.destinations) { const d = lbSel([['', 'Destination?']].concat((g.alliance_ids || []).map(function (id) { return [id, LB.tag[id] || '?']; })), p.dest || ''); d.addEventListener('change', function () { p.dest = d.value || null; LB.dirty = true; }); row.appendChild(d); }
    const sl = lbSel(Object.keys(BF_STAT).map(function (k) { return [k, BF_STAT[k]]; }), p.status); sl.addEventListener('change', function () { p.status = sl.value; LB.dirty = true; }); row.appendChild(sl);
    const x = el('button', 'btn small ghost', 'Remove'); x.type = 'button'; x.addEventListener('click', function () { LB.picks.splice(i, 1); LB.dirty = true; drawLB(); }); row.appendChild(x);
    cc.appendChild(row);
  });
  const addp = el('button', 'btn small', '+ Add players'); addp.type = 'button'; cc.appendChild(addp);
  addp.addEventListener('click', function () {
    uiPick({ title: 'Choose the players (' + st.slots + ' places)', roster: LB.roster || [], selected: LB.picks.map(function (p) { return p.name; }), max: st.slots, onSave: function (names) {
      const old = {}; LB.picks.forEach(function (p) { old[bfKey(p.name)] = p; });
      LB.picks = names.map(function (n) { return old[bfKey(n)] || { name: n, dest: lbDefaultDest(), status: 'planned' }; }); LB.dirty = true; drawLB();
    } });
  });
  const sv = el('button', 'btn', 'Save chosen players'); sv.type = 'button'; cc.appendChild(sv);
  sv.addEventListener('click', function () {
    sv.disabled = true;
    API.rpc('bf_save_picks', { p_round: LB.rid, p_picks: LB.picks.map(function (p) { return { name: p.name, dest: p.dest || null, status: p.status }; }) }).then(function (x) {
      if (!x || !x.ok) throw new Error(x && x.error === 'too_many' ? 'Too many players: this week has ' + x.limit + ' places.' : x && x.error === 'bad_picks' ? 'A name is empty or twice in the list.' : 'not saved');
      return reloadLB('Chosen players saved.');
    }).catch(function (e) { sv.disabled = false; lbFail(e); });
  });
}
function lbDefaultDest() { const g = LBG(); return g.alliance_ids.length === 1 ? g.alliance_ids[0] : null; }
function patchRound(body, ok) { API.patch('/bf_rounds?id=eq.' + encodeURIComponent(LB.rid), body).then(function (r) { if (!r || !r[0]) throw new Error('not saved'); return reloadLB(ok); }).catch(lbFail); }

/* ------------------------------------------------------------------ Tracking */
function lbTrack(body) {
  const g = LBG(), s = bfSettings(g), P = lbStats(), cur = LB.round.week_start;
  const weeks = []; for (let i = 7; i >= 0; i--) weeks.push(bfAddDays(cur, -7 * i));
  // to confirm
  const wk = {}; LB.rounds.forEach(function (x) { wk[x.id] = x.week_start; });
  const open = LB.picksAll.filter(function (p) { return p.status === 'planned' && wk[p.round_id] < cur; });
  if (open.length) {
    const c = el('div', 'card'); body.appendChild(c); c.appendChild(el('strong', 'warntxt', 'Chosen, but not confirmed (' + open.length + ')'));
    c.appendChild(el('p', 'hint', 'Did they travel? Until you answer they are not counted.'));
    open.forEach(function (p) {
      const row = el('div', 'pickrow'); row.appendChild(el('strong', '', p.player_name)); row.appendChild(el('span', 'muted', wk[p.round_id] + (p.dest_alliance_id ? ' · ' + LB.tag[p.dest_alliance_id] : '')));
      [['travelled', 'Travelled'], ['missed', 'Did not travel']].forEach(function (x) { const b = el('button', 'btn small' + (x[0] === 'missed' ? ' ghost' : ''), x[1]); b.type = 'button'; b.addEventListener('click', function () { API.patch('/bf_picks?id=eq.' + encodeURIComponent(p.id), { status: x[0] }).then(function () { return reloadLB('Saved.'); }).catch(lbFail); }); row.appendChild(b); });
      c.appendChild(row);
    });
  }
  const c = el('div', 'card'); body.appendChild(c);
  const tools = el('div', 'row2'); const q = document.createElement('input'); q.type = 'search'; q.placeholder = 'Search a player'; q.value = LB.q || '';
  const af = lbSel([['', 'All destinations']].concat((g.alliance_ids || []).map(function (id) { return [id, LB.tag[id] || '?']; })), LB.af || '');
  tools.appendChild(q); if (s.destinations) tools.appendChild(af); c.appendChild(tools);
  const out = el('div'); c.appendChild(out);
  function draw() {
    out.textContent = ''; LB.q = q.value; LB.af = af.value;
    const list = Object.keys(P).map(function (k) { return P[k]; }).filter(function (p) { return p.tr + p.ms + p.vn > 0; })
      .filter(function (p) { return !q.value.trim() || p.key.indexOf(bfKey(q.value)) !== -1; })
      .filter(function (p) { return !af.value || p.lastDest === af.value; })
      .sort(function (a, b) { return (b.ms - a.ms) || (b.tr - a.tr) || a.name.localeCompare(b.name); });
    if (!list.length) { out.appendChild(el('p', 'muted', 'No records yet. They appear when you save chosen players.')); return; }
    const tb = el('table', 'bftbl'); const hd = el('tr');
    ['Player', 'Travelled', 'Did not travel', 'Voted, not chosen', 'Last travelled', 'Can be chosen again'].forEach(function (h) { hd.appendChild(el('th', '', h)); });
    weeks.forEach(function (w) { hd.appendChild(el('th', 'wk', w.slice(5))); }); tb.appendChild(hd);
    list.forEach(function (p) {
      const tr = el('tr'); tr.appendChild(el('td', '', p.name)); tr.appendChild(el('td', '', String(p.tr))); tr.appendChild(el('td', p.ms ? 'warntxt' : '', String(p.ms))); tr.appendChild(el('td', '', String(p.vn)));
      tr.appendChild(el('td', 'muted', p.last ? p.last + (p.lastDest && LB.tag[p.lastDest] ? ' · ' + LB.tag[p.lastDest] : '') : '-'));
      const again = p.last && s.rest_weeks > 0 ? bfAddDays(p.last, (s.rest_weeks + 1) * 7) : null;
      tr.appendChild(el('td', again && again > cur ? 'warntxt' : 'muted', again && again > cur ? 'from ' + again : 'now'));
      weeks.forEach(function (w) { const v = p.wk[w]; tr.appendChild(el('td', 'cell ' + (v || ''), v === 'T' ? '✓' : v === 'M' ? '✗' : v === 'P' ? '…' : v === 'V' ? 'v' : '')); });
      tb.appendChild(tr);
    });
    const w = el('div', 'tblwrap'); w.appendChild(tb); out.appendChild(w);
    out.appendChild(el('p', 'hint', '✓ travelled · ✗ chosen, did not travel · … chosen, not confirmed · v voted, not chosen. Columns are weeks (Monday, month-day, UTC).'));
  }
  q.addEventListener('input', draw); af.addEventListener('change', draw); draw();

  // add an old record
  const h = el('div', 'card'); body.appendChild(h); h.appendChild(el('strong', '', 'Add a past record'));
  h.appendChild(el('p', 'hint', 'To bring in the history from before the hub. Choose any date of the week.'));
  const d = document.createElement('input'); d.type = 'date'; d.value = bfAddDays(cur, -7); lbField(h, 'Date in that week', d);
  const nm = document.createElement('input'); nm.type = 'text'; nm.maxLength = 40; lbField(h, 'Player', nm);
  const dd = lbSel([['', '-']].concat((g.alliance_ids || []).map(function (id) { return [id, LB.tag[id] || '?']; })), lbDefaultDest() || ''); if (s.destinations) lbField(h, 'Travelled to', dd);
  const ss = lbSel(Object.keys(BF_STAT).map(function (k) { return [k, BF_STAT[k]]; }), 'travelled'); lbField(h, 'Result', ss);
  const msg = el('p', 'msg err'); msg.hidden = true; h.appendChild(msg);
  const b = el('button', 'btn', 'Add record'); b.type = 'button'; h.appendChild(b);
  b.addEventListener('click', function () {
    if (!d.value || !nm.value.trim()) { msg.textContent = 'Choose the date and write the player.'; msg.hidden = false; return; }
    b.disabled = true; msg.hidden = true;
    API.rpc('bf_round_ensure', { p_group: LB.gid, p_week: d.value }).then(function (rid) {
      return API.request('POST', '/bf_picks?on_conflict=round_id,name_key', { round_id: rid, player_name: nm.value.trim(), dest_alliance_id: dd.value || null, status: ss.value }, { Prefer: 'resolution=merge-duplicates,return=minimal' });
    }).then(function () { return reloadLB('Record added.'); }).catch(function (e) { b.disabled = false; msg.textContent = 'Not added: ' + bfErrText(e); msg.hidden = false; });
  });
}
