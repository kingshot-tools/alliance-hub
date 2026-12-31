/* quickcard.js - leadership side of the quick form for Flamedragon, Swordland and Tri-Alliance Clash (the player side is quickev.js; KvK has its own card in leadkvk.js). */
const EQ = { cache: {} };
/* o: { ev (event row), server, say(text, kind) }. The card loads its own settings and redraws itself. */
function eqCard(body, o) {
  const c = el('div', 'card'); body.appendChild(c);
  const ev = o.ev, st = EQ.cache[ev.id];
  c.appendChild(el('strong', '', 'Quick form (optional)'));
  if (!st) {
    c.appendChild(el('p', 'muted', 'Loading...'));
    Promise.all([API.rpc('eq_settings_get', { p_event: ev.id }), API.get('/alliances?select=id,tag&community_id=eq.' + encodeURIComponent(ev.community_id) + '&order=tag')]).then(function (z) {
      EQ.cache[ev.id] = { q: z[0], allies: z[1] }; if (c.isConnected) { c.remove(); eqCard(body, o); }
    }).catch(function () { c.textContent = ''; c.appendChild(el('strong', '', 'Quick form (optional)')); c.appendChild(el('p', 'hint', 'Not available yet: the database update (migration 040) has not been run.')); });
    return c;
  }
  const q = st.q, single = ev.alliance_id || null, allies = single ? st.allies.filter(function (a) { return a.id === single; }) : st.allies;
  c.appendChild(el('p', 'hint', 'A link players open without an account. It asks the same questions as the normal registration. Their answers appear in your list as "Quick form · not verified" until you tap Confirm name. A name that is already registered is never changed from this form. If the player registers with an account later, his quick answer becomes his registration.'));
  const picked = {}; (single ? [single] : (q.alliances || [])).forEach(function (id) { picked[id] = true; });
  const scope = {}; (q.scope || []).forEach(function (id) { scope[id] = true; });
  if (!single) {
    c.appendChild(el('label', 'lbl', 'Alliances shown in the form'));
    const row = el('div', 'chips'); c.appendChild(row);
    allies.forEach(function (a) {
      if (scope[a.id]) row.appendChild(swChip(a.tag, !!picked[a.id], function () { picked[a.id] = !picked[a.id]; c.remove(); st.q = Object.assign({}, q, { alliances: Object.keys(picked).filter(function (k) { return picked[k]; }) }); eqCard(body, o); }));
      else if (picked[a.id]) row.appendChild(el('span', 'chip', a.tag + ' (set by another leader)'));
    });
    if (!q.full) c.appendChild(el('p', 'hint', 'You can open the form for your own alliance. The owner of the server can open it for any alliance.'));
  } else c.appendChild(el('p', 'muted', 'Alliance in the form: ' + (allies[0] ? allies[0].tag : '?') + '. This event belongs to one alliance, so only that alliance uses the form.'));
  function save(on, newTok) {
    const ids = Object.keys(picked).filter(function (k) { return picked[k]; });
    API.rpc('eq_settings_save', { p_event: ev.id, p_enabled: on, p_alliances: ids, p_new_token: !!newTok }).then(function (r) {
      if (r && r.ok === false) { o.say(r.error === 'no_alliance' ? 'Choose at least one alliance.' : r.error === 'owner_only' ? 'Only the owner of the server can replace the link.' : 'Not saved.', 'err'); return; }
      EQ.cache[ev.id].q = r; o.say(on ? 'Quick form is on.' : 'Quick form is off.'); c.remove(); eqCard(body, o);
    }).catch(function (e) { o.say('Not saved: ' + ((e && e.message) || 'failed'), 'err'); });
  }
  const br = el('div', 'btnrow'); c.appendChild(br);
  const on = el('button', 'btn', q.enabled ? 'Save alliances' : 'Turn the quick form on'); on.type = 'button'; on.addEventListener('click', function () { save(true, false); }); br.appendChild(on);
  if (q.enabled) {
    const off = el('button', 'btn ghost', 'Turn off'); off.type = 'button'; off.addEventListener('click', function () { save(false, false); }); br.appendChild(off);
    const link = location.origin + location.pathname + '#/q/' + o.server + '/' + q.token;
    c.appendChild(el('label', 'lbl', 'Link for the players (server ' + o.server + ')'));
    const li = document.createElement('input'); li.type = 'text'; li.readOnly = true; li.value = link; li.setAttribute('aria-label', 'Quick form link'); li.addEventListener('focus', function () { li.select(); }); c.appendChild(li);
    const b2 = el('div', 'btnrow'); c.appendChild(b2);
    const cp = el('button', 'btn', 'Copy link'); cp.type = 'button';
    cp.addEventListener('click', function () { (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(function () { o.say('Link copied.'); }, function () { li.select(); o.say('Select the link and copy it.'); }); }); b2.appendChild(cp);
    const nw = el('button', 'btn ghost', 'Replace the link'); nw.hidden = !(q.full || single); nw.type = 'button';
    nw.addEventListener('click', function () { uiConfirm('Replace the link? The old link stops working at once. Answers already sent stay.', function () { save(true, true); }); }); b2.appendChild(nw);
  }
  return c;
}
/* chip + "Confirm name" for an entry that came from the quick form. Returns nothing when the entry is a normal one. */
function eqMark(row, r, ev, onDone) {
  if (!r || r.src !== 'quick' || r.verified !== false) return;
  row.appendChild(el('span', 'chip warn', 'Quick form · not verified'));
  const b = el('button', 'btn small', 'Confirm name'); b.type = 'button';
  b.addEventListener('click', function () { b.disabled = true; API.rpc('eq_confirm', { p_event: ev.id, p_name_key: r.name_key || r.key }).then(function () { r.verified = true; onDone(); }).catch(function () { b.disabled = false; uiToast('Not confirmed.', 'err'); }); });
  row.appendChild(b);
}
