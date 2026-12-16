/* kvopp.js - reads the stats of an opponent from the text a screenshot reader found. Pure functions, tested in node.
 * parse(text, stats) -> { name, vals: {stat: "1.2B"}, flags: {stat: "message"}, found }
 * A value is a number with an optional K, M or B. The reader often takes a B for an 8, so "1.248" is flagged for a person to check. */
const KVO = (function () {
  function esc(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function parse(text, stats) {
    text = String(text || '').replace(/[|]/g, ' ').replace(/\r/g, '');
    const lines = text.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
    const name = lines.length ? lines[0].replace(/[^\p{L}\p{N} _.\-']/gu, '').trim().slice(0, 40) : '';
    const flat = text.replace(/\s+/g, ' ');
    const low = flat.toLowerCase();
    const vals = {}, flags = {}; let found = 0;
    stats.forEach(function (s) {
      const re = new RegExp('(?:^|[^A-Za-z])' + esc(s).replace(/\\ /g, '\\s+') + '\\s*[:=]?\\s+([0-9][0-9.,]*\\s?[KMB8]?)(?=\\s|$|[^0-9A-Za-z])', 'gi');
      let m;
      while ((m = re.exec(flat))) {
        const start = m.index + (m[0].toLowerCase().indexOf(s.toLowerCase()));
        // ignore a match that is only the end of a longer stat ("Power" inside "Troop Power")
        const inLonger = stats.some(function (o) {
          if (o === s || o.length <= s.length || !o.toLowerCase().endsWith(s.toLowerCase())) return false;
          const from = start - (o.length - s.length); return from >= 0 && low.substr(from, o.length) === o.toLowerCase();
        });
        if (inLonger) continue;
        let v = m[1].replace(/\s+/g, '').replace(/,/g, '');
        vals[s] = v; found++;
        if (/^\d+\.\d+8$/.test(v)) flags[s] = 'Reads "' + v + '". Is the last 8 really a B?';
        else if (/^\d+8$/.test(v) && v.length > 3) flags[s] = 'Reads "' + v + '". Is the last 8 really a B?';
        break;
      }
    });
    return { name: name, vals: vals, flags: flags, found: found };
  }
  function fix8(v) { return String(v).replace(/8$/, 'B'); }
  return { parse: parse, fix8: fix8 };
})();
if (typeof module !== 'undefined') module.exports = KVO;
