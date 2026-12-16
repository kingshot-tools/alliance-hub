/* code.js - alliance code. Players of an alliance type the code once; the browser keeps a signed token per alliance (localStorage "hub_ac")
   and sends all tokens in the header "x-alliance-codes". The database decides what they may see. Leadership sets the code (leadership card). */
const AC = {
  all: function () { try { return JSON.parse(localStorage.getItem('hub_ac') || '{}') || {}; } catch (e) { return {}; } },
  put: function (id, tok) { const o = AC.all(); if (tok) o[id] = tok; else delete o[id]; try { localStorage.setItem('hub_ac', JSON.stringify(o)); } catch (e) {} },
  header: function () { const o = AC.all(); return Object.keys(o).map(function (k) { return o[k]; }).join(','); }
};
const AC_ERR = { bad_code: 'acBad', busy: 'acBusy' };

/* the gate: choose the alliance (only those with a code), type the code. onDone() runs after a good code. */
function acGate(host, opt) {
  host.textContent = '';
  const c = el('div', 'card accard'); host.appendChild(c);
  c.appendChild(el('strong', '', t('acTitle'))); c.appendChild(el('p', 'muted', opt.only ? t('acNeedFor', { a: opt.tag || '' }) : t('acIntro')));
  c.appendChild(el('p', 'msg', t('loading')));
  API.rpc('ac_list', { p_community: opt.community }).then(function (list) {
    list = (list || []).filter(function (a) { return a.has_code && (!opt.only || a.id === opt.only); });
    c.textContent = ''; c.appendChild(el('strong', '', t('acTitle'))); c.appendChild(el('p', 'muted', opt.only ? t('acNeedFor', { a: opt.tag || '' }) : t('acIntro')));
    if (!list.length) { c.appendChild(el('p', 'muted', t('acNone'))); return; }
    let sel = list[0].id;
    if (list.length > 1) {
      const row = el('div', 'chips'); row.setAttribute('role', 'radiogroup'); c.appendChild(row);
      const paint = function () { row.textContent = ''; list.forEach(function (a) { row.appendChild(swChip(a.tag + (a.unlocked ? ' ✓' : ''), a.id === sel, function () { sel = a.id; paint(); })); }); };
      paint();
    }
    const form = el('form'); form.noValidate = true; c.appendChild(form);
    form.appendChild(el('label', 'lbl', t('acCode')));
    const inp = document.createElement('input'); inp.type = 'password'; inp.autocomplete = 'off'; inp.autocapitalize = 'off'; inp.spellcheck = false; inp.maxLength = 40; inp.setAttribute('aria-label', t('acCode')); form.appendChild(inp);
    const msg = el('p', 'msg err'); msg.hidden = true; msg.setAttribute('role', 'status'); form.appendChild(msg);
    const go = el('button', 'send', t('acUnlock')); go.type = 'submit'; form.appendChild(go);
    form.addEventListener('submit', function (e) {
      e.preventDefault(); if (!inp.value.trim()) return; go.disabled = true; msg.hidden = true;
      API.rpc('ac_login', { p_alliance: sel, p_code: inp.value }).then(function (r) {
        if (r && r.ok) { if (r.token) AC.put(sel, r.token); opt.onDone(); return; }
        msg.textContent = t(AC_ERR[r && r.error] || 'acNet'); msg.hidden = false; go.disabled = false;
      }).catch(function () { msg.textContent = t('acNet'); msg.hidden = false; go.disabled = false; });
    });
  }).catch(function () { c.textContent = ''; c.appendChild(loadFail()); });
}

/* a link of a private event was opened without the code: ask the database which alliance owns it, show the gate, then draw the page again. */
function acEventGate(eventId, app) {
  return API.rpc('ac_event_gate', { p_event: eventId }).then(function (g) {
    if (!g) return false;
    acGate(app, { community: g.community_id, only: g.alliance_id, tag: g.tag, onDone: function () { route(); } });
    return true;
  }).catch(function () { return false; });
}

