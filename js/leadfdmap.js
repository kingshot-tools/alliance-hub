/* leadfdmap.js - leadership: the Map tab of a Flamedragon event (targets in order + typed teleport pins, for each hour 1..6). English only. */
function mapState() { if (!LE.map) LE.map = {}; if (!LE.mapTool) LE.mapTool = 'tg'; return LE.map; }
function mapHour() { const m = mapState(), k = String(LE.hour); if (!m[k]) m[k] = { tg: [], pins: [] }; return m[k]; }
function mapDirty() { LE.mapDirty = true; if (LE.dirtyEl) LE.dirtyEl.hidden = false; }
function saveMapLE() {
  const m = mapState(), clean = {};
  Object.keys(m).forEach(function (k) { if (m[k].tg.length || m[k].pins.length) clean[k] = { tg: m[k].tg, pins: m[k].pins.map(function (p) { return { x: Math.round(p.x), y: Math.round(p.y), n: String(p.n || '').slice(0, 24) }; }) }; });
  return API.request('POST', '/fd_map?on_conflict=event_id', { event_id: LE.id, data: clean, updated_at: new Date().toISOString() }, { Prefer: 'resolution=merge-duplicates,return=minimal' })
    .then(function () { LE.mapDirty = false; return true; })
    .catch(function (e) { say('Map not saved. ' + (e.message || ''), 'err'); return false; });
}
function drawMapTab(body) {
  const m = mapState(), hr = mapHour();
  const hb = el('div', 'hourtabs'); hb.setAttribute('role', 'tablist'); body.appendChild(hb);
  Plan.HOURS.forEach(function (x) {
    const d = m[String(x)], n = d ? d.tg.length + d.pins.length : 0;
    const b = el('button', 'tab', 'Hour ' + x); b.type = 'button'; b.setAttribute('aria-selected', String(x === LE.hour)); if (n) b.appendChild(el('small', '', String(n)));
    b.addEventListener('click', function () { LE.hour = x; drawLE(); }); hb.appendChild(b);
  });
  const row = el('div', 'fdmrow'); body.appendChild(row);
  const mc = el('div', 'card'); row.appendChild(mc);
  const tools = el('div', 'chips fdmtools'); tools.setAttribute('role', 'radiogroup'); mc.appendChild(tools);
  [['tg', 'Targets (buildings)'], ['tp', 'Teleport pins']].forEach(function (x) {
    const b = el('button', 'chipbtn', x[1]); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(LE.mapTool === x[0]));
    b.addEventListener('click', function () { LE.mapTool = x[0]; drawLE(); }); tools.appendChild(b);
  });
  const help = el('p', 'muted', LE.mapTool === 'tg' ? 'Tap a building to make it a target (it gets the next number). Tap it again to remove it.' : 'Tap the open space (the lighter areas) to drop a teleport pin, then type its name in the list next to or below the map. Pins cannot go on or next to a building or road.');
  help.setAttribute('role', 'status'); mc.appendChild(help);
  const svg = FDM.mkSvg('Flamedragon map, hour ' + LE.hour); mc.appendChild(svg); FDM.draw(svg, hr, true); FDM.legend(mc);
  svg.addEventListener('click', function (e) {
    const bt = e.target.getAttribute && e.target.getAttribute('data-b');
    if (bt) { if (LE.mapTool !== 'tg') { help.textContent = 'Too close to a building or road: teleport only works in the open space.'; return; } const i = hr.tg.indexOf(bt); if (i >= 0) hr.tg.splice(i, 1); else hr.tg.push(bt); mapDirty(); return drawLE(); }
    if (LE.mapTool !== 'tp') return;
    const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; const q = pt.matrixTransform(svg.getScreenCTM().inverse());
    if (FDM.near(q.x, q.y)) { help.textContent = 'Too close to a building or road: teleport only works in the open space.'; return; }
    if (hr.pins.length >= 14) { help.textContent = 'Up to 14 pins for one hour.'; return; }
    hr.pins.push({ x: Math.round(q.x), y: Math.round(q.y), n: 'Spot ' + (hr.pins.length + 1) }); mapDirty(); LE.mapFocus = hr.pins.length - 1; drawLE();
  });
  const side = el('div', 'card'); row.appendChild(side); side.appendChild(el('strong', '', 'Hour ' + LE.hour));
  side.appendChild(el('p', '', 'Targets in order:'));
  if (!hr.tg.length) side.appendChild(el('p', 'muted', 'None yet.'));
  const ol = el('ol', 'fdmlist'); hr.tg.forEach(function (k, i) {
    const li = el('li', '', t(FDM.NAME[k])); ol.appendChild(li);
    const up = el('button', 'btn small', '↑'); up.type = 'button'; up.setAttribute('aria-label', 'Move up'); up.disabled = i === 0; up.addEventListener('click', function () { hr.tg.splice(i - 1, 0, hr.tg.splice(i, 1)[0]); mapDirty(); drawLE(); });
    const rm = el('button', 'btn small', 'Remove'); rm.type = 'button'; rm.addEventListener('click', function () { hr.tg.splice(i, 1); mapDirty(); drawLE(); });
    li.appendChild(up); li.appendChild(rm);
  }); if (hr.tg.length) side.appendChild(ol);
  side.appendChild(el('p', '', 'Teleport pins (type a name for each):'));
  if (!hr.pins.length) side.appendChild(el('p', 'muted', 'None yet.'));
  hr.pins.forEach(function (p, i) {
    const r = el('div', 'fdmpin'); const inp = document.createElement('input'); inp.type = 'text'; inp.maxLength = 24; inp.value = p.n; inp.setAttribute('aria-label', 'Name of pin ' + (i + 1));
    inp.addEventListener('change', function () { p.n = inp.value.trim().slice(0, 24); mapDirty(); drawLE(); }); r.appendChild(inp);
    const rm = el('button', 'btn small danger', 'Remove'); rm.type = 'button'; rm.addEventListener('click', function () { hr.pins.splice(i, 1); mapDirty(); drawLE(); }); r.appendChild(rm); side.appendChild(r);
    if (LE.mapFocus === i) { setTimeout(function () { try { inp.focus(); inp.select(); } catch (e) {} }, 0); }
  });
  LE.mapFocus = null;
  const cp = el('div', 'btnrow'); side.appendChild(cp);
  [1, 2, 3, 4, 5, 6].filter(function (x) { return x !== LE.hour && m[String(x)] && (m[String(x)].tg.length || m[String(x)].pins.length); }).slice(0, 1).forEach(function (x) {
    const b = el('button', 'btn small', 'Copy hour ' + x + ' here'); b.type = 'button'; b.addEventListener('click', function () { uiConfirm('Replace hour ' + LE.hour + ' with a copy of hour ' + x + '?', function () { m[String(LE.hour)] = JSON.parse(JSON.stringify(m[String(x)])); mapDirty(); drawLE(); }); }); cp.appendChild(b);
  });
  const clr = el('button', 'btn small', 'Clear this hour'); clr.type = 'button'; clr.addEventListener('click', function () { uiConfirm('Clear the map of hour ' + LE.hour + '?', function () { m[String(LE.hour)] = { tg: [], pins: [] }; mapDirty(); drawLE(); }); }); cp.appendChild(clr);
  const bar = el('div', 'savebar'); body.appendChild(bar);
  LE.dirtyEl = el('span', 'dirty', 'Unsaved changes'); LE.dirtyEl.hidden = !(LE.mapDirty || LE.dirty); bar.appendChild(LE.dirtyEl);
  const sv = el('button', 'send', 'Save map'); sv.type = 'button'; sv.addEventListener('click', function () { saveMapLE().then(function (ok) { if (ok) say('Map saved. Players see it after you press Publish on the Plan tab.'); drawLE(); }); }); bar.appendChild(sv);
  body.appendChild(el('p', 'muted', 'The map goes to players together with the plan: press "Publish to players" on the Plan tab (the map is saved then too).'));
}
