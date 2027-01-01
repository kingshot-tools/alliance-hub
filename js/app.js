/* app.js - starts the page and switches between screens (#/ = events, #/e/<id> = registration, #/setup = setup check). */
function route() {
  Shell.update();
  const h = location.hash || '#/';
  document.getElementById('app').classList.remove('wide', 'narrow', 'profwide', 'plwide');
  if (PAGE_LEAVE) PAGE_LEAVE();
  if (typeof rcLeave === 'function' && !/^#\/(?:[0-9]{1,5}\/)?rally\/?$/.test(h)) rcLeave();
  let m;
  if ((m = h.match(/^#\/(?:([0-9]{1,5})\/)?e\/([0-9a-f-]{36})$/i))) { const ev = m[2], sv = m[1] ? Number(m[1]) : null; guard(sv, function () { renderRegister(ev, sv); }); }
  else if ((m = h.match(/^#\/q\/([0-9]{1,5})\/([0-9a-f]{32})\/?$/))) renderQuickEv(Number(m[1]), m[2]);
  else if ((m = h.match(/^#\/kq\/([0-9]{1,5})\/([0-9a-f]{32})\/?$/))) renderKvQuick(Number(m[1]), m[2]);
  else if ((m = h.match(/^#\/([0-9]{1,5})\/lead\/schedule(?:\/([^/]+))?\/?$/))) renderLeadSchedule(Number(m[1]), m[2] ? decodeURIComponent(m[2]) : null);
  else if ((m = h.match(/^#\/([0-9]{1,5})\/schedule(?:\/([^/]+))?\/?$/))) { const sv = Number(m[1]), tg = m[2] ? decodeURIComponent(m[2]) : null; guard(sv, function () { renderSchedule(sv, tg); }); }
  else if ((m = h.match(/^#\/([0-9]{1,5})\/lead\/people\/?$/))) renderLeaders(Number(m[1]));
  else if ((m = h.match(/^#\/([0-9]{1,5})\/lead\/players\/?$/))) renderLeadPlayers(Number(m[1]));
  else if ((m = h.match(/^#\/([0-9]{1,5})\/me\/?$/))) { const sv = Number(m[1]); guard(sv, function () { renderProfile(sv); }); }
  else if ((m = h.match(/^#\/([0-9]{1,5})\/formation\/?$/))) { const sv = Number(m[1]); guard(sv, function () { if (modBlocked('formation')) return; renderFormation(sv); }); }
  else if (h === '#/account') renderAccount();
  else if (/^#\/(?:[0-9]{1,5}\/)?rally\/?$/.test(h)) { if (!modBlocked('rally')) renderRally(); }
  else if (/^#\/(?:[0-9]{1,5}\/)?infusion\/?$/.test(h)) { if (!modBlocked('infusion')) renderInfusion(); }
  else if ((m = h.match(/^#\/([0-9]{1,5})\/lead\/crests\/?$/))) renderLeadCrests(Number(m[1]));
  else if ((m = h.match(/^#\/([0-9]{1,5})\/lead\/appointments\/?$/))) renderLeadAppt(Number(m[1]));
  else if ((m = h.match(/^#\/([0-9]{1,5})\/lead\/lookup\/?$/))) renderLeadLookup(Number(m[1]));
  else if ((m = h.match(/^#\/([0-9]{1,5})\/appointments\/?$/))) { const sv = Number(m[1]); guard(sv, function () { renderAppointments(sv); }); }
  else if ((m = h.match(/^#\/([0-9]{1,5})\/lead\/modules\/?$/))) renderLeadModules(Number(m[1]));
  else if ((m = h.match(/^#\/([0-9]{1,5})\/lead\/transfers\/?$/))) renderTransfers(Number(m[1]), 'lead');
  else if ((m = h.match(/^#\/([0-9]{1,5})\/transfers\/?$/))) renderTransfers(Number(m[1]), 'mgr');
  else if ((m = h.match(/^#\/([0-9]{1,5})\/lead\/buffs\/?$/))) renderLeadBuffs(Number(m[1]));
  else if ((m = h.match(/^#\/([0-9]{1,5})\/buffs\/?$/))) { const sv = Number(m[1]); guard(sv, function () { if (modBlocked('buffs')) return; renderBuffs(sv); }); }
  else if ((m = h.match(/^#\/([0-9]{1,5})\/lead\/([0-9a-f-]{36})$/i))) renderLeadEvent(Number(m[1]), m[2]);
  else if ((m = h.match(/^#\/([0-9]{1,5})\/lead\/?$/))) renderLeadHome(Number(m[1]));
  else if ((m = h.match(/^#\/(?:([0-9]{1,5})\/)?p\/([0-9a-f-]{36})$/i))) { const ev = m[2], sv = m[1] ? Number(m[1]) : null; guard(sv, function () { renderPlanView(ev, sv); }); }
  else if (h === '#/setup') renderSetup();
  else if (h === '#/admin/battles') renderBattles();
  else if (h === '#/admin') renderAdmin();
  else if ((m = h.match(/^#\/([0-9]{1,5})\/?$/))) { const sv = Number(m[1]); guard(sv, function () { renderHome(sv); }); }
  else renderServerPicker();
  window.scrollTo(0, 0);
}
/* every page with data of a server needs a confirmed player (or a leader) */
function guard(server, fn) { playerGate(server, document.getElementById('app'), fn); }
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

/* a page whose module the player's alliance switched off */
function modBlocked(key) {
  if (!Shell.modHidden(key)) return false;
  const app = document.getElementById('app'); app.textContent = ''; app.appendChild(el('p', 'msg', t('modOff'))); return true;
}
