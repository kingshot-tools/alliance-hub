/* schedule.js - Schedule for players: the events of ONE alliance, this week and next, as a list or a week grid, in UTC or in the player's own time. */
let SC = { tz: 'utc', view: null, week: 0, off: {} };
let PAGE_LEAVE = null;
const SC_DAYS_BASE = '2024-01-01';             // a Monday

function scLocale() { return LANG === 'ar' ? 'ar-u-nu-latn' : (LANG === 'th' ? 'th-u-ca-gregory' : LANG); }
function scDate(iso, opts) { opts.timeZone = 'UTC'; try { return new Date(SCR.parse(iso)).toLocaleDateString(scLocale(), opts); } catch (e) { return iso; } }
function scDayName(i, style) { return scDate(SCR.addDays(SC_DAYS_BASE, i), { weekday: style }); }
function scTime(ms, tz) {
  if (tz === 'utc') return new Date(ms).toISOString().slice(11, 16);
  try { return new Date(ms).toLocaleTimeString(scLocale(), { hour: '2-digit', minute: '2-digit' }); } catch (e) { return new Date(ms).toISOString().slice(11, 16); }
}
function scLocalDate(ms) { const d = new Date(ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function scCountdown(ms) {
  let s = Math.max(0, Math.floor(ms / 1000)); const d = Math.floor(s / 86400); s -= d * 86400;
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60, p = function (n) { return (n < 10 ? '0' : '') + n; };
  return (d ? d + 'd ' : '') + p(h) + ':' + p(m) + ':' + p(x);
}

function renderSchedule(server, tag) {
  const app = document.getElementById('app'); app.textContent = '';
  const box = el('div'); app.appendChild(box); box.appendChild(el('p', 'muted', t('loading')));
  DB.communityByNumber(server).then(function (c) {
    if (!c) throw new Error('nosrv');
    return Promise.all([DB.alliances(c.id), API.rpc('sc_visible', { p_community: c.id }).catch(function () { return null; })]).then(function (r) { return { c: c, al: r[0].filter(function (a) { return !(r[1] && r[1].length) || r[1].indexOf(a.id) !== -1; }) }; });
  }).then(function (x) {
    let a = null;
    if (tag) a = x.al.filter(function (y) { return y.tag.toLowerCase() === tag.toLowerCase(); })[0];
    else if (x.al.length === 1) a = x.al[0];
    if (!a) {                                         // the person picks the alliance once (the menu links straight to one)
      box.textContent = ''; box.appendChild(el('h1', '', t('navSchedule'))); box.appendChild(el('p', 'muted', t('scChoose')));
      const row = el('div', 'chips'); x.al.forEach(function (y) { const l = el('a', 'chipbtn', y.tag); l.href = '#/' + server + '/schedule/' + encodeURIComponent(y.tag); row.appendChild(l); }); box.appendChild(row);
      return;
    }
    SC.server = server; SC.ally = a;
    return Promise.all([API.get('/sc_types?select=id,name,color,sort&alliance_id=eq.' + encodeURIComponent(a.id) + '&order=sort,created_at'),
                        API.get('/sc_events?select=id,title,descr,time_utc,type_id,days,repeat_every,start_date,until_date,skip_dates&alliance_id=eq.' + encodeURIComponent(a.id))]).then(function (y) {
      SC.types = y[0]; SC.events = y[1]; if (!SC.view) SC.view = window.innerWidth < 760 ? 'list' : 'grid';
      drawSchedule();
    });
  }).catch(function (e) { box.textContent = ''; box.appendChild(e.message === 'nosrv' ? el('p', 'msg err', t('srvNotFound')) : loadFail(e)); });
}
function scTypeOf(ev) { return SC.types.filter(function (x) { return x.id === ev.type_id; })[0] || null; }
function scColor(ev) { const ty = scTypeOf(ev); return 'var(--pal-' + (ty ? ty.color : 'grey') + ')'; }
function scSeg(opts, cur, fn) {
  const s = el('div', 'seg'); s.setAttribute('role', 'tablist');
  opts.forEach(function (o) { const b = el('button', o[0] === cur ? 'on' : '', o[1]); b.type = 'button'; b.setAttribute('aria-pressed', String(o[0] === cur)); b.addEventListener('click', function () { fn(o[0]); }); s.appendChild(b); });
  return s;
}
function scHidden(ev) { return ev.type_id && SC.off[ev.type_id]; }

function drawSchedule() {
  if (PAGE_LEAVE) PAGE_LEAVE();
  const app = document.getElementById('app'); app.textContent = ''; app.classList.add('wide');
  const h1 = el('h1', 'withcrest', ''); h1.appendChild(crestEl(SC.ally.crest, SC.ally.tag)); h1.appendChild(el('span', '', t('navSchedule') + ' · ' + SC.ally.tag)); app.appendChild(h1);
  const bar = el('div', 'row'); app.appendChild(bar);
  bar.appendChild(scSeg([['utc', t('scUtc')], ['loc', t('scMine')]], SC.tz, function (v) { SC.tz = v; drawSchedule(); }));
  bar.appendChild(scSeg([['list', t('scList')], ['grid', t('scWeekView')]], SC.view, function (v) { SC.view = v; drawSchedule(); }));
  bar.appendChild(scSeg([[0, t('thisWeek')], [1, t('nextWeek')]], SC.week, function (v) { SC.week = v; drawSchedule(); }));
  if (SC.types.length > 1) {
    const cr = el('div', 'row');
    SC.types.forEach(function (ty) {
      const b = el('button', 'chip' + (SC.off[ty.id] ? '' : ' on'), ty.name); b.type = 'button'; b.style.setProperty('--cc', 'var(--pal-' + ty.color + ')');
      b.prepend(el('span', 'dot'));
      b.addEventListener('click', function () { SC.off[ty.id] = !SC.off[ty.id]; drawSchedule(); }); cr.appendChild(b);
    });
    app.appendChild(cr);
  }
  if (!SC.events.length) { app.appendChild(el('p', 'muted', t('scEmpty'))); return; }

  // next up
  const nb = el('div'); app.appendChild(nb);
  const nx = SCR.nextUp(SC.events, Date.now(), function (o) { return !scHidden(o.ev); });
  if (nx) {
    const c = el('div', 'next'); c.style.setProperty('--cc', scColor(nx.ev));
    const l = el('div'); l.appendChild(el('div', 'muted', t('scNextUp'))); l.appendChild(el('b', '', nx.ev.title));
    l.appendChild(el('div', '', scDate(nx.date, { weekday: 'short', day: 'numeric', month: 'short' }) + ' · ' + scTime(nx.at, SC.tz) + (SC.tz === 'utc' ? ' UTC' : '')));
    const r = el('div', 'nxr'); r.appendChild(el('div', 'muted', t('scIn'))); const cd = el('b', 'big', scCountdown(nx.at - Date.now())); r.appendChild(cd);
    c.appendChild(l); c.appendChild(r); nb.appendChild(c); scOpenable(c, nx);
    const tm = setInterval(function () { const left = nx.at - Date.now(); if (left <= 0) { drawSchedule(); return; } cd.textContent = scCountdown(left); }, 1000);
    PAGE_LEAVE = function () { clearInterval(tm); PAGE_LEAVE = null; };
  }

  // the week
  const mon = SCR.addDays(SCR.mondayOf(new Date().toISOString().slice(0, 10)), 7 * SC.week);
  let occ = SCR.week(SC.events, mon).filter(function (o) { return !scHidden(o.ev); });
  const keys = []; for (let i = 0; i < 7; i++) keys.push(SCR.addDays(mon, i));
  if (SC.tz === 'loc') {                                // regroup by the player's local day: look at the weeks around too
    occ = [].concat(SCR.week(SC.events, SCR.addDays(mon, -7)), occ, SCR.week(SC.events, SCR.addDays(mon, 7))).filter(function (o) { return !scHidden(o.ev); });
    const seen = {}; occ = occ.filter(function (o) { const k = o.ev.id + o.date; if (seen[k]) return false; seen[k] = 1; return true; });
    occ.forEach(function (o) { o.shown = scLocalDate(o.at); });
  } else occ.forEach(function (o) { o.shown = o.date; });
  const today = SC.tz === 'utc' ? new Date().toISOString().slice(0, 10) : scLocalDate(Date.now());
  const wrap = el('div', SC.view === 'grid' ? 'sgrid' : 'slist'); app.appendChild(wrap);
  keys.forEach(function (k) {
    const es = occ.filter(function (o) { return o.shown === k; }).sort(function (a, b) { return a.at - b.at; });
    const col = el('div', 'scol' + (k === today ? ' today' : ''));
    const h = el('div', 'dayh'); h.appendChild(el('span', '', scDate(k, { weekday: 'long', day: 'numeric', month: 'short' }))); if (k === today) h.appendChild(el('span', 'td', t('schedToday'))); col.appendChild(h);
    if (!es.length) col.appendChild(el('p', 'muted none', t('schedNothing')));
    es.forEach(function (o) {
      const e = o.ev, c = el('div', 'sev' + (o.at < Date.now() ? ' past' : '')); c.style.setProperty('--cc', scColor(e));
      const tm = el('div', 'tm', scTime(o.at, SC.tz)); tm.appendChild(el('small', '', SC.tz === 'utc' ? 'UTC' : '')); c.appendChild(tm);
      const body = el('div'); body.appendChild(el('div', 'nm', e.title)); if (e.descr) body.appendChild(el('p', 'ds', e.descr));
      const ty = scTypeOf(e); if (ty) body.appendChild(el('span', 'tag', ty.name));
      if (e.repeat_every) body.appendChild(el('span', 'tag', e.repeat_every === 1 ? t('scEveryWeek') : t('scEveryN', { n: e.repeat_every })));
      c.appendChild(body); col.appendChild(c); scOpenable(c, o);
    });
    wrap.appendChild(col);
  });
}

/* tap an event: a window with everything leadership wrote about it */
function scOpenable(node, o) {
  node.classList.add('click'); node.tabIndex = 0; node.setAttribute('role', 'button');
  node.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('a')) return; scDetail(o); });
  node.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); scDetail(o); } });
}
function scLinkify(host, text) {
  String(text || '').split(/(https:\/\/[^\s<>"']+)/g).forEach(function (part, i) {
    if (i % 2 === 1) { const a = document.createElement('a'); a.href = part; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = part; host.appendChild(a); }
    else if (part) host.appendChild(document.createTextNode(part));
  });
}
function scDetail(o) {
  const e = o.ev, ty = scTypeOf(e), prev = document.activeElement;
  const ov = el('div', 'dlg-ov'), d = el('div', 'dlg wide scdetail'); d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-labelledby', 'scd-title'); ov.appendChild(d);
  d.style.setProperty('--cc', scColor(e));
  const h = el('h2', '', e.title); h.id = 'scd-title'; d.appendChild(h);
  const tags = el('div'); d.appendChild(tags);
  if (ty) { const g = el('span', 'tag'); g.appendChild(el('span', 'dot')); g.appendChild(document.createTextNode(ty.name)); g.style.setProperty('--cc', scColor(e)); tags.appendChild(g); }
  if (e.repeat_every) tags.appendChild(el('span', 'tag', e.repeat_every === 1 ? t('scEveryWeek') : t('scEveryN', { n: e.repeat_every })));
  const when = el('div', 'scwhen'); d.appendChild(when);
  when.appendChild(el('div', 'scday', scDate(o.date, { weekday: 'long', day: 'numeric', month: 'long' })));
  const tr = el('div', 'sctimes'); when.appendChild(tr);
  const t1 = el('span'); t1.appendChild(el('b', '', scTime(o.at, 'utc'))); t1.appendChild(document.createTextNode(' UTC')); tr.appendChild(t1);
  const t2 = el('span'); t2.appendChild(el('b', '', scTime(o.at, 'loc'))); t2.appendChild(document.createTextNode(' · ' + t('scMine'))); tr.appendChild(t2);
  const st = el('div', 'scstart'); when.appendChild(st);
  function tick() { const left = o.at - Date.now(); st.textContent = left > 0 ? t('scStartsIn') + ' ' + scCountdown(left) : t('scStarted'); }
  tick(); const tm = setInterval(tick, 1000);
  const body = el('div', 'scdescr'); d.appendChild(body);
  if (e.descr && String(e.descr).trim()) scLinkify(body, e.descr); else { body.classList.add('muted'); body.textContent = t('scNoDescr'); }
  const row = el('div', 'btnrow'); d.appendChild(row); const x = el('button', 'btn small', t('scClose')); x.type = 'button'; row.appendChild(x);
  function close() { clearInterval(tm); document.removeEventListener('keydown', key, true); if (ov.parentNode) ov.parentNode.removeChild(ov); if (prev && prev.focus) prev.focus(); }
  function key(ev) { if (ev.key === 'Escape') { ev.stopPropagation(); close(); } }
  x.addEventListener('click', close); ov.addEventListener('click', function (ev) { if (ev.target === ov) close(); }); document.addEventListener('keydown', key, true);
  document.body.appendChild(ov); x.focus();
}
