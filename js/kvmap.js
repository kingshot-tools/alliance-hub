/* kvmap.js - the KvK map: the Castle and the four turrets, with a coloured tag for every rally that attacks each one. Original drawing. */
const KVM = (function () {
  const NS = 'http://www.w3.org/2000/svg';
  const B = { castle: { n: 'Castle', x: 390, y: 345, r: 62 }, N: { n: 'North turret', x: 390, y: 95, r: 46 }, E: { n: 'East turret', x: 665, y: 345, r: 46 }, S: { n: 'South turret', x: 390, y: 600, r: 46 }, W: { n: 'West turret', x: 115, y: 345, r: 46 } };
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function icon(k) {
    return k === 'castle'
      ? '<path d="M-36 24v-40h12v-12h12v12h12v-12h12v12h12v-12h12v12h12v40z" fill="#2b3550" stroke="#f6d77a" stroke-width="2.6"/><path d="M-9 24v-18a9 9 0 0 1 18 0v18z" fill="#0b1018"/>'
      : '<path d="M-14 22v-38l14-14 14 14v38z" fill="#2b3550" stroke="#f6d77a" stroke-width="2.4"/><path d="M-5 22v-10h10v10" fill="#0b1018"/><path d="M0-30v-12" stroke="#f6d77a" stroke-width="3"/>';
  }
  function bkey(r) { return r.kind === 'castle' ? 'castle' : r.turret; }
  function name(k) { return B[k].n; }
  /* o = { rallies: [{id, kind, turret, leader, count, mine}], sel: rallyId|'b:<key>'|null, hint, onRally(r), onBuilding(key, rallies) } -> { el, draw() } */
  function make(o) {
    const box = document.createElement('div'); box.className = 'mapbox';
    const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 780 725'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'KvK map'); box.appendChild(svg);
    function draw() {
      const rs = o.rallies, idx = {}; rs.forEach(function (r, i) { idx[r.id] = i; });
      const nS = rs.filter(function (r) { return bkey(r) === 'S'; }).length, H = Math.max(725, 600 + 94 + Math.min(nS, 4) * 28 + (nS > 4 ? 24 : 0) + 40);
      svg.setAttribute('viewBox', '0 0 780 ' + H);
      let h = '<defs><radialGradient id="kvg" cx=".5" cy=".5" r=".7"><stop offset="0" stop-color="#6b4a2a"/><stop offset="1" stop-color="#3d2a1a"/></radialGradient></defs>';
      h += '<rect x="20" y="20" width="740" height="' + (H - 55) + '" rx="40" fill="url(#kvg)" stroke="#a9794a" stroke-width="3"/><path d="M390 40L740 345 390 650 40 345z" fill="none" stroke="#e9b44c33" stroke-width="2" stroke-dasharray="6 8"/><path d="M390 95L665 345 390 600 115 345z" fill="none" stroke="#e9b44c22" stroke-width="2"/>';
      Object.keys(B).forEach(function (k) {
        const b = B[k], here = rs.filter(function (r) { return bkey(r) === k; });
        const dim = o.sel != null && !here.some(function (r) { return r.id === o.sel; }) && o.sel !== 'b:' + k;
        const c = here.length ? '#e9b44c' : '#8fa0ba';
        h += '<g class="b' + (dim ? ' dim' : '') + '" data-k="' + k + '" tabindex="0" role="button" aria-label="' + esc(b.n) + '" transform="translate(' + b.x + ' ' + b.y + ')">'
          + '<circle r="' + (b.r + 8) + '" fill="' + c + '" fill-opacity="' + (here.length ? '.14' : '.06') + '" stroke="' + c + '" stroke-width="4"' + (here.length ? '' : ' stroke-dasharray="7 6"') + '/>'
          + (here.some(function (r) { return r.mine; }) ? '<circle r="' + (b.r + 18) + '" class="kvme"/>' : '') + icon(k) + '<text class="lbl" y="' + (b.r + 36) + '">' + esc(b.n) + '</text>';
        here.slice(0, 4).forEach(function (r, j) {
          const y = b.r + 48 + j * 28;
          h += '<g class="pl" data-id="' + esc(r.id) + '"><rect x="-75" y="' + y + '" width="150" height="24" rx="12" fill="' + SWM.COLORS[idx[r.id] % SWM.COLORS.length] + '"/><text class="pill" y="' + (y + 18) + '">' + esc((r.leader || '?') + (r.count != null ? ' · ' + r.count : '')) + '</text></g>';
        });
        if (here.length > 4) h += '<text class="lbl" y="' + (b.r + 48 + 4 * 28 + 18) + '" style="font-size:16px">+' + (here.length - 4) + ' more</text>';
        h += '</g>';
      });
      svg.innerHTML = h;
      svg.querySelectorAll('.pl').forEach(function (g) {
        g.addEventListener('click', function (e) { e.stopPropagation(); const r = rs.filter(function (x) { return x.id === g.getAttribute('data-id'); })[0]; if (r && o.onRally) o.onRally(r); });
      });
      svg.querySelectorAll('.b').forEach(function (g) {
        const k = g.getAttribute('data-k');
        function go() { if (o.onBuilding) o.onBuilding(k, rs.filter(function (r) { return bkey(r) === k; })); }
        g.addEventListener('click', go); g.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
      });
    }
    draw();
    return { el: box, draw: draw };
  }
  return { make: make, B: B, bkey: bkey, name: name };
})();
