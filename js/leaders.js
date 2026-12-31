/* leaders.js - who has access to a server (owner only), account creation by in-game name, change of password. English only. */
const LD_ALPHA = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function ldTempPassword() { const a = new Uint32Array(12); crypto.getRandomValues(a); let s = ''; for (let i = 0; i < 12; i++) s += LD_ALPHA[a[i] % LD_ALPHA.length]; return s; }
function ldMsg(e) { return String((e && e.message) || e || 'error').slice(0, 200); }

/* change of password. forced = first login after the owner made / reset the account */
function drawChangePw(app, then, forced) {
  app.textContent = '';
  app.appendChild(el('h1', '', forced ? 'Choose your own password' : 'Change password'));
  const card = el('div', 'card login'); app.appendChild(card);
  if (forced) card.appendChild(el('p', 'hint', 'You are using a temporary password. Choose a new one before you continue. Do not reuse a password you use anywhere important.'));
  card.appendChild(el('label', 'lbl', 'New password (at least 8 characters)'));
  const a = document.createElement('input'); a.type = 'password'; a.autocomplete = 'new-password'; card.appendChild(pwEye(a));
  card.appendChild(el('label', 'lbl', 'Repeat the new password'));
  const b = document.createElement('input'); b.type = 'password'; b.autocomplete = 'new-password'; card.appendChild(pwEye(b));
  const msg = el('p', 'msg err'); msg.hidden = true; card.appendChild(msg);
  const go = el('button', 'send', 'Save password'); go.type = 'button'; card.appendChild(go);
  go.addEventListener('click', function () {
    msg.hidden = false; msg.className = 'msg err';
    if (a.value.length < 8) { msg.textContent = 'At least 8 characters.'; return; }
    if (a.value !== b.value) { msg.textContent = 'The two passwords are different.'; return; }
    go.disabled = true; msg.hidden = true;
    API.changePassword(a.value).then(function () { a.value = b.value = ''; if (then) then(); else { app.textContent = ''; app.appendChild(el('h1', '', 'Password changed')); app.appendChild(el('p', 'msg ok', 'Your new password is saved.')); } })
      .catch(function (e) { go.disabled = false; msg.className = 'msg err'; msg.hidden = false; msg.textContent = 'Not changed: ' + ldMsg(e); });
  });
}
function renderAccount() {
  const app = document.getElementById('app'); app.textContent = ''; app.classList.add('narrow');
  leadGate(app, function () { drawChangePw(app, null, false); });
}

/* ------------------------------------------------------------------ leaders of a server */
let LD = null;
function renderLeaders(server) {
  const app = document.getElementById('app'); app.textContent = ''; app.classList.add('narrow');
  if (!LD || LD.server !== server) LD = { server: server, shown: null, msg: null };
  leadGate(app, function () {
    app.appendChild(el('p', 'muted', t('loading')));
    DB.communityByNumber(server).then(function (c) {
      if (!c) throw new Error('nosrv'); LD.community = c;
      return Promise.all([DB.alliances(c.id), API.rpc('leader_list', { p_community: c.id })]);
    }).then(function (x) { LD.allies = x[0]; LD.list = x[1]; drawLeaders(); })
      .catch(function (e) { app.textContent = ''; app.appendChild(e.message === 'nosrv' ? el('p', 'msg err', t('srvNotFound')) : el('p', 'msg err', /not_allowed|permission/.test(e.message) ? 'Only an owner of server ' + server + ' can manage the leaders.' : ldMsg(e))); });
  });
}
function ldReload(msg, shown) { return API.rpc('leader_list', { p_community: LD.community.id }).then(function (l) { LD.list = l; LD.msg = msg ? { text: msg, kind: 'ok' } : null; if (shown !== undefined) LD.shown = shown; drawLeaders(); }); }
function ldFail(e) { LD.msg = { text: ldMsg(e), kind: 'err' }; drawLeaders(); }
const LD_ERR = { no_server: 'Server not found.', alliance_exists: 'That alliance already exists on this server.', too_many: 'A server can have up to 12 alliances.', bad_alliances: 'Alliance tag: 2 to 8 characters.', not_admin: 'Only an owner can add alliances.', no_user: 'The login account was not found.', bad_name: 'The name needs 2 to 30 characters.', bad_role: 'Bad role.', bad_alliance: 'Bad alliance.', last_owner: 'A server needs at least one owner.',
  duplicate: 'That person already has this access.', self: 'Use "Change password" in your account menu for your own password.', not_by_name: 'This account uses an email login. They must change the password themselves.',
  other_server: 'This person also has access to another server, so the password can only be changed by themselves.', bad_password: 'Password too short.' };

