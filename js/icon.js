/* icon.js - the tab icon (favicon) and the icon used when the site is added to a home screen.
   A player gets the crest of his alliance; a leader gets the crest of the alliance he has open (chips) or of his only alliance;
   everyone else (and alliances without a crest) get the Hub icon. */
const HubIcon = (function () {
  const DEF = 'img/icon-192.png', DEF_TOUCH = 'img/icon-180.png';
  let cur = '', mine = {}, openTag = null;
  function link(rel) { let l = document.querySelector('link[rel="' + rel + '"]'); if (!l) { l = document.createElement('link'); l.rel = rel; document.head.appendChild(l); } return l; }
  function apply(href, touch) { const a = link('icon'); a.type = 'image/png'; a.removeAttribute('sizes'); a.href = href; link('apple-touch-icon').href = touch || href; }
  function small(src, cb) {                      /* shrink the crest to 192px so the icon stays light */
    const im = new Image(); im.onload = function () { try { const c = document.createElement('canvas'); c.width = c.height = 192; const x = c.getContext('2d'); const r = Math.min(192 / im.width, 192 / im.height), w = im.width * r, h = im.height * r; x.drawImage(im, (192 - w) / 2, (192 - h) / 2, w, h); cb(c.toDataURL('image/png')); } catch (e) { cb(src); } };
    im.onerror = function () { cb(null); }; im.src = src;
  }
  function pick() {
    const n = Shell.server, me = n ? Shell.me[n] : null, al = n ? (Shell.al[n] || []) : [];
    if (!me) return null; let a = null;
    if ((me.status === 'approved' || me.status === 'leader') && me.tag) a = al.filter(function (x) { return x.tag === me.tag; })[0];
    else if (me.status === 'leader') {
      a = openTag ? al.filter(function (x) { return x.tag === openTag; })[0] : null;
      if (!a) { const ids = mine[n] || []; if (ids.length === 1) a = al.filter(function (x) { return x.id === ids[0]; })[0]; }
    }
    return a && a.crest ? a : null;
  }
  function update() {
    const a = pick(), key = a ? a.id + '|' + a.crest.length : '';
    if (key === cur) return; cur = key;
    if (!a) return apply(DEF, DEF_TOUCH);
    const k = key; small(a.crest, function (u) { if (cur !== k) return; if (u) apply(u); else apply(DEF, DEF_TOUCH); });
  }
  function loadMine(n) {      /* which alliances does this leader belong to? (one means that one) */
    if (!n || mine[n] || !API.hasSession || !API.hasSession() || !Shell.co[n]) return;
    mine[n] = []; API.get('/memberships?select=alliance_id&user_id=eq.' + API.user.id + '&community_id=eq.' + Shell.co[n].id).then(function (r) { mine[n] = (r || []).map(function (x) { return x.alliance_id; }).filter(Boolean); update(); }).catch(function () {});
  }
  document.addEventListener('click', function (e) {     /* a leader taps an alliance button: the icon follows it */
    const b = e.target.closest && e.target.closest('.chips button, .chipbtn, .trchip'); if (!b || !Shell.server) return;
    const tx = (b.textContent || '').trim(), a = (Shell.al[Shell.server] || []).filter(function (x) { return x.tag === tx; })[0];
    if (a) { openTag = a.tag; update(); }
  });
  return { update: function () { try { loadMine(Shell.server); update(); } catch (e) {} } };
})();
