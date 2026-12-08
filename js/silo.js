// Fuel silo: log how many rings of dust are in it (to the nearest quarter ring) and see how full it is at a glance.
// Default silo: 56 ft tall, seven 8 ft rings; the bottom ring holds the controls and discharge, so 6 rings (48 ft) store dust.
import { S, update } from './store.js';
import { act, render } from './ui.js';
import { $, esc, uid, ymd, md, nowHM, fmtNum, stampMs, openSheet, closeSheet, toast, haptic } from './util.js';
import { timeField, readTime } from './fields.js';
import { series, meterDef } from './meters.js';

export const DEFAULT_SILO = { height: 56, section: 8, deadSections: 1, diameter: 22 }; // 22 ft inside diameter, measured 12/07/26
const cfg = () => Object.assign({}, DEFAULT_SILO, S().settings.silo);
const sorted = () => [...(S().silo || [])].sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
export const lastSounding = () => sorted().pop() || null;
const storeRings = (c = cfg()) => Math.round(c.height / c.section) - c.deadSections;
/** Rings of dust in a reading (older readings were rope length in ft from the top hatch). */
export const ringsOf = (r, c = cfg()) => r == null ? null : r.rings != null ? Number(r.rings) : r.down != null ? Math.max(0, (c.height - Number(r.down)) / c.section - c.deadSections) : null;
/** 1.75 -> '1 ¾' */
export function fmtRings(n) {
  const q = Math.round(n * 4), w = Math.floor(q / 4), f = ['', '¼', '½', '¾'][q % 4];
  return w && f ? `${w} ${f}` : f || String(w);
}

