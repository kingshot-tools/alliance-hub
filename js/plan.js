/* plan.js - the rules and the automatic filling of rallies (pure functions, no screen). Same rules as the database (fd_ineligible).
   player: {id, name, ally, all, hours:[1..6], tele, obj:'max'|'min', troops:[{tg,tier}x3]}
   rally:  {id (= leader registration id), rule:'any'|'tg8t11', hours:[1..6]}
   assign: {hour: {playerId: rallyId}} */
const Plan = (function () {
  const HOURS = [1, 2, 3, 4, 5, 6];
  function isFull8(p) { return p.troops.every(function (t) { return t.tg >= 8 && t.tier >= 11; }); }
  function type(p) { return p.obj === 'min' ? 'Points' : p.all ? 'Full' : 'Partial'; }
  function hasTele(p) { return p.tele || p.all; }
  function avail(p, h) { return p.all || p.hours.indexOf(h) !== -1; }
  /* '' can join; l leader, m only minimum, n not at teleport time, a not available this hour, f partial player not in hour 1 (leadership may allow) */
  function why(p, h, leaderIds, opt) {
    if (leaderIds[p.id]) return 'l';
    if (p.obj === 'min') return 'm';
    if (!hasTele(p)) return 'n';
    if (!avail(p, h)) return 'a';
    if ((!opt || opt.partialFirst !== false) && !p.all && p.hours.length < 6 && p.hours.indexOf(1) === -1) return 'f';
    return '';
  }
  function rank(a, b) {
    const fa = type(a) === 'Full' ? 0 : 1, fb = type(b) === 'Full' ? 0 : 1;
    if (fa !== fb) return fa - fb;
    const sa = a.troops.filter(function (t) { return t.tg >= 8 && t.tier >= 11; }).length, sb = b.troops.filter(function (t) { return t.tg >= 8 && t.tier >= 11; }).length;
    if (sa !== sb) return sb - sa;
    return a.name.localeCompare(b.name);
  }
  function leaderMap(rallies) { const m = {}; rallies.forEach(function (r) { m[r.id] = true; }); return m; }
  function runs(r, h) { return r.hours.indexOf(h) !== -1; }

  /* Fills the free places. What is already in `assign` stays (if still possible). Returns a new assign object. */
  function generate(players, rallies, assign, size, opt) {
    const lead = leaderMap(rallies), out = {}, byId = {};
    players.forEach(function (p) { byId[p.id] = p; });
    let prev = {};
    HOURS.forEach(function (h) {
      const running = rallies.filter(function (r) { return runs(r, h); });
      const cnt = {}; running.forEach(function (r) { cnt[r.id] = 0; });
      const cur = {}, used = {};
      const rIdx = {}; running.forEach(function (r) { rIdx[r.id] = r; });
      const take = function (r, p) { cur[p.id] = r.id; used[p.id] = true; cnt[r.id]++; };
      const old = (assign && assign[h]) || {};
      Object.keys(old).forEach(function (pid) {      // 0) keep manual choices that are still allowed
        const p = byId[pid], r = rIdx[old[pid]];
        if (p && r && cnt[r.id] < size) { const w = why(p, h, lead, opt); if (w === '' || w === 'f') take(r, p); }
      });
      const pool = players.filter(function (p) { return why(p, h, lead, opt) === '' && !used[p.id]; });
      const phase = function (restricted) {
        const list = running.filter(function (r) { return (r.rule === 'tg8t11') === restricted; });
        const ok = function (p) { return !used[p.id] && (!restricted || isFull8(p)); };
        list.forEach(function (r) {        // same rally as the hour before (stability)
          pool.filter(function (p) { return ok(p) && prev[p.id] === r.id; }).sort(rank).slice(0, Math.max(0, size - cnt[r.id])).forEach(function (p) { take(r, p); });
        });
        let progress = true;
        while (progress) {
          progress = false;
          list.slice().sort(function (a, b) { return cnt[a.id] - cnt[b.id]; }).forEach(function (r) {
            if (cnt[r.id] >= size) return;
            const c = pool.filter(ok).sort(rank)[0];
            if (c) { take(r, c); progress = true; }
          });
        }
      };
      phase(true); phase(false);
      if (opt && opt.fillWeak) {        // leadership choice: not enough TG8 T11 players, so the TG8 T11 rallies also take others (shown as a warning)
        const rest = running.filter(function (r) { return r.rule === 'tg8t11'; });
        let more = true;
        while (more) {
          more = false;
          rest.slice().sort(function (a, b) { return cnt[a.id] - cnt[b.id]; }).forEach(function (r) {
            if (cnt[r.id] >= size) return;
            const c = pool.filter(function (p) { return !used[p.id]; }).sort(rank)[0];
            if (c) { take(r, c); more = true; }
          });
        }
      }
      out[h] = cur; prev = cur;
    });
    return out;
  }

  /* Problems of a plan. level 'err' = the database will refuse it, 'warn' = allowed but worth a look. */
  function check(players, rallies, assign, size, opt) {
    const probs = [], lead = leaderMap(rallies), byId = {}, rById = {};
    players.forEach(function (p) { byId[p.id] = p; }); rallies.forEach(function (r) { rById[r.id] = r; });
    HOURS.forEach(function (h) {
      const a = (assign && assign[h]) || {}, cnt = {};
      Object.keys(a).forEach(function (pid) {
        const p = byId[pid], r = rById[a[pid]]; if (!p || !r) return;
        cnt[r.id] = (cnt[r.id] || 0) + 1;
        if (!runs(r, h)) probs.push({ level: 'err', hour: h, text: r.name + ' does not run in hour ' + h + ' but ' + p.name + ' is placed there.' });
        const w = why(p, h, lead, { partialFirst: false });
        if (w === 'l') probs.push({ level: 'err', hour: h, text: p.name + ' is a rally leader and cannot join.' });
        else if (w === 'm') probs.push({ level: 'err', hour: h, text: p.name + ' registered "Only for Minimum" (hour ' + h + ').' });
        else if (w === 'n') probs.push({ level: 'err', hour: h, text: p.name + ' is not available at teleport time (hour ' + h + ').' });
        else if (w === 'a') probs.push({ level: 'err', hour: h, text: p.name + ' is not available in hour ' + h + '.' });
        else if (why(p, h, lead, opt) === 'f') probs.push({ level: 'warn', hour: h, text: p.name + ' is a partial player not available in hour 1 (hour ' + h + ').' });
        if (r.rule === 'tg8t11' && !isFull8(p)) probs.push({ level: 'warn', hour: h, text: p.name + ' is not TG8 T11 on all 3 types, in the TG8 T11 rally of ' + r.name + ' (hour ' + h + ').' });
      });
      rallies.forEach(function (r) {
        if (!runs(r, h)) return;
        const n = cnt[r.id] || 0;
        if (n > size) probs.push({ level: 'err', hour: h, text: r.name + ' hour ' + h + ' has ' + n + ' joiners (maximum ' + size + ').' });
        else if (n < size) probs.push({ level: 'warn', hour: h, text: r.name + ' hour ' + h + ' has only ' + n + ' of ' + size + ' joiners.' });
      });
    });
    return probs;
  }

  /* default hours of a new rally = the hours the leader plays */
  function leaderHours(p) { return p.all || !p.hours.length ? HOURS.slice() : p.hours.slice().sort(); }
  /* who can lead: anybody who wants maximum rewards */
  function canLead(p) { return p.obj === 'max'; }
  /* the players who are not placeable at all (for the "for points" list): reason p, n or t */
  function pointsList(players, rallies, opt) {
    const lead = leaderMap(rallies);
    return players.filter(function (p) { return !lead[p.id]; }).map(function (p) {
      if (p.obj === 'min') return { p: p, why: 'p' };
      if (!hasTele(p)) return { p: p, why: 'n' };
      if ((!opt || opt.partialFirst !== false) && !p.all && p.hours.length < 6 && p.hours.indexOf(1) === -1) return { p: p, why: 't' };
      return null;
    }).filter(Boolean);
  }
  return { HOURS: HOURS, isFull8: isFull8, type: type, why: why, generate: generate, check: check, leaderHours: leaderHours, canLead: canLead, pointsList: pointsList, avail: avail, hasTele: hasTele };
})();
if (typeof module !== 'undefined') module.exports = Plan;
