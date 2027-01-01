/* poster.js - KvK battle plan poster (leadership). The leader fills a form, the poster is drawn as SVG (original artwork) and saved as a PNG for Discord.
 * Two styles: A (dark, all sections) and B (timeline first). The draft is saved on the server (kv_poster, migration 042) and cached in this browser. */
const PZ_FONT = '"Segoe UI",Roboto,"Noto Sans","Noto Sans Thai","Noto Sans SC","Noto Sans Arabic",Helvetica,Arial,sans-serif';
const PZ_LBL = {
  en: { rl: 'RALLY LEADS · JOINERS', pets: 'PETS ORDER', times: 'KEY TIMES (UTC)', order: 'RALLY ORDER', leaders: 'CASTLE RALLY LEADERS', turrets: 'TURRETS', ratios: 'TROOP RATIOS', place: 'PLACEMENT', castle: 'CASTLE', kingdom: 'KINGDOM', opp: 'OPPONENT', left: 'LEFT', right: 'RIGHT' },
  it: { rl: 'CAPI RALLY · PARTECIPANTI', pets: 'ORDINE DEI PET', times: 'ORARI CHIAVE (UTC)', order: 'ORDINE DEI RALLY', leaders: 'CAPI RALLY DEL CASTELLO', turrets: 'TORRI', ratios: 'PROPORZIONI TRUPPE', place: 'POSIZIONAMENTO', castle: 'CASTELLO', kingdom: 'REGNO', opp: 'AVVERSARIO', left: 'SINISTRA', right: 'DESTRA' },
  es: { rl: 'LÍDERES DE RALLY · PARTICIPANTES', pets: 'ORDEN DE MASCOTAS', times: 'HORAS CLAVE (UTC)', order: 'ORDEN DE RALLIES', leaders: 'LÍDERES DE RALLY DEL CASTILLO', turrets: 'TORRES', ratios: 'PROPORCIÓN DE TROPAS', place: 'POSICIONAMIENTO', castle: 'CASTILLO', kingdom: 'REINO', opp: 'RIVAL', left: 'IZQUIERDA', right: 'DERECHA' },
  de: { rl: 'RALLY-ANFÜHRER · TEILNEHMER', pets: 'HAUSTIER-REIHENFOLGE', times: 'WICHTIGE ZEITEN (UTC)', order: 'RALLY-REIHENFOLGE', leaders: 'RALLY-ANFÜHRER SCHLOSS', turrets: 'TÜRME', ratios: 'TRUPPENVERHÄLTNIS', place: 'AUFSTELLUNG', castle: 'SCHLOSS', kingdom: 'KÖNIGREICH', opp: 'GEGNER', left: 'LINKS', right: 'RECHTS' },
  th: { rl: 'ผู้นำแรลลี่ · ผู้ร่วม', pets: 'ลำดับสัตว์เลี้ยง', times: 'เวลาสำคัญ (UTC)', order: 'ลำดับแรลลี่', leaders: 'ผู้นำแรลลี่ปราสาท', turrets: 'หอคอย', ratios: 'สัดส่วนทหาร', place: 'ตำแหน่ง', castle: 'ปราสาท', kingdom: 'อาณาจักร', opp: 'ฝ่ายตรงข้าม', left: 'ซ้าย', right: 'ขวา' },
  zh: { rl: '集结队长 · 参与者', pets: '宠物顺序', times: '关键时间 (UTC)', order: '集结顺序', leaders: '王城集结队长', turrets: '箭塔', ratios: '兵种比例', place: '站位', castle: '王城', kingdom: '王国', opp: '对手', left: '左侧', right: '右侧' },
  ar: { rl: 'قادة التجميع · المنضمون', pets: 'ترتيب الحيوانات الأليفة', times: 'الأوقات المهمة (UTC)', order: 'ترتيب التجميعات', leaders: 'قادة تجميع القلعة', turrets: 'الأبراج', ratios: 'نسب الجنود', place: 'التمركز', castle: 'القلعة', kingdom: 'المملكة', opp: 'الخصم', left: 'يسار', right: 'يمين' }
};
const PZ_THEME = {
  A: { bg: '#0e1626', panel: '#121d31', panel2: '#18263f', line: '#26344f', text: '#e8edf6', mute: '#9db0cc', acc: '#e8b24a', banner: '#3a2f0a', us: '#5aa2e8', them: '#ef6b6b', neutral: '#e8b24a' },
  B: { bg: '#0f2430', panel: '#143242', panel2: '#1a4054', line: '#2d5a6b', text: '#e6f3f7', mute: '#a6c8d2', acc: '#7fd6e6', banner: '#3d2f0c', us: '#5ec6e8', them: '#f08a6b', neutral: '#f0c05c' }
};
const PZ_TCOL = ['#5aa2e8', '#9db0cc', '#e8b24a', '#4cc38a', '#ef6b6b'];
let PZ = null, PZ_BG = null;
function pzA(hex, a) { const n = parseInt(hex.slice(1), 16); return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')'; }
function pzDefault(kid) {
  return { style: 'A', lang: 'en', rule: 'GOLDEN RULE: SHIELD ON BEFORE AND AFTER COMBAT', title: 'KVK BATTLE PLAN', sub: 'Quick summary · Castle battle', foot: 'KEEP YOUR SHIELD ACTIVE OUTSIDE COMBAT. GOOD LUCK!',
    times: [['10:00 – 11:30', 'Attacks on other kingdoms', 'Player castles allowed'], ['11:30 – 12:00', 'Prep and pause', 'Stop attacks, take position'], ['12:00 – 17:00', 'Castle battle', 'Castle and turrets, no player hits'], ['17:00 – 17:30', 'Peace and bubbles', 'Return home, shield on'], ['17:30 – 22:00', 'Attacks resume', 'Bubble if idle']].map(function (r) { return { t: r[0], l: r[1], n: r[2] }; }),
    order: '', leaders: '', tur: ['', '', '', ''], ratios: [{ l: 'Defence', v: '6 - 4 - 0', s: '60% inf · 40% cav · 0% arch' }, { l: 'Rally', v: '6 - 2 - 2', s: '60% inf · 20% cav · 20% arch' }, { l: 'Attack', v: '5 - 1 - 4', s: '50% inf · 10% cav · 40% arch' }],
    our: String(kid || ''), opp: '', ourLeft: true, bgDim: 72, bgBlur: 3, petsTitle: '', pets: [{ h: '', l: '', n: '', j: false }, { h: '', l: '', n: '', j: false }, { h: '', l: '', n: '', j: false }] };
}
function pzExample(S) { S.pets = [{ h: '10:00', l: 'Player A', n: 'First', j: false }, { h: '10:30', l: 'Player B', n: '', j: false }, { h: '11:00', l: 'Player C, Player D', n: 'If needed', j: false }, { h: '11:30', l: 'Player E', n: '', j: false }, { h: '12:00', l: 'Player F', n: 'Joker', j: true }]; S.order = ''; S.rl = [{ l: 'Player A', j: 'Player B, Player C, Player D, Player E, Player F' }, { l: 'Player G', j: 'Player H, Player I, Player J, Player K' }, { l: 'Player L', j: 'Player M, Player N, Player O' }]; S.leaders = ''; S.tur = ['Player F', 'Player G', 'Player H', 'Player I']; if (!S.opp) S.opp = '000'; }
function pzRL(S) { if (!Array.isArray(S.rl)) { S.rl = String(S.leaders || '').split('\n').map(function (x) { return x.trim(); }).filter(Boolean).map(function (x) { const m = x.match(/^(.*?)\s+[-\u2013:\/]\s+(.*)$/); return m ? { l: m[1], j: m[2] } : { l: x, j: '' }; }); if (!S.rl.length) S.rl = [{ l: '', j: '' }, { l: '', j: '' }]; } return S.rl; }
function pzLoad(id, kid) { let s = null; try { s = JSON.parse(localStorage.getItem('hub_poster_' + id) || 'null'); } catch (e) {} const d = pzDefault(kid); return s && typeof s === 'object' ? Object.assign(d, s) : d; }
let pzTimer = null, pzStatus = null;
function pzClean() { const o = Object.assign({}, PZ); delete o.__id; delete o.bg; return o; }
function pzSave() {
  try { localStorage.setItem('hub_poster_' + KL.id, JSON.stringify(pzClean())); } catch (e) {}
  const id = KL.id; clearTimeout(pzTimer); if (pzStatus) pzStatus('Saving...');
  pzTimer = setTimeout(function () {
    API.rpc('kp_save', { p_event: id, p_data: pzClean() }).then(function (r) { if (pzStatus) pzStatus(r && r.ok ? 'Saved. Phone and PC show the same poster.' : 'Not saved on the server. The draft stays on this device.'); })
      .catch(function () { if (pzStatus) pzStatus('Not saved on the server (migration 042 missing?). The draft stays on this device.'); });
  }, 900);
}
/* first open of the tab: the server copy wins; a draft that exists only on this device is uploaded once */
function pzSync(done) {
  const id = KL.id; let local = null;
  try { local = JSON.parse(localStorage.getItem('hub_poster_' + id) || 'null'); } catch (e) {}
  API.rpc('kp_get', { p_event: id }).then(function (r) {
    if (r && r.found && r.data) { PZ = Object.assign(pzDefault(KL.server), r.data); PZ.__id = id; try { localStorage.setItem('hub_poster_' + id, JSON.stringify(pzClean())); } catch (e) {} KL.pzMsg = 'Loaded the saved poster.'; }
    else if (local) { PZ = Object.assign(pzDefault(KL.server), local); PZ.__id = id; KL.pzMsg = 'The draft from this device was saved on the server.'; pzSave(); }
    done();
  }).catch(function () { KL.pzMsg = 'The server copy could not be read. Showing the draft of this device.'; done(); });
}

