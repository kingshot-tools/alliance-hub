/* infusion.js - Tools > Gear Infusion Calculator. Compares upgrading one governor gear piece with raising its infusion.
   Nothing is saved. Data and method: the "Kingshot Governor Gear calculator" by Efim (https://www.youtube.com/@KingshotByEfim), used with his permission. */
const IFX_URL = 'https://www.youtube.com/@KingshotByEfim';
const IFX_D = [["Green 0★",9.35,1500,15,0],["Green 1★",12.75,3800,40,0],["Blue 0★",17.0,7000,70,0],["Blue 1★",21.25,9700,95,0],["Blue 2★",25.5,1000,10,45],["Blue 3★",29.75,1000,10,50],["Purple 0★",34.0,1500,15,60],["Purple 1★",36.89,1500,15,70],["Purple 2★",39.78,6500,65,40],["Purple 3★",42.67,8000,80,50],["Purple T1 0★",45.56,10000,95,60],["Purple T1 1★",48.45,11000,110,70],["Purple T1 2★",51.34,13000,130,85],["Purple T1 3★",54.23,15000,160,100],["Gold 0★",56.78,22000,220,40],["Gold 1★",59.33,23000,230,40],["Gold 2★",61.88,25000,250,45],["Gold 3★",64.43,26000,260,45],["Gold T1 0★",66.98,28000,280,45],["Gold T1 1★",69.53,30000,300,55],["Gold T1 2★",72.08,32000,320,55],["Gold T1 3★",74.63,35000,340,55],["Gold T2 0★",77.18,38000,390,55],["Gold T2 1★",79.73,43000,430,75],["Gold T2 2★",82.28,45000,460,80],["Gold T2 3★",84.83,48000,500,85],["Gold T3 0★",87.38,60000,600,120],["Gold T3 1★",89.93,70000,700,140],["Gold T3 2★",92.48,80000,800,160],["Gold T3 3★",95.0,90000,900,180],["Red 0★",97.5,108000,1080,220],["Red 1★",100.0,114000,1140,230],["Red 2★",102.5,121000,1210,240],["Red 3★",105.0,128000,1280,250],["Red T1 0★",107.5,154000,1540,300],["Red T1 1★",110.0,163000,1630,320],["Red T1 2★",112.5,173000,1730,340],["Red T1 3★",115.0,183000,1830,360],["Red T2 0★",117.5,220000,2200,430],["Red T2 1★",120.0,233000,2330,460],["Red T2 2★",122.5,247000,2470,490],["Red T2 3★",125.0,264000,2640,520],["Red T3 0★",127.75,288000,2880,570],["Red T3 1★",130.5,302000,3020,600],["Red T3 2★",133.25,317000,3170,630],["Red T3 3★",136.0,333000,3330,660],["Red T4 0★",138.75,358000,3580,720],["Red T4 1★",141.5,384000,3840,770],["Red T4 2★",144.25,403000,4030,810],["Red T4 3★",147.0,423000,4230,850],["Red T5 0★",150.0,451000,4510,910],["Red T5 1★",153.0,479000,4790,970],["Red T5 2★",156.0,507000,5070,1030],["Red T5 3★",159.0,535000,5350,1090],["Red T6 0★",162.0,548000,5480,1110],["Red T6 1★",165.0,565000,5650,1140],["Red T6 2★",168.0,582000,5820,1170],["Red T6 3★",171.0,599000,5990,1210]];   /* stage, base stat %, Satin, Threads, Artisans needed to reach it */
const IFX_M = [1000, 10, 2], IFX_MN = ['ifSatin', 'ifThreads', 'ifArtisans'];
let IFX = { i: 29, l: 39, m: 0 };
function ifxNum(n) { return Math.round(n).toLocaleString(); }
function ifxLimit(i, m) { const B = IFX_D[i][1], dB = IFX_D[i + 1][1] - B, c = IFX_D[i + 1][2 + m]; let best = 0; for (let L = 1; L <= 50; L++) { if (IFX_M[m] * L / (0.015 * B) <= c / (dB * (1 + 0.015 * (L - 1)))) best = L; else break; } return best; }
function renderInfusion() {
  const app = document.getElementById('app'); app.textContent = ''; app.classList.add('narrow');
  app.appendChild(el('h1', '', t('ifName'))); app.appendChild(el('p', 'muted', t('ifIntro')));
  const card = el('div', 'card'); app.appendChild(card);
  const grid = el('div', 'ifxgrid'); card.appendChild(grid);
  function fld(label, ctl) { const w = el('div', 'ifxf'); const l = el('label', 'lbl', label); ctl.id = 'ifx' + grid.childNodes.length; l.setAttribute('for', ctl.id); w.appendChild(l); w.appendChild(ctl); grid.appendChild(w); }
  const st = document.createElement('select'); IFX_D.forEach(function (r, i) { st.appendChild(new Option(r[0], String(i))); }); st.value = String(IFX.i); fld(t('ifGear'), st);
  const lv = document.createElement('input'); lv.type = 'number'; lv.min = 0; lv.max = 50; lv.step = 1; lv.inputMode = 'numeric'; lv.value = IFX.l; fld(t('ifLevel'), lv);
  const mt = document.createElement('select'); IFX_MN.forEach(function (k, i) { mt.appendChild(new Option(t(k), String(i))); }); mt.value = String(IFX.m); fld(t('ifMat'), mt);
  const rec = el('p', 'ifxrec'); rec.setAttribute('aria-live', 'polite'); rec.setAttribute('aria-atomic', 'true'); card.appendChild(rec);
  const kp = el('div', 'ifxkpi'); card.appendChild(kp); const tw = el('div', 'gridwrap'); card.appendChild(tw);
  function draw() {
    IFX.i = Number(st.value); IFX.m = Number(mt.value); let L = Math.floor(Number(lv.value)); if (!(L >= 0)) L = 0; if (L > 50) L = 50; IFX.l = L;
    const i = IFX.i, m = IFX.m, B = IFX_D[i][1], last = i >= IFX_D.length - 1, mn = t(IFX_MN[m]);
    kp.textContent = ''; tw.textContent = ''; rec.className = 'ifxrec';
    function k(a, b) { const d = el('div', 'ifxk'); d.appendChild(el('span', 'muted', a)); d.appendChild(el('strong', '', b)); kp.appendChild(d); }
    k(t('ifNow'), (B * (1 + 0.015 * L)).toFixed(2) + '%');
    if (last) { rec.textContent = t('ifLast'); return; }
    k(t('ifLimit'), String(ifxLimit(i, m)));
    const dB = IFX_D[i + 1][1] - B, gain = dB * (1 + 0.015 * L), gc = IFX_D[i + 1][2 + m], ic = IFX_M[m] * (L + 1), gp = gc / gain, ip = ic / (0.015 * B);
    const gearBetter = L >= 50 || gp <= ip;
    if (L >= 50) rec.textContent = t('ifMaxInf');
    else rec.textContent = (gearBetter ? t('ifUpGear', { s: IFX_D[i + 1][0] }) : t('ifUpInf', { n: L + 1 })) + ' ' + t('ifLess', { p: Math.round((gearBetter ? ip / gp : gp / ip) * 100 - 100), m: mn });
    rec.classList.add(gearBetter ? 'g' : 'i');
    const tb = document.createElement('table'); tb.className = 'bmatrix ifxt'; tw.appendChild(tb);
    const hr = tb.insertRow(); hr.appendChild(el('th', '', '')); hr.appendChild(el('th', '', t('ifColGear', { s: IFX_D[i + 1][0] }))); hr.appendChild(el('th', '', L < 50 ? t('ifColInf', { n: L + 1 }) : '-'));
    function row(a, b, c) { const r = tb.insertRow(); r.insertCell().textContent = a; r.insertCell().textContent = b; r.insertCell().textContent = c; }
    row(t('ifGain'), '+' + gain.toFixed(2) + '%', L < 50 ? '+' + (0.015 * B).toFixed(2) + '%' : '-');
    [0, 1, 2].forEach(function (x) { row(t(IFX_MN[x]), ifxNum(IFX_D[i + 1][2 + x]), L < 50 ? ifxNum(IFX_M[x] * (L + 1)) : '-'); });
    row(t('ifPer', { m: mn }), ifxNum(gp), L < 50 ? ifxNum(ip) : '-');
  }
  [st, lv, mt].forEach(function (c) { c.addEventListener('input', draw); }); draw();
  app.appendChild(el('p', 'hint', t('ifNote')));
  const cr = el('p', 'hint'); cr.appendChild(document.createTextNode(t('ifCredit') + ' ')); const a = el('a', '', t('ifChannel')); a.href = IFX_URL; a.target = '_blank'; a.rel = 'noopener noreferrer'; cr.appendChild(a); app.appendChild(cr);
}
