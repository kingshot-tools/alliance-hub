/* core.js - language, small DOM helper and the database client (no libraries). */
const LANGS = [['en', 'EN', 'English'], ['it', 'IT', 'Italiano'], ['es', 'ES', 'Español'], ['de', 'DE', 'Deutsch'], ['th', 'ไทย', 'ไทย'], ['zh', '中文', '中文'], ['ar', 'ع', 'العربية']];
const RTL = ['ar'];
let LANG = 'en';

function pickLang() {
  try { const s = localStorage.getItem('hub_lang'); if (s && window.I18N[s]) return s; } catch (e) {}
  const n = (navigator.language || 'en').slice(0, 2).toLowerCase();
  return window.I18N[n] ? n : 'en';
}
function t(key, vars) {
  let s = (window.I18N[LANG] && window.I18N[LANG][key]) || window.I18N.en[key] || key;
  if (vars) Object.keys(vars).forEach(function (k) { s = s.split('{' + k + '}').join(vars[k]); });
  return s;
}
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;          // always textContent: nothing from the database is ever interpreted as HTML
  return e;
}
function setLang(l) {
  if (!window.I18N[l]) return;
  LANG = l;
  try { localStorage.setItem('hub_lang', l); } catch (e) {}
  document.documentElement.lang = l;
  document.documentElement.dir = RTL.indexOf(l) !== -1 ? 'rtl' : 'ltr';
  document.querySelectorAll('[data-i18n]').forEach(function (n) { n.textContent = t(n.getAttribute('data-i18n')); });
  drawLangs();
  if (typeof route === 'function') route();
}
function drawLangs() {
  const box = document.getElementById('langs'); box.textContent = '';
  if (typeof Ico === 'function') box.appendChild(Ico('globe'));
  const sel = document.createElement('select'); sel.id = 'langsel'; sel.setAttribute('aria-label', t('navLanguage'));
  LANGS.forEach(function (x) { const o = document.createElement('option'); o.value = x[0]; o.textContent = x[2]; o.lang = x[0]; if (x[0] === LANG) o.selected = true; sel.appendChild(o); });
  sel.addEventListener('change', function () { setLang(sel.value); });
  box.appendChild(sel);
}
function fmtUtc(iso) {
  const d = new Date(iso); if (isNaN(d)) return '';
  try { return d.toLocaleString(LANG, { timeZone: 'UTC', dateStyle: 'medium', timeStyle: 'short' }) + ' UTC'; }
  catch (e) { return d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC'; }
}

/* database client. Only the public (publishable) key is used, sent as "apikey". Leadership logs in: the login token is kept in memory
   (and, only if the person ticks "stay logged in", the refresh token in this browser). */
const API = {
  token: null, refreshToken: null,
  base: function () { return String(APP_CONFIG.supabaseUrl).replace(/\/$/, '') + '/rest/v1'; },
  authBase: function () { return String(APP_CONFIG.supabaseUrl).replace(/\/$/, '') + '/auth/v1'; },
  headers: function (extra) { const h = { apikey: APP_CONFIG.supabaseKey, 'Content-Type': 'application/json' }; if (API.token) h.Authorization = 'Bearer ' + API.token; if (typeof AC !== 'undefined') { const ac = AC.header(); if (ac) h['x-alliance-codes'] = ac; } if (extra) Object.keys(extra).forEach(function (k) { h[k] = extra[k]; }); return h; },
  setSession: function (j, keep) {
    API.token = j.access_token; API.refreshToken = j.refresh_token || API.refreshToken; if (j.user) API.user = j.user;
    if (keep !== undefined) API.keep = keep;
    try { if (API.keep && API.refreshToken) localStorage.setItem('hub_rt', API.refreshToken); } catch (e) {}
  },
  keep: false, user: null,
  /* leadership logs in with the in-game name (the database turns it into the made-up address of the account) or with a real email */
  loginEmail: function (txt, server) { txt = String(txt || '').trim(); if (txt.indexOf('@') !== -1) return Promise.resolve(txt); server = parseInt(server, 10); if (!(server >= 1)) return Promise.reject(new Error('server')); return API.rpc('hub_login_email', { p_name: txt, p_server: server }).then(function (e) { if (!e) throw new Error('name'); return e; }); },
  mustChange: function () { return !!(API.user && API.user.user_metadata && API.user.user_metadata.must_change); },
  changePassword: function (pw) {
    return fetch(API.authBase() + '/user', { method: 'PUT', headers: { apikey: APP_CONFIG.supabaseKey, 'Content-Type': 'application/json', Authorization: 'Bearer ' + API.token }, body: JSON.stringify({ password: pw, data: { must_change: false } }) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.msg || j.message || j.error_description || 'HTTP ' + r.status); if (API.user) API.user.user_metadata = Object.assign({}, API.user.user_metadata, { must_change: false }); return j; }); });
  },
  logout: function () { API.user = null; API.token = null; API.refreshToken = null; API.keep = false; try { localStorage.removeItem('hub_rt'); } catch (e) {} },
  refresh: function () {
    if (!API.refreshToken) { try { API.refreshToken = localStorage.getItem('hub_rt'); API.keep = !!API.refreshToken; } catch (e) {} }
    if (!API.refreshToken) return Promise.reject(new Error('no session'));
    return fetch(API.authBase() + '/token?grant_type=refresh_token', { method: 'POST', headers: { apikey: APP_CONFIG.supabaseKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: API.refreshToken }) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok || !j.access_token) { API.logout(); throw new Error('session expired'); } API.setSession(j); }); });
  },
  /* true when somebody is logged in (tries to continue an earlier login of this browser) */
  hasSession: function () {
    if (API.token) return Promise.resolve(true);
    if (!API._p) API._p = API.refresh().then(function () { API._p = null; return true; }, function () { API._p = null; return false; });   // one refresh at a time
    return API._p;
  },
  request: function (method, path, body, extra, retried) {
    return fetch(API.base() + path, { method: method, headers: API.headers(extra), body: body === undefined ? undefined : JSON.stringify(body) }).then(function (r) {
      if (r.status === 401 && API.refreshToken && !retried) return API.refresh().then(function () { return API.request(method, path, body, extra, true); });
      if (r.status === 204) return null;
      return r.text().then(function (txt) {
        let j = null; try { j = txt ? JSON.parse(txt) : null; } catch (e) {}
        if (!r.ok) { const err = new Error((j && (j.message || j.error)) || ('HTTP ' + r.status)); err.status = r.status; throw err; }
        return j;
      });
    });
  },
  get: function (path) { return API.request('GET', path); },
  rpc: function (name, args) { return API.request('POST', '/rpc/' + name, args); },
  patch: function (path, body) { return API.request('PATCH', path, body, { Prefer: 'return=representation' }); },
  del: function (path) { return API.request('DELETE', path); }
};
const DB = {
  communityByNumber: function (n) { return API.get('/communities?select=id,name,slug,server_number&server_number=eq.' + encodeURIComponent(n)).then(function (a) { return a[0] || null; }); },
  communityById: function (id) { return API.get('/communities?select=id,name,slug,server_number&id=eq.' + encodeURIComponent(id)).then(function (a) { return a[0] || null; }); },
  communities: function () { return API.get('/communities?select=id,name,slug,server_number&order=server_number'); },
  alliances: function (communityId) { return API.get('/alliances?select=id,tag,name&community_id=eq.' + encodeURIComponent(communityId) + '&order=tag'); },
  events: function (communityId) { return API.get('/events?select=id,type,name,status,opens_at,closes_at,alliance_id&community_id=eq.' + encodeURIComponent(communityId) + '&order=created_at.desc'); },
  event: function (id) { return API.get('/events?select=id,community_id,alliance_id,type,name,status,opens_at,closes_at,settings&id=eq.' + encodeURIComponent(id)).then(function (a) { return a[0] || null; }); }
};
/* error text for the screen: the friendly message plus the technical reason in small print */
function loadFail(e, key) {
  const box = el('div', 'msg err'); box.appendChild(el('span', '', t(key || 'hubLoadFail')));
  const why = (e && e.message) ? String(e.message).slice(0, 200) : ''; if (why && why !== 'nosrv') box.appendChild(el('small', 'why', ' (' + why + ')'));
  return box;
}
/* is registration open right now? */
function regState(ev) {
  const now = Date.now();
  if (ev.status !== 'open') return ev.status === 'published' ? 'published' : 'closed';
  if (ev.opens_at && now < Date.parse(ev.opens_at)) return 'soon';
  if (ev.closes_at && now >= Date.parse(ev.closes_at)) return 'closed';
  return 'open';
}
