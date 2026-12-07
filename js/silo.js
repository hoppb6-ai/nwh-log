// Fuel silo: log the sounding (rope from the top hatch down to the dust) and see how full it is at a glance.
// Default silo: 56 ft tall, seven 8 ft sections; the bottom section holds the controls and discharge, so 48 ft stores dust.
import { S, update } from './store.js';
import { route, act, render } from './ui.js';
import { $, esc, uid, ymd, md, nowHM, fmtNum, round2, stampMs, openSheet, closeSheet, toast } from './util.js';
import { timeField, readTime } from './fields.js';
import { series, meterDef } from './meters.js';

export const DEFAULT_SILO = { height: 56, section: 8, deadSections: 1, diameter: 22 }; // 22 ft inside diameter, measured 12/07/26
const cfg = () => Object.assign({}, DEFAULT_SILO, S().settings.silo);
const sorted = () => [...(S().silo || [])].sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
export const lastSounding = () => sorted().pop() || null;

/** Level from a sounding: ft of dust above the storage floor, % full, ft³ when the diameter is known. */
export function siloLevel(down, c = cfg()) {
  const store = c.height - c.section * c.deadSections;
  const dust = Math.max(0, Math.min(store, c.height - Number(down)));
  const area = c.diameter ? Math.PI * (c.diameter / 2) ** 2 : null;
  return { store, dust, pct: store > 0 ? dust / store * 100 : 0, cuft: area ? dust * area : null, capCuft: area ? store * area : null };
}

/** Recent fuel burn in ft³/day from the day bin cycle meter (last ~7 days of reads). */
export function burnPerDay() {
  const def = meterDef('daybin'); if (!def || !def.per) return null;
  const ser = series('daybin').filter(r => r.time); if (ser.length < 2) return null;
  const last = ser[ser.length - 1], t1 = stampMs(last.date, last.time);
  const first = ser.find(r => (t1 - stampMs(r.date, r.time)) / 864e5 <= 7.5) || ser[ser.length - 2];
  const hrs = (t1 - stampMs(first.date, first.time)) / 36e5, used = last.value - first.value;
  return hrs >= 12 && used > 0 ? used * def.per / hrs * 24 : null;
}

/** Silo drawing: sections stacked, the dead bottom section hatched, dust filled to the level. */
export function siloSvg(down, h = 240) {
  const c = cfg(), n = Math.round(c.height / c.section), W = 90, top = 18, bodyH = h - top - 8, secH = bodyH / n;
  const L = down == null || down === '' || isNaN(down) ? null : siloLevel(down, c);
  const storeTop = top, storeBot = top + secH * (n - c.deadSections);
  const fillH = L ? (storeBot - storeTop) * L.pct / 100 : 0;
  const secs = [...Array(n)].map((_, i) => { const y = top + i * secH, dead = i >= n - c.deadSections;
    return `<rect x="15" y="${y.toFixed(1)}" width="${W}" height="${secH.toFixed(1)}" fill="${dead ? 'url(#hatch)' : 'none'}" stroke="currentColor" stroke-opacity=".45" stroke-width="1.2"/>
      ${dead ? `<text x="${15 + W / 2}" y="${(y + secH / 2 + 3).toFixed(1)}" font-size="9" font-weight="700" text-anchor="middle" fill="currentColor" opacity=".7">CONTROLS</text>` : ''}`; }).join('');
  return `<svg class="silo" width="${W + 30}" height="${h}" viewBox="0 0 ${W + 30} ${h}" role="img" aria-label="${L ? `Silo ${Math.round(L.pct)}% full` : 'Silo level not set'}">
    <defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line y2="6" stroke="currentColor" stroke-opacity=".25" stroke-width="2"/></pattern></defs>
    <path d="M15 ${top} L${15 + W / 2} 4 L${15 + W} ${top} Z" fill="none" stroke="currentColor" stroke-opacity=".45" stroke-width="1.2"/>
    ${fillH > 0 ? `<rect x="15" y="${(storeBot - fillH).toFixed(1)}" width="${W}" height="${fillH.toFixed(1)}" fill="#C9A26B" opacity=".9"/>` : ''}
    ${secs}
    ${L ? `<line x1="10" x2="${W + 20}" y1="${(storeBot - fillH).toFixed(1)}" y2="${(storeBot - fillH).toFixed(1)}" stroke="#E07B00" stroke-width="2.5"/>` : ''}
    <line x1="${15 + W / 2}" x2="${15 + W / 2}" y1="4" y2="${L ? (storeBot - fillH).toFixed(1) : 4}" stroke="#E07B00" stroke-width="1.2" stroke-dasharray="3 3"/></svg>`;
}

function summary(r) {
  const L = siloLevel(r.down), burn = burnPerDay();
  const days = L.cuft != null && burn ? L.cuft / burn : null;
  return { L, burn, days };
}