/* ---- drawing helpers ---- */
function pzEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
let pzCtx = null;
function pzMeasure(str, size, weight) { if (!pzCtx) pzCtx = document.createElement('canvas').getContext('2d'); pzCtx.font = (weight || 400) + ' ' + size + 'px ' + PZ_FONT; return pzCtx.measureText(str).width; }
function pzWrap(str, size, maxW, weight) {
  const out = []; String(str || '').split('\n').forEach(function (para) {
    let line = ''; const words = para.split(/(\s+)/);
    words.forEach(function (w) {
      const cand = line + w;
      if (line && pzMeasure(cand.trim(), size, weight) > maxW) { out.push(line.trim()); line = w.trim() ? w : ''; } else line = cand;
      while (pzMeasure(line.trim(), size, weight) > maxW && line.length > 1) { let k = line.length; while (k > 1 && pzMeasure(line.slice(0, k), size, weight) > maxW) k--; out.push(line.slice(0, k)); line = line.slice(k); }
    });
    out.push(line.trim());
  });
  return out.filter(function (l, i, a) { return l || a.length === 1; });
}
function pzT(x, y, str, size, fill, o) { o = o || {}; return '<text x="' + x + '" y="' + y + '" font-size="' + size + '" font-weight="' + (o.w || 400) + '" fill="' + fill + '" text-anchor="' + (o.a || 'start') + '"' + (o.ls ? ' letter-spacing="' + o.ls + '"' : '') + '>' + pzEsc(str) + '</text>'; }
function pzLines(x, y, lines, size, fill, lh, o) { return lines.map(function (l, i) { return pzT(x, y + i * lh, l, size, fill, o); }).join(''); }
function pzList(s) { return String(s || '').split('\n').map(function (x) { return x.trim(); }).filter(Boolean); }

