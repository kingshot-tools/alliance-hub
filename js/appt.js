/* appt.js - player page "Ministerial appointments": the request form (questions written by the server owner) and the published schedule of the whole server.
 * Module of the server, off by default. Everything goes through database functions (appt_info, appt_submit, appt_withdraw, appt_schedule). */
const AP = { co: null, info: null, sched: null, day: 1, me: null, msg: null, draft: null };
function renderAppointments(server) {
  const app = document.getElementById('app'); app.textContent = '';
  playerGate(server, app, function (me) {
    app.textContent = ''; AP.me = me; AP.msg = null; AP.draft = null; AP.day = 1;
    app.appendChild(el('h1', '', t('apTitle'))); const box = el('div'); app.appendChild(box); box.appendChild(el('p', 'muted', t('loading')));
    DB.communityByNumber(server).then(function (co) {
      if (!co) throw new Error('nosrv'); AP.co = co;
      return Promise.all([API.rpc('appt_info', { p_community: co.id }), API.rpc('appt_schedule', { p_community: co.id })]);
    }).then(function (x) { AP.info = x[0]; AP.sched = x[1]; apDraw(box); })
      .catch(function (e) { box.textContent = ''; box.appendChild(el('p', 'msg err', e.message === 'nosrv' ? t('srvNotFound') : t('apFail'))); });
  });
}
function apAns(info) { return (info.mine && info.mine.answers) || {}; }
function apDraw(box) {
  box.textContent = ''; const info = AP.info;
  if (!info || !info.ok || !info.enabled) { box.appendChild(el('p', 'muted', t('apNoForm'))); return; }
  box.appendChild(el('p', 'muted', t('apIntro')));
  apFormCard(box, info); apSchedCard(box);
}
function apFormCard(box, info) {
  const c = el('div', 'card'); box.appendChild(c);
  const st = info.state, head = el('div', 'ev-head'); c.appendChild(head);
  head.appendChild(el('strong', '', t('apTitle')));
  head.appendChild(el('span', 'chip ' + (st === 'open' ? 'ok' : ''), st === 'open' ? (info.closes_at ? t('apOpenUntil', { t: fmtUtc(info.closes_at) }) : t('apOpenUntil', { t: '…' })) : st === 'soon' ? t('apOpensAt', { t: fmtUtc(info.opens_at) }) : t('apClosed')));
  if (st !== 'open') { c.appendChild(el('p', 'muted', st === 'soon' ? t('apOpensAt', { t: fmtUtc(info.opens_at) }) : t('apClosed'))); return; }
  if (info.mine) c.appendChild(el('p', 'msg ok', t('apHave')));
  const saved = AP.draft || apAns(info), vals = JSON.parse(JSON.stringify(saved)), fields = {};
  info.questions.forEach(function (q) {
    const row = el('div', 'apq'); c.appendChild(row); const lab = el('label', 'lbl', q.label + (q.required === false ? '' : ' *')); row.appendChild(lab);
    if (q.type === 'number' || q.type === 'text') {
      const i = document.createElement('input'); i.type = 'text'; if (q.type === 'number') i.inputMode = 'decimal'; i.value = vals[q.id] != null ? String(vals[q.id]) : ''; i.maxLength = q.type === 'text' ? 300 : 12;
      i.addEventListener('input', function () { vals[q.id] = i.value; }); row.appendChild(i); lab.htmlFor = i.id = 'apq_' + q.id;
    } else if (q.type === 'yesno' || q.type === 'choice') {
      const s = document.createElement('select'); s.id = 'apq_' + q.id; lab.htmlFor = s.id; s.appendChild(new Option(t('apChoose'), ''));
      (q.type === 'yesno' ? [['yes', t('apYes')], ['no', t('apNo')]] : q.options.map(function (o) { return [o, o]; })).forEach(function (o) { s.appendChild(new Option(o[1], o[0])); });
      s.value = vals[q.id] || ''; s.addEventListener('change', function () { vals[q.id] = s.value; }); row.appendChild(s);
    } else {
      if (q.type === 'times') row.appendChild(el('p', 'hint', t('apTimes')));
      const chips = el('div', 'chips'); row.appendChild(chips); const opts = q.type === 'times' ? ApR.WINDOWS : q.options; vals[q.id] = Array.isArray(vals[q.id]) ? vals[q.id] : [];
      opts.forEach(function (o) {
        const b = el('button', 'chipbtn', q.type === 'times' ? o.replace('-', ':00–') + ':00' : o); b.type = 'button'; b.setAttribute('aria-pressed', String(vals[q.id].indexOf(o) !== -1));
        b.addEventListener('click', function () { const i = vals[q.id].indexOf(o); if (i === -1) vals[q.id].push(o); else vals[q.id].splice(i, 1); b.setAttribute('aria-pressed', String(i === -1)); }); chips.appendChild(b);
      });
    }
    fields[q.id] = q;
  });
  const msg = el('p', 'msg'); msg.hidden = true; msg.setAttribute('role', 'status'); c.appendChild(msg);
  if (AP.msg) { msg.className = 'msg ' + AP.msg.kind; msg.textContent = AP.msg.text; msg.hidden = false; }
  const bar = el('div', 'row'); c.appendChild(bar);
  const send = el('button', 'btn', info.mine ? t('apSaveAgain') : t('apSend')); send.type = 'button'; bar.appendChild(send);
  send.addEventListener('click', function () {
    const out = {};
    for (let i = 0; i < info.questions.length; i++) {
      const q = info.questions[i], v = vals[q.id]; let empty = v == null || v === '' || (Array.isArray(v) && !v.length);
      if (empty) { if (q.required === false) continue; return apSay(msg, 'err', t('apMissing', { q: q.label })); }
      if (q.type === 'number') { const n = Number(String(v).replace(',', '.')); if (!isFinite(n) || n < 0 || n > 10000000) return apSay(msg, 'err', t('apBad', { q: q.label })); out[q.id] = n; } else out[q.id] = v;
    }
    send.disabled = true; AP.draft = vals;
    API.rpc('appt_submit', { p_community: AP.co.id, p_answers: out }).then(function (r) {
      if (!r || !r.ok) { send.disabled = false; const q = r && r.question ? (fields[r.question] || {}).label : ''; return apSay(msg, 'err', r && (r.error === 'missing') ? t('apMissing', { q: q }) : r && r.error === 'closed' ? t('apClosed') : q ? t('apBad', { q: q }) : t('apFail')); }
      return API.rpc('appt_info', { p_community: AP.co.id }).then(function (i) { AP.info = i; AP.draft = null; AP.msg = { kind: 'ok', text: t('apSent') }; apDraw(box); });
    }).catch(function () { send.disabled = false; apSay(msg, 'err', t('apFail')); });
  });
  if (info.mine) {
    const w = el('button', 'btn ghost', t('apWithdraw')); w.type = 'button'; bar.appendChild(w);
    w.addEventListener('click', function () { w.disabled = true; API.rpc('appt_withdraw', { p_community: AP.co.id }).then(function () { return API.rpc('appt_info', { p_community: AP.co.id }); }).then(function (i) { AP.info = i; AP.draft = null; AP.msg = { kind: 'ok', text: t('apWithdrawn') }; apDraw(box); }).catch(function () { w.disabled = false; apSay(msg, 'err', t('apFail')); }); });
  }
}
function apSay(msg, kind, text) { msg.className = 'msg ' + kind; msg.textContent = text; msg.hidden = false; }
/* the published schedule: only booked slots are listed, one block per position, one day at a time */
function apSchedCard(box) {
  const s = AP.sched, c = el('div', 'card'); box.appendChild(c); c.appendChild(el('strong', '', t('apSchedTitle')));
  if (!s || !s.ok || !s.published) { c.appendChild(el('p', 'muted', t('apNoSched'))); return; }
  c.appendChild(el('p', 'hint', t('apSchedHint') + (s.published_at ? ' ' + fmtUtc(s.published_at) : '')));
  const me = String((AP.me && AP.me.name) || window.PL_NAME || '').toLowerCase(), mine = [];
  s.positions.forEach(function (p) { [1, 2, 3, 4, 5].forEach(function (d) { const m = (s.published[p.key] || {})[d] || {}; Object.keys(m).map(Number).sort(function (a, b) { return a - b; }).forEach(function (sl) { if (me && String(m[sl]).toLowerCase() === me) mine.push({ d: d, sl: sl, p: p.name }); }); }); });
  const mc = el('div', 'apmine'); c.appendChild(mc); mc.appendChild(el('strong', '', t('apMine')));
  if (!mine.length) mc.appendChild(el('p', 'muted', t('apNoMine'))); else mine.forEach(function (x) { mc.appendChild(el('p', 'me', t('apD' + x.d) + ' ' + ApR.slotLabel(x.sl) + ' UTC · ' + x.p)); });
  const days = el('div', 'chips'); c.appendChild(days);
  [1, 2, 3, 4, 5].forEach(function (d) { const b = el('button', 'chipbtn', t('apD' + d)); b.type = 'button'; b.setAttribute('aria-pressed', String(AP.day === d)); b.addEventListener('click', function () { AP.day = d; apDraw(box); }); days.appendChild(b); });
  let any = false;
  s.positions.forEach(function (p) {
    const m = (s.published[p.key] || {})[AP.day] || {}, ks = Object.keys(m).map(Number).sort(function (a, b) { return a - b; }); if (!ks.length) return; any = true;
    const blk = el('div', 'apblock'); c.appendChild(blk); blk.appendChild(el('strong', '', p.name)); if (p.note) blk.appendChild(el('p', 'hint', p.note));
    ks.forEach(function (sl) { const r = el('div', 'aprow' + (me && String(m[sl]).toLowerCase() === me ? ' mine' : '')); r.appendChild(el('span', 'apt', ApR.slotLabel(sl))); r.appendChild(el('span', '', m[sl])); blk.appendChild(r); });
  });
  if (!any) c.appendChild(el('p', 'muted', t('apNothingDay')));
}
