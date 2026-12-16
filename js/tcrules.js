/* tcrules.js - Tri-Alliance Clash: split the registered players into three teams (center, left, right) of almost the same strength. Pure functions (tested in node). */
(function (root) {
  const KEYS = ['center', 'left', 'right'];
  function sum(list, str) { return list.reduce(function (s, n) { return s + (str[n] || 0); }, 0); }
  /* names: list of player names; str: {name: number} (missing = unknown); returns {center:[..],left:[..],right:[..]} */
  function balance(names, str, locked) {
    locked = locked || {}; const known = names.filter(function (n) { return str[n] > 0; });
    const avg = known.length ? known.reduce(function (s, n) { return s + str[n]; }, 0) / known.length : 1;
    const v = {}; names.forEach(function (n) { v[n] = str[n] > 0 ? str[n] : avg; });
    const teams = { center: [], left: [], right: [] }, tot = { center: 0, left: 0, right: 0 };
    names.filter(function (n) { return KEYS.indexOf(locked[n]) !== -1; }).forEach(function (n) { teams[locked[n]].push(n); tot[locked[n]] += v[n]; });
    const free = names.filter(function (n) { return KEYS.indexOf(locked[n]) === -1; }).sort(function (a, b) { return v[b] - v[a] || (a < b ? -1 : 1); });
    free.forEach(function (n) {
      let best = 'center'; KEYS.forEach(function (k) { if (tot[k] < tot[best] || (tot[k] === tot[best] && teams[k].length < teams[best].length)) best = k; });
      teams[best].push(n); tot[best] += v[n];
    });
    /* improve by swapping one free player between the strongest and weakest team while the gap shrinks */
    for (let it = 0; it < 200; it++) {
      const ord = KEYS.slice().sort(function (a, b) { return tot[b] - tot[a]; }), hi = ord[0], lo = ord[2], gap = tot[hi] - tot[lo]; let done = false;
      for (let i = 0; i < teams[hi].length && !done; i++) for (let j = 0; j < teams[lo].length && !done; j++) {
        const a = teams[hi][i], b = teams[lo][j]; if (KEYS.indexOf(locked[a]) !== -1 || KEYS.indexOf(locked[b]) !== -1) continue;
        const d = v[a] - v[b]; if (d > 0 && Math.abs(gap - 2 * d) < gap - 1e-9) { teams[hi][i] = b; teams[lo][j] = a; tot[hi] -= d; tot[lo] += d; done = true; }
      }
      if (!done) break;
    }
    KEYS.forEach(function (k) { teams[k].sort(function (a, b) { return v[b] - v[a] || (a < b ? -1 : 1); }); });
    return teams;
  }
  /* shuffle: same idea, but players are first mixed inside groups of similar strength so each press gives another split */
  function shuffle(names, str, locked, rnd) {
    rnd = rnd || Math.random; const known = names.filter(function (n) { return str[n] > 0; });
    const avg = known.length ? known.reduce(function (s, n) { return s + str[n]; }, 0) / known.length : 1;
    const j = {}; names.forEach(function (n) { j[n] = (str[n] > 0 ? str[n] : avg) * (0.85 + rnd() * 0.3); });
    return balance(names, j, locked);
  }
  function totals(teams, str) {
    const all = [].concat(teams.center, teams.left, teams.right), known = all.filter(function (n) { return str[n] > 0; });
    const avg = known.length ? known.reduce(function (s, n) { return s + str[n]; }, 0) / known.length : 0, v = {}; all.forEach(function (n) { v[n] = str[n] > 0 ? str[n] : avg; });
    const out = {}; let unknown = 0; KEYS.forEach(function (k) { out[k] = { n: teams[k].length, sum: sum(teams[k], v), unknown: teams[k].filter(function (n) { return !(str[n] > 0); }).length }; unknown += out[k].unknown; });
    const vals = KEYS.map(function (k) { return out[k].sum; }), mx = Math.max.apply(null, vals), mn = Math.min.apply(null, vals);
    out.gap = mx > 0 ? Math.round((mx - mn) / mx * 1000) / 10 : 0; out.unknown = unknown; return out;
  }
  const api = { KEYS: KEYS, balance: balance, shuffle: shuffle, totals: totals };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TCR = api;
})(typeof window !== 'undefined' ? window : this);
