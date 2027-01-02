/* fmrules.js - the formation test rules (from the 1v1 testing protocol). Pure functions, no screen. */
const FMR = (function () {
  const MIN_RUNS = 3, REC_RUNS = 5, MAX_RUNS = 10, TIE = 0.03;   // 3 runs can be saved, 5 or more is recommended
  function ei(k, l) { return l > 0 ? k / l : null; }
  /* runs: [{k, l}] -> { n, avg, kept:[run indexes], hi, lo, kill, lost, spread } ; avg is null until 5 valid runs */
  function stats(runs) {
    const e = runs.map(function (r) { return ei(r.k, r.l); });
    const ok = e.map(function (x, i) { return x == null ? -1 : i; }).filter(function (i) { return i >= 0; });
    const res = { n: runs.length, valid: ok.length, avg: null, kept: [], hi: -1, lo: -1, kill: null, lost: null, spread: null, ei: e };
    if (ok.length < MIN_RUNS || ok.length !== runs.length) return res;
    if (ok.length < REC_RUNS) {      // few runs: nothing is left out, a plain average of every run (the screen warns about it)
      res.low = true; res.kept = ok.slice(); const av0 = function (f) { return res.kept.reduce(function (s, i) { return s + f(i); }, 0) / res.kept.length; };
      res.avg = av0(function (i) { return e[i]; }); res.kill = av0(function (i) { return runs[i].k; }); res.lost = av0(function (i) { return runs[i].l; });
      const kv0 = res.kept.map(function (i) { return e[i]; }); res.spread = res.avg > 0 ? (Math.max.apply(null, kv0) - Math.min.apply(null, kv0)) / 2 / res.avg : null; return res;
    }
    let hi = ok[0], lo = ok[0];
    ok.forEach(function (i) { if (e[i] > e[hi]) hi = i; if (e[i] < e[lo]) lo = i; });
    if (hi === lo) lo = ok.filter(function (i) { return i !== hi; })[0];
    res.hi = hi; res.lo = lo; res.kept = ok.filter(function (i) { return i !== hi && i !== lo; });
    const av = function (f) { return res.kept.reduce(function (s, i) { return s + f(i); }, 0) / res.kept.length; };
    res.avg = av(function (i) { return e[i]; }); res.kill = av(function (i) { return runs[i].k; }); res.lost = av(function (i) { return runs[i].l; });
    const kv = res.kept.map(function (i) { return e[i]; }); res.spread = res.avg > 0 ? (Math.max.apply(null, kv) - Math.min.apply(null, kv)) / 2 / res.avg : null;
    return res;
  }
  function norm(s) { return String(s || '').trim().replace(/\s+/g, ' '); }
  function hkey(s) { return norm(s).toLowerCase(); }
  function fkey(t) { return t.inf + '-' + t.cav + '-' + t.arc + '|' + t.heroes.map(hkey).sort().join(','); }
  function ratio(t) { return t.inf + '-' + t.cav + '-' + t.arc; }
  /* a test from the database: { inf, cav, arc, heroes, opponent, note, runs:[[k,l]...] } */
  function prep(t) { const runs = (t.runs || []).map(function (r) { return { k: Number(r[0]), l: Number(r[1]) }; }); return Object.assign({}, t, { R: runs, S: stats(runs) }); }
  function mean(a) { return a.length ? a.reduce(function (s, x) { return s + x; }, 0) / a.length : null; }
  function analysis(tests, opponent) {
    const sel = tests.filter(function (t) { return t.S.avg != null && (!opponent || hkey(t.opponent) === hkey(opponent)); });
    const g = {}; sel.forEach(function (t) { const k = fkey(t); (g[k] = g[k] || []).push(t); });
    const forms = Object.keys(g).map(function (k) {
      const ts = g[k];
      return { key: k, ratio: ratio(ts[0]), heroes: ts[0].heroes.map(norm), n: ts.length, ei: mean(ts.map(function (t) { return t.S.avg; })), kill: mean(ts.map(function (t) { return t.S.kill; })), lost: mean(ts.map(function (t) { return t.S.lost; })), spread: mean(ts.map(function (t) { return t.S.spread; })) };
    }).sort(function (a, b) { return b.ei - a.ei; });
    const pick = function (f, dir) { return forms.slice().sort(function (a, b) { return dir * (f(a) - f(b)); })[0] || null; };
    const tr = {}; sel.forEach(function (t) { const k = t.heroes.map(hkey).sort().join(','); (tr[k] = tr[k] || { names: t.heroes.map(norm), ts: [] }).ts.push(t); });
    const trios = Object.keys(tr).map(function (k) { return { names: tr[k].names, n: tr[k].ts.length, ei: mean(tr[k].ts.map(function (t) { return t.S.avg; })) }; }).sort(function (a, b) { return b.ei - a.ei; });
    const all = mean(sel.map(function (t) { return t.S.avg; })), hs = {};
    sel.forEach(function (t) { t.heroes.forEach(function (h) { const k = hkey(h); (hs[k] = hs[k] || { name: norm(h), ts: [] }).ts.push(t); }); });
    const heroes = Object.keys(hs).map(function (k) {
      const ei2 = mean(hs[k].ts.map(function (t) { return t.S.avg; }));
      return { name: hs[k].name, n: hs[k].ts.length, ei: ei2, kill: mean(hs[k].ts.map(function (t) { return t.S.kill; })), label: sel.length < 2 ? 'avg' : ei2 > all * 1.05 ? 'above' : ei2 < all * 0.95 ? 'below' : 'avg' };
    }).sort(function (a, b) { return b.ei - a.ei; });
    return { tests: sel.length, forms: forms, best: forms[0] || null, hardest: pick(function (f) { return f.kill; }, -1), fewest: pick(function (f) { return f.lost; }, 1), steady: pick(function (f) { return f.spread == null ? 9 : f.spread; }, 1), trios: trios, heroes: heroes, all: all };
  }
  function opponents(tests) { const m = {}; tests.forEach(function (t) { const k = hkey(t.opponent); if (k) m[k] = norm(t.opponent); }); return Object.keys(m).map(function (k) { return m[k]; }); }
  /* a against b: winner 'a' | 'b' | 'equal' */
  function compare(a, b) { const d = a.S.avg - b.S.avg; return { diff: Math.abs(d), winner: Math.abs(d) < TIE ? 'equal' : d > 0 ? 'a' : 'b' }; }
  function f3(x) { return x == null ? '–' : x.toFixed(3); }
  function summary(t, runsWord) {
    const s = t.S; const nm = function (x) { return Math.round(x).toLocaleString('en-US'); };
    return '⚔️ Formation test · ' + ratio(t) + ' · ' + t.heroes.map(norm).join(', ') + (t.opponent ? ' · vs ' + norm(t.opponent) : '') + '\nEI ' + f3(s.avg) + ' (' + t.R.length + ' ' + (runsWord || 'runs') + ') · kills ' + nm(s.kill) + ' · losses ' + nm(s.lost);
  }
  function validRatio(i, c, a) { return [i, c, a].every(function (x) { return Number.isInteger(x) && x >= 0 && x <= 100; }) && i + c + a === 100; }
  return { MIN_RUNS: MIN_RUNS, REC_RUNS: REC_RUNS, MAX_RUNS: MAX_RUNS, TIE: TIE, ei: ei, stats: stats, prep: prep, analysis: analysis, opponents: opponents, compare: compare, summary: summary, validRatio: validRatio, norm: norm, hkey: hkey, ratio: ratio, f3: f3 };
})();
if (typeof module !== 'undefined') module.exports = FMR;
