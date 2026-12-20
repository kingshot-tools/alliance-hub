/* bear.js - the private Bear Hunt log on the profile page. Only the player who wrote a hunt can read it (the database has no rule for anybody else). */
const BH = { rows: [], mode: 'total', heroKey: '', pick: null, open: null, c: null };
function bhFmt(n) { n = Number(n) || 0; if (n >= 1e9) return (n / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B'; if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M'; if (n >= 1e3) return (n / 1e3).toFixed(0) + 'K'; return String(Math.round(n)); }
function bhParse(v) {
  v = String(v == null ? '' : v).trim().toLowerCase().replace(/[\s,_']/g, ''); if (!v) return null;
  const m = v.match(/^(\d+(?:\.\d+)?)([kmb]?)$/); if (!m) return null; const x = Number(m[1]) * ({ '': 1, k: 1e3, m: 1e6, b: 1e9 }[m[2]]);
  return isFinite(x) && x >= 0 && x <= 9e12 ? Math.round(x) : null;
}
function bhHeroList(s) { return String(s || '').split(',').map(function (x) { return x.trim().slice(0, 24); }).filter(Boolean).slice(0, 5); }
function bhSetKey(h) { return (h.heroes || []).map(function (x) { return x.toLowerCase(); }).sort().join('|'); }
function bhDay(d) { const x = new Date(d + 'T00:00:00Z'); return x.toLocaleDateString(document.documentElement.lang || undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }); }
function bhAvg(a) { return a.length ? a.reduce(function (s, x) { return s + x; }, 0) / a.length : 0; }
/* the numbers behind the cards; pure, so it can be tested */
function bhStats(rows) {
  const n = rows.length, tot = rows.map(function (r) { return Number(r.total); });
  const out = { n: n, best: n ? Math.max.apply(null, tot) : 0, bestIdx: n ? tot.indexOf(Math.max.apply(null, tot)) : -1, verdict: null, since: null, partner: null, sets: [], trend: null, avg3: null };
  if (n >= 2) out.since = tot[0] ? (tot[n - 1] - tot[0]) / tot[0] * 100 : null;
  if (n >= 3) {
    const k = Math.min(3, Math.floor(n / 2)), f = bhAvg(tot.slice(0, k)), l = bhAvg(tot.slice(-k)); out.avg3 = bhAvg(tot.slice(-3)); const ch = f ? (l - f) / f * 100 : 0;
    out.verdict = ch > 5 ? 'up' : ch < -5 ? 'down' : 'same'; out.verdictPct = ch;
    const mx = (n - 1) / 2, my = bhAvg(tot); let sxy = 0, sxx = 0; tot.forEach(function (y, i) { sxy += (i - mx) * (y - my); sxx += (i - mx) * (i - mx); }); const b = sxx ? sxy / sxx : 0; out.trend = [my + b * (0 - mx), my + b * (n - 1 - mx)];
  }
  const sets = {}; rows.forEach(function (r) { const k = bhSetKey(r); if (!k) return; (sets[k] = sets[k] || { names: r.heroes, vals: [] }).vals.push(Number(r.total)); });
  out.sets = Object.keys(sets).map(function (k) { return { key: k, names: sets[k].names, n: sets[k].vals.length, avg: bhAvg(sets[k].vals) }; }).sort(function (a, b) { return b.avg - a.avg; });
  const pj = {}; rows.forEach(function (r) { (r.rallies || []).forEach(function (x) { String(x.j || '').split(',').forEach(function (nm) { nm = nm.trim(); if (!nm) return; const k = nm.toLowerCase(); (pj[k] = pj[k] || { name: nm, v: [] }).v.push(Number(x.r) || 0); }); }); });
  const ps = Object.keys(pj).filter(function (k) { return pj[k].v.length >= 2; }).map(function (k) { return { name: pj[k].name, avg: bhAvg(pj[k].v) }; }).sort(function (a, b) { return b.avg - a.avg; }); out.partner = ps[0] ? ps[0].name : null;
  return out;
}
function bhLoad(community) {
  return API.get('/bear_hunts?select=id,hunt_on,total,heroes,note,rallies&community_id=eq.' + community + '&order=hunt_on.asc,created_at.asc&limit=500').then(function (r) { BH.rows = r || []; });
}
function bhMount(host, community, onChange) {
  BH.c = community; BH.host = host; BH.onChange = onChange || function () {}; bhLoad(community).then(function () { bhDraw(); }).catch(function () { host.textContent = ''; });
}
function bhDraw() {
  const host = BH.host; host.textContent = ''; const rows = BH.rows, S = bhStats(rows);
  const c = el('div', 'card bhcard'); host.appendChild(c);
  const hd = el('div', 'bhhead'); c.appendChild(hd); hd.appendChild(el('h2', 'sub', '🐻 ' + t('bhTitle')));
  const add = el('button', 'btn small', t('bhAdd')); add.type = 'button'; add.addEventListener('click', function () { bhForm(null); }); hd.appendChild(add);
  c.appendChild(el('p', 'muted', t('bhPrivate')));
  if (!rows.length) { c.appendChild(el('p', '', t('bhNone'))); return; }
  const last = rows[rows.length - 1], prev = rows[rows.length - 2];
  const st = el('div', 'bhstats'); c.appendChild(st);
  function box(v, l) { const b = el('div', 'bhbox'); b.appendChild(el('b', '', v)); b.appendChild(el('span', '', l)); st.appendChild(b); }
  box(bhFmt(S.best), t('bhBest')); box(String(S.n), t('bhLogged'));
  box(S.since == null ? '–' : (S.since >= 0 ? '+' : '') + Math.round(S.since) + '%', t('bhSince')); box(S.partner || '–', t('bhPartner'));
  bhChart(host, rows);
  // heroes that worked
  if (S.sets.length) {
    const wc = el('div', 'card'); host.appendChild(wc); wc.appendChild(el('h2', 'sub', t('bhWorked')));
    const tb = document.createElement('table'); tb.className = 'bhtbl'; wc.appendChild(tb);
    const h = document.createElement('tr'); [t('bhHeroes'), t('bhAvg'), t('bhHunts')].forEach(function (x) { const th = document.createElement('th'); th.textContent = x; h.appendChild(th); }); tb.appendChild(h);
    S.sets.slice(0, 5).forEach(function (x, i) { const r = document.createElement('tr'); [x.names.join(', '), bhFmt(x.avg), String(x.n)].forEach(function (v, k) { const td = document.createElement('td'); td.textContent = v; if (k === 1 && i === 0) td.className = 'bhgood'; r.appendChild(td); }); tb.appendChild(r); });
  }
  // past hunts
  const pc = el('div', 'card'); host.appendChild(pc); pc.appendChild(el('h2', 'sub', t('bhPast')));
  rows.slice().reverse().forEach(function (r) {
    const row = el('div', 'bhrow'); pc.appendChild(row); const open = BH.open === r.id;
    const b = el('button', 'bhline'); b.type = 'button'; b.setAttribute('aria-expanded', String(open)); row.appendChild(b);
    b.appendChild(el('span', 'bhd', bhDay(r.hunt_on))); const mid = el('span', 'bhm', (r.heroes || []).join(', ') + ((r.rallies || []).length ? ' · ' + r.rallies.length + ' ' + t('bhRalliesN') : '')); b.appendChild(mid);
    const v = el('b', 'bhv', bhFmt(r.total)); if (Number(r.total) === S.best) v.appendChild(el('span', 'bhstar', ' ★')); b.appendChild(v);
    b.addEventListener('click', function () { BH.open = open ? null : r.id; bhDraw(); });
    if (open) bhDetail(row, r, true);
  });
  pc.appendChild(el('p', 'muted', t('bhTapHunt')));
}
function bhDetail(parent, r, withActions) {
  const d = el('div', 'bhdet'); parent.appendChild(d);
  if (r.note) d.appendChild(el('p', '', r.note));
  (r.rallies || []).forEach(function (x, i) { const p = el('p', 'bhrl'); p.appendChild(el('b', '', t('bhRally') + ' ' + (i + 1) + ': ' + bhFmt(x.r))); if (x.j) p.appendChild(document.createTextNode(' · ' + x.j)); d.appendChild(p); });
  if (withActions) {
    const bt = el('div', 'btnrow'); d.appendChild(bt);
    const e = el('button', 'btn small', t('bhEdit')); e.type = 'button'; e.addEventListener('click', function () { bhForm(r); }); bt.appendChild(e);
    const x = el('button', 'btn small danger', t('bhDelete')); x.type = 'button'; x.addEventListener('click', function () { uiConfirm(t('bhDelAsk'), function () { API.del('/bear_hunts?id=eq.' + r.id).then(function () { BH.open = null; return bhLoad(BH.c); }).then(function () { bhDraw(); BH.onChange(); }); }, { danger: true, ok: t('bhDelete'), cancel: t('bhCancel') }); }); bt.appendChild(x);
  }
}
function bhChart(host, all) {
  const c = el('div', 'card bhchart'); host.appendChild(c); c.appendChild(el('h2', 'sub', '🐻 ' + t('bhImproving')));
  // chips: only hunts with the same heroes
  const sets = {}; all.forEach(function (r) { const k = bhSetKey(r); if (k) sets[k] = (r.heroes || []).join(', '); });
  const keys = Object.keys(sets); let rows = all;
  if (keys.length > 1) {
    const ch = el('div', 'chips'); c.appendChild(ch);
    [['', t('bhAllHeroes')]].concat(keys.map(function (k) { return [k, sets[k]]; })).forEach(function (x) { const b = el('button', 'chipbtn', x[1]); b.type = 'button'; b.setAttribute('aria-pressed', String(BH.heroKey === x[0])); b.addEventListener('click', function () { BH.heroKey = x[0]; BH.pick = null; bhDraw(); }); ch.appendChild(b); });
    if (BH.heroKey) rows = all.filter(function (r) { return bhSetKey(r) === BH.heroKey; });
  } else BH.heroKey = '';
  if (!rows.length) rows = all;
  const S = bhStats(rows);
  if (S.verdict) {
    const v = el('div', 'bhverdict ' + S.verdict); c.appendChild(v); v.appendChild(el('b', '', (S.verdict === 'up' ? '▲ ' : S.verdict === 'down' ? '▼ ' : '● ') + t(S.verdict === 'up' ? 'bhUp' : S.verdict === 'down' ? 'bhDown' : 'bhSame') + ' (' + (S.verdictPct >= 0 ? '+' : '') + Math.round(S.verdictPct) + '%)')); v.appendChild(el('span', '', t('bhVerdictNote')));
  } else c.appendChild(el('p', 'muted', t('bhNeed3')));
  const sw = el('div', 'seg'); c.appendChild(sw);
  [['total', t('bhTotal')], ['rally', t('bhByRally')]].forEach(function (x) { const b = el('button', BH.mode === x[0] ? 'on' : '', x[1]); b.type = 'button'; b.setAttribute('aria-pressed', String(BH.mode === x[0])); b.addEventListener('click', function () { BH.mode = x[0]; bhDraw(); }); sw.appendChild(b); });
  const shown = rows.slice(-16), off = rows.length - shown.length, W = 640, H = 250, pl = 12, pr = 12, pt = 26, pb = 30, iw = W - pl - pr, ih = H - pt - pb;
  const mx = Math.max.apply(null, shown.map(function (r) { return Number(r.total); }).concat([1])) * 1.08, bw = Math.min(46, iw / shown.length * 0.62), step = iw / shown.length;
  const Y = function (v) { return pt + ih - v / mx * ih; }, X = function (i) { return pl + step * i + step / 2; };
  const colors = ['#4cc9f0', '#7bd88f', '#e9b44c', '#c792ea', '#ff8a3d', '#9fb0c6'];
  let s = '<line x1="' + pl + '" y1="' + (pt + ih) + '" x2="' + (W - pr) + '" y2="' + (pt + ih) + '" stroke="#2b3a50" stroke-width="2"/>';
  shown.forEach(function (r, i) {
    const x = X(i) - bw / 2, tot = Number(r.total), best = tot === S.best && rows.indexOf(r) === S.bestIdx, sel = BH.pick === r.id;
    if (BH.mode === 'rally' && (r.rallies || []).length) {
      let acc = 0; r.rallies.forEach(function (q, k) { const v = Number(q.r) || 0; s += '<rect x="' + x + '" y="' + Y(acc + v) + '" width="' + bw + '" height="' + Math.max(0, Y(acc) - Y(acc + v)) + '" fill="' + colors[k % 5] + '" stroke="#16202f" stroke-width="1"/>'; acc += v; });
      if (tot > acc) s += '<rect x="' + x + '" y="' + Y(tot) + '" width="' + bw + '" height="' + (Y(acc) - Y(tot)) + '" fill="' + colors[5] + '" opacity=".5"/>';
    } else s += '<rect x="' + x + '" y="' + Y(tot) + '" width="' + bw + '" height="' + (pt + ih - Y(tot)) + '" rx="5" fill="' + (best ? '#d99a1f' : '#4cc9f0') + '"' + (sel ? ' stroke="#fff" stroke-width="3"' : '') + '/>';
    if (sel && BH.mode === 'rally') s += '<rect x="' + (x - 2) + '" y="' + (Y(tot) - 2) + '" width="' + (bw + 4) + '" height="' + (pt + ih - Y(tot) + 2) + '" fill="none" stroke="#fff" stroke-width="2.5" rx="4"/>';
    if (shown.length <= 9) s += '<text x="' + X(i) + '" y="' + (Y(tot) - 7) + '" text-anchor="middle" font-size="13" font-weight="800" fill="#e9eef6">' + bhFmt(tot) + (best ? ' ★' : '') + '</text>';
    s += '<text x="' + X(i) + '" y="' + (H - 9) + '" text-anchor="middle" font-size="12" fill="#9fb0c6">' + bhDay(r.hunt_on).replace(/&/g, '') + '</text>';
    s += '<rect data-i="' + i + '" x="' + (X(i) - step / 2) + '" y="0" width="' + step + '" height="' + H + '" fill="transparent" style="cursor:pointer"/>';
  });
  if (S.avg3 != null && !off) s += '<line x1="' + pl + '" y1="' + Y(S.avg3) + '" x2="' + (W - pr) + '" y2="' + Y(S.avg3) + '" stroke="#3ddc97" stroke-width="3" stroke-linecap="round"/>';
  if (S.trend && !off) s += '<line x1="' + X(0) + '" y1="' + Y(S.trend[0]) + '" x2="' + X(shown.length - 1) + '" y2="' + Y(S.trend[1]) + '" stroke="#ff6b6b" stroke-width="3" stroke-dasharray="8 7" stroke-linecap="round"/>';
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.setAttribute('class', 'bhsvg'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', t('bhImproving')); svg.innerHTML = s; c.appendChild(svg);
  svg.addEventListener('click', function (e) { const i = e.target.getAttribute && e.target.getAttribute('data-i'); if (i == null) return; const r = shown[Number(i)]; BH.pick = BH.pick === r.id ? null : r.id; bhDraw(); });
  if (S.avg3 != null || S.trend) { const lg = el('div', 'fdmleg'); [['#3ddc97', t('bhAvg3')], ['#ff6b6b', t('bhTrend')]].forEach(function (x) { const sp = el('span', ''); const d = el('i', 'fdmdot'); d.style.background = x[0]; sp.appendChild(d); sp.appendChild(document.createTextNode(x[1])); lg.appendChild(sp); }); c.appendChild(lg); }
  const dt = el('div', 'bhpick'); c.appendChild(dt);
  const pr_ = shown.filter(function (r) { return r.id === BH.pick; })[0];
  if (!pr_) dt.appendChild(el('p', 'muted', t('bhTap')));
  else { dt.appendChild(el('b', '', bhDay(pr_.hunt_on) + ': ' + bhFmt(pr_.total) + (pr_.heroes.length ? ' · ' + pr_.heroes.join(', ') : ''))); bhDetail(dt, pr_, false); }
  // four boxes
  const last = rows[rows.length - 1], prev = rows[rows.length - 2], bx = el('div', 'bhstats'); c.appendChild(bx);
  function box(v, l) { const b = el('div', 'bhbox'); b.appendChild(el('b', '', v)); b.appendChild(el('span', '', l)); bx.appendChild(b); }
  box(bhFmt(S.best), t('bhBest')); box(bhFmt(last.total), t('bhLatest'));
  box(prev ? ((Number(last.total) >= Number(prev.total) ? '+' : '') + (Number(prev.total) ? Math.round((Number(last.total) - Number(prev.total)) / Number(prev.total) * 100) : 0) + '%') : '–', t('bhChange')); box(String(rows.length), t('bhCompared'));
}
function bhForm(r) {
  const ov = el('div', 'dlg-ov'), d = el('div', 'dlg wide bhform'); d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); ov.appendChild(d);
  d.appendChild(el('h2', '', r ? t('bhEdit') : t('bhAdd')));
  function field(label, input, hint) { const l = el('label', 'lbl', label); l.appendChild(input); d.appendChild(l); if (hint) d.appendChild(el('p', 'muted small', hint)); return input; }
  const today = new Date().toISOString().slice(0, 10);
  const di = field(t('bhDate'), Object.assign(document.createElement('input'), { type: 'date', value: r ? r.hunt_on : today, max: today, min: '2024-01-01' }));
  const ti = field(t('bhFinal'), Object.assign(document.createElement('input'), { type: 'text', inputMode: 'text', value: r ? String(r.total) : '', placeholder: '12.4M' }));
  const hi = field(t('bhHeroesUsed'), Object.assign(document.createElement('input'), { type: 'text', maxLength: 140, value: r ? (r.heroes || []).join(', ') : '' }), t('bhHeroesHint'));
  const ni = field(t('bhNote'), Object.assign(document.createElement('input'), { type: 'text', maxLength: 200, value: r && r.note ? r.note : '' }));
  d.appendChild(el('h3', '', t('bhRallies'))); const rl = el('div', 'bhrallies'); d.appendChild(rl); const rr = [];
  function addR(x) {
    const row = el('div', 'bhrr'); rl.appendChild(row); const n = rr.length + 1;
    const a = Object.assign(document.createElement('input'), { type: 'text', value: x ? String(x.r) : '', placeholder: t('bhResult') }); a.setAttribute('aria-label', t('bhRally') + ' ' + n + ' ' + t('bhResult'));
    const b = Object.assign(document.createElement('input'), { type: 'text', maxLength: 120, value: x && x.j ? x.j : '', placeholder: t('bhJoinedHint') }); b.setAttribute('aria-label', t('bhRally') + ' ' + n + ' ' + t('bhJoined'));
    row.appendChild(el('b', '', String(n))); row.appendChild(a); row.appendChild(b); rr.push([a, b]);
  }
  ((r && r.rallies) || []).forEach(addR);
  const ar = el('button', 'btn small', t('bhAddRally')); ar.type = 'button'; ar.addEventListener('click', function () { if (rr.length < 12) addR(null); }); d.appendChild(ar);
  const err = el('p', 'msg err'); err.hidden = true; err.setAttribute('role', 'alert'); d.appendChild(err);
  const row = el('div', 'btnrow'); d.appendChild(row);
  const no = el('button', 'btn small', t('bhCancel')); no.type = 'button'; const ok = el('button', 'btn dlg-ok', t('bhSave')); ok.type = 'button'; row.appendChild(no); row.appendChild(ok);
  function close() { if (ov.parentNode) ov.parentNode.removeChild(ov); }
  no.addEventListener('click', close); ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
  ok.addEventListener('click', function () {
    const rallies = []; for (let i = 0; i < rr.length; i++) { const v = bhParse(rr[i][0].value); if (rr[i][0].value.trim() && v == null) { err.textContent = t('bhBad'); err.hidden = false; return; } if (v != null) rallies.push({ r: v, j: rr[i][1].value.trim().slice(0, 120) }); }
    let total = bhParse(ti.value); if (total == null && rallies.length) total = rallies.reduce(function (s, x) { return s + x.r; }, 0);
    if (!di.value || di.value > today || total == null) { err.textContent = t('bhBad'); err.hidden = false; return; }
    const body = { hunt_on: di.value, total: total, heroes: bhHeroList(hi.value), note: ni.value.trim().slice(0, 200) || null, rallies: rallies };
    ok.disabled = true;
    (r ? API.patch('/bear_hunts?id=eq.' + r.id, body) : API.request('POST', '/bear_hunts', Object.assign({ community_id: BH.c }, body), { Prefer: 'return=minimal' }))
      .then(function () { close(); BH.open = null; return bhLoad(BH.c); }).then(function () { bhDraw(); BH.onChange(); })
      .catch(function (e) { ok.disabled = false; err.textContent = (e && e.message) || t('bhBad'); err.hidden = false; });
  });
  document.body.appendChild(ov); di.focus();
}
