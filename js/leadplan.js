/* leadplan.js - the plan tab of the leadership screen: rally leaders, move players between rallies, generate, check, save, publish. */
function leaderMapLE() { const m = {}; LE.rallies.forEach(function (r) { m[r.id] = true; }); return m; }
function rallyName(id) { const p = pById(id); return p ? p.name : '?'; }
function countIn(h, rid) { let n = 0; const a = LE.assign[h]; Object.keys(a).forEach(function (k) { if (a[k] === rid) n++; }); return n; }
function hardOk(p, h) { return Plan.why(p, h, leaderMapLE(), { partialFirst: false }) === ''; }
const WHY_TXT = { l: 'is a rally leader', m: 'registered "Only for Minimum"', n: 'is not available at teleport time', a: 'is not available this hour', f: 'is not available in hour 1' };
function markDirty() { LE.dirty = true; if (LE.dirtyEl) { LE.dirtyEl.textContent = 'Unsaved changes'; LE.dirtyEl.hidden = false; } }

/* moves a player to a rally (rid) or back to the reserve (rid = null), in the shown hour and, if ticked, in the other hours too */
function placeLE(pid, rid, hour) {
  if (hour) LE.hour = hour;
  const p = pById(pid), h = LE.hour, src = LE.assign[h][pid];
  if (rid) {
    if (!LE.rallies.some(function (r) { return r.id === rid && r.hours.indexOf(h) !== -1; })) { say('That rally does not run in hour ' + h + '.', 'err'); return drawLE(); }
    const w = Plan.why(p, h, leaderMapLE(), { partialFirst: false });
    if (w) { say(p.name + ' ' + WHY_TXT[w] + ' and cannot join.', 'err'); return drawLE(); }
    if (src !== rid && countIn(h, rid) >= sizeOf()) { say(rallyName(rid) + ' is full (' + sizeOf() + '). Move somebody out first.', 'err'); return drawLE(); }
  }
  const hours = [h];
  if (LE.sameHours) Plan.HOURS.forEach(function (hh) {
    if (hh === h) return;
    const cur = LE.assign[hh][pid];
    if (rid) {
      const r = LE.rallies.filter(function (x) { return x.id === rid; })[0];
      if (r.hours.indexOf(hh) !== -1 && hardOk(p, hh) && (!cur || cur === src) && (cur === rid || countIn(hh, rid) < sizeOf())) hours.push(hh);
    } else if (cur && cur === src) hours.push(hh);
  });
  hours.forEach(function (x) { if (rid) LE.assign[x][pid] = rid; else delete LE.assign[x][pid]; });
  LE.sel = null; markDirty(); say(null); drawLE();
}


