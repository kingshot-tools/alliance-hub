/* troops.js - the player's own troop levels (level + True Gold per troop type), kept on the profile and used to prefill event registrations.
 * Talks to pl_troops_get / pl_troops_set. Never shown to other players; leadership only sees it inside a registration. */
const PT = { cache: {} };
const PT_TYPES = [['infantry', 'fInf'], ['cavalry', 'fCav'], ['archer', 'fArc']];
function ptFull(o) { return !!o && PT_TYPES.every(function (x) { const v = o[x[0]]; return v && v.tg != null && v.tier != null; }); }
function ptClean(o) { const r = {}; PT_TYPES.forEach(function (x) { const v = (o || {})[x[0]] || {}; r[x[0]] = { tg: v.tg, tier: v.tier }; }); return r; }
function ptSame(a, b) { return PT_TYPES.every(function (x) { const p = (a || {})[x[0]] || {}, q = (b || {})[x[0]] || {}; return p.tg === q.tg && p.tier === q.tier; }); }
function ptEmpty(o) { return PT_TYPES.every(function (x) { const v = (o || {})[x[0]] || {}; return v.tg == null && v.tier == null; }); }
function ptGet(server, force) {
  if (!server || !API.user) return Promise.resolve(null);
  if (!force && PT.cache[server] !== undefined) return Promise.resolve(PT.cache[server]);
  return API.rpc('pl_troops_get', { p_server: server }).then(function (r) { PT.cache[server] = r && r.ok && r.found && ptFull(r.troops) ? { troops: ptClean(r.troops), at: r.at } : null; return PT.cache[server]; }).catch(function () { return null; });
}
function ptSet(server, tp) {
  return API.rpc('pl_troops_set', { p_server: server, p_troops: tp }).then(function (r) { if (r && r.ok) PT.cache[server] = { troops: ptClean(tp), at: new Date().toISOString() }; return r; });
}
/* fills an empty form state (S.troops) from the profile; S.fromProfile tells the form to say so */
function ptPrefill(S, server) {
  if (S.ptDone || S.saved || !ptEmpty(S.troops)) { S.ptDone = true; return Promise.resolve(); }
  return ptGet(server).then(function (p) { S.ptDone = true; if (p) { S.troops = ptClean(p.troops); S.fromProfile = true; } });
}
/* the small block under the troops in a registration form: where it came from, and "update my profile" */
function ptFormExtras(S, card) {
  if (S.fromProfile) card.appendChild(el('p', 'hint', t('plTroopsFrom')));
  if (S.keepProfile == null) S.keepProfile = true;
  const l = el('label', 'chk'), k = document.createElement('input'); k.type = 'checkbox'; k.checked = !!S.keepProfile; k.addEventListener('change', function () { S.keepProfile = k.checked; });
  l.appendChild(k); l.appendChild(el('span', '', t('plTroopsKeep'))); card.appendChild(l);
}
/* after a successful registration */
function ptAfterRegister(S, server, tp) {
  if (!S.keepProfile || !server || !ptFull(tp)) return;
  ptGet(server).then(function (p) { if (!p || !ptSame(p.troops, tp)) ptSet(server, tp).then(function (r) { if (r && r.ok) S.fromProfile = true; }); });
}
/* the profile card */
function plTroopsCard(app, server) {
  const c = el('div', 'card'); app.appendChild(c); c.appendChild(el('h2', 'sub', t('plTroops'))); c.appendChild(el('p', 'hint', t('plTroopsHint')));
  const host = el('div'); c.appendChild(host); host.appendChild(el('p', 'muted', t('loading')));
  ptGet(server, true).then(function (p) {
    const st = { troops: p ? ptClean(p.troops) : ptClean({}) }; host.textContent = '';
    const tr = el('div', 'troops'); host.appendChild(tr);
    PT_TYPES.forEach(function (x) {
      const row = el('div', 'trow'); row.appendChild(el('span', 'tname', t(x[1])));
      const sg = document.createElement('select'); sg.setAttribute('aria-label', t(x[1]) + ' · ' + t('fTG')); sg.appendChild(new Option(t('fTG'), ''));
      for (let g = 0; g <= 8; g++) sg.appendChild(new Option(g === 0 ? 'TC30' : 'TG' + g, String(g)));
      sg.value = st.troops[x[0]].tg == null ? '' : String(st.troops[x[0]].tg); sg.addEventListener('change', function () { st.troops[x[0]].tg = sg.value === '' ? undefined : Number(sg.value); });
      const si = document.createElement('select'); si.setAttribute('aria-label', t(x[1]) + ' · ' + t('fTier')); si.appendChild(new Option(t('fTier'), ''));
      TIERS.forEach(function (r, i) { si.appendChild(new Option('T ' + r, String(i + 1))); });
      si.value = st.troops[x[0]].tier == null ? '' : String(st.troops[x[0]].tier); si.addEventListener('change', function () { st.troops[x[0]].tier = si.value === '' ? undefined : Number(si.value); });
      row.appendChild(sg); row.appendChild(si); tr.appendChild(row);
    });
    const msg = el('p', 'msg'); msg.setAttribute('role', 'status'); msg.hidden = true;
    const when = el('p', 'muted', p && p.at ? t('plTroopsSaved', { d: new Date(p.at).toISOString().slice(0, 10) }) : t('plTroopsNone')); host.appendChild(when);
    const b = el('button', 'btn', t('plTroopsSave')); b.type = 'button'; host.appendChild(b); host.appendChild(msg);
    b.addEventListener('click', function () {
      if (!ptFull(st.troops)) { msg.className = 'msg err'; msg.textContent = t('fErrTroops'); msg.hidden = false; return; }
      b.disabled = true;
      ptSet(server, ptClean(st.troops)).then(function (r) {
        b.disabled = false; msg.hidden = false;
        if (r && r.ok) { msg.className = 'msg ok'; msg.textContent = t('plTroopsDone'); when.textContent = t('plTroopsSaved', { d: new Date().toISOString().slice(0, 10) }); }
        else { msg.className = 'msg err'; msg.textContent = t(r && r.error === 'bad_troops' ? 'fErrTroops' : 'suErr_server'); }
      }).catch(function () { b.disabled = false; msg.className = 'msg err'; msg.textContent = t('suErr_net'); msg.hidden = false; });
    });
  });
}
