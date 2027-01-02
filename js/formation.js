/* formation.js - Formation test: the player records his own 1v1 tests and sees what works best. Private to the player. */
let FM = null;
function renderFormation(server) {
  const app = document.getElementById('app'); app.textContent = ''; app.classList.add('narrow');
  if (!FM || FM.server !== server) FM = { server: server, tab: 'new', checks: [0, 0, 0, 0, 0, 0], inf: 50, cav: 5, arc: 45, heroes: ['', '', ''], opp: '', note: '', runs: [[], [], [], [], []].map(function () { return ['', '']; }), pick: [], opened: {}, editId: null, oppFilter: '', busy: false };
  app.appendChild(el('p', 'muted', t('loading')));
  DB.communityByNumber(server).then(function (c) {
    if (!c) throw new Error('nosrv'); FM.c = c;
    return API.get('/fm_tests?select=id,inf,cav,arc,heroes,opponent,note,runs,created_at&community_id=eq.' + encodeURIComponent(c.id) + '&order=created_at.desc');
  }).then(function (rows) { FM.tests = rows.map(FMR.prep); drawFormation(); })
    .catch(function (e) { app.textContent = ''; app.appendChild(e.message === 'nosrv' ? el('p', 'msg err', t('srvNotFound')) : loadFail(e)); });
}
function fmCnt(n) { return n === 1 ? t('fmOneTest') : t('fmTestsN', { n: n }); }
function fmResetForm() { FM.editId = null; FM.checks = [0, 0, 0, 0, 0, 0]; FM.runs = [0, 1, 2, 3, 4].map(function () { return ['', '']; }); FM.heroes = ['', '', '']; FM.opp = ''; FM.note = ''; FM.inf = 50; FM.cav = 5; FM.arc = 45; }
function fmEditTest(x) { FM.editId = x.id; FM.checks = [1, 1, 1, 1, 1, 1]; FM.inf = x.inf; FM.cav = x.cav; FM.arc = x.arc; FM.heroes = x.heroes.slice(); FM.opp = x.opponent || ''; FM.note = x.note || ''; FM.runs = x.R.map(function (r) { return [String(r.k), String(r.l)]; }); FM.tab = 'new'; drawFormation(); window.scrollTo(0, 0); }
function fmNum(v) { const s = String(v == null ? '' : v).replace(/[^0-9]/g, ''); return s === '' ? null : Math.min(100000000, Number(s)); }
function fmFmt(x) { return x == null ? '–' : Math.round(x).toLocaleString('en-US'); }
function fmRunsNow() { return FM.runs.map(function (r) { return { k: fmNum(r[0]), l: fmNum(r[1]) }; }); }
function drawFormation() {
  const app = document.getElementById('app'); app.textContent = ''; app.classList.remove('narrow', 'wide'); app.classList.add('wide');
  app.appendChild(el('h1', '', t('navFormation')));
  app.appendChild(el('p', 'muted', t('fmIntro')));
  const tabs = el('div', 'tabs'); tabs.setAttribute('role', 'tablist'); app.appendChild(tabs);
  [['new', 'fmTabNew'], ['res', 'fmTabRes'], ['an', 'fmTabAn'], ['rules', 'fmTabRules']].forEach(function (x) {
    const b = el('button', 'tab', t(x[1])); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(FM.tab === x[0])); b.dataset.tab = x[0];
    b.addEventListener('click', function () { FM.tab = x[0]; drawFormation(); }); tabs.appendChild(b);
  });
  const box = el('div'); app.appendChild(box);
  if (FM.tab === 'new') fmNew(box); else if (FM.tab === 'res') fmResults(box); else if (FM.tab === 'an') fmAnalysis(box); else fmRules(box);
}
/* ---------- new test ---------- */
function fmNew(root) {
  root.className = 'fmcols'; const box = el('div', 'fmleft'); root.appendChild(box); const rbox = el('div', 'fmright'); root.appendChild(rbox);
  if (FM.editId) { const eb = el('div', 'fmbanner fmeditb'); eb.appendChild(el('span', '', '✏️ ' + t('fmEditing'))); const cx = el('button', 'btn small', t('fmCancelEdit')); cx.type = 'button'; cx.addEventListener('click', function () { fmResetForm(); drawFormation(); }); eb.appendChild(cx); box.appendChild(eb); }
  else if (!FM.tests.length) { const bn = el('div', 'fmbanner'); bn.appendChild(el('span', '', t('fmBannerT'))); const go = el('button', 'btn small', t('fmBannerGo')); go.type = 'button'; go.addEventListener('click', function () { FM.tab = 'rules'; drawFormation(); }); bn.appendChild(go); box.appendChild(bn); }
  const c1 = el('div', 'card'); box.appendChild(c1); c1.appendChild(el('strong', '', t('fmStep1'))); c1.appendChild(el('p', 'muted', t('fmLockIntro')));
  const ICO = ['⚔️', '🪖', '⭐', '🏰', '🐾', '🎯'];
  FM.checks.forEach(function (on, i) {
    const l = el('label', 'fmchk'); l.appendChild(el('span', 'fmico', ICO[i])); const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!on; cb.className = 'fmcheck';
    cb.addEventListener('change', function () { FM.checks[i] = cb.checked ? 1 : 0; }); l.appendChild(cb); l.appendChild(el('span', '', t('fmC' + (i + 1)))); c1.appendChild(l);
  });
  const c2 = el('div', 'card'); box.appendChild(c2); c2.appendChild(el('strong', '', t('fmStep2')));
  c2.appendChild(el('label', 'lbl', t('fmRatio')));
  const rr = el('div', 'fmratio'); c2.appendChild(rr); const tot = el('p', 'fmtot'); 
  function upd() { const n = (Number(FM.inf) || 0) + (Number(FM.cav) || 0) + (Number(FM.arc) || 0); tot.textContent = n === 100 ? t('fmTotal', { n: n }) : t('fmTotalBad', { n: n }); tot.className = 'fmtot ' + (n === 100 ? 'ok' : 'bad'); }
  [['inf', 'fmInf'], ['cav', 'fmCav'], ['arc', 'fmArc']].forEach(function (x) {
    const w = el('label', 'fmr'); w.appendChild(el('span', '', t(x[1]))); const i = document.createElement('input'); i.type = 'number'; i.min = 0; i.max = 100; i.step = 1; i.inputMode = 'numeric'; i.value = FM[x[0]]; i.className = 'fm-' + x[0];
    i.addEventListener('input', function () { FM[x[0]] = i.value === '' ? '' : Number(i.value); upd(); }); w.appendChild(i); rr.appendChild(w);
  });
  c2.appendChild(tot); upd();
  c2.appendChild(el('label', 'lbl', t('fmHeroes')));
  const dl = document.createElement('datalist'); dl.id = 'fmheroes'; const seen = {};
  FM.tests.forEach(function (x) { x.heroes.forEach(function (h) { const k = FMR.hkey(h); if (!seen[k]) { seen[k] = 1; const o = document.createElement('option'); o.value = FMR.norm(h); dl.appendChild(o); } }); }); c2.appendChild(dl);
  const hr = el('div', 'fmheroes'); c2.appendChild(hr);
  [0, 1, 2].forEach(function (i) { const inp = document.createElement('input'); inp.type = 'text'; inp.maxLength = 24; inp.placeholder = t('fmHero', { n: i + 1 }); inp.setAttribute('list', 'fmheroes'); inp.className = 'fm-hero'; inp.value = FM.heroes[i]; inp.autocomplete = 'off'; inp.addEventListener('input', function () { FM.heroes[i] = inp.value; }); hr.appendChild(inp); });
  const ol = el('label', 'lbl', t('fmOpp')); c2.appendChild(ol); const oi = document.createElement('input'); oi.type = 'text'; oi.maxLength = 40; oi.placeholder = t('fmOppPh'); oi.className = 'fm-opp'; oi.value = FM.opp; oi.setAttribute('list', 'fmopps');
  const od = document.createElement('datalist'); od.id = 'fmopps'; FMR.opponents(FM.tests).forEach(function (o) { const op = document.createElement('option'); op.value = o; od.appendChild(op); }); c2.appendChild(od);
  oi.addEventListener('input', function () { FM.opp = oi.value; }); c2.appendChild(oi);
  c2.appendChild(el('label', 'lbl', t('fmNote'))); const ni = document.createElement('input'); ni.type = 'text'; ni.maxLength = 80; ni.placeholder = t('fmNotePh'); ni.className = 'fm-note'; ni.value = FM.note; ni.addEventListener('input', function () { FM.note = ni.value; }); c2.appendChild(ni);

  const c3 = el('div', 'card'); rbox.appendChild(c3); c3.appendChild(el('strong', '', t('fmStep3'))); c3.appendChild(el('p', 'muted', t('fmRunsHint'))); c3.appendChild(el('p', 'fmheal', '❤️‍🩹 ' + t('fmHealTip')));
  const grid = el('div', 'fmruns'); c3.appendChild(grid);
  const res = el('div', 'fmres'); c3.appendChild(res);
  function drawRuns() {
    grid.textContent = ''; const st = FMR.stats(fmRunsNow().map(function (r) { return { k: r.k == null ? 0 : r.k, l: r.l == null ? 0 : r.l }; }));
    const head = el('div', 'fmrun fmhead'); head.appendChild(el('span', '', '#')); head.appendChild(el('span', '', t('fmKilled'))); head.appendChild(el('span', '', t('fmLost'))); head.appendChild(el('span', '', 'EI')); head.appendChild(el('span', '', '')); grid.appendChild(head);
    FM.runs.forEach(function (r, i) {
      const row = el('div', 'fmrun'); row.dataset.i = i; row.appendChild(el('span', 'fmn', String(i + 1)));
      [0, 1].forEach(function (j) { const inp = document.createElement('input'); inp.type = 'text'; inp.inputMode = 'numeric'; inp.className = j ? 'fm-lost' : 'fm-killed'; inp.value = r[j]; inp.setAttribute('aria-label', t(j ? 'fmLost' : 'fmKilled') + ' ' + (i + 1));
        inp.addEventListener('input', function () { r[j] = inp.value.replace(/[^0-9]/g, ''); if (r[j] !== inp.value) inp.value = r[j]; live(); }); row.appendChild(inp); });
      const e = el('span', 'fmei'); e.dataset.i = i; row.appendChild(e);
      const rm = el('button', 'fmx', '×'); rm.type = 'button'; rm.title = t('fmRemove'); rm.setAttribute('aria-label', t('fmRemove')); rm.disabled = FM.runs.length <= FMR.MIN_RUNS; rm.addEventListener('click', function () { FM.runs.splice(i, 1); drawRuns(); }); row.appendChild(rm);
      grid.appendChild(row);
    });
    const add = el('button', 'btn small fmadd', t('fmAddRun')); add.type = 'button'; add.disabled = FM.runs.length >= FMR.MAX_RUNS; add.addEventListener('click', function () { FM.runs.push(['', '']); drawRuns(); }); grid.appendChild(add);
    live();
  }
  function live() {
    const rn = fmRunsNow(), st = FMR.stats(rn.map(function (r) { return { k: r.k || 0, l: r.l || 0 }; }));
    const eis = rn.map(function (r) { return r.k != null && r.l ? FMR.ei(r.k, r.l) : null; });
    const full = rn.every(function (r) { return r.k != null && r.l != null && r.l > 0; });
    const real = full ? FMR.stats(rn) : null;
    grid.querySelectorAll('.fmrun:not(.fmhead)').forEach(function (row) {
      const i = Number(row.dataset.i), e = row.querySelector('.fmei'); e.textContent = eis[i] == null ? '–' : FMR.f3(eis[i]); row.classList.remove('hi', 'lo');
      if (real && real.avg != null) { if (i === real.hi) { row.classList.add('hi'); e.title = t('fmHi'); e.textContent += ' ↑'; } if (i === real.lo) { row.classList.add('lo'); e.title = t('fmLo'); e.textContent += ' ↓'; } }
    });
    res.textContent = ''; res.appendChild(el('div', 'fmlbl', t(real && real.low ? 'fmEiTitleLow' : 'fmEiTitle')));
    if (real && real.avg != null) { res.appendChild(el('div', 'fmbig ' + (real.avg > 1 ? 'ok' : 'warn'), FMR.f3(real.avg))); res.appendChild(el('p', 'muted', real.avg > 1 ? t('fmAbove') : t('fmBelow'))); if (!real.low) res.appendChild(el('p', 'muted fmlegend', '↑ ' + t('fmHi') + ' · ↓ ' + t('fmLo'))); }
    else { res.appendChild(el('div', 'fmbig', '–')); res.appendChild(el('p', 'muted', t('fmNeedRuns'))); }
    if (rn.length < FMR.REC_RUNS) res.appendChild(el('p', 'fmfew', '⚠ ' + t('fmFewRuns', { n: rn.length })));
    save.disabled = FM.busy;
  }
  const msg = el('p', 'msg err'); msg.setAttribute('role', 'alert'); msg.hidden = true; c3.appendChild(msg);
  const save = el('button', 'btn fmsave', FM.editId ? t('fmSaveEdit') : t('fmSave')); save.type = 'button'; c3.appendChild(save);
  function say(k) { msg.hidden = false; msg.textContent = t(k); }
  save.addEventListener('click', function () {
    msg.hidden = true;
    if (!FM.checks.every(Boolean)) return say('fmNeedChecks');
    const inf = Number(FM.inf), cav = Number(FM.cav), arc = Number(FM.arc);
    if (!FMR.validRatio(inf, cav, arc)) return say('fmErrRatio');
    const heroes = FM.heroes.map(FMR.norm); if (heroes.some(function (h) { return !h; })) return say('fmNeedHeroes');
    const rn = fmRunsNow(); if (rn.length < FMR.MIN_RUNS || rn.some(function (r) { return r.k == null || r.l == null || r.l <= 0; })) return say('fmNeedRuns');
    if (!FM.editId && FM.tests.length >= 100) return say('fmTooMany');
    FM.busy = true; save.disabled = true;
    const body = { inf: inf, cav: cav, arc: arc, heroes: heroes, opponent: FMR.norm(FM.opp).slice(0, 40), note: FMR.norm(FM.note).slice(0, 80), runs: rn.map(function (r) { return [r.k, r.l]; }) };
    if (FM.editId) {
      const id = FM.editId;
      API.patch('/fm_tests?id=eq.' + encodeURIComponent(id), body).then(function (r) {
        const row = Array.isArray(r) ? r[0] : r; FM.busy = false;
        FM.tests = FM.tests.map(function (x) { return x.id === id ? FMR.prep(Object.assign({}, x, row || body)) : x; });
        fmResetForm(); FM.tab = 'res'; uiToast(t('fmUpdated'), 'ok'); drawFormation();
      }).catch(function () { FM.busy = false; save.disabled = false; say('fmErrSave'); });
      return;
    }
    API.request('POST', '/fm_tests', Object.assign({ community_id: FM.c.id }, body), { Prefer: 'return=representation' }).then(function (r) {
      const row = Array.isArray(r) ? r[0] : r; FM.busy = false;
      FM.tests.unshift(FMR.prep(row || { inf: inf, cav: cav, arc: arc, heroes: heroes, opponent: FM.opp, note: FM.note, runs: rn.map(function (x) { return [x.k, x.l]; }) }));
      fmResetForm(); FM.tab = 'res'; uiToast(t('fmSaved'), 'ok'); drawFormation();
    }).catch(function (e) { FM.busy = false; save.disabled = false; say('fmErrSave'); });
  });
  drawRuns();
}
/* ---------- my results ---------- */
function fmTestTitle(x) { return FMR.ratio(x) + ' · ' + x.heroes.map(FMR.norm).join(', '); }
function fmCopy(x) {
  const txt = FMR.summary(x, t('fmRunsWord'));
  const done = function () { uiToast(t('fmCopied'), 'ok'); };
  const fail = function () { uiToast(t('fmCopyFail'), 'warn'); };
  try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(txt).then(done, fail); return; } } catch (e) {}
  try { const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); ok ? done() : fail(); } catch (e) { fail(); }
}
function fmResults(box) {
  if (!FM.tests.length) { box.appendChild(el('p', 'muted', t('fmNone'))); return; }
  box.appendChild(el('p', 'muted', t('fmSavedN', { n: FM.tests.length }) + ' · ' + t('fmTick2')));
  const cmp = el('div', 'fmcmp'); box.appendChild(cmp);
  FM.tests.forEach(function (x) {
    const c = el('div', 'card fmtest'); box.appendChild(c); c.dataset.id = x.id;
    const h = el('div', 'fmth'); c.appendChild(h);
    const cb = document.createElement('input'); cb.type = 'checkbox'; cb.className = 'fmpick'; cb.checked = FM.pick.indexOf(x.id) !== -1; cb.setAttribute('aria-label', t('fmCompare') + ' ' + fmTestTitle(x));
    cb.addEventListener('change', function () { FM.pick = FM.pick.filter(function (i) { return i !== x.id; }); if (cb.checked) FM.pick.push(x.id); if (FM.pick.length > 2) FM.pick.shift(); drawFormation(); });
    h.appendChild(cb); h.appendChild(el('strong', '', fmTestTitle(x)));
    const ei = el('span', 'chip ' + (x.S.avg == null ? '' : x.S.avg > 1 ? 'ok' : 'warn'), 'EI ' + FMR.f3(x.S.avg)); h.appendChild(ei); if (x.R.length < FMR.REC_RUNS) { const fc = el('span', 'chip warn', '⚠ ' + t('fmFewChip')); fc.title = t('fmFewRuns', { n: x.R.length }); h.appendChild(fc); }
    const meta = [x.opponent ? t('fmVs', { o: x.opponent }) : '', x.R.length + ' ' + t('fmRunsWord'), String(x.created_at || '').slice(0, 10), x.note].filter(Boolean).join(' · '); c.appendChild(el('p', 'muted', meta));
    if (x.S.avg != null) c.appendChild(el('p', 'muted', t('fmKilledN', { n: fmFmt(x.S.kill) }) + ' · ' + t('fmLostN', { n: fmFmt(x.S.lost) })));
    const bar = el('div', 'btnrow'); c.appendChild(bar);
    const sh = el('button', 'btn small fmshow', FM.opened[x.id] ? t('fmHideRuns') : t('fmShowRuns')); sh.type = 'button'; sh.addEventListener('click', function () { FM.opened[x.id] = !FM.opened[x.id]; drawFormation(); }); bar.appendChild(sh);
    const cp = el('button', 'btn small fmcopy', t('fmCopy')); cp.type = 'button'; cp.addEventListener('click', function () { fmCopy(x); }); bar.appendChild(cp);
    const ed = el('button', 'btn small fmedit', t('fmEdit')); ed.type = 'button'; ed.addEventListener('click', function () { fmEditTest(x); }); bar.appendChild(ed);
    const dl = el('button', 'btn small danger fmdel', t('fmDelete')); dl.type = 'button';
    dl.addEventListener('click', function () { uiConfirm(t('fmDeleteQ'), function () { API.del('/fm_tests?id=eq.' + encodeURIComponent(x.id)).then(function () { FM.tests = FM.tests.filter(function (y) { return y.id !== x.id; }); FM.pick = FM.pick.filter(function (i) { return i !== x.id; }); drawFormation(); }).catch(function () { uiToast(t('fmErrSave'), 'warn'); }); }, { danger: true, ok: t('fmDelete'), cancel: t('uiCancel') }); });
    bar.appendChild(dl);
    if (FM.opened[x.id]) {
      const tb = el('table', 'fmtable'); const hd = el('tr'); ['#', t('fmKilled'), t('fmLost'), 'EI'].forEach(function (s) { hd.appendChild(el('th', '', s)); }); tb.appendChild(hd);
      x.R.forEach(function (r, i) { const tr = el('tr', x.S.avg != null ? (i === x.S.hi ? 'hi' : i === x.S.lo ? 'lo' : '') : ''); [String(i + 1), fmFmt(r.k), fmFmt(r.l), FMR.f3(FMR.ei(r.k, r.l)) + (x.S.avg != null && i === x.S.hi ? ' ↑' : x.S.avg != null && i === x.S.lo ? ' ↓' : '')].forEach(function (s) { tr.appendChild(el('td', '', s)); }); tb.appendChild(tr); });
      c.appendChild(tb);
    }
  });
  if (FM.pick.length === 2) {
    const a = FM.tests.filter(function (x) { return x.id === FM.pick[0]; })[0], b = FM.tests.filter(function (x) { return x.id === FM.pick[1]; })[0];
    if (a && b && a.S.avg != null && b.S.avg != null) {
      const v = FMR.compare(a, b), cd = el('div', 'card fmverdict'); const w = v.winner === 'a' ? a : b, l = v.winner === 'a' ? b : a;
      cd.appendChild(el('strong', '', t('fmCompare') + ': ' + fmTestTitle(a) + '  ⇄  ' + fmTestTitle(b)));
      cd.appendChild(el('p', '', v.winner === 'equal' ? t('fmEqual') : t('fmWinner', { a: fmTestTitle(w), x: FMR.f3(w.S.avg), y: FMR.f3(l.S.avg) })));
      cmp.appendChild(cd);
    }
  }
}
/* ---------- analysis ---------- */
function fmAnalysis(box) {
  const ok = FM.tests.filter(function (x) { return x.S.avg != null; });
  if (!ok.length) { box.appendChild(el('p', 'muted', t('fmNoData'))); return; }
  const opps = FMR.opponents(ok);
  if (FM.oppFilter && !opps.some(function (o) { return FMR.hkey(o) === FMR.hkey(FM.oppFilter); })) FM.oppFilter = '';
  if (opps.length) {
    const row = el('div', 'chips fmopps'); box.appendChild(row);
    row.appendChild(swChip(t('fmAllOpp'), !FM.oppFilter, function () { FM.oppFilter = ''; drawFormation(); }));
    opps.forEach(function (o) { row.appendChild(swChip(o, FMR.hkey(FM.oppFilter) === FMR.hkey(o), function () { FM.oppFilter = o; drawFormation(); })); });
  }
  const a = FMR.analysis(ok, FM.oppFilter);
  box.appendChild(el('p', 'muted', t('fmBasedOn', { n: a.tests })));
  if (!FM.oppFilter && opps.length > 1) box.appendChild(el('p', 'msg warn fmmixed', t('fmMixed')));
  if (!a.best) return;
  const h = el('h2', 'sub', t('fmBest')); box.appendChild(h);
  const grid = el('div', 'fmkpis'); box.appendChild(grid);
  function kpi(lbl, f, big, sub) { if (!f) return; const c = el('div', 'card fmkpi'); c.appendChild(el('div', 'fmlbl', t(lbl))); c.appendChild(el('div', 'fmbig2', big)); c.appendChild(el('div', '', f.ratio + ' · ' + f.heroes.join(', '))); c.appendChild(el('div', 'muted', sub)); grid.appendChild(c); }
  kpi('fmKBest', a.best, FMR.f3(a.best.ei), fmCnt(a.best.n));
  kpi('fmKHard', a.hardest, fmFmt(a.hardest && a.hardest.kill), t('fmKilledN', { n: '' }).trim());
  kpi('fmKFew', a.fewest, fmFmt(a.fewest && a.fewest.lost), t('fmLostN', { n: '' }).trim());
  kpi('fmKSteady', a.steady, a.steady && a.steady.spread != null ? '±' + Math.round(a.steady.spread * 100) + '%' : '–', 'EI');
  // formations compared
  const low = el('div', 'fmlow'); box.appendChild(low); const lcol = el('div'), rcol = el('div'); low.appendChild(lcol); low.appendChild(rcol);
  const cf = el('div', 'card'); lcol.appendChild(cf); cf.appendChild(el('strong', '', t('fmForms'))); cf.appendChild(el('p', 'muted', t('fmFormsHint')));
  const mk = Math.max.apply(null, a.forms.map(function (f) { return f.kill; })), ml = Math.max.apply(null, a.forms.map(function (f) { return f.lost; }));
  a.forms.forEach(function (f) {
    const r = el('div', 'fmform'); r.appendChild(el('div', 'fmftitle', f.ratio + ' · ' + f.heroes.join(', ') + '  ·  EI ' + FMR.f3(f.ei) + '  ·  ' + fmCnt(f.n)));
    [['fmDamage', f.kill, mk, 'k'], ['fmLosses', f.lost, ml, 'l']].forEach(function (x) { const b = el('div', 'fmbar ' + x[3]); const i = el('i'); i.style.width = Math.max(2, Math.round(x[1] / x[2] * 100)) + '%'; b.appendChild(i); b.appendChild(el('span', '', t(x[0]) + ' ' + fmFmt(x[1]))); r.appendChild(b); });
    cf.appendChild(r);
  });
  // trios
  const ct = el('div', 'card'); rcol.appendChild(ct); ct.appendChild(el('strong', '', t('fmTrios')));
  if (a.trios.length < 2) ct.appendChild(el('p', 'muted', t('fmTrioOnly')));
  a.trios.forEach(function (x, i) { ct.appendChild(el('div', 'fmtrio' + (i === 0 && a.trios.length > 1 ? ' top' : ''), x.names.join(', ') + ' · EI ' + FMR.f3(x.ei) + ' · ' + fmCnt(x.n))); });
  // heroes
  const ch = el('div', 'card'); rcol.appendChild(ch); ch.appendChild(el('strong', '', t('fmHeroesH'))); ch.appendChild(el('p', 'muted', t('fmHeroesHint', { a: FMR.f3(a.all) })));
  a.heroes.forEach(function (x) { const r = el('div', 'fmhero'); r.appendChild(el('strong', '', x.name)); r.appendChild(el('span', 'chip ' + (x.label === 'above' ? 'ok' : x.label === 'below' ? 'warn' : ''), t(x.label === 'above' ? 'fmAbvA' : x.label === 'below' ? 'fmBelA' : 'fmAvgA'))); r.appendChild(el('span', 'muted', 'EI ' + FMR.f3(x.ei) + ' · ' + t('fmInTests', { c: fmCnt(x.n), k: fmFmt(x.kill) }))); ch.appendChild(r); });
}
function fmRules(box) {
  const hero = el('div', 'fmrhero'); hero.appendChild(el('b', '', t('fmRBanner'))); hero.appendChild(el('span', '', t('fmRBannerS'))); box.appendChild(hero);
  const lc = el('div', 'card'); box.appendChild(lc); lc.appendChild(el('h2', 'fmrh', '🔒 ' + t('fmRLocked')));
  const lk = el('div', 'fmlocks'); lc.appendChild(lk);
  [['⚔️', 1], ['🪖', 2], ['⭐', 3], ['🏰', 4], ['🐾', 5], ['🎯', 6]].forEach(function (x) { const d = el('div', 'fmlock'); d.appendChild(el('span', 'e', x[0])); d.appendChild(el('b', '', t('fmL' + x[1]))); d.appendChild(el('small', '', t('fmL' + x[1] + 's'))); lk.appendChild(d); });
  lc.appendChild(el('p', 'fmheal', '❤️‍🩹 ' + t('fmHealTip')));
  const g = el('div', 'fmrgrid'); box.appendChild(g);
  const c1 = el('div', 'card'); g.appendChild(c1); c1.appendChild(el('h2', 'fmrh', '🔁 ' + t('fmREach')));
  const st = el('div', 'fmsteps'); c1.appendChild(st); [1, 2, 3, 4].forEach(function (i) { const d = el('div', 'fmst'); d.appendChild(el('div', 'n', String(i))); d.appendChild(el('span', '', t('fmS' + i))); st.appendChild(d); });
  const c2 = el('div', 'card'); g.appendChild(c2); c2.appendChild(el('h2', 'fmrh', '📊 ' + t('fmRScore'))); c2.appendChild(el('div', 'fmformula', t('fmFormula')));
  const tri = el('div', 'fmtri'); c2.appendChild(tri); [['g', 'fmAbove1', 'fmWinT'], ['e0', null, 'fmEqualT'], ['r', 'fmBelow1', 'fmLoseT']].forEach(function (x) { const d = el('div', x[0], x[1] ? t(x[1]) : '1.00'); d.appendChild(el('small', '', t(x[2]))); tri.appendChild(d); });
  const c3 = el('div', 'card'); g.appendChild(c3); c3.appendChild(el('h2', 'fmrh', '🍀 ' + t('fmRLuck'))); c3.appendChild(el('p', 'muted', t('fmRLuckS')));
  const sp = el('div', 'fmstrip'); c3.appendChild(sp); [['0.95', 'fmLowest'], ['1.12'], ['1.18'], ['1.20'], ['1.35', 'fmHighest']].forEach(function (x) { const d = el('div', x[1] ? 'x' : '', x[0]); if (x[1]) d.appendChild(el('small', '', t(x[1]))); sp.appendChild(d); });
  const fin = el('div', 'fmfinal', t('fmFinalEi') + ' '); fin.appendChild(el('b', '', '1.167')); c3.appendChild(fin);
  const c4 = el('div', 'card'); g.appendChild(c4); c4.appendChild(el('h2', 'fmrh', '🏅 ' + t('fmRWins')));
  const vs = el('div', 'fmvs'); c4.appendChild(vs); [['fmSetupA', '1.18', 'win'], null, ['fmSetupB', '1.16', '']].forEach(function (x) { if (!x) { vs.appendChild(el('span', '', 'vs')); return; } const d = el('div', 'box ' + x[2]); d.appendChild(el('small', '', t(x[0]))); d.appendChild(el('b', '', x[1])); vs.appendChild(d); });
  c4.appendChild(el('div', 'fmverdict2', t('fmRVerdict')));
  box.appendChild(el('div', 'fmkey', t('fmRClose')));
  const dt = document.createElement('details'); dt.className = 'fmfull'; dt.appendChild(el('summary', '', t('fmRFull'))); for (let i = 1; i <= 5; i++) dt.appendChild(el('p', '', t('fmRules' + i))); box.appendChild(dt);
  const go = el('button', 'btn fmsave', t('fmStartTest')); go.type = 'button'; go.addEventListener('click', function () { FM.tab = 'new'; drawFormation(); window.scrollTo(0, 0); }); box.appendChild(go);
}