/* ---- shared by the phone cards and the PC table */
function isWideLE() { return window.matchMedia && window.matchMedia('(min-width: 1100px)').matches; }
function playerBtnLE(p, rally, h) {
  const lead = leaderMapLE(), opt = planOpt();
  const b = el('button', 'pl' + (LE.sel === p.id ? ' sel' : ''), ''); b.type = 'button'; b.draggable = true;
  b.appendChild(el('span', 'pn', p.name)); b.appendChild(el('small', '', p.ally + (Plan.isFull8(p) ? ' ★' : '')));
  const w = Plan.why(p, h, lead, opt);
  if (w === 'f' || (rally && rally.rule === 'tg8t11' && !Plan.isFull8(p))) { const x = el('span', 'warnmark', '⚠'); x.title = w === 'f' ? 'Not available in hour 1' : 'Not TG8 T11 on all 3 types'; b.appendChild(x); }
  b.setAttribute('aria-pressed', String(LE.sel === p.id));
  b.addEventListener('click', function (e) { e.stopPropagation(); LE.sel = LE.sel === p.id ? null : p.id; LE.hour = h; drawLE(); });
  b.addEventListener('dragstart', function (e) { e.dataTransfer.setData('text/plain', p.id); e.dataTransfer.effectAllowed = 'move'; });
  return b;
}
function dropzoneLE(node, rid, h) {
  node.addEventListener('dragover', function (e) { e.preventDefault(); node.classList.add('over'); });
  node.addEventListener('dragleave', function () { node.classList.remove('over'); });
  node.addEventListener('drop', function (e) { e.preventDefault(); node.classList.remove('over'); const pid = e.dataTransfer.getData('text/plain'); if (pid && pById(pid)) placeLE(pid, rid, h); });
}
/* PC: rows = hours, columns = rally leaders. Click a player, then click a cell (or drag). Click an hour to show its reserve at the side. */
function drawGridLE(host, size) {
  const lead = leaderMapLE(), wrap = el('div', 'gridwrap'); host.appendChild(wrap);
  const tbl = el('div', 'grid'); tbl.style.gridTemplateColumns = '86px repeat(' + LE.rallies.length + ', minmax(200px, 1fr))'; wrap.appendChild(tbl);
  tbl.appendChild(el('div', 'gh corner', 'Hour'));
  LE.rallies.forEach(function (r) {
    const lp = pById(r.id), c = el('div', 'gh'); c.appendChild(el('strong', '', lp.name)); c.appendChild(el('small', '', lp.ally + (r.rule === 'tg8t11' ? ' · TG8 T11' : '')));
    const nt = document.createElement('textarea'); nt.maxLength = 400; nt.rows = 2; nt.placeholder = 'Note (heroes, tips…)'; nt.value = LE.notes.rallies[r.id] || '';
    nt.setAttribute('aria-label', 'Note for ' + lp.name); nt.addEventListener('input', function () { LE.notes.rallies[r.id] = nt.value; markDirty(); }); c.appendChild(nt);
    tbl.appendChild(c);
  });
  Plan.HOURS.forEach(function (h) {
    const rh = el('button', 'gh hrow' + (LE.hour === h ? ' cur' : ''), 'Hour ' + h); rh.type = 'button'; rh.setAttribute('aria-pressed', String(LE.hour === h));
    rh.addEventListener('click', function () { LE.hour = h; drawLE(); }); tbl.appendChild(rh);
    LE.rallies.forEach(function (r) {
      const cell = el('div', 'gcell' + (r.hours.indexOf(h) === -1 ? ' off' : '') + (LE.hour === h ? ' curh' : ''));
      if (r.hours.indexOf(h) === -1) { cell.appendChild(el('span', 'muted', '—')); tbl.appendChild(cell); return; }
      const n = countIn(h, r.id); cell.appendChild(el('span', 'chip ' + (n === size ? 'ok' : 'warn'), n + '/' + size));
      Object.keys(LE.assign[h]).filter(function (k) { return LE.assign[h][k] === r.id; }).map(pById).filter(Boolean).sort(function (a, b) { return a.name.localeCompare(b.name); })
        .forEach(function (p) { cell.appendChild(playerBtnLE(p, r, h)); });
      if (LE.sel) {
        const sp = pById(LE.sel), w = Plan.why(sp, h, lead, { partialFirst: false }), full = n >= size && LE.assign[h][LE.sel] !== r.id;
        if (LE.assign[h][LE.sel] !== r.id) {
          const mv = el('button', 'btn small gmove', w ? 'Cannot: ' + WHY_TXT[w] : full ? 'Full' : 'Move here'); mv.type = 'button'; mv.disabled = !!w || full;
          mv.addEventListener('click', function () { placeLE(LE.sel, r.id, h); }); cell.appendChild(mv);
        }
      }
      dropzoneLE(cell, r.id, h); tbl.appendChild(cell);
    });
  });
}
window.addEventListener('resize', function () {      // when the window crosses the PC / phone width, draw the screen again
  if (typeof LE !== 'undefined' && LE && LE.ev && LE.tab === 'plan' && location.hash.indexOf('/lead/') !== -1 && isWideLE() !== LE.wideDrawn) drawLE();
});

