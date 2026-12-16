/* leadschedule.js - Schedule for leadership (English only): week grid, event form, event types with colours, list of repeating events. */
let LS = null;
const LS_COLORS = ['blue', 'orange', 'green', 'purple', 'gold', 'red', 'teal', 'pink', 'grey', 'brown'];
const LS_DEFAULT_TYPES = [['Bear', 'blue'], ['Swordland', 'orange'], ['KvK', 'purple'], ['Flamedragon', 'green'], ['Other', 'grey']];
function lsErr(e) { const m = String((e && e.message) || e || 'error'); return /sc_full/.test(m) ? 'Limit reached (300 events or 20 types).' : /row-level|permission/i.test(m) ? 'You are not leadership of this alliance.' : m.slice(0, 160); }
function lsToday() { return new Date().toISOString().slice(0, 10); }

function renderLeadSchedule(server, tag) {
  const app = document.getElementById('app'); app.textContent = '';
  if (!LS || LS.server !== server) LS = { server: server, aid: null, week: 0, form: null, msg: null };
  leadGate(app, function () {
    app.appendChild(el('p', 'muted', t('loading')));
    DB.communityByNumber(server).then(function (c) {
      if (!c) throw new Error('nosrv'); LS.community = c;
      return DB.alliances(c.id);
    }).then(function (al) {
      return Promise.all(al.map(function (a) { return API.rpc('can_manage', { p_community: LS.community.id, p_alliance: a.id }); })).then(function (ok) {
        LS.allies = al.filter(function (a, i) { return ok[i]; });
        if (!LS.allies.length) throw new Error('This login is not leadership of server ' + server + '.');
        const want = tag && LS.allies.filter(function (a) { return a.tag.toLowerCase() === tag.toLowerCase(); })[0];
        if (want) LS.aid = want.id;
        if (!LS.allies.some(function (a) { return a.id === LS.aid; })) LS.aid = LS.allies[0].id;
        return lsLoad();
      });
    }).then(function () { drawLS(); }).catch(function (e) { app.textContent = ''; app.appendChild(e.message === 'nosrv' ? el('p', 'msg err', t('srvNotFound')) : el('p', 'msg err', e.status === 401 ? 'Please log in again.' : lsErr(e))); });
  });
}
function lsLoad() {
  const q = encodeURIComponent(LS.aid);
  return Promise.all([API.get('/sc_types?select=id,name,color,sort&alliance_id=eq.' + q + '&order=sort,created_at'),
                      API.get('/sc_events?select=id,title,descr,time_utc,type_id,days,repeat_every,start_date,until_date,skip_dates&alliance_id=eq.' + q + '&order=created_at')])
    .then(function (y) { LS.types = y[0]; LS.events = y[1]; });
}
function lsReload(msg) { return lsLoad().then(function () { LS.msg = msg ? { text: msg, kind: 'ok' } : null; drawLS(); }); }
function lsFail(e) { LS.msg = { text: 'Not saved: ' + lsErr(e), kind: 'err' }; drawLS(); }
function lsColor(ev) { const ty = LS.types.filter(function (x) { return x.id === ev.type_id; })[0]; return 'var(--pal-' + (ty ? ty.color : 'grey') + ')'; }
function lsEv(id) { return LS.events.filter(function (e) { return e.id === id; })[0]; }

