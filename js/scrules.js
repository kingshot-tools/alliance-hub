/* scrules.js - the rules of the schedule, as pure functions (also tested in node). Dates are 'YYYY-MM-DD' (UTC), times 'HH:MM' (UTC), day 0 = Monday. */
const SCR = (function () {
  function parse(iso) { const p = String(iso).split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); }
  function fmt(ms) { return new Date(ms).toISOString().slice(0, 10); }
  function addDays(iso, n) { return fmt(parse(iso) + n * 864e5); }
  function mondayOf(iso) { const d = new Date(parse(iso)); return addDays(iso, -((d.getUTCDay() + 6) % 7)); }
  function dayOf(iso) { return (new Date(parse(iso)).getUTCDay() + 6) % 7; }
  function atMs(date, time) { const p = String(time).split(':'); return parse(date) + (+p[0] * 60 + +p[1]) * 60000; }
  function line(ev, date) { return { date: date, day: dayOf(date), time: ev.time_utc, ev: ev, at: atMs(date, ev.time_utc) }; }
  /* the dates of one event inside the week that starts on monday */
  function occurrences(ev, monday) {
    const out = [], skip = ev.skip_dates || [];
    if (!ev.repeat_every) {
      if (ev.start_date >= monday && ev.start_date <= addDays(monday, 6) && skip.indexOf(ev.start_date) === -1) out.push(line(ev, ev.start_date));
      return out;
    }
    const weeks = Math.round((parse(monday) - parse(mondayOf(ev.start_date))) / (7 * 864e5));
    if (weeks < 0 || weeks % ev.repeat_every !== 0) return out;
    (ev.days || []).slice().sort(function (a, b) { return a - b; }).forEach(function (d) {
      const date = addDays(monday, d);
      if (date < ev.start_date || (ev.until_date && date > ev.until_date) || skip.indexOf(date) !== -1) return;
      out.push(line(ev, date));
    });
    return out;
  }
  function week(events, monday) {
    let all = []; events.forEach(function (e) { all = all.concat(occurrences(e, monday)); });
    return all.sort(function (a, b) { return a.at - b.at || String(a.ev.title).localeCompare(String(b.ev.title)); });
  }
  /* the first event after nowMs (looks 9 weeks ahead: enough for "every 4 weeks") */
  function nextUp(events, nowMs, keep) {
    const m0 = mondayOf(fmt(nowMs));
    for (let w = 0; w < 9; w++) {
      const hit = week(events, addDays(m0, 7 * w)).filter(function (o) { return o.at > nowMs && (!keep || keep(o)); })[0];
      if (hit) return hit;
    }
    return null;
  }
  return { parse: parse, fmt: fmt, addDays: addDays, mondayOf: mondayOf, dayOf: dayOf, atMs: atMs, occurrences: occurrences, week: week, nextUp: nextUp };
})();
if (typeof module !== 'undefined') module.exports = SCR;
