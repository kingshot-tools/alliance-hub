/* tour.js - per-account flags, the first-login tour and the "What's new" window.
   Both windows are shown once per account (the flag lives in the database, so a phone and a PC do not repeat it), can be skipped, and can be opened again from the account menu. */
const Flags = {
  set: null, loading: false,
  load: function () {
    if (Flags.set || Flags.loading || !API.token) return; Flags.loading = true;
    API.get('/hub_flags?select=key').then(function (r) { Flags.set = {}; (r || []).forEach(function (x) { Flags.set[x.key] = 1; }); }).catch(function () { Flags.set = null; }).then(function () { Flags.loading = false; if (Flags.set && typeof Tour !== 'undefined') Tour.maybe(); });
  },
  has: function (k) { return !!(Flags.set && Flags.set[k]); },
  put: function (k) { if (!Flags.set) return; Flags.set[k] = 1; API.request('POST', '/hub_flags?on_conflict=user_id,key', { key: k }, { Prefer: 'resolution=ignore-duplicates,return=minimal' }).catch(function () {}); },
  reset: function () { Flags.set = null; Flags.loading = false; }
};
/* the current release notes. Player lines are translated; the leadership lines are English like the leadership screens. */
const WN = {
  id: '1.1', date: '20 Dec 2026',
  items: [['🐻', 'wn1t', 'wn1b'], ['🔥', 'wn2t', 'wn2b'], ['🗺️', 'wn3t', 'wn3b'], ['🛡️', 'wn4t', 'wn4b']],
  leader: [['🎟️', 'Transfer season', 'Scout players from other servers, approve them and track normal and special tickets for the whole server.'], ['🧩', 'Modules per alliance', 'Switch off what your alliance does not play (Leadership > Modules).'], ['🗓️', 'Share your schedule', 'Choose whether other alliances on the server can see your schedule.'], ['👤', 'Player cards on the Swordland teams', 'The Teams tab can show player cards with pictures, one team at a time.']]
};
const TOURS = {
  player: [['cal', 'tp1t', 'tp1b'], ['reg', 'tp2t', 'tp2b'], ['team', 'tp3t', 'tp3b'], ['bear', 'tp4t', 'tp4b'], ['lock', 'tp5t', 'tp5b']],
  leader: [['users', 'Confirm new players', 'New players wait for you. The number on Players shows how many. Confirm the ones from your alliance.'], ['flag', 'Create, plan, publish', 'Create an event, open registration, build the plan and press Publish. Players see it at once. Unpublish if you need to change it.'], ['tool', 'Modules and sharing', 'Modules hides what your alliance does not play. Share schedule decides if other alliances can see yours.'], ['lock', 'Keep it private', 'Troops, power and test data are never shown to players. Leadership never sees a player\'s Formation test.']],
  owner: [['srv', 'Create the server', 'Admin: create the server number and its alliances. You can add more alliances later.'], ['users', 'Add the leaders', 'Add owners and leaders by in-game name. Each gets a first password to change.'], ['map', 'Share the player link', 'Players register themselves with name and alliance. Leaders confirm them.']]
};
const TOUR_ICO = (function () {
  const w = function (p) { return '<svg width="96" height="96" viewBox="0 0 120 120" fill="none" stroke="#f2b53a" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>'; };
  return {
    cal: w('<rect x="20" y="28" width="80" height="72" rx="10" stroke="#e9eef6"/><path d="M20 50h80M42 18v18M78 18v18" stroke="#e9eef6"/><circle cx="46" cy="72" r="6" fill="#f2b53a"/><circle cx="74" cy="72" r="6"/>'),
    reg: w('<rect x="26" y="24" width="68" height="76" rx="10" stroke="#e9eef6"/><path d="M42 50h36M42 66h24"/><path d="M48 88l8 8 16-18" stroke="#3ddc97"/>'),
    team: w('<circle cx="60" cy="40" r="14"/><circle cx="26" cy="52" r="10" stroke="#5aa9ff"/><circle cx="94" cy="52" r="10" stroke="#3ddc97"/><path d="M34 98c0-16 12-26 26-26s26 10 26 26M8 92c0-10 8-18 18-18M112 92c0-10-8-18-18-18"/>'),
    bear: w('<circle cx="38" cy="38" r="12" stroke="#e9eef6"/><circle cx="82" cy="38" r="12" stroke="#e9eef6"/><circle cx="60" cy="66" r="32" stroke="#e9eef6"/><circle cx="48" cy="60" r="4" fill="#f2b53a"/><circle cx="72" cy="60" r="4" fill="#f2b53a"/><path d="M52 78q8 6 16 0"/>'),
    lock: w('<rect x="28" y="52" width="64" height="48" rx="10" stroke="#e9eef6"/><path d="M42 52V38a18 18 0 0 1 36 0v14"/><circle cx="60" cy="76" r="6" fill="#f2b53a"/>'),
    users: w('<circle cx="46" cy="44" r="14" stroke="#e9eef6"/><path d="M20 96c0-16 12-26 26-26s26 10 26 26" stroke="#e9eef6"/><path d="M84 52v24M72 64h24" stroke="#3ddc97"/>'),
    flag: w('<path d="M32 104V20" stroke="#e9eef6"/><path d="M32 24h58l-12 18 12 18H32" fill="#f2b53a22"/>'),
    map: w('<path d="M16 34l28-10 32 12 28-10v60l-28 10-32-12-28 10z" stroke="#e9eef6"/><path d="M44 24v60M76 36v60"/>'),
    tool: w('<circle cx="60" cy="60" r="34" stroke="#e9eef6"/><path d="M60 38v24l16 10"/>'),
    srv: w('<rect x="24" y="22" width="72" height="26" rx="8" stroke="#e9eef6"/><rect x="24" y="56" width="72" height="26" rx="8" stroke="#e9eef6"/><circle cx="40" cy="35" r="4" fill="#3ddc97"/><circle cx="40" cy="69" r="4" fill="#3ddc97"/><path d="M60 88v16M42 104h36"/>')
  };
})();
const Tour = {
  open: false,
  role: function () { const m = Shell.me[Shell.server]; if (!m) return null; if (m.status === 'leader') return 'leader'; if (Shell.isAdmin && !(m && m.status === 'approved')) return 'owner'; if (m && m.status === 'approved') return 'player'; return null; },
  /* called after every redraw of the page frame: shows the tour (first time) or the release notes (first time on a new version) */
  maybe: function () {
    if (window.HUB_NO_TOUR || Tour.open || !API.token || !Shell.server) return;
    if (!Flags.set) { Flags.load(); return; }
    const role = Tour.role(); if (!role) return;
    if (role === 'owner' && Shell.isAdmin === null) return;
    const tk = 'tour:' + Shell.server;
    if (!Flags.has(tk)) { Flags.put('wn:' + WN.id); Tour.show(role, true); return; }
    if (!Flags.has('wn:' + WN.id)) Tour.news(true);
  },
  card: function (icon, title, body, foot) {
    const ov = el('div', 'tourov'), sh = el('div', 'toursheet'); sh.setAttribute('role', 'dialog'); sh.setAttribute('aria-modal', 'true'); ov.appendChild(sh);
    const ill = el('div', 'tourill'); ill.innerHTML = icon; sh.appendChild(ill); return { ov: ov, sh: sh };
  },
  show: function (role, mark) {
    const steps = TOURS[role]; if (!steps || Tour.open) return; Tour.open = true; let i = 0; const L = role === 'player';
    const ov = el('div', 'tourov'), sh = el('div', 'toursheet'); sh.setAttribute('role', 'dialog'); sh.setAttribute('aria-modal', 'true'); sh.setAttribute('aria-labelledby', 'tourt'); ov.appendChild(sh);
    const prev = document.activeElement;
    function close() { document.removeEventListener('keydown', key, true); if (ov.parentNode) ov.parentNode.removeChild(ov); Tour.open = false; if (mark) Flags.put('tour:' + Shell.server); if (prev && prev.focus) try { prev.focus(); } catch (e) {} }
    function key(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }
    function draw() {
      sh.textContent = ''; const s = steps[i], last = i === steps.length - 1;
      const ill = el('div', 'tourill'); ill.innerHTML = TOUR_ICO[s[0]] || ''; sh.appendChild(ill);
      sh.appendChild(el('p', 'tourstep', L ? t('tStep', { n: i + 1, m: steps.length }) : 'Step ' + (i + 1) + ' of ' + steps.length));
      const h = el('h2', '', L ? t(s[1]) : s[1]); h.id = 'tourt'; sh.appendChild(h); sh.appendChild(el('p', 'tourbody', L ? t(s[2]) : s[2]));
      const dots = el('div', 'tourdots'); steps.forEach(function (_, k) { dots.appendChild(el('i', k === i ? 'on' : '')); }); sh.appendChild(dots);
      const row = el('div', 'tourbtns'); sh.appendChild(row);
      if (i) { const b = el('button', 'btn', L ? t('tBack') : 'Back'); b.type = 'button'; b.addEventListener('click', function () { i--; draw(); }); row.appendChild(b); }
      else { const b = el('button', 'btn tourskip', L ? t('tSkip') : 'Skip'); b.type = 'button'; b.addEventListener('click', close); row.appendChild(b); }
      const n = el('button', 'btn tourgo', last ? (L ? t('tDone') : 'Done') : (L ? t('tNext') : 'Next')); n.type = 'button'; n.addEventListener('click', function () { if (last) close(); else { i++; draw(); } }); row.appendChild(n);
      n.focus();
    }
    document.addEventListener('keydown', key, true); document.body.appendChild(ov); draw();
  },
  news: function (mark) {
    if (Tour.open) return; Tour.open = true; const role = Tour.role(), L = true;
    const ov = el('div', 'tourov'), sh = el('div', 'toursheet wide'); sh.setAttribute('role', 'dialog'); sh.setAttribute('aria-modal', 'true'); sh.setAttribute('aria-labelledby', 'wnt'); ov.appendChild(sh);
    const prev = document.activeElement;
    function close() { document.removeEventListener('keydown', key, true); if (ov.parentNode) ov.parentNode.removeChild(ov); Tour.open = false; if (mark) Flags.put('wn:' + WN.id); if (prev && prev.focus) try { prev.focus(); } catch (e) {} }
    function key(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }
    const top = el('div', 'wntop'); sh.appendChild(top); top.appendChild(el('span', 'wnver', t('wnVer', { v: WN.id })));
    const x = el('button', 'wnx', '×'); x.type = 'button'; x.setAttribute('aria-label', t('tDone')); x.addEventListener('click', close); top.appendChild(x);
    const h = el('h2', '', t('wnTitle')); h.id = 'wnt'; sh.appendChild(h); sh.appendChild(el('p', 'tourbody', t('wnSub', { d: WN.date })));
    const ul = el('ul', 'wnlist'); sh.appendChild(ul);
    function item(ic, ti, bo) { const li = el('li', ''); li.appendChild(el('span', 'wnic', ic)); const d = el('div', ''); d.appendChild(el('b', '', ti)); d.appendChild(el('span', '', bo)); li.appendChild(d); ul.appendChild(li); }
    WN.items.forEach(function (x) { item(x[0], t(x[1]), t(x[2])); });
    if (role === 'leader' || role === 'owner') { sh.appendChild(el('p', 'wnlead', 'For leadership')); const ul2 = el('ul', 'wnlist'); sh.appendChild(ul2); WN.leader.forEach(function (x) { const li = el('li', ''); li.appendChild(el('span', 'wnic', x[0])); const d = el('div', ''); d.appendChild(el('b', '', x[1])); d.appendChild(el('span', '', x[2])); li.appendChild(d); ul2.appendChild(li); }); }
    const row = el('div', 'tourbtns'); sh.appendChild(row); const g = el('button', 'btn tourgo', t('wnGot')); g.type = 'button'; g.addEventListener('click', close); row.appendChild(g);
    sh.appendChild(el('p', 'muted small', t('wnFoot')));
    document.addEventListener('keydown', key, true); document.body.appendChild(ov); g.focus();
  }
};
