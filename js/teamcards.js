/* teamcards.js - players see a team as a plain list of names or as football-style cards with the profile picture. The choice is kept on the device. */
const TC = {
  mode: function () { try { return localStorage.getItem('hub_tc') === 'cards' ? 'cards' : 'names'; } catch (e) { return 'names'; } },
  toggle: function (redraw) {
    const seg = el('div', 'seg tcseg'), cur = TC.mode();
    [['names', t('tcNames')], ['cards', t('tcCards')]].forEach(function (o) {
      const b = el('button', o[0] === cur ? 'on' : '', o[1]); b.type = 'button'; b.setAttribute('aria-pressed', String(o[0] === cur)); b.dataset.tc = o[0];
      b.addEventListener('click', function () { try { localStorage.setItem('hub_tc', o[0]); } catch (e) {} redraw(); }); seg.appendChild(b);
    }); return seg;
  },
  /* loads the pictures once, then draws again so they appear */
  warm: function (server, redraw) { if (TC.mode() === 'cards' && server && !Faces.at[server]) Faces.load(server).then(function (m) { if (m && Object.keys(m).length) redraw(); }); },
  /* items: [{ n: name, lead: bool, me: bool, sub: small text }] */
  cards: function (server, items, cls) {
    const g = el('div', 'tcgrid' + (cls ? ' ' + cls : ''));
    items.forEach(function (x) {
      const c = el('div', 'tccard' + (x.me ? ' me' : '') + (x.lead ? ' lead' : '')); c.appendChild(Faces.el(server, KVR.key(x.n), x.n, true));
      c.appendChild(el('b', '', x.n)); if (x.sub) c.appendChild(el('small', '', x.sub));
      if (x.lead) c.appendChild(el('span', 'tcrib', '★ ' + t('tcLead'))); else if (x.me) c.appendChild(el('span', 'tcrib you', t('tcYou')));
      g.appendChild(c);
    }); return g;
  }
};