export function siloCard() {
  const r = lastSounding(), c = cfg();
  if (!r) return `<button class="card bo-card" data-act="silo-edit"><div class="bo-wheel">${siloSvg(null, 150)}</div>
    <div class="bo-info"><b class="bo-state">Not sounded</b><small>Log the rope reading from the top hatch down to the dust</small><span class="link-like">Log a sounding ›</span></div></button>`;
  const { L, burn, days } = summary(r);
  return `<button class="card bo-card" data-act="silo-edit"><div class="bo-wheel">${siloSvg(r.down, 150)}</div>
    <div class="bo-info"><b class="bo-state">${Math.round(L.pct)}% full</b>
      <small>${fmtNum(L.dust, 1)} ft of dust of ${fmtNum(L.store, 0)} ft storage</small>
      ${L.cuft != null ? `<small>≈ ${fmtNum(Math.round(L.cuft))} ft³ on hand</small>` : '<small class="muted">Add the diameter for ft³</small>'}
      ${days != null ? `<small><b>≈ ${fmtNum(days, 1)} days</b> at ${fmtNum(Math.round(burn))} ft³/day (day bin, last 7 days)</small>` : ''}
      <small>Rope ${fmtNum(r.down, 1)} ft · ${md(r.date)} ${esc(r.time || '')}</small>
      <span class="link-like">Log a sounding ›</span></div></button>
    ${sorted().length > 1 ? `<details class="card details"><summary>Sounding history</summary>${sorted().slice(-10).reverse().map(x => `<div class="hist"><span>${md(x.date)} ${esc(x.time || '')}</span><span><b>${Math.round(siloLevel(x.down).pct)}%</b> · rope ${fmtNum(x.down, 1)} ft</span></div>`).join('')}</details>` : ''}`;
}

function siloSheet() {
  const c = cfg(), r = lastSounding();
  openSheet('Silo sounding', `<div class="silo-edit"><div id="siloPic">${siloSvg(r ? r.down : null, 220)}</div>
    <div><label for="sDown">Rope from top hatch to dust (ft)</label><input id="sDown" class="big-in" inputmode="decimal" autocomplete="off" placeholder="ft" data-input="silo-prev">
      <div id="sPrev" class="preview"></div></div></div>
    ${timeField('sTime', nowHM())}<label>Note</label><input id="sNote" placeholder="Optional">
    <div class="btn-row"><button data-act="silo-save" data-primary>Save</button></div>
    <details class="card details"><summary>Silo size</summary>
      <div class="grid2"><label>Total height (ft)<input inputmode="decimal" value="${c.height}" data-change="silo-cfg" data-k="height"></label>
        <label>Section height (ft)<input inputmode="decimal" value="${c.section}" data-change="silo-cfg" data-k="section"></label>
        <label>Bottom sections not storing dust<input inputmode="numeric" value="${c.deadSections}" data-change="silo-cfg" data-k="deadSections"></label>
        <label>Inside diameter (ft)<input inputmode="decimal" value="${c.diameter ?? ''}" placeholder="not set" data-change="silo-cfg" data-k="diameter"></label></div>
      <p class="muted small">Inches: divide by 12 (e.g. 18 ft 6 in = 18.5).</p></details>`);
  setTimeout(() => { const i = $('#sDown'); if (i) i.focus(); }, 80);
}

act({
  'silo-edit': siloSheet,
  'silo-prev': el => {
    const v = el.value.replace(/[^0-9.]/g, ''); if (v !== el.value) el.value = v;
    $('#siloPic').innerHTML = siloSvg(v === '' ? (lastSounding() || {}).down : v, 220);
    if (v === '') { $('#sPrev').innerHTML = ''; return; }
    const L = siloLevel(v), c = cfg();
    $('#sPrev').innerHTML = Number(v) > c.height ? `<small class="warn">That's more than the silo height (${c.height} ft)</small>`
      : `<span>${Math.round(L.pct)}% full · ${fmtNum(L.dust, 1)} ft of dust${L.cuft != null ? ` · ≈ ${fmtNum(Math.round(L.cuft))} ft³` : ''}</span>`;
  },
  'silo-save': () => {
    const v = $('#sDown').value.trim(), n = Number(v);
    if (v === '' || isNaN(n) || n < 0) { toast('Enter the rope length in ft'); $('#sDown').focus(); return; }
    if (n > cfg().height && !confirm(`${n} ft is more than the silo height (${cfg().height} ft). Save anyway?`)) return;
    let t; try { t = readTime('sTime'); } catch (e) { return; }
    update(s => { s.silo = s.silo || []; s.silo.push({ id: uid('si'), date: ymd(), time: t, down: round2(n), note: $('#sNote').value.trim() }); });
    closeSheet(); render(); toast('Sounding logged');
  },
  'silo-cfg': el => {
    const k = el.dataset.k, raw = el.value.trim(), n = Number(raw);
    if (k === 'diameter' && raw === '') { update(s => { s.settings.silo = Object.assign({}, cfg(), { diameter: null }); }); return; }
    if (isNaN(n) || n < 0 || (k !== 'deadSections' && n === 0)) { toast('Check the number'); return; }
    update(s => { s.settings.silo = Object.assign({}, cfg(), { [k]: k === 'deadSections' ? Math.round(n) : n }); });
    const i = $('#sDown'); $('#siloPic').innerHTML = siloSvg(i && i.value ? i.value : (lastSounding() || {}).down, 220);
  },
});
