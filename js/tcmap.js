/* tcmap.js - the Tri-Alliance Clash map: my own drawing of the 93 buildings (A1-A31, B1-B31, C1-C31) and the center, the routes between them, and the drawing. */
const TCM = {
  W: 2048, H: 1500,
  nodes: {"A1":[1030,1404],"A2":[879,1288],"A3":[1046,1271],"A4":[1169,1301],"A5":[774,1216],"A6":[958,1208],"A7":[1127,1203],"A8":[1302,1210],"A9":[648,1140],"A10":[879,1155],"A11":[1203,1159],"A12":[1417,1131],"A13":[538,1076],"A14":[739,1081],"A15":[964,1083],"A16":[1124,1085],"A17":[1324,1066],"A18":[1531,1191],"A19":[306,1048],"A20":[622,1017],"A21":[841,1018],"A22":[1039,1038],"A23":[1236,1013],"A24":[731,940],"A25":[925,949],"A26":[1161,956],"A27":[1320,964],"A28":[843,861],"A29":[1039,873],"A30":[948,808],"A31":[1129,818],"B1":[137,469],"B2":[293,346],"B3":[264,465],"B4":[194,573],"B5":[455,230],"B6":[356,399],"B7":[352,521],"B8":[324,637],"B9":[607,135],"B10":[422,365],"B11":[416,585],"B12":[434,731],"B13":[773,142],"B14":[579,260],"B15":[514,398],"B16":[508,508],"B17":[527,654],"B18":[322,830],"B19":[952,188],"B20":[876,207],"B21":[622,338],"B22":[585,469],"B23":[621,605],"B24":[793,285],"B25":[709,391],"B26":[714,542],"B27":[647,708],"B28":[939,318],"B29":[814,473],"B30":[892,439],"B31":[815,576],"C1":[1917,468],"C2":[1825,587],"C3":[1804,464],"C4":[1730,314],"C5":[1721,650],"C6":[1714,514],"C7":[1751,426],"C8":[1591,213],"C9":[1621,733],"C10":[1633,575],"C11":[1624,359],"C12":[1432,196],"C13":[1509,816],"C14":[1537,658],"C15":[1544,505],"C16":[1553,393],"C17":[1515,256],"C18":[1280,197],"C19":[1659,922],"C20":[1425,733],"C21":[1427,607],"C22":[1462,465],"C23":[1421,326],"C24":[1319,675],"C25":[1349,537],"C26":[1349,393],"C27":[1273,316],"C28":[1310,777],"C29":[1237,466],"C30":[1228,576],"C31":[1124,446],"Center":[1047,668]},
  edges: [["A1","A2"],["A1","A3"],["A1","A4"],["A10","A14"],["A10","A15"],["A10","A5"],["A10","A6"],["A11","A16"],["A11","A17"],["A11","A7"],["A11","A8"],["A12","A17"],["A12","A18"],["A12","A8"],["A13","A19"],["A13","A20"],["A13","A9"],["A14","A20"],["A14","A21"],["A14","A9"],["A15","A21"],["A15","A22"],["A15","A7"],["A16","A22"],["A16","A23"],["A16","A6"],["A17","A23"],["A18","C19"],["A19","B18"],["A2","A5"],["A2","A6"],["A20","A24"],["A21","A24"],["A21","A25"],["A22","A25"],["A22","A26"],["A23","A26"],["A23","A27"],["A24","A28"],["A25","A29"],["A26","A29"],["A27","A31"],["A27","C28"],["A28","A30"],["A28","B27"],["A29","A30"],["A29","A31"],["A3","A6"],["A3","A7"],["A30","B31"],["A30","Center"],["A31","C30"],["A31","Center"],["A4","A8"],["A5","A9"],["B1","B2"],["B10","B14"],["B10","B15"],["B10","B6"],["B11","B16"],["B11","B17"],["B11","B7"],["B11","B8"],["B12","B17"],["B12","B18"],["B12","B8"],["B13","B14"],["B13","B20"],["B15","B21"],["B15","B22"],["B15","B7"],["B16","B22"],["B16","B23"],["B16","B6"],["B17","B23"],["B17","B27"],["B19","B20"],["B19","C18"],["B2","B5"],["B2","B6"],["B20","B24"],["B21","B25"],["B21","B5"],["B22","B25"],["B22","B26"],["B23","B26"],["B24","B25"],["B24","B9"],["B25","B29"],["B26","B29"],["B27","B31"],["B28","C27"],["B29","B30"],["B3","B6"],["B3","B7"],["B30","C31"],["B30","Center"],["B31","Center"],["B4","B8"],["B5","B9"],["C1","C4"],["C10","C14"],["C10","C15"],["C10","C5"],["C10","C6"],["C11","C16"],["C11","C17"],["C11","C7"],["C12","C17"],["C12","C27"],["C13","C19"],["C13","C20"],["C13","C9"],["C14","C20"],["C14","C21"],["C14","C9"],["C15","C21"],["C15","C22"],["C16","C22"],["C16","C23"],["C16","C6"],["C17","C23"],["C17","C8"],["C18","C23"],["C2","C5"],["C2","C6"],["C20","C24"],["C20","C28"],["C21","C24"],["C21","C25"],["C22","C25"],["C22","C26"],["C23","C26"],["C24","C30"],["C25","C29"],["C26","C27"],["C26","C29"],["C3","C6"],["C3","C7"],["C30","Center"],["C31","Center"],["C4","C8"],["C5","C9"]],
  big: { A1: 1, B1: 1, C1: 1, Center: 1 },
  edgeList: null,
  setEdges: function (list) { if (!Array.isArray(list)) { TCM.edgeList = null; TCM.adj = null; return; } TCM.edgeList = (list).filter(function (e) { return TCM.nodes[e[0]] && TCM.nodes[e[1]] && e[0] !== e[1]; }); TCM.adj = null; },
  getEdges: function () { return TCM.edgeList || TCM.edges; },
  adjacency: function () {
    if (TCM.adj) return TCM.adj; const m = {}; Object.keys(TCM.nodes).forEach(function (k) { m[k] = []; });
    TCM.getEdges().forEach(function (e) { m[e[0]].push(e[1]); m[e[1]].push(e[0]); }); TCM.adj = m; return m;
  },
  /* shortest route (fewest buildings) between two buildings, as a list of names; [] when there is none */
  path: function (from, to) {
    if (!TCM.nodes[from] || !TCM.nodes[to]) return []; if (from === to) return [from];
    const adj = TCM.adjacency(), prev = {}, q = [from]; prev[from] = null;
    for (let i = 0; i < q.length; i++) { const c = q[i]; if (c === to) break; adj[c].forEach(function (n) { if (!(n in prev)) { prev[n] = c; q.push(n); } }); }
    if (!(to in prev)) return []; const p = []; for (let c = to; c; c = prev[c]) p.unshift(c); return p;
  },
  /* a scrollable box with a zoom button; returns the svg to draw into */
  mount: function (card, redraw) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn small ghost'; b.textContent = TCM.zoom ? '− Fit' : '+ Zoom'; b.setAttribute('aria-label', 'Zoom');
    b.addEventListener('click', function () { TCM.zoom = !TCM.zoom; redraw(); }); card.appendChild(b);
    const w = document.createElement('div'); w.className = 'tcwrap' + (TCM.zoom ? ' tczoom' : ''); card.appendChild(w);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); w.appendChild(svg); return svg;
  },
  label: function (k) { return k === 'Center' ? 'Center' : k; },
  /* the corner a building belongs to: A, B, C or the center */
  area: function (k) { return k === 'Center' ? 'Center' : k.charAt(0); },
  colors: { center: '#f2b53a', left: '#5aa9ff', right: '#3ddc97', none: '#8793a8' },
  /* draw into an svg element. opt: { assign: {name: team}, prio: {team: [names]}, home: 'A', route: [names], mine: team (dim the others), onTap: fn(name), editEdges: bool, pick: name } */
  draw: function (svg, opt) {
    opt = opt || {}; const NS = 'http://www.w3.org/2000/svg'; svg.textContent = ''; svg.setAttribute('viewBox', '0 0 ' + TCM.W + ' ' + TCM.H); svg.classList.add('tcmapsvg');
    const add = function (tag, a, tx, par) { const e = document.createElementNS(NS, tag); for (const k in a) e.setAttribute(k, a[k]); if (tx != null) e.textContent = tx; (par || svg).appendChild(e); return e; };
    const defs = add('defs', {}); const g = add('radialGradient', { id: 'tcbg', cx: '50%', cy: '45%', r: '75%' }, null, defs); add('stop', { offset: '0', 'stop-color': '#2f4560' }, null, g); add('stop', { offset: '1', 'stop-color': '#1a2738' }, null, g);
    add('rect', { x: 0, y: 0, width: TCM.W, height: TCM.H, fill: 'url(#tcbg)' });
    add('rect', { x: 1040, y: 0, width: 80, height: 620, fill: '#5f8aa8', opacity: '.22' });
    const N = TCM.nodes, teamOf = opt.assign || {}, route = opt.route || [], onRoute = {}; route.forEach(function (k) { onRoute[k] = 1; });
    const inRoute = function (a, b) { const i = route.indexOf(a); return i !== -1 && (route[i + 1] === b || route[i - 1] === b); };
    TCM.getEdges().forEach(function (e) { const a = N[e[0]], b = N[e[1]], r = inRoute(e[0], e[1]); add('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: r ? '#ffffff' : '#9bb3c9', 'stroke-width': r ? 9 : 3, opacity: r ? '1' : '.45', 'stroke-linecap': 'round' }); });
    const prioNo = {}; Object.keys(opt.prio || {}).forEach(function (t) { (opt.prio[t] || []).forEach(function (k, i) { prioNo[k] = i + 1; }); });
    Object.keys(N).forEach(function (k) {
      const p = N[k], team = teamOf[k], c = TCM.colors[team || 'none'], big = TCM.big[k], r = big ? 34 : 24;
      const dim = opt.mine && team !== opt.mine && !onRoute[k] && !prioNo[k];
      const grp = add('g', { opacity: dim ? '.28' : '1', cursor: opt.onTap ? 'pointer' : 'default', 'data-k': k });
      if (opt.home && k === opt.home + '1') add('circle', { cx: p[0], cy: p[1], r: r + 14, fill: 'none', stroke: '#fff', 'stroke-width': 4, 'stroke-dasharray': '8 6' }, null, grp);
      if (opt.pick === k) add('circle', { cx: p[0], cy: p[1], r: r + 10, fill: 'none', stroke: '#fff', 'stroke-width': 6 }, null, grp);
      add('circle', { cx: p[0], cy: p[1], r: r, fill: c, stroke: onRoute[k] ? '#fff' : '#12202f', 'stroke-width': onRoute[k] ? 7 : 4 }, null, grp);
      if (prioNo[k]) { add('circle', { cx: p[0] + r * .8, cy: p[1] - r * .8, r: 17, fill: '#fff', stroke: '#12202f', 'stroke-width': 3 }, null, grp); add('text', { x: p[0] + r * .8, y: p[1] - r * .8 + 7, 'text-anchor': 'middle', 'font-size': 21, 'font-weight': 900, fill: '#12202f' }, String(prioNo[k]), grp); }
      add('text', { x: p[0], y: p[1] + r + 24, 'text-anchor': 'middle', 'font-size': k === 'Center' ? 34 : 24, 'font-weight': 800, fill: '#f3f6fb', stroke: '#12202f', 'stroke-width': 5, 'paint-order': 'stroke' }, k === 'Center' ? 'CENTER' : k, grp);
      if (opt.onTap) { const hit = add('circle', { cx: p[0], cy: p[1], r: r + 14, fill: 'transparent' }, null, grp); hit.addEventListener('click', function () { opt.onTap(k); }); }
    });
  }
};
