/* leadappt.js - leadership page "Appointments" (English only): requests, schedule, and (server owner only) the settings.
 * Shared by all alliances of the server. Rules and planning helpers are in apptrules.js. */
const LA = { server: 0, co: null, info: null, reqs: [], plan: {}, pub: null, pubAt: null, tab: 'req', pos: null, day: 1, msg: null, dirty: false, cfg: null };
function renderLeadAppt(server) {
  const app = document.getElementById('app'); app.textContent = '';
  leadGate(app, function () {
    LA.server = server; LA.tab = LA.tab || 'req'; LA.msg = null; LA.dirty = false;
    const bk = el('a', 'back', 'Leadership'); bk.href = '#/' + server + '/lead'; app.appendChild(bk);
    app.appendChild(el('h1', '', 'Appointments')); const box = el('div'); app.appendChild(box); box.appendChild(el('p', 'muted', t('loading')));
    DB.communityByNumber(server).then(function (co) {
      if (!co) throw new Error('nosrv'); LA.co = co;
      return Promise.all([API.rpc('appt_info', { p_community: co.id }), API.rpc('appt_requests_list', { p_community: co.id }), API.rpc('appt_plan_get', { p_community: co.id })]);
    }).then(function (x) {
      if (!x[0].ok || !x[0].leader) throw new Error('This login is not leadership of server ' + server + '.');
      LA.info = x[0]; LA.reqs = (x[1] && x[1].rows) || []; LA.plan = (x[2] && x[2].draft) || {}; LA.pub = x[2] && x[2].published; LA.pubAt = x[2] && x[2].published_at;
      LA.cfg = JSON.parse(JSON.stringify({ questions: x[0].questions, positions: x[0].positions, rules: x[0].rules || { maxSlots: 1, fallback: false } }));
      const on = LA.cfg.positions.filter(function (p) { return p.on; }); if (!LA.pos || !on.some(function (p) { return p.key === LA.pos; })) LA.pos = on[0] ? on[0].key : null;
      box.remove(); laDraw(app);
    }).catch(function (e) { box.textContent = ''; box.appendChild(el('p', 'msg err', e.message === 'nosrv' ? t('srvNotFound') : (e.message || 'Could not load.'))); });
  });
}
function laDraw(app) {
  let host = document.getElementById('lahost'); if (host) host.remove(); host = el('div'); host.id = 'lahost'; app.appendChild(host); app.classList.add('wide');
  const info = LA.info, tabs = el('div', 'tabs'); host.appendChild(tabs);
  [['req', 'Requests (' + LA.reqs.length + ')'], ['plan', 'Schedule'], ['set', 'Settings']].forEach(function (x) {
    const b = el('button', 'tab', x[1]); b.type = 'button'; b.setAttribute('aria-selected', String(LA.tab === x[0])); b.addEventListener('click', function () { LA.tab = x[0]; LA.msg = null; laDraw(app); }); tabs.appendChild(b);
  });
  if (!info.enabled) host.appendChild(el('p', 'msg warn', 'Appointments are switched off for this server. ' + (info.owner ? 'Turn them on in Settings.' : 'The server owner turns them on in Settings.')));
  else host.appendChild(el('p', 'muted', 'Window: ' + (info.opens_at ? fmtUtc(info.opens_at) : 'not set') + ' to ' + (info.closes_at ? fmtUtc(info.closes_at) : 'not set') + ' (' + info.state + ').'));
  if (LA.msg) { const m = el('p', 'msg ' + LA.msg.kind, LA.msg.text); m.setAttribute('role', 'status'); host.appendChild(m); }
  const body = el('div', 'leadbody'); host.appendChild(body);
  ({ req: laReq, plan: laPlan, set: laSet }[LA.tab])(body, app);
}
function laSay(kind, text) { LA.msg = { kind: kind, text: text }; }
function laAns(q, a) {
  const v = a[q.id]; if (v == null) return '–';
  if (q.type === 'yesno') return v === 'yes' ? 'Yes' : 'No';
  if (q.type === 'times') return v.map(function (w) { return w.split('-')[0] + '–' + w.split('-')[1]; }).join(', ');
  if (Array.isArray(v)) return v.join(', ');
  return String(v);
}
function laPlanned(name) { const c = ApR.counts(LA.plan); return c[name] || 0; }
/* ---------------------------------------------------------------- requests */
function laReq(body) {
  const c = el('div', 'card'); body.appendChild(c); c.appendChild(el('strong', '', 'Requests of all alliances'));
  c.appendChild(el('p', 'hint', 'Sorted by the rules of the server: players who pass the "must" questions first, then the ranking questions, then who answered first. Only leadership of this server sees this.'));
  if (!LA.reqs.length) { c.appendChild(el('p', 'muted', 'No requests yet.')); return; }
  const q = LA.cfg.questions, wrap = el('div', 'apscroll'), tb = document.createElement('table'); c.appendChild(wrap); tb.className = 'apreq'; wrap.appendChild(tb);
  const hr = document.createElement('tr'); ['#', 'Player', 'Alliance'].concat(q.map(function (x) { return x.label; }), ['Status']).forEach(function (h) { hr.appendChild(el('th', '', h)); }); tb.appendChild(hr);
  ApR.order(LA.reqs, q).forEach(function (o, i) {
    const tr = document.createElement('tr'); if (!o.ok) tr.className = 'bad'; tb.appendChild(tr);
    [String(i + 1), o.r.name, o.r.tag || '–'].concat(q.map(function (x) { return laAns(x, o.r.answers || {}); })).forEach(function (v) { tr.appendChild(el('td', '', v)); });
    const n = laPlanned(o.r.name), st = el('td'); tr.appendChild(st);
    st.appendChild(el('span', 'chip ' + (o.ok ? 'ok' : ''), o.ok ? (n ? 'Planned' : 'Waiting') : 'Not eligible')); if (!o.ok) st.appendChild(el('div', 'hint', o.why.join('; ')));
  });
}
/* ---------------------------------------------------------------- schedule */
function laPlan(body, app) {
  const cfg = LA.cfg, on = cfg.positions.filter(function (p) { return p.on; });
  const c = el('div', 'card'); body.appendChild(c); c.appendChild(el('strong', '', 'Schedule'));
  if (!on.length) { c.appendChild(el('p', 'muted', 'No position is switched on. The server owner chooses them in Settings.')); return; }
  const pos = on.filter(function (p) { return p.key === LA.pos; })[0] || on[0]; LA.pos = pos.key;
  const row = el('div', 'row'); c.appendChild(row); const ps = document.createElement('select'); ps.setAttribute('aria-label', 'Position');
  on.forEach(function (p) { ps.appendChild(new Option(p.name, p.key)); }); ps.value = pos.key; ps.addEventListener('change', function () { LA.pos = ps.value; laDraw(app); }); row.appendChild(ps);
  const chips = el('div', 'chips'); c.appendChild(chips);
  [1, 2, 3, 4, 5].forEach(function (d) { if (pos.days.indexOf(d) === -1) return; const b = el('button', 'chipbtn', ApR.DAYS[d - 1] + (laDayCount(pos.key, d) ? ' (' + laDayCount(pos.key, d) + ')' : '')); b.type = 'button'; b.setAttribute('aria-pressed', String(LA.day === d)); b.addEventListener('click', function () { LA.day = d; laDraw(app); }); chips.appendChild(b); });
  if (pos.days.indexOf(LA.day) === -1) LA.day = pos.days[0] || 1;
  if (pos.note) c.appendChild(el('p', 'hint', pos.note));
  const ord = ApR.order(LA.reqs, cfg.questions), grid = el('div', 'apgrid'); c.appendChild(grid);
  for (let s = pos.from; s < pos.to; s++) {
    if (pos.days.indexOf(LA.day) === -1) break;
    const cur = ApR.get(LA.plan, pos.key, LA.day, s); grid.appendChild(el('span', 'apt', ApR.slotLabel(s)));
    const sel = document.createElement('select'); sel.setAttribute('aria-label', ApR.slotLabel(s)); sel.appendChild(new Option('Free', ''));
    let seen = false; ord.forEach(function (o) { const nm = o.r.name; if (nm === cur) seen = true; sel.appendChild(new Option(nm + (o.r.tag ? ' (' + o.r.tag + ')' : '') + (o.ok ? '' : ' – not eligible'), nm)); });
    if (cur && !seen) sel.appendChild(new Option(cur, cur)); sel.value = cur;
    sel.addEventListener('change', function () { ApR.set(LA.plan, pos.key, LA.day, s, sel.value); LA.dirty = true; laBar(app); laDraw(app); });
    grid.appendChild(sel);
  }
  const bad = ApR.overs(LA.plan, cfg.rules.maxSlots || 1), bn = Object.keys(bad);
  if (bn.length) c.appendChild(el('p', 'msg warn', 'Check: ' + bn.map(function (n) { return n + ' ' + bad[n]; }).join('; ') + '.'));
  const bar = el('div', 'row'); c.appendChild(bar);
  const sug = el('button', 'btn ghost', 'Suggest automatically'); sug.type = 'button'; bar.appendChild(sug);
  sug.addEventListener('click', function () { const r = ApR.suggest(LA.reqs, cfg, LA.plan); LA.plan = r.plan; LA.dirty = true; laSay('ok', r.added ? 'Filled ' + r.added + ' free slots by the rules (all positions and days). What you placed by hand was kept. Check it, then Save.' : 'Nothing to fill: no free slot has an eligible player who fits.'); laDraw(app); });
  const clr = el('button', 'btn ghost', 'Clear ' + pos.name + ' ' + ApR.DAYS[LA.day - 1]); clr.type = 'button'; bar.appendChild(clr);
  clr.addEventListener('click', function () { if (LA.plan[pos.key]) { delete LA.plan[pos.key][LA.day]; if (!Object.keys(LA.plan[pos.key]).length) delete LA.plan[pos.key]; } LA.dirty = true; laDraw(app); });
  const pc = el('div', 'card'); body.appendChild(pc); pc.appendChild(el('strong', '', 'Publish'));
  const same = LA.pub && JSON.stringify(LA.pub) === JSON.stringify(LA.plan);
  pc.appendChild(el('p', 'muted', LA.pub ? (same ? 'Players see this schedule now (published ' + fmtUtc(LA.pubAt) + ').' : 'Players see an older version (published ' + fmtUtc(LA.pubAt) + '). Publish again to update it.') : 'Players cannot see the schedule yet.'));
  const pr = el('div', 'row'); pc.appendChild(pr);
  const save = el('button', 'btn', LA.dirty ? 'Save draft' : 'Draft saved'); save.type = 'button'; save.disabled = !LA.dirty; pr.appendChild(save);
  const pub = el('button', 'btn', LA.pub ? 'Publish again' : 'Publish'); pub.type = 'button'; pr.appendChild(pub);
  save.addEventListener('click', function () { laSave(app, false); }); pub.addEventListener('click', function () { laSave(app, true); });
  if (LA.pub) { const un = el('button', 'btn ghost', 'Unpublish'); un.type = 'button'; pr.appendChild(un); un.addEventListener('click', function () { API.rpc('appt_publish', { p_community: LA.co.id, p_on: false }).then(function () { LA.pub = null; LA.pubAt = null; laSay('ok', 'Unpublished. Players do not see the schedule.'); laDraw(app); }); }); }
}
function laBar() {}
function laDayCount(key, d) { return Object.keys(((LA.plan[key] || {})[d]) || {}).length; }
function laSave(app, publish) {
  API.rpc('appt_plan_save', { p_community: LA.co.id, p_draft: LA.plan }).then(function (r) {
    if (!r || !r.ok) throw new Error('The schedule is not valid.'); LA.dirty = false;
    return publish ? API.rpc('appt_publish', { p_community: LA.co.id, p_on: true }).then(function () { LA.pub = JSON.parse(JSON.stringify(LA.plan)); LA.pubAt = new Date().toISOString(); laSay('ok', 'Published. Players of the server can see it.'); }) : laSay('ok', 'Draft saved. Players do not see it until you publish.');
  }).then(function () { laDraw(app); }).catch(function (e) { laSay('err', 'Not saved: ' + (e.message || 'failed')); laDraw(app); });
}
/* ---------------------------------------------------------------- settings (server owner) */
const LA_ERR = { not_owner: 'Only the server owner can change the settings.', bad_questions: 'Check the questions: every question needs a name, choices need at least two options, and there can be only one "preferred times" question.', bad_rules: 'Check the rules.', bad_positions: 'Check the positions: name, days, and the start must be before the end.', bad_times: 'The closing time must be after the opening time.', bad_config: 'Check the settings.' };
function laSet(body, app) {
  const info = LA.info, own = info.owner, cfg = JSON.parse(JSON.stringify(LA.cfg)); let enabled = info.enabled, opens = info.opens_at, closes = info.closes_at;
  const dis = !own; if (!own) body.appendChild(el('p', 'msg warn', 'Only the server owner can change these settings. You can see them here.'));
  const c1 = el('div', 'card'); body.appendChild(c1); c1.appendChild(el('strong', '', 'Module'));
  const lb = el('label', 'chk'); const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = enabled; cb.disabled = dis; lb.appendChild(cb); lb.appendChild(document.createTextNode(' Appointments enabled for server ' + LA.server)); c1.appendChild(lb);
  cb.addEventListener('change', function () { enabled = cb.checked; });
  c1.appendChild(el('p', 'hint', 'Off by default. When on, players see the Appointments page and the form while it is open.'));
  c1.appendChild(el('label', 'lbl', 'Form opens (UTC)')); const o = document.createElement('input'); o.type = 'datetime-local'; o.value = toLocalUtc(opens); o.disabled = dis; c1.appendChild(o);
  c1.appendChild(el('label', 'lbl', 'Form closes (UTC)')); const cl = document.createElement('input'); cl.type = 'datetime-local'; cl.value = toLocalUtc(closes); cl.disabled = dis; c1.appendChild(cl);
  /* questions */
  const c2 = el('div', 'card'); body.appendChild(c2); c2.appendChild(el('strong', '', 'Form questions'));
  c2.appendChild(el('p', 'hint', 'Players answer these. "Rank" sorts the requests (the first ranking question counts most). "Must be yes" removes players from the automatic suggestion. "Preferred times" lets players choose 2-hour windows.'));
  const qbox = el('div'); c2.appendChild(qbox);
  function drawQ() {
    qbox.textContent = '';
    cfg.questions.forEach(function (q, i) {
      const r = el('div', 'apq2'); qbox.appendChild(r);
      const lab = document.createElement('input'); lab.type = 'text'; lab.value = q.label; lab.maxLength = 90; lab.disabled = dis; lab.setAttribute('aria-label', 'Question ' + (i + 1)); lab.addEventListener('input', function () { q.label = lab.value; }); r.appendChild(lab);
      const ty = document.createElement('select'); ty.disabled = dis; ty.setAttribute('aria-label', 'Type');
      [['number', 'Number'], ['yesno', 'Yes / no'], ['choice', 'One choice'], ['multi', 'Several choices'], ['text', 'Short text'], ['times', 'Preferred times']].forEach(function (x) { ty.appendChild(new Option(x[1], x[0])); }); ty.value = q.type;
      ty.addEventListener('change', function () { q.type = ty.value; delete q.rank; delete q.must; delete q.min; if ((q.type === 'choice' || q.type === 'multi') && !q.options) q.options = ['Option 1', 'Option 2']; drawQ(); }); r.appendChild(ty);
      const rule = document.createElement('select'); rule.disabled = dis; rule.setAttribute('aria-label', 'Rule');
      if (q.type === 'number') { [['', 'No rule'], ['high', 'Rank: high first'], ['low', 'Rank: low first']].forEach(function (x) { rule.appendChild(new Option(x[1], x[0])); }); rule.value = q.rank || ''; rule.addEventListener('change', function () { if (rule.value) q.rank = rule.value; else delete q.rank; }); }
      else if (q.type === 'yesno') { [['', 'No rule'], ['yes', 'Must be yes']].forEach(function (x) { rule.appendChild(new Option(x[1], x[0])); }); rule.value = q.must || ''; rule.addEventListener('change', function () { if (rule.value) q.must = rule.value; else delete q.must; }); }
      else { rule.appendChild(new Option(q.type === 'times' ? 'Used to place' : 'Show only', '')); rule.disabled = true; }
      r.appendChild(rule);
      const act = el('div', 'row'); r.appendChild(act);
      const mk = function (txt, lab2, fn) { const b = el('button', 'btn small ghost', txt); b.type = 'button'; b.disabled = dis; b.setAttribute('aria-label', lab2); b.addEventListener('click', fn); act.appendChild(b); };
      mk('↑', 'Move up', function () { if (i > 0) { cfg.questions.splice(i - 1, 0, cfg.questions.splice(i, 1)[0]); drawQ(); } });
      mk('↓', 'Move down', function () { if (i < cfg.questions.length - 1) { cfg.questions.splice(i + 1, 0, cfg.questions.splice(i, 1)[0]); drawQ(); } });
      mk('Remove', 'Remove question', function () { cfg.questions.splice(i, 1); drawQ(); });
      if (q.type === 'choice' || q.type === 'multi') { const op = document.createElement('input'); op.type = 'text'; op.value = (q.options || []).join(', '); op.disabled = dis; op.setAttribute('aria-label', 'Options, separated by commas'); op.placeholder = 'Options, separated by commas'; op.style.gridColumn = '1 / -1'; op.addEventListener('input', function () { q.options = op.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean); }); r.appendChild(op); }
      if (q.type === 'number') { const mn = document.createElement('input'); mn.type = 'text'; mn.inputMode = 'decimal'; mn.value = q.min != null ? q.min : ''; mn.disabled = dis; mn.placeholder = 'Minimum to be eligible (optional)'; mn.setAttribute('aria-label', 'Minimum'); mn.style.gridColumn = '1 / -1'; mn.addEventListener('input', function () { const n = Number(mn.value); if (mn.value.trim() !== '' && isFinite(n)) q.min = n; else delete q.min; }); r.appendChild(mn); }
      const rq = el('label', 'chk'); const rcb = document.createElement('input'); rcb.type = 'checkbox'; rcb.checked = q.required !== false; rcb.disabled = dis; rq.appendChild(rcb); rq.appendChild(document.createTextNode(' Players must answer')); rq.style.gridColumn = '1 / -1'; rcb.addEventListener('change', function () { q.required = rcb.checked; }); r.appendChild(rq);
    });
  }
  drawQ();
  const qb = el('div', 'row'); c2.appendChild(qb);
  const add = el('button', 'btn ghost', 'Add question'); add.type = 'button'; add.disabled = dis; qb.appendChild(add);
  add.addEventListener('click', function () { let n = 1; const ids = cfg.questions.map(function (x) { return x.id; }); while (ids.indexOf('q' + n) !== -1) n++; cfg.questions.push({ id: 'q' + n, label: 'New question', type: 'number', required: true }); drawQ(); });
  const tpl = el('button', 'btn ghost', 'Use the server 657 template'); tpl.type = 'button'; tpl.disabled = dis; qb.appendChild(tpl);
  tpl.addEventListener('click', function () { cfg.questions = JSON.parse(JSON.stringify(LA_TEMPLATE)); drawQ(); });
  /* rules */
  const c3 = el('div', 'card'); body.appendChild(c3); c3.appendChild(el('strong', '', 'Rules for the automatic suggestion'));
  c3.appendChild(el('label', 'lbl', 'Slots one player can get in total')); const mx = document.createElement('input'); mx.type = 'text'; mx.inputMode = 'numeric'; mx.value = String(cfg.rules.maxSlots || 1); mx.disabled = dis; mx.style.maxWidth = '90px'; mx.addEventListener('input', function () { cfg.rules.maxSlots = Math.max(1, Math.min(10, parseInt(mx.value, 10) || 1)); }); c3.appendChild(mx);
  const fl = el('label', 'chk'); const fcb = document.createElement('input'); fcb.type = 'checkbox'; fcb.checked = !!cfg.rules.fallback; fcb.disabled = dis; fl.appendChild(fcb); fl.appendChild(document.createTextNode(' If nobody wants a time, give it to the best ranked player anyway')); c3.appendChild(fl); fcb.addEventListener('change', function () { cfg.rules.fallback = fcb.checked; });
  c3.appendChild(el('p', 'hint', 'The suggestion only fills free slots. It never changes what you placed by hand. Positions are filled in the order below, slots in time order.'));
  /* positions */
  const c4 = el('div', 'card'); body.appendChild(c4); c4.appendChild(el('strong', '', 'Positions'));
  c4.appendChild(el('p', 'hint', 'Switch on the positions you use, and choose the days and hours when each one is planned (UTC, 30-minute slots, Monday to Friday). The order is the order of the automatic suggestion.'));
  const pbox = el('div'); c4.appendChild(pbox);
  function drawP() {
    pbox.textContent = '';
    cfg.positions.forEach(function (p, i) {
      const r = el('div', 'card'); pbox.appendChild(r);
      const l = el('label', 'chk'); const on = document.createElement('input'); on.type = 'checkbox'; on.checked = p.on; on.disabled = dis; l.appendChild(on); l.appendChild(el('strong', '', ' ' + p.name)); r.appendChild(l); on.addEventListener('change', function () { p.on = on.checked; });
      const note = document.createElement('input'); note.type = 'text'; note.value = p.note || ''; note.maxLength = 200; note.disabled = dis; note.placeholder = 'What it gives (shown to players)'; note.setAttribute('aria-label', p.name + ' note'); note.addEventListener('input', function () { p.note = note.value; }); r.appendChild(note);
      const dr = el('div', 'chips'); r.appendChild(dr);
      [1, 2, 3, 4, 5].forEach(function (d) { const b = el('button', 'chipbtn', ApR.DAYS[d - 1]); b.type = 'button'; b.disabled = dis; b.setAttribute('aria-pressed', String(p.days.indexOf(d) !== -1)); b.addEventListener('click', function () { const k = p.days.indexOf(d); if (k === -1) p.days.push(d); else p.days.splice(k, 1); p.days.sort(); b.setAttribute('aria-pressed', String(k === -1)); }); dr.appendChild(b); });
      const tr = el('div', 'aprange'); r.appendChild(tr); tr.appendChild(el('span', 'muted', 'From'));
      const f = document.createElement('select'), tt = document.createElement('select'); f.disabled = tt.disabled = dis;
      for (let s = 0; s < 48; s++) f.appendChild(new Option(ApR.slotLabel(s).slice(0, 5), s)); for (let s = 1; s <= 48; s++) tt.appendChild(new Option(ApR.slotLabel(s - 1).slice(6), s));
      f.value = p.from; tt.value = p.to; f.setAttribute('aria-label', 'From'); tt.setAttribute('aria-label', 'To'); f.addEventListener('change', function () { p.from = Number(f.value); }); tt.addEventListener('change', function () { p.to = Number(tt.value); });
      tr.appendChild(f); tr.appendChild(el('span', 'muted', 'to')); tr.appendChild(tt);
      const mv = el('div', 'aprange'); r.appendChild(mv);
      [['↑', -1], ['↓', 1]].forEach(function (x) { const b = el('button', 'btn small ghost', x[0]); b.type = 'button'; b.disabled = dis; b.setAttribute('aria-label', x[1] < 0 ? 'Move up' : 'Move down'); b.addEventListener('click', function () { const j = i + x[1]; if (j >= 0 && j < cfg.positions.length) { cfg.positions.splice(j, 0, cfg.positions.splice(i, 1)[0]); drawP(); } }); mv.appendChild(b); });
    });
  }
  drawP();
  if (!own) return;
  const sv = el('button', 'btn', 'Save settings'); sv.type = 'button'; body.appendChild(sv);
  sv.addEventListener('click', function () {
    const a = fromLocalUtc(o.value), b = fromLocalUtc(cl.value);
    if (enabled && !a && !b) { laSay('warn', 'Set when the form opens and closes. Until then players cannot send a request.'); }
    if (a && b && b <= a) { laSay('err', LA_ERR.bad_times); return laDraw(document.getElementById('app')); }
    sv.disabled = true;
    API.rpc('appt_settings_save', { p_community: LA.co.id, p_enabled: enabled, p_opens: a, p_closes: b, p_questions: cfg.questions, p_rules: cfg.rules, p_positions: cfg.positions }).then(function (r) {
      if (!r || !r.ok) { sv.disabled = false; laSay('err', LA_ERR[r && r.error] || 'Not saved.'); return laDraw(document.getElementById('app')); }
      return API.rpc('appt_info', { p_community: LA.co.id }).then(function (i) { LA.info = i; LA.cfg = JSON.parse(JSON.stringify({ questions: i.questions, positions: i.positions, rules: i.rules })); if (!LA.msg) laSay('ok', 'Settings saved.'); laDraw(document.getElementById('app')); });
    }).catch(function () { sv.disabled = false; laSay('err', 'Not saved. Try again.'); laDraw(document.getElementById('app')); });
  });
}
const LA_TEMPLATE = [
  { id: 'q1', label: 'Training speedups (days)', type: 'number', required: true, rank: 'high' }, { id: 'q2', label: 'Construction speedups (days)', type: 'number', required: true },
  { id: 'q3', label: 'Research speedups (days)', type: 'number', required: true }, { id: 'q4', label: 'Enough resources for the full period?', type: 'yesno', required: true, must: 'yes' },
  { id: 'q5', label: 'Available for the castle battle?', type: 'yesno', required: true, must: 'yes' }, { id: 'q6', label: 'On the voice call?', type: 'yesno', required: true },
  { id: 'q7', label: 'Preferred times (UTC)', type: 'times', required: false }];