function drawPlanTab(body) {
  const size = sizeOf(), h = LE.hour, opt = planOpt();
  const lead = leaderMapLE();
  // ---- leaders
  const lc = el('div', 'card lcard'); body.appendChild(lc); lc.appendChild(el('strong', '', 'Rally leaders (' + LE.rallies.length + ')'));
  LE.rallies.forEach(function (r) {
    const p = pById(r.id); if (!p) return;
    const row = el('div', 'lrow'); row.appendChild(el('span', 'lname', p.name + ' · ' + p.ally));
    const sel = document.createElement('select'); sel.setAttribute('aria-label', 'Rule of ' + p.name);
    sel.appendChild(new Option('Any players', 'any')); sel.appendChild(new Option('TG8 T11 only', 'tg8t11')); sel.value = r.rule;
    sel.addEventListener('change', function () { r.rule = sel.value; markDirty(); drawLE(); }); row.appendChild(sel);
    const hs = el('div', 'chips mini');
    Plan.HOURS.forEach(function (x) {
      const b = el('button', 'chipbtn', String(x)); b.type = 'button'; b.setAttribute('role', 'checkbox'); b.setAttribute('aria-checked', String(r.hours.indexOf(x) !== -1)); b.setAttribute('aria-label', 'Hour ' + x + ' of ' + p.name);
      b.addEventListener('click', function () {
        const i = r.hours.indexOf(x);
        if (i === -1) r.hours.push(x); else { r.hours.splice(i, 1); Object.keys(LE.assign[x]).forEach(function (k) { if (LE.assign[x][k] === r.id) delete LE.assign[x][k]; }); }
        markDirty(); drawLE();
      }); hs.appendChild(b);
    }); row.appendChild(hs);
    const rm = el('button', 'btn small danger', 'Remove'); rm.type = 'button';
    rm.addEventListener('click', function () {
      LE.rallies = LE.rallies.filter(function (x) { return x.id !== r.id; });
      Plan.HOURS.forEach(function (x) { Object.keys(LE.assign[x]).forEach(function (k) { if (LE.assign[x][k] === r.id) delete LE.assign[x][k]; }); });
      delete LE.notes.rallies[r.id]; markDirty(); drawLE();
    }); row.appendChild(rm); lc.appendChild(row);
  });
  const cands = LE.players.filter(function (p) { return Plan.canLead(p) && !lead[p.id]; });
  if (cands.length) {
    const ar = el('div', 'lrow'); const sel = document.createElement('select'); sel.setAttribute('aria-label', 'New rally leader');
    sel.appendChild(new Option('Add a rally leader…', ''));
    cands.forEach(function (p) { sel.appendChild(new Option(p.name + ' · ' + p.ally + ' · ' + availTxt(p.raw), p.id)); });
    sel.addEventListener('change', function () {
      const p = pById(sel.value); if (!p) return;
      Plan.HOURS.forEach(function (x) { delete LE.assign[x][p.id]; });
      LE.rallies.push({ id: p.id, rule: 'any', hours: Plan.leaderHours(p), name: p.name }); markDirty(); drawLE();
    }); ar.appendChild(sel); lc.appendChild(ar);
  } else if (!LE.rallies.length) lc.appendChild(el('p', 'muted', 'No players registered yet.'));

  if (!LE.rallies.length) return drawPlanActions(body);

  // ---- toolbar
  const tb = el('div', 'card tbar'); body.appendChild(tb);
  const hb = el('div', 'hourtabs'); hb.setAttribute('role', 'tablist');
  Plan.HOURS.forEach(function (x) {
    const run = LE.rallies.filter(function (r) { return r.hours.indexOf(x) !== -1; });
    const filled = run.reduce(function (s, r) { return s + countIn(x, r.id); }, 0), total = run.length * size;
    const b = el('button', 'tab', 'Hour ' + x); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(x === h));
    b.appendChild(el('small', '', filled + '/' + total)); b.addEventListener('click', function () { LE.hour = x; LE.sel = null; drawLE(); }); hb.appendChild(b);
  });
  tb.appendChild(hb);
  const opts = el('div', 'optrow');
  function cb(label, val, fn) { const l = el('label', 'chk'); const i = document.createElement('input'); i.type = 'checkbox'; i.checked = val; i.addEventListener('change', function () { fn(i.checked); }); l.appendChild(i); l.appendChild(el('span', '', label)); opts.appendChild(l); }
  cb('Same in the other hours', LE.sameHours, function (v) { LE.sameHours = v; });
  cb('Fill TG8 T11 rallies with other players if there are not enough', LE.fillWeak, function (v) { LE.fillWeak = v; });
  tb.appendChild(opts);
  const br = el('div', 'btnrow'); tb.appendChild(br);
  const gen = el('button', 'btn', 'Generate (fill free places)'); gen.type = 'button';
  gen.addEventListener('click', function () { LE.assign = Plan.generate(LE.players, LE.rallies, LE.assign, size, planOpt()); markDirty(); say('Free places filled. Check the list below, move players if needed, then save.'); drawLE(); });
  const clr = el('button', 'btn danger', 'Clear all places'); clr.type = 'button';
  clr.addEventListener('click', function () { uiConfirm('Remove every player from every rally? (Rally leaders stay.)', () => { Plan.HOURS.forEach(function (x) { LE.assign[x] = {}; }); markDirty(); drawLE(); }); });
  br.appendChild(gen); br.appendChild(clr);

  // ---- moving bar
  if (LE.sel) {
    const sp = pById(LE.sel);
    if (!sp) LE.sel = null; else {
      const mb = el('div', 'movebar'); mb.appendChild(el('span', '', 'Moving ' + sp.name + ' — choose a rally or the reserve'));
      const cn = el('button', 'btn small', 'Cancel'); cn.type = 'button'; cn.addEventListener('click', function () { LE.sel = null; drawLE(); }); mb.appendChild(cn); body.appendChild(mb);
    }
  }

  // ---- the board of this hour (phone: cards of one hour; PC: table of all hours with a side panel)
  const wide = isWideLE();
  let main = body, side = body;
  if (wide) { const dw = el('div', 'deskwrap'); main = el('div', 'deskmain'); side = el('div', 'deskside'); dw.appendChild(main); dw.appendChild(side); body.appendChild(dw); }
  const board = wide ? main : el('div', 'board'); if (!wide) body.appendChild(board);
  if (wide) drawGridLE(main, size);
  else LE.rallies.filter(function (r) { return r.hours.indexOf(h) !== -1; }).forEach(function (r) {
    const lp = pById(r.id), n = countIn(h, r.id);
    const card = el('div', 'rcard'); const hd = el('div', 'rhead');
    hd.appendChild(el('strong', '', lp.name + ' · ' + lp.ally)); hd.appendChild(el('span', 'chip ' + (n === size ? 'ok' : 'warn'), n + '/' + size));
    if (r.rule === 'tg8t11') hd.appendChild(el('span', 'chip', 'TG8 T11'));
    card.appendChild(hd);
    if (LE.sel && (LE.assign[h][LE.sel] !== r.id)) {
      const sp = pById(LE.sel), w = Plan.why(sp, h, lead, { partialFirst: false }), full = n >= size;
      const mv = el('button', 'btn small', w ? 'Cannot: ' + WHY_TXT[w] : full ? 'Full' : 'Move here'); mv.type = 'button'; mv.disabled = !!w || full;
      mv.addEventListener('click', function () { placeLE(LE.sel, r.id); }); card.appendChild(mv);
    }
    const ul = el('div', 'members');
    Object.keys(LE.assign[h]).filter(function (k) { return LE.assign[h][k] === r.id; }).map(pById).filter(Boolean).sort(function (a, b) { return a.name.localeCompare(b.name); })
      .forEach(function (p) { ul.appendChild(playerBtnLE(p, r, h)); });
    if (!n) ul.appendChild(el('span', 'muted', 'Empty'));
    card.appendChild(ul);
    const nt = document.createElement('textarea'); nt.maxLength = 400; nt.rows = 2; nt.placeholder = 'Note for this rally (heroes, tips…)'; nt.value = LE.notes.rallies[r.id] || '';
    nt.setAttribute('aria-label', 'Note for ' + lp.name); nt.addEventListener('input', function () { LE.notes.rallies[r.id] = nt.value; markDirty(); }); card.appendChild(nt);
    dropzoneLE(card, r.id, h); board.appendChild(card);
  });

  // reserve
  const resv = el('div', 'rcard reserve'); const rh = el('div', 'rhead'); rh.appendChild(el('strong', '', 'Reserve — hour ' + h)); resv.appendChild(rh);
  if (LE.sel && LE.assign[h][LE.sel]) { const rm = el('button', 'btn small', 'Take out of the rally'); rm.type = 'button'; rm.addEventListener('click', function () { placeLE(LE.sel, null); }); resv.appendChild(rm); }
  const rl = el('div', 'members');
  LE.players.filter(function (p) { const w = Plan.why(p, h, lead, opt); return (w === '' || w === 'f') && !LE.assign[h][p.id]; }).forEach(function (p) { rl.appendChild(playerBtnLE(p, null, h)); });
  if (!rl.childNodes.length) rl.appendChild(el('span', 'muted', 'Nobody left.'));
  resv.appendChild(rl); dropzoneLE(resv, null, h); (wide ? side : board).appendChild(resv);
  const pts = Plan.pointsList(LE.players, LE.rallies, opt);
  if (pts.length) {
    const d = document.createElement('details'); d.className = 'card'; d.appendChild(el('summary', '', 'Not placed (' + pts.length + '): minimum, no teleport time, or partial without hour 1'));
    const ul = el('p', 'muted', pts.map(function (x) { return x.p.name + ' (' + { p: 'minimum', n: 'no teleport time', t: 'no hour 1' }[x.why] + ')'; }).join(', ')); d.appendChild(ul); side.appendChild(d);
  }

  // ---- checks
  const probs = Plan.check(LE.players, LE.rallies, LE.assign, size, opt);
  const cc = el('div', 'card'); side.appendChild(cc);
  const errs = probs.filter(function (x) { return x.level === 'err'; });
  cc.appendChild(el('strong', '', 'Checks: ' + errs.length + ' errors, ' + (probs.length - errs.length) + ' warnings'));
  probs.slice().sort(function (a, b) { return (a.level === 'err' ? 0 : 1) - (b.level === 'err' ? 0 : 1) || a.hour - b.hour; }).slice(0, 40).forEach(function (x) { cc.appendChild(el('p', 'prob ' + x.level, (x.level === 'err' ? '✖ ' : '⚠ ') + x.text)); });
  if (probs.length > 40) cc.appendChild(el('p', 'muted', '… and ' + (probs.length - 40) + ' more.'));
  if (!probs.length) cc.appendChild(el('p', 'muted', 'No problems.'));
  drawPlanActions(body);
}


