/* battle.js - owner-only battle report analysis (#/admin/battles). English only.
   Reports are read from screenshots on this device (OCR), checked by the owner, then saved with br_save (migration 043). */
const BRX = (function () {
  const STATS = [['ia', 'Infantry attack'], ['id', 'Infantry defense'], ['il', 'Infantry lethality'], ['ih', 'Infantry health'], ['ca', 'Cavalry attack'], ['cd', 'Cavalry defense'], ['cl', 'Cavalry lethality'], ['ch', 'Cavalry health'], ['aa', 'Archer attack'], ['ad', 'Archer defense'], ['al', 'Archer lethality'], ['ah', 'Archer health']];
  const CLS = { inf: 'Infantry', cav: 'Cavalry', arc: 'Archer' };
  const num = function (s) { const d = String(s == null ? '' : s).replace(/[^\d]/g, ''); return d ? Number(d) : null; };
  const pct = function (s) { const v = parseFloat(String(s).replace(',', '.').replace(/[^\d.\-]/g, '')); return isFinite(v) ? v : null; };
  const sum = function (a, f) { return (a || []).reduce(function (t, x) { return t + (Number(f(x)) || 0); }, 0); };
  const r1 = function (v) { return Math.round(v * 10) / 10; }, r2 = function (v) { return Math.round(v * 100) / 100; };
  function blankSide() { return { name: '', xy: '', power: null, squad: null, losses: null, injured: null, light: null, res: null, stats: {}, troops: ['inf', 'cav', 'arc'].map(function (t) { return { t: t, tier: 11, n: null, k: null, inj: null, light: null, res: null }; }), heroes: [], gearL: [0, 1, 2, 3, 4, 5].map(function () { return { n: '', tier: '', ch: '' }; }), masters: [] }; }
  function blank() { return { v: 1, when: '', reporter: '', mine: 'att', result: 'att', note: '', att: blankSide(), def: blankSide() }; }
  const statKey = function (c, s) { return ({ inf: 'i', cav: 'c', arc: 'a' })[c] + ({ att: 'a', def: 'd', leth: 'l', heal: 'h' })[s]; };
  /* lines of all screenshots -> a partly filled report. Only what the reader gets right is filled; the owner checks the rest. */
  function parse(lines) {
    const R = blank(), found = {}, rows = []; let troops4 = null;
    lines.forEach(function (raw) {
      const L = String(raw || '').replace(/\s+/g, ' ').trim(); if (!L) return; let m;
      if (!found.when && (m = L.match(/(20\d\d-\d\d-\d\d)\s*(\d\d:\d\d:\d\d)/))) { R.when = m[1] + ' ' + m[2]; found.when = 1; }
      const xy = []; L.replace(/X\s*:\s*(\d{1,4})\s*Y\s*:\s*(\d{1,4})/gi, function (a, x, y) { xy.push(x + '/' + y); return a; });
      if (xy.length === 2 && !found.xy) { R.att.xy = xy[0]; R.def.xy = xy[1]; found.xy = 1; }
      if (!found.names && /[\[\(]/.test(L) && !/\d{4}-\d\d/.test(L) && L.length > 8) {
        const seg = L.split(/(?=[\[\(])/).map(function (s) { return s.replace(/^[\[\(][^\]\)]*[\]\)]?/, function (t) { return t; }); }).filter(function (s) { return /[A-Za-z]{3}/.test(s); });
        if (seg.length >= 2) { R.att.name = seg[0].replace(/[;|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40); R.def.name = seg[1].replace(/[;|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40); found.names = 1; }
      }
      const pair = function (re, key) { const q = L.match(re); if (q && !found[key]) { const a = num(q[1]), b = num(q[2]); if (a != null && b != null) { R.att[key] = a; R.def[key] = b; found[key] = 1; } } };
      pair(/([\d.,]+)\s*Squad\s*([\d.,]+)/i, 'squad'); pair(/^([\d.,]+)\s*Losses\s*([\d.,]+)/i, 'losses'); pair(/([\d.,]+)\s*Lightly\s*Injured\s*([\d.,]+)/i, 'light'); pair(/([\d.,]+)\s*Residents\s*([\d.,]+)/i, 'res');
      if (!/Lightly/i.test(L)) pair(/^([\d.,]+)\s*Injured\s*([\d.,]+)$/i, 'injured');
      if ((m = L.match(/([+\-]?\d{3,4}[.,]\d)\s*%?\D{0,6}?(Inf\w*|Cav\w*|Arch\w*)\s+(Att\w*|Def\w*|Leth\w*|Heal\w*)\D{0,8}?([+\-]?\d{3,4}[.,]\d)/i))) {
        const c = /^inf/i.test(m[2]) ? 'inf' : /^cav/i.test(m[2]) ? 'cav' : 'arc', s = /^att/i.test(m[3]) ? 'att' : /^def/i.test(m[3]) ? 'def' : /^leth/i.test(m[3]) ? 'leth' : 'heal';
        R.att.stats[statKey(c, s)] = pct(m[1]); R.def.stats[statKey(c, s)] = pct(m[4]);
      }
      if (!troops4 && /^(\d{1,3}(?:,\d{3})+\s+){3,5}\d{1,3}(?:,\d{3})+$/.test(L)) { const q = L.split(/\s+/).map(num); if (q.length === 4 || q.length === 6) troops4 = q; }
      if (!/[A-Za-z]{4}/.test(L.replace(/\b(?:Lv|Lightly|Injured|Kills|Losses|Residents)\b/gi, ''))) {
        const toks = (L.match(/-?\d{1,3}(?:,\d{3})+|-?\d+/g) || []).map(function (x) { return Math.abs(num(x)); });
        if (toks.length === 5 && rows.length < 6) rows.push(toks);
      }
    });
    if (troops4) { const h = troops4.length / 2; troops4.forEach(function (v, i) { (i < h ? R.att : R.def).troops[i % h].n = v; }); }
    if (rows.length === 4 || rows.length === 6) { const h = rows.length / 2; rows.forEach(function (r, i) { const T = (i < h ? R.att : R.def).troops[i % h]; T.k = r[0]; T.inj = r[2]; T.light = r[3]; T.res = r[4]; }); }
    ['att', 'def'].forEach(function (s) { const S = R[s]; if (S.troops.some(function (x) { return x.k != null; })) { S.kills = sum(S.troops, function (x) { return x.k; }); if (S.injured == null) S.injured = sum(S.troops, function (x) { return x.inj; }); } });
    R.found = found; return R;
  }
  /* ---------- numbers ---------- */
  const kills = function (S) { return sum(S.troops, function (x) { return x.k; }); };
  const lost = function (S) { return (Number(S.injured) || 0) + (Number(S.losses) || 0); };
  const sent = function (S) { return Number(S.squad) || sum(S.troops, function (x) { return x.n; }); };
  const skillKills = function (S) { return sum(S.heroes, function (h) { return sum(h.sk, function (s) { return s.k; }); }); };
  const statAvg = function (S) { const v = STATS.map(function (s) { return S.stats && S.stats[s[0]]; }).filter(function (x) { return x != null; }); return v.length >= 6 ? sum(v, function (x) { return x; }) / v.length : null; };
  /* strength of a side for a hero class: troops sent x (attack + lethality) / (enemy defense + health), all from the report */
  function strength(S, E, cls) {
    const p = ({ inf: ['ia', 'il'], cav: ['ca', 'cl'], arc: ['aa', 'al'] })[cls], q = ({ inf: ['id', 'ih'], cav: ['cd', 'ch'], arc: ['ad', 'ah'] })[cls]; if (!p) return null;
    const a = (S.stats[p[0]] || 0) + (S.stats[p[1]] || 0), d = (E.stats[q[0]] || 0) + (E.stats[q[1]] || 0), n = sent(S);
    return a > 0 && d > 0 && n > 0 ? (n / 10000) * (a / d) : null;
  }
  function bands(reports) {
    const v = []; reports.forEach(function (r) { ['att', 'def'].forEach(function (s) { const a = statAvg(r.data[s]); if (a != null) v.push(a); }); });
    if (v.length < 6) return null; v.sort(function (a, b) { return a - b; }); return { lo: v[Math.floor(v.length / 3)], hi: v[Math.floor(v.length * 2 / 3)] };
  }
  const bandOf = function (S, b) { const a = statAvg(S); if (a == null || !b) return ''; return a < b.lo ? 'low' : a < b.hi ? 'mid' : 'high'; };
  function pick(reports, f) {
    const list = reports.filter(function (r) { return !f.rep || r.data.reporter === f.rep; }), b = bands(list);
    return { list: list, b: b, ok: function (S) { return !f.band || (b && bandOf(S, b) === f.band); } };
  }
  /* heroes: one row per hero skill, over all sides of all reports that pass the filter */
  function heroTable(reports, f) {
    const P = pick(reports, f), acc = {}, all = [];
    P.list.forEach(function (r) { ['att', 'def'].forEach(function (s) {
      const S = r.data[s], E = r.data[s === 'att' ? 'def' : 'att']; if (!P.ok(S)) return; const sk0 = kills(S);
      (S.heroes || []).forEach(function (h) { if (!h.name) return; const F = strength(S, E, h.cls);
        (h.sk || []).forEach(function (k, i) { const key = h.name + '\u0001' + (k.n || 'Skill ' + (i + 1)); const a = acc[key] = acc[key] || { hero: h.name, skill: k.n || 'Skill ' + (i + 1), cls: h.cls, n: 0, tr: 0, k: 0, trK: 0, nK: 0, share: 0, nShare: 0, adj: 0, nAdj: 0 };
          a.n++; a.tr += Number(k.tr) || 0; if (k.k != null) { a.k += Number(k.k) || 0; a.trK += Number(k.tr) || 0; a.nK++; }
          if (sk0 > 0 && k.k != null) { a.share += (Number(k.k) || 0) / sk0; a.nShare++; }
          if (F && k.tr > 0) { const v = (Number(k.k) || 0) / k.tr / F; a.adj += v; a.nAdj++; all.push(v); }
        }); }); }); });
    const gm = all.length ? sum(all, function (x) { return x; }) / all.length : null;
    return Object.keys(acc).map(function (k) { const a = acc[k]; return { hero: a.hero, skill: a.skill, cls: a.cls, n: a.n, tr: a.tr, k: a.k, kpt: a.nK && a.trK ? a.k / a.trK : null, k: a.nK ? a.k : null, share: a.nShare ? a.share / a.nShare : null, idx: gm && a.nAdj ? (a.adj / a.nAdj) / gm : null }; })
      .sort(function (x, y) { return (y.kpt || 0) - (x.kpt || 0); });
  }
  function compare(reports, f) {
    const P = pick(reports, f), heroes = {}, gap = {}; let attWins = 0, n = 0;
    STATS.forEach(function (s) { gap[s[0]] = { d: 0, n: 0, ahead: 0 }; });
    P.list.forEach(function (r) {
      const d = r.data; if (d.result !== 'att' && d.result !== 'def') return; n++; if (d.result === 'att') attWins++;
      ['att', 'def'].forEach(function (s) { const S = d[s]; if (!P.ok(S)) return; const won = d.result === s, ratio = lost(S) ? kills(S) / lost(S) : null;
        (S.heroes || []).forEach(function (h) { if (!h.name) return; const a = heroes[h.name] = heroes[h.name] || { hero: h.name, g: 0, w: 0, rs: 0, nr: 0 }; a.g++; if (won) a.w++; if (ratio != null) { a.rs += ratio; a.nr++; } }); });
      const W = d[d.result], Lo = d[d.result === 'att' ? 'def' : 'att'];
      STATS.forEach(function (s) { const x = W.stats && W.stats[s[0]], y = Lo.stats && Lo.stats[s[0]]; if (x != null && y != null) { const g = gap[s[0]]; g.d += x - y; g.n++; if (x > y) g.ahead++; } });
    });
    return { n: n, attWins: attWins, reports: P.list.length, b: P.b, heroes: Object.keys(heroes).map(function (k) { const a = heroes[k]; return { hero: a.hero, g: a.g, w: a.w, rate: a.g ? a.w / a.g : null, ratio: a.nr ? a.rs / a.nr : null }; }).sort(function (x, y) { return y.g - x.g; }),
      gap: STATS.map(function (s) { const g = gap[s[0]]; return { k: s[0], label: s[1], n: g.n, avg: g.n ? g.d / g.n : null, ahead: g.n ? g.ahead / g.n : null }; }) };
  }

  /* model: ln(kills of a side) = b0 + b1 ln(troops) + b2 ln(enemy troops) + b3 ln(attack) + b4 ln(lethality) + b5 ln(enemy defense) + b6 ln(enemy health).
     Stats are the composition-weighted (1 + bonus/100) of the troop types. Fitted by least squares on every side of every report. */
  const MF = [['ln_n', 'Troops sent'], ['ln_ne', 'Enemy troops'], ['ln_a', 'Your attack'], ['ln_l', 'Your lethality'], ['ln_d', 'Enemy defense'], ['ln_h', 'Enemy health']];
  const CK = { inf: 'i', cav: 'c', arc: 'a' };
  function feat(S, E) {
    const w = function (X) { const t = (X.troops || []).filter(function (x) { return x.n > 0 && CK[x.t]; }), n = sum(t, function (x) { return x.n; }); return n ? t.map(function (x) { return [CK[x.t], x.n / n]; }) : null; };
    const ws = w(S), we = w(E), N = sent(S), NE = sent(E); if (!ws || !we || !(N > 0) || !(NE > 0)) return null;
    const m = function (ww, X, k) { let v = 0; for (let i = 0; i < ww.length; i++) { const st = X.stats && X.stats[ww[i][0] + k]; if (st == null) return null; v += ww[i][1] * (1 + st / 100); } return v; };
    const a = m(ws, S, 'a'), l = m(ws, S, 'l'), d = m(we, E, 'd'), h = m(we, E, 'h'); if (a == null || l == null || d == null || h == null) return null;
    return [Math.log(N), Math.log(NE), Math.log(a), Math.log(l), Math.log(d), Math.log(h)];
  }
  function solve(A, b) {
    const n = A.length, M = A.map(function (r, i) { return r.concat(b[i]); });
    for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r; if (Math.abs(M[p][c]) < 1e-12) return null; const t = M[c]; M[c] = M[p]; M[p] = t;
      for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; } }
    return M.map(function (r, i) { return r[n] / r[i]; });
  }
  function inverse(A) { const n = A.length, cols = []; for (let j = 0; j < n; j++) { const e = A.map(function (_, i) { return i === j ? 1 : 0; }), x = solve(A, e); if (!x) return null; cols.push(x); } return A.map(function (_, i) { return cols.map(function (c) { return c[i]; }); }); }
  function model(reports) {
    const obs = [];
    reports.forEach(function (r) { ['att', 'def'].forEach(function (s) { const S = r.data[s], E = r.data[s === 'att' ? 'def' : 'att'], k = kills(S), x = feat(S, E); if (x && k > 0) obs.push({ x: x, y: Math.log(k), n: 0 }); }); });
    const out = { obs: obs.length, reports: reports.length, coef: [], r2: null, err: null, warn: [], ok: false };
    if (obs.length < 12) { out.msg = 'Needs at least 12 sides with complete data (about 6 reports with troop types, counts, stat bonuses and kills). Have ' + obs.length + '.'; return out; }
    const keep = []; MF.forEach(function (f, j) { const v = obs.map(function (o) { return o.x[j]; }), mu = sum(v, function (q) { return q; }) / v.length, va = sum(v, function (q) { return (q - mu) * (q - mu); }) / v.length; if (va > 1e-6) keep.push(j); else out.warn.push(f[1] + ' is almost the same in every report, so its effect cannot be measured yet.'); });
    const p = keep.length + 1; if (obs.length < p + 5) { out.msg = 'Too few reports for ' + p + ' factors. Have ' + obs.length + ' sides.'; return out; }
    const row = function (o) { return [1].concat(keep.map(function (j) { return o.x[j]; })); };
    const XtX = [], Xty = []; for (let i = 0; i < p; i++) { XtX.push(new Array(p).fill(0)); Xty.push(0); }
    obs.forEach(function (o) { const r = row(o); for (let i = 0; i < p; i++) { Xty[i] += r[i] * o.y; for (let j = 0; j < p; j++) XtX[i][j] += r[i] * r[j]; } });
    for (let i = 1; i < p; i++) XtX[i][i] += 1e-6 * XtX[i][i];
    const b = solve(XtX, Xty), inv = inverse(XtX); if (!b || !inv) { out.msg = 'The reports are too alike to separate the factors. Add reports from different accounts.'; return out; }
    let sse = 0, sst = 0; const my = sum(obs, function (o) { return o.y; }) / obs.length;
    obs.forEach(function (o) { const r = row(o), pr = sum(r, function (v, i) { return 0; }); let yh = 0; for (let i = 0; i < p; i++) yh += b[i] * r[i]; sse += (o.y - yh) * (o.y - yh); sst += (o.y - my) * (o.y - my); });
    const s2 = sse / (obs.length - p);
    out.b0 = b[0]; out.keep = keep; out.b = b; out.r2 = sst > 0 ? 1 - sse / sst : null; out.err = Math.sqrt(sse / obs.length); out.ok = true;
    out.coef = keep.map(function (j, i) { const c = b[i + 1], se = Math.sqrt(Math.max(0, s2 * inv[i + 1][i + 1])); return { k: MF[j][0], label: MF[j][1], c: c, se: se, eff10: Math.pow(1.1, c) - 1 }; });
    for (let i = 0; i < keep.length; i++) for (let j = i + 1; j < keep.length; j++) { const u = obs.map(function (o) { return o.x[keep[i]]; }), v = obs.map(function (o) { return o.x[keep[j]]; }), mu = sum(u, function (q) { return q; }) / u.length, mv = sum(v, function (q) { return q; }) / v.length;
      const cv = sum(u, function (q, k) { return 0; }); let sxy = 0, sxx = 0, syy = 0; for (let t = 0; t < u.length; t++) { sxy += (u[t] - mu) * (v[t] - mv); sxx += (u[t] - mu) * (u[t] - mu); syy += (v[t] - mv) * (v[t] - mv); }
      if (sxx > 0 && syy > 0 && Math.abs(sxy / Math.sqrt(sxx * syy)) > 0.9) out.warn.push(MF[keep[i]][1] + ' and ' + MF[keep[j]][1] + ' move together in your reports, so their separate effects are uncertain.'); }
    return out;
  }
  function predict(M, x) { if (!M || !M.ok) return null; let y = M.b[0]; M.keep.forEach(function (j, i) { y += M.b[i + 1] * x[j]; }); return Math.exp(y); }
  return { model: model, predict: predict, feat: feat, MF: MF, STATS: STATS, CLS: CLS, blank: blank, blankSide: blankSide, parse: parse, kills: kills, lost: lost, sent: sent, skillKills: skillKills, statAvg: statAvg, strength: strength, heroTable: heroTable, compare: compare, r1: r1, r2: r2, num: num };
})();
if (typeof window !== 'undefined') window.BRX = BRX;

/* ---------- screens ---------- */
/* Draft hero list. Only the five heroes from your own reports have a checked class; the others are names from public fan sites with the class left empty. Skill names are yours to enter. */
const BR_SEED = [['Diego', 'inf', 1], ['Luna', 'arc', 1], ['Ava', 'cav', 1], ['Liz', 'cav', 1], ['Wee & Woo', 'arc', 1], ['Amadeus', 'inf', 0], ['Jabel', 'cav', 0], ['Chenko', 'cav', 0]]
  .concat('Charles Yang Triton Sophia Petra Marlin Zoe Helga Hilde Eric Jaeger Saul Yeonwoo Amane Howard Quinn Diana Gordon Fahr Seth Edwin Forrest Olive'.split(' ').map(function (n) { return [n, '', 0]; }))
  .map(function (x) { return { name: x[0], cls: x[1], ok: !!x[2], sk: [] }; });
let BRS = { tab: 'list', reports: [], cat: null, loaded: false, view: null, edit: null, f: { rep: '', band: '' }, msg: '' };
const BRE = { not_allowed: 'Only the owner can open this.', bad_data: 'The report is too big or not valid.', not_found: 'That report no longer exists.' };
function renderBattles() {
  const app = document.getElementById('app'); app.textContent = ''; app.classList.add('wide');
  const back = el('a', 'back', 'Admin'); back.href = '#/admin'; app.appendChild(back);
  app.appendChild(el('h1', 'logintitle', 'Battle reports'));
  if (!API.token) return loginForm(app, { admin: true }, renderBattles);
  const box = el('div', ''); app.appendChild(box);
  if (!BRS.loaded) { box.appendChild(el('p', 'muted', 'Loading…')); Promise.all([API.rpc('br_list', {}), API.rpc('br_cat_get', {}).catch(function () { return null; })]).then(function (a) { BRS.reports = Array.isArray(a[0]) ? a[0] : []; BRS.cat = a[1] && a[1].found && Array.isArray(a[1].data) ? a[1].data : BR_SEED.map(function (h) { return { name: h.name, cls: h.cls, ok: h.ok, sk: [] }; }); BRS.catSaved = !!(a[1] && a[1].found); BRS.loaded = true; brDraw(box); }).catch(function () { box.textContent = ''; box.appendChild(el('p', 'msg err', 'Could not load the reports. Run migration 043 first, and log in as the owner.')); }); return; }
  brDraw(box);
}
function brRefresh(box) { BRS.loaded = false; renderBattles(); }
function brWhen(s) { return String(s || '').replace('T', ' ').replace(/Z$/, ''); }
function brN(v, d) { return v == null || !isFinite(v) ? '–' : Number(v).toLocaleString('en-US', { maximumFractionDigits: d == null ? 0 : d }); }
function brTable(head, rows, right) {
  const t = el('table', 'brt'), tr = el('tr'); head.forEach(function (h, i) { const th = el('th', right && right.indexOf(i) !== -1 ? 'r' : '', h); tr.appendChild(th); }); t.appendChild(tr);
  rows.forEach(function (r) { const x = el('tr'); r.forEach(function (c, i) { const td = el('td', right && right.indexOf(i) !== -1 ? 'r' : ''); if (c && c.nodeType) td.appendChild(c); else td.textContent = c == null ? '' : String(c); x.appendChild(td); }); t.appendChild(x); });
  const w = el('div', 'brwrap'); w.appendChild(t); return w;
}
function brDraw(box) {
  box.textContent = '';
  if (BRS.edit) return brForm(box);
  if (BRS.view) return brView(box);
  const tabs = el('div', 'chiprow brtabs'); [['list', 'Reports'], ['heroes', 'Heroes'], ['cmp', 'Compare'], ['model', 'Model'], ['cat', 'Hero list']].forEach(function (x) { tabs.appendChild(swChip(x[1], BRS.tab === x[0], function () { BRS.tab = x[0]; brDraw(box); })); }); box.appendChild(tabs);
  if (BRS.msg) { box.appendChild(el('p', 'msg ok', BRS.msg)); BRS.msg = ''; }
  if (BRS.tab === 'list') brList(box); else if (BRS.tab === 'model') brModel(box); else if (BRS.tab === 'cat') brCat(box); else brAnalysis(box);
}
function brList(box) {
  const add = el('button', 'send brsend', 'Add a report'); add.type = 'button'; add.addEventListener('click', function () { BRS.edit = { id: null, R: BRX.blank(), step: 'pick' }; brDraw(box); }); box.appendChild(add);
  if (!BRS.reports.length) { box.appendChild(el('p', 'muted', 'No reports yet. Add the screenshots of a rally report to start.')); return; }
  const rows = BRS.reports.map(function (r) { const d = r.data, a = d.att || {}, f = d.def || {}; const b = el('button', 'btn small', 'Open'); b.type = 'button'; b.addEventListener('click', function () { BRS.view = r; brDraw(box); });
    return [brWhen(d.when) || '–', d.reporter || '–', (a.name || 'Attacker') + ' vs ' + (f.name || 'Defender'), d.result === 'att' ? 'Attacker' : d.result === 'def' ? 'Defender' : '–', brN(BRX.kills(a)) + ' / ' + brN(BRX.kills(f)), b]; });
  box.appendChild(brTable(['When', 'Reporter', 'Fight', 'Winner', 'Kills (att / def)', ''], rows));
}
function brFilters(box) {
  const reps = []; BRS.reports.forEach(function (r) { if (r.data.reporter && reps.indexOf(r.data.reporter) === -1) reps.push(r.data.reporter); });
  const row = el('div', 'brg'), s1 = document.createElement('select'), s2 = document.createElement('select');
  s1.appendChild(new Option('All reporters', '')); reps.forEach(function (x) { s1.appendChild(new Option(x, x)); }); s1.value = BRS.f.rep;
  [['', 'All development levels'], ['low', 'Low development'], ['mid', 'Mid development'], ['high', 'High development']].forEach(function (x) { s2.appendChild(new Option(x[1], x[0])); }); s2.value = BRS.f.band;
  s1.addEventListener('change', function () { BRS.f.rep = s1.value; brDraw(box); }); s2.addEventListener('change', function () { BRS.f.band = s2.value; brDraw(box); });
  row.appendChild(s1); row.appendChild(s2); box.appendChild(row);
}
function brAnalysis(box) {
  brFilters(box);
  if (BRS.f.band && !BRX.compare(BRS.reports, { rep: BRS.f.rep, band: '' }).b) box.appendChild(el('p', 'msg err', 'Development levels need at least 3 reports with stat bonuses. Showing nothing for this filter.'));
  if (BRS.tab === 'heroes') {
    const T = BRX.heroTable(BRS.reports, BRS.f);
    box.appendChild(el('p', 'hint', 'Kills per trigger is the raw number. Share is the skill\'s part of all kills of its side in the same report, so it is not affected by how developed the account is. The index corrects kills per trigger for troops sent and the bonus gap (1.00 = average skill); it is an approximation.'));
    if (!T.length) return box.appendChild(el('p', 'muted', 'No skill data for this filter yet.'));
    box.appendChild(brTable(['Hero', 'Skill', 'Reports', 'Triggers', 'Kills', 'Kills per trigger', 'Share of side kills', 'Index'], T.map(function (r) {
      return [r.hero + (BRX.CLS[r.cls] ? ' (' + BRX.CLS[r.cls].toLowerCase() + ')' : ''), r.skill, r.n + (r.n < 5 ? ' · few' : ''), brN(r.tr), r.k == null ? 'support' : brN(r.k), brN(r.kpt, 1), r.share == null ? '–' : brN(r.share * 100, 1) + '%', r.idx == null ? '–' : brN(r.idx, 2)]; }), [2, 3, 4, 5, 6, 7]));
    box.appendChild(el('p', 'hint', '"few" = fewer than 5 reports, so treat the number as a guess.'));
  } else {
    const C = BRX.compare(BRS.reports, BRS.f);
    box.appendChild(el('p', 'hint', C.n + ' reports with a winner' + (C.n ? '. Attacker won ' + brN(C.attWins / C.n * 100) + '%.' : '.') + (C.n < 20 ? ' With fewer than about 20 reports these are only descriptions, not proof.' : '')));
    if (!C.n) return;
    box.appendChild(el('strong', '', 'Win rate by hero'));
    box.appendChild(brTable(['Hero', 'Fights', 'Wins', 'Win rate', 'Avg kills / losses'], C.heroes.map(function (h) { return [h.hero, h.g + (h.g < 5 ? ' · few' : ''), h.w, h.rate == null ? '–' : brN(h.rate * 100) + '%', h.ratio == null ? '–' : brN(h.ratio, 2)]; }), [1, 2, 3, 4]));
    box.appendChild(el('strong', '', 'Stat gap: winner minus loser'));
    box.appendChild(brTable(['Stat', 'Reports', 'Average gap', 'Winner ahead'], C.gap.map(function (g) { return [g.label, g.n, g.avg == null ? '–' : (g.avg > 0 ? '+' : '') + brN(g.avg, 1) + ' pts', g.ahead == null ? '–' : brN(g.ahead * 100) + '%']; }), [1, 2, 3]));
  }
}

function brModel(box) {
  const M = BRX.model(BRS.reports);
  box.appendChild(el('p', 'hint', 'An approximation of the battle formula, fitted on your reports: kills of a side = troops, enemy troops, attack, lethality, enemy defense and enemy health, each raised to a power. It is not the game\'s real formula. Each side of each report is one data point.'));
  box.appendChild(el('p', 'muted small', M.reports + ' reports · ' + M.obs + ' usable sides' + (M.obs < 60 ? ' · preliminary until about 60 sides (30 reports)' : '')));
  if (!M.ok) { box.appendChild(el('p', 'msg err', M.msg || 'Not enough data yet.')); M.warn.forEach(function (w) { box.appendChild(el('p', 'hint', w)); }); return; }
  box.appendChild(el('strong', '', 'What moves kills'));
  box.appendChild(brTable(['Factor', 'Power', 'Uncertainty (±)', '+10% of it gives'], M.coef.map(function (c) { return [c.label, brN(c.c, 2), brN(c.se, 2), (c.eff10 >= 0 ? '+' : '') + brN(c.eff10 * 100, 1) + '% kills']; }), [1, 2, 3]));
  box.appendChild(el('p', 'hint', 'Fit quality: R² ' + brN(M.r2, 2) + ' (1.00 is perfect), typical error about ' + brN((Math.exp(M.err) - 1) * 100) + '% of kills. If the uncertainty is as big as the power, that factor is not measured well yet.'));
  M.warn.forEach(function (w) { box.appendChild(el('p', 'hint', w)); });
  box.appendChild(el('strong', '', 'Try it'));
  box.appendChild(el('p', 'hint', 'Enter a fight and see the predicted kills of each side. Stats are the average bonus in % of the troop types used (for example 2400).'));
  const V = { a: { n: 10000, a: 2400, l: 2200, d: 2300, h: 1800 }, d: { n: 10000, a: 2400, l: 2200, d: 2300, h: 1800 } }, out = el('p', 'msg ok'), g = el('div', 'brg');
  const lab = { n: 'Troops sent', a: 'Attack %', l: 'Lethality %', d: 'Defense %', h: 'Health %' };
  [['a', 'Attacker'], ['d', 'Defender']].forEach(function (sd) { const h = el('strong', '', sd[1]); h.style.gridColumn = '1 / -1'; g.appendChild(h); Object.keys(lab).forEach(function (k) { brIn(g, lab[k], V[sd[0]], k, 'num').addEventListener('input', calc); }); });
  box.appendChild(g); box.appendChild(out);
  function calc() {
    const f = function (S, E) { return [Math.log(S.n || 1), Math.log(E.n || 1), Math.log(1 + S.a / 100), Math.log(1 + S.l / 100), Math.log(1 + E.d / 100), Math.log(1 + E.h / 100)]; };
    const ka = BRX.predict(M, f(V.a, V.d)), kd = BRX.predict(M, f(V.d, V.a));
    out.textContent = ka && kd ? 'Predicted kills: attacker ' + brN(ka) + ' · defender ' + brN(kd) + ' (' + (Math.abs(ka - kd) / Math.min(ka, kd) < 0.01 ? 'even' : (ka > kd ? 'attacker ahead' : 'defender ahead') + ' by ' + brN(Math.abs(ka - kd) / Math.min(ka, kd) * 100) + '%') + ')' : 'Fill in every number.';
  }
  calc();
}

function brCat(box) {
  const L = BRS.cat.filter(function (x) { return !x.t; }), X = BRS.cat.filter(function (x) { return x.t; });
  box.appendChild(el('p', 'hint', 'Your hero list. Pick a hero in a report and the class and skill rows fill in by themselves. Only the heroes from your own reports have a checked class; for the others the class is empty or a guess, so check them in the game and tick "Checked". Enter each hero\'s skill names once, in the order they appear in the battle details, separated by commas.'));
  const draftNote = el('p', 'msg err', 'This is the draft list. It is not saved until you press Save the list.'); draftNote.hidden = !!BRS.catSaved; box.appendChild(draftNote);
  const msg = el('p', 'msg'); msg.hidden = true;
  const rows = el('div', ''); box.appendChild(rows);
  function draw() {
    rows.textContent = '';
    L.forEach(function (h, i) { const r = el('div', 'brg brrow'); rows.appendChild(r);
      brIn(r, 'Hero', h, 'name', 'text');
      const w = el('label', 'fld'); w.appendChild(el('span', 'small muted', 'Class')); const s = document.createElement('select'); [['', '?'], ['inf', 'Infantry'], ['cav', 'Cavalry'], ['arc', 'Archer']].forEach(function (o) { s.appendChild(new Option(o[1], o[0])); }); s.value = h.cls || ''; s.addEventListener('change', function () { h.cls = s.value; }); w.appendChild(s); r.appendChild(w);
      const sk = { v: (h.sk || []).join(', ') }; const si = brIn(r, 'Skill names (comma separated)', sk, 'v', 'text'); si.addEventListener('input', function () { h.sk = sk.v.split(',').map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 8); });
      r.appendChild(swChip('Checked', !!h.ok, function () { h.ok = !h.ok; draw(); }));
      const x = el('button', 'btn small danger', 'Remove'); x.type = 'button'; x.addEventListener('click', function () { L.splice(i, 1); draw(); }); r.appendChild(x); });
  }
  draw();
  if (X.length) { box.appendChild(el('strong', '', 'Masters and gear slots (learned from your reports)')); const xr = el('div', ''); box.appendChild(xr);
    (function dx() { xr.textContent = ''; X.forEach(function (h, i) { const r = el('div', 'brg brrow'); xr.appendChild(r); r.appendChild(el('span', 'small', h.t === 'g' ? 'Gear slots' : 'Master')); if (h.t === 'm') brIn(r, 'Master', h, 'name', 'text'); const sk = { v: (h.sk || []).join(', ') }; const si = brIn(r, h.t === 'g' ? 'Piece names (comma separated)' : 'Skill names (comma separated)', sk, 'v', 'text'); si.addEventListener('input', function () { h.sk = sk.v.split(',').map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 10); }); const x = el('button', 'btn small danger', 'Remove'); x.type = 'button'; x.addEventListener('click', function () { X.splice(i, 1); dx(); }); r.appendChild(x); }); })(); }
  const add = el('button', 'btn ghost', 'Add a hero'); add.type = 'button'; add.addEventListener('click', function () { if (L.length >= 300) return; L.push({ name: '', cls: '', ok: false, sk: [] }); draw(); }); box.appendChild(add);
  box.appendChild(msg);
  const save = el('button', 'send brsend', 'Save the list'); save.type = 'button'; box.appendChild(save);
  save.addEventListener('click', function () {
    const out = brSer(L.concat(X));
    save.disabled = true; msg.hidden = false; msg.className = 'msg'; msg.textContent = 'Saving…';
    API.rpc('br_cat_save', { p_data: out }).then(function (x) { save.disabled = false; if (x && x.ok) { BRS.cat = out; BRS.catSaved = true; draftNote.hidden = true; msg.className = 'msg ok'; msg.textContent = 'Saved.'; } else { msg.className = 'msg err'; msg.textContent = BRE[x && x.error] || 'Could not save.'; } }).catch(function () { save.disabled = false; msg.className = 'msg err'; msg.textContent = 'Could not save. Is migration 044 run?'; });
  });
}
function brView(box) {
  const r = BRS.view, d = r.data, A = d.att, D = d.def;
  const back = el('button', 'btn small', 'Back'); back.type = 'button'; back.addEventListener('click', function () { BRS.view = null; brDraw(box); }); box.appendChild(back);
  box.appendChild(el('h2', '', (brWhen(d.when) || 'Report') + ' · ' + (A.name || 'Attacker') + ' vs ' + (D.name || 'Defender')));
  box.appendChild(el('p', 'muted small', 'Winner: ' + (d.result === 'att' ? 'attacker' : d.result === 'def' ? 'defender' : 'not set') + (d.reporter ? ' · reported by ' + d.reporter : '') + (d.note ? ' · ' + d.note : '')));
  const m = function (l, a, b, dd) { return [l, a == null ? '–' : dd != null ? brN(a, dd) : brN(a), b == null ? '–' : dd != null ? brN(b, dd) : brN(b)]; };
  const ratio = function (S) { return BRX.lost(S) ? BRX.kills(S) / BRX.lost(S) : null; }, share = function (S) { return BRX.kills(S) ? BRX.skillKills(S) / BRX.kills(S) * 100 : null; };
  box.appendChild(brTable(['', A.name || 'Attacker', D.name || 'Defender'], [m('Troops sent', BRX.sent(A), BRX.sent(D)), m('Kills', BRX.kills(A), BRX.kills(D)), m('Injured', A.injured, D.injured), m('Lightly injured', A.light, D.light), m('Residents', A.res, D.res), m('Power change', A.power, D.power),
    m('Kills / losses', ratio(A), ratio(D), 2), m('Kills from hero skills (%)', share(A), share(D), 1)], [1, 2]));
  const hr = []; [['Att', A], ['Def', D]].forEach(function (x) { (x[1].heroes || []).forEach(function (h) { (h.sk || []).forEach(function (k, i) { hr.push([h.name + ' (' + x[0] + ')', k.n || 'Skill ' + (i + 1), brN(k.tr), k.k == null ? '–' : brN(k.k), k.tr > 0 && k.k != null ? brN(k.k / k.tr, 1) : '–']); }); }); });
  if (hr.length) { box.appendChild(el('strong', '', 'Hero skills')); box.appendChild(brTable(['Hero', 'Skill', 'Triggers', 'Kills', 'Per trigger'], hr, [2, 3, 4])); }
  box.appendChild(el('strong', '', 'Stat bonuses (attacker / defender, and the gap)'));
  box.appendChild(brTable(['', 'Attack', 'Defense', 'Lethality', 'Health'], [['i', 'Infantry'], ['c', 'Cavalry'], ['a', 'Archer']].map(function (c) { return [c[1]].concat(['a', 'd', 'l', 'h'].map(function (k) { const x = A.stats[c[0] + k], y = D.stats[c[0] + k]; if (x == null || y == null) return '–'; const g = BRX.r1(x - y), w = el('span'); w.appendChild(document.createTextNode(brN(x, 1) + ' / ' + brN(y, 1) + '  ')); const gg = el('b', '', (g > 0 ? '+' : '') + g); gg.style.color = g > 0 ? 'var(--ok,#3ddc97)' : g < 0 ? 'var(--bad,#ff6b6b)' : ''; w.appendChild(gg); return w; })); })));
  brMig(A); brMig(D);
  const gr = []; for (let i = 0; i < Math.max(A.gearL.length, D.gearL.length); i++) { const a = A.gearL[i] || {}, q = D.gearL[i] || {}; if (brHasG(a) || brHasG(q)) gr.push([a.n || q.n || 'Piece ' + (i + 1), a.tier || '–', a.ch || '–', q.tier || '–', q.ch || '–']); }
  if (gr.length) { box.appendChild(el('strong', '', 'Governor gear and charms')); box.appendChild(brTable(['Piece', (A.name || 'Attacker') + ' tier', 'Charms', (D.name || 'Defender') + ' tier', 'Charms'], gr)); }
  const mr = []; [['Attacker', A], ['Defender', D]].forEach(function (x) { x[1].masters.forEach(function (m) { mr.push([x[0], m.name || 'Master', m.lvl == null ? '–' : m.lvl, (m.sk || []).map(function (k, i) { return (k.n || 'Skill ' + (i + 1)) + ' ' + (k.l == null ? '–' : k.l); }).join(', ') || '–']); }); });
  if (mr.length) { box.appendChild(el('strong', '', 'Masters')); box.appendChild(brTable(['Side', 'Master', 'Level', 'Skills'], mr)); }
  const b = el('div', 'btnrow'); box.appendChild(b);
  const ed = el('button', 'btn', 'Edit'); ed.type = 'button'; ed.addEventListener('click', function () { BRS.edit = { id: r.id, R: JSON.parse(JSON.stringify(d)), step: 'form' }; BRS.edit.R.when = brWhen(d.when); BRS.view = null; brDraw(box); }); b.appendChild(ed);
  const del = el('button', 'btn danger', 'Delete this report'); del.type = 'button'; del.addEventListener('click', function () { uiConfirm('Delete this report?', function () { API.rpc('br_delete', { p_id: r.id }).then(function () { BRS.view = null; BRS.msg = 'Report deleted.'; brRefresh(); }); }, { danger: true }); }); b.appendChild(del);
}
/* ---------- add / edit ---------- */
function brForm(box) {
  const E = BRS.edit, R = E.R;
  const back = el('button', 'btn small', 'Cancel'); back.type = 'button'; back.addEventListener('click', function () { if (E.step === 'pick' && PAGE_LEAVE) PAGE_LEAVE(); BRS.edit = null; brDraw(box); }); box.appendChild(back);
  if (E.step === 'pick') return brPick(box);
  box.appendChild(el('h2', '', E.id ? 'Edit report' : 'Check the report'));
  if (R.found) box.appendChild(el('p', 'hint', 'Read from the screenshots: ' + ['when', 'names', 'xy', 'squad', 'losses', 'light', 'res'].filter(function (k) { return R.found[k]; }).length + ' of 7 basics, ' + Object.keys(R.att.stats).length + ' of 12 stat bonuses for each side' + (R.att.troops[0].k != null ? ', and the troop table.' : '.') + ' Check every number. Heroes, skills, gear, power and the winner are typed here.'));
  const msg = el('p', 'msg'); msg.hidden = true;
  const g0 = el('div', 'brg'); box.appendChild(g0);
  brIn(g0, 'When (yyyy-mm-dd hh:mm:ss)', R, 'when', 'text'); brIn(g0, 'Reported by (whose report)', R, 'reporter', 'text', 'br-reporters'); brIn(g0, 'Note', R, 'note', 'text');
  const dl = function (id, vals) { const d = document.createElement('datalist'); d.id = id; vals.forEach(function (v) { d.appendChild(new Option(v, v)); }); box.appendChild(d); };
  const reps = [], heroes = (BRS.cat || []).filter(function (c) { return !c.t; }).map(function (c) { return c.name; }); BRS.reports.forEach(function (r) { if (r.data.reporter && reps.indexOf(r.data.reporter) === -1) reps.push(r.data.reporter); ['att', 'def'].forEach(function (s) { (r.data[s].heroes || []).forEach(function (h) { if (h.name && heroes.indexOf(h.name) === -1) heroes.push(h.name); }); }); });
  dl('br-reporters', reps); dl('br-heroes', heroes); dl('br-masters', (BRS.cat || []).filter(function (c) { return c.t === 'm'; }).map(function (c) { return c.name; }));
  const sel = function (lab, key, opts) { const w = el('label', 'fld'); w.appendChild(el('span', 'small muted', lab)); const s = document.createElement('select'); opts.forEach(function (o) { s.appendChild(new Option(o[1], o[0])); }); s.value = R[key]; s.addEventListener('change', function () { R[key] = s.value; }); w.appendChild(s); g0.appendChild(w); };
  sel('Winner', 'result', [['att', 'Attacker'], ['def', 'Defender']]); sel('Reporter was the', 'mine', [['att', 'Attacker'], ['def', 'Defender']]);
  brSide(box, R.att, 'Attacker', box); brSide(box, R.def, 'Defender', box);
  box.appendChild(msg);
  const save = el('button', 'send brsend', 'Save report'); save.type = 'button'; box.appendChild(save);
  save.addEventListener('click', function () {
    msg.hidden = false;
    if (!/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d(:\d\d)?$/.test(String(R.when).trim())) { msg.className = 'msg err'; msg.textContent = 'Write the date like 2027-01-01 22:20:32.'; return; }
    const d = JSON.parse(JSON.stringify(R)); delete d.found; d.when = d.when.trim().replace(' ', 'T') + (d.when.length <= 16 ? ':00' : '') + 'Z';
    ['att', 'def'].forEach(function (s) { const S = d[s]; S.troops = S.troops.filter(function (x) { return x.n != null || x.k != null; }); S.heroes = S.heroes.filter(function (h) { return h.name; }); S.heroes.forEach(function (h) { h.sk = (h.sk || []).filter(function (k) { return k.tr != null || k.k != null; }); }); S.kills = BRX.kills(S); });
    save.disabled = true; msg.className = 'msg'; msg.textContent = 'Saving…';
    API.rpc('br_save', { p_id: E.id, p_data: d }).then(function (x) { save.disabled = false; if (x && x.ok) { BRS.edit = null; BRS.msg = 'Report saved.'; brLearn(d).then(brRefresh); } else { msg.className = 'msg err'; msg.textContent = BRE[x && x.error] || 'Could not save.'; } }).catch(function () { save.disabled = false; msg.className = 'msg err'; msg.textContent = 'Could not save. Is migration 043 run?'; });
  });
}
/* gear + masters: older reports kept one text for gear and one master; turn them into rows (only in memory, saved when the report is saved again) */
function brMig(S) {
  if (!S.gearL) S.gearL = []; if (!S.masters) S.masters = [];
  if (typeof S.gear === 'string' && S.gear.trim()) { S.gear.trim().split(/\s+/).forEach(function (t) { S.gearL.push({ n: '', tier: t, ch: '' }); }); }
  if (S.master && (S.master.lvl != null || String(S.master.sk || '').trim())) { S.masters.push({ name: '', lvl: S.master.lvl == null ? null : S.master.lvl, sk: String(S.master.sk || '').trim().split(/\s+/).filter(Boolean).map(function (x) { return { n: '', l: BRX.num(x) }; }) }); }
  delete S.gear; delete S.master;
  S.gearL = S.gearL.filter(function (g, i) { return i < 6 || g.n || g.tier || g.ch; });
}
const brHasG = function (g) { return !!(String(g.n || '').trim() || String(g.tier || '').trim() || String(g.ch || '').trim()); };
function brSer(cat) { return cat.filter(function (h) { return String(h.name || '').trim(); }).map(function (h) { const o = { name: String(h.name).trim().slice(0, 30), sk: (h.sk || []).map(function (x) { return String(x).slice(0, 30); }) }; if (h.t) o.t = h.t; else { o.cls = h.cls || ''; o.ok = !!h.ok; } return o; }); }
function brGearForm(d, S) {
  brMig(S); const gc = (BRS.cat || []).filter(function (x) { return x.t === 'g'; })[0];
  if (gc && gc.sk && gc.sk.length && !S.gearL.some(brHasG)) S.gearL = gc.sk.map(function (n) { return { n: n, tier: '', ch: '' }; });
  d.appendChild(el('strong', '', 'Governor gear and charms'));
  d.appendChild(el('p', 'hint', 'One row for each gear piece: the tier (for example T5) and the levels of its charms (for example 16 16 15). Name the pieces once; they are remembered and appear by themselves next time.'));
  const wrap = el('div', 'brwrap'); d.appendChild(wrap); const bt = el('div', 'btnrow brbt'); d.appendChild(bt); const qb = el('div', ''); d.appendChild(qb);
  function draw() {
    wrap.textContent = ''; const tb = el('table', 'brt brsk brgear'), hd = el('tr'); ['Piece', 'Tier', 'Charm levels', ''].forEach(function (x) { hd.appendChild(el('th', '', x)); }); tb.appendChild(hd);
    S.gearL.forEach(function (g, i) { const r = el('tr'); brCell(r, g, 'n', 'text', 'Gear piece'); brCell(r, g, 'tier', 'text', 'Tier'); brCell(r, g, 'ch', 'text', 'Charm levels'); const td = el('td'), x = el('button', 'brx2', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Remove row'); x.addEventListener('click', function () { S.gearL.splice(i, 1); draw(); }); td.appendChild(x); r.appendChild(td); tb.appendChild(r); });
    wrap.appendChild(tb);
  }
  draw();
  const ad = el('button', 'btn small', 'Add gear row'); ad.type = 'button'; ad.addEventListener('click', function () { if (S.gearL.length >= 10) return; S.gearL.push({ n: '', tier: '', ch: '' }); draw(); }); bt.appendChild(ad);
  const qf = el('button', 'btn small ghost', 'Type the rows as lines'); qf.type = 'button'; bt.appendChild(qf);
  qf.addEventListener('click', function () {
    if (qb.firstChild) return; const q = el('div', 'brquick'); q.appendChild(el('p', 'hint', 'One line for each piece, in the order of the table: the tier, then the charm levels. Example: T5 16 16 15'));
    const ta = document.createElement('textarea'); ta.rows = 6; ta.placeholder = 'T5 16 16 15\nT4 14 14 12'; ta.value = S.gearL.map(function (g) { return ((g.tier || '') + ' ' + (g.ch || '')).trim(); }).join('\n').replace(/\n+$/, ''); q.appendChild(ta);
    const ap = el('button', 'btn small', 'Apply'); ap.type = 'button'; ap.addEventListener('click', function () {
      ta.value.split('\n').slice(0, 10).forEach(function (l, i) { l = l.trim(); if (!l) return; const p = l.split(/[\s,;]+/); while (S.gearL.length <= i) S.gearL.push({ n: '', tier: '', ch: '' }); S.gearL[i].tier = p[0]; S.gearL[i].ch = p.slice(1).join(' '); }); qb.textContent = ''; draw(); });
    q.appendChild(ap); qb.appendChild(q); ta.focus();
  });
}
function brMasterForm(d, S) {
  brMig(S); d.appendChild(el('strong', '', 'Masters'));
  d.appendChild(el('p', 'hint', 'A report can have more than one master. Name each master and its skills once; the skill names are remembered, so next time you only type the levels.'));
  const mb = el('div', ''); d.appendChild(mb);
  const blankSk = function (n) { const a = []; for (let i = 0; i < n; i++) a.push({ n: '', l: null }); return a; };
  function draw() {
    mb.textContent = '';
    S.masters.forEach(function (m, mi) {
      m.sk = m.sk || []; const c = el('div', 'brhero'); mb.appendChild(c); const g1 = el('div', 'brg'); c.appendChild(g1);
      const ni = brIn(g1, 'Master', m, 'name', 'text', 'br-masters'); brIn(g1, 'Master level', m, 'lvl', 'num');
      ni.addEventListener('change', function () { const k = (BRS.cat || []).filter(function (x) { return x.t === 'm' && x.name.toLowerCase() === String(m.name).trim().toLowerCase(); })[0]; if (!k) return; m.name = k.name; if (!m.sk.some(function (q) { return q.n || q.l != null; }) && k.sk && k.sk.length) m.sk = k.sk.map(function (n) { return { n: n, l: null }; }); draw(); });
      const tb = el('table', 'brt brsk'), hd = el('tr'); ['Skill name', 'Level', ''].forEach(function (x) { hd.appendChild(el('th', '', x)); }); tb.appendChild(hd);
      m.sk.forEach(function (k, ki) { const r = el('tr'); brCell(r, k, 'n', 'text', 'Skill name'); brCell(r, k, 'l', 'num', 'Skill level'); const td = el('td'), x = el('button', 'brx2', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Remove skill'); x.addEventListener('click', function () { m.sk.splice(ki, 1); draw(); }); td.appendChild(x); r.appendChild(td); tb.appendChild(r); });
      const w = el('div', 'brwrap'); w.appendChild(tb); c.appendChild(w);
      const bt = el('div', 'btnrow brbt'); c.appendChild(bt);
      const as = el('button', 'btn small', 'Add skill row'); as.type = 'button'; as.addEventListener('click', function () { if (m.sk.length >= 8) return; m.sk.push({ n: '', l: null }); draw(); }); bt.appendChild(as);
      const qf = el('button', 'btn small ghost', 'Type the levels'); qf.type = 'button'; bt.appendChild(qf);
      const rm = el('button', 'btn small danger', 'Remove master'); rm.type = 'button'; rm.addEventListener('click', function () { S.masters.splice(mi, 1); draw(); }); bt.appendChild(rm);
      qf.addEventListener('click', function () {
        if (c.querySelector('.brquick')) return; const q = el('div', 'brquick'); q.appendChild(el('p', 'hint', 'The skill levels in the order of the table, separated by spaces. Example: 11 10 13 12 15'));
        const ta = document.createElement('textarea'); ta.rows = 2; ta.placeholder = '11 10 13 12 15'; ta.value = m.sk.map(function (k) { return k.l == null ? '' : k.l; }).join(' ').trim(); q.appendChild(ta);
        const ap = el('button', 'btn small', 'Apply'); ap.type = 'button'; ap.addEventListener('click', function () { ta.value.split(/[\s,;]+/).filter(Boolean).slice(0, 8).forEach(function (v, i) { if (!m.sk[i]) m.sk[i] = { n: '', l: null }; m.sk[i].l = BRX.num(v); }); draw(); });
        q.appendChild(ap); c.appendChild(q); ta.focus();
      });
    });
    const ah = el('button', 'btn ghost', 'Add a master'); ah.type = 'button'; ah.addEventListener('click', function () { if (S.masters.length >= 4) return; S.masters.push({ name: '', lvl: null, sk: blankSk(5) }); draw(); }); mb.appendChild(ah);
  }
  draw();
}
function brLearn(d) {
  const cat = BRS.cat || []; let ch = false;
  ['att', 'def'].forEach(function (s) { const S = d[s]; brMig(S); S.heroes.forEach(function (h) {
    let c = cat.filter(function (x) { return !x.t && x.name.toLowerCase() === String(h.name).toLowerCase(); })[0];
    if (!c) { c = { name: h.name, cls: h.cls || '', ok: false, sk: [] }; cat.push(c); ch = true; }
    if (!c.cls && h.cls) { c.cls = h.cls; ch = true; }
    const names = (h.sk || []).map(function (k) { return String(k.n || '').trim(); });
    if ((!c.sk || !c.sk.length) && names.length && names.every(Boolean)) { c.sk = names.slice(0, 8); ch = true; }
  });
  (S.masters || []).forEach(function (m) {
    const nm = String(m.name || '').trim(); if (!nm) return; const names = (m.sk || []).map(function (k) { return String(k.n || '').trim(); });
    let c = cat.filter(function (x) { return x.t === 'm' && x.name.toLowerCase() === nm.toLowerCase(); })[0];
    if (!c) { c = { t: 'm', name: nm, sk: [] }; cat.push(c); ch = true; }
    if ((!c.sk || !c.sk.length) && names.length && names.every(Boolean)) { c.sk = names.slice(0, 8); ch = true; }
  });
  const used = (S.gearL || []).filter(brHasG), gn = used.map(function (g) { return String(g.n || '').trim(); });
  if (used.length && gn.every(Boolean) && !cat.some(function (x) { return x.t === 'g'; })) { cat.push({ t: 'g', name: 'Gear slots', sk: gn.slice(0, 10) }); ch = true; } });
  if (!ch || cat.length > 300) return Promise.resolve();
  BRS.cat = cat; return API.rpc('br_cat_save', { p_data: brSer(cat) }).then(function () { BRS.catSaved = true; }).catch(function () { /* the report itself is saved anyway */ });
}
function brIn(parent, label, obj, key, kind, list) {
  const w = el('label', 'fld'); w.appendChild(el('span', 'small muted', label)); const i = document.createElement('input'); i.type = 'text'; i.autocomplete = 'off'; if (kind === 'num') i.inputMode = 'decimal'; if (list) i.setAttribute('list', list);
  i.value = obj[key] == null ? '' : String(obj[key]);
  i.addEventListener('input', function () { if (kind === 'num') { const v = i.value.replace(/[^\d.\-]/g, ''); obj[key] = v === '' ? null : Number(v); } else obj[key] = i.value; });
  w.appendChild(i); parent.appendChild(w); return i;
}
function brCell(tr, obj, key, kind, label) { const td = el('td'); const i = document.createElement('input'); i.type = 'text'; i.autocomplete = 'off'; if (kind === 'num') i.inputMode = 'numeric'; i.value = obj[key] == null ? '' : String(obj[key]); i.setAttribute('aria-label', label);
  i.addEventListener('input', function () { if (kind === 'num') { const v = i.value.replace(/[^\d]/g, ''); obj[key] = v === '' ? null : Number(v); } else obj[key] = i.value; }); td.appendChild(i); tr.appendChild(td); return i; }
function brSide(box, S, title) {
  const d = el('details', 'card'); d.open = true; d.appendChild(el('summary', '', title)); box.appendChild(d);
  const g = el('div', 'brg'); d.appendChild(g);
  brIn(g, 'Name', S, 'name', 'text'); brIn(g, 'Coordinates', S, 'xy', 'text'); brIn(g, 'Power change (type −366255)', S, 'power', 'num'); brIn(g, 'Squad', S, 'squad', 'num'); brIn(g, 'Losses', S, 'losses', 'num'); brIn(g, 'Injured', S, 'injured', 'num'); brIn(g, 'Lightly injured', S, 'light', 'num'); brIn(g, 'Residents', S, 'res', 'num');
  d.appendChild(el('strong', '', 'Stat bonuses (%)')); const gs = el('div', 'brst'); d.appendChild(gs);
  gs.appendChild(el('span', '')); ['Attack', 'Defense', 'Lethality', 'Health'].forEach(function (h) { gs.appendChild(el('span', 'small muted', h)); });
  [['i', 'Infantry'], ['c', 'Cavalry'], ['a', 'Archer']].forEach(function (c) { gs.appendChild(el('span', 'small', c[1])); ['a', 'd', 'l', 'h'].forEach(function (k) { const i = document.createElement('input'); i.type = 'text'; i.inputMode = 'decimal'; i.autocomplete = 'off'; const key = c[0] + k; i.value = S.stats[key] == null ? '' : String(S.stats[key]); i.setAttribute('aria-label', c[1] + ' ' + ({ a: 'attack', d: 'defense', l: 'lethality', h: 'health' })[k]); i.addEventListener('input', function () { const v = i.value.replace(/[^\d.\-]/g, ''); S.stats[key] = v === '' ? null : Number(v); }); gs.appendChild(i); }); });
  d.appendChild(el('strong', '', 'Troops: one row for each type the player used (leave unused types empty)'));
  const tt = el('table', 'brt brsk'), th0 = el('tr'); ['Type', 'Tier', 'Sent', 'Kills', 'Injured', 'Lightly inj.', 'Residents'].forEach(function (x) { th0.appendChild(el('th', '', x)); }); tt.appendChild(th0);
  S.troops.forEach(function (T) { const r = el('tr'), td = el('td'), sl = document.createElement('select'); [['inf', 'Infantry'], ['cav', 'Cavalry'], ['arc', 'Archer']].forEach(function (o) { sl.appendChild(new Option(o[1], o[0])); }); sl.value = T.t; sl.setAttribute('aria-label', 'Troop type'); sl.addEventListener('change', function () { T.t = sl.value; }); td.appendChild(sl); r.appendChild(td);
    [['tier', 'Tier'], ['n', 'Sent'], ['k', 'Kills'], ['inj', 'Injured'], ['light', 'Lightly injured'], ['res', 'Residents']].forEach(function (c) { brCell(r, T, c[0], 'num', c[1]); }); tt.appendChild(r); });
  const tw = el('div', 'brwrap'); tw.appendChild(tt); d.appendChild(tw);
  d.appendChild(el('strong', '', 'Heroes and skills')); d.appendChild(el('p', 'hint', 'Skills appear as icons in the report, so name each one yourself (for example "Volley"), in the order shown in the battle details. When you save, the names are added to your hero list for that hero, so next time they fill in by themselves. Use the same spelling every time.'));
  const hb = el('div', ''); d.appendChild(hb);
  function drawHeroes() {
    hb.textContent = '';
    S.heroes.forEach(function (h, hi) {
      h.sk = h.sk || []; const c = el('div', 'brhero'); hb.appendChild(c); const g1 = el('div', 'brg brg4'); c.appendChild(g1);
      const ni = brIn(g1, 'Hero', h, 'name', 'text', 'br-heroes');
      ni.addEventListener('change', function () { const k = (BRS.cat || []).filter(function (x) { return !x.t && x.name.toLowerCase() === String(h.name).trim().toLowerCase(); })[0]; if (!k) return; h.name = k.name; if (k.cls) h.cls = k.cls;
        if (!h.sk.some(function (q) { return q.n || q.tr != null || q.k != null; }) && k.sk && k.sk.length) h.sk = k.sk.map(function (n) { return { n: n, tr: null, k: null }; }); drawHeroes(); });
      const w = el('label', 'fld'); w.appendChild(el('span', 'small muted', 'Class')); const sl = document.createElement('select'); [['inf', 'Infantry'], ['cav', 'Cavalry'], ['arc', 'Archer']].forEach(function (o) { sl.appendChild(new Option(o[1], o[0])); }); sl.value = h.cls || 'inf'; h.cls = sl.value; sl.addEventListener('change', function () { h.cls = sl.value; }); w.appendChild(sl); g1.appendChild(w);
      brIn(g1, 'Level', h, 'lvl', 'num'); brIn(g1, 'Weapon level', h, 'wpn', 'num');
      const tb = el('table', 'brt brsk'), hd = el('tr'); ['Skill name', 'Triggered', 'Kills (empty if none)', ''].forEach(function (x) { hd.appendChild(el('th', '', x)); }); tb.appendChild(hd);
      h.sk.forEach(function (k, ki) { const r = el('tr'); brCell(r, k, 'n', 'text', 'Skill name'); brCell(r, k, 'tr', 'num', 'Triggered'); brCell(r, k, 'k', 'num', 'Kills'); const td = el('td'); const x = el('button', 'brx2', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Remove skill'); x.addEventListener('click', function () { h.sk.splice(ki, 1); drawHeroes(); }); td.appendChild(x); r.appendChild(td); tb.appendChild(r); });
      c.appendChild(tb);
      const bt = el('div', 'btnrow brbt'); c.appendChild(bt);
      const as = el('button', 'btn small', 'Add skill row'); as.type = 'button'; as.addEventListener('click', function () { if (h.sk.length >= 8) return; h.sk.push({ n: '', tr: null, k: null }); drawHeroes(); }); bt.appendChild(as);
      const qf = el('button', 'btn small ghost', 'Type the numbers as lines'); qf.type = 'button'; bt.appendChild(qf);
      const rh = el('button', 'btn small danger', 'Remove hero'); rh.type = 'button'; rh.addEventListener('click', function () { S.heroes.splice(hi, 1); drawHeroes(); }); bt.appendChild(rh);
      qf.addEventListener('click', function () {
        if (c.querySelector('.brquick')) return; const q = el('div', 'brquick'); q.appendChild(el('p', 'hint', 'One line for each skill, in the order of the report: the triggered number, a space, then the kills (write - if there are none). Example: 14 402'));
        const ta = document.createElement('textarea'); ta.rows = Math.max(3, h.sk.length); ta.placeholder = '14 402\n1 -\n16 655'; ta.value = h.sk.map(function (k) { return (k.tr == null ? '' : k.tr) + ' ' + (k.k == null ? '-' : k.k); }).filter(function (l) { return l !== ' -'; }).join('\n'); q.appendChild(ta);
        const ap = el('button', 'btn small', 'Apply'); ap.type = 'button'; ap.addEventListener('click', function () {
          const ln = ta.value.split('\n').map(function (l) { return l.trim(); }).filter(Boolean).slice(0, 8);
          ln.forEach(function (l, i) { const p = l.split(/[\s,;]+/), tr = BRX.num(p[0]), kk = p[1] && /\d/.test(p[1]) ? BRX.num(p[1]) : null; if (!h.sk[i]) h.sk[i] = { n: '', tr: null, k: null }; h.sk[i].tr = tr; h.sk[i].k = kk; }); drawHeroes(); });
        q.appendChild(ap); c.appendChild(q); ta.focus();
      });
    });
    const ah = el('button', 'btn ghost', 'Add a hero'); ah.type = 'button'; ah.addEventListener('click', function () { if (S.heroes.length >= 5) return; S.heroes.push({ name: '', cls: 'inf', lvl: 80, wpn: null, sk: [{ n: '', tr: null, k: null }] }); drawHeroes(); }); hb.appendChild(ah);
  }
  drawHeroes();
  brGearForm(d, S); brMasterForm(d, S);
}
function brPick(box) {
  const E = BRS.edit; box.appendChild(el('h2', '', 'Add a report'));
  box.appendChild(el('p', 'hint', 'Paste the screenshots here with Ctrl+V (on Windows press Win+Shift+S, select the area, then Ctrl+V), drop them on the box, or pick files. Add all the screenshots of one report: the overview, the stat bonuses and the battle details. They are read on this device and never uploaded.'));
  const files = [], zone = el('div', 'brdrop', 'Click here, then paste (Ctrl+V) or drop the screenshots'); zone.tabIndex = 0; box.appendChild(zone);
  const thumbs = el('div', 'brthumbs'); box.appendChild(thumbs);
  const f = document.createElement('input'); f.type = 'file'; f.accept = 'image/*'; f.multiple = true; box.appendChild(f);
  const st = el('p', 'msg'); st.hidden = true; box.appendChild(st);
  const go = el('button', 'send brsend', 'Read the screenshots'); go.type = 'button'; box.appendChild(go);
  const skip = el('button', 'btn ghost', 'Type it by hand instead'); skip.type = 'button'; skip.addEventListener('click', function () { cleanup(); E.step = 'form'; brDraw(box); }); box.appendChild(skip);
  function drawThumbs() { thumbs.textContent = ''; files.forEach(function (x, i) { const w = el('div', 'brth'), im = document.createElement('img'); im.src = x.url; im.alt = 'Screenshot ' + (i + 1); w.appendChild(im); const rm = el('button', 'brx', '×'); rm.type = 'button'; rm.setAttribute('aria-label', 'Remove screenshot ' + (i + 1)); rm.addEventListener('click', function () { URL.revokeObjectURL(x.url); files.splice(i, 1); drawThumbs(); }); w.appendChild(rm); thumbs.appendChild(w); }); zone.textContent = files.length ? files.length + ' screenshot' + (files.length > 1 ? 's' : '') + ' added. Paste or drop more, or press Read.' : 'Click here, then paste (Ctrl+V) or drop the screenshots'; }
  function add(list) { Array.prototype.forEach.call(list || [], function (b) { if (b && /^image\//.test(b.type) && files.length < 12) files.push({ blob: b, url: URL.createObjectURL(b) }); }); st.hidden = true; drawThumbs(); }
  function onPaste(e) { const items = (e.clipboardData && e.clipboardData.files) || []; if (items.length) { e.preventDefault(); add(items); } }
  document.addEventListener('paste', onPaste);
  PAGE_LEAVE = function () { cleanup(); };
  function cleanup() { document.removeEventListener('paste', onPaste); files.forEach(function (x) { URL.revokeObjectURL(x.url); }); }
  zone.addEventListener('dragover', function (e) { e.preventDefault(); zone.classList.add('on'); }); zone.addEventListener('dragleave', function () { zone.classList.remove('on'); });
  zone.addEventListener('drop', function (e) { e.preventDefault(); zone.classList.remove('on'); add(e.dataTransfer && e.dataTransfer.files); });
  f.addEventListener('change', function () { add(f.files); f.value = ''; });
  go.addEventListener('click', function () {
    if (!files.length) { st.hidden = false; st.className = 'msg err'; st.textContent = 'Add at least one screenshot.'; return; }
    go.disabled = true; st.hidden = false; st.className = 'msg'; st.textContent = 'Loading the reader…';
    Shots.newWorker().then(async function (w) {
      const lines = [];
      for (let i = 0; i < files.length; i++) {
        st.textContent = 'Reading screenshot ' + (i + 1) + ' of ' + files.length + '…';
        const bm = await createImageBitmap(files[i].blob), c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height; c.getContext('2d').drawImage(bm, 0, 0); if (bm.close) bm.close();
        const r = await w.recognize(c, {}, { blocks: true }); ((r.data && r.data.blocks) || []).forEach(function (b) { b.paragraphs.forEach(function (p) { p.lines.forEach(function (l) { String(l.text || '').split('\n').forEach(function (x) { lines.push(x); }); }); }); });
      }
      try { await w.terminate(); } catch (e) { /* ignore */ }
      cleanup(); E.R = BRX.parse(lines); E.step = 'form'; brDraw(box);
    }).catch(function () { go.disabled = false; st.className = 'msg err'; st.textContent = 'The reader could not start. Try again, or type the report by hand.'; });
  });
  drawThumbs(); zone.focus();
}
