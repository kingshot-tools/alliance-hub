/* player.js - players have their own account (in-game name + server + password). They register once, choosing their alliance;
   the leadership of that alliance confirms them. Until then (and when rejected) they see nothing. Everything of a server needs this gate,
   except the server list and the Rally Countdown. */
const PL = { me: {} };       // PL.me[server] = the answer of pl_me, kept while the page is open

/* the gate. then(me) runs when the person is a leader or an approved player of this server. */
function playerGate(server, app, then) {
  app.textContent = '';
  if (!server) { app.appendChild(el('p', 'msg err', t('plNoServer'))); const a = el('a', 'btn', t('srvOther')); a.href = '#/'; app.appendChild(a); return; }
  window.LOGIN_SERVER = String(server);
  API.hasSession().then(function (ok) {
    if (!ok) return plLoginOrRegister(app, server);
    if (API.mustChange()) return drawChangePw(app, function () { route(); }, true);
    return API.rpc('pl_me', { p_server: server }).then(function (me) {
      PL.me[server] = me; Shell.setMe(server, me);
      if (me.status === 'leader' || me.status === 'approved') { window.PL_NAME = me.name || ''; return then(me); }
      plWaiting(app, server, me);
    });
  }).catch(function (e) { app.textContent = ''; app.appendChild(e && e.status === 401 ? el('p', 'msg err', t('plAgain')) : loadFail(e)); });
}

function plLoginOrRegister(app, server) {
  const wrap = el('div', 'plgate'); app.appendChild(wrap);
  wrap.appendChild(el('h1', '', t('srvName', { n: server })));
  wrap.appendChild(el('p', 'muted', t('plIntro')));
  const tabs = el('div', 'tabs'); tabs.setAttribute('role', 'tablist'); wrap.appendChild(tabs);
  const body = el('div'); wrap.appendChild(body);
  let mode = 'login';
  function draw() {
    tabs.textContent = ''; body.textContent = '';
    [['login', t('plLogin')], ['reg', t('plRegister')]].forEach(function (x) {
      const b = el('button', 'tab', x[1]); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(mode === x[0]));
      b.addEventListener('click', function () { mode = x[0]; draw(); }); tabs.appendChild(b);
    });
    if (mode === 'login') loginForm(body, { keep: true }, route); else plRegisterForm(body, server);
  }
  draw();
}

const PL_ERR = { name_taken: 'plErrTaken', bad_password: 'plErrPw', bad_name: 'plErrName', busy: 'plErrBusy', too_fast: 'plErrFast', bad_alliance: 'plErrAlliance', no_server: 'plNoServer', blocked: 'plErrBusy' };
function plRegisterForm(host, server) {
  const c = el('div', 'card login'); host.appendChild(c);
  c.appendChild(el('p', 'muted', t('plRegIntro')));
  c.appendChild(el('label', 'lbl', t('plName')));
  const nm = document.createElement('input'); nm.type = 'text'; nm.maxLength = 30; nm.autocomplete = 'off'; nm.autocapitalize = 'off'; nm.spellcheck = false; c.appendChild(nm);
  c.appendChild(el('label', 'lbl', t('plAlliance')));
  const al = document.createElement('select'); c.appendChild(al); al.appendChild(new Option('…', ''));
  c.appendChild(el('label', 'lbl', t('plPassword')));
  const p1 = document.createElement('input'); p1.type = 'password'; p1.autocomplete = 'new-password'; p1.maxLength = 72; c.appendChild(pwEye(p1));
  c.appendChild(el('label', 'lbl', t('plPassword2')));
  const p2 = document.createElement('input'); p2.type = 'password'; p2.autocomplete = 'new-password'; p2.maxLength = 72; c.appendChild(pwEye(p2));
  c.appendChild(el('p', 'hint', t('plPwWarn')));
  const trap = document.createElement('input'); trap.type = 'text'; trap.name = 'website'; trap.tabIndex = -1; trap.autocomplete = 'off'; trap.className = 'trap'; trap.setAttribute('aria-hidden', 'true'); c.appendChild(trap);
  const msg = el('p', 'msg err'); msg.hidden = true; msg.setAttribute('role', 'status'); c.appendChild(msg);
  const b = el('button', 'send', t('plRegBtn')); b.type = 'button'; c.appendChild(b);
  const t0 = Date.now();
  DB.communityByNumber(server).then(function (co) {
    if (!co) throw new Error('nosrv'); return DB.alliances(co.id);
  }).then(function (list) { list.forEach(function (a) { al.appendChild(new Option(a.tag + (a.name ? ' · ' + a.name : ''), a.id)); }); if (list.length === 1) al.value = list[0].id; })
    .catch(function () { msg.textContent = t('plErrNet'); msg.hidden = false; });
  function fail(k) { msg.textContent = t(k); msg.hidden = false; b.disabled = false; }
  b.addEventListener('click', function () {
    msg.hidden = true;
    if (nm.value.trim().length < 2) return fail('plErrName');
    if (!al.value) return fail('plErrAlliance');
    if (p1.value.length < 8) return fail('plErrPw');
    if (p1.value !== p2.value) return fail('plErrMatch');
    b.disabled = true;
    API.rpc('pl_register', { p_server: server, p_alliance: al.value, p_name: nm.value, p_password: p1.value, p_hp: trap.value, p_ms: Date.now() - t0 }).then(function (r) {
      if (!r || !r.ok) return fail(PL_ERR[r && r.error] || 'plErrNet');
      return API.loginEmail(nm.value, server).then(function (addr) {
        return fetch(API.authBase() + '/token?grant_type=password', { method: 'POST', headers: { apikey: APP_CONFIG.supabaseKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: addr, password: p1.value }) });
      }).then(function (x) { return x.json(); }).then(function (j) {
        window.LOGIN_EMAIL = nm.value.trim();
        if (j && j.access_token) { API.setSession(j, true); route(); } else { fail('plErrNet'); }
      });
    }).catch(function () { fail('plErrNet'); });
  });
}