/* the rallies of every hour as short chat messages (see share.js): leader, note, targets of the map and the players */
function feShareItems() {
  const it = [], gen = String(LE.notes.general || '').trim(), map = LE.map || {};
  Plan.HOURS.forEach(function (h) {
    const g = 'Hour ' + h, hd = FDM.hourData(map, h), run = LE.rallies.filter(function (r) { return r.hours.indexOf(h) !== -1; });
    const tg = hd.tg.map(function (k) { return t(FDM.NAME[k] || k); }), pins = hd.pins.map(function (p) { return p.n; }).filter(Boolean);
    if (tg.length || gen) it.push({ label: 'General', group: g, head: 'FLAMEDRAGON H' + h, body: Share.join([tg.length && 'Targets in order: ' + tg.join(' > ') + '.', pins.length && 'Teleport: ' + pins.join(', ') + '.', gen && 'Note: ' + gen]) });
    run.forEach(function (r) {
      const pl = Object.keys(LE.assign[h] || {}).filter(function (k) { return LE.assign[h][k] === r.id; }).map(pById).filter(Boolean).map(function (p) { return p.name; }).sort(function (a, b) { return a.localeCompare(b); });
      const lp = pById(r.id) || { name: r.name }, note = String(LE.notes.rallies[r.id] || '').trim();
      it.push({ label: 'Rally of ' + lp.name, group: g, head: 'H' + h + ' RALLY ' + String(lp.name).toUpperCase(), body: Share.join([r.rule === 'tg8t11' && 'TG8 T11 only.', note && 'Note: ' + note, 'Players (' + pl.length + '): ' + (pl.length ? pl.join(', ') : 'none yet') + '.']) });
    });
    if (!run.length && !tg.length && !gen) it.push({ label: 'Nothing planned', group: g, text: 'FLAMEDRAGON H' + h + ': nothing planned.' });
  });
  return it;
}
function drawPlanActions(body) {
  const nc = el('div', 'card'); body.appendChild(nc); nc.appendChild(el('label', 'lbl', 'General note for everybody'));
  const g = document.createElement('textarea'); g.maxLength = 400; g.rows = 3; g.value = LE.notes.general || ''; g.placeholder = 'Shown on the plan page (meeting time, rules, thanks…)';
  g.addEventListener('input', function () { LE.notes.general = g.value; markDirty(); }); nc.appendChild(g);
  Share.card(body, feShareItems(), { title: 'Share summary', group: LE.shareHour || ('Hour ' + LE.hour), onGroup: function (g) { LE.shareHour = g; } });
  const bar = el('div', 'savebar'); body.appendChild(bar);
  LE.dirtyEl = el('span', 'dirty', 'Unsaved changes'); LE.dirtyEl.hidden = !LE.dirty; bar.appendChild(LE.dirtyEl);
  const save = el('button', 'send', 'Save plan'); save.type = 'button'; save.addEventListener('click', function () { savePlanLE().then(function (ok) { if (ok) say('Plan saved.'); drawLE(); }); });
  const pub = el('button', 'btn', LE.ev.status === 'published' ? 'Publish again' : 'Publish to players'); pub.type = 'button';
  pub.addEventListener('click', function () {
    uiConfirm('Publish the plan? Players will see it on the site.', () => { savePlanLE().then(function (ok) { if (!ok) return drawLE(); return API.rpc('fd_publish', { p_event: LE.id }).then(function () { LE.ev.status = 'published'; say('Published. Players can see the plan now.'); drawLE(); }); })
      .catch(function (e) { say('Not published: ' + e.message, 'err'); drawLE(); }); }); });
  bar.appendChild(save); bar.appendChild(pub);
  if (LE.ev.status === 'published') {
    const un = el('button', 'btn danger', 'Unpublish'); un.type = 'button';
    un.addEventListener('click', function () { uiConfirm('Hide the plan from players?', () => { API.rpc('fd_unpublish', { p_event: LE.id }).then(function () { LE.ev.status = 'closed'; say('Plan hidden.'); drawLE(); }).catch(function (e) { say('Failed: ' + e.message, 'err'); drawLE(); }); }); });
    bar.appendChild(un);
  }
}

