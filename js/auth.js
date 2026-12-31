/* auth.js - login form shared by leadership and admin. opts: {admin:true} = must be platform admin; {keep:true} = offers "stay logged in". */
function loginForm(app, opts, onOk) {
  const card = el('div', 'card login'); app.appendChild(card);
  card.appendChild(el('label', 'lbl', 'In-game name or email'));
  const em = document.createElement('input'); em.type = 'text'; em.autocomplete = 'username'; em.autocapitalize = 'off'; em.spellcheck = false; em.value = (window.LOGIN_EMAIL || ''); card.appendChild(em);
  let sv = null;
  if (opts.keep) { card.appendChild(el('label', 'lbl', 'Server number')); sv = document.createElement('input'); sv.type = 'text'; sv.inputMode = 'numeric'; sv.maxLength = 5; sv.autocomplete = 'off'; sv.value = String((typeof Shell !== 'undefined' && Shell.server) || window.LOGIN_SERVER || ''); card.appendChild(sv); card.appendChild(el('p', 'hint', 'Needed when you log in with your in-game name: the same name can exist on two servers.')); }
  card.appendChild(el('label', 'lbl', 'Password'));
  const pw = document.createElement('input'); pw.type = 'password'; pw.autocomplete = 'current-password'; card.appendChild(pwEye(pw));
  let keep = null;
  if (opts.keep) { const l = el('label', 'chk'); keep = document.createElement('input'); keep.type = 'checkbox'; keep.checked = true; l.appendChild(keep); l.appendChild(el('span', '', 'Stay logged in on this device')); card.appendChild(l); }
  const msg = el('p', 'msg err'); msg.hidden = true; card.appendChild(msg);
  const b = el('button', 'send', 'Log in'); b.type = 'button'; card.appendChild(b);
  function go() {
    b.disabled = true; msg.hidden = true;
    API.loginEmail(em.value, sv ? sv.value : '').then(function (addr) { return fetch(API.authBase() + '/token?grant_type=password', {
      method: 'POST', headers: { apikey: APP_CONFIG.supabaseKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: addr, password: pw.value })
    }); }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); }).then(function (x) {
      if (!x.ok || !x.j.access_token) throw new Error('login');
      window.LOGIN_EMAIL = em.value.trim(); if (sv && sv.value) window.LOGIN_SERVER = sv.value.trim(); pw.value = '';
      API.setSession(x.j, keep ? keep.checked : false);
      return opts.admin ? API.rpc('is_admin_me', {}) : true;
    }).then(function (okAdmin) {
      if (!okAdmin) { API.logout(); throw new Error('notadmin'); }
      onOk();
    }).catch(function (e) { API.logout(); b.disabled = false; msg.textContent = e.message === 'notadmin' ? 'This account is not a platform admin.' : e.message === 'server' ? 'Write the server number.' : 'Login failed.'; msg.hidden = false; });
  }
  b.addEventListener('click', go);
  pw.addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
}
