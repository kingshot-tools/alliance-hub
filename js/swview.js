/* swview.js - what players see after leadership published the Swordland plan (#/<server>/p/<event id>). Texts in 7 languages. */
let SV = null;
function renderSwView(ev, server, app) {
  if (!SV || SV.id !== ev.id) SV = { id: ev.id, leg: null };
  SV.ev = ev; SV.server = server;
  return API.get('/sw_published?select=snapshot,published_at&event_id=eq.' + encodeURIComponent(ev.id)).then(function (rows) {
    SV.pub = rows[0] || null; if (location.hash.indexOf(ev.id) !== -1) drawSwView(document.getElementById('app'));
  });
}
function svNorm(n) { return String(n || '').toLowerCase().replace(/\s+/g, ''); }
function drawSwView(app) {
  app.textContent = '';
  const back = el('a', 'back', t('back')); back.href = SV.server ? '#/' + SV.server + '/' : '#/'; app.appendChild(back);
  app.appendChild(el('h1', '', SV.ev.name + ' · ' + t('plTitle')));
  if (!SV.pub || !SV.pub.snapshot || !(SV.pub.snapshot.legions || []).length) { app.appendChild(el('p', 'msg', t('plNone'))); return; }
  const snap = SV.pub.snapshot, st = swStored(SV.ev.id), me = st && st.name ? svNorm(st.name) : '';
  const isMe = function (n) { return me && svNorm(n) === me; };
  app.appendChild(el('p', 'muted', ((SV.ev.settings || {}).date ? (SV.ev.settings.date + ' UTC · ') : '') + fmtUtc(SV.pub.published_at)));
  const legs = snap.legions; if (!SV.leg || !legs.some(function (l) { return l.i === SV.leg; })) SV.leg = legs[0].i;
  if (legs.length > 1) {
    const tabs = el('div', 'tabs'); tabs.setAttribute('role', 'tablist'); app.appendChild(tabs);
    legs.forEach(function (l) {
      const b = el('button', 'tab', t('legion', { n: l.i })); b.appendChild(el('small', '', [swTypeName(l.type), l.hour].filter(Boolean).join(' · ')));
      b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(l.i === SV.leg)); b.addEventListener('click', function () { SV.leg = l.i; drawSwView(document.getElementById('app')); }); tabs.appendChild(b);
    });
  }
  const L = legs.filter(function (l) { return l.i === SV.leg; })[0], notes = (L.notes || {})[L.plan] || {};
  const head = el('div', 'card'); app.appendChild(head);
  const hh = el('div', 'ev-head'); hh.appendChild(el('strong', '', t('legion', { n: L.i }) + (L.type ? ' · ' + swTypeName(L.type) : '') + (L.hour ? ' · ' + L.hour : ''))); hh.appendChild(el('span', 'chip ok', t('swvPlan', { p: L.plan }))); head.appendChild(hh);
  const tm = snap.times || {};
  head.appendChild(el('p', 'muted', L.plan === 'B' ? t('swvClockB', { r: tm.reg, m: tm.b }) : t('swvClockA', { r: tm.reg, top: tm.top })));
  if (notes.g) { head.appendChild(el('strong', '', t('plNote'))); head.appendChild(el('p', 'notetext', notes.g)); }
  let mine = null;
  L.groups.forEach(function (g) { if (g.members.some(function (m) { return isMe(m.n); })) mine = t('swvYouIn', { team: t('swvTeam', { n: g.key.slice(1) }) }); });
  if (!mine && (L.subs || []).some(isMe)) mine = t('swvYouSub');
  if (mine) head.appendChild(el('p', 'msg ok', mine));
  let vmode = 'map'; try { vmode = localStorage.getItem('hub_swv') === 'list' ? 'list' : 'map'; } catch (e) {}
  const vbar = el('div', 'segrow'); app.appendChild(vbar); const vseg = el('div', 'seg'); vbar.appendChild(vseg);
  [['map', t('swvMap')], ['list', t('swvList')]].forEach(function (o) {
    const b = el('button', o[0] === vmode ? 'on' : '', o[1]); b.type = 'button'; b.setAttribute('aria-pressed', String(o[0] === vmode));
    b.addEventListener('click', function () { try { localStorage.setItem('hub_swv', o[0]); } catch (e) {} drawSwView(document.getElementById('app')); }); vseg.appendChild(b);
  });
  vbar.appendChild(TC.toggle(function () { drawSwView(document.getElementById('app')); })); TC.warm(SV.server, function () { drawSwView(document.getElementById('app')); });
  if (vmode === 'map') swvMapBlock(app, L, isMe, notes);
  const board = el('div', 'board'); app.appendChild(board);
  function person(n, lead) { const li = el('div', 'pn2' + (isMe(n) ? ' me' : '')); li.appendChild(el('span', '', n)); if (lead) li.appendChild(el('small', '', '★ ' + t('swvLead'))); return li; }
  if (vmode === 'list') L.groups.forEach(function (g) {
    const c = el('div', 'rcard'), hd = el('div', 'rhead'); hd.appendChild(el('strong', '', t('swvTeam', { n: g.key.slice(1) }))); hd.appendChild(el('span', 'chip', String(g.members.length))); c.appendChild(hd);
    const b = ((L.plans || {})[L.plan] || {})[g.key] || [];
    if (b.length) c.appendChild(el('p', 'prob', t('swvFirst') + ': ' + b.join(', ')));
    if (TC.mode() === 'cards') c.appendChild(TC.cards(SV.server, g.members.map(function (m) { return { n: m.n, lead: m.lead, me: isMe(m.n) }; })));
    else { const ul = el('div', 'members col1'); g.members.forEach(function (m) { ul.appendChild(person(m.n, m.lead)); }); c.appendChild(ul); }
    if (notes[g.key]) c.appendChild(el('p', 'notetext', notes[g.key]));
    board.appendChild(c);
  });
  function plain(title, names, text, cls) {
    if (!names || !names.length) return; const c = el('div', 'rcard' + (cls ? ' ' + cls : '')); c.appendChild(el('strong', '', title)); if (text) c.appendChild(el('p', 'hint', text));
    if (TC.mode() === 'cards') c.appendChild(TC.cards(SV.server, names.map(function (n) { return { n: n, me: isMe(n) }; }))); else { const ul = el('div', 'members col1'); names.forEach(function (n) { ul.appendChild(person(n)); }); c.appendChild(ul); } board.appendChild(c);
  }
  if (L.plan === 'B') plain(t('swvFinal'), L.finalRally, t('swvFinalText', { m: tm.b }));
  plain(t('swvCarts').split(':')[0], L.carts, t('swvCarts').indexOf(':') !== -1 ? t('swvCarts').split(':').slice(1).join(':').trim() : '', 'reserve');
  plain(t('swvSubs'), L.subs, '', 'reserve');
}