/** Level from rings of dust: ft of dust, % full, ft³ when the diameter is known. */
export function siloLevel(rings, c = cfg()) {
  const store = storeRings(c) * c.section;
  const dust = Math.max(0, Math.min(store, Number(rings) * c.section));
  const area = c.diameter ? Math.PI * (c.diameter / 2) ** 2 : null;
  return { store, dust, rings: dust / c.section, pct: store > 0 ? dust / store * 100 : 0, cuft: area ? dust * area : null, capCuft: area ? store * area : null };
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

/** Current level estimated from the last sounding minus what the day bin has drawn since (counts × ft³ per count).
 *  The sander filling the silo isn't counted, so on sander days this reads low until the next sounding.
 *  Returns null without a sounding, a diameter or a day bin read after the sounding. */
export function siloEstimate() {
  const r = lastSounding(), def = meterDef('daybin'); if (!r || !def || !def.per) return null;
  const c = cfg(), L = siloLevel(ringsOf(r), c); if (L.cuft == null) return null;
  const t0 = stampMs(r.date, r.time || '00:00'), ser = series('daybin').filter(x => x.time);
  const before = ser.filter(x => stampMs(x.date, x.time) <= t0).pop(), after = ser.filter(x => stampMs(x.date, x.time) > t0);
  const base = before || after[0], last = after[after.length - 1];
  if (!base || !last || last === base) return null;
  const drawn = Math.max(0, (last.value - base.value) * def.per), cuft = Math.max(0, L.cuft - drawn);
  const area = Math.PI * (c.diameter / 2) ** 2, E = siloLevel(cuft / area / c.section, c);
  return { ...E, drawn, counts: last.value - base.value, from: r, asOf: last, sounded: L };
}

/** Silo drawing: sections stacked, the dead bottom section hatched, dust filled to the level. */
export function siloSvg(rings, h = 240) {
  const c = cfg(), n = Math.round(c.height / c.section), W = 90, top = 18, bodyH = h - top - 8, secH = bodyH / n;
  const L = rings == null || rings === '' || isNaN(rings) ? null : siloLevel(rings, c);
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
    ${[...Array(n - c.deadSections)].map((_, i) => `<text x="${W + 20}" y="${(storeBot - secH * (i + 0.5) + 3).toFixed(1)}" font-size="9" fill="currentColor" opacity=".55">${i + 1}</text>`).join('')}</svg>`;
}

function summary(r) {
  const L = siloLevel(ringsOf(r)), burn = burnPerDay();
  const days = L.cuft != null && burn ? L.cuft / burn : null;
  return { L, burn, days };
}

export function siloCard() {
  const r = lastSounding();
  if (!r) return `<button class="card bo-card" data-act="silo-edit"><div class="bo-wheel">${siloSvg(null, 150)}</div>
    <div class="bo-info"><b class="bo-state">Not logged</b><small>Log how many rings of dust are in the silo</small><span class="link-like">Log silo level ›</span></div></button>`;
  const { L, burn, days } = summary(r);
  return `<button class="card bo-card" data-act="silo-edit"><div class="bo-wheel">${siloSvg(L.rings, 150)}</div>
    <div class="bo-info"><b class="bo-state">${fmtRings(L.rings)} ring${L.rings <= 1 ? "" : "s"}</b>
      <small>${Math.round(L.pct)}% full · of ${storeRings()} rings</small>
      ${L.cuft != null ? `<small>≈ ${fmtNum(Math.round(L.cuft))} ft³ on hand</small>` : '<small class="muted">Add the diameter for ft³</small>'}
      ${days != null ? `<small><b>≈ ${fmtNum(days, 1)} days</b> at ${fmtNum(Math.round(burn))} ft³/day (day bin, last 7 days)</small>` : ''}
      <small>${md(r.date)} ${esc(r.time || '')}</small>
      ${(() => { const E = siloEstimate(); return E ? `<small><b>Now ≈ ${fmtRings(E.rings)} rings · ${Math.round(E.pct)}%</b> — day bin drew ${fmtNum(Math.round(E.drawn))} ft³ since (${md(E.asOf.date)} ${esc(E.asOf.time)}); sander fill not counted</small>` : ''; })()}
      <span class="link-like">Log silo level ›</span></div></button>
    ${sorted().length > 1 ? `<details class="card details"><summary>Silo level history</summary>${sorted().slice(-10).reverse().map(x => { const l = siloLevel(ringsOf(x)); return `<div class="hist"><span>${md(x.date)} ${esc(x.time || '')}</span><span><b>${fmtRings(l.rings)} ring${l.rings <= 1 ? "" : "s"}</b> · ${Math.round(l.pct)}%</span></div>`; }).join('')}</details>` : ''}`;
}

let lvl = 0;
function preview() {
  const L = siloLevel(lvl);
  $('#siloPic').innerHTML = siloSvg(lvl, 220);
  $('#sRings').textContent = fmtRings(lvl);
  $('#sPrev').innerHTML = `${Math.round(L.pct)}% full${L.cuft != null ? ` · ≈ ${fmtNum(Math.round(L.cuft))} ft³` : ''}`;
}
export function siloSheet() {
  const c = cfg(), r = lastSounding(), max = storeRings(c);
  lvl = r ? Math.round(ringsOf(r) * 4) / 4 : 0;
  openSheet('Silo level', `<div class="silo-edit"><div id="siloPic">${siloSvg(lvl, 220)}</div>
    <div><label>Rings of dust</label>
      <div class="stepper ring-step"><button type="button" class="secondary" data-act="silo-step" data-d="-0.25" aria-label="Down a quarter ring">−¼</button>
        <b class="step-val" id="sRings">${fmtRings(lvl)}</b><button type="button" class="secondary" data-act="silo-step" data-d="0.25" aria-label="Up a quarter ring">+¼</button></div>
      <div class="seg wrap ring-picks">${[...Array(max + 1)].map((_, i) => `<button type="button" data-act="silo-set" data-v="${i}">${i}</button>`).join('')}</div>
      <div id="sPrev" class="preview"></div></div></div>
    ${timeField('sTime', nowHM())}<label>Note</label><input id="sNote" placeholder="Optional">
    <div class="btn-row"><button data-act="silo-save" data-primary>Save</button></div>
    <details class="card details"><summary>Silo size</summary>
      <div class="grid2"><label>Total height (ft)<input inputmode="decimal" value="${c.height}" data-change="silo-cfg" data-k="height"></label>
        <label>Ring height (ft)<input inputmode="decimal" value="${c.section}" data-change="silo-cfg" data-k="section"></label>
        <label>Bottom rings not storing dust<input inputmode="numeric" value="${c.deadSections}" data-change="silo-cfg" data-k="deadSections"></label>
        <label>Inside diameter (ft)<input inputmode="decimal" value="${c.diameter ?? ''}" placeholder="not set" data-change="silo-cfg" data-k="diameter"></label></div></details>`);
  preview();
}

act({
  'silo-edit': siloSheet,
  'silo-step': el => { lvl = Math.max(0, Math.min(storeRings(), lvl + Number(el.dataset.d))); haptic(); preview(); },
  'silo-set': el => { lvl = Number(el.dataset.v); haptic(); preview(); },
  'silo-save': () => {
    let t; try { t = readTime('sTime'); } catch (e) { return; }
    update(s => { s.silo = s.silo || []; s.silo.push({ id: uid('si'), date: ymd(), time: t, rings: lvl, note: $('#sNote').value.trim() }); });
    closeSheet(); render(); toast(`Silo: ${fmtRings(lvl)} ring${lvl <= 1 ? "" : "s"}`);
  },
  'silo-cfg': el => {
    const k = el.dataset.k, raw = el.value.trim(), n = Number(raw);
    if (k === 'diameter' && raw === '') { update(s => { s.settings.silo = Object.assign({}, cfg(), { diameter: null }); }); preview(); return; }
    if (isNaN(n) || n < 0 || (k !== 'deadSections' && n === 0)) { toast('Check the number'); return; }
    update(s => { s.settings.silo = Object.assign({}, cfg(), { [k]: k === 'deadSections' ? Math.round(n) : n }); });
    lvl = Math.min(lvl, storeRings()); preview();
  },
});
