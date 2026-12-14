/* app.js - starts the page and switches between screens (#/ = events, #/e/<id> = registration, #/setup = setup check). */
function route() {
  Shell.update();
  const h = location.hash || '#/';
  document.getElementById('app').classList.remove('wide', 'narrow');
  if (PAGE_LEAVE) PAGE_LEAVE();
  if (typeof rcLeave === 'function' && !/^#\/(?:[0-9]{1,5}\/)?rally\/?$/.test(h)) rcLeave();
  let m;
  if ((m = h.match(/^#\/(?:([0-9]{1,5})\/)?e\/([0-9a-f-]{36})$/i))) renderRegister(m[2], m[1] ? Number(m[1]) : null);
  else if ((m = h.match(/^#\/([0-9]{1,5})\/lead\/schedule(?:\/([^/]+))?\/?$/))) renderLeadSchedule(Number(m[1]), m[2] ? decodeURIComponent(m[2]) : null);
  else if ((m = h.match(/^#\/([0-9]{1,5})\/schedule(?:\/([^/]+))?\/?$/))) renderSchedule(Number(m[1]), m[2] ? decodeURIComponent(m[2]) : null);
  else if ((m = h.match(/^#\/([0-9]{1,5})\/lead\/people\/?$/))) renderLeaders(Number(m[1]));
  else if (h === '#/account') renderAccount();
  else if (/^#\/(?:[0-9]{1,5}\/)?rally\/?$/.test(h)) renderRally();
  else if ((m = h.match(/^#\/([0-9]{1,5})\/lead\/buffs\/?$/))) renderLeadBuffs(Number(m[1]));
  else if ((m = h.match(/^#\/([0-9]{1,5})\/buffs\/?$/))) renderBuffs(Number(m[1]));
  else if ((m = h.match(/^#\/([0-9]{1,5})\/lead\/([0-9a-f-]{36})$/i))) renderLeadEvent(Number(m[1]), m[2]);
  else if ((m = h.match(/^#\/([0-9]{1,5})\/lead\/?$/))) renderLeadHome(Number(m[1]));
  else if ((m = h.match(/^#\/(?:([0-9]{1,5})\/)?p\/([0-9a-f-]{36})$/i))) renderPlanView(m[2], m[1] ? Number(m[1]) : null);
  else if (h === '#/setup') renderSetup();
  else if (h === '#/admin') renderAdmin();
  else if ((m = h.match(/^#\/([0-9]{1,5})\/?$/))) renderHome(Number(m[1]));
  else renderServerPicker();
  window.scrollTo(0, 0);
}
function renderSetup() {
  const app = document.getElementById('app'); app.textContent = '';
  const cfg = window.APP_CONFIG || {};
  const card = el('div', 'card'); app.appendChild(card);
  card.appendChild(el('h1', '', 'Setup check'));
  const li = function (ok, text) { const r = el('p', 'chk'); r.appendChild(el('span', 'dot ' + (ok ? 'ok' : 'bad'))); r.appendChild(el('span', '', text)); card.appendChild(r); return r; };
  li(!!cfg.supabaseUrl, 'Environment: ' + (cfg.env || '?'));
  const db = li(false, 'Database…');
  DB.communities().then(function (list) {
    db.firstChild.className = 'dot ok';
    db.lastChild.textContent = 'Database OK · servers: ' + (list.map(function (c) { return c.server_number || c.slug; }).join(', ') || 'none yet');
  }).catch(function (e) { db.firstChild.className = 'dot bad'; db.lastChild.textContent = 'Database failed (' + e.message + ')'; });
}
window.addEventListener('hashchange', route);
(function start() {
  const cfg = window.APP_CONFIG || {};
  const env = document.getElementById('env');
  if (cfg.env && cfg.env !== 'prod') { env.textContent = cfg.env; env.hidden = false; }      // the test site shows a DEV badge
  Shell.init();
  setLang(pickLang());
})();
