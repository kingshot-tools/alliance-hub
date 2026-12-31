/* profile.js - the profile page (#/<server>/me), the small pictures on lists, and alliance move requests */
const Faces = {
  map: {}, at: {}, srv: null,
  load: function (server) {                         // gives back a promise; the pictures stay in Faces.map by name key
    if (!server) return Promise.resolve({});
    if (Faces.at[server] && Date.now() - Faces.at[server] < 60000) return Promise.resolve(Faces.map[server] || {});
    return API.rpc('pl_faces', { p_server: server }).then(function (m) { Faces.map[server] = m || {}; Faces.at[server] = Date.now(); return Faces.map[server]; }).catch(function () { return {}; });
  },
  el: function (server, key, name, big) {          // a round picture, or the first letter when there is none
    const src = (Faces.map[server] || {})[key];
    const b = el('span', 'face' + (big ? ' big' : ''));
    if (src && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+\/=]+$/.test(src)) { const im = document.createElement('img'); im.src = src; im.alt = ''; b.appendChild(im); }
    else { b.classList.add('none'); b.textContent = String(name || '?').trim().charAt(0).toUpperCase(); }
    return b;
  }
};
/* a chosen picture becomes a 128px picture and a 48px thumbnail (both jpeg, small) */
function profileImages(file) {
  return new Promise(function (ok, no) {
    if (!file || !/^image\//.test(file.type)) { no(new Error('Choose a picture file.')); return; }
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = function () {
      function make(S, max) {
        const c = document.createElement('canvas'); c.width = S; c.height = S; const g = c.getContext('2d'), k = Math.max(S / im.width, S / im.height);
        g.fillStyle = '#101826'; g.fillRect(0, 0, S, S); g.drawImage(im, (S - im.width * k) / 2, (S - im.height * k) / 2, im.width * k, im.height * k);
        let q = 0.85, d = c.toDataURL('image/jpeg', q); while (d.length > max && q > 0.3) { q -= 0.1; d = c.toDataURL('image/jpeg', q); }
        return d.length > max ? null : d;
      }
      URL.revokeObjectURL(url);
      const a = make(128, 29000), th = make(48, 5800);
      if (!a || !th) { no(new Error('That picture is too detailed. Try a simpler one.')); return; }
      ok({ avatar: a, thumb: th });
    };
    im.onerror = function () { URL.revokeObjectURL(url); no(new Error('That file could not be read as a picture.')); };
    im.src = url;
  });
}
const PF = { msg: null };
function renderProfile(server) {
  const app = document.getElementById('app'); app.textContent = ''; app.classList.add('narrow');
  if (!API.user) { app.appendChild(el('p', 'msg err', t('pfLogin'))); const a = el('a', 'btn', t('navLogin')); a.href = '#/' + server + '/'; app.appendChild(a); return; }
  app.appendChild(el('p', 'muted', t('loading')));
  Promise.all([API.rpc('profile_me', { p_server: server }), API.rpc('pl_me', { p_server: server }), DB.communityByNumber(server), API.rpc('pl_move_mine', { p_server: server }).catch(function () { return []; })]).then(function (x) {
    PF.me = x[0] || {}; PF.pl = x[1] || {}; PF.c = x[2]; PF.moves = x[3] || []; PF.server = server;
    return DB.alliances(PF.c.id).then(function (al) { PF.al = al; return DB.events(PF.c.id); }).then(function (ev) { PF.ev = ev.filter(function (e) { return e.status !== 'draft'; }); return Faces.load(server); });
  }).then(function () { drawProfile(); }).catch(function (e) { app.textContent = ''; app.appendChild(loadFail(e)); });
}
function drawProfile() {
  const app = document.getElementById('app'); app.textContent = ''; app.classList.add('narrow', 'profwide');
  const server = PF.server, st = PF.pl.status, leader = st === 'leader', name = PF.me.name || PF.pl.name || ((API.user && API.user.user_metadata && API.user.user_metadata.name) || String((API.user && API.user.email) || '').split('@')[0]) || '';
  const back = el('a', 'back', t('back')); back.href = '#/' + server + '/'; app.appendChild(back);
  if (PF.msg) { app.appendChild(el('p', 'msg ' + PF.msg.kind, PF.msg.text)); PF.msg = null; }
  const hero = el('div', 'card prof-hero'); app.appendChild(hero);
  const pic = el('div', 'prof-pic'); hero.appendChild(pic);
  const big = el('span', 'face huge'); pic.appendChild(big);
  if (PF.me.avatar && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+\/=]+$/.test(PF.me.avatar)) { const im = document.createElement('img'); im.src = PF.me.avatar; im.alt = ''; big.appendChild(im); }
  else { big.classList.add('none'); big.textContent = String(name || '?').charAt(0).toUpperCase(); }
  const file = document.createElement('input'); file.type = 'file'; file.accept = 'image/*'; file.hidden = true; pic.appendChild(file);
  const cam = el('button', 'prof-cam'); cam.type = 'button'; cam.setAttribute('aria-label', t('pfPicChange')); cam.appendChild(Ico('camera')); pic.appendChild(cam);
  cam.addEventListener('click', function () { file.click(); });
  file.addEventListener('change', function () {
    if (!file.files[0]) return;
    profileImages(file.files[0]).then(function (im) { return API.rpc('profile_set', { p_avatar: im.avatar, p_thumb: im.thumb }).then(function (r) { if (!r || !r.ok) throw new Error('bad'); PF.me.avatar = im.avatar; Faces.at = {}; PF.msg = { kind: 'ok', text: t('pfPicSaved') }; return Faces.load(server); }); })
      .then(drawProfile, function (e) { PF.msg = { kind: 'err', text: e.message === 'bad' ? t('pfPicBad') : e.message }; drawProfile(); });
  });
  const info = el('div', 'prof-info'); hero.appendChild(info);
  info.appendChild(el('h1', '', name || '—'));
  info.appendChild(el('p', 'muted', t('srvName', { n: server })));
  const bd = el('div', 'chips mini'); info.appendChild(bd);
  const a = (st === 'approved' || (leader && PF.pl.alliance_id)) ? (PF.al || []).filter(function (x) { return x.tag === PF.pl.tag; })[0] : null;
  if (a) { const ch = el('span', 'chip'); ch.appendChild(crestEl(a.crest, a.tag, 'tiny')); ch.appendChild(document.createTextNode(' ' + a.tag)); bd.appendChild(ch); }
  bd.appendChild(el('span', 'chip ' + (st === 'approved' || leader ? 'ok' : 'warn'), leader ? t('pfLeader') : st === 'approved' ? t('pfConfirmed') : t('pfWaiting')));
  if (PF.me.avatar) { const rm = el('button', 'btn small', t('pfPicRemove')); rm.type = 'button'; info.appendChild(rm);
    rm.addEventListener('click', function () { API.rpc('profile_set', { p_avatar: '', p_thumb: '' }).then(function () { PF.me.avatar = null; Faces.at = {}; return Faces.load(server); }).then(drawProfile); }); }

  // my events
  const ec = el('div', 'card'); app.appendChild(ec); ec.appendChild(el('h2', 'sub', t('pfEvents')));
  if (!PF.ev.length) ec.appendChild(el('p', 'muted', t('evNone')));
  PF.ev.forEach(function (e) {
    const r = el('a', 'prof-ev t-' + e.type); r.href = '#/' + server + '/' + (e.type === 'kvk' ? 'e' : 'e') + '/' + e.id;
    r.appendChild(el('strong', '', e.name || e.type)); const s = el('span', 'muted', ''); r.appendChild(s); ec.appendChild(r);
    let joined = false;
    try { if (e.type === 'flamedragon') { const x = readStore(e.id); joined = !!(x && x.token); } else if (e.type === 'swordland') { const x = swStored(e.id); joined = !!(x && x.token); } } catch (er) {}
    s.textContent = joined ? t('pfJoined') : t('pfOpen');
    if (e.type === 'kvk') API.rpc('kv_my', { p_event: e.id }).then(function (k) { s.textContent = k && k.ok ? t('pfJoined') : t('pfOpen'); }).catch(function () {});
  });

  // my troops (used to prefill event registrations)
  if (st === 'approved' || leader) plTroopsCard(app, server);

  // my Bear Hunts (private)
  if (st === 'approved' || leader) { const bh = el('div', 'bhhost'); app.appendChild(bh); bhMount(bh, PF.c.id); }

  // alliance and moving
  if (st === 'approved') drawMoveCard(app);

  // settings
  const sc = el('div', 'card'); app.appendChild(sc); sc.appendChild(el('h2', 'sub', t('pfSettings')));
  const row = el('div', 'btnrow'); sc.appendChild(row);
  const pw = el('a', 'btn small', t('pfPassword')); pw.href = '#/account'; row.appendChild(pw);
  const out = el('button', 'btn small', t('navLogout')); out.type = 'button'; out.addEventListener('click', function () { API.logout(); location.hash = '#/' + server + '/'; }); row.appendChild(out);
  sc.appendChild(el('p', 'muted', t('pfLangHint')));

  // how others see me
  const oc = el('div', 'card'); app.appendChild(oc); oc.appendChild(el('h2', 'sub', t('pfOthers')));
  const who = el('div', 'prof-others'); oc.appendChild(who);
  who.appendChild(Faces.el(server, KVR.key(name), name, true)); const wt = el('div', ''); who.appendChild(wt);
  wt.appendChild(el('strong', '', name)); wt.appendChild(el('p', 'muted', (a ? a.tag + ' · ' : '') + (leader ? t('pfLeader') : t('pfMember'))));
  oc.appendChild(el('p', 'muted', t('pfPrivacy')));
  if (leader) {
    const lc = el('div', 'card'); app.appendChild(lc); lc.appendChild(el('h2', 'sub', 'What I manage')); const b = el('div', 'btnrow'); lc.appendChild(b);
    [['Leadership', '#/' + server + '/lead'], ['Players', '#/' + server + '/lead/players'], ['Crests', '#/' + server + '/lead/crests']].forEach(function (x) { const l = el('a', 'btn small', x[0]); l.href = x[1]; b.appendChild(l); });
    const n = (Shell.pend || {})[server] || 0; if (n) lc.appendChild(el('p', 'warnmark', n + ' player(s) are waiting for confirmation.'));
  }
}
function drawMoveCard(app) {
  const c = el('div', 'card'); app.appendChild(c); c.appendChild(el('h2', 'sub', t('pfAlliance')));
  const cur = PF.pl.tag; c.appendChild(el('p', '', t('pfIn', { a: cur })));
  const pend = PF.moves.filter(function (m) { return m.status === 'pending'; })[0], act = PF.moves.filter(function (m) { return m.status === 'approved'; })[0];
  if (act) c.appendChild(el('p', 'muted', t('pfTemp', { a: act.to_tag, d: act.until, b: act.from_tag })));
  if (pend) {
    c.appendChild(el('p', 'muted', t('pfPending', { a: pend.to_tag })));
    const x = el('button', 'btn small', t('pfCancel')); x.type = 'button'; c.appendChild(x);
    x.addEventListener('click', function () { API.rpc('pl_move_cancel', { p_move: pend.id }).then(function () { return API.rpc('pl_move_mine', { p_server: PF.server }); }).then(function (m) { PF.moves = m; drawProfile(); }); });
    return;
  }
  const others = PF.al.filter(function (a) { return a.tag !== cur; }); if (!others.length) return;
  const d = document.createElement('details'); c.appendChild(d); const sm = el('summary', '', t('pfAsk')); d.appendChild(sm);
  const sel = document.createElement('select'); sel.setAttribute('aria-label', t('pfTo')); others.forEach(function (a) { const o = document.createElement('option'); o.value = a.id; o.textContent = a.tag + ' · ' + a.name; sel.appendChild(o); }); d.appendChild(sel);
  const kr = el('div', 'chips mini'); d.appendChild(kr); let kind = 'permanent';
  const until = document.createElement('input'); until.type = 'date'; until.hidden = true; until.setAttribute('aria-label', t('pfUntil'));
  const t1 = new Date(Date.now() + 864e5 * 7).toISOString().slice(0, 10); until.value = t1; until.min = new Date(Date.now() + 864e5).toISOString().slice(0, 10); until.max = new Date(Date.now() + 864e5 * 120).toISOString().slice(0, 10);
  function kb() { kr.textContent = ''; [['permanent', t('pfForever')], ['temporary', t('pfTempKind')]].forEach(function (x) { kr.appendChild(chip(x[1], kind === x[0], 'radio', function () { kind = x[0]; until.hidden = kind !== 'temporary'; kb(); })); }); }
  kb(); d.appendChild(until);
  const note = document.createElement('input'); note.type = 'text'; note.maxLength = 200; note.placeholder = t('pfNote'); d.appendChild(note);
  const go = el('button', 'send', t('pfSend')); go.type = 'button'; d.appendChild(go);
  go.addEventListener('click', function () {
    go.disabled = true;
    API.rpc('pl_move_request', { p_server: PF.server, p_to: sel.value, p_kind: kind, p_until: kind === 'temporary' ? until.value : null, p_note: note.value }).then(function (r) {
      if (!r || !r.ok) { PF.msg = { kind: 'err', text: t({ already_pending: 'pfMoveErr_pending', bad_date: 'pfMoveErr_date' }[r && r.error] || 'pfMoveErr_x') }; return; }
      PF.msg = { kind: 'ok', text: t('pfSent') }; return API.rpc('pl_move_mine', { p_server: PF.server }).then(function (m) { PF.moves = m; });
    }).then(drawProfile, drawProfile);
  });
}
