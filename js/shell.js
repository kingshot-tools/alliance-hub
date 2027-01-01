/* shell.js - the page frame: side menu, top bar (path, language, light/dark, account). Pages only draw inside #app. */
const ICONS = {
  home: '<path d="M3 11l9-8 9 8M5 10v10h14V10M10 20v-6h4v6"/>',
  cal: '<path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4"/>',
  flame: '<path d="M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z"/>',
  sword: '<path d="M14.5 3.5L20 3l-.5 5.5L9 19l-4-4zM4 20l3-3M9 15l-3 3"/>',
  tool: '<path d="M14 6a4 4 0 0 0 5 5l-9 9a2.5 2.5 0 0 1-4-4l9-9a4 4 0 0 0-1-1z"/>',
  lock: '<path d="M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>',
  moon: '<path d="M20 14A8 8 0 0 1 10 4a8 8 0 1 0 10 10z"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  chevL: '<path d="M15 6l-6 6 6 6"/>',
  chevR: '<path d="M9 6l6 6-6 6"/>',
  chevD: '<path d="M6 9l6 6 6-6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
  out: '<path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9"/>',
  book: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>',
  spark: '<path d="M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2z"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-4 3-6 7-6s7 2 7 6M16 4.5a3.5 3.5 0 0 1 0 7M18 14c2.5.5 4 2.5 4 6"/>'
};
function Ico(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'ico'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = ICONS[name] || '';                 // fixed strings from this file only, never database text
  return s;
}
const Shell = {
  server: null, hash: '#/', isAdmin: null, asking: false, ev: {}, userOff: false,
  $: function (id) { return document.getElementById(id); },
  init: function () {
    try { Shell.userOff = localStorage.getItem('hub_side') === 'off'; } catch (e) {}
    Shell.$('menubtn').addEventListener('click', function () { document.body.classList.toggle('nav-open'); });
    Shell.$('scrim').addEventListener('click', Shell.closeDrawer);
    Shell.$('sidehide').addEventListener('click', function () {
      if (Shell.userOff) { Shell.openMenuBar(); return; }          // the same button pins the menu again
      Shell.userOff = true; try { localStorage.setItem('hub_side', 'off'); } catch (e) {} Shell.layout();
    });
    Shell.$('themebtn').addEventListener('click', Shell.toggleTheme);
    Shell.$('nav').addEventListener('click', function (e) { if (e.target.closest('a')) Shell.closeDrawer(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { Shell.closeDrawer(); Shell.closeMenu(); } });
    document.addEventListener('click', function (e) { if (!e.target.closest('#acct')) Shell.closeMenu(); });
    window.addEventListener('resize', Shell.layout);
    new MutationObserver(Shell.layout).observe(Shell.$('app'), { attributes: true, attributeFilter: ['class'] });
    /* redraw when somebody logs in or out */
    const ss = API.setSession; API.setSession = function () { ss.apply(API, arguments); Shell.authChanged(); };
    const lo = API.logout; API.logout = function () { lo.apply(API, arguments); Shell.isAdmin = null; if (typeof Flags !== 'undefined') Flags.reset(); Shell.ev = {}; Shell.me = {}; Shell.pend = {}; Shell.authChanged(); };
    if (window.APP_CONFIG && APP_CONFIG.supabaseUrl) API.hasSession().then(function () {}, function () {});   // continues an earlier "stay logged in"
    Shell.layout();
  },
  layout: function () {
    const w = window.innerWidth, wide = Shell.$('app').classList.contains('wide');
    const drawer = w < 900 || Shell.userOff || (wide && w < 1280);       // a wide page (plan table) gets the full width
    document.body.classList.toggle('drawer', drawer);
    if (!drawer) document.body.classList.remove('nav-open');
    const pin = Shell.userOff && w >= 900;                                  // menu was hidden by choice: offer to pin it again
    document.body.classList.toggle('canpin', pin);
    const b = Shell.$('sidehide'); b.textContent = ''; b.appendChild(Ico(pin ? 'chevR' : 'chevL'));
    const lab = t(pin ? 'navShow' : 'navHide'); b.setAttribute('aria-label', lab); b.title = lab;
  },
  closeDrawer: function () { document.body.classList.remove('nav-open'); },
  closeMenu: function () { const m = document.querySelector('#acct .popmenu'); if (m) { m.hidden = true; const b = document.querySelector('#acct button'); if (b) b.setAttribute('aria-expanded', 'false'); } },
  openMenuBar: function () { Shell.userOff = false; try { localStorage.removeItem('hub_side'); } catch (e) {} Shell.layout(); },
  effTheme: function () { return document.documentElement.getAttribute('data-theme') || (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'); },
  toggleTheme: function () {
    const n = Shell.effTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', n); try { localStorage.setItem('hub_theme', n); } catch (e) {}
    Shell.drawTheme();
  },
  drawTheme: function () { const b = Shell.$('themebtn'); b.textContent = ''; b.appendChild(Ico(Shell.effTheme() === 'dark' ? 'sun' : 'moon')); b.setAttribute('aria-label', t('navTheme')); b.title = t('navTheme'); },
  authChanged: function () {
    if (API.token && Shell.isAdmin === null && !Shell.asking && window.APP_CONFIG && APP_CONFIG.supabaseUrl) {
      Shell.asking = true;
      API.rpc('is_admin_me', {}).then(function (v) { Shell.isAdmin = !!v; }, function () { Shell.isAdmin = false; }).then(function () { Shell.asking = false; Shell.drawChrome(); });
    }
    Shell.drawChrome(); Shell.loadEvents(true);
  },
  update: function () {
    const h = location.hash || '#/', m = h.match(/^#\/([0-9]{1,5})(?:\/|$)/);
    Shell.hash = h; Shell.server = m ? Number(m[1]) : null;
    Shell.closeDrawer(); Shell.drawChrome(); Shell.loadEvents(false);
  },
  /* the events of the current server (for the menu and the path); drafts are never listed */
  loadEvents: function (force) {
    const n = Shell.server; if (!n || !window.APP_CONFIG || !APP_CONFIG.supabaseUrl) return;
    const c = Shell.ev[n]; if (!force && c && Date.now() - c.at < 20000) return;
    Shell.ev[n] = { at: Date.now(), list: c ? c.list : [] };
    DB.communityByNumber(n).then(function (co) {
      if (!co) return [[], []];
      Shell.co[n] = co;
      const ask = API.token ? API.rpc('pl_me', { p_server: n }).catch(function () { return { status: 'none' }; }) : Promise.resolve({ status: 'none' });
      return ask.then(function (me) {
        Shell.me[n] = me;
        const ok = me.status === 'leader' || me.status === 'approved';
        if (me.status === 'leader') API.rpc('pl_list', { p_community: co.id }).then(function (l) { Shell.pend[n] = l.filter(function (p) { return p.status === 'pending'; }).length; Shell.drawNav(); }).catch(function () {});
        return Promise.all([ok ? DB.events(co.id) : [], DB.alliances(co.id), ok ? API.rpc('sc_visible', { p_community: co.id }).catch(function () { return null; }) : null, ok ? API.get('/alliance_modules?select=alliance_id,off&community_id=eq.' + encodeURIComponent(co.id)).catch(function () { return []; }) : [], ok && API.user ? API.get('/tr_seasons?select=id&limit=1&manager_user=eq.' + encodeURIComponent(API.user.id)).catch(function () { return []; }) : [], ok ? API.rpc('appt_on', { p_community: co.id }).catch(function () { return false; }) : false]);
      });
    }).then(function (x) {
      const list = x[0]; Shell.al[n] = x[1]; Shell.vis[n] = x[2]; Shell.mgr[n] = !!(x[4] && x[4].length); Shell.ap[n] = x[5] === true; Shell.mod[n] = {}; (x[3] || []).forEach(function (m) { Shell.mod[n][m.alliance_id] = m.off || []; });
      Shell.ev[n] = { at: Date.now(), list: list.filter(function (e) { return e.status !== 'draft'; }) };
      if (Shell.server === n) Shell.drawChrome();
      { const k = (location.hash.match(/\/(formation|buffs|rally|infusion)\/?$/) || [])[1]; if (k && Shell.server === n && Shell.modHidden(k) && typeof route === 'function') route(); }
    }).catch(function () {});
  },
  schedAllies: function () { const v = Shell.vis[Shell.server]; return Shell.allies().filter(function (a) { return !(v && v.length) || v.indexOf(a.id) !== -1; }); },
  /* has the alliance of the logged-in player switched this module off? (leadership is never limited) */
  modHidden: function (key) { const m = Shell.me[Shell.server]; if (!m || m.status !== 'approved') return false; const o = (Shell.mod[Shell.server] || {})[m.alliance_id]; return !!o && o.indexOf(key) !== -1; },
  al: {}, ap: {}, mgr: {}, mod: {}, vis: {}, me: {}, pend: {}, co: {},
  setMe: function (n, me) { const was = Shell.me[n] && Shell.me[n].status; Shell.me[n] = me; if (was !== me.status) { Shell.loadEvents(true); Shell.drawChrome(); } },
  isMember: function () { const m = Shell.me[Shell.server]; return !!m && (m.status === 'leader' || m.status === 'approved'); },
  isLeader: function () { const m = Shell.me[Shell.server]; return Shell.isAdmin || (!!m && m.status === 'leader'); },
  allies: function () { return Shell.al[Shell.server] || []; },
  /* leadership: the alliance of an event before its name, so events with the same name can be told apart */
  evLabel: function (ev) { const a = ev && ev.alliance_id ? Shell.allies().filter(function (x) { return x.id === ev.alliance_id; })[0] : null; return a && a.tag && String(ev.name).indexOf(a.tag) !== 0 ? a.tag + ' · ' + ev.name : (ev ? ev.name : ''); },
  events: function () { const c = Shell.ev[Shell.server]; return c ? c.list : []; },
  drawBrand: function () {
    const n = Shell.server, co = n ? Shell.co[n] : null, me = n ? Shell.me[n] : null;
    let name = t('appName'), src = '', tag = 'AH';
    if (co) {
      const a = me && (me.status === 'approved' || me.status === 'leader') && me.tag ? (Shell.al[n] || []).filter(function (x) { return x.tag === me.tag; })[0] : null;
      if (a) { name = a.tag + ' Hub'; src = a.crest; tag = a.tag; }
      else { name = (co.name || ('Server ' + n)) + ' Hub'; if (/ Hub$/.test(co.name || '')) name = co.name; src = co.crest; tag = 'S' + n; }
    }
    const key = name + '|' + (src || '') + '|' + tag; if (Shell.brandKey === key) return; Shell.brandKey = key;
    const nm = Shell.$('brandname'); nm.removeAttribute('data-i18n'); nm.textContent = name;
    ['brandlogo', 'brandlogo2'].forEach(function (id) { const b = Shell.$(id); b.textContent = ''; b.appendChild(crestEl(src, tag)); });
    document.title = name;
  },
  drawChrome: function () { Shell.drawBrand(); if (typeof HubIcon !== 'undefined') HubIcon.update(); if (typeof Flags !== 'undefined') { if (Flags.set) Tour.maybe(); else Flags.load(); } Shell.drawNav(); Shell.drawCrumbs(); Shell.drawAcct(); Shell.drawTheme(); Shell.labels(); },
  labels: function () {
    Shell.$('menubtn').setAttribute('aria-label', t('navMenu')); Shell.layout();
  },
  drawNav: function () {
    const nav = Shell.$('nav'), h = Shell.hash, n = Shell.server; nav.textContent = '';
    function link(href, icon, label, on, cls) {
      const a = el('a', 'navitem' + (cls ? ' ' + cls : '') + (on ? ' on' : '')); a.href = href; a.appendChild(Ico(icon)); a.appendChild(el('span', '', label));
      if (on) a.setAttribute('aria-current', 'page'); nav.appendChild(a); return a;
    }
    function off(icon, label) { const d = el('div', 'navitem off'); d.appendChild(Ico(icon)); d.appendChild(el('span', '', label)); d.appendChild(el('span', 'soon', t('navSoon'))); nav.appendChild(d); }
    link('#/', 'home', t('navHome'), h === '#/' || h === '');
    if (n) {
      nav.appendChild(el('div', 'navh', t('srvName', { n: n })));
      link('#/' + n + '/', 'cal', t('evTitle'), h === '#/' + n + '/' || h === '#/' + n);
      Shell.events().forEach(function (ev) {
        const href = ev.status === 'published' ? '#/' + n + '/p/' + ev.id : '#/' + n + '/e/' + ev.id;
        link(href, ev.type === 'swordland' ? 'sword' : ev.type === 'kvk' || ev.type === 'triclash' ? 'chart' : 'flame', ev.name, h.indexOf('/lead/') === -1 && h.indexOf(ev.id) !== -1, 'sub');
      });
    }
    if (n && Shell.isMember() && Shell.ap[n]) link('#/' + n + '/appointments', 'tool', t('apNav'), /\/appointments\/?$/.test(h) && h.indexOf('/lead') === -1);
    if (n && Shell.isMember() && !Shell.modHidden('buffs')) {
      nav.appendChild(el('div', 'navh', t('navBuffs')));
      link('#/' + n + '/buffs', 'spark', t('navBuffsWeek'), /\/buffs\/?$/.test(h) && h.indexOf('/lead') === -1);
    }
    if (n && Shell.isMember()) {
      nav.appendChild(el('div', 'navh', t('navSchedule')));
      const al = Shell.schedAllies();
      if (al.length < 2) link('#/' + n + '/schedule' + (al[0] ? '/' + encodeURIComponent(al[0].tag) : ''), 'clock', al[0] ? al[0].tag : t('navSchedule'), /\/schedule/.test(h) && h.indexOf('/lead') === -1);
      else al.forEach(function (a) { link('#/' + n + '/schedule/' + encodeURIComponent(a.tag), 'clock', a.tag, h.indexOf('/schedule/' + encodeURIComponent(a.tag)) !== -1 && h.indexOf('/lead') === -1); });
    }
    nav.appendChild(el('div', 'navh', t('navTools')));
    if (!Shell.modHidden('rally')) link(n ? '#/' + n + '/rally' : '#/rally', 'tool', t('rcName'), /\/rally\/?$/.test(h));
    if (!Shell.modHidden('infusion')) link(n ? '#/' + n + '/infusion' : '#/infusion', 'tool', t('ifNav'), /\/infusion\/?$/.test(h));
    if (!n) off('clock', t('navSchedule'));
    if (n && Shell.mgr[n] && !Shell.isLeader()) link('#/' + n + '/transfers', 'users', 'Transfers', /\/transfers\/?$/.test(h));
    if (n && Shell.isMember() && !Shell.modHidden('formation')) link('#/' + n + '/formation', 'users', t('navFormation'), /\/formation\/?$/.test(h));
    else if (!n) off('users', t('navFormation'));
    { const hw = link('guide/players/', 'book', t('navHowTo'), false); hw.target = '_blank'; hw.rel = 'noopener'; }
    if (!n || Shell.isMember()) off('book', t('navGuide'));
    if ((n && Shell.isLeader()) || Shell.isAdmin) nav.appendChild(el('div', 'navh', t('navManage')));
    if (n && Shell.isLeader()) {
      link('#/' + n + '/lead', 'lock', t('lnLead'), /\/lead\/?$/.test(h));
      Shell.events().forEach(function (ev) { link('#/' + n + '/lead/' + ev.id, ev.type === 'swordland' ? 'sword' : ev.type === 'kvk' || ev.type === 'triclash' ? 'chart' : 'flame', Shell.evLabel(ev), h.indexOf('/lead/' + ev.id) !== -1, 'sub'); });
      link('#/' + n + '/lead/schedule', 'clock', t('navSchedule'), /\/lead\/schedule/.test(h), 'sub');
      link('#/' + n + '/lead/buffs', 'spark', t('lnBuffs'), /\/lead\/buffs/.test(h), 'sub');
      link('#/' + n + '/lead/appointments', 'tool', 'Appointments', /\/lead\/appointments/.test(h), 'sub');
      link('#/' + n + '/lead/lookup', 'users', 'Player lookup', /\/lead\/lookup/.test(h), 'sub');
      link('#/' + n + '/lead/modules', 'tool', 'Modules', /\/lead\/modules/.test(h), 'sub');
      link('#/' + n + '/lead/transfers', 'users', 'Transfers', /\/lead\/transfers/.test(h), 'sub');
      { const pl = link('#/' + n + '/lead/players', 'users', 'Players', /\/lead\/players/.test(h), 'sub'); if (Shell.pend[n]) pl.appendChild(el('span', 'soon', String(Shell.pend[n]))); }
      link('#/' + n + '/lead/people', 'users', 'Leaders', /\/lead\/people/.test(h), 'sub');
    }
    if (n && Shell.isLeader()) { const lg = link('guide/', 'book', 'Leader guide', false); lg.target = '_blank'; lg.rel = 'noopener'; }
    if (Shell.isAdmin) link('#/admin', 'shield', t('navAdmin'), h === '#/admin');
    if (Shell.isAdmin) link('#/admin/battles', 'chart', 'Battle reports', h === '#/admin/battles', 'sub');
  },
  drawCrumbs: function () {
    const box = Shell.$('crumbs'), h = Shell.hash, n = Shell.server; box.textContent = '';
    const parts = [[t('navHome'), '#/']]; let m;
    function evName(id) { const e = Shell.events().filter(function (x) { return x.id === id; })[0]; return e ? (location.hash.indexOf('/lead/') !== -1 ? Shell.evLabel(e) : e.name) : t('navEvent'); }
    if (h === '#/admin/battles') { parts.push([t('navAdmin'), '#/admin']); parts.push(['Battle reports']); }
    else if (h === '#/admin') parts.push([t('navAdmin')]);
    else if (h === '#/setup') parts.push([t('navSetup')]);
    else if (h === '#/rally') parts.push([t('rcName')]);
    else if (h === '#/infusion') parts.push([t('ifName')]);
    else if (n) {
      parts.push([t('srvName', { n: n }), '#/' + n + '/']);
      if ((m = h.match(/\/(?:e|p)\/([0-9a-f-]{36})$/i))) parts.push([evName(m[1])]);
      else if (/\/rally\/?$/.test(h)) parts.push([t('rcName')]);
      else if (/\/infusion\/?$/.test(h)) parts.push([t('ifName')]);
      else if (/\/lead\/schedule/.test(h)) { parts.push([t('lnLead'), '#/' + n + '/lead']); parts.push([t('navSchedule')]); }
      else if (/\/schedule/.test(h)) parts.push([t('navSchedule')]);
      else if (/\/lead\/people\/?$/.test(h)) { parts.push([t('lnLead'), '#/' + n + '/lead']); parts.push(['Leaders']); }
      else if (/\/lead\/transfers\/?$/.test(h)) { parts.push([t('lnLead'), '#/' + n + '/lead']); parts.push(['Transfers']); }
      else if (/\/transfers\/?$/.test(h)) parts.push(['Transfers']);
      else if (/\/lead\/lookup\/?$/.test(h)) { parts.push([t('lnLead'), '#/' + n + '/lead']); parts.push(['Player lookup']); }
      else if (/\/lead\/appointments\/?$/.test(h)) { parts.push([t('lnLead'), '#/' + n + '/lead']); parts.push(['Appointments']); }
      else if (/\/appointments\/?$/.test(h)) parts.push([t('apNav')]);
      else if (/\/lead\/modules\/?$/.test(h)) { parts.push([t('lnLead'), '#/' + n + '/lead']); parts.push(['Modules']); }
      else if (/\/lead\/buffs\/?$/.test(h)) { parts.push([t('lnLead'), '#/' + n + '/lead']); parts.push([t('navBuffs')]); }
      else if (/\/buffs\/?$/.test(h)) parts.push([t('navBuffs')]);
      else if (/\/formation\/?$/.test(h)) parts.push([t('navFormation')]);
      else if ((m = h.match(/\/lead\/([0-9a-f-]{36})$/i))) { parts.push([t('lnLead'), '#/' + n + '/lead']); parts.push([evName(m[1])]); }
      else if (/\/lead\/?$/.test(h)) parts.push([t('lnLead')]);
    }
    parts.forEach(function (p, i) {
      if (i) box.appendChild(el('span', 'sep', '›'));
      if (i < parts.length - 1 && p[1]) { const a = el('a', '', p[0]); a.href = p[1]; box.appendChild(a); }
      else box.appendChild(el('span', i === parts.length - 1 ? 'cur' : '', p[0]));
    });
  },
  drawAcct: function () {
    const box = Shell.$('acct'); box.textContent = '';
    if (!API.token) {
      const a = el('a', 'iconbtn'); a.href = Shell.server ? '#/' + Shell.server + '/lead' : '#/admin'; a.appendChild(Ico('user')); a.appendChild(el('span', 'lbl-hide', t('navLogin'))); box.appendChild(a); return;
    }
    const um = (API.user && API.user.user_metadata) || {}; const who = um.name || String(window.LOGIN_EMAIL || (API.user && API.user.email) || '').split('@')[0] || t('navAccount');
    const b = el('button', 'iconbtn'); b.type = 'button'; b.setAttribute('aria-haspopup', 'true'); b.setAttribute('aria-expanded', 'false');
    b.appendChild(Ico('user')); b.appendChild(el('span', 'lbl-hide', who)); b.appendChild(Ico('chevD')); box.appendChild(b);
    const menu = el('div', 'popmenu'); menu.hidden = true; box.appendChild(menu);
    function item(icon, label, href, fn) {
      const x = href ? el('a', 'navitem') : el('button', 'navitem'); if (href) x.href = href; else x.type = 'button';
      x.appendChild(Ico(icon)); x.appendChild(el('span', '', label)); x.addEventListener('click', function () { menu.hidden = true; if (fn) fn(); }); menu.appendChild(x);
    }
    if (Shell.server && Shell.isLeader()) item('lock', t('lnLead'), '#/' + Shell.server + '/lead');
    if (Shell.isAdmin) item('shield', t('navAdmin'), '#/admin');
    if (Shell.server && Shell.isMember()) item('user', t('navProfile'), '#/' + Shell.server + '/me');
    if (Shell.server && Shell.isMember() && typeof Tour !== 'undefined' && Tour.role()) { item('spark', t('wnTitle'), null, function () { Tour.news(false); }); item('book', t('tAgain'), null, function () { Tour.show(Tour.role(), false); }); }
    item('lock', 'Change password', '#/account');
    item('out', t('navLogout'), null, function () { API.logout(); route(); });
    b.addEventListener('click', function (e) { e.stopPropagation(); menu.hidden = !menu.hidden; b.setAttribute('aria-expanded', String(!menu.hidden)); });
  }
};