/* card on the server home page: "I am in an alliance with a code" */
function acHomeCard(host, community) {
  API.rpc('ac_list', { p_community: community.id }).then(function (list) {
    list = (list || []).filter(function (a) { return a.has_code; });
    if (!list.length) return;
    const c = el('div', 'card accard'); const anchor = host.querySelector('.events'); host.insertBefore(c, anchor || host.firstChild);
    c.appendChild(el('strong', '', t('acTitle')));
    const open = list.filter(function (a) { return a.unlocked; });
    if (open.length) {
      c.appendChild(el('p', 'status ok', t('acUnlocked', { a: open.map(function (a) { return a.tag; }).join(', ') })));
      const lock = el('button', 'btn small', t('acLock')); lock.type = 'button';
      lock.addEventListener('click', function () { list.forEach(function (a) { AC.put(a.id, null); }); route(); }); c.appendChild(lock);
    }
    if (open.length < list.length) {
      const b = el('button', 'btn', open.length ? t('acAnother') : t('acEnter')); b.type = 'button';
      b.addEventListener('click', function () { acGate(c, { community: community.id, onDone: function () { route(); } }); }); c.appendChild(b);
    }
  }).catch(function () {});
}

/* leadership: set, change or remove the code of the alliances this person manages (English only) */
function acLeadCard(host, community) {
  const c = el('div', 'card'); host.appendChild(c); c.appendChild(el('strong', '', 'Alliance codes'));
  c.appendChild(el('p', 'muted', 'Swordland and Buffs of an alliance are only for players who type its code (they type it once on their phone). Without a code they are open to everybody. Schedule, Flamedragon and KvK never need a code. Do not use an important password as a code.'));
  const body = el('div'); c.appendChild(body);
  function draw() {
    Promise.all([API.rpc('ac_list', { p_community: community.id }), DB.alliances(community.id)]).then(function (x) {
      return Promise.all(x[0].map(function (a) { return API.rpc('can_manage', { p_community: community.id, p_alliance: a.id }).then(function (ok) { return Object.assign({ ok: ok }, a); }); }));
    }).then(function (list) {
      body.textContent = '';
      list.filter(function (a) { return a.ok; }).forEach(function (a) {
        const row = el('div', 'acrow'); body.appendChild(row);
        const h = el('div', 'ev-head'); h.appendChild(el('strong', '', a.tag)); h.appendChild(el('span', 'chip ' + (a.has_code ? 'ok' : 'warn'), a.has_code ? 'Code set' : 'No code: open to everybody')); row.appendChild(h);
        const inp = document.createElement('input'); inp.type = 'text'; inp.maxLength = 40; inp.autocomplete = 'off'; inp.placeholder = a.has_code ? 'New code (4+ characters)' : 'Code (4+ characters)'; inp.setAttribute('aria-label', 'Code for ' + a.tag); row.appendChild(inp);
        const msg = el('p', 'msg'); msg.hidden = true; msg.setAttribute('role', 'status'); row.appendChild(msg);
        const br = el('div', 'btnrow'); row.appendChild(br);
        const save = el('button', 'btn', a.has_code ? 'Change code' : 'Set code'); save.type = 'button';
        save.addEventListener('click', function () {
          API.rpc('ac_set', { p_alliance: a.id, p_code: inp.value }).then(function (r) {
            if (r && r.ok) { draw(); return; }
            msg.className = 'msg err'; msg.textContent = 'The code needs 4 to 40 characters.'; msg.hidden = false;
          }).catch(function (e) { msg.className = 'msg err'; msg.textContent = 'Not saved: ' + ldMsg(e); msg.hidden = false; });
        });
        br.appendChild(save);
        if (a.has_code) {
          const rm = el('button', 'btn small danger', 'Remove code'); rm.type = 'button';
          rm.addEventListener('click', function () { if (!confirm('Remove the code of ' + a.tag + '? Swordland and Buffs become open to everybody.')) return; API.rpc('ac_clear', { p_alliance: a.id }).then(draw).catch(function (e) { msg.className = 'msg err'; msg.textContent = 'Not removed: ' + ldMsg(e); msg.hidden = false; }); });
          br.appendChild(rm);
          row.appendChild(el('p', 'hint', 'Changing the code locks everybody out until they type the new one.'));
        }
      });
    }).catch(function (e) { body.textContent = ''; body.appendChild(loadFail(e)); });
  }
  draw();
}
