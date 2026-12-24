/* apptrules.js - rules of the Ministerial appointments (pure functions, no screen). Used by the leadership page; tested in node.
 * A plan is {position: {day(1-5): {slot(0-47): name}}}; a slot is 30 minutes, slot 0 = 00:00 UTC. Requests are {name, tag, answers, at}. */
(function (root) {
  const WINDOWS = ['00-02', '02-04', '04-06', '06-08', '08-10', '10-12', '12-14', '14-16', '16-18', '18-20', '20-22', '22-24'];
  const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
  const pad = function (n) { return n < 10 ? '0' + n : '' + n; };
  function slotLabel(i) { const a = i * 30, b = a + 30; return pad(Math.floor(a / 60)) + ':' + pad(a % 60) + '-' + pad(Math.floor(b / 60)) + ':' + pad(b % 60); }
  function windowOf(i) { return Math.floor(i / 4); }
  function num(v) { const n = Number(v); return isFinite(n) ? n : 0; }
  /* why a request does not pass the "must" rules of the form (empty list = eligible) */
  function problems(req, questions) {
    const out = [], a = req.answers || {};
    questions.forEach(function (q) {
      const v = a[q.id];
      if (q.must === 'yes' && v !== 'yes') out.push(q.label + ': ' + (v === 'no' ? 'no' : 'not answered'));
      if (q.type === 'number' && q.min != null && num(v) < Number(q.min)) out.push(q.label + ': below ' + q.min);
    });
    return out;
  }
  function rankKey(req, questions) {
    const a = req.answers || {};
    return questions.filter(function (q) { return q.rank === 'high' || q.rank === 'low'; }).map(function (q) { return q.rank === 'high' ? num(a[q.id]) : -num(a[q.id]); });
  }
  /* all requests, best first: eligible before not eligible, then the ranking questions in order, then the oldest request, then the name */
  function order(reqs, questions) {
    const list = reqs.map(function (r) { const why = problems(r, questions); return { r: r, ok: why.length === 0, why: why, key: rankKey(r, questions) }; });
    list.sort(function (x, y) {
      if (x.ok !== y.ok) return x.ok ? -1 : 1;
      for (let i = 0; i < x.key.length; i++) if (x.key[i] !== y.key[i]) return y.key[i] - x.key[i];
      const ax = String(x.r.at || ''), ay = String(y.r.at || '');
      if (ax !== ay) return ax < ay ? -1 : 1;
      return String(x.r.name).localeCompare(String(y.r.name));
    });
    return list;
  }
  function prefers(req, questions, slot) {
    const q = questions.filter(function (x) { return x.type === 'times'; })[0]; if (!q) return true;
    const v = (req.answers || {})[q.id]; if (!v || !v.length) return true;
    return v.indexOf(WINDOWS[windowOf(slot)]) !== -1;
  }
  function slotsOf(pos) {
    const out = []; (pos.days || []).slice().sort().forEach(function (d) { for (let s = pos.from; s < pos.to; s++) out.push({ day: d, slot: s }); }); return out;
  }
  function get(plan, key, day, slot) { return ((plan[key] || {})[day] || {})[slot] || ''; }
  function set(plan, key, day, slot, name) {
    plan[key] = plan[key] || {}; plan[key][day] = plan[key][day] || {};
    if (name) plan[key][day][slot] = name; else delete plan[key][day][slot];
    if (!Object.keys(plan[key][day]).length) delete plan[key][day];
    if (!Object.keys(plan[key]).length) delete plan[key];
  }
  function counts(plan) {
    const c = {}; Object.keys(plan).forEach(function (k) { Object.keys(plan[k]).forEach(function (d) { Object.keys(plan[k][d]).forEach(function (s) { const n = plan[k][d][s]; c[n] = (c[n] || 0) + 1; }); }); }); return c;
  }
  /* names that have more slots than allowed, or two positions at the same time */
  function overs(plan, max) {
    const c = counts(plan), bad = {}, at = {};
    Object.keys(c).forEach(function (n) { if (c[n] > max) bad[n] = 'has ' + c[n] + ' slots (allowed ' + max + ')'; });
    Object.keys(plan).forEach(function (k) { Object.keys(plan[k]).forEach(function (d) { Object.keys(plan[k][d]).forEach(function (s) { const key = plan[k][d][s] + '|' + d + '|' + s; if (at[key]) bad[plan[k][d][s]] = 'is in two positions at the same time'; at[key] = 1; }); }); });
    return bad;
  }
  /* fills the FREE slots only (what the leaders placed by hand stays). Positions in the order of the list; slots in time order.
   * For each slot: the best ranked eligible player who still has a free place in his limit and who likes that time; with "fallback" any time is used when nobody likes it. */
  function suggest(reqs, cfg, plan) {
    const out = JSON.parse(JSON.stringify(plan || {})), q = cfg.questions, max = (cfg.rules && cfg.rules.maxSlots) || 1, fb = !!(cfg.rules && cfg.rules.fallback);
    const ranked = order(reqs, q).filter(function (x) { return x.ok; }), cnt = counts(out); let added = 0;
    cfg.positions.filter(function (p) { return p.on; }).forEach(function (pos) {
      slotsOf(pos).forEach(function (sl) {
        if (get(out, pos.key, sl.day, sl.slot)) return;
        const busy = function (name) { return Object.keys(out).some(function (k) { return get(out, k, sl.day, sl.slot) === name; }); };
        const free = ranked.filter(function (x) { return (cnt[x.r.name] || 0) < max && !busy(x.r.name); });
        const pick = free.filter(function (x) { return prefers(x.r, q, sl.slot); })[0] || (fb ? free[0] : null);
        if (pick) { set(out, pos.key, sl.day, sl.slot, pick.r.name); cnt[pick.r.name] = (cnt[pick.r.name] || 0) + 1; added++; }
      });
    });
    return { plan: out, added: added };
  }
  const api = { WINDOWS: WINDOWS, DAYS: DAYS, slotLabel: slotLabel, windowOf: windowOf, problems: problems, order: order, prefers: prefers, slotsOf: slotsOf, get: get, set: set, counts: counts, overs: overs, suggest: suggest };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ApR = api;
})(typeof window !== 'undefined' ? window : this);
