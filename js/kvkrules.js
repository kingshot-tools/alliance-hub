/* kvkrules.js - KvK: who goes into which rally. Pure functions (no page, no network), tested in node.
 *
 * A registration:  { key, name, at, troops:{infantry:{tg,tier},cavalry:{..},archer:{..}}, upgrade:{infantry:{tg,tier}, ...} }
 *   troops  = what the player has now (tg 0..8, tier 1..11: tier 11 = "T XI", tier 10 = "T X")
 *   upgrade = for the types the player plans to upgrade: the grade and tier he will have after the upgrade
 *
 * avail: 0 = can play all the time, 1..5 = can play that many hours from the start. The Castle only takes players who can play all the time.
 * Castle order (leadership's rule). A player belongs to the FIRST group that fits:
 *   1  full TG8 T11 (all three types)
 *   2  will have full TG8 T11 after the planned upgrades
 *   3  TG8 with at least 2 types on T11
 *   4  TG8 with at least 1 type on T11
 *   5  TG8 with T10 troops (at least one type)
 *   0  none of these: not for the Castle, goes to the turrets
 * A Castle rally takes (all-time players of) group 1 first, then 2 ... until it is full. Rallies are filled in the order leadership listed them.
 * Turret rallies take everybody who is left, any player can join. Whoever does not fit anywhere waits on the bench.
 * Inside one group: players with the best attendance record first, then the one who registered first.
 */
