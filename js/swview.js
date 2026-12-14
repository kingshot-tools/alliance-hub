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
  const board = el('div', 'board'); app.appendChild(board);
  function person(n, lead) { const li = el('div', 'pn2' + (isMe(n) ? ' me' : '')); li.appendChild(el('span', '', n)); if (lead) li.appendChild(el('small', '', '★ ' + t('swvLead'))); return li; }
  L.groups.forEach(function (g) {
    const c = el('div', 'rcard'), hd = el('div', 'rhead'); hd.appendChild(el('strong', '', t('swvTeam', { n: g.key.slice(1) }))); hd.appendChild(el('span', 'chip', String(g.members.length))); c.appendChild(hd);
    const b = ((L.plans || {})[L.plan] || {})[g.key] || [];
    if (b.length) c.appendChild(el('p', 'prob', t('swvFirst') + ': ' + b.join(', ')));
    const ul = el('div', 'members col1'); g.members.forEach(function (m) { ul.appendChild(person(m.n, m.lead)); }); c.appendChild(ul);
    if (notes[g.key]) c.appendChild(el('p', 'notetext', notes[g.key]));
    board.appendChild(c);
  });
  function plain(title, names, text, cls) {
    if (!names || !names.length) return; const c = el('div', 'rcard' + (cls ? ' ' + cls : '')); c.appendChild(el('strong', '', title)); if (text) c.appendChild(el('p', 'hint', text));
    const ul = el('div', 'members col1'); names.forEach(function (n) { ul.appendChild(person(n)); }); c.appendChild(ul); board.appendChild(c);
  }
  if (L.plan === 'B') plain(t('swvFinal'), L.finalRally, t('swvFinalText', { m: tm.b }));
  plain(t('swvCarts').split(':')[0], L.carts, t('swvCarts').indexOf(':') !== -1 ? t('swvCarts').split(':').slice(1).join(':').trim() : '', 'reserve');
  plain(t('swvSubs'), L.subs, '', 'reserve');
}
