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
    acHomeCard(app, c);
    return DB.events(c.id);
  }).then(function (list) {
    box.textContent = '';
    if (!list.length) { box.appendChild(el('p', 'muted', t('evNone'))); return; }
    list = list.filter(function (ev) { return ev.status !== 'draft'; });
    if (!list.length) { box.appendChild(el('p', 'muted', t('evNone'))); return; }
    list.forEach(function (ev) {
      const st = regState(ev);
      const card = el('div', 'card ev');
      const head = el('div', 'ev-head'); head.appendChild(el('strong', '', ev.name));
      head.appendChild(el('span', 'chip ' + (st === 'open' ? 'ok' : st === 'soon' ? 'warn' : ''), t({ open: 'evOpen', soon: 'evSoon', closed: 'evClosed', published: 'evPublished' }[st])));
      card.appendChild(head);
      if (ev.closes_at && st === 'open') card.appendChild(el('p', 'muted', t('fStOpen', { t: fmtUtc(ev.closes_at) })));
      if (ev.opens_at && st === 'soon') card.appendChild(el('p', 'muted', t('fStBefore', { t: fmtUtc(ev.opens_at) })));
      if (ev.type === 'flamedragon' || ev.type === 'swordland') {
        if (st === 'published') { const a = el('a', 'btn', t('plSee')); a.href = '#/' + server + '/p/' + ev.id; card.appendChild(a); }
        else { const a = el('a', 'btn', t('evRegister')); a.href = '#/' + server + '/e/' + ev.id; card.appendChild(a); }
      }
      box.appendChild(card);
    });
  }).catch(function (e) { box.textContent = ''; box.appendChild(e && e.nosrv ? el('p', 'msg err', t('srvNotFound')) : loadFail(e)); });
}
