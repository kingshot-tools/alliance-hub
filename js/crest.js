/* crest.js - alliance / server crests: drawing (picture or generated shield) and the leadership upload page */
function crestEl(src, label, size) {
  const box = el('span', 'crest' + (size ? ' ' + size : ''));
  if (src && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+\/=]+$/.test(src)) {
    const im = document.createElement('img'); im.src = src; im.alt = ''; box.appendChild(im);
  } else {                                          // generated shield with the tag
    const s = String(label || '?').slice(0, 3).toUpperCase();
    box.innerHTML = '<svg viewBox="0 0 48 56" aria-hidden="true"><defs><linearGradient id="cg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6d77a"/><stop offset="1" stop-color="#b98524"/></linearGradient></defs><path d="M24 2 44 9v20c0 12-8 20-20 25C12 49 4 41 4 29V9z" fill="#101826" stroke="url(#cg)" stroke-width="3"/></svg>';
    const tx = el('b', '', s); box.appendChild(tx);
  }
  return box;
}
/* shrinks a chosen picture to 128px and gives back a png data url */
function crestFromFile(file) {
  return new Promise(function (ok, no) {
    if (!file || !/^image\//.test(file.type)) { no(new Error('Choose a picture file.')); return; }
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = function () {
      const S = 128, c = document.createElement('canvas'); c.width = S; c.height = S;
      const g = c.getContext('2d'), k = Math.max(S / im.width, S / im.height);      // fill the square, centred
      g.drawImage(im, (S - im.width * k) / 2, (S - im.height * k) / 2, im.width * k, im.height * k);
      URL.revokeObjectURL(url);
      const d = c.toDataURL('image/png');
      if (d.length > 58000) { no(new Error('That picture is too detailed. Try a simpler one.')); return; }
      ok(d);
    };
    im.onerror = function () { URL.revokeObjectURL(url); no(new Error('That file could not be read as a picture.')); };
    im.src = url;
  });
}
function renderLeadCrests(server) {
  const app = document.getElementById('app'); app.textContent = '';
  leadGate(app, function () {
    const bk = el('a', 'back', 'Leadership'); bk.href = '#/' + server + '/lead'; app.appendChild(bk);
    app.appendChild(el('h1', '', 'Crests'));
    app.appendChild(el('p', 'muted', 'Upload a picture for your alliance. It is shown in the header for your players as "TAG Hub". Square pictures work best; it is shrunk to 128 px.'));
    const box = el('div', 'plist'); app.appendChild(box); box.appendChild(el('p', 'muted', t('loading')));
    DB.communityByNumber(server).then(function (c) {
      if (!c) throw new Error('nosrv');
      return Promise.all([DB.alliances(c.id), API.rpc('can_manage', { p_community: c.id, p_alliance: null })]).then(function (x) {
        return Promise.all(x[0].map(function (a) { return x[1] ? true : API.rpc('can_manage', { p_community: c.id, p_alliance: a.id }); })).then(function (oks) {
          const rows = [];
          if (x[1]) rows.push({ id: null, label: 'Server ' + server, sub: 'Shown to people without one alliance', crest: c.crest, tag: 'S' + server });
          x[0].forEach(function (a, i) { if (oks[i]) rows.push({ id: a.id, label: a.tag + ' Hub', sub: a.name, crest: a.crest, tag: a.tag }); });
          return { c: c, rows: rows };
        });
      });
    }).then(function (r) {
      box.textContent = '';
      if (!r.rows.length) { box.appendChild(el('p', 'msg err', 'This login cannot change crests on server ' + server + '.')); return; }
      r.rows.forEach(function (row) {
        const card = el('div', 'card crestrow'); const prev = el('div', 'crestprev'); card.appendChild(prev);
        function show() { prev.textContent = ''; prev.appendChild(crestEl(row.crest, row.tag, 'big')); }
        show();
        const info = el('div', 'crestinfo'); info.appendChild(el('strong', '', row.label)); info.appendChild(el('p', 'muted', row.sub || '')); card.appendChild(info);
        const msg = el('p', 'msg', ''); msg.hidden = true;
        function save(d) {
          return API.rpc('crest_set', { p_community: r.c.id, p_alliance: row.id, p_data: d }).then(function () {
            row.crest = d; show(); msg.className = 'msg ok'; msg.textContent = d ? 'Saved.' : 'Crest removed.'; msg.hidden = false; rm.hidden = !d;
            if (Shell.al[server]) Shell.al[server].forEach(function (a) { if (a.id === row.id) a.crest = d; });
            if (!row.id && Shell.co[server]) Shell.co[server].crest = d;
            Shell.drawBrand();
          }).catch(function (e) { msg.className = 'msg err'; msg.textContent = 'Could not save (' + (e && e.message || 'error') + ').'; msg.hidden = false; });
        }
        const lab = el('label', 'btn ghost'); lab.textContent = 'Choose picture';
        const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/png,image/jpeg,image/webp'; inp.hidden = true; lab.appendChild(inp);
        inp.addEventListener('change', function () {
          const f = inp.files && inp.files[0]; if (!f) return;
          crestFromFile(f).then(save, function (e) { msg.className = 'msg err'; msg.textContent = e.message; msg.hidden = false; });
          inp.value = '';
        });
        const rm = el('button', 'btn ghost', 'Remove'); rm.type = 'button'; rm.hidden = !row.crest; rm.addEventListener('click', function () { save(''); });
        const act = el('div', 'row'); act.appendChild(lab); act.appendChild(rm); card.appendChild(act); card.appendChild(msg);
        box.appendChild(card);
      });
    }).catch(function (e) { box.textContent = ''; box.appendChild(e.message === 'nosrv' ? el('p', 'msg err', t('srvNotFound')) : loadFail(e)); });
  });
}
