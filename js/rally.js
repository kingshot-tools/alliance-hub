/* rally.js - Tools > Rally Countdown. Nothing is saved: the players only live on this page (leaving the page stops everything).
   Each player: total = rally time + march time. The player with the longest total starts first; the others start after
   (longest total - their total) seconds, plus the chosen gap (0 to 3 s) for every place in the order, so the rallies arrive together or 1-3 s apart.
   Up to 4 groups: each group has its own players, arrival gap, start/stop and timer, and does not affect the others. */
const RC_MAX = 4, RC_COLORS = ['#5aa0ff', '#f2a03d', '#4cc38a', '#c07cf0'], RC_PITCH = [1, 0.8, 1.25, 1.5];   // a different tone for every group
let rcGroups = [], rcTimer = null, rcAudio = null, rcWake = null, rcSeq = 0, rcBox = null;   // rcBox = the page (kept while the language changes)

function rcMmss(s) { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + (s % 60 < 10 ? '0' : '') + (s % 60); }
function rcParse(v) {
  v = String(v || '').trim().replace(',', '.');
  if (!v) return NaN;
  if (v.indexOf(':') !== -1) { const p = v.split(':'); const m = Number(p[0]), s = Number(p[1]); return isNaN(m) || isNaN(s) || s < 0 || s >= 60 || m < 0 ? NaN : m * 60 + s; }
  const n = Number(v); return isNaN(n) || n < 0 ? NaN : n;
}
function rcBeep(freq, dur, g) {
  try {
    rcAudio = rcAudio || new (window.AudioContext || window.webkitAudioContext)();
    if (rcAudio.state === 'suspended') rcAudio.resume();
    const o = rcAudio.createOscillator(), gn = rcAudio.createGain();
    o.frequency.value = freq * (RC_PITCH[g ? g.slot : 0] || 1); gn.gain.value = 0.2; o.connect(gn); gn.connect(rcAudio.destination); o.start(); o.stop(rcAudio.currentTime + dur);
  } catch (e) { /* no sound */ }
}
function rcBuzz(p) { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) { /* ignore */ } }
function rcKeepAwake(on) {
  try {
    if (on && navigator.wakeLock) navigator.wakeLock.request('screen').then(function (l) { rcWake = l; }).catch(function () {});
    else if (!on && rcWake) { rcWake.release(); rcWake = null; }
  } catch (e) { /* ignore */ }
}
function rcRunning() { return rcGroups.filter(function (g) { return g.list.length; }); }