/* fortress: original drawing. A walled keep with four corner towers, a gate and a flag. */
function pzFortress(cx, cy, k) {
  const g = [];
  g.push('<g transform="translate(' + cx + ' ' + cy + ') scale(' + k + ')">');
  g.push('<ellipse cx="0" cy="62" rx="150" ry="20" fill="#05080e" opacity=".55"/>');
  const stone = '#8d96a6', dark = '#5f6878', light = '#b9c1ce', roof = '#b3382c', roofD = '#6e1f18';
  g.push('<rect x="-120" y="-2" width="240" height="64" fill="' + stone + '" stroke="' + dark + '" stroke-width="3"/>');
  for (let i = -120; i < 120; i += 24) g.push('<rect x="' + i + '" y="-16" width="14" height="14" fill="' + light + '" stroke="' + dark + '" stroke-width="2"/>');
  for (let r = 0; r < 4; r++) for (let c = 0; c < 10; c++) g.push('<rect x="' + (-118 + c * 24 + (r % 2) * 12) + '" y="' + (4 + r * 15) + '" width="22" height="12" fill="none" stroke="' + dark + '" stroke-width="1" opacity=".55"/>');
  [[-124, 0], [124, 0]].forEach(function (p) {
    const x = p[0];
    g.push('<rect x="' + (x - 26) + '" y="-46" width="52" height="108" fill="' + light + '" stroke="' + dark + '" stroke-width="3"/>');
    for (let i = -26; i < 26; i += 17) g.push('<rect x="' + (x + i) + '" y="-58" width="12" height="12" fill="' + light + '" stroke="' + dark + '" stroke-width="2"/>');
    g.push('<rect x="' + (x - 5) + '" y="-28" width="10" height="24" rx="5" fill="#1b2230"/>');
    g.push('<rect x="' + (x - 5) + '" y="14" width="10" height="24" rx="5" fill="#1b2230"/>');
  });
  g.push('<rect x="-44" y="-86" width="88" height="148" fill="' + stone + '" stroke="' + dark + '" stroke-width="3"/>');
  for (let i = -44; i < 44; i += 20) g.push('<rect x="' + i + '" y="-98" width="14" height="14" fill="' + light + '" stroke="' + dark + '" stroke-width="2"/>');
  g.push('<rect x="-24" y="-64" width="12" height="26" rx="6" fill="#1b2230"/><rect x="12" y="-64" width="12" height="26" rx="6" fill="#1b2230"/>');
  g.push('<path d="M-56 -98L0 -158L56 -98Z" fill="' + roof + '" stroke="' + roofD + '" stroke-width="3"/>');
  g.push('<line x1="0" y1="-158" x2="0" y2="-198" stroke="#e8edf6" stroke-width="3"/><path d="M0 -198L36 -186L0 -174Z" fill="#e8b24a" stroke="#7a5a1e" stroke-width="2"/>');
  g.push('<path d="M-34 62V18a34 34 0 0 1 68 0V62Z" fill="#1b2230" stroke="' + dark + '" stroke-width="4"/>');
  for (let i = -24; i <= 24; i += 12) g.push('<line x1="' + i + '" y1="-4" x2="' + i + '" y2="62" stroke="#3a4558" stroke-width="3"/>');
  for (let j = 6; j < 62; j += 16) g.push('<line x1="-34" y1="' + j + '" x2="34" y2="' + j + '" stroke="#3a4558" stroke-width="3"/>');
  g.push('</g>');
  return g.join('');
}
function pzTurret(x, y, col, dark, k) {
  return '<g transform="translate(' + x + ' ' + y + ') scale(' + k + ')"><ellipse cx="0" cy="44" rx="44" ry="11" fill="#05080e" opacity=".55"/>' +
    '<rect x="-26" y="-34" width="52" height="78" fill="#a9b1be" stroke="#5f6878" stroke-width="3"/>' +
    [-26, -9, 9].map(function (i) { return '<rect x="' + i + '" y="-46" width="16" height="13" fill="#b9c1ce" stroke="#5f6878" stroke-width="2"/>'; }).join('') +
    '<rect x="-26" y="-6" width="52" height="10" fill="' + col + '" stroke="' + dark + '" stroke-width="2"/>' +
    '<rect x="-5" y="-26" width="10" height="16" rx="5" fill="#1b2230"/><path d="M-11 44V26a11 11 0 0 1 22 0V44Z" fill="#1b2230"/>' +
    '<line x1="0" y1="-46" x2="0" y2="-80" stroke="#e8edf6" stroke-width="3"/><path d="M0 -80L30 -70L0 -60Z" fill="' + col + '" stroke="' + dark + '" stroke-width="2"/></g>';
}
function pzMap(S, TH, L, y0, H) {
  const W = 1080, x0 = 40, w = W - 80, cx = W / 2, cy = y0 + H * 0.52, hx = Math.min(300, w * 0.3), hy = H * 0.33;
  const usC = TH.us, thC = TH.them, lc = S.ourLeft ? usC : thC, rc = S.ourLeft ? thC : usC;
  const lname = S.ourLeft ? L.kingdom + ' ' + (S.our || '') : (S.opp ? L.kingdom + ' ' + S.opp : L.opp);
  const rname = S.ourLeft ? (S.opp ? L.kingdom + ' ' + S.opp : L.opp) : L.kingdom + ' ' + (S.our || '');
  const P = { t4: [cx, cy - hy], t3: [cx + hx, cy], t1: [cx, cy + hy], t2: [cx - hx, cy] };
  const o = ['<rect x="' + x0 + '" y="' + y0 + '" width="' + w + '" height="' + H + '" rx="20" fill="' + TH.panel + '" stroke="' + TH.line + '" stroke-width="2"/>'];
  o.push('<path d="M' + P.t4 + 'L' + P.t3 + 'L' + P.t1 + 'L' + P.t2 + 'Z" fill="' + TH.bg + '" opacity=".6"/>');
  o.push('<path d="M' + P.t4 + 'L' + P.t2 + 'L' + P.t1 + '" fill="none" stroke="' + lc + '" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>');
  o.push('<path d="M' + P.t4 + 'L' + P.t3 + 'L' + P.t1 + '" fill="none" stroke="' + rc + '" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>');
  [[P.t4, P.t2], [P.t2, P.t1], [P.t4, P.t3], [P.t3, P.t1]].forEach(function (s, i) { const mx = (s[0][0] + s[1][0]) / 2, my = (s[0][1] + s[1][1]) / 2; o.push('<circle cx="' + mx + '" cy="' + my + '" r="11" fill="' + TH.bg + '" stroke="' + (i < 2 ? lc : rc) + '" stroke-width="5"/>'); });
  o.push(pzFortress(cx, cy + 8, 0.85));
  o.push(pzT(cx, cy + 8 + 62 * 0.85 + 36, L.castle, 26, TH.acc, { w: 700, a: 'middle', ls: 2 }));
  const tc = { t1: lc, t2: lc, t3: rc, t4: TH.neutral }, k = 1;
  [['t1', 'T1', 0], ['t2', 'T2', 1], ['t3', 'T3', 2], ['t4', 'T4', 3]].forEach(function (a) {
    const p = P[a[0]]; o.push(pzTurret(p[0], p[1] - 6, tc[a[0]], '#0b1220', k));
    const by = (a[0] === 't4' || a[0] === 't1') ? p[1] + 6 : p[1] + 70 * k;
    o.push(pzT((a[0] === 't4' || a[0] === 't1') ? p[0] + 58 * k : p[0], by + ((a[0] === 't4' || a[0] === 't1') ? 0 : 14), a[1], 30, tc[a[0]], { w: 700, a: (a[0] === 't4' || a[0] === 't1') ? 'start' : 'middle' }));
    const nm = (S.tur[a[2]] || '').trim();
    if (nm) { const nw = Math.min(300, pzMeasure(nm, 24, 600) + 30), nx = (a[0] === 't4' || a[0] === 't1') ? p[0] + 58 * k : p[0] - nw / 2, ny = by + ((a[0] === 't4' || a[0] === 't1') ? 12 : 26); o.push('<rect x="' + nx + '" y="' + ny + '" width="' + nw + '" height="38" rx="10" fill="' + TH.panel2 + '" stroke="' + tc[a[0]] + '" stroke-width="2"/>' + pzT(nx + nw / 2, ny + 27, nm.length > 22 ? nm.slice(0, 21) + '…' : nm, 24, TH.text, { w: 600, a: 'middle' })); }
  });
  o.push(pzT(x0 + 24, y0 + 44, lname, 30, lc, { w: 700 }) + pzT(x0 + 24, y0 + 76, L.left, 22, TH.mute));
  o.push(pzT(x0 + w - 24, y0 + 44, rname, 30, rc, { w: 700, a: 'end' }) + pzT(x0 + w - 24, y0 + 76, L.right, 22, TH.mute, { a: 'end' }));
  return o.join('');
}
function pzBuild(S) {
  let TH = PZ_THEME[S.style] || PZ_THEME.A; const hasBg = !!PZ_BG; if (hasBg) TH = Object.assign({}, TH, { panel: pzA(TH.panel, 0.88), panel2: pzA(TH.panel2, 0.92) });
  const L = PZ_LBL[S.lang] || PZ_LBL.en, W = 1080, P = 40, IW = W - 2 * P, parts = []; let y = 0;
  function sec(label, paw) {
    y += 34; const ox = paw ? 44 : 0, ex = P + ox + pzMeasure(label, 30, 700) + 22 + label.length * 2;
    if (paw) parts.push('<g transform="translate(' + P + ' ' + (y + 2) + ') scale(1.3)" fill="' + TH.acc + '"><ellipse cx="12" cy="16" rx="6" ry="5"/><circle cx="5" cy="10" r="2.6"/><circle cx="9.5" cy="5.5" r="2.6"/><circle cx="14.5" cy="5.5" r="2.6"/><circle cx="19" cy="10" r="2.6"/></g>');
    parts.push(pzT(P + ox, y + 26, label, 30, TH.acc, { w: 700, ls: 2 })); parts.push('<rect x="' + ex + '" y="' + (y + 16) + '" width="' + (W - P - ex) + '" height="2" fill="' + TH.line + '"/>'); y += 50;
  }
  parts.push('<defs><pattern id="hz" width="40" height="40" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><rect width="20" height="40" fill="#e8b24a"/><rect x="20" width="20" height="40" fill="#1a1202"/></pattern></defs>');
  if (S.rule) { parts.push('<rect width="' + W + '" height="16" fill="url(#hz)"/><rect y="16" width="' + W + '" height="66" fill="' + TH.banner + '"/>' + pzT(W / 2, 62, S.rule, 28, '#f0c05c', { w: 700, a: 'middle' }) + '<rect y="82" width="' + W + '" height="16" fill="url(#hz)"/>'); y = 98; }
  if (S.style === 'A') {
    y += 90; parts.push(pzT(W / 2, y, S.title, 88, TH.acc, { w: 800, a: 'middle', ls: 3 }));
    if (S.sub) { y += 50; parts.push(pzT(W / 2, y, S.sub, 34, TH.mute, { w: 600, a: 'middle', ls: 1 })); }
  } else {
    y += 86; parts.push(pzT(P, y, S.title, 72, TH.acc, { w: 800 }));
    if (S.sub) { y += 48; parts.push(pzT(P, y, S.sub, 32, TH.mute, { w: 600 })); }
  }
  y += 10;
  const times = S.times.filter(function (r) { return r.t || r.l; });
  if (times.length) {
    sec(L.times);
    if (S.style === 'A') {
      const n = times.length, gap = 12, bw = (IW - (n - 1) * gap) / n; let h = 0, mx = 1; const cells = times.map(function (r) { const ll = pzWrap(r.l, 23, bw - 24, 700), nl = pzWrap(r.n, 19, bw - 24, 400); h = Math.max(h, 24 + 36 + ll.length * 28 + nl.length * 24 + 24); const tl = pzWrap(r.t, 26, bw - 20, 800); mx = Math.max(mx, tl.length); return { r: r, ll: ll, nl: nl, tl: tl }; });
      cells.forEach(function (c, i) { const x = P + i * (bw + gap), col = PZ_TCOL[i % 5], th = c.tl.length; const hh = h + (mx - 1) * 30;
        parts.push('<rect x="' + x + '" y="' + y + '" width="' + bw + '" height="' + hh + '" rx="14" fill="' + TH.panel + '" stroke="' + col + '" stroke-width="2"/><rect x="' + x + '" y="' + y + '" width="' + bw + '" height="10" rx="5" fill="' + col + '"/>');
        let yy = y + 48; parts.push(pzLines(x + 12, yy, c.tl, 26, col, 30, { w: 800 })); yy += (th - 1) * 30 + 38; parts.push(pzLines(x + 12, yy, c.ll, 23, TH.text, 28, { w: 700 })); yy += c.ll.length * 28 + 4; parts.push(pzLines(x + 12, yy, c.nl, 19, TH.mute, 24)); });
      y += h + (mx - 1) * 30 + 6;
    } else {
      const lx = P + 30;
      times.forEach(function (r, i) {
        const nl = pzWrap(r.n, 24, IW - 270, 400), ll = pzWrap(r.l, 30, IW - 270, 700), hh = Math.max(70, ll.length * 36 + nl.length * 30 + 16);
        parts.push('<circle cx="' + lx + '" cy="' + (y + 22) + '" r="11" fill="' + TH.bg + '" stroke="' + PZ_TCOL[i % 5] + '" stroke-width="5"/>');
        if (i < times.length - 1) parts.push('<rect x="' + (lx - 2) + '" y="' + (y + 34) + '" width="4" height="' + (hh - 12) + '" fill="' + TH.line + '"/>');
        parts.push(pzT(lx + 34, y + 32, r.t, 30, PZ_TCOL[i % 5], { w: 800 }) + pzLines(lx + 290 - 20, y + 32, ll, 30, TH.text, 36, { w: 700 }) + pzLines(lx + 290 - 20, y + 32 + ll.length * 36 - 4, nl, 24, TH.mute, 30));
        y += hh + 6;
      });
    }
  }
  const pets = (S.pets || []).filter(function (r) { return r.h || r.l; });
  if (pets.length) {
    sec((S.petsTitle || '').trim() || L.pets, true);
    const per = 3, ar = 30, bw = (IW - (per - 1) * ar) / per;
    for (let r0 = 0; r0 < pets.length; r0 += per) {
      const row = pets.slice(r0, r0 + per).map(function (q) { return { q: q, pl: pzWrap(q.h, 26, bw - 60, 800).slice(0, 2), nl: pzWrap(q.n, 20, bw - 24, 400).slice(0, 2), ll: pzWrap(q.l, 26, bw - 28, 700).slice(0, 4) }; });
      const hh = 24 + Math.max.apply(null, row.map(function (c) { return Math.max(1, c.pl.length) * 30 + c.nl.length * 24 + c.ll.length * 32 + 22; }));
      row.forEach(function (c, i) {
        const x = P + i * (bw + ar), n = r0 + i + 1, jk = !!c.q.j;
        parts.push('<rect x="' + x + '" y="' + y + '" width="' + bw + '" height="' + hh + '" rx="14" fill="' + TH.panel + '" stroke="' + (jk ? TH.acc : TH.line) + '" stroke-width="' + (jk ? 3 : 2) + '"/><circle cx="' + (x + 30) + '" cy="' + (y + 34) + '" r="17" fill="' + TH.acc + '"/>' + pzT(x + 30, y + 42, jk ? '\u2605' : String(n), 22, '#1a1202', { w: 800, a: 'middle' }));
        let yy = y + 42; parts.push(pzLines(x + 58, yy, c.pl, 26, TH.acc, 30, { w: 800 })); yy += Math.max(1, c.pl.length) * 30 + 2;
        if (c.nl.length) { parts.push(pzLines(x + 14, yy, c.nl, 20, TH.mute, 24)); yy += c.nl.length * 24; }
        parts.push(pzLines(x + 14, yy + 10, c.ll, 26, TH.text, 32, { w: 700 }));
        if (i < row.length - 1) parts.push('<path d="M' + (x + bw + 8) + ' ' + (y + hh / 2 - 12) + 'L' + (x + bw + 22) + ' ' + (y + hh / 2) + 'L' + (x + bw + 8) + ' ' + (y + hh / 2 + 12) + '" fill="none" stroke="' + TH.mute + '" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>');
      });
      y += hh + 14;
    }
    y -= 6;
  }
  const lead = pzRL(S).filter(function (r) { return r.l.trim() || r.j.trim(); }), tur = S.tur.map(function (n, i) { return n.trim() ? { t: 'T' + (i + 1), n: n.trim() } : null; }).filter(Boolean);
  if (lead.length) {
    sec(L.rl); const per = 2, gap = 16, bw = (IW - gap) / 2;
    for (let r0 = 0; r0 < lead.length; r0 += per) {
      const row = lead.slice(r0, r0 + per).map(function (q, i) { return { q: q, n: r0 + i + 1, nl: pzWrap(q.l, 30, bw - 90, 800).slice(0, 2), jl: pzWrap(q.j, 25, bw - 36, 500) }; });
      const hh = 24 + Math.max.apply(null, row.map(function (c) { return Math.max(1, c.nl.length) * 36 + 14 + c.jl.length * 31; })) + 36;
      row.forEach(function (c, i) {
        const x = P + i * (bw + gap);
        parts.push('<rect x="' + x + '" y="' + y + '" width="' + bw + '" height="' + hh + '" rx="16" fill="' + TH.panel + '" stroke="' + TH.line + '" stroke-width="2"/><rect x="' + x + '" y="' + y + '" width="' + bw + '" height="10" rx="5" fill="' + TH.acc + '"/><circle cx="' + (x + 36) + '" cy="' + (y + 54) + '" r="20" fill="' + TH.acc + '"/>' + pzT(x + 36, y + 63, String(c.n), 26, '#1a1202', { w: 800, a: 'middle' }));
        let yy = y + 62; parts.push(pzLines(x + 70, yy, c.nl, 30, TH.acc, 36, { w: 800 })); yy += Math.max(1, c.nl.length) * 36 + 8;
        if (c.jl.length) { parts.push('<rect x="' + (x + 18) + '" y="' + (yy - 22) + '" width="' + (bw - 36) + '" height="2" fill="' + TH.line + '"/>'); parts.push(pzLines(x + 18, yy + 12, c.jl, 25, TH.text, 31, { w: 500 })); }
      });
      y += hh + 14;
    }
    y -= 8;
  }
  if (tur.length) {
    sec(L.turrets); const per = Math.min(4, tur.length), gap = 14, bw = (IW - (per - 1) * gap) / per;
    for (let r0 = 0; r0 < tur.length; r0 += per) {
      const row = tur.slice(r0, r0 + per).map(function (q) { return { q: q, nl: pzWrap(q.n, 26, bw - 90, 700).slice(0, 3) }; });
      const hh = 28 + Math.max.apply(null, row.map(function (c) { return Math.max(1, c.nl.length) * 32; })) + 14;
      row.forEach(function (c, i) { const x = P + i * (bw + gap);
        parts.push('<rect x="' + x + '" y="' + y + '" width="' + bw + '" height="' + hh + '" rx="14" fill="' + TH.panel + '" stroke="' + TH.line + '" stroke-width="2"/>' + pzT(x + 16, y + 48, c.q.t, 30, TH.acc, { w: 800 }) + pzLines(x + 70, y + 46, c.nl, 26, TH.text, 32, { w: 700 })); });
      y += hh + 14;
    }
    y -= 8;
  }
  const rat = S.ratios.filter(function (r) { return r.l || r.v; });
  if (rat.length) {
    sec(L.ratios); const per = Math.min(3, rat.length), gap = 14, bw = (IW - (per - 1) * gap) / per;
    for (let r0 = 0; r0 < rat.length; r0 += per) {
      const row = rat.slice(r0, r0 + per).map(function (r) { return { r: r, nl: pzWrap(r.l, 28, bw - 36, 700).slice(0, 2), sl: pzWrap(r.s, 20, bw - 28, 400).slice(0, 3) }; });
      const nmax = Math.max.apply(null, row.map(function (c) { return Math.max(1, c.nl.length); })), smax = Math.max.apply(null, row.map(function (c) { return c.sl.length; })), hh = 30 + nmax * 34 + 62 + smax * 24 + 14;
      row.forEach(function (c, i) { const x = P + i * (bw + gap);
        parts.push('<rect x="' + x + '" y="' + y + '" width="' + bw + '" height="' + hh + '" rx="16" fill="' + TH.panel + '" stroke="' + TH.line + '" stroke-width="2"/>' + pzLines(x + 18, y + 38, c.nl, 28, TH.text, 34, { w: 700 }) + pzT(x + 18, y + 30 + nmax * 34 + 48, c.r.v, 46, TH.acc, { w: 800 }) + pzLines(x + 18, y + 30 + nmax * 34 + 78, c.sl, 20, TH.mute, 24)); });
      y += hh + 14;
    }
    y -= 8;
  }
  sec(L.place); const mh = 620; parts.push(pzMap(S, TH, L, y, mh)); y += mh + 24;
  if (S.foot) { parts.push('<rect y="' + y + '" width="' + W + '" height="16" fill="url(#hz)"/><rect y="' + (y + 16) + '" width="' + W + '" height="70" fill="' + TH.banner + '"/>' + pzT(W / 2, y + 62, S.foot, 27, '#f0c05c', { w: 700, a: 'middle' })); y += 86; }
  const H = y;
  return { svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" font-family=\'' + PZ_FONT.replace(/'/g, '') + '\'><rect width="' + W + '" height="' + H + '" fill="' + TH.bg + '"/>' + (hasBg ? '<defs><filter id="bl" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="' + (Number(S.bgBlur) || 0) + '"/></filter></defs><image href="' + PZ_BG + '" x="-30" y="-30" width="' + (W + 60) + '" height="' + (H + 60) + '" preserveAspectRatio="xMidYMid slice"' + (Number(S.bgBlur) ? ' filter="url(#bl)"' : '') + '/><rect width="' + W + '" height="' + H + '" fill="' + TH.bg + '" fill-opacity="' + (Math.min(95, Math.max(0, Number(S.bgDim) || 0)) / 100) + '"/>' : '') + parts.join('') + '</svg>', w: W, h: H };
}

/* ---- the leadership tab ---- */
function klPosterTab(body) {
  if (!KL.pzSynced) { body.appendChild(el('p', 'muted', 'Loading the poster...')); KL.pzSynced = true; PZ = pzLoad(KL.id, KL.server); PZ.__id = KL.id; pzSync(function () { if (KL.tab === 'post') klDraw(); }); return; }
  if (!PZ || PZ.__id !== KL.id) { PZ = pzLoad(KL.id, KL.server); PZ.__id = KL.id; PZ_BG = null; }
  if (!PZ_BG) { try { PZ_BG = localStorage.getItem('hub_poster_bg_' + KL.id) || null; } catch (e) {} }
  const S = PZ, wrap = el('div', 'pzwrap'); body.appendChild(wrap);
  const form = el('div', 'pzform'), prev = el('div', 'pzprev'); wrap.appendChild(form); wrap.appendChild(prev);
  const stage = el('div', 'pzstage'); prev.appendChild(stage); const msg = el('p', 'hint', KL.pzMsg || ''); msg.setAttribute('aria-live', 'polite'); KL.pzMsg = null;
  const sv = el('p', 'hint', ''); sv.setAttribute('aria-live', 'polite'); pzStatus = function (m) { if (sv.isConnected) sv.textContent = m; };
  let timer = null;
  function draw() {
    const r = pzBuild(S), d = new DOMParser().parseFromString(r.svg, 'image/svg+xml'), n = document.importNode(d.documentElement, true);
    n.setAttribute('width', '100%'); n.removeAttribute('height'); n.setAttribute('role', 'img'); n.setAttribute('aria-label', S.title || 'Poster'); stage.textContent = ''; stage.appendChild(n); return r;
  }
  function changed() { pzSave(); clearTimeout(timer); timer = setTimeout(draw, 120); }
  function field(parent, label, key, o) {
    o = o || {}; const w = el('div', 'fld'); w.appendChild(el('label', 'lbl', label));
    const inp = o.area ? document.createElement('textarea') : document.createElement('input'); if (o.area) inp.rows = o.rows || 4; else inp.type = 'text'; inp.maxLength = o.max || 120; inp.value = o.get(); inp.placeholder = o.ph || '';
    inp.setAttribute('aria-label', label); inp.addEventListener('input', function () { o.set(inp.value); changed(); }); w.appendChild(inp); parent.appendChild(w); return inp;
  }
  function box(title, open) { const d = document.createElement('details'); d.className = 'card'; if (open) d.open = true; d.appendChild(el('summary', '', title)); form.appendChild(d); return d; }

  const c0 = el('div', 'card'); form.appendChild(c0); c0.appendChild(el('strong', '', 'Poster for Discord'));
  c0.appendChild(el('p', 'hint', 'Fill in what you need. Empty sections are left out. The poster is saved on the server for the leadership of this event, so phone and PC show the same one. Use invented names only when you test.'));
  const sr = el('div', 'chips'); c0.appendChild(sr);
  [['A', 'Style A · dark, all sections'], ['B', 'Style B · timeline first']].forEach(function (s) { sr.appendChild(swChip(s[1], S.style === s[0], function () { S.style = s[0]; pzSave(); KL.tab = 'post'; klDraw(); })); });
  const lr = el('div', 'fld'); lr.appendChild(el('label', 'lbl', 'Language of the fixed labels'));
  const ls = document.createElement('select'); ls.setAttribute('aria-label', 'Language of the fixed labels');
  [['en', 'English'], ['it', 'Italiano'], ['es', 'Español'], ['de', 'Deutsch'], ['th', 'ไทย'], ['zh', '中文'], ['ar', 'العربية']].forEach(function (x) { ls.appendChild(new Option(x[1], x[0])); }); ls.value = S.lang;
  ls.addEventListener('change', function () { S.lang = ls.value; changed(); }); lr.appendChild(ls); c0.appendChild(lr);
  const br = el('div', 'btnrow'); c0.appendChild(br);
  const ex = el('button', 'btn ghost', 'Fill with example names'); ex.type = 'button'; ex.addEventListener('click', function () { pzExample(S); pzSave(); klDraw(); }); br.appendChild(ex);
  const rs = el('button', 'btn ghost', 'Start again'); rs.type = 'button'; rs.addEventListener('click', function () { uiConfirm('Clear this poster and start again?', function () { PZ = pzDefault(KL.server); PZ.__id = KL.id; pzSave(); klDraw(); }); }); br.appendChild(rs);

  const cb = el('div', 'card'); form.appendChild(cb); cb.appendChild(el('strong', '', 'Background picture (optional)'));
  cb.appendChild(el('p', 'hint', 'Choose a picture from this device. It is darkened so the text stays easy to read. Use a picture you are allowed to use. It stays on this device and is not saved on the server.'));
  const fi = document.createElement('input'); fi.type = 'file'; fi.accept = 'image/*'; fi.setAttribute('aria-label', 'Background picture'); cb.appendChild(fi);
  const bgRow = el('div', 'fld'); cb.appendChild(bgRow);
  function slider(lab, key, min, max, step, unit) {
    const w = el('div', 'fld'); const lb = el('label', 'lbl', lab + ': ' + S[key] + unit); const r = document.createElement('input'); r.type = 'range'; r.min = min; r.max = max; r.step = step; r.value = S[key]; r.setAttribute('aria-label', lab);
    r.addEventListener('input', function () { S[key] = Number(r.value); lb.textContent = lab + ': ' + S[key] + unit; changed(); }); w.appendChild(lb); w.appendChild(r); cb.appendChild(w);
  }
  slider('Darkening', 'bgDim', 40, 92, 2, '%'); slider('Blur', 'bgBlur', 0, 12, 1, '');
  const rmb = el('button', 'btn ghost', 'Remove the picture'); rmb.type = 'button'; cb.appendChild(rmb);
  rmb.addEventListener('click', function () { PZ_BG = null; try { localStorage.removeItem('hub_poster_bg_' + KL.id); } catch (e) {} draw(); });
  fi.addEventListener('change', function () {
    const file = fi.files && fi.files[0]; if (!file) return;
    if (!/^image\//.test(file.type)) { msg.className = 'msg err'; msg.textContent = 'Choose an image file.'; return; }
    const u = URL.createObjectURL(file), im = new Image();
    im.onload = function () { const k = Math.min(1, 1400 / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(u);
      PZ_BG = c.toDataURL('image/jpeg', 0.82); try { localStorage.setItem('hub_poster_bg_' + KL.id, PZ_BG); } catch (e) {} msg.className = 'hint'; msg.textContent = 'Picture added.'; draw(); };
    im.onerror = function () { URL.revokeObjectURL(u); msg.className = 'msg err'; msg.textContent = 'This picture could not be read.'; };
    im.src = u;
  });

  let d = box('Title and banners', true);
  field(d, 'Top banner (the golden rule)', 'rule', { get: function () { return S.rule; }, set: function (v) { S.rule = v; }, max: 80 });
  field(d, 'Title', 'title', { get: function () { return S.title; }, set: function (v) { S.title = v; }, max: 30 });
  field(d, 'Subtitle', 'sub', { get: function () { return S.sub; }, set: function (v) { S.sub = v; }, max: 60 });
  field(d, 'Bottom banner', 'foot', { get: function () { return S.foot; }, set: function (v) { S.foot = v; }, max: 80 });

  d = box('Key times (UTC)', false);
  S.times.forEach(function (r, i) {
    const g = el('div', 'pzrow'); d.appendChild(g); g.appendChild(el('strong', '', 'Time ' + (i + 1)));
    field(g, 'Time', 't', { get: function () { return r.t; }, set: function (v) { r.t = v; }, max: 20, ph: '12:00 – 17:00' });
    field(g, 'Name', 'l', { get: function () { return r.l; }, set: function (v) { r.l = v; }, max: 40 });
    field(g, 'Note', 'n', { get: function () { return r.n; }, set: function (v) { r.n = v; }, max: 70 });
  });
  d.appendChild(el('p', 'hint', 'Leave a time empty to remove it from the poster.'));

  const pzO = KL.pzOpen; KL.pzOpen = null;
  d = box('Pets order (who opens each rally)', pzO === 'pets');
  field(d, 'Heading (optional, default: Pets order)', 'pt', { get: function () { return S.petsTitle; }, set: function (v) { S.petsTitle = v; }, max: 40 });
  d.appendChild(el('p', 'hint', 'One step for each rally, in the order of the rows. Leave a row empty to skip it.'));
  (S.pets = S.pets || []).forEach(function (r, i) {
    const g = el('div', 'pzrow'); d.appendChild(g); g.appendChild(el('strong', '', 'Step ' + (i + 1)));
    field(g, 'Player', 'l', { get: function () { return r.l; }, set: function (v) { r.l = v; }, max: 80 });
    field(g, 'Hours', 'h', { get: function () { return r.h; }, set: function (v) { r.h = v; }, max: 30, ph: '10:00 - 10:30' });
    field(g, 'Note', 'n', { get: function () { return r.n; }, set: function (v) { r.n = v; }, max: 40 });
    const bx = el('div', 'btnrow'); g.appendChild(bx);
    bx.appendChild(swChip('Joker (star)', !!r.j, function () { r.j = !r.j; pzSave(); KL.pzOpen = 'pets'; klDraw(); }));
    const rm = el('button', 'btn small danger', 'Remove this step'); rm.type = 'button'; rm.addEventListener('click', function () { S.pets.splice(i, 1); pzSave(); KL.pzOpen = 'pets'; klDraw(); }); bx.appendChild(rm);
  });
  const addp = el('button', 'btn ghost', 'Add another step'); addp.type = 'button';
  addp.addEventListener('click', function () { if (S.pets.length >= 24) { msg.className = 'msg err'; msg.textContent = 'The poster holds up to 24 steps.'; return; } S.pets.push({ h: '', l: '', n: '', j: false }); pzSave(); KL.pzOpen = 'pets'; klDraw(); });
  d.appendChild(addp);

  d = box('Rally leads and joiners', pzO === 'rl');
  d.appendChild(el('p', 'hint', 'Write the rally lead, then everyone who joins that rally.'));
  pzRL(S).forEach(function (r, i) {
    const g = el('div', 'pzrow'); d.appendChild(g); g.appendChild(el('strong', '', 'Rally ' + (i + 1)));
    field(g, 'Rally lead', 'rl' + i, { get: function () { return r.l; }, set: function (v) { r.l = v; }, max: 40 });
    field(g, 'Joiners (separate with commas)', 'rj' + i, { area: true, rows: 3, max: 400, get: function () { return r.j; }, set: function (v) { r.j = v; } });
    const rm = el('button', 'btn small danger', 'Remove this rally'); rm.type = 'button'; rm.addEventListener('click', function () { S.rl.splice(i, 1); pzSave(); KL.pzOpen = 'rl'; klDraw(); }); g.appendChild(rm);
  });
  const addl = el('button', 'btn ghost', 'Add another rally lead'); addl.type = 'button';
  addl.addEventListener('click', function () { if (S.rl.length >= 16) { msg.className = 'msg err'; msg.textContent = 'The poster holds up to 16 rally leads.'; return; } S.rl.push({ l: '', j: '' }); pzSave(); KL.pzOpen = 'rl'; klDraw(); });
  d.appendChild(addl);

  d = box('Turrets', false);
  ['T1 (bottom)', 'T2 (left)', 'T3 (right)', 'T4 (top)'].forEach(function (lab, i) { field(d, lab + ' lead', 'tur' + i, { get: function () { return S.tur[i]; }, set: function (v) { S.tur[i] = v; }, max: 40 }); });

  d = box('Troop ratios (one per player)', pzO === 'rat');
  S.ratios.forEach(function (r, i) {
    const g = el('div', 'pzrow'); d.appendChild(g); g.appendChild(el('strong', '', 'Ratio ' + (i + 1)));
    field(g, 'Name (player)', 'l', { get: function () { return r.l; }, set: function (v) { r.l = v; }, max: 30 });
    field(g, 'Ratio', 'v', { get: function () { return r.v; }, set: function (v) { r.v = v; }, max: 14, ph: '6 - 4 - 0' });
    field(g, 'Detail', 's', { get: function () { return r.s; }, set: function (v) { r.s = v; }, max: 60 });
    const rm = el('button', 'btn small danger', 'Remove this ratio'); rm.type = 'button'; rm.addEventListener('click', function () { S.ratios.splice(i, 1); pzSave(); KL.pzOpen = 'rat'; klDraw(); }); g.appendChild(rm);
  });
  const addr = el('button', 'btn ghost', 'Add another ratio'); addr.type = 'button';
  addr.addEventListener('click', function () { if (S.ratios.length >= 24) { msg.className = 'msg err'; msg.textContent = 'The poster holds up to 24 ratios.'; return; } S.ratios.push({ l: '', v: '', s: '' }); pzSave(); KL.pzOpen = 'rat'; klDraw(); });
  d.appendChild(addr);

  d = box('Map', false);
  field(d, 'Our kingdom number', 'our', { get: function () { return S.our; }, set: function (v) { S.our = v.replace(/[^0-9]/g, ''); }, max: 6 });
  field(d, 'Opponent kingdom number (or leave empty)', 'opp', { get: function () { return S.opp; }, set: function (v) { S.opp = v.replace(/[^0-9]/g, ''); }, max: 6 });
  const sd = el('div', 'chips'); d.appendChild(sd);
  sd.appendChild(swChip('We are on the left', S.ourLeft, function () { S.ourLeft = true; pzSave(); klDraw(); }));
  sd.appendChild(swChip('We are on the right', !S.ourLeft, function () { S.ourLeft = false; pzSave(); klDraw(); }));

  prev.appendChild(msg); prev.appendChild(sv);
  const pb = el('div', 'btnrow'); prev.appendChild(pb);
  const dl = el('button', 'btn', 'Download image (PNG)'); dl.type = 'button'; pb.appendChild(dl);
  const sh = el('button', 'btn ghost', 'Share'); sh.type = 'button'; pb.appendChild(sh);
  function png(cb) {
    const r = pzBuild(S), url = URL.createObjectURL(new Blob([r.svg], { type: 'image/svg+xml;charset=utf-8' })), im = new Image();
    im.onload = function () { const c = document.createElement('canvas'); c.width = r.w; c.height = r.h; c.getContext('2d').drawImage(im, 0, 0, r.w, r.h); URL.revokeObjectURL(url); c.toBlob(function (b) { cb(b); }, 'image/png'); };
    im.onerror = function () { URL.revokeObjectURL(url); msg.textContent = 'The image could not be made on this device. Try another browser.'; msg.className = 'msg err'; };
    im.src = url;
  }
  dl.addEventListener('click', function () { png(function (b) { if (!b) return; const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'kvk-battle-plan.png'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000); msg.className = 'hint'; msg.textContent = 'Image saved. Post it in Discord.'; }); });
  sh.addEventListener('click', function () { png(function (b) { if (!b) return; const f = new File([b], 'kvk-battle-plan.png', { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [f] })) navigator.share({ files: [f], title: S.title }).catch(function () {}); else { msg.className = 'hint'; msg.textContent = 'Sharing is not available here. Use Download image.'; } }); });
  draw();
}