const KVR = (function () {
  const TYPES = ['infantry', 'cavalry', 'archer'];
  const TURRETS = ['N', 'E', 'S', 'W'];
  const TIER_LABEL = ['Turrets only', 'Full TG8 T11', 'Upgrading to full TG8 T11', 'TG8, 2+ types T11', 'TG8, 1 type T11', 'TG8, T10 troops'];

  function key(n) { return String(n == null ? '' : n).toLowerCase().replace(/[\s_.'’-]+/g, ''); }
  const num = function (x, d) { x = Number(x); return isFinite(x) ? x : d; };
  function trp(r, k) { const x = (r.troops || {})[k] || {}; return { tg: num(x.tg, 0), tier: num(x.tier, 1) }; }
  /* the troops the player will have after his planned upgrades (an upgrade never makes a type weaker) */
  function after(r) {
    const o = {};
    TYPES.forEach(function (k) {
      const a = trp(r, k), u = (r.upgrade || {})[k];
      o[k] = u ? { tg: Math.max(a.tg, num(u.tg, 0)), tier: Math.max(a.tier, num(u.tier, 1)) } : a;
    });
    return o;
  }
  const t11 = function (x) { return x.tg >= 8 && x.tier >= 11; };
  const t10 = function (x) { return x.tg >= 8 && x.tier >= 10; };
  function castleGroup(r) {
    const now = TYPES.map(function (k) { return trp(r, k); });
    if (now.every(t11)) return 1;
    const up = after(r); if (TYPES.every(function (k) { return t11(up[k]); })) return 2;
    const n11 = now.filter(t11).length;
    if (n11 >= 2) return 3;
    if (n11 >= 1) return 4;
    if (now.some(t10)) return 5;
    return 0;
  }

  /* attendance history: rows = [{key, name, present:true|false, event}], alias = {oldKey: newKey} (from "previous name" answers) */
  function aliasMap(regs) {
    const m = {};
    (regs || []).forEach(function (r) { const p = key(r.prev); if (p && p !== r.key) m[p] = r.key; });
    return m;
  }
  function canon(k, alias) { let n = 0; while (alias && alias[k] && n++ < 10) k = alias[k]; return k; }
  function history(rows, alias) {
    const h = {};
    (rows || []).forEach(function (r) {
      const k = canon(r.key, alias), x = h[k] || (h[k] = { key: k, name: r.name, assigned: 0, present: 0 });
      x.assigned++; if (r.present) x.present++;
    });
    Object.keys(h).forEach(function (k) { h[k].rate = h[k].assigned ? h[k].present / h[k].assigned : null; });
    return h;
  }
  function rateOf(hist, k) { const x = hist && hist[k]; return x && x.rate != null ? x.rate : 0.5; }     // no record yet: in the middle

  const HOURS = [1, 2, 3, 4, 5];
  /* avail: 0 = all the time, 1..5 = can play that many hours, counted from the start of the battle */
  function availIn(r, h) { const a = num(r.avail, 0); return !a || h <= a; }

  /*
   * cfg: { rallies:[{id, kind:'castle'|'turret', turret:'N'|'E'|'S'|'W'|null, leader:'Name', cap:Number}], overrides:{ key: rallyId | 'bench' } }
   * opt: { history }   (the result of history())
   * Castle: players available ALL the time first (inside the groups above). If a rally is still not full, players who can play only some hours,
   but fit the groups, fill it up for the hours they can play (best group first, then the one who can stay longer).
   * Turrets: worked out hour by hour with the players available that hour; a player keeps his turret rally while he stays available.
   * returns { hours:{ 1..5: { rallies:[{...rally, members:[{key,name,group,pinned}], free}], bench:[{key,name,group,pinned}] } }, group:{key:n}, warnings:[text] }
   */
  function plan(regs, cfg, opt) {
    opt = opt || {};
    const rallies = ((cfg && cfg.rallies) || []).map(function (r) {
      return Object.assign({}, r, { cap: Math.max(0, Math.floor(num(r.cap, 0))), leaderKey: key(r.leader) });
    });
    const byId = {}; rallies.forEach(function (r) { byId[r.id] = r; });
    const over = (cfg && cfg.overrides) || {};
    const leaders = {}; rallies.forEach(function (r) { if (r.leaderKey) leaders[r.leaderKey] = true; });
    const grp = {}, warnings = [];
    const sorted = (regs || []).slice().sort(function (a, b) {
      return (rateOf(opt.history, b.key) - rateOf(opt.history, a.key)) || ((a.at || 0) - (b.at || 0)) || String(a.name).localeCompare(String(b.name));
    });
    sorted.forEach(function (r) { grp[r.key] = castleGroup(r); });
    const regOf = {}; sorted.forEach(function (r) { regOf[r.key] = r; });
    const pool = sorted.filter(function (r) { return !leaders[r.key]; });
    const mem = function (r, pinned) { const m = { key: r.key, name: r.name, group: grp[r.key] }; if (pinned) m.pinned = true; return m; };

    // leadership's own choices (valid for every hour the player is available)
    const pinned = {}, benched = {}, free = [];
    rallies.forEach(function (r) { pinned[r.id] = []; });
    pool.forEach(function (r) {
      const o = over[r.key];
      if (o === 'bench') benched[r.key] = true;
      else if (o && byId[o]) pinned[o].push(r);
      else free.push(r);
    });

    // Castle rallies: players available all the time, group 1, then 2 ... 5
    const castleMembers = {}; const placed = {};
    let left = free.slice();
    rallies.filter(function (r) { return r.kind === 'castle'; }).forEach(function (ra) {
      const list = pinned[ra.id].map(function (r) { placed[r.key] = true; return mem(r, true); });
      for (let g = 1; g <= 5 && list.length < ra.cap; g++) {
        for (let i = 0; i < left.length && list.length < ra.cap; i++) {
          if (grp[left[i].key] === g && !num(left[i].avail, 0)) { list.push(mem(left[i])); placed[left[i].key] = true; left.splice(i, 1); i--; }
        }
      }
      castleMembers[ra.id] = list;
    });
    left = left.filter(function (r) { return !placed[r.key]; });

    // Turret rallies, hour by hour
    const tur = rallies.filter(function (r) { return r.kind === 'turret'; });
    const out = {}; let prev = {};          // prev: rallyId -> [keys] of the hour before
    const castles = rallies.filter(function (r) { return r.kind === 'castle'; });
    let prevTop = {};                       // castle rallyId -> keys added in the hour before to fill it up
    HOURS.forEach(function (h) {
      const cur = {}; tur.forEach(function (r) { cur[r.id] = []; });
      const used = {};
      // Castle: the all-time players stay; if the rally is not full, players who can play only some hours (but fit the groups) fill it up while they can
      const castleNow = {}, top = {};
      castles.forEach(function (ra) {
        const list = castleMembers[ra.id].filter(function (m) { return availIn(regOf[m.key], h); });
        list.forEach(function (m) { used[m.key] = true; });
        top[ra.id] = [];
        const add = function (r) { list.push(mem(r)); used[r.key] = true; top[ra.id].push(r.key); };
        (prevTop[ra.id] || []).forEach(function (k) { if (list.length < ra.cap && !used[k] && availIn(regOf[k], h)) add(regOf[k]); });
        if (list.length < ra.cap) {
          left.filter(function (r) { return !used[r.key] && grp[r.key] >= 1 && availIn(r, h); })
            .sort(function (a, b) { return (grp[a.key] - grp[b.key]) || ((num(b.avail, 0) || 99) - (num(a.avail, 0) || 99)); })
            .forEach(function (r) { if (list.length < ra.cap) add(r); });
        }
        castleNow[ra.id] = list;
      });
      prevTop = top;
      tur.forEach(function (r) {                                         // 1. hand-placed players
        pinned[r.id].forEach(function (p) { if (availIn(p, h)) { cur[r.id].push(mem(p, true)); used[p.key] = true; } });
      });
      tur.forEach(function (r) {                                         // 2. the ones who were here the hour before and still can
        (prev[r.id] || []).forEach(function (k) {
          if (used[k] || !availIn(regOf[k], h) || cur[r.id].length >= r.cap) return;
          cur[r.id].push(mem(regOf[k])); used[k] = true;
        });
      });
      const rest = left.filter(function (r) { return availIn(r, h) && !used[r.key]; })    // 3. the others, strongest groups first
        .sort(function (a, b) { return (grp[a.key] || 9) - (grp[b.key] || 9); });
      let turn = 0, guard = 0;
      while (rest.length && tur.some(function (r) { return cur[r.id].length < r.cap; }) && guard++ < 100000) {
        const ra = tur[turn % tur.length]; turn++;
        if (cur[ra.id].length >= ra.cap) continue;
        const r = rest.shift(); cur[ra.id].push(mem(r)); used[r.key] = true;
      }
      const bench = [];
      pool.forEach(function (r) {
        if (!availIn(r, h) || placed[r.key] || used[r.key]) return;
        if (!benched[r.key] && over[r.key] && byId[over[r.key]] && byId[over[r.key]].kind === 'castle') return;
        bench.push(mem(r, !!benched[r.key]));
      });
      out[h] = { rallies: rallies.map(function (r) {
        const members = r.kind === 'castle' ? castleNow[r.id] : cur[r.id];
        return Object.assign({}, r, { members: members, free: r.cap - members.length });
      }), bench: bench };
      prev = {}; tur.forEach(function (r) { prev[r.id] = cur[r.id].map(function (m) { return m.key; }); });
    });

    const lab = function (r, i) { return (r.kind === 'castle' ? 'Castle' : 'Turret ' + (r.turret || '')) + ' · ' + (r.leader || 'no leader'); };
    out[1].rallies.forEach(function (r) {
      if (r.free < 0) warnings.push(lab(r) + ' has ' + (-r.free) + ' more than its limit (moved by hand).');
      else if (r.free > 0 && r.kind === 'castle') warnings.push(lab(r) + ' is not full: ' + r.members.length + ' of ' + r.cap + '.');
    });
    HOURS.forEach(function (h) { if (out[h].bench.length) warnings.push('Hour ' + h + ': ' + out[h].bench.length + ' player(s) without a rally.'); });
    return { hours: out, group: grp, warnings: warnings };
  }

  return { HOURS: HOURS, availIn: availIn, TYPES: TYPES, TURRETS: TURRETS, TIER_LABEL: TIER_LABEL, key: key, castleGroup: castleGroup, after: after, aliasMap: aliasMap, history: history, rateOf: rateOf, plan: plan };
})();
if (typeof module !== 'undefined') module.exports = KVR;