/* ---------- one group = one card ---------- */
function rcAddRow(g, name, march, rally) {
  const d = el('div', 'rc-row');
  const n = document.createElement('input'); n.type = 'text'; n.maxLength = 24; n.placeholder = t('rcPlayerPh'); n.value = name || ''; n.setAttribute('aria-label', t('rcPlayer')); n.autocomplete = 'off'; n.autocapitalize = 'off'; n.spellcheck = false;
  const m = document.createElement('input'); m.type = 'text'; m.inputMode = 'decimal'; m.placeholder = '0:45'; m.value = march || ''; m.setAttribute('aria-label', t('rcMarch'));
  const r = document.createElement('select'); r.setAttribute('aria-label', t('rcRally'));
  [1, 3, 5].forEach(function (x) { const o = document.createElement('option'); o.value = String(x); o.textContent = t('rcMin', { n: x }); r.appendChild(o); });
  r.value = String(rally || 5);
  const x = el('button', 'rc-x', '✕'); x.type = 'button'; x.setAttribute('aria-label', t('rcRemove'));
  x.addEventListener('click', function () { d.remove(); rcMeta(g); });
  n.addEventListener('input', function () { rcMeta(g); });
  [n, m, r, x].forEach(function (e) { d.appendChild(e); });
  g.rows.appendChild(d);
}
function rcGapOptions(sel) {
  const cur = sel.value || '0'; sel.textContent = '';
  [['0', t('rcSame')], ['1', t('rcSec1')], ['2', t('rcSec2')], ['3', t('rcSec3')]].forEach(function (o) { const op = document.createElement('option'); op.value = o[0]; op.textContent = o[1]; sel.appendChild(op); });
  sel.value = cur;
}
function rcFreeSlot() { for (let i = 0; i < RC_MAX; i++) if (!rcGroups.some(function (g) { return g.slot === i; })) return i; return -1; }
function rcNewGroup() {
  const slot = rcFreeSlot(); if (slot < 0) return null;
  const g = { id: ++rcSeq, slot: slot, list: [], t0: 0, gap: 0, end: 0, nameAuto: true };
  const card = el('div', 'rg'); card.style.setProperty('--gc', RC_COLORS[slot]);
  // header: colour dot, name (typed) or title (running), players count or landing timer, chevron
  const head = el('div', 'rg-head');
  head.appendChild(el('span', 'dot'));
  const mid = el('div', 'gcol');
  const nm = document.createElement('input'); nm.type = 'text'; nm.className = 'gname'; nm.maxLength = 20; nm.autocomplete = 'off'; nm.value = t('rcGroup', { n: slot + 1 }); nm.setAttribute('aria-label', t('rcGroupName'));
  nm.addEventListener('input', function () { g.nameAuto = false; rcLabels(g); });
  const title = el('span', 'gtitle'), sub = el('span', 'gsub');
  mid.appendChild(nm); mid.appendChild(title); mid.appendChild(sub);
  const meta = el('span', 'meta'), land = el('span', 'land'); const lb = el('b', '', '0:00'); land.appendChild(lb); land.appendChild(el('small', '', t('rcLandsIn')));
  const chev = el('button', 'ch'); chev.type = 'button'; chev.setAttribute('aria-label', t('rcToggle'));
  head.appendChild(mid); head.appendChild(meta); head.appendChild(land); head.appendChild(chev);
  head.addEventListener('click', function (e) { if (e.target === nm) return; g.body.hidden = !g.body.hidden; card.classList.toggle('open', !g.body.hidden); });
  card.appendChild(head);
  const body = el('div', 'rg-b');
  // setup panel
  const setup = el('div', 'rg-setup');
  const gw = el('div', 'rc-gap'), gl = el('label', '', t('rcArrival')), gs = document.createElement('select'); gs.id = 'rc-gap-' + g.id; gl.setAttribute('for', gs.id);
  gw.appendChild(gl); gw.appendChild(gs); setup.appendChild(gw);
  const hd = el('div', 'rc-row rc-hd'); [t('rcPlayer'), t('rcMarch'), t('rcRally'), ''].forEach(function (x) { hd.appendChild(el('span', '', x)); }); setup.appendChild(hd);
  const rows = el('div', 'rc-rows'); setup.appendChild(rows);
  const add = el('button', 'rc-add', t('rcAdd')); add.type = 'button'; setup.appendChild(add);
  setup.appendChild(el('p', 'fl-hint', t('rcHint')));
  const err = el('p', 'fl-msg err'); err.hidden = true; setup.appendChild(err);
  const go = el('button', 'fl-send'); go.type = 'button'; setup.appendChild(go);
  const del = el('button', 'rg-del', t('rcRemoveGroup')); del.type = 'button'; setup.appendChild(del);
  // live panel
  const live = el('div', 'rg-live'); live.hidden = true;
  const gapnote = el('div', 'rc-l'); const run = el('div', 'rc-run'); const stop = el('button', 'fl-sec'); stop.type = 'button';
  live.appendChild(gapnote); live.appendChild(run); live.appendChild(stop);
  body.appendChild(setup); body.appendChild(live); card.appendChild(body);
  Object.assign(g, { card: card, body: body, nm: nm, title: title, sub: sub, meta: meta, land: land, lb: lb, gs: gs, rows: rows, err: err, go: go, del: del, setup: setup, live: live, gapnote: gapnote, run: run, stop: stop });
  add.addEventListener('click', function () { rcAddRow(g, '', '', 5); rcMeta(g); });
  go.addEventListener('click', function () { rcStart(g); });
  stop.addEventListener('click', function () { rcStopGroup(g, true); });
  del.addEventListener('click', function () { rcRemoveGroup(g); });
  rcGapOptions(gs);
  rcAddRow(g, '', '0:42', 5); rcAddRow(g, '', '', 5);
  rcGroups.push(g); rcBox.groups.appendChild(card);
  rcLabels(g); rcMeta(g); rcTop();
  return g;
}
function rcLabels(g) {
  g.go.textContent = t('rcStartG', { name: g.nm.value || t('rcGroup', { n: g.slot + 1 }) });
  g.stop.textContent = t('rcStopG', { name: g.nm.value || t('rcGroup', { n: g.slot + 1 }) });
}
function rcMeta(g) {
  const n = g.rows.children.length;
  g.meta.textContent = t(n === 1 ? 'rcPlayers1' : 'rcPlayersN', { n: n });
}
function rcTop() {
  const n = rcRunning().length, bar = rcBox.top;
  bar.hidden = n === 0;
  rcBox.count.textContent = t(n === 1 ? 'rcRunning1' : 'rcRunningN', { n: n });
  rcBox.add.hidden = rcGroups.length >= RC_MAX;
  rcGroups.forEach(function (g) { g.del.hidden = rcGroups.length < 2; });
}
function rcRemoveGroup(g) {
  if (g.list.length || rcGroups.length < 2) return;
  g.card.remove(); rcGroups = rcGroups.filter(function (x) { return x !== g; }); rcTop();
}
function rcErr(g, text) { g.err.hidden = !text; g.err.textContent = text || ''; }

