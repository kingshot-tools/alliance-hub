/* ui.js - small in-page messages: toast (shown at the bottom), confirm and prompt dialogs in the site's own design */
function uiToast(text, kind) {
  let box = document.getElementById('toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite'); document.body.appendChild(box); }
  const t = document.createElement('div'); t.className = 'toast ' + (kind === 'err' ? 'err' : 'ok'); t.textContent = text; box.appendChild(t);
  const x = function () { t.classList.add('out'); setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 300); };
  t.addEventListener('click', x); setTimeout(x, kind === 'err' ? 8000 : 4500);
}
function uiDialog(text, opt, done) {
  if (window.HUB_AUTO_YES) { done(opt.prompt ? (opt.value || 'x') : true); return; }
  const ov = document.createElement('div'); ov.className = 'dlg-ov';
  const d = document.createElement('div'); d.className = 'dlg'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); ov.appendChild(d);
  const p = document.createElement('p'); p.textContent = text; d.appendChild(p);
  let inp = null; if (opt.prompt) { inp = document.createElement('input'); inp.type = 'text'; inp.value = opt.value || ''; inp.maxLength = 40; d.appendChild(inp); }
  const row = document.createElement('div'); row.className = 'btnrow'; d.appendChild(row);
  const no = document.createElement('button'); no.type = 'button'; no.className = 'btn small'; no.textContent = opt.cancel || 'Cancel';
  const ok = document.createElement('button'); ok.type = 'button'; ok.className = 'btn small dlg-ok' + (opt.danger ? ' danger' : ''); ok.textContent = opt.ok || 'OK';
  row.appendChild(no); row.appendChild(ok);
  function close(v) { document.removeEventListener('keydown', key, true); if (ov.parentNode) ov.parentNode.removeChild(ov); if (prev && prev.focus) prev.focus(); done(v); }
  function key(e) { if (e.key === 'Escape') { e.stopPropagation(); close(opt.prompt ? null : false); } }
  const prev = document.activeElement;
  no.addEventListener('click', function () { close(opt.prompt ? null : false); }); ok.addEventListener('click', function () { close(opt.prompt ? inp.value : true); });
  ov.addEventListener('click', function (e) { if (e.target === ov) close(opt.prompt ? null : false); });
  if (inp) inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); close(inp.value); } });
  document.addEventListener('keydown', key, true);
  document.body.appendChild(ov); (inp || ok).focus();
}
function uiConfirm(text, yes, opt) { uiDialog(text, opt || { danger: /^(delete|remove|hide|unpublish)/i.test(text) }, function (v) { if (v) yes(); }); }
function uiPrompt(text, value, yes) { uiDialog(text, { prompt: true, value: value }, function (v) { if (v != null) yes(v); }); }

/* a roster picker: search, tick players, Save. opt = { title, roster: [{name, tag}], selected: [names], max, onSave(names) } */
function uiPick(opt) {
  const key = function (n) { return String(n || '').toLowerCase().replace(/[\s_.'’\-]/g, ''); };
  const sel = {}; (opt.selected || []).forEach(function (n) { sel[key(n)] = n; });
  const byKey = {}; opt.roster.forEach(function (p) { byKey[key(p.name)] = p; });
  const extra = (opt.selected || []).filter(function (n) { return !byKey[key(n)]; });   // typed names that are not registered players
  const ov = document.createElement('div'); ov.className = 'dlg-ov';
  const d = document.createElement('div'); d.className = 'dlg wide'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); ov.appendChild(d);
  const h = document.createElement('h2'); h.textContent = opt.title; d.appendChild(h);
  const q = document.createElement('input'); q.type = 'search'; q.placeholder = 'Search a player'; q.autocomplete = 'off'; d.appendChild(q);
  const cnt = document.createElement('p'); cnt.className = 'muted'; d.appendChild(cnt);
  const box = document.createElement('div'); box.className = 'pickbox'; d.appendChild(box);
  const add = document.createElement('div'); add.className = 'pickrow'; const ni = document.createElement('input'); ni.type = 'text'; ni.maxLength = 40; ni.placeholder = 'A name that is not in the list'; add.appendChild(ni);
  const ab = document.createElement('button'); ab.type = 'button'; ab.className = 'btn small'; ab.textContent = 'Add name'; add.appendChild(ab); d.appendChild(add);
  const row = document.createElement('div'); row.className = 'btnrow'; d.appendChild(row);
  const no = document.createElement('button'); no.type = 'button'; no.className = 'btn small'; no.textContent = opt.cancel || 'Cancel';
  const ok = document.createElement('button'); ok.type = 'button'; ok.className = 'btn small dlg-ok'; ok.textContent = 'Save'; row.appendChild(no); row.appendChild(ok);
  const all = opt.roster.slice().sort(function (a, b) { return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1; }).concat(extra.map(function (n) { return { name: n, tag: '' }; }));
  function nsel() { return Object.keys(sel).length; }
  function draw() {
    const f = key(q.value); box.textContent = '';
    all.forEach(function (p) {
      if (f && key(p.name).indexOf(f) === -1) return;
      const lb = document.createElement('label'); lb.className = 'pickitem'; const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!sel[key(p.name)];
      cb.addEventListener('change', function () {
        if (cb.checked) { if (opt.max && nsel() >= opt.max) { cb.checked = false; uiToast('At most ' + opt.max + ' players.', 'err'); return; } sel[key(p.name)] = p.name; } else delete sel[key(p.name)];
        cnt.textContent = nsel() + ' selected' + (opt.max ? ' of ' + opt.max : '');
      });
      lb.appendChild(cb); const s = document.createElement('span'); s.textContent = p.name; lb.appendChild(s);
      if (p.tag) { const c = document.createElement('small'); c.className = 'chip'; c.textContent = p.tag; lb.appendChild(c); }
      box.appendChild(lb);
    });
    if (!box.firstChild) { const m = document.createElement('p'); m.className = 'muted'; m.textContent = 'No player matches.'; box.appendChild(m); }
    cnt.textContent = nsel() + ' selected' + (opt.max ? ' of ' + opt.max : '');
  }
  function close() { if (ov.parentNode) ov.parentNode.removeChild(ov); document.removeEventListener('keydown', onkey, true); }
  function onkey(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }
  function addName() { const n = ni.value.trim(); if (!n) return; const k = key(n); if (!byKey[k] && !all.some(function (p) { return key(p.name) === k; })) all.push({ name: n, tag: '' }); if (!sel[k]) { if (opt.max && nsel() >= opt.max) { uiToast('At most ' + opt.max + ' players.', 'err'); return; } sel[k] = n; } ni.value = ''; draw(); }
  ab.addEventListener('click', addName); ni.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); addName(); } });
  q.addEventListener('input', draw); no.addEventListener('click', close); ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
  ok.addEventListener('click', function () { const names = Object.keys(sel).map(function (k) { return sel[k]; }); close(); opt.onSave(names); });
  document.addEventListener('keydown', onkey, true); draw(); document.body.appendChild(ov); q.focus();
}

