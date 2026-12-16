/* transfers.js - Transfer season (English only, leadership and the transfer manager).
 * Tabs: Our list (private scouting table per alliance and season), Merged list, Invites (transfer manager / owner), Settings (alliance rules; the owner also manages seasons).
 * The database decides who sees what (tr_* tables); this file only draws it. */
let TRS = null;
const TR_ST = { scouted: ['Scouted', 's1'], approved: ['Approved', 's2'], invited: ['Invite sent', 's3'], arrived: ['Arrived', 's4'] };
const TR_COLS = 'id,season_id,alliance_id,name,player_id,power,server,alliance_now,data,note,status,created_at';
function trErr(e) { return e && e.status === 401 ? 'Please log in again.' : (e && e.message) || 'failed'; }
function trPower(v) { const m = String(v == null ? '' : v).trim().replace(/,/g, '').match(/^([0-9]*\.?[0-9]+)\s*([KkMmBb]?)$/); if (!m) return null; return Math.round(Number(m[1]) * ({ '': 1, K: 1e3, M: 1e6, B: 1e9 }[m[2].toUpperCase()])); }
function trFmt(n) { if (n == null) return ''; n = Number(n); return n >= 1e9 ? (n / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K' : String(n); }

function renderTransfers(server, mode) {
  const app = document.getElementById('app'); app.textContent = ''; app.classList.add('wide');
  const go = function () {
    const bk = el('a', 'back', mode === 'lead' ? 'Leadership' : 'Home'); bk.href = mode === 'lead' ? '#/' + server + '/lead' : '#/' + server + '/'; app.appendChild(bk);
    app.appendChild(el('h1', '', 'Transfer season'));
    const box = el('div'); app.appendChild(box); box.appendChild(el('p', 'muted', t('loading')));
    trLoad(server, mode).then(function () { box.remove(); trDraw(); }).catch(function (e) { box.textContent = ''; box.appendChild(el('p', 'msg err', e.message === 'nosrv' ? t('srvNotFound') : trErr(e))); });
  };
  if (mode === 'lead') leadGate(app, go); else API.hasSession().then(function (ok) { if (ok) go(); else { app.appendChild(el('h1', '', 'Transfer season')); loginForm(app, { keep: true }, route); } });
}
function trLoad(server, mode) {
  return DB.communityByNumber(server).then(function (c) {
    if (!c) throw new Error('nosrv');
    return Promise.all([DB.alliances(c.id), API.rpc('can_manage', { p_community: c.id, p_alliance: null }), API.rpc('is_owner', { p_community: c.id }).catch(function () { return false; }),
      API.get('/tr_seasons?select=*&community_id=eq.' + encodeURIComponent(c.id) + '&order=starts_on.desc'), API.get('/tr_settings?select=*&community_id=eq.' + encodeURIComponent(c.id))]).then(function (x) {
      return Promise.all(x[0].map(function (a) { return x[1] ? true : API.rpc('can_manage', { p_community: c.id, p_alliance: a.id }).catch(function () { return false; }); })).then(function (oks) {
        const old = TRS && TRS.server === server ? TRS : {};
        TRS = { server: server, mode: mode, c: c, all: x[0], mine: x[0].filter(function (a, i) { return oks[i]; }), owner: !!x[2], seasons: x[3], settings: {}, tab: old.tab, aid: old.aid, sid: old.sid, msg: old.msg || null, q: '' };
        x[4].forEach(function (s) { TRS.settings[s.alliance_id] = s; });
        const uid = API.user && API.user.id; TRS.isMgr = TRS.seasons.some(function (s) { return s.manager_user === uid; });
        if (!TRS.seasons.length && !TRS.owner && !TRS.mine.length) throw new Error('This account has no access to the transfer season.');
        const today = new Date().toISOString().slice(0, 10), cur = TRS.seasons.filter(function (s) { return s.starts_on <= today && s.ends_on >= today; })[0] || TRS.seasons[0];
        if (!TRS.sid || !TRS.seasons.some(function (s) { return s.id === TRS.sid; })) TRS.sid = cur ? cur.id : null;
        if (!TRS.aid || !TRS.mine.some(function (a) { return a.id === TRS.aid; })) TRS.aid = TRS.mine[0] ? TRS.mine[0].id : null;
        return trLoadSeason();
      });
    });
  });
}
function trLoadSeason() {
  TRS.cands = []; TRS.alloc = {}; TRS.used = {}; TRS.counts = {};
  if (!TRS.sid) return Promise.resolve();
  const q = encodeURIComponent(TRS.sid);
  return Promise.all([API.get('/tr_cands?select=' + TR_COLS + '&season_id=eq.' + q + '&order=created_at.desc'), API.get('/tr_alloc?select=alliance_id,tickets&season_id=eq.' + q),
    API.rpc('tr_used', { p_season: TRS.sid }).catch(function () { return []; }), API.rpc('tr_counts', { p_season: TRS.sid }).catch(function () { return []; })]).then(function (y) {
    TRS.cands = y[0]; y[1].forEach(function (a) { TRS.alloc[a.alliance_id] = a.tickets; }); (y[2] || []).forEach(function (u) { TRS.used[u.alliance_id] = u.used; }); (y[3] || []).forEach(function (k) { TRS.counts[k.cand_id] = k; });
  });
}
function trSeason() { return TRS.seasons.filter(function (s) { return s.id === TRS.sid; })[0]; }
function trAlTag(id) { const a = TRS.all.filter(function (x) { return x.id === id; })[0]; return a ? a.tag : '?'; }
function trSay(text, kind) { TRS.msg = text ? { text: text, kind: kind || 'ok' } : null; if (text) uiToast(text, kind); }
function trReload() { return trLoadSeason().then(trDraw); }

function trDraw() {
  const app = document.getElementById('app'); let host = document.getElementById('trhost'); if (host) host.remove(); host = el('div'); host.id = 'trhost'; app.appendChild(host);
  const S = trSeason(), isMgr = !!S && (S.manager_user === (API.user && API.user.id) || TRS.owner);
  const tabs = []; if (TRS.mine.length) tabs.push(['list', 'Our list'], ['merged', 'Merged list']);
  if (TRS.isMgr || TRS.owner) tabs.push(['mgr', 'Invites']);
  if (TRS.mine.length || TRS.owner) tabs.push(['set', 'Settings']);
  if (!TRS.tab || !tabs.some(function (x) { return x[0] === TRS.tab; })) TRS.tab = tabs[0][0];
  if (TRS.seasons.length) {
    const sr = el('div', 'btnrow'); host.appendChild(sr); sr.appendChild(el('label', 'lbl', 'Season')); const sel = document.createElement('select'); sel.setAttribute('aria-label', 'Season');
    TRS.seasons.forEach(function (s) { sel.appendChild(new Option(s.name + ' (' + s.starts_on + ' to ' + s.ends_on + ')', s.id)); }); sel.value = TRS.sid; sr.appendChild(sel);
    sel.addEventListener('change', function () { TRS.sid = sel.value; trReload(); });
  } else host.appendChild(el('p', 'msg', TRS.owner ? 'No season yet. Create the first one in Settings.' : 'The server owner has not created a transfer season yet.'));
  const tb = el('div', 'tabs'); host.appendChild(tb);
  tabs.forEach(function (x) { const b = el('button', 'tab', x[1]); b.type = 'button'; b.setAttribute('aria-selected', String(TRS.tab === x[0])); b.addEventListener('click', function () { TRS.tab = x[0]; TRS.msg = null; trDraw(); }); tb.appendChild(b); });
  if (TRS.msg) { const m = el('p', 'msg ' + TRS.msg.kind, TRS.msg.text); m.setAttribute('role', 'status'); host.appendChild(m); }
  const body = el('div'); host.appendChild(body);
  ({ list: trListTab, merged: trMergedTab, mgr: trMgrTab, set: trSetTab }[TRS.tab])(body, S, isMgr);
}

function trTable(rows, opt) {
  const wrap = el('div', 'trscroll'), tbl = document.createElement('table'); tbl.className = 'trtbl'; wrap.appendChild(tbl);
  const head = ['Name', 'Player ID', 'Power', 'Server', 'Alliance now'].concat(opt.by ? ['Recruited by'] : [], ['Status'], opt.act ? [''] : []);
  const tr0 = document.createElement('tr'); head.forEach(function (h) { const th = document.createElement('th'); th.textContent = h; tr0.appendChild(th); }); tbl.appendChild(tr0);
  const cnt = {}; (opt.dupRows || []).forEach(function (r) { cnt[r.player_id] = (cnt[r.player_id] || 0) + 1; });
  rows.forEach(function (r) {
    const tr = document.createElement('tr'), dup = opt.dup && cnt[r.player_id] > 1; if (dup) tr.className = 'trdup';
    const nm = document.createElement('td'); nm.className = 'trname'; const a = el('button', 'linkbtn', r.name); a.type = 'button'; if (opt.open) a.addEventListener('click', function () { opt.open(r); }); nm.appendChild(a);
    if (dup) nm.appendChild(el('span', 'chip warn', 'duplicate')); tr.appendChild(nm);
    [r.player_id, trFmt(r.power), r.server || '', r.alliance_now || ''].concat(opt.by ? [trAlTag(r.alliance_id)] : []).forEach(function (v) { const td = document.createElement('td'); td.textContent = v; tr.appendChild(td); });
    const st = document.createElement('td'); st.appendChild(el('span', 'trb ' + TR_ST[r.status][1], TR_ST[r.status][0] + (r.status === 'scouted' && opt.need ? ' ' + ((TRS.counts[r.id] || { n: 0 }).n) + '/' + opt.need(r) : ''))); tr.appendChild(st);
    if (opt.act) { const td = document.createElement('td'); const x = opt.act(r); if (x) td.appendChild(x); tr.appendChild(td); }
    tbl.appendChild(tr);
  });
  if (!rows.length) { const tr = document.createElement('tr'), td = document.createElement('td'); td.colSpan = head.length; td.className = 'muted'; td.textContent = 'Nobody here yet.'; tr.appendChild(td); tbl.appendChild(tr); }
  return wrap;
}
function trNeed(r) { const s = TRS.settings[r.alliance_id]; return s ? s.approvals : 1; }
function trBtn(label, cls, fn) { const b = el('button', 'btn small ' + (cls || ''), label); b.type = 'button'; b.addEventListener('click', function () { b.disabled = true; fn(); }); return b; }
function trRpc(fn, id, okText) {
  API.rpc(fn, { p_cand: id }).then(function (r) {
    if (!r || !r.ok) throw new Error({ not_allowed: 'Not allowed.', wrong_status: 'That candidate is not in the right status.', no_tickets_server: 'No tickets left for the server.', no_tickets_alliance: 'This alliance has no tickets left.' }[r && r.error] || 'Not done.');
    trSay(typeof okText === 'function' ? okText(r) : okText); return trReload();
  }).catch(function (e) { trSay(trErr(e), 'err'); trDraw(); });
}

function trListTab(body, S) {
  if (!S) return;
  const al = TRS.mine.filter(function (a) { return a.id === TRS.aid; })[0] || TRS.mine[0];
  if (TRS.mine.length > 1) { const row = el('div', 'chips'); TRS.mine.forEach(function (a) { row.appendChild(swChip(a.tag, a.id === al.id, function () { TRS.aid = a.id; trDraw(); })); }); body.appendChild(row); }
  const rows = TRS.cands.filter(function (r) { return r.alliance_id === al.id; });
  const st = el('div', 'card'); body.appendChild(st); const sr = el('div', 'trstats'); st.appendChild(sr);
  [[rows.length, 'candidates'], [rows.filter(function (r) { return r.status === 'scouted'; }).length, 'waiting for approval'], [rows.filter(function (r) { return r.status !== 'scouted'; }).length, 'approved or beyond']].forEach(function (x) { const d = el('div', 'trstat'); d.appendChild(el('b', '', String(x[0]))); d.appendChild(document.createTextNode(x[1])); sr.appendChild(d); });
  const c = el('div', 'card'); body.appendChild(c); const h = el('div', 'ev-head'); c.appendChild(h);
  const sset = TRS.settings[al.id]; h.appendChild(el('strong', '', al.tag + ' list'));
  h.appendChild(el('span', 'chip', sset && sset.share ? 'shared with the other alliances' : 'private to ' + al.tag));
  const q = document.createElement('input'); q.type = 'search'; q.placeholder = 'Search name or ID'; q.value = TRS.q; q.setAttribute('aria-label', 'Search'); h.appendChild(q);
  const add = el('button', 'btn', '+ Add candidate'); add.type = 'button'; add.addEventListener('click', function () { trCard(null, al); }); h.appendChild(add);
  const holder = el('div'); c.appendChild(holder);
  const draw = function () { holder.textContent = ''; const k = TRS.q.trim().toLowerCase(); const list = k ? rows.filter(function (r) { return r.name.toLowerCase().indexOf(k) !== -1 || r.player_id.indexOf(k) !== -1; }) : rows;
    holder.appendChild(trTable(list, { open: function (r) { trCard(r, al); }, need: trNeed, act: function (r) {
      return r.status === 'scouted' ? trBtn((TRS.counts[r.id] && TRS.counts[r.id].mine) ? 'Approved by you' : 'Approve', '', function () { trRpc('tr_approve', r.id, function (x) { return x.status === 'approved' ? r.name + ' is approved.' : 'Approval ' + x.count + ' of ' + x.need + '.'; }); }) : null; } })); };
  q.addEventListener('input', function () { TRS.q = q.value; draw(); }); draw();
  c.appendChild(el('p', 'hint', 'Approval needs ' + (sset && sset.approvals === 0 ? 'nobody: new candidates are approved at once' : (sset ? sset.approvals : 1) + ' leader(s)') + '. Change it in Settings. Tap a name to open the card.'));
}

function trMergedTab(body, S) {
  if (!S) return; const c = el('div', 'card'); body.appendChild(c);
  c.appendChild(el('strong', '', 'Merged list')); c.appendChild(el('p', 'hint', 'Your lists and the lists other alliances chose to share. Orange rows have the same player ID in more than one alliance: both stay, so the manager can decide.'));
  const rows = TRS.cands.slice().sort(function (a, b) { return a.player_id < b.player_id ? -1 : a.player_id > b.player_id ? 1 : 0; });
  c.appendChild(trTable(rows, { by: true, dup: true, dupRows: rows, open: function (r) { const al = TRS.mine.filter(function (a) { return a.id === r.alliance_id; })[0]; if (al) trCard(r, al); } }));
}

function trMgrTab(body, S, isMgr) {
  if (!S) return;
  const used = Object.keys(TRS.used).reduce(function (n, k) { return n + TRS.used[k]; }, 0);
  const c = el('div', 'card'); body.appendChild(c); c.appendChild(el('strong', '', 'Tickets'));
  const sr = el('div', 'trstats'); c.appendChild(sr);
  [[S.tickets, 'for the server'], [used, 'invites sent'], [Math.max(0, S.tickets - used), 'left']].forEach(function (x) { const d = el('div', 'trstat'); d.appendChild(el('b', '', String(x[0]))); d.appendChild(document.createTextNode(x[1])); sr.appendChild(d); });
  TRS.all.forEach(function (a) {
    const u = TRS.used[a.id] || 0, q = TRS.alloc[a.id]; const r = el('div', 'trrow'); c.appendChild(r);
    r.appendChild(el('span', '', a.tag + ': ' + u + ' used of ' + (q == null ? 'no limit' : q)));
    if (isMgr) { const i = document.createElement('input'); i.type = 'number'; i.min = 0; i.max = 5000; i.value = q == null ? '' : q; i.placeholder = 'tickets'; i.setAttribute('aria-label', 'Tickets for ' + a.tag); r.appendChild(i);
      const s = trBtn('Set', 'ghost', function () { const v = i.value === '' ? null : Math.max(0, Math.min(5000, Math.floor(Number(i.value)))); const p = v == null ? API.del('/tr_alloc?season_id=eq.' + S.id + '&alliance_id=eq.' + a.id) : API.request('POST', '/tr_alloc?on_conflict=season_id,alliance_id', { season_id: S.id, alliance_id: a.id, tickets: v }, { Prefer: 'resolution=merge-duplicates,return=minimal' });
        p.then(function () { trSay('Saved.'); return trReload(); }).catch(function (e) { trSay('Not saved: ' + trErr(e), 'err'); trDraw(); }); }); r.appendChild(s); }
    const bar = el('div', 'trbar'); const fill = el('i'); fill.style.width = (q ? Math.min(100, u / q * 100) : 0) + '%'; bar.appendChild(fill); c.appendChild(bar);
  });
  const l = el('div', 'card'); body.appendChild(l); l.appendChild(el('strong', '', 'Players approved by the alliances'));
  const rows = TRS.cands.filter(function (r) { return r.status !== 'scouted'; });
  l.appendChild(trTable(rows, { by: true, dup: true, dupRows: rows, act: function (r) {
    if (!isMgr) return null;
    if (r.status === 'approved') return trBtn('Send invite', '', function () { trRpc('tr_invite', r.id, 'Invite sent to ' + r.name + '.'); });
    const w = el('span'); if (r.status === 'invited') w.appendChild(trBtn('Arrived', '', function () { trRpc('tr_arrived', r.id, r.name + ' arrived.'); })); w.appendChild(trBtn('Undo', 'ghost', function () { trRpc('tr_undo', r.id, 'Undone.'); })); return w; } }));
  l.appendChild(el('p', 'hint', 'You see only candidates the alliance leadership approved. "Send invite" is blocked when the alliance or the server has no tickets left.'));
}

function trSetTab(body, S) {
  TRS.mine.forEach(function (al) {
    const s = TRS.settings[al.id] || { approvals: 1, share: false, fields: ['Kills', 'Hero level'] }, c = el('div', 'card'); body.appendChild(c); c.appendChild(el('strong', '', al.tag + ' rules'));
    c.appendChild(el('label', 'lbl', 'Leaders who must approve a candidate')); const sel = document.createElement('select');
    [[0, 'None: candidates are approved at once'], [1, '1 leader'], [2, '2 leaders'], [3, '3 leaders']].forEach(function (o) { sel.appendChild(new Option(o[1], o[0])); }); sel.value = s.approvals; c.appendChild(sel);
    const lab = el('label', 'chk'); const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!s.share; lab.appendChild(cb); lab.appendChild(document.createTextNode(' Let the other alliances of the server see our list (they cannot change it)')); c.appendChild(lab);
    c.appendChild(el('label', 'lbl', 'Extra fields on the candidate card (one per line)')); const ta = document.createElement('textarea'); ta.rows = 4; ta.value = s.fields.join('\n'); c.appendChild(ta);
    c.appendChild(trBtn('Save ' + al.tag + ' rules', '', function () {
      const f = ta.value.split('\n').map(function (x) { return x.trim().slice(0, 30); }).filter(function (x, i, a) { return x && a.indexOf(x) === i; }).slice(0, 20);
      API.request('POST', '/tr_settings?on_conflict=alliance_id', { alliance_id: al.id, community_id: TRS.c.id, approvals: Number(sel.value), share: cb.checked, fields: f, updated_at: new Date().toISOString() }, { Prefer: 'resolution=merge-duplicates,return=minimal' })
        .then(function () { trSay('Saved.'); return API.get('/tr_settings?select=*&community_id=eq.' + encodeURIComponent(TRS.c.id)).then(function (x) { TRS.settings = {}; x.forEach(function (r) { TRS.settings[r.alliance_id] = r; }); trDraw(); }); })
        .catch(function (e) { trSay('Not saved: ' + trErr(e), 'err'); trDraw(); }); }));
  });
  if (!TRS.owner) return;
  const c = el('div', 'card'); body.appendChild(c); c.appendChild(el('strong', '', 'Seasons (server owner)'));
  c.appendChild(el('p', 'hint', 'Create the transfer weeks. Name the transfer manager (the King of that period) about two days before it starts. He needs an account on this server.'));
  TRS.seasons.forEach(function (s) {
    const r = el('div', 'trseason'); c.appendChild(r); r.appendChild(el('b', '', s.name)); r.appendChild(el('span', 'muted', ' ' + s.starts_on + ' to ' + s.ends_on + ', ' + s.tickets + ' tickets'));
    const row = el('div', 'btnrow'); r.appendChild(row); const mi = document.createElement('input'); mi.type = 'text'; mi.maxLength = 40; mi.placeholder = 'Manager in-game name'; mi.value = s.manager_name || ''; mi.setAttribute('aria-label', 'Transfer manager'); row.appendChild(mi);
    row.appendChild(trBtn('Set manager', 'ghost', function () { API.rpc('tr_set_manager', { p_season: s.id, p_name: mi.value }).then(function (x) { if (!x || !x.ok) throw new Error(x && x.error === 'no_account' ? 'No account with that name on this server.' : 'Not allowed.'); s.manager_name = x.name; s.manager_user = x.name ? 'x' : null; trSay(x.name ? 'Manager: ' + x.name : 'Manager removed.'); return trLoad(TRS.server, TRS.mode).then(trDraw); }).catch(function (e) { trSay(trErr(e), 'err'); trDraw(); }); }));
    const ti = document.createElement('input'); ti.type = 'number'; ti.min = 0; ti.max = 5000; ti.value = s.tickets; ti.setAttribute('aria-label', 'Tickets for the server'); row.appendChild(ti);
    row.appendChild(trBtn('Set tickets', 'ghost', function () { API.patch('/tr_seasons?id=eq.' + s.id, { tickets: Math.max(0, Math.min(5000, Math.floor(Number(ti.value) || 0))) }).then(function () { trSay('Saved.'); return trLoad(TRS.server, TRS.mode).then(trDraw); }).catch(function (e) { trSay(trErr(e), 'err'); trDraw(); }); }));
    row.appendChild(trBtn('Delete season', 'danger', function () { uiConfirm('Delete the season "' + s.name + '" and every candidate list in it?', function () { API.del('/tr_seasons?id=eq.' + s.id).then(function () { trSay('Season deleted.'); TRS.sid = null; return trLoad(TRS.server, TRS.mode).then(trDraw); }).catch(function (e) { trSay(trErr(e), 'err'); trDraw(); }); }); }));
  });
  const n = el('div', 'trseason'); c.appendChild(n); n.appendChild(el('b', '', 'New season'));
  const nm = document.createElement('input'); nm.type = 'text'; nm.maxLength = 60; nm.placeholder = 'Name, e.g. Transfer week, February'; const d1 = document.createElement('input'); d1.type = 'date'; const d2 = document.createElement('input'); d2.type = 'date';
  const tk = document.createElement('input'); tk.type = 'number'; tk.min = 0; tk.max = 5000; tk.placeholder = 'Tickets for the server';
  [nm, d1, d2, tk].forEach(function (i) { n.appendChild(i); });
  n.appendChild(trBtn('Create season', '', function () {
    if (nm.value.trim().length < 2 || !d1.value || !d2.value || d2.value < d1.value) { trSay('Give a name and the dates (the end is not before the start).', 'err'); return trDraw(); }
    API.request('POST', '/tr_seasons', { community_id: TRS.c.id, name: nm.value.trim(), starts_on: d1.value, ends_on: d2.value, tickets: Math.max(0, Math.floor(Number(tk.value) || 0)) }, { Prefer: 'return=representation' })
      .then(function (r) { TRS.sid = r[0].id; trSay('Season created.'); return trLoad(TRS.server, TRS.mode).then(trDraw); }).catch(function (e) { trSay('Not created: ' + trErr(e), 'err'); trDraw(); }); }));
}

/* candidate card (modal): fixed fields, the alliance's own fields, a screenshot that can be read, remove */
function trCard(r, al) {
  const S = trSeason(), sset = TRS.settings[al.id] || { fields: ['Kills', 'Hero level'] }, fields = sset.fields || [];
  const O = r ? { name: r.name, player_id: r.player_id, power: r.power == null ? '' : trFmt(r.power), server: r.server || '', alliance_now: r.alliance_now || '', note: r.note || '', data: Object.assign({}, r.data || {}), shot: null }
              : { name: '', player_id: '', power: '', server: '', alliance_now: '', note: '', data: {}, shot: null };
  const veil = el('div', 'trveil'); veil.setAttribute('role', 'dialog'); veil.setAttribute('aria-modal', 'true'); document.body.appendChild(veil);
  const close = function () { veil.remove(); }; veil.addEventListener('click', function (e) { if (e.target === veil) close(); });
  const m = el('div', 'trmodal'); veil.appendChild(m);
  const hd = el('div', 'ev-head'); m.appendChild(hd); hd.appendChild(el('h2', '', r ? r.name : 'New candidate')); const cl = el('button', 'btn ghost small', 'Close'); cl.type = 'button'; cl.addEventListener('click', close); hd.appendChild(cl);
  const two = el('div', 'trtwo'); m.appendChild(two); const left = el('div'), right = el('div'); two.appendChild(left); two.appendChild(right);
  const inputs = {};
  function fld(label, key, store, opt) { const l = el('label', 'lbl', label); const i = document.createElement('input'); i.type = 'text'; i.maxLength = (opt && opt.max) || 40; i.value = store === 'data' ? (O.data[key] || '') : O[key]; if (opt && opt.chk) i.className = 'chk'; i.addEventListener('input', function () { if (store === 'data') O.data[key] = i.value; else O[key] = i.value; }); l.appendChild(i); left.appendChild(l); inputs[key] = i; return i; }
  fld('Name', 'name'); fld('Player ID', 'player_id', null, { max: 20 }); fld('Power (like 182M or 1.2B)', 'power', null, { max: 14 }); fld('Server now', 'server', null, { max: 12 }); fld('Alliance now', 'alliance_now', null, { max: 20 });
  fields.forEach(function (f) { fld(f, f, 'data'); }); fld('Note', 'note', null, { max: 300 });
  const drop = el('div', 'kvdrop'); right.appendChild(drop); drop.appendChild(el('p', 'hint', 'Screenshot of the player profile (optional). It is shrunk and kept on the card.'));
  const fi = document.createElement('input'); fi.type = 'file'; fi.accept = 'image/*'; fi.hidden = true; fi.setAttribute('aria-label', 'Screenshot'); drop.appendChild(fi);
  const pb = el('button', 'btn small', 'Choose a picture'); pb.type = 'button'; pb.addEventListener('click', function () { fi.click(); }); drop.appendChild(pb);
  const pv = el('div', 'kvprev'); drop.appendChild(pv); let file = null;
  const rd = el('button', 'btn small', 'Read the stats from the screenshot'); rd.type = 'button'; rd.disabled = true; drop.appendChild(rd); const note = el('p', 'hint', ''); drop.appendChild(note);
  if (r) API.get('/tr_cands?select=shot&id=eq.' + encodeURIComponent(r.id)).then(function (x) { if (x[0] && x[0].shot && !O.shot) { const im = document.createElement('img'); im.src = x[0].shot; im.alt = ''; pv.textContent = ''; pv.appendChild(im); O.keep = true; } }).catch(function () {});
  fi.addEventListener('change', function () { const f = fi.files && fi.files[0]; if (!f) return; file = f; rd.disabled = false; kvmShrink(f).then(function (d) { O.shot = d; pv.textContent = ''; const im = document.createElement('img'); im.src = d; im.alt = ''; pv.appendChild(im); }).catch(function (e) { note.textContent = e.message; }); });
  rd.addEventListener('click', function () {
    if (!file) return; rd.disabled = true; note.textContent = 'Reading… the first time the reader is downloaded (about 10 MB).';
    kvmOcr(file, function (p) { note.textContent = 'Reading… ' + p + '%'; }).then(function (text) {
      const stats = ['Power', 'Player ID', 'ID'].concat(fields), res = KVO.parse(text, stats);
      if (res.name && !O.name) { O.name = res.name; inputs.name.value = O.name; }
      if (res.vals.Power) { O.power = res.vals.Power; inputs.power.value = O.power; }
      const pid = res.vals['Player ID'] || res.vals.ID; if (pid && !O.player_id) { O.player_id = pid.replace(/\D/g, ''); inputs.player_id.value = O.player_id; }
      fields.forEach(function (f) { if (res.vals[f]) { O.data[f] = res.vals[f]; inputs[f].value = res.vals[f]; } });
      Object.keys(res.flags).forEach(function (k) { const i = k === 'Power' ? inputs.power : inputs[k]; if (i) { i.classList.add('chk'); i.title = res.flags[k]; } });
      note.textContent = 'Found ' + res.found + ' value(s). Yellow = please check. Nothing is saved until you press Save.'; rd.disabled = false;
    }).catch(function (e) { rd.disabled = false; note.textContent = 'Could not read the screenshot: ' + (e.message || 'error') + '. You can type the values by hand.'; });
  });
  if (r) { const stt = el('p', '', ''); stt.appendChild(el('b', '', 'Status: ')); stt.appendChild(el('span', 'trb ' + TR_ST[r.status][1], TR_ST[r.status][0])); right.appendChild(stt); }
  const msg = el('p', 'msg err'); msg.hidden = true; m.appendChild(msg);
  const row = el('div', 'btnrow'); m.appendChild(row);
  const save = el('button', 'btn', 'Save'); save.type = 'button'; row.appendChild(save);
  save.addEventListener('click', function () {
    const nm = O.name.trim(), pid = O.player_id.trim(), pw = O.power.trim() === '' ? null : trPower(O.power);
    if (!nm || !pid) { msg.textContent = 'Name and player ID are needed.'; msg.hidden = false; return; }
    if (pw === null && O.power.trim() !== '') { msg.textContent = 'Power looks wrong. Write it like 182M or 1.2B.'; msg.hidden = false; return; }
    const body = { name: nm, player_id: pid, power: pw, server: O.server.trim() || null, alliance_now: O.alliance_now.trim() || null, note: O.note.trim() || null, data: O.data };
    if (O.shot) body.shot = O.shot; save.disabled = true;
    const p = r ? API.patch('/tr_cands?id=eq.' + encodeURIComponent(r.id), body) : API.request('POST', '/tr_cands', Object.assign(body, { season_id: S.id, community_id: TRS.c.id, alliance_id: al.id }), { Prefer: 'return=minimal' });
    p.then(function () { close(); trSay(r ? 'Saved.' : 'Candidate added.'); return trReload(); })
      .catch(function (e) { save.disabled = false; msg.textContent = /duplicate|unique|23505/i.test((e && e.message) || '') || (e && e.status === 409) ? 'This player ID is already in your list for this season.' : 'Not saved: ' + trErr(e); msg.hidden = false; });
  });
  if (r) { const del = el('button', 'btn danger', 'Remove from the list'); del.type = 'button'; row.appendChild(del);
    del.addEventListener('click', function () { uiConfirm('Remove ' + r.name + ' from the list?', function () { API.del('/tr_cands?id=eq.' + encodeURIComponent(r.id)).then(function () { close(); trSay(r.name + ' removed.'); return trReload(); }).catch(function (e) { msg.textContent = 'Not removed: ' + trErr(e); msg.hidden = false; }); }); }); }
  inputs.name.focus();
}