/* logged in, but not confirmed (or rejected, or not registered here) */
function plWaiting(app, server, me) {
  app.textContent = '';
  const c = el('div', 'card plwait'); app.appendChild(c);
  if (me.status === 'pending') {
    c.appendChild(el('h1', '', t('plWaitTitle')));
    c.appendChild(el('p', '', t('plWaitText', { a: me.tag || '' })));
    const r = el('button', 'btn', t('plRefresh')); r.type = 'button'; r.addEventListener('click', route); c.appendChild(r);
  } else if (me.status === 'rejected') {
    c.appendChild(el('h1', '', t('plRejTitle'))); c.appendChild(el('p', '', t('plRejText')));
  } else if (me.status === 'removed') {
    c.appendChild(el('h1', '', t('plRemTitle'))); c.appendChild(el('p', '', t('plRemText')));
  } else {
    c.appendChild(el('h1', '', t('plNoneTitle'))); c.appendChild(el('p', '', t('plNoneText', { n: server })));
  }
  const o = el('button', 'btn ghost', t('navLogout')); o.type = 'button'; o.addEventListener('click', function () { API.logout(); route(); }); c.appendChild(o);
}

/* ---- leadership: Players page (English only) ---- */
let LP = null;
function renderLeadPlayers(server) {
  const app = document.getElementById('app'); app.textContent = '';
  if (!LP || LP.server !== server) LP = { server: server, ally: 'all', msg: null };
  leadGate(app, function () {
    app.appendChild(el('p', 'muted', t('loading')));
    DB.communityByNumber(server).then(function (c) {
      if (!c) throw new Error('nosrv'); LP.c = c; return Promise.all([API.rpc('pl_list', { p_community: c.id }), API.rpc('pl_move_list', { p_community: c.id }).catch(function () { return []; }),
        API.rpc('kv_history', { p_community: c.id }).catch(function () { return []; }), API.rpc('kv_aliases', { p_community: c.id }).catch(function () { return []; }), Faces.load(server), API.rpc('fm_counts', { p_community: c.id }).catch(function () { return []; })]);
    }).then(function (x) { LP.list = x[0]; LP.moves = x[1] || []; LP.fm = {}; (x[5] || []).forEach(function (r) { LP.fm[r.player_id] = r.tests; }); lpHistory(x[2], x[3]); drawLeadPlayers(); })
      .catch(function (e) { app.textContent = ''; app.appendChild(e.message === 'nosrv' ? el('p', 'msg err', t('srvNotFound')) : loadFail(e)); });
  });
}
/* reliability = how often a player came when he was put in a KvK rally; only leadership sees it */
function lpHistory(rows, aliases) {
  const alias = KVR.aliasMap((aliases || []).map(function (a) { return { key: a.name_key, prev: a.prev_name }; }));
  LP.hist = KVR.history((rows || []).map(function (r) { return { key: r.name_key, name: r.player_name, present: !!r.present, event: r.event_id }; }), alias);
}
function lpMoves(app) {
  const mv = (LP.moves || []); if (!mv.length) return;
  const c = el('div', 'card'); app.appendChild(c); c.appendChild(el('h2', 'sub', 'Alliance move requests (' + mv.length + ')'));
  mv.forEach(function (m) {
    const r = el('div', 'mvrow'); c.appendChild(r);
    r.appendChild(el('strong', '', m.name)); r.appendChild(el('span', 'muted', '  ' + m.from_tag + ' → ' + m.to_tag + (m.kind === 'temporary' ? ' until ' + m.until : ' for good')));
    if (m.note) r.appendChild(el('p', 'muted', '"' + m.note + '"'));
    const bar = el('div', 'btnrow'); r.appendChild(bar);
    function go(label, ok, cls) { const b = el('button', 'btn small ' + cls, label); b.type = 'button'; bar.appendChild(b);
      b.addEventListener('click', function () { b.disabled = true; API.rpc('pl_move_decide', { p_move: m.id, p_approve: ok }).then(function () { return Promise.all([API.rpc('pl_list', { p_community: LP.c.id }), API.rpc('pl_move_list', { p_community: LP.c.id })]); })
        .then(function (x) { LP.list = x[0]; LP.moves = x[1]; drawLeadPlayers(); }).catch(function (e) { LP.msg = { title: 'Not done', text: String(e.message || e) }; drawLeadPlayers(); }); }); }
    if (m.can_approve) go('Accept into ' + m.to_tag, true, ''); else r.appendChild(el('p', 'muted', 'The leaders of ' + m.to_tag + ' decide.'));
    go('Decline', false, 'danger');
  });
}
function drawLeadPlayers() {
  const app = document.getElementById('app'); app.textContent = ''; app.classList.add('plwide');
  app.appendChild(el('h1', '', 'Players · server ' + LP.server));
  app.appendChild(el('p', 'muted', 'Players register with their in-game name and alliance. Confirm only people you know are in your alliance. Until you confirm, a person sees nothing of the site.'));
  if (LP.msg) { const m = el('div', 'card copybox'); m.appendChild(el('strong', '', LP.msg.title)); m.appendChild(el('p', '', LP.msg.text)); if (LP.msg.pw) { const code = el('code', '', LP.msg.pw); m.appendChild(code); } app.appendChild(m); }
  lpMoves(app);
  const tags = []; LP.list.forEach(function (p) { if (tags.indexOf(p.tag) === -1) tags.push(p.tag); });
  if (tags.length > 1) { const row = el('div', 'chips'); [['all', 'All']].concat(tags.map(function (x) { return [x, x]; })).forEach(function (x) { row.appendChild(swChip(x[1], LP.ally === x[0], function () { LP.ally = x[0]; drawLeadPlayers(); })); }); app.appendChild(row); }
  const inAlly = LP.list.filter(function (p) { return (LP.ally === 'all' || p.tag === LP.ally) && (!LP.noTest || (p.status === 'approved' && !(LP.fm && LP.fm[p.id]))); });
  { const nt = el('label', 'fmchk lpnotest'); const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!LP.noTest; cb.addEventListener('change', function () { LP.noTest = cb.checked; drawLeadPlayers(); }); nt.appendChild(cb); nt.appendChild(el('span', '', 'Show only players who never did a formation test')); app.appendChild(nt); }
  if (!inAlly.length) { app.appendChild(el('p', 'muted', 'Nobody has registered yet. Send your players the link of the site and ask them to choose Register.')); return; }
  const sf = el('div', 'fld'); const sl = el('label', 'lbl srchrow', 'Search a player'); const si = document.createElement('input'); si.type = 'search'; si.value = LP.q || ''; si.placeholder = 'Type part of a name'; si.autocomplete = 'off';
  sl.appendChild(si); sf.appendChild(sl); app.appendChild(sf);
  const card = el('div', 'card'); app.appendChild(card);
  si.addEventListener('input', function () { LP.q = si.value; fillPlayers(); });
  fillPlayers();
  function fillPlayers() {
  card.textContent = '';
  const q = String(LP.q || '').trim().toLowerCase();
  const shown = inAlly.filter(function (p) { return !q || p.name.toLowerCase().indexOf(q) !== -1; });
  if (!shown.length) { card.appendChild(el('p', 'muted', 'No player matches "' + LP.q + '".')); return; }
  const groups = [['pending', 'Waiting for your confirmation'], ['approved', 'Confirmed'], ['rejected', 'Rejected'], ['removed', 'Removed (only owners see this list)']];
  groups.forEach(function (g) {
    const rows = shown.filter(function (p) { return p.status === g[0]; }); if (!rows.length) return;
    card.appendChild(el('h2', 'sub', g[1] + ' (' + rows.length + ')'));
    const grid = el('div', 'plgrid'); card.appendChild(grid);
    rows.forEach(function (p) {
      const r = el('div', 'acrow'); grid.appendChild(r);
      const h = el('div', 'ev-head'); const nm = el('span', 'nmgrp'); nm.appendChild(Faces.el(LP.server, KVR.key(p.name), p.name)); nm.appendChild(el('strong', '', p.name)); h.appendChild(nm); h.appendChild(el('span', 'chip', p.tag));
      const hs = p.status === 'approved' && LP.hist ? LP.hist[KVR.key(p.name)] : null;
      if (hs && hs.assigned) h.appendChild(el('span', 'chip rel ' + (hs.rate >= 0.8 ? 'ok' : hs.rate < 0.5 ? 'warn' : ''), 'Reliability ' + Math.round(hs.rate * 100) + '% (' + hs.present + '/' + hs.assigned + ')'));
      if (p.status === 'approved' && LP.fm) { const n = LP.fm[p.id] || 0; h.appendChild(el('span', 'chip fmtests ' + (n ? 'ok' : 'warn'), n ? 'Formation test: ' + n : 'No formation test yet')); }
      r.appendChild(h);
      const bar = el('div', 'btnrow'); r.appendChild(bar);
      function act(label, cls, fn, confirmText) {
        const b = el('button', 'btn ' + cls, label); b.type = 'button';
        b.addEventListener('click', function () { const run = function () { b.disabled = true; fn().then(function (res) { return afterPlayerAction(res, p); }).catch(function (e) { LP.msg = { title: 'Not done', text: e.message || 'Error' }; drawLeadPlayers(); }); }; if (confirmText) uiConfirm(confirmText, run); else run(); });
        bar.appendChild(b);
      }
      if (p.status === 'removed') {
        act('Restore', '', function () { return API.rpc('pl_restore', { p_player: p.id }); }, 'Restore ' + p.name + '? He gets his access back with all his data.');
        act('Delete for good', 'small danger', function () { return API.rpc('pl_purge', { p_player: p.id }); }, 'Delete ' + p.name + ' for good? The account and all his data (Bear Hunt log, formation tests) are deleted and cannot be restored. The name becomes free.');
        return;
      }
      if (p.status !== 'approved') act('Confirm', '', function () { return API.rpc('pl_decide', { p_player: p.id, p_approve: true }); });
      if (p.status === 'pending') act('Reject', 'small', function () { return API.rpc('pl_decide', { p_player: p.id, p_approve: false }); });
      if (p.status === 'approved') act('New password', 'small', function () { const pw = plTempPassword(); return API.rpc('pl_reset_password', { p_player: p.id, p_password: pw }).then(function (res) { if (res && res.ok) res.pw = pw; return res; }); });
      act('Remove', 'small danger', function () { return API.rpc('pl_remove', { p_player: p.id }).then(function (res) { if (res && res.kept) res.removedName = p.name; return res; }); }, 'Remove ' + p.name + (p.status === 'approved' ? ' from the alliance? He loses access at once. His data is kept and an owner can restore him.' : '? The request is deleted and the name becomes free.'));
    });
  });
  }
}
function afterPlayerAction(res, p) {
  LP.msg = res && res.removedName ? { title: res.removedName + ' was removed', text: 'He has no access any more. An owner can restore him from the Removed list.' } : res && res.pw ? { title: 'Temporary password for ' + p.name, text: 'Give it to the player. It is shown only now. He must choose his own password at the next login.', pw: res.pw } : null;
  return API.rpc('pl_list', { p_community: LP.c.id }).then(function (list) { LP.list = list; drawLeadPlayers(); });
}
function plTempPassword() {
  const a = 'abcdefghjkmnpqrstuvwxyz23456789'; const x = new Uint8Array(12); crypto.getRandomValues(x); let s = ''; x.forEach(function (v) { s += a[v % a.length]; }); return s;
}
