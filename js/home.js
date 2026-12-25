/* home.js - list of the community's events. */
function serverHref(n) { return '#/' + n + '/'; }
function renderServerPicker() {
  const app = document.getElementById('app'); app.textContent = '';
  const card = el('div', 'card srvcard'); app.appendChild(card);
  card.appendChild(el('h1', '', t('srvTitle')));
  const f = el('form', 'srvform'); card.appendChild(f);
  const inp = document.createElement('input'); inp.type = 'text'; inp.inputMode = 'numeric'; inp.maxLength = 5; inp.autocomplete = 'off'; inp.setAttribute('aria-label', t('srvTitle'));
  let last = ''; try { last = localStorage.getItem('hub_server') || ''; } catch (e) {}
  inp.value = last;
  const go = el('button', 'send', t('srvGo')); go.type = 'submit';
  const msg = el('p', 'msg err'); msg.hidden = true;
  f.appendChild(inp); f.appendChild(go); card.appendChild(msg);
  f.addEventListener('submit', function (e) {
    e.preventDefault(); const v = inp.value.trim();
    if (!/^[0-9]{1,5}$/.test(v) || Number(v) < 1) { msg.textContent = t('srvBad'); msg.hidden = false; return; }
    location.hash = serverHref(Number(v));
  });
}
function renderHome(server) {
  const app = document.getElementById('app'); app.textContent = '';
  if (!window.APP_CONFIG || !APP_CONFIG.supabaseUrl) { app.appendChild(el('p', 'msg err', t('hubNoConfig'))); return; }
  const top = el('div', 'srvbar'); top.appendChild(el('strong', '', t('srvName', { n: server })));
  const ld = el('a', 'back', t('lnLead')); ld.href = '#/' + server + '/lead'; top.appendChild(ld);
  const chg = el('a', 'back', t('srvOther')); chg.href = '#/'; top.appendChild(chg); app.appendChild(top);
  app.appendChild(el('h1', '', t('evTitle')));
  const box = el('div', 'events'); app.appendChild(box);
  box.appendChild(el('p', 'muted', t('loading')));
  DB.communityByNumber(server).then(function (c) {
    if (!c) { const e = new Error('nosrv'); e.nosrv = true; throw e; }
    try { localStorage.setItem('hub_server', String(server)); } catch (e) {}
    homeBanner(box, server, c); homePolls(box, server, c); homeLeaderAlliance(server, c);
    return DB.events(c.id);
  }).then(function (list) {
    box.textContent = '';
    if (!list.length) { box.appendChild(el('p', 'muted', t('evNone'))); return; }
    list = list.filter(function (ev) { return ev.status !== 'draft'; });
    if (!list.length) { box.appendChild(el('p', 'muted', t('evNone'))); return; }
    list.forEach(function (ev) {
      const st = regState(ev);
      const card = el('div', 'card ev t-' + ev.type);
      const head = el('div', 'ev-head'); head.appendChild(Ico(ev.type === 'kvk' || ev.type === 'triclash' ? 'chart' : ev.type === 'swordland' ? 'sword' : 'flame')); head.appendChild(el('strong', '', ev.name));
      head.appendChild(el('span', 'chip ' + (st === 'open' ? 'ok' : st === 'soon' ? 'warn' : ''), t({ open: 'evOpen', soon: 'evSoon', closed: 'evClosed', published: 'evPublished' }[st])));
      card.appendChild(head);
      if (ev.closes_at && st === 'open') card.appendChild(el('p', 'muted', t('fStOpen', { t: fmtUtc(ev.closes_at) })));
      if (ev.opens_at && st === 'soon') card.appendChild(el('p', 'muted', t('fStBefore', { t: fmtUtc(ev.opens_at) })));
      if (ev.type === 'flamedragon' || ev.type === 'swordland' || ev.type === 'kvk' || ev.type === 'triclash') {
        if (st === 'published') { const a = el('a', 'btn', t('plSee')); a.href = '#/' + server + '/p/' + ev.id; card.appendChild(a); }
        else { const a = el('a', 'btn', t('evRegister')); a.href = '#/' + server + '/e/' + ev.id; card.appendChild(a); }
      }
      box.appendChild(card);
    });
  }).catch(function (e) { box.textContent = ''; box.appendChild(e && e.nosrv ? el('p', 'msg err', t('srvNotFound')) : loadFail(e)); });
}

