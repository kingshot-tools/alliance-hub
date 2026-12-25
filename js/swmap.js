/* swmap.js - the Swordland map: an original vector drawing, buildings coloured by the team responsible. Used by the player plan and the leadership editor. */
const SWM = (function () {
  const COLORS = ['#ff7a3d', '#4f8df0', '#58d68d', '#a874f0', '#f2c14e', '#ff6b9a', '#5fd0e6', '#c0e05a', '#e08a5a', '#8f9bff', '#7ad9b5', '#d8a0ff'];
  const POS = { 'Bell Tower': [285, 100], 'Abbey 4': [500, 120], 'Mercenary Camp': [390, 190], 'Sanctum Left': [190, 290], 'Abbey 2': [620, 300], 'Swordshrine': [390, 345], 'Abbey 1': [165, 410], 'Sanctum Right': [570, 450], 'Hall of Reformation': [390, 520], 'Abbey 3': [290, 615], 'Stables': [500, 610] };
  const NS = 'http://www.w3.org/2000/svg';
  function icon(name) {
    const k = name.split(' ')[0];
    if (k === 'Swordshrine') return '<path d="M-26 18h52l-6-26-20-22-20 22z" fill="#2b3550" stroke="#f6d77a" stroke-width="2.5"/><path d="M0-26v-14M-6-34h12" stroke="#f6d77a" stroke-width="3"/><path d="M-9 18v-16a9 9 0 0 1 18 0v16z" fill="#0b1018"/>';
    if (k === 'Bell') return '<path d="M-10 20v-44l10-12 10 12v44z" fill="#2b3550" stroke="#f6d77a" stroke-width="2.2"/><circle cx="0" cy="-10" r="5" fill="#f6d77a"/>';
    if (k === 'Mercenary') return '<path d="M-24 18l24-34 24 34z" fill="#2b3550" stroke="#f6d77a" stroke-width="2.2"/><path d="M-6 18l6-14 6 14z" fill="#0b1018"/><path d="M-30-10l-6 28M30-10l6 28" stroke="#f6d77a" stroke-width="2.4"/>';
    if (k === 'Hall') return '<ellipse cx="0" cy="4" rx="28" ry="18" fill="#2b3550" stroke="#f6d77a" stroke-width="2.2"/><ellipse cx="0" cy="4" rx="14" ry="9" fill="#0b1018"/><path d="M0-14v-14" stroke="#f6d77a" stroke-width="3"/>';
    if (k === 'Stables') return '<path d="M-26 16v-22l26-14 26 14v22z" fill="#2b3550" stroke="#f6d77a" stroke-width="2.2"/><path d="M-14 16v-14h28v14" fill="#0b1018"/>';
    if (k === 'Sanctum') return '<path d="M-24 16v-24l24-18 24 18v24z" fill="#2b3550" stroke="#f6d77a" stroke-width="2.2"/><circle r="8" cy="-2" fill="none" stroke="#f6d77a" stroke-width="2.4"/>';
    return '<path d="M-18 16v-26l18-14 18 14v26z" fill="#2b3550" stroke="#f6d77a" stroke-width="2.2"/><path d="M-5 16v-10h10v10" fill="#0b1018"/>';
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  /* o = { buildings: [names], teams: [{label, lead}], own: {building: teamIndex}, sel: teamIndex|null, onClick(building, teamIndex|undefined) } -> { el, draw() } */
  function make(o) {
    const box = document.createElement('div'); box.className = 'mapbox';
    const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 780 760'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Swordland map'); box.appendChild(svg);
    function draw() {
      let h = '<defs><radialGradient id="swg" cx=".5" cy=".5" r=".7"><stop offset="0" stop-color="#6b4a2a"/><stop offset="1" stop-color="#3d2a1a"/></radialGradient></defs>';
      h += '<rect x="20" y="20" width="740" height="720" rx="40" fill="url(#swg)" stroke="#a9794a" stroke-width="3"/>';
      h += '<path d="M390 40L740 345 390 650 40 345z" fill="none" stroke="#e9b44c33" stroke-width="2" stroke-dasharray="6 8"/>';
      o.buildings.forEach(function (n) {
        const p = POS[n]; if (!p) return;
        const ov = o.own[n], ts = ov == null ? [] : [].concat(ov), ti = ts[0], T = ti != null ? o.teams[ti] : null, c = T ? COLORS[ti % COLORS.length] : '#8fa0ba';
        const dim = o.sel != null && ts.indexOf(o.sel) === -1, many = ts.length > 1;
        let disc = '<circle r="46" fill="' + c + '" fill-opacity="' + (T ? '.22' : '.08') + '" stroke="' + c + '" stroke-width="4"' + (T ? '' : ' stroke-dasharray="7 6"') + '/>';
        if (many) { /* shared building: the circle is cut into one slice per team */
          disc = ''; ts.forEach(function (x, k) {
            const a0 = -Math.PI / 2 + k * 2 * Math.PI / ts.length, a1 = -Math.PI / 2 + (k + 1) * 2 * Math.PI / ts.length, col = COLORS[x % COLORS.length];
            disc += '<path d="M0 0L' + (46 * Math.cos(a0)).toFixed(1) + ' ' + (46 * Math.sin(a0)).toFixed(1) + 'A46 46 0 0 1 ' + (46 * Math.cos(a1)).toFixed(1) + ' ' + (46 * Math.sin(a1)).toFixed(1) + 'z" fill="' + col + '" fill-opacity=".38" stroke="' + col + '" stroke-width="4" stroke-linejoin="round"/>';
          });
        }
        const lab = ts.map(function (x) { return o.teams[x] ? o.teams[x].label + (o.teams[x].lead && !many ? ' · ' + o.teams[x].lead : '') : ''; }).join(' + ');
        h += '<g class="b' + (dim ? ' dim' : '') + '" data-b="' + esc(n) + '" tabindex="0" role="button" aria-label="' + esc(n + (T ? ', ' + lab : '')) + '" transform="translate(' + p[0] + ' ' + p[1] + ')">'
          + disc + icon(n)
          + '<text class="lbl" y="68">' + esc(n) + '</text><text class="sub" y="92">' + esc(T ? lab : ((o.special || {})[n] || '—')) + '</text></g>';
      });
      svg.innerHTML = h;
      svg.querySelectorAll('.b').forEach(function (g) {
        const b = g.getAttribute('data-b');
        function go() { o.onClick && o.onClick(b, o.own[b]); }
        g.addEventListener('click', go); g.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
      });
    }
    draw();
    return { el: box, draw: draw };
  }
  return { make: make, COLORS: COLORS, POS: POS };
})();