/* the map and the team cards beside it */
function swvMapBlock(app, L, isMe, notes) {
  const plans = (L.plans || {})[L.plan] || {}, own = {}, teams = [];
  L.groups.forEach(function (g, i) {
    const lead = g.members.filter(function (m) { return m.lead; }).map(function (m) { return m.n; })[0];
    teams.push({ label: t('swvTeam', { n: g.key.slice(1) }), lead: lead || '' });
    (plans[g.key] || []).forEach(function (b) { own[b] = (own[b] == null ? [] : own[b]).concat([i]); });
  });
  const list = L.plan === 'B' ? SWP.BUILD_B : SWP.BUILD_A, special = {}; if (L.plan === 'B') special['Swordshrine'] = t('swvFinal');
  const lay = el('div', 'swmaplay'); app.appendChild(lay);
  const side = el('div', 'swside'); const o = { buildings: list, teams: teams, own: own, sel: null, special: special };
  let cur = 0; L.groups.forEach(function (g, i) { if (g.members.some(function (mm) { return isMe(mm.n); })) cur = i; }); o.sel = cur;
  const card = el('div', 'card swt'), pickRow = el('div', 'swpick'); side.appendChild(pickRow); side.appendChild(card);
  const sel = document.createElement('select'); sel.setAttribute('aria-label', t('swvPickTeam')); sel.className = 'swsel';
  L.groups.forEach(function (g, i) { const op = document.createElement('option'); op.value = String(i); op.textContent = teams[i].label + ' (' + g.members.length + ')'; sel.appendChild(op); });
  sel.value = String(cur); pickRow.appendChild(sel);
  function fill() {
    const g = L.groups[cur]; card.textContent = ''; card.style.setProperty('--c', SWM.COLORS[cur % SWM.COLORS.length]);
    const hd = el('div', 'rhead'); hd.appendChild(el('strong', '', teams[cur].label)); hd.appendChild(el('span', 'chip', String(g.members.length))); card.appendChild(hd);
    const bl = el('div', 'bchips'); (plans[g.key] || []).forEach(function (b) { bl.appendChild(el('span', '', b)); }); if (bl.childNodes.length) card.appendChild(bl);
    if (TC.mode() === 'cards') card.appendChild(TC.cards(SV.server, g.members.map(function (mm) { return { n: mm.n, lead: mm.lead, me: isMe(mm.n) }; })));
    else { const ul = el('div', 'members col1'); g.members.forEach(function (mm) { const li = el('div', 'pn2' + (isMe(mm.n) ? ' me' : '')); li.appendChild(el('span', '', mm.n)); if (mm.lead) li.appendChild(el('small', '', '★ ' + t('swvLead'))); ul.appendChild(li); }); card.appendChild(ul); }
    if (notes[g.key]) card.appendChild(el('p', 'notetext', notes[g.key]));
  }
  function pick(i) { cur = i; o.sel = i; sel.value = String(i); m.draw(); fill(); }
  sel.addEventListener('change', function () { pick(Number(sel.value)); });
  o.onClick = function (b, ov) { if (ov == null) return; const a = [].concat(ov); pick(a.indexOf(cur) === -1 ? a[0] : a[(a.indexOf(cur) + 1) % a.length]); };
  const m = SWM.make(o); lay.insertBefore(m.el, lay.firstChild); lay.appendChild(side); fill();
}