const SAVE_ERR = { fd_rally_full: 'A rally has too many players.', fd_rally_not_running: 'A player is placed in an hour the rally does not run.', fd_bad_rally: 'A player is placed in an unknown rally.',
                   fd_leader_is_joiner: 'A rally leader is also placed as a joiner.', fd_bad_plan: 'The plan is too big.', not_allowed: 'You are not allowed to change this plan.' };
function savePlanLE() {
  const rallies = LE.rallies.map(function (r) { return { leader: r.id, rule: r.rule, hours: r.hours.slice().sort() }; });
  const assign = [];
  Plan.HOURS.forEach(function (h) { Object.keys(LE.assign[h]).forEach(function (pid) { assign.push({ reg: pid, hour: h, rally: LE.assign[h][pid] }); }); });
  const rn = {}; Object.keys(LE.notes.rallies).forEach(function (k) { if (LE.rallies.some(function (r) { return r.id === k; })) rn[k] = LE.notes.rallies[k]; });
  return API.rpc('fd_save_plan', { p_event: LE.id, p_rallies: rallies, p_assign: assign, p_notes: { general: LE.notes.general || '', rallies: rn } })
    .then(function () { LE.dirty = false; return LE.mapDirty ? saveMapLE() : true; })
    .catch(function (e) {
      const m = String(e.message || ''); let txt = SAVE_ERR[m] || '';
      if (!txt && /^fd_not_allowed:/.test(m)) txt = 'A player is placed who cannot join (' + (WHY_TXT[m.split(':')[1]] || 'not allowed') + ').';
      say('Not saved. ' + (txt || m), 'err'); return false;
    });
}