/* ---------- start / stop ---------- */
function rcStart(g) {
  const rows = Array.prototype.slice.call(g.rows.querySelectorAll('.rc-row'));
  const list = [];
  for (let i = 0; i < rows.length; i++) {
    const f = rows[i].querySelectorAll('input,select');
    const name = f[0].value.trim(), march = rcParse(f[1].value);
    if (!name && !f[1].value.trim()) continue;                 // empty row: ignore
    const label = name || ('#' + (i + 1));
    if (isNaN(march)) { rcErr(g, t('rcMarchBad', { name: label })); return; }
    list.push({ n: label, m: march, r: Number(f[2].value) * 60 });
  }
  if (!list.length) { rcErr(g, t('rcNeedPlayer')); return; }
  rcErr(g, '');
  g.gap = Number(g.gs.value) || 0;
  list.forEach(function (p) { p.tot = p.r + p.m; });
  const max = Math.max.apply(null, list.map(function (p) { return p.tot; }));
  list.sort(function (a, b) { return (b.tot - a.tot) || a.n.localeCompare(b.n); });
  list.forEach(function (p, i) { p.gapAt = g.gap * i; p.at = (max - p.tot) + p.gapAt; p.done = false; p.fired = false; p.warn = -1; });
  g.list = list; g.t0 = Date.now(); g.end = 0; g.max = max;
  g.card.classList.add('running'); g.setup.hidden = true; g.live.hidden = false; g.nm.disabled = true;
  g.title.textContent = g.nm.value || t('rcGroup', { n: g.slot + 1 });
  g.body.hidden = false; g.card.classList.add('open');
  rcBeep(880, 0.2, g); rcKeepAwake(true); rcTop();
  rcDrawGroup(g);
  if (!rcTimer) rcTimer = setInterval(rcDrawAll, 100);
}
function rcStopGroup(g, open) {
  g.list = []; g.end = 0;
  g.card.classList.remove('running'); g.setup.hidden = false; g.live.hidden = true; g.nm.disabled = false;
  if (open === false) { g.body.hidden = true; g.card.classList.remove('open'); }
  rcTop();
  if (!rcRunning().length) { clearInterval(rcTimer); rcTimer = null; rcKeepAwake(false); }
}
/* stops every group (also used when the page is left) */
function rcStop(showSetup) { rcGroups.forEach(function (g) { if (g.list.length) rcStopGroup(g, showSetup !== false); }); }

/* ---------- drawing ---------- */
function rcDrawAll() { rcGroups.forEach(function (g) { if (g.list.length) rcDrawGroup(g); }); }
function rcDrawGroup(g) {
  const list = g.list; if (!list.length) return;
  const el0 = (Date.now() - g.t0) / 1000, max = g.max;
  g.lb.textContent = rcMmss(Math.ceil(Math.max(0, max - el0)));
  g.gapnote.textContent = g.gap && list.length > 1 ? t('rcLandGap', { n: g.gap * (list.length - 1) }) : '';
  // when the landing timer reaches 0 (and every player has already started), wait 2 seconds and this group goes back to its player list
  if (el0 >= max && list.every(function (p) { return p.at <= el0; })) {
    if (!g.end) g.end = Date.now() + 2000;
    if (Date.now() >= g.end) { rcStopGroup(g, true); return; }
  }
  g.run.textContent = '';
  let next = null;
  list.forEach(function (p, i) {
    const left = p.at - el0, due = left <= 0;
    if (due && !p.fired) { p.fired = true; rcBeep(1200, 0.45, g); rcBuzz([300, 100, 300]); }
    const sec = Math.ceil(left);
    if (!due && sec <= 3 && sec !== p.warn) { p.warn = sec; rcBeep(700, 0.08, g); }
    if (!due && !next) next = { n: p.n, s: sec };
    const d = el('div', 'rc-p' + (p.done ? ' done' : due ? ' now' : ''));
    d.appendChild(el('div', 'rc-n', String(i + 1)));
    const mid = el('div'); mid.appendChild(el('div', 'rc-nm', p.n));
    mid.appendChild(el('div', 'rc-m', t('rcDetail', { r: p.r / 60, m: rcMmss(p.m), t: rcMmss(p.tot) }) + (p.gapAt ? ' · ' + t('rcLandsAt', { n: p.gapAt }) : '')));
    d.appendChild(mid);
    const st = el('div', 'rc-st');
    if (p.done) st.textContent = t('rcStarted');
    else if (due) { const b = el('button', 'rc-tap', t(i === 0 ? 'rcStarted' : 'rcStartNow')); b.type = 'button'; b.addEventListener('click', function () { p.done = true; rcDrawGroup(g); }); st.appendChild(b); }
    else st.textContent = rcMmss(sec);
    d.appendChild(st); g.run.appendChild(d);
  });
  g.sub.textContent = next ? t('rcNextIn', { name: next.n, t: rcMmss(next.s) }) : t('rcAllStarted');
}