function ldShownBox(parent, s) {
  const c = el('div', 'card'); c.style.borderColor = 'var(--ok)'; parent.appendChild(c);
  c.appendChild(el('strong', '', s.title));
  c.appendChild(el('p', '', 'Send this to the person in a private message. It is shown only now. They must choose their own password at the first login.'));
  const txt = 'Alliance Hub\nSite: ' + location.href.split('#')[0] + '#/' + LD.server + '/lead\nServer: ' + LD.server + '\nName: ' + s.name + (s.password ? '\nTemporary password: ' + s.password : '');
  const pre = el('pre', 'copybox', txt); c.appendChild(pre);
  const row = el('div', 'btnrow'); c.appendChild(row);
  const cp = el('button', 'btn small', 'Copy'); cp.type = 'button'; row.appendChild(cp);
  cp.addEventListener('click', function () { try { navigator.clipboard.writeText(txt).then(function () { cp.textContent = 'Copied'; }); } catch (e) { cp.textContent = 'Select the text and copy it'; } });
  const hide = el('button', 'btn small ghost', 'Done, hide it'); hide.type = 'button'; row.appendChild(hide); hide.addEventListener('click', function () { LD.shown = null; drawLeaders(); });
  (s.notes || []).forEach(function (n) { c.appendChild(el('p', 'msg err', n)); });
}

