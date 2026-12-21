/* leadadd.js - leadership adds a confirmed player to an event (the player forgot to register). English only. */
const LeadAdd = {
  ERR: { not_a_player: 'That name is not a confirmed player of this alliance.', already: 'This player is already on the list.', bad_tele: 'Choose the teleport band.', bad_legion: 'This legion does not play.', full_event: 'The event is full (300).', bad_squad: 'Bad squad power.' },
  roster: function (ev) {
    return API.rpc('pl_list', { p_community: ev.community_id }).then(function (l) {
      return (l || []).filter(function (p) { return p.status === 'approved' && (!ev.alliance_id || p.alliance_id === ev.alliance_id); }).map(function (p) { return p.name; }).sort(function (a, b) { return a.toLowerCase() < b.toLowerCase() ? -1 : 1; });
    });
  },
  /* taken = name keys already on the list. extra(card) may add fields and returns a function that gives the extra values (or a string = error). run(name, extraValues) returns a promise of the rpc answer. */
  card: function (parent, ev, taken, extra, run, done) {
    const c = el('div', 'card leadadd'); parent.appendChild(c);
    c.appendChild(el('strong', '', 'Add a player'));
    c.appendChild(el('p', 'hint', 'A player who forgot to register, but who you know is playing. Only confirmed players of this alliance are listed. If he registers himself later, his own answer replaces this one.'));
    const sel = document.createElement('select'); sel.setAttribute('aria-label', 'Player to add'); sel.disabled = true; const o0 = document.createElement('option'); o0.value = ''; o0.textContent = 'Loading…'; sel.appendChild(o0); c.appendChild(sel);
    const get = extra ? extra(c) : function () { return {}; };
    const msg = el('p', 'msg err'); msg.hidden = true; c.appendChild(msg);
    const b = el('button', 'btn', 'Add to the event'); b.type = 'button'; c.appendChild(b);
    LeadAdd.roster(ev).then(function (names) {
      sel.textContent = ''; const free = names.filter(function (n) { return !taken[KVR.key(n)]; });
      const o = document.createElement('option'); o.value = ''; o.textContent = free.length ? 'Choose a player…' : 'Everybody is already on the list'; sel.appendChild(o);
      free.forEach(function (n) { const op = document.createElement('option'); op.value = n; op.textContent = n; sel.appendChild(op); }); sel.disabled = !free.length;
    }).catch(function () { sel.textContent = ''; const o = document.createElement('option'); o.value = ''; o.textContent = 'Could not load the players'; sel.appendChild(o); });
    b.addEventListener('click', function () {
      msg.hidden = true; if (!sel.value) { msg.textContent = 'Choose a player first.'; msg.hidden = false; return; }
      const x = get(); if (typeof x === 'string') { msg.textContent = x; msg.hidden = false; return; }
      b.disabled = true;
      run(sel.value, x).then(function (r) {
        if (r && r.ok) return done(sel.value);
        b.disabled = false; msg.textContent = LeadAdd.ERR[r && r.error] || 'Something went wrong.'; msg.hidden = false;
      }).catch(function (e) { b.disabled = false; msg.textContent = (e && e.message) || 'Not added.'; msg.hidden = false; });
    });
    return c;
  }
};
