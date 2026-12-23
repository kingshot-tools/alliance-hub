/* share.js - "Share summary": the plan of an event as short plain-text messages (max 200 characters each) that leadership copies into the game chat.
 * Leadership screens only (English). Pure functions: Share.pack / Share.items; the card is drawn by Share.card. Never put power or attendance in a summary. */
(function (root) {
  const MAX = 200;
  /* cut text so that every piece is at most `room` characters, at the last separator that fits */
  function cut(text, room) {
    if (text.length <= room) return [text, ''];
    let at = -1;
    ['; ', '. ', ', ', ' '].some(function (sep) { const i = text.lastIndexOf(sep, room - sep.length + 1); if (i > room * 0.4) { at = i + sep.length; return true; } return false; });
    if (at < 0) at = room;
    return [text.slice(0, at).replace(/[\s,;]+$/, ''), text.slice(at).replace(/^\s+/, '')];
  }
  /* head: "TEAM 1", body: the sentences. Returns messages like "TEAM 1: ..." and, when too long, "TEAM 1 (2/3): ..." */
  function pack(head, body, max) {
    max = max || MAX; body = String(body || '').replace(/\s*\n+\s*/g, ' ').replace(/\s+/g, ' ').trim();
    const one = head + ': ' + body; if (one.length <= max || !body) return [body ? one : head];
    const parts = []; let rest = body, n = 0;
    while (rest) { n++; const pre = head + ' (99/99): '; const r = cut(rest, max - pre.length); parts.push(r[0]); rest = r[1]; if (n > 30) break; }
    return parts.map(function (p, i) { return head + ' (' + (i + 1) + '/' + parts.length + '): ' + p; });
  }
  /* items: [{label, head, body, group?}] -> blocks [{label, text, group}] */
  function blocks(items, max) {
    const out = [];
    items.forEach(function (it) {
      if (it.text != null) { out.push({ label: it.label, text: it.text, group: it.group }); return; }
      const m = pack(it.head, it.body, max); m.forEach(function (t, i) { out.push({ label: it.label + (m.length > 1 ? ' (' + (i + 1) + '/' + m.length + ')' : ''), text: t, group: it.group }); });
    });
    return out;
  }
  function join(list) { return list.filter(Boolean).join(' '); }

  /* ---------------------------------------------------------------- screen */
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function copy(text, what) {
    const done = function () { if (typeof uiToast === 'function') uiToast('Copied: ' + what); };
    const fallback = function () { const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); done(); } catch (e) {} ta.remove(); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback); else fallback();
  }
  /* parent: where the card goes; items: see blocks(); opts: {title, hint} */
  function card(parent, items, opts) {
    opts = opts || {};
    const c = el('div', 'card sharecard'); parent.appendChild(c);
    c.appendChild(el('strong', '', opts.title || 'Share summary'));
    c.appendChild(el('p', 'hint', 'Short messages for the game chat, each ' + MAX + ' characters or less. Press Copy, then paste in the chat. You can edit a message before copying it. Nothing here is published or saved.'));
    const list = blocks(items), groups = [];
    list.forEach(function (b) { if (b.group && groups.indexOf(b.group) === -1) groups.push(b.group); });
    let cur = groups.length ? (opts.group && groups.indexOf(opts.group) !== -1 ? opts.group : groups[0]) : null;
    const bar = el('div', 'sharebar'); c.appendChild(bar);
    const host = el('div', 'sharelist'); c.appendChild(host);
    function shown() { return list.filter(function (b) { return !b.group || b.group === cur || b.group === '*'; }); }
    function draw() {
      host.textContent = ''; bar.textContent = '';
      if (groups.length) {
        const ch = el('div', 'chips'); bar.appendChild(ch);
        groups.forEach(function (g) { const b = el('button', 'chipbtn', g); b.type = 'button'; b.setAttribute('aria-pressed', String(g === cur)); b.addEventListener('click', function () { cur = g; if (opts.onGroup) opts.onGroup(g); draw(); }); ch.appendChild(b); });
      }
      const ta = [];
      shown().forEach(function (b) {
        const row = el('div', 'sharerow'); host.appendChild(row);
        const head = el('div', 'sharehead'); row.appendChild(head); head.appendChild(el('span', 'sharelabel', b.label));
        const cnt = el('span', 'sharecnt'); head.appendChild(cnt);
        const t = document.createElement('textarea'); t.value = b.text; t.rows = Math.max(2, Math.ceil(b.text.length / 70)); t.setAttribute('aria-label', b.label); row.appendChild(t); ta.push(t);
        const fit = function () { cnt.textContent = t.value.length + '/' + MAX; cnt.className = 'sharecnt' + (t.value.length > MAX ? ' over' : ''); };
        const grow = function () { t.style.height = 'auto'; t.style.height = (t.scrollHeight + 2) + 'px'; };
        t.addEventListener('input', function () { fit(); grow(); }); fit(); setTimeout(grow, 0); setTimeout(grow, 300);
        const cb = el('button', 'btn small', 'Copy'); cb.type = 'button'; cb.addEventListener('click', function () { copy(t.value, b.label); }); head.appendChild(cb);
      });
      if (!ta.length) host.appendChild(el('p', 'muted', 'Nothing to share yet. Build the plan first.'));
      else {
        const all = el('button', 'btn ghost small', 'Copy all messages'); all.type = 'button'; all.addEventListener('click', function () { copy(ta.map(function (t) { return t.value; }).join('\n'), 'all messages'); }); bar.appendChild(all);
      }
    }
    draw(); return c;
  }
  const api = { MAX: MAX, cut: cut, pack: pack, blocks: blocks, join: join, card: card };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Share = api;
})(typeof window !== 'undefined' ? window : this);