/* an emoji button for a text box (a PC has no emoji keyboard). uiEmoji(input) returns a button to put next to the box */
const UI_EMOJI = ['⚔️','🛡️','🏰','🐻','🐉','🔥','🏹','🐎','🎯','⏰','📣','🏆','💎','🪙','👑','🚩','🗡️','💥','⭐','🌟','✨','⚡','❄️','🌋','🌊','🌙','☀️','🧭','🗺️','🪖','🏴','🏳️','🎁','📦','🔔','📢','❗','❓','✅','❌','⚠️','🔒','🔑','📅','🕒','⏳','🤝','💪','🔱','🛠️','⛏️','🌾','🪵','🪨','🍖','🍺','🐺','🦅','🦁','🐲','🧙','🧛','💀','☠️','👹','🎪','🎲','🎉','👍','👀','❤️','💙','💚','💛','🧡','💜','🟥','🟧','🟨','🟩','🟦','🟪','⬛','⬜','➡️','⬆️','⬇️','⬅️','1️⃣','2️⃣','3️⃣','4️⃣','5️⃣'];
function uiEmoji(input) {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'btn small emojibtn'; b.textContent = '😀'; b.setAttribute('aria-label', 'Add an icon'); b.title = 'Add an icon';
  b.addEventListener('click', function () {
    const ov = document.createElement('div'); ov.className = 'dlg-ov'; const d = document.createElement('div'); d.className = 'dlg wide'; d.setAttribute('role', 'dialog'); ov.appendChild(d);
    const h = document.createElement('h2'); h.textContent = 'Choose an icon'; d.appendChild(h);
    const g = document.createElement('div'); g.className = 'emojigrid'; d.appendChild(g);
    function close() { if (ov.parentNode) ov.parentNode.removeChild(ov); document.removeEventListener('keydown', onkey, true); }
    function onkey(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }
    UI_EMOJI.forEach(function (e) {
      const x = document.createElement('button'); x.type = 'button'; x.textContent = e; x.setAttribute('aria-label', e);
      x.addEventListener('click', function () {
        const s = input.selectionStart == null ? input.value.length : input.selectionStart, en = input.selectionEnd == null ? s : input.selectionEnd;
        const v = input.value.slice(0, s) + e + input.value.slice(en);
        if (input.maxLength > 0 && v.length > input.maxLength) { uiToast('The text is full.', 'err'); return; }
        input.value = v; input.dispatchEvent(new Event('input', { bubbles: true })); close(); input.focus(); try { input.setSelectionRange(s + e.length, s + e.length); } catch (er) {}
      }); g.appendChild(x);
    });
    const row = document.createElement('div'); row.className = 'btnrow'; const no = document.createElement('button'); no.type = 'button'; no.className = 'btn small'; no.textContent = 'Close'; no.addEventListener('click', close); row.appendChild(no); d.appendChild(row);
    ov.addEventListener('click', function (ev) { if (ev.target === ov) close(); }); document.addEventListener('keydown', onkey, true); document.body.appendChild(ov);
  });
  return b;
}
