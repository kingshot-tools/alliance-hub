/* fdmap.js - the Flamedragon map: leadership sets the targets (4 aeries and the Palace, in order) and the teleport pins for each hour;
   players see the same map read-only inside the published plan. The drawing is an original schematic. All text is escaped. */
const FDM = (function () {
  const W = 800, H = 625;
  const B = { palace: [400, 300], attack: [110, 300], lethality: [690, 300], defence: [400, 70], health: [400, 530] };
  const KEYS = ['palace', 'attack', 'lethality', 'defence', 'health'];
  const NAME = { palace: 'fdmPalace', attack: 'fdmAttack', lethality: 'fdmLethality', defence: 'fdmDefence', health: 'fdmHealth' };
  const ZONES = [[20, 20, 370, 270], [410, 20, 370, 270], [20, 330, 370, 250], [410, 330, 370, 250]];
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function near(x, y) { return KEYS.some(function (k) { return Math.hypot(B[k][0] - x, B[k][1] - y) < 85; }) || Math.abs(y - 300) < 22 || Math.abs(x - 400) < 22 || x < 8 || y < 8 || x > W - 8 || y > H - 8; }
  function hex(x, y, r) { const p = []; for (let i = 0; i < 6; i++) { const a = Math.PI / 3 * i + Math.PI / 6; p.push((x + r * Math.cos(a)).toFixed(1) + ',' + (y + r * Math.sin(a)).toFixed(1)); } return p.join(' '); }
  function hourData(map, h) { const d = map && map[String(h)]; return { tg: d && Array.isArray(d.tg) ? d.tg.slice() : [], pins: d && Array.isArray(d.pins) ? d.pins.map(function (p) { return { x: p.x, y: p.y, n: p.n || '' }; }) : [] }; }
  function draw(svg, h, edit) {
    const id = 'fdg' + Math.floor(Math.random() * 1e6); let s = '';
    s += '<defs><radialGradient id="' + id + '" cx="50%" cy="50%" r="70%"><stop offset="0" stop-color="#2a3550"/><stop offset="1" stop-color="#171d2b"/></radialGradient></defs><rect width="' + W + '" height="' + H + '" fill="url(#' + id + ')"/>';
    ZONES.forEach(function (r) { s += '<rect x="' + r[0] + '" y="' + r[1] + '" width="' + r[2] + '" height="' + r[3] + '" rx="26" fill="#4cc9f0" opacity=".07" stroke="#4cc9f0" stroke-opacity=".35" stroke-dasharray="6 8"/>'; });
    s += '<g stroke="#5b6b88" stroke-width="26" stroke-linecap="round" opacity=".65"><line x1="110" y1="300" x2="690" y2="300"/><line x1="400" y1="70" x2="400" y2="530"/></g>';
    KEYS.forEach(function (k) {
      const x = B[k][0], y = B[k][1], i = h.tg.indexOf(k), col = i >= 0 ? '#ff8a3d' : '#8793a8';
      s += '<g>';
      if (k === 'palace') s += '<polygon points="' + hex(x, y, 52) + '" fill="' + col + '" stroke="#0e1420" stroke-width="5"/><polygon points="' + hex(x, y, 26) + '" fill="#0e1420" opacity=".35"/>';
      else s += '<circle cx="' + x + '" cy="' + y + '" r="38" fill="' + col + '" stroke="#0e1420" stroke-width="5"/><circle cx="' + x + '" cy="' + y + '" r="16" fill="#0e1420" opacity=".35"/>';
      if (i >= 0) s += '<circle cx="' + (x + 38) + '" cy="' + (y - 38) + '" r="18" fill="#fff" stroke="#0e1420" stroke-width="3"/><text x="' + (x + 38) + '" y="' + (y - 31) + '" text-anchor="middle" font-size="22" font-weight="900" fill="#10202f">' + (i + 1) + '</text>';
      s += '<text x="' + x + '" y="' + (y + (k === 'palace' ? 80 : 68)) + '" text-anchor="middle" font-size="22" font-weight="800" fill="#f3f6fb" stroke="#0e1420" stroke-width="5" paint-order="stroke">' + esc(t(NAME[k])) + '</text>';
      if (edit) s += '<circle data-b="' + k + '" cx="' + x + '" cy="' + y + '" r="56" fill="transparent" style="cursor:pointer"/>';
      s += '</g>';
    });
    h.pins.forEach(function (p, i) {
      s += '<g><circle cx="' + p.x + '" cy="' + p.y + '" r="40" fill="#4cc9f0" opacity=".16"/><path d="M' + p.x + ' ' + (p.y + 4) + ' l-16 -34 a18 18 0 1 1 32 0 z" fill="#4cc9f0" stroke="#0e1420" stroke-width="3"/><circle cx="' + p.x + '" cy="' + (p.y - 30) + '" r="6" fill="#0e1420"/>';
      if (p.n) s += '<text x="' + p.x + '" y="' + (p.y + 26) + '" text-anchor="middle" font-size="20" font-weight="800" fill="#e8f9ff" stroke="#0e1420" stroke-width="5" paint-order="stroke">' + esc(p.n) + '</text>';
      s += '</g>';
    });
    svg.innerHTML = s;
  }
  function mkSvg(label) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 ' + W + ' ' + H); s.setAttribute('role', 'img'); s.setAttribute('aria-label', label); s.setAttribute('class', 'fdmsvg'); return s; }
  function legend(parent) {
    const lg = el('div', 'fdmleg'); [['#ff8a3d', t('fdmTargets')], ['#4cc9f0', t('fdmTele')]].forEach(function (x) { const sp = el('span', ''); const d = el('i', 'fdmdot'); d.style.background = x[0]; sp.appendChild(d); sp.appendChild(document.createTextNode(x[1])); lg.appendChild(sp); }); parent.appendChild(lg);
  }
  /* the player's read-only card for one hour */
  function viewer(parent, map, hour) {
    const h = hourData(map, hour); if (!h.tg.length && !h.pins.length) return;
    const c = el('div', 'card fdmcard'); parent.appendChild(c); c.appendChild(el('strong', '', t('fdmMap')));
    const svg = mkSvg(t('fdmMap')); c.appendChild(svg); draw(svg, h, false); legend(c);
    const ul = el('ol', 'fdmlist'); h.tg.forEach(function (k) { ul.appendChild(el('li', '', t(NAME[k]))); });
    if (h.tg.length) { c.appendChild(el('p', 'muted', t('fdmTargets') + ':')); c.appendChild(ul); }
    if (h.pins.length) { const p = el('p', ''); p.appendChild(el('b', '', t('fdmTele') + ': ')); p.appendChild(document.createTextNode(h.pins.map(function (x) { return x.n || '·'; }).join(', '))); c.appendChild(p); }
    c.appendChild(el('p', 'muted', t('fdmHint')));
  }
  return { W: W, H: H, KEYS: KEYS, NAME: NAME, near: near, draw: draw, mkSvg: mkSvg, legend: legend, viewer: viewer, hourData: hourData };
})();