function drawLS() {
  const app = document.getElementById('app'); app.textContent = ''; app.classList.add('wide');
  app.appendChild(el('h1', '', 'Schedule · server ' + LS.server));
  if (LS.msg) { const m = el('p', 'msg ' + LS.msg.kind, LS.msg.text); m.setAttribute('role', 'status'); app.appendChild(m); }
  if (LS.allies.length > 1) {
    const row = el('div', 'chips'); LS.allies.forEach(function (a) { row.appendChild(swChip(a.tag, a.id === LS.aid, function () { LS.aid = a.id; LS.form = null; LS.msg = null; lsLoad().then(drawLS).catch(lsFail); })); }); app.appendChild(row);
  } else app.appendChild(el('p', 'muted', LS.allies[0].tag));
  app.appendChild(el('p', 'hint', 'Times are UTC. Only leadership of this alliance can change this schedule.'));
  { const al = LS.allies.filter(function (x) { return x.id === LS.aid; })[0], card = el('div', 'card'); app.appendChild(card);
    const lab = el('label', 'chk'); const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = al.share_schedule !== false; lab.appendChild(cb);
    lab.appendChild(document.createTextNode(' Share this schedule with the other alliances of the server')); card.appendChild(lab);
    card.appendChild(el('p', 'hint', cb.checked ? 'The players of the other alliances can see it (they cannot change anything).' : 'Private: only the players and leadership of ' + al.tag + ' can see it.'));
    cb.addEventListener('change', function () {
      cb.disabled = true;
      API.rpc('sc_set_sharing', { p_alliance: al.id, p_share: cb.checked }).then(function (r) { if (!r || !r.ok) throw new Error('You are not leadership of this alliance.'); al.share_schedule = cb.checked; LS.msg = { text: cb.checked ? 'Schedule is shared with the server.' : 'Schedule is now private to ' + al.tag + '.', kind: 'ok' }; drawLS(); })
        .catch(function (e) { cb.checked = !cb.checked; cb.disabled = false; LS.msg = { text: 'Not saved: ' + lsErr(e), kind: 'err' }; drawLS(); });
    });
  }
  const ed = el('div', 'edit' + (LS.form ? '' : ' solo')); app.appendChild(ed);
  const left = el('div'), right = el('div'); ed.appendChild(left); ed.appendChild(right);
  lsGrid(left); lsForm(right);
  lsTypes(app); lsRepeating(app);
  if (LS.focus) { LS.focus = false; const f = right.firstChild; if (f && f.scrollIntoView && window.innerWidth < 900) f.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
}

/* ------------------------------------------------------------------ week grid */
function lsGrid(box) {
  const bar = el('div', 'row'); box.appendChild(bar);
  bar.appendChild(scSeg([[0, 'This week'], [1, 'Next week']], LS.week, function (v) { LS.week = v; drawLS(); }));
  const cp = el('button', 'btn small ghost', 'Copy this week to next week'); cp.type = 'button'; cp.style.marginLeft = 'auto'; bar.appendChild(cp);
  const mon = SCR.addDays(SCR.mondayOf(lsToday()), 7 * LS.week);
  cp.addEventListener('click', function () {
    const once = SCR.week(LS.events, SCR.mondayOf(lsToday())).filter(function (o) { return !o.ev.repeat_every; });
    if (!once.length) { LS.msg = { text: 'Nothing to copy: repeating events already appear every week. Only one-off events of this week are copied.', kind: 'err' }; return drawLS(); }
    uiConfirm('Copy ' + once.length + ' one-off event(s) of this week to next week?', () => { API.request('POST', '/sc_events', once.map(function (o) { const e = o.ev; return { community_id: LS.community.id, alliance_id: LS.aid, title: e.title, descr: e.descr, time_utc: e.time_utc, type_id: e.type_id, days: [], repeat_every: null, start_date: SCR.addDays(o.date, 7), skip_dates: [] }; }))
      .then(function () { return lsReload('Copied ' + once.length + ' event(s).'); }).catch(lsFail); }); });
  const occ = SCR.week(LS.events, mon), today = lsToday();
  const grid = el('div', 'sgrid');
  for (let i = 0; i < 7; i++) {
    const date = SCR.addDays(mon, i), col = el('div', 'scol' + (date === today ? ' today' : ''));
    const h = el('div', 'dayh'); h.appendChild(el('span', '', scDayName(i, 'short') + ' ' + date.slice(5))); col.appendChild(h);
    occ.filter(function (o) { return o.date === date; }).forEach(function (o) {
      const g = el('button', 'g'); g.type = 'button'; g.style.setProperty('--cc', lsColor(o.ev));
      g.appendChild(el('b', '', o.time + (o.ev.repeat_every ? ' ↻' : ''))); g.appendChild(document.createTextNode(o.ev.title));
      g.addEventListener('click', function () { LS.form = lsFormFrom(o.ev, o.date); LS.focus = true; drawLS(); });
      col.appendChild(g);
    });
    const pl = el('button', 'plus', '+'); pl.type = 'button'; pl.setAttribute('aria-label', 'Add an event on ' + date);
    pl.addEventListener('click', function () { LS.form = { id: null, title: '', time: '12:00', typeId: '', days: [i], repeat: '1', start: date, until: '', descr: '', occ: null, scope: 'all' }; LS.focus = true; drawLS(); });
    col.appendChild(pl); grid.appendChild(col);
  }
  box.appendChild(grid);
  box.appendChild(el('p', 'muted', 'Tap an event to edit it, or + to add. ↻ = repeats.'));
}
function lsFormFrom(e, occDate) {
  return { id: e.id, title: e.title, time: e.time_utc, typeId: e.type_id || '', days: e.repeat_every ? e.days.slice() : [SCR.dayOf(e.start_date)], repeat: e.repeat_every ? String(e.repeat_every) : 'once',
           start: e.start_date, until: e.until_date || '', descr: e.descr || '', occ: occDate || null, scope: 'all' };
}

/* ------------------------------------------------------------------ event form */
function lsForm(box) {
  const F = LS.form; if (!F) return;       // no form until a + or an event is tapped: the week gets the whole width
  const c = el('div', 'card'); box.appendChild(c);
  c.appendChild(el('strong', '', F.id ? 'Edit event' : 'New event'));
  const ev = F.id ? lsEv(F.id) : null, rep = ev && ev.repeat_every;
  const title = document.createElement('input'); title.type = 'text'; title.maxLength = 80; title.value = F.title; title.addEventListener('input', function () { F.title = title.value; }); const tw = el('div', 'withemoji'); tw.appendChild(title); tw.appendChild(uiEmoji(title)); lbField(c, 'Title', tw);
  const two = el('div', 'two'); c.appendChild(two);
  const tm = document.createElement('input'); tm.type = 'time'; tm.value = F.time; lbField(two, 'Time (UTC)', tm);
  const loc = el('span', 'muted'); const upd = function () { F.time = tm.value; const p = (tm.value || '00:00').split(':'); loc.textContent = '= ' + new Date(Date.UTC(2026, 0, 1, +p[0], +p[1])).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' on your device'; }; tm.addEventListener('input', upd); upd(); two.lastChild.appendChild(loc);
  const ty = lbSel([['', 'No type (grey)']].concat(LS.types.map(function (x) { return [x.id, x.name]; })), F.typeId); ty.addEventListener('change', function () { F.typeId = ty.value; }); lbField(two, 'Type (sets the colour)', ty);
  const rp = lbSel([['1', 'Every week'], ['2', 'Every 2 weeks'], ['3', 'Every 3 weeks'], ['4', 'Every 4 weeks'], ['once', 'Only once, on a date']], F.repeat); lbField(c, 'Repeat', rp);
  const dw = el('div'), dates = el('div', 'two'); c.appendChild(dw); c.appendChild(dates);
  const days = el('div', 'days');
  for (let i = 0; i < 7; i++) { const l = el('label', F.days.indexOf(i) !== -1 ? 'on' : '', scDayName(i, 'short')); l.addEventListener('click', function (e) { e.preventDefault(); const k = F.days.indexOf(i); if (k === -1) F.days.push(i); else F.days.splice(k, 1); l.classList.toggle('on', k === -1); }); days.appendChild(l); }
  dw.appendChild(el('label', 'lbl', 'Days')); dw.appendChild(days);
  const st = document.createElement('input'); st.type = 'date'; st.value = F.start; st.addEventListener('input', function () { F.start = st.value; });
  const un = document.createElement('input'); un.type = 'date'; un.value = F.until; un.addEventListener('input', function () { F.until = un.value; });
  const stw = lbField(dates, 'Starting from', st), unw = lbField(dates, 'Until (optional)', un);
  const sync = function () { F.repeat = rp.value; dw.hidden = rp.value === 'once'; unw.parentNode.hidden = rp.value === 'once'; stw.previousSibling.textContent = rp.value === 'once' ? 'Date' : 'Starting from'; }; rp.addEventListener('change', sync); sync();
  const ds = document.createElement('textarea'); ds.rows = 2; ds.maxLength = 500; ds.value = F.descr; ds.addEventListener('input', function () { F.descr = ds.value; }); const dsw = el('div', 'withemoji top'); dsw.appendChild(ds); dsw.appendChild(uiEmoji(ds)); lbField(c, 'Description (optional)', dsw);
  if (rep && F.occ) {
    const sc = lbSel([['all', 'All weeks of this event'], ['one', 'Only ' + F.occ]], F.scope); sc.addEventListener('change', function () { F.scope = sc.value; }); lbField(c, 'Apply the change to', sc, 'Only one date: that day is taken out of the repeat and a separate event is made for it.');
  }
  const msg = el('p', 'msg err'); msg.hidden = true; c.appendChild(msg);
  const bar = el('div', 'btnrow'); c.appendChild(bar);
  const save = el('button', 'btn', 'Save'); save.type = 'button'; bar.appendChild(save);
  const cancel = el('button', 'btn ghost', 'Close'); cancel.type = 'button'; bar.appendChild(cancel); cancel.addEventListener('click', function () { LS.form = null; drawLS(); });
  let dup = null, del = null;
  if (F.id) { dup = el('button', 'btn ghost', 'Duplicate'); dup.type = 'button'; bar.appendChild(dup); del = el('button', 'btn ghost warnbtn', 'Delete'); del.type = 'button'; bar.appendChild(del); }
  function row() {
    const title2 = F.title.trim(); if (!title2) throw new Error('Write a title.');
    if (!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(F.time || '')) throw new Error('Choose the time.');
    if (!F.start) throw new Error(F.repeat === 'once' ? 'Choose the date.' : 'Choose the start date.');
    if (F.repeat !== 'once' && !F.days.length) throw new Error('Choose at least one day.');
    if (F.until && F.until < F.start) throw new Error('"Until" is before the start.');
    const once = F.repeat === 'once';
    return { community_id: LS.community.id, alliance_id: LS.aid, title: title2, descr: F.descr.trim() || null, time_utc: F.time, type_id: F.typeId || null,
             days: once ? [] : F.days.slice().sort(function (a, b) { return a - b; }), repeat_every: once ? null : Number(F.repeat), start_date: F.start, until_date: once ? null : (F.until || null) };
  }
  save.addEventListener('click', function () {
    let r; try { r = row(); } catch (e) { msg.textContent = e.message; msg.hidden = false; return; }
    save.disabled = true; msg.hidden = true;
    let p;
    if (!F.id) p = API.request('POST', '/sc_events', r);
    else if (rep && F.occ && F.scope === 'one') {
      const one = Object.assign({}, r, { days: [], repeat_every: null, start_date: F.occ, until_date: null, skip_dates: [] });
      p = API.patch('/sc_events?id=eq.' + encodeURIComponent(F.id), { skip_dates: (ev.skip_dates || []).concat([F.occ]) }).then(function () { return API.request('POST', '/sc_events', one); });
    } else p = API.patch('/sc_events?id=eq.' + encodeURIComponent(F.id), r);
    p.then(function () { LS.form = null; return lsReload('Saved.'); }).catch(function (e) { save.disabled = false; msg.textContent = 'Not saved: ' + lsErr(e); msg.hidden = false; });
  });
  if (dup) dup.addEventListener('click', function () {
    let r; try { r = row(); } catch (e) { msg.textContent = e.message; msg.hidden = false; return; }
    API.request('POST', '/sc_events', r).then(function () { LS.form = null; return lsReload('Duplicated.'); }).catch(lsFail);
  });
  if (del) del.addEventListener('click', function () {
    if (rep && F.occ && F.scope === 'one') {
      uiConfirm('Remove only ' + F.occ + '?', () => { API.patch('/sc_events?id=eq.' + encodeURIComponent(F.id), { skip_dates: (ev.skip_dates || []).concat([F.occ]) }).then(function () { LS.form = null; return lsReload('Removed.'); }).catch(lsFail); }); } else {
      uiConfirm('Delete "' + F.title + '"' + (rep ? ' and all its repeats' : '') + '?', () => { API.del('/sc_events?id=eq.' + encodeURIComponent(F.id)).then(function () { LS.form = null; return lsReload('Deleted.'); }).catch(lsFail); }); }
  });
}

/* ------------------------------------------------------------------ types and colours */
function lsSwatches(cur, fn) {
  const w = el('div', 'swatches');
  LS_COLORS.forEach(function (c) { const b = el('button', 'sw' + (c === cur ? ' on' : '')); b.type = 'button'; b.style.background = 'var(--pal-' + c + ')'; b.setAttribute('aria-label', c); b.setAttribute('aria-pressed', String(c === cur)); b.addEventListener('click', function () { fn(c); }); w.appendChild(b); });
  return w;
}
function lsTypes(app) {
  const c = el('div', 'card'); app.appendChild(c); c.appendChild(el('strong', '', 'Event types and colours'));
  c.appendChild(el('p', 'hint', 'Make your own types (Bear, Swordland...) and choose a colour for each. An event takes the colour of its type. Players can filter by type.'));
  LS.types.forEach(function (ty) {
    const row = el('div', 'pickrow'); const nm = document.createElement('input'); nm.type = 'text'; nm.maxLength = 30; nm.value = ty.name; row.appendChild(nm); row.appendChild(uiEmoji(nm));
    row.appendChild(lsSwatches(ty.color, function (col) { API.patch('/sc_types?id=eq.' + encodeURIComponent(ty.id), { color: col }).then(function () { return lsReload('Colour changed.'); }).catch(lsFail); }));
    const sv = el('button', 'btn small', 'Rename'); sv.type = 'button'; row.appendChild(sv);
    sv.addEventListener('click', function () { if (!nm.value.trim()) return; API.patch('/sc_types?id=eq.' + encodeURIComponent(ty.id), { name: nm.value.trim() }).then(function () { return lsReload('Saved.'); }).catch(lsFail); });
    const rm = el('button', 'btn small ghost', 'Delete'); rm.type = 'button'; row.appendChild(rm);
    rm.addEventListener('click', function () { uiConfirm('Delete the type "' + ty.name + '"? Its events stay, in grey.', () => { API.del('/sc_types?id=eq.' + encodeURIComponent(ty.id)).then(function () { return lsReload('Deleted.'); }).catch(lsFail); }); });
    c.appendChild(row);
  });
  const add = el('div', 'pickrow'); const ni = document.createElement('input'); ni.type = 'text'; ni.maxLength = 30; ni.placeholder = 'New type'; add.appendChild(ni); add.appendChild(uiEmoji(ni));
  let col = LS_COLORS[LS.types.length % LS_COLORS.length]; const sw = el('div'); add.appendChild(sw);
  const drawSw = function () { sw.textContent = ''; sw.appendChild(lsSwatches(col, function (x) { col = x; drawSw(); })); }; drawSw();
  const ab = el('button', 'btn small', 'Add type'); ab.type = 'button'; add.appendChild(ab); c.appendChild(add);
  ab.addEventListener('click', function () { if (!ni.value.trim()) return; API.request('POST', '/sc_types', { community_id: LS.community.id, alliance_id: LS.aid, name: ni.value.trim(), color: col, sort: LS.types.length }).then(function () { return lsReload('Type added.'); }).catch(lsFail); });
  if (!LS.types.length) {
    const d = el('button', 'btn small ghost', 'Add the usual types (Bear, Swordland, KvK, Flamedragon, Other)'); d.type = 'button'; c.appendChild(d);
    d.addEventListener('click', function () { API.request('POST', '/sc_types', LS_DEFAULT_TYPES.map(function (x, i) { return { community_id: LS.community.id, alliance_id: LS.aid, name: x[0], color: x[1], sort: i }; })).then(function () { return lsReload('Types added.'); }).catch(lsFail); });
  }
}

/* ------------------------------------------------------------------ all repeating events */
function lsRepeating(app) {
  const list = LS.events.filter(function (e) { return e.repeat_every; });
  const c = el('div', 'card'); app.appendChild(c); c.appendChild(el('strong', '', 'All repeating events (' + list.length + ')'));
  c.appendChild(el('p', 'hint', 'To find old events and end them: open one and set "Until", or delete it.'));
  if (!list.length) { c.appendChild(el('p', 'muted', 'None.')); return; }
  const tb = el('table', 'bftbl'); const hd = el('tr'); ['Event', 'When (UTC)', 'Repeats', ''].forEach(function (h) { hd.appendChild(el('th', '', h)); }); tb.appendChild(hd);
  list.forEach(function (e) {
    const tr = el('tr'), td = el('td'); const d = el('span', 'dot'); d.style.setProperty('--cc', lsColor(e)); td.appendChild(d); td.appendChild(document.createTextNode(e.title)); tr.appendChild(td);
    tr.appendChild(el('td', '', e.days.slice().sort().map(function (i) { return scDayName(i, 'short'); }).join(', ') + ' ' + e.time_utc));
    tr.appendChild(el('td', '', (e.repeat_every === 1 ? 'Every week' : 'Every ' + e.repeat_every + ' weeks') + (e.until_date ? ' until ' + e.until_date : '')));
    const a = el('td'); const b = el('button', 'btn small ghost', 'Edit'); b.type = 'button'; b.addEventListener('click', function () { LS.form = lsFormFrom(e, null); LS.focus = true; drawLS(); }); a.appendChild(b); tr.appendChild(a); tb.appendChild(tr);
  });
  const w = el('div', 'tblwrap'); w.appendChild(tb); c.appendChild(w);
}