/* leadership counts as players of one alliance: a leader of several alliances (or an owner) says which one he represents (English: leadership screen) */
function homeLeaderAlliance(server, c) {
  if (!API.token) return;
  API.rpc('pl_me', { p_server: server }).then(function (m) {
    if (!m || m.status !== 'leader') return; Shell.me[server] = m;
    return DB.alliances(c.id).then(function (al) {
      if (!al.length || document.getElementById('leadhome')) return;
      const card = el('div', 'card'); card.id = 'leadhome';
      const cur = m.alliance_id ? al.filter(function (a) { return a.id === m.alliance_id; })[0] : null;
      card.appendChild(el('strong', '', m.needs_alliance ? 'Which alliance do you represent?' : 'You play for ' + (cur ? cur.tag : '')));
      card.appendChild(el('p', 'hint', 'Leadership counts as players of their alliance: you appear in its lists and see what its players see.'));
      const row = el('div', 'btnrow'); card.appendChild(row);
      const sel = document.createElement('select'); sel.setAttribute('aria-label', 'Alliance');
      if (m.needs_alliance) sel.appendChild(new Option('Choose…', ''));
      al.forEach(function (a) { sel.appendChild(new Option(a.tag + (a.name ? ' · ' + a.name : ''), a.id)); });
      if (m.alliance_id) sel.value = m.alliance_id; row.appendChild(sel);
      const b = el('button', 'btn', m.needs_alliance ? 'Save' : 'Change'); b.type = 'button'; row.appendChild(b);
      const msg = el('p', 'msg', ''); card.appendChild(msg);
      b.addEventListener('click', function () {
        if (!sel.value) { msg.className = 'msg err'; msg.textContent = 'Please choose an alliance.'; return; }
        b.disabled = true;
        API.rpc('leader_home_set', { p_server: server, p_alliance: sel.value }).then(function (r) {
          if (r && r.ok) { delete Shell.me[server]; route(); return; }
          b.disabled = false; msg.className = 'msg err'; msg.textContent = { not_yours: 'You can only pick an alliance you lead.', name_taken: 'A player with your name already exists on this server. Ask the owner.' }[r && r.error] || 'Could not save.';
        }).catch(function (e) { b.disabled = false; msg.className = 'msg err'; msg.textContent = e.message || 'Could not save.'; });
      });
      if (!m.needs_alliance && al.length < 2) return;
      const app = document.getElementById('app'), h = app.querySelector('h1'); if (h) app.insertBefore(card, h); else app.appendChild(card);
    });
  }).catch(function () {});
}
/* the war banner: the next event of the player's alliance schedule, with a live countdown */
function homeBanner(box, server, c) {
  const me = Shell.me[server];
  const ask = API.token ? (me ? Promise.resolve(me) : API.rpc('pl_me', { p_server: server }).catch(function () { return null; })) : Promise.resolve(null);
  ask.then(function (m) {
    if (m) Shell.me[server] = m;
    if (!m) return null;
    if ((m.status === 'approved' || m.status === 'leader') && m.alliance_id) return [m.alliance_id];
    if (m.status !== 'leader') return null;
    return DB.alliances(c.id).then(function (al) { return Promise.all(al.map(function (a) { return API.rpc('can_manage', { p_community: c.id, p_alliance: a.id }).then(function (ok) { return ok ? a.id : null; }); })); }).then(function (ids) { return ids.filter(Boolean); });
  }).then(function (ids) {
    if (!ids || !ids.length) return;
    return API.get('/sc_events?select=id,title,time_utc,type_id,days,repeat_every,start_date,until_date,skip_dates&alliance_id=in.(' + ids.map(encodeURIComponent).join(',') + ')').then(function (evs) {
      const hit = SCR.nextUp(evs, Date.now()); if (!hit) return;
      const b = el('div', 'banner'), inner = el('div', 'bn');
      inner.appendChild(el('span', 'bnk', t('bnNext')));
      inner.appendChild(el('strong', 'bnt', hit.ev.title));
      const today = SCR.fmt(Date.now()), day = SCR.fmt(hit.at);
      const when = day === today ? t('bnToday') : day === SCR.addDays(today, 1) ? t('bnTomorrow') : scDate(day, { weekday: 'long' });
      inner.appendChild(el('span', 'bnk', when + ' · ' + scTime(hit.at, 'utc') + ' UTC'));
      const cd = el('span', 'bncd'); inner.appendChild(cd); b.appendChild(inner);
      function tick() {
        let d = Math.max(0, Math.floor((hit.at - Date.now()) / 1000));
        const D = Math.floor(d / 86400), H = Math.floor(d % 86400 / 3600), M = Math.floor(d % 3600 / 60), S = d % 60;
        cd.textContent = (D ? D + 'd ' : '') + String(H).padStart(2, '0') + ':' + String(M).padStart(2, '0') + ':' + String(S).padStart(2, '0');
      }
      tick(); const iv = setInterval(function () { if (!b.isConnected) { clearInterval(iv); return; } tick(); }, 1000);
      const ev = document.querySelector('#app .events'); if (ev && ev.parentNode) ev.parentNode.insertBefore(b, ev);
    });
  }).catch(function () {});
}

/* an open Buffs poll of the player's alliance is shown at the top of the home page */
function homePolls(box, server, c) {
  if (!API.token) return;
  API.get('/bf_groups?select=id,name,settings&community_id=eq.' + encodeURIComponent(c.id) + '&order=created_at').then(function (gs) {
    return Promise.all((gs || []).map(function (g) {
      return API.rpc('bf_round_ensure', { p_group: g.id }).then(function (rid) { return API.rpc('bf_status', { p_round: rid }); }).then(function (st) { return { g: g, st: st }; }).catch(function () { return null; });
    }));
  }).then(function (all) {
    all.filter(function (x) { return x && x.st && x.st.ok && x.st.open && x.st.mode !== 'manual'; }).forEach(function (x) {
      const card = el('div', 'card homepoll'); card.appendChild(Ico('spark')); card.appendChild(el('span', '', t('homePoll', { g: x.g.name, n: x.st.count, m: x.st.limit })));
      const a = el('a', 'btn small', t('homePollGo')); a.href = '#/' + server + '/buffs'; card.appendChild(a);
      const first = box.querySelector('.war, .card'); box.insertBefore(card, box.firstChild);
    });
  }).catch(function () {});
}
