/* kvboard.js - the KvK teleport map. The field is a square of 28 x 28 squares drawn as a diamond:
 * in the middle the 12 x 12 castle square (the King's Castle and a turret in each corner), around it a ring of slots 4 towns deep.
 * A town takes 2 x 2 squares. Each side of the castle square has 6 towns along it (24 slots with the 4 rows behind them) and each corner has 4 x 4 = 16 slots, so 160 slots in all.
 * Leadership puts the towns of each group on the slots; players see the result. Original drawing. */
const KVB = (function () {
  const N = 28, S = 24, C0 = 8, C1 = 19, K0 = 11, K1 = 16;      // castle square = squares 8..19, King's Castle = squares 11..16
  const PALETTE = ['#2f7fd1', '#1fa39a', '#d9822b', '#c9a227', '#8a63d2', '#d9534f', '#58b368', '#c75fa0', '#6b7fd7', '#9aa64a', '#d98a8a', '#5fb7d4'];
  const DEFAULT_GROUPS = [{ k: 'W4R', c: PALETTE[0] }, { k: 'THC', c: PALETTE[1] }, { k: 'AZ', c: PALETTE[2] }, { k: 'Turrets', c: PALETTE[3] }, { k: 'Reserve', c: PALETTE[4] }];
  const TURRETS = [[C0, C0, 'North'], [C1 - 1, C1 - 1, 'South'], [C0, C1 - 1, 'East'], [C1 - 1, C0, 'West']];   // each 2 x 2 squares, inside a corner
  function turret(r, c) { for (let i = 0; i < 4; i++) { const t = TURRETS[i]; if (r >= t[0] && r <= t[0] + 1 && c >= t[1] && c <= t[1] + 1) return t; } return null; }
  function inCastleSquare(r, c) { return r >= C0 && r <= C1 && c >= C0 && c <= C1; }
  /* the slot (top-left square) that holds square r,c, or null when the square is not part of a block */
  function slotOf(r, c) {
    if (r < 0 || c < 0 || r >= N || c >= N || inCastleSquare(r, c)) return null;
    return [r - (r % 2), c - (c % 2)];
  }
  function slots() { const a = []; for (let r = 0; r < N; r += 2) for (let c = 0; c < N; c += 2) if (slotOf(r, c)) a.push(r + ',' + c); return a; }
  const SLOTS = slots();

  /* o = { cells:{"r,c":{g,n}}, groups:[{k,c}], mode:'view'|'towns', cur:0, nameOf():string, me:fn(name)|null, onChange(), onHint(text) } */
  function make(o) {
    const box = document.createElement('div'); box.className = 'kvbbox';
    const board = document.createElement('div'); board.className = 'kvboard'; box.appendChild(board);
    board.style.gridTemplateColumns = 'repeat(' + N + ',' + S + 'px)'; board.style.gridAutoRows = S + 'px'; board.style.width = board.style.height = N * S + 'px';
    const slotEl = {};
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      if (slotOf(r, c)) { if (r % 2 || c % 2) continue; const d = document.createElement('div'); d.className = 'ksl'; d.dataset.k = r + ',' + c; d.style.gridArea = (r + 1) + '/' + (c + 1) + '/span 2/span 2'; d.appendChild(document.createElement('span')); slotEl[r + ',' + c] = d; board.appendChild(d); continue; }
      const d = document.createElement('div'), tu = turret(r, c);
      const kk = r >= K0 && r <= K1 && c >= K0 && c <= K1;
      d.className = 'kt' + (kk ? ' kk' : tu ? ' ktr' : inCastleSquare(r, c) ? ' kin' : ' kout'); d.style.gridArea = (r + 1) + '/' + (c + 1);
      let lab = ''; if (kk && r === K0 + 2 && c === K0 + 2) lab = 'Castle'; if (tu && r === tu[0] && c === tu[1]) lab = tu[2];
      d.appendChild(document.createElement('span')).textContent = lab; board.appendChild(d);
    }
    function paintAll() {
      Object.keys(slotEl).forEach(function (k) {
        const d = slotEl[k], cell = o.cells[k], sp = d.firstChild;
        if (cell && o.groups[cell.g]) { d.style.background = o.groups[cell.g].c; d.classList.add('kfull'); sp.textContent = cell.n; d.classList.toggle('kme', !!(o.me && o.me(cell.n))); }
        else { d.style.background = ''; d.classList.remove('kfull', 'kme'); sp.textContent = ''; }
      });
    }
    function hint(s) { if (o.onHint) o.onHint(s); }
    function change() { paintAll(); if (o.onChange) o.onChange(); }
    function paintSlot(k, val) {
      if (!slotEl[k]) return val;
      if (val === undefined) val = !o.cells[k];
      if (val) { const g = o.groups[o.cur]; if (!g) { hint('Add a group first.'); return val; } o.cells[k] = { g: o.cur, n: String(o.nameOf ? o.nameOf() : '').trim().slice(0, 20) || g.k }; }
      else delete o.cells[k];
      change(); return val;
    }
    let painting = null;
    function at(e) { const x = document.elementFromPoint(e.clientX, e.clientY); return x && x.closest && x.closest('.ksl'); }
    if (o.mode !== 'view') {
      board.addEventListener('pointerdown', function (e) { const d = at(e); if (!d) return; e.preventDefault(); painting = paintSlot(d.dataset.k); });
      board.addEventListener('pointermove', function (e) { if (painting === null || painting === undefined || e.buttons === 0) return; const d = at(e); if (d) { const k = d.dataset.k; if (!!o.cells[k] !== painting) paintSlot(k, painting); } });
      window.addEventListener('pointerup', function () { painting = null; });
    }
    board.addEventListener('mouseover', function (e) { const d = at(e); if (!d) return; const cell = o.cells[d.dataset.k]; hint(cell && o.groups[cell.g] ? cell.n + ' · ' + o.groups[cell.g].k : (o.mode === 'view' ? '' : 'Free slot')); });
    function fit() {   
      const w = box.clientWidth; if (!w) return;
      const diag = N * S * Math.SQRT2, f = 1, s = Math.min(1.3, w / (diag * f));
      board.style.left = (w / 2) + 'px'; board.style.top = (-diag * (1 - f) / 2 * s) + 'px'; board.style.transform = 'scale(' + s + ') rotate(45deg)'; box.style.height = (diag * f * s) + 'px';
    }
    if (window.ResizeObserver) new ResizeObserver(fit).observe(box); window.addEventListener('resize', fit);
    paintAll(); setTimeout(fit, 0);
    return { el: box, fit: fit, refresh: paintAll };
  }
  function counts(cells, groups) { const n = groups.map(function () { return 0; }); Object.keys(cells).forEach(function (k) { const g = cells[k].g; if (n[g] != null) n[g]++; }); return n; }
  /* a saved map may hold cells that are not on a slot (an older drawing): drop them */
  function clean(cells) { const out = {}; Object.keys(cells || {}).forEach(function (k) { if (SLOTS.indexOf(k) !== -1) out[k] = cells[k]; }); return out; }
  return { make: make, N: N, SLOTS: SLOTS, PALETTE: PALETTE, DEFAULT_GROUPS: DEFAULT_GROUPS, counts: counts, clean: clean, slotOf: slotOf };
})();