function drawLeaders() {
  const app = document.getElementById('app'); app.textContent = '';
  app.appendChild(el('h1', '', 'Leaders · server ' + LD.server));
  app.appendChild(el('p', 'hint', 'Owners manage everything, including this list. Leaders run the events and Buffs. A leader can be limited to one alliance (only for events of that alliance). Accounts belong to this server: the same name on another server is a different account.'));
  if (LD.msg) { const m = el('p', 'msg ' + LD.msg.kind, LD.msg.text); m.setAttribute('role', 'status'); app.appendChild(m); }
  if (LD.shown) ldShownBox(app, LD.shown);
  const tag = {}; LD.allies.forEach(function (a) { tag[a.id] = a.tag; });
  const accessOpts = [['', 'All alliances']].concat(LD.allies.map(function (a) { return [a.id, a.tag + ' only']; }));

  const c = el('div', 'card'); app.appendChild(c); c.appendChild(el('strong', '', 'People with access (' + LD.list.length + ')'));
  LD.list.forEach(function (p) {
    const row = el('div', 'pickrow ldrrow'); const nm = el('strong', '', p.name + (p.me ? ' (you)' : '')); row.appendChild(nm);
    const role = lbSel([['leader', 'Leader'], ['owner', 'Owner']], p.role), acc = lbSel(accessOpts, p.alliance_id || '');
    const sync = function () { acc.disabled = role.value === 'owner'; if (role.value === 'owner') acc.value = ''; }; sync(); role.addEventListener('change', sync);
    row.appendChild(role); row.appendChild(acc);
    const save = el('button', 'btn small', 'Save'); save.type = 'button'; row.appendChild(save);
    save.addEventListener('click', function () { API.rpc('leader_set', { p_membership: p.id, p_alliance: acc.value || null, p_role: role.value }).then(function (r) { if (!r.ok) throw new Error(LD_ERR[r.error] || r.error); return ldReload('Saved.'); }).catch(ldFail); });
    if (p.by_name && !p.me) {
      const rs = el('button', 'btn small ghost', 'New password'); rs.type = 'button'; row.appendChild(rs);
      rs.addEventListener('click', function () {
        uiConfirm('Make a new temporary password for ' + p.name + '? Their old password stops working.', () => { const pw = ldTempPassword();
        API.rpc('leader_reset_password', { p_membership: p.id, p_password: pw }).then(function (r) { if (!r.ok) throw new Error(LD_ERR[r.error] || r.error); return ldReload(null, { title: 'New password for ' + p.name, name: p.name, password: pw }); }).catch(ldFail); }); });
    }
    if (!p.me) {
      const rm = el('button', 'btn small ghost', 'Remove'); rm.type = 'button'; row.appendChild(rm);
      rm.addEventListener('click', function () { uiConfirm('Remove ' + p.name + ' from this server?', () => { API.rpc('leader_remove', { p_membership: p.id }).then(function (r) { if (!r.ok) throw new Error(LD_ERR[r.error] || r.error); return ldReload('Removed.'); }).catch(ldFail); }); });
    }
    c.appendChild(row);
  });

  // add
  const f = el('div', 'card'); app.appendChild(f); f.appendChild(el('strong', '', 'Add a person'));
  f.appendChild(el('p', 'hint', 'Use the in-game name. No email is needed. The person logs in with the server number, that name and a temporary password that you send them.'));
  const nm = document.createElement('input'); nm.type = 'text'; nm.maxLength = 30; nm.autocomplete = 'off'; nm.autocapitalize = 'off'; lbField(f, 'In-game name', nm);
  const role = lbSel([['leader', 'Leader (runs events and Buffs)'], ['owner', 'Owner (also manages this list)']], 'leader'); lbField(f, 'Role', role);
  const acc = lbSel(accessOpts, ''); const accw = lbField(f, 'Access (leaders only)', acc);
  role.addEventListener('change', function () { acc.disabled = role.value === 'owner'; if (role.value === 'owner') acc.value = ''; });
  const msg = el('p', 'msg err'); msg.hidden = true; f.appendChild(msg);
  const b = el('button', 'btn', 'Create account'); b.type = 'button'; f.appendChild(b);
  b.addEventListener('click', function () {
    const name = nm.value.trim().replace(/\s+/g, ' ');
    if (name.length < 2 || name.length > 30) { msg.textContent = 'The name needs 2 to 30 characters.'; msg.hidden = false; return; }
    b.disabled = true; msg.hidden = true;
    const pw = ldTempPassword();
    API.rpc('leader_add', { p_community: LD.community.id, p_name: name, p_alliance: acc.value || null, p_role: role.value, p_password: pw })
      .then(function (r) {
        if (!r.ok) throw new Error(LD_ERR[r.error] || r.error);
        return ldReload(null, r.created ? { title: 'Account created for ' + name, name: name, password: pw, notes: [] } : { title: name + ' now has access', name: name, password: null, notes: ['This name already had an account on this server, so its password was not changed.'] });
      }).catch(function (e) { b.disabled = false; msg.textContent = 'Not created: ' + ldMsg(e); msg.hidden = false; });
  });
  { const ac = el('div', 'card'); app.appendChild(ac); ac.appendChild(el('strong', '', 'Alliances (' + LD.allies.length + ')'));
    ac.appendChild(el('p', 'hint', 'Add an alliance of your server. Its players register by picking it, and you can then give it leaders.'));
    const chips = el('div', 'chips'); LD.allies.forEach(function (a) { chips.appendChild(el('span', 'chip', a.tag)); }); ac.appendChild(chips);
    const add = el('div', 'srvadd'); ac.appendChild(add); const ti = document.createElement('input'); ti.type = 'text'; ti.maxLength = 8; ti.placeholder = 'New alliance tag'; ti.autocomplete = 'off'; ti.setAttribute('aria-label', 'New alliance tag');
    const ab = el('button', 'btn small', 'Add alliance'); ab.type = 'button'; add.appendChild(ti); add.appendChild(ab);
    const am = el('p', 'msg err'); am.hidden = true; ac.appendChild(am);
    ab.addEventListener('click', function () {
      ab.disabled = true; am.hidden = true;
      API.rpc('alliance_add', { p_community: LD.community.id, p_tag: ti.value }).then(function (x) {
        if (x && x.ok) return DB.alliances(LD.community.id).then(function (al) { LD.allies = al; LD.msg = { text: ti.value.trim().toUpperCase() + ' was added.', kind: 'ok' }; drawLeaders(); });
        ab.disabled = false; am.hidden = false; am.textContent = LD_ERR[x && x.error] || 'Something went wrong.';
      }).catch(function (e) { ab.disabled = false; am.hidden = false; am.textContent = ldMsg(e); });
    });
  }
}