/* ---------- page ---------- */
function rcLeave() {                       // called by the router when the address is not the countdown any more: stop and forget everything
  if (!rcBox) return;
  if (rcTimer) { clearInterval(rcTimer); rcTimer = null; }
  rcKeepAwake(false); rcGroups = []; rcBox = null;
}
function rcRelabel() {                     // language changed: same page, new texts
  rcBox.h1.textContent = t('rcName'); rcBox.sub.textContent = t('rcIntro2'); rcBox.add.textContent = t('rcAddGroup'); rcBox.stopAll.textContent = t('rcStopAll');
  rcGroups.forEach(function (g) {
    if (g.nameAuto) g.nm.value = t('rcGroup', { n: g.slot + 1 });
    rcGapOptions(g.gs); rcLabels(g); rcMeta(g);
    const hd = g.setup.querySelector('.rc-hd'); hd.children[0].textContent = t('rcPlayer'); hd.children[1].textContent = t('rcMarch'); hd.children[2].textContent = t('rcRally');
    g.setup.querySelector('.rc-gap label').textContent = t('rcArrival'); g.setup.querySelector('.rc-add').textContent = t('rcAdd'); g.setup.querySelector('.fl-hint').textContent = t('rcHint'); g.del.textContent = t('rcRemoveGroup');
    g.land.querySelector('small').textContent = t('rcLandsIn');
    Array.prototype.forEach.call(g.rows.querySelectorAll('.rc-row'), function (r) {
      const f = r.querySelectorAll('input,select'); f[0].placeholder = t('rcPlayerPh');
      Array.prototype.forEach.call(f[2].options, function (o) { o.textContent = t('rcMin', { n: o.value }); });
    });
    if (g.list.length) { g.title.textContent = g.nm.value; rcDrawGroup(g); }
  });
  rcTop();
}
function renderRally() {
  const app = document.getElementById('app'); app.textContent = ''; app.classList.add('narrow');
  if (rcBox) { app.appendChild(rcBox.root); rcRelabel(); return; }          // coming back after a language change
  const root = el('div', 'rcpage');
  const h1 = el('h1', '', t('rcName')), sub = el('p', 'muted', t('rcIntro2'));
  const top = el('div', 'rg-top'); top.hidden = true; const count = el('span'); const stopAll = el('button', 'rc-stopall', t('rcStopAll')); stopAll.type = 'button'; top.appendChild(count); top.appendChild(stopAll);
  const groups = el('div'); const add = el('button', 'rg-add', t('rcAddGroup')); add.type = 'button';
  [h1, sub, top, groups, add].forEach(function (x) { root.appendChild(x); });
  rcBox = { root: root, h1: h1, sub: sub, top: top, count: count, stopAll: stopAll, groups: groups, add: add };
  add.addEventListener('click', function () { const g = rcNewGroup(); if (g) { rcGroups.forEach(function (x) { if (x !== g && !x.list.length) { x.body.hidden = true; x.card.classList.remove('open'); } }); g.body.hidden = false; g.card.classList.add('open'); } });
  stopAll.addEventListener('click', function () { rcStop(true); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && rcRunning().length) rcKeepAwake(true); });
  rcNewGroup(); rcGroups[0].body.hidden = false; rcGroups[0].card.classList.add('open');
  app.appendChild(root);
}
