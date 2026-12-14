/* swplan.js - Swordland rules (pure functions, no screen, no database): balanced teams, roster, plan A / B, checks, plan text, public snapshot.
   A "player" is { key, name, power, tele (1..5), override ('active' | 'sub' | 'out' | '') }. */
const SWP = (function () {
  const BUILD_A = ['Swordshrine', 'Hall of Reformation', 'Mercenary Camp', 'Bell Tower', 'Stables', 'Sanctum Left', 'Sanctum Right', 'Abbey 1', 'Abbey 2', 'Abbey 3', 'Abbey 4'];
  const BUILD_B = ['Swordshrine', 'Bell Tower', 'Stables', 'Sanctum Left', 'Sanctum Right', 'Abbey 1', 'Abbey 2', 'Abbey 3', 'Abbey 4'];
  const TOP = ['Swordshrine', 'Hall of Reformation', 'Mercenary Camp'];
  const OFF = 'Not playing';
  const NOTE_MAX = 400;
  const DEFAULTS = { teams: 4, carts: 6, regMin: 58, topMin: 45, bMin: 7, wait: 'Sanctum Left and Sanctum Right', active: 30, subs: 20, opp: [0, 0], mode: 'Auto', thresh: 100 };

  /* "12.5m", "800k", "1,234,567" -> number (0 when empty or not a number) */
  function parsePower(v) {
    if (typeof v === 'number') return v;
    const s = String(v == null ? '' : v).trim().toLowerCase().replace(/\s/g, '');
    if (!s) return 0;
    const m = s.match(/^([\d.,]+)([km])$/);
    if (m) return Math.round(parseFloat(m[1].replace(',', '.')) * (m[2] === 'k' ? 1e3 : 1e6)) || 0;
    return parseInt(s.replace(/[^\d]/g, ''), 10) || 0;
  }
  function fmt(n) { return String(Math.round(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function byPowerDesc(a, b) { return (b.power - a.power) || a.name.localeCompare(b.name); }
  function settingsOf(s) {
    const o = Object.assign({}, DEFAULTS, s || {});
    ['teams', 'carts', 'regMin', 'topMin', 'bMin', 'active', 'subs', 'thresh'].forEach(function (k) { o[k] = Number(o[k]); if (!isFinite(o[k])) o[k] = DEFAULTS[k]; });
    o.teams = Math.max(1, Math.min(12, Math.floor(o.teams))); o.active = Math.max(1, Math.floor(o.active)); o.subs = Math.max(0, Math.floor(o.subs)); o.carts = Math.max(0, Math.floor(o.carts));
    o.opp = [parsePower((o.opp || [])[0]), parsePower((o.opp || [])[1])];
    if (['Auto', 'A', 'B'].indexOf(o.mode) === -1) o.mode = 'Auto';
    o.wait = String(o.wait || DEFAULTS.wait);
    return o;
  }

  /* the k strongest players lead one team each; the others are placed so that every team has the same total power (+-) and the same size (+-1) */
  function balance(pool, k) {
    const n = pool.length; k = Math.max(1, Math.min(k, n)); if (!n) return [];
    const all = pool.slice().sort(byPowerDesc), leaders = all.slice(0, k), rest = all.slice(k);
    const base = Math.floor(n / k), extra = n % k, cap = [], teams = [], tot = [];
    for (let i = 0; i < k; i++) { cap.push(base + (i < extra ? 1 : 0)); teams.push([leaders[i]]); tot.push(leaders[i].power); }
    rest.forEach(function (p) {
      let best = -1;
      for (let i = 0; i < k; i++) { if (teams[i].length >= cap[i]) continue; if (best === -1 || tot[i] < tot[best]) best = i; }
      teams[best].push(p); tot[best] += p.power;
    });
    let improved = true, passes = 0;
    while (improved && passes++ < 100) {
      improved = false;
      for (let a = 0; a < k; a++) for (let b = a + 1; b < k; b++)
        for (let i = 1; i < teams[a].length; i++) for (let j = 1; j < teams[b].length; j++) {
          const pa = teams[a][i].power, pb = teams[b][j].power, na = tot[a] - pa + pb, nb = tot[b] - pb + pa;
          if (na * na + nb * nb < tot[a] * tot[a] + tot[b] * tot[b] - 1e-6) { const x = teams[a][i]; teams[a][i] = teams[b][j]; teams[b][j] = x; tot[a] = na; tot[b] = nb; improved = true; }
        }
    }
    return teams.map(function (t) { return t.sort(byPowerDesc); });
  }

  /* who is active / substitute / not selected. A role set by leadership wins; the rest is filled strongest first. */
  function selectRoster(all, activeSlots, subSlots) {
    const forced = { active: [], sub: [], out: [] }, auto = [];
    all.forEach(function (p) { if (p.override && forced[p.override]) forced[p.override].push(p); else auto.push(p); });
    auto.sort(byPowerDesc);
    const active = forced.active.concat(auto.splice(0, Math.max(0, activeSlots - forced.active.length)));
    const subs = forced.sub.concat(auto.splice(0, Math.max(0, subSlots - forced.sub.length)));
    return { active: active.sort(byPowerDesc), subs: subs.sort(byPowerDesc), out: forced.out.concat(auto).sort(byPowerDesc) };
  }

  /* builds one legion. Returns keys only: { teams:[[key]], subs:[key], out:[key], carts:[key], leads:[key] }. keepLeads = old lead keys to keep when still in that team. */
  function build(players, settings, keepLeads) {
    const roster = selectRoster(players, settings.active, settings.subs), act = roster.active;
    const teams = act.length ? balance(act, settings.teams) : [];
    const carts = act.slice().sort(function (a, b) { return ((b.tele || 0) - (a.tele || 0)) || (a.power - b.power) || a.name.localeCompare(b.name); }).slice(0, Math.min(settings.carts, act.length));
    const keys = function (l) { return l.map(function (p) { return p.key; }); };
    const kept = keepLeads || [], leads = [];
    teams.forEach(function (t) {
      const own = t.filter(function (p) { return kept.indexOf(p.key) !== -1; });
      if (own.length) own.forEach(function (p) { leads.push(p.key); }); else leads.push(t[0].key);
    });
    return { teams: teams.map(keys), subs: keys(roster.subs), out: keys(roster.out), carts: keys(carts), leads: leads };
  }

  function topThree(list) { return list.slice().sort(byPowerDesc).slice(0, 3); }
  function decidePlan(s, li, ourPower) {
    const opp = s.opp[li] || 0;
    const info = opp ? 'Opponent power ' + fmt(opp) + ' vs ours ' + fmt(ourPower) + ' (' + (ourPower > 0 ? Math.round(opp / ourPower * 100) + '%' : 'n/a') + ').' : 'No opponent power entered.';
    if (s.mode === 'A') return { plan: 'A', note: info + ' Plan A chosen by leadership.' };
    if (s.mode === 'B') return { plan: 'B', note: info + ' Plan B chosen by leadership.' };
    if (!opp) return { plan: 'A', note: info + ' Plan A.' };
    const strong = ourPower <= 0 || opp / ourPower * 100 >= s.thresh;
    return { plan: strong ? 'B' : 'A', note: info + ' Plan ' + (strong ? 'B (strong opponent).' : 'A.') };
  }

  /* everything the screens and the plan text need for one legion.
     lg = { teams, subs, out, carts, leads, bld:{A:{i:[names]},B:{...}}, notes }, byKey = map key -> player, li = 0 or 1 */
  function analyse(lg, byKey, s, li) {
    const get = function (k) { return byKey[k]; }, ok = function (p) { return !!p; };
    const teams = (lg.teams || []).map(function (keys, i) { return { idx: i, key: 't' + (i + 1), title: 'Team ' + (i + 1), members: keys.map(get).filter(ok) }; });
    const playing = [].concat.apply([], teams.map(function (t) { return t.members; }));
    const ourPower = playing.reduce(function (a, p) { return a + (p.power || 0); }, 0);
    const decision = decidePlan(s, li, ourPower), isB = decision.plan === 'B', list = isB ? BUILD_B : BUILD_A;
    const leadSet = {}; (lg.leads || []).forEach(function (k) { leadSet[k] = true; });
    const owners = {}; list.forEach(function (b) { owners[b] = []; });
    const warn = [], totals = [];
    teams.forEach(function (t) {
      t.leads = t.members.filter(function (p) { return leadSet[p.key]; });
      t.total = t.members.reduce(function (a, p) { return a + (p.power || 0); }, 0); totals.push(t.total);
      t.blds = (((lg.bld || {})[decision.plan] || {})[t.idx] || []).filter(function (b) { return list.indexOf(b) !== -1 && !(isB && b === 'Swordshrine'); });
      t.blds.forEach(function (b) { owners[b].push(t.title); });
      if (!t.leads.length) warn.push(t.title + ' has no rally lead selected.');
      if (!t.blds.length) warn.push(t.title + ' has no building selected for Plan ' + decision.plan + '.');
    });
    const trio = isB ? topThree(playing) : [];
    if (isB && trio.length) owners['Swordshrine'].push('the final rally');
    list.forEach(function (b) {
      if (!owners[b].length) warn.push(b + ' is not assigned to any team in Plan ' + decision.plan + '.');
      else if (owners[b].length > 1) warn.push(b + ' is assigned to ' + owners[b].join(' and ') + ' in Plan ' + decision.plan + '.');
    });
    const noPower = playing.filter(function (p) { return !(p.power > 0); }).map(function (p) { return p.name; });
    if (noPower.length) warn.push('Power missing for: ' + noPower.join(', ') + '.');
    if (totals.length > 1) { const mx = Math.max.apply(null, totals), mn = Math.min.apply(null, totals); if (mn > 0 && (mx - mn) / mx > 0.1) warn.push('Team power differs by ' + Math.round((mx - mn) / mx * 100) + '% between the strongest and weakest team.'); }
    if (playing.length > s.active) warn.push('More than ' + s.active + ' active players (' + playing.length + ').');
    return { plan: decision.plan, note: decision.note, isB: isB, teams: teams, playing: playing, ourPower: ourPower, trio: trio, warn: warn,
             carts: (lg.carts || []).map(get).filter(ok), subs: (lg.subs || []).map(get).filter(ok), out: (lg.out || []).map(get).filter(ok) };
  }

  function join(a) { return a.length ? a.join(', ') : 'none'; }
  /* plain text of the plan of one legion, to copy into the game chat */
  function planText(an, s, head) {
    const names = function (l) { return l.map(function (p) { return p.name; }); }, L = [head + ' - PLAN ' + an.plan, an.note];
    const regular = BUILD_A.filter(function (b) { return TOP.indexOf(b) === -1; });
    if (an.isB) L.push('Event clock counts down from 60:00. Minute ' + s.regMin + ': ' + regular.join(', ') + ' open. Focus on them for the whole event. Swordshrine only in the last ' + s.bMin + ' minutes, by the 3 strongest players together. Hall of Reformation and Mercenary Camp are not targeted.');
    else L.push('Event clock counts down from 60:00. Minute ' + s.regMin + ': ' + regular.join(', ') + ' open. Minute ' + s.topMin + ': ' + TOP.join(', ') + ' open.');
    L.push('Each team is responsible for the FIRST capture of its own buildings.');
    an.teams.forEach(function (t) { L.push(t.title + ' (' + t.members.length + '). Rally lead: ' + join(names(t.leads)) + '. First capture: ' + (t.blds.length ? t.blds.join(', ') : 'no building selected') + '. Players: ' + names(t.members).join(', ') + '.'); });
    if (an.isB && an.trio.length) L.push('SWORDSHRINE FINAL RALLY: ' + names(an.trio).join(', ') + ' (the 3 strongest players) stay with their team, then in the last ' + s.bMin + ' minutes go together and rally Swordshrine for the final capture. Rally lead: ' + an.trio[0].name + '.');
    if (an.carts.length) L.push('Cart team (' + an.carts.length + ', most teleports). Collect the point carts that appear when a building is captured. Players: ' + names(an.carts).join(', ') + '.');
    if (an.subs.length) L.push('Substitutes (' + an.subs.length + '): ' + names(an.subs).join(', ') + '.');
    return L.join('\n');
  }

  /* what players may see: names, teams, leads, buildings, carts, subs, final rally and notes. NEVER power, teleports or opponent power. */
  function snapshot(legions, s, evName, publishedAt) {
    const out = { published: publishedAt, event: evName, times: { reg: s.regMin, top: s.topMin, b: s.bMin }, wait: s.wait, legions: [] };
    legions.forEach(function (L) {
      if (!L.show) return;
      const an = analyse(L.lg, L.byKey, s, L.i - 1);
      const plans = { A: {}, B: {} };
      an.teams.forEach(function (t) {
        ['A', 'B'].forEach(function (p) { const list = p === 'A' ? BUILD_A : BUILD_B; plans[p][t.key] = (((L.lg.bld || {})[p] || {})[t.idx] || []).filter(function (b) { return list.indexOf(b) !== -1 && !(p === 'B' && b === 'Swordshrine'); }); });
      });
      const notes = {};
      ['A', 'B'].forEach(function (p) { const n = ((L.lg.notes || {})[p]) || {}; notes[p] = { g: String(n.g || '').slice(0, NOTE_MAX) }; an.teams.forEach(function (t) { notes[p][t.key] = String(n[t.idx] || '').slice(0, NOTE_MAX); }); });
      out.legions.push({
        i: L.i, name: 'Legion ' + L.i, type: L.type, hour: L.hour, plan: an.plan,
        groups: an.teams.map(function (t) { return { key: t.key, title: t.title, members: t.members.map(function (p) { return { n: p.name, lead: t.leads.indexOf(p) !== -1 }; }) }; }),
        plans: plans, notes: notes, finalRally: an.trio.map(function (p) { return p.name; }), carts: an.carts.map(function (p) { return p.name; }), subs: an.subs.map(function (p) { return p.name; })
      });
    });
    return out;
  }
  return { BUILD_A: BUILD_A, BUILD_B: BUILD_B, TOP: TOP, OFF: OFF, NOTE_MAX: NOTE_MAX, DEFAULTS: DEFAULTS, parsePower: parsePower, fmt: fmt, settingsOf: settingsOf, balance: balance, selectRoster: selectRoster,
           build: build, decidePlan: decidePlan, analyse: analyse, planText: planText, snapshot: snapshot, topThree: topThree };
})();
if (typeof module !== 'undefined') module.exports = SWP;
