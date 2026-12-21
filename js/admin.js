/* admin.js - owner-only page: log in, then create a new game server. Admin screen is English only. */
let ADM = { email: null };
function renderAdmin() {
  const app = document.getElementById('app'); app.textContent = '';
  const back = el('a', 'back', t('back')); back.href = '#/'; app.appendChild(back);
  app.appendChild(el('h1', 'logintitle', 'Admin'));
  if (!API.token) return drawLogin(app);
  drawServers(app);
}
function drawLogin(app) { loginForm(app, { admin: true }, renderAdmin); }
const ADM_ERR = { not_admin: 'Not allowed.', no_server: 'Server not found.', alliance_exists: 'That alliance already exists on this server.', too_many: 'A server can have up to 12 alliances.', bad_number: 'Server number must be 1 to 99999.', bad_name: 'Name needs 2 to 60 characters.', bad_alliances: 'Alliance tags: 2 to 8 characters each, no duplicates, at least one.',
                  server_exists: 'That server number already exists.', no_user: 'No login exists for that owner email. Create it in Supabase (Authentication > Users) first, or leave the field empty.' };
function drawServers(app) {
  const out = el('div', 'card admincard'); out.appendChild(el('strong', '', 'Servers')); const ul = el('div', 'srvlist'); out.appendChild(ul); app.appendChild(out);
  function refresh() { DB.communities().then(function (l) { ul.textContent = ''; l.forEach(function (c) {
    const r = el('div', 'srvrow'); const a = el('a', '', (c.server_number || '—') + ' · ' + c.name); if (c.server_number) a.href = '#/' + c.server_number + '/'; r.appendChild(a);
    const tags = el('span', 'muted small', ''); r.appendChild(tags); ul.appendChild(r);
    const loadTags = function () { DB.alliances(c.id).then(function (al) { tags.textContent = al.map(function (x) { return x.tag; }).join(', '); }).catch(function () {}); }; loadTags();
    const add = el('div', 'srvadd'); r.appendChild(add); const ti = document.createElement('input'); ti.type = 'text'; ti.maxLength = 8; ti.placeholder = 'New alliance tag'; ti.autocomplete = 'off'; ti.setAttribute('aria-label', 'New alliance tag for server ' + c.server_number);
    const ab = el('button', 'btn small', 'Add alliance'); ab.type = 'button'; const am = el('p', 'msg'); am.hidden = true; add.appendChild(ti); add.appendChild(ab); r.appendChild(am);
    ab.addEventListener('click', function () {
      ab.disabled = true; am.hidden = true;
      API.rpc('alliance_add', { p_community: c.id, p_tag: ti.value }).then(function (x) {
        ab.disabled = false; am.hidden = false;
        if (x && x.ok) { am.className = 'msg ok'; am.textContent = ti.value.trim().toUpperCase() + ' added.'; ti.value = ''; loadTags(); }
        else { am.className = 'msg err'; am.textContent = ADM_ERR[x && x.error] || 'Something went wrong.'; }
      }).catch(function () { ab.disabled = false; am.className = 'msg err'; am.hidden = false; am.textContent = 'Request failed.'; });
    });
  }); }).catch(function () {}); }
  refresh();
  const card = el('div', 'card admincard'); app.appendChild(card);
  card.appendChild(el('strong', '', 'Create a server'));
  function field(label, hint, ph) { card.appendChild(el('label', 'lbl', label)); if (hint) card.appendChild(el('p', 'hint', hint)); const i = document.createElement('input'); i.type = 'text'; i.autocomplete = 'off'; if (ph) i.placeholder = ph; card.appendChild(i); return i; }
  const num = field('Server number', null, '657'); num.inputMode = 'numeric';
  const nm = field('Name', null, 'Server 657');
  const al = field('Alliance tags', 'Separated by commas', 'VAL, ICE');
  const ow = field('Owner email (optional)', 'A login that already exists in Supabase. You manage every server anyway.', window.LOGIN_EMAIL || '');
  const msg = el('p', 'msg'); msg.hidden = true; card.appendChild(msg);
  const b = el('button', 'send', 'Create server'); b.type = 'button'; card.appendChild(b);
  num.addEventListener('input', function () { if (!nm.dataset.t) nm.value = num.value ? 'Server ' + num.value : ''; });
  nm.addEventListener('input', function () { nm.dataset.t = '1'; });
  b.addEventListener('click', function () {
    b.disabled = true; msg.hidden = true;
    API.rpc('create_server', { p_number: Number(num.value), p_name: nm.value, p_alliances: al.value.split(',').map(function (x) { return x.trim(); }).filter(Boolean), p_owner_email: ow.value.trim() || null })
      .then(function (r) {
        b.disabled = false; msg.hidden = false;
        if (r && r.ok) { msg.className = 'msg ok'; msg.textContent = 'Server ' + num.value + ' created, with all events as drafts. Player link: #/' + num.value + '/'; num.value = ''; nm.value = ''; nm.dataset.t = ''; refresh(); }
        else { msg.className = 'msg err'; msg.textContent = ADM_ERR[r && r.error] || 'Something went wrong.'; }
      }).catch(function () { b.disabled = false; msg.className = 'msg err'; msg.hidden = false; msg.textContent = 'Request failed. Log in again.'; API.logout(); });
  });
  const lo = el('button', 'btn', 'Log out'); lo.type = 'button'; lo.addEventListener('click', function () { API.logout(); renderAdmin(); }); app.appendChild(lo);
}
