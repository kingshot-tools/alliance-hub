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
    homeBanner(box, server, c);
    return DB.events(c.id);
  }).then(function (list) {
    box.textContent = '';
    if (!list.length) { box.appendChild(el('p', 'muted', t('evNone'))); return; }
    list = list.filter(function (ev) { return ev.status !== 'draft'; });
    if (!list.length) { box.appendChild(el('p', 'muted', t('evNone'))); return; }
    list.forEach(function (ev) {
      const st = regState(ev);
      const card = el('div', 'card ev t-' + ev.type);
      const head = el('div', 'ev-head'); head.appendChild(Ico(ev.type === 'kvk' ? 'chart' : ev.type === 'swordland' ? 'sword' : 'flame')); head.appendChild(el('strong', '', ev.name));
      head.appendChild(el('span', 'chip ' + (st === 'open' ? 'ok' : st === 'soon' ? 'warn' : ''), t({ open: 'evOpen', soon: 'evSoon', closed: 'evClosed', published: 'evPublished' }[st])));
      card.appendChild(head);
      if (ev.closes_at && st === 'open') card.appendChild(el('p', 'muted', t('fStOpen', { t: fmtUtc(ev.closes_at) })));
      if (ev.opens_at && st === 'soon') card.appendChild(el('p', 'muted', t('fStBefore', { t: fmtUtc(ev.opens_at) })));
      if (ev.type === 'flamedragon' || ev.type === 'swordland' || ev.type === 'kvk') {
        if (st === 'published') { const a = el('a', 'btn', t('plSee')); a.href = '#/' + server + '/p/' + ev.id; card.appendChild(a); }
        else { const a = el('a', 'btn', t('evRegister')); a.href = '#/' + server + '/e/' + ev.id; card.appendChild(a); }
      }
      box.appendChild(card);
    });
  }).catch(function (e) { box.textContent = ''; box.appendChild(e && e.nosrv ? el('p', 'msg err', t('srvNotFound')) : loadFail(e)); });
}

/* the war banner: the next event of the player's alliance schedule, with a live countdown */
function homeBanner(box, server, c) {
  const me = Shell.me[server]; let aid = me && me.alliance_id;
  const ask = API.token ? (me ? Promise.resolve(me) : API.rpc('pl_me', { p_server: server }).catch(function () { return null; })) : Promise.resolve(null);
  ask.then(function (m) {
    if (m) Shell.me[server] = m;
    aid = m && m.alliance_id;
    if (!m || m.status !== 'approved' || !aid) return;
    return API.get('/sc_events?select=id,title,time_utc,type_id,days,repeat_every,start_date,until_date,skip_dates&alliance_id=eq.' + encodeURIComponent(aid)).then(function (evs) {
      const hit = SCR.nextUp(evs, Date.now()); if (!hit) return;
      const b = el('div', 'banner'), inner = el('div', 'bn');
      inner.appendChild(el('span', 'bnk', t('bnNext')));
      inner.appendChild(el('strong', 'bnt', hit.ev.title));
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
