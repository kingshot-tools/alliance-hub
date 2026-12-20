/* leadmodules.js - leadership page "Modules" (English only): each alliance chooses which features and events its players see.
 * Off only hides (nothing is deleted). The Schedule is always on. The database enforces it for events, formation tests and buffs votes. */
const MOD_LIST = [
  ['buffs', 'Buffs', 'Weekly buff vote and the picks', 'Features'],
  ['formation', 'Formation test', 'Players test their troop formations', 'Features'],
  ['rally', 'Rally countdown', 'The rally timer tool', 'Features'],
  ['swordland', 'Swordland', 'Your alliance Swordland events', 'Events'],
  ['flamedragon', 'Flamedragon', 'The shared Flamedragon event', 'Events'],
  ['kvk', 'KvK', 'The shared KvK event', 'Events'],
  ['triclash', 'Tri-Alliance Clash', 'Your alliance Tri-Alliance Clash events', 'Events']
];
function renderLeadModules(server) {
  const app = document.getElementById('app'); app.textContent = '';
  leadGate(app, function () {
    const bk = el('a', 'back', 'Leadership'); bk.href = '#/' + server + '/lead'; app.appendChild(bk);
    app.appendChild(el('h1', '', 'Modules'));
    app.appendChild(el('p', 'muted', 'Choose what the players of an alliance see. Switching something off only hides it: nothing is deleted, and switching it on again brings everything back. Leadership always sees everything.'));
    const box = el('div'); app.appendChild(box); box.appendChild(el('p', 'muted', t('loading')));
    DB.communityByNumber(server).then(function (c) {
      if (!c) throw new Error('nosrv');
      return Promise.all([DB.alliances(c.id), API.rpc('can_manage', { p_community: c.id, p_alliance: null }), API.get('/alliance_modules?select=alliance_id,off&community_id=eq.' + encodeURIComponent(c.id))]).then(function (x) {
        return Promise.all(x[0].map(function (a) { return x[1] ? true : API.rpc('can_manage', { p_community: c.id, p_alliance: a.id }); })).then(function (oks) {
          const al = x[0].filter(function (a, i) { return oks[i]; }), off = {}; x[2].forEach(function (m) { off[m.alliance_id] = m.off || []; });
          if (!al.length) throw new Error('This login is not leadership of server ' + server + '.');
          return { al: al, off: off };
        });
      });
    }).then(function (d) { box.remove(); lmDraw(app, d, d.al[0].id); })
      .catch(function (e) { box.textContent = ''; box.appendChild(e.message === 'nosrv' ? el('p', 'msg err', t('srvNotFound')) : el('p', 'msg err', e.status === 401 ? 'Please log in again.' : (e.message || 'failed'))); });
  });
}
function lmDraw(app, d, aid) {
  let host = document.getElementById('lmhost'); if (host) host.remove(); host = el('div'); host.id = 'lmhost'; app.appendChild(host);
  const cur = d.off[aid] ? d.off[aid].slice() : [], ally = d.al.filter(function (a) { return a.id === aid; })[0];
  if (d.al.length > 1) { const row = el('div', 'chips'); d.al.forEach(function (a) { row.appendChild(swChip(a.tag, a.id === aid, function () { lmDraw(app, d, a.id); })); }); host.appendChild(row); }
  const wrap = el('div', 'edit'); host.appendChild(wrap); const left = el('div'), right = el('div'); wrap.appendChild(left); wrap.appendChild(right);
  const card = el('div', 'card'); left.appendChild(card); card.appendChild(el('strong', '', ally.tag + ' players can use'));
  const sc = el('label', 'chk'); const scb = document.createElement('input'); scb.type = 'checkbox'; scb.checked = true; scb.disabled = true; sc.appendChild(scb); sc.appendChild(document.createTextNode(' Schedule (always on)')); card.appendChild(sc);
  let grp = '';
  MOD_LIST.forEach(function (m) {
    if (m[3] !== grp) { grp = m[3]; card.appendChild(el('p', 'lbl', grp)); }
    const l = el('label', 'chk'); const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = cur.indexOf(m[0]) === -1; l.appendChild(cb);
    l.appendChild(document.createTextNode(' ' + m[1])); card.appendChild(l); card.appendChild(el('p', 'hint', m[2]));
    cb.addEventListener('change', function () { const i = cur.indexOf(m[0]); if (cb.checked && i !== -1) cur.splice(i, 1); if (!cb.checked && i === -1) cur.push(m[0]); lmPreview(prev, cur); save.disabled = false; msg.hidden = true; });
  });
  const msg = el('p', 'msg'); msg.hidden = true; card.appendChild(msg);
  const save = el('button', 'btn', 'Save'); save.type = 'button'; save.disabled = true; card.appendChild(save);
  save.addEventListener('click', function () {
    save.disabled = true;
    API.rpc('mod_set', { p_alliance: aid, p_off: cur }).then(function (r) { if (!r || !r.ok) throw new Error('You are not leadership of this alliance.'); d.off[aid] = r.off; msg.className = 'msg ok'; msg.textContent = 'Saved.'; msg.hidden = false; uiToast('Saved.'); })
      .catch(function (e) { save.disabled = false; msg.className = 'msg err'; msg.textContent = 'Not saved: ' + ((e && e.message) || 'failed'); msg.hidden = false; });
  });
  const pc = el('div', 'card'); right.appendChild(pc); pc.appendChild(el('strong', '', 'What a ' + ally.tag + ' player will see')); const prev = el('div', 'lmprev'); pc.appendChild(prev);
  pc.appendChild(el('p', 'hint', 'Shared events (Flamedragon, KvK) are hidden only for ' + ally.tag + '. The other alliances keep them.'));
  lmPreview(prev, cur);
}
function lmPreview(prev, off) {
  prev.textContent = ''; const on = function (k) { return off.indexOf(k) === -1; };
  [['Home', true], ['Schedule', true], ['Buffs', on('buffs')], ['Swordland', on('swordland')], ['Flamedragon', on('flamedragon')], ['KvK', on('kvk')], ['Tri-Alliance Clash', on('triclash')], ['Rally countdown', on('rally')], ['Formation test', on('formation')]].forEach(function (x) {
    if (x[1]) prev.appendChild(el('div', 'lmrow', x[0]));
  });
}
