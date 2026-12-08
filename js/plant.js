// Plant map: the home screen. A flow diagram of the boiler house — fuel in, steam out, condensate back —
// with one number and a green / yellow / red status on each piece. Tap a box to open its section.
import { S } from './store.js';
import { route, act, go, render } from './ui.js';
import { esc, ymd, md, fmtNum, round2, daysBetween, addDays, openSheet, closeSheet, toast } from './util.js';
import { series, meterDef } from './meters.js';
import { latest, blowNow, wheelSvg, blowSheet, bsSheet } from './boiler.js';
import { lastSounding, ringsOf, siloLevel, burnPerDay, siloSvg, siloSheet, siloEstimate } from './silo.js';
import { speciesOn, steamerOn, speciesSheet } from './species.js';
import { update } from './store.js';
import { tests, latestFor, chemLevel, fmtV, target } from './chem.js';
import { DEFAULT_TASKS, taskStatus } from './scrubber.js';
import { B2_PER_CCF, feedNow, offPeriods, feedSheet } from './woodfeed.js';

/* ---------- status cutoffs (agreed 12/07/2026) ---------- */
/** Boiler 1 psi: green 60–80, yellow 81–90 or 45–59, red 91+ or under 45 (same limits as the Boiler tab, editable in Settings). */
export const b1Level = (p, status) => { if (p == null) return ''; const L = S().settings.limits, low = status !== 'Off';
  return p >= L.pMax || (low && p < L.pLowMax) ? 'bad' : p >= L.pAmber || (low && p < L.pLow) ? 'amb' : 'ok'; };
/** Silo: red under 1 day of fuel or 95%+ full; yellow 1–3 days or 85%+ full; green otherwise. */
export const siloStatus = (days, pct) => (days != null && days < 1) || pct >= 95 ? 'bad' : (days != null && days <= 3) || pct >= 85 ? 'amb' : 'ok';
const worst = l => l.includes('bad') ? 'bad' : l.includes('amb') ? 'amb' : l.includes('ok') ? 'ok' : '';

/* ---------- numbers ---------- */
/** Use between the last two readings of a meter: { used, from, to } or null. */
function lastUse(id) {
  if (!meterDef(id)) return null;
  const s = series(id); if (s.length < 2) return null;
  const a = s[s.length - 2], b = s[s.length - 1];
  return { used: round2(b.value - a.value), from: a, to: b };
}
/** Ring gas over the latest stretch where both gas meters were read on the same two days (main CCF − Boiler 2 ft³ ÷ 100). */
function ringGas() {
  const m = series('gas'), b = series('b2gas'), bDays = new Map(b.map(r => [r.day, r.value]));
  const both = m.filter(r => bDays.has(r.day)); if (both.length < 2) return null;
  const x = both[both.length - 2], y = both[both.length - 1];
  return { ccf: round2((y.value - x.value) - (bDays.get(y.day) - bDays.get(x.day)) / B2_PER_CCF), from: x.day, to: y.day };
}
const when = r => r ? `${md(r.date)}${r.time ? ' ' + r.time : ''}` : '';
const span = u => `${md(u.from.day)}→${md(u.to.day)}`;

/* ---------- boxes ---------- */
const ICON = {
  sander: '<svg viewBox="0 0 32 32"><rect x="4" y="12" width="24" height="10" rx="2"/><circle cx="10" cy="25" r="2.5"/><circle cx="22" cy="25" r="2.5"/><path d="M8 12V8h16v4"/></svg>',
  daybin: '<svg viewBox="0 0 32 32"><path d="M6 6h20l-5 14h-10z"/><path d="M14 20v6h4v-6"/></svg>',
  boiler: '<svg viewBox="0 0 32 32"><rect x="5" y="9" width="22" height="18" rx="4"/><path d="M11 9V5M21 9V5"/><circle cx="16" cy="18" r="4"/></svg>',
  gas: '<svg viewBox="0 0 32 32"><path d="M16 4c5 6 8 10 8 15a8 8 0 01-16 0c0-3 2-6 4-8 0 3 1 5 3 5 0-5-2-8 1-12z"/></svg>',
  scrub: '<svg viewBox="0 0 32 32"><rect x="9" y="4" width="14" height="24" rx="3"/><path d="M12 10h8M12 15h8M12 20h8"/></svg>',
  kiln: '<svg viewBox="0 0 32 32"><path d="M4 26V12l12-7 12 7v14z"/><path d="M10 26v-8h12v8"/></svg>',
  steam: '<svg viewBox="0 0 32 32"><rect x="6" y="14" width="20" height="12" rx="2"/><path d="M11 10c0-2 2-2 2-4M16 10c0-2 2-2 2-4M21 10c0-2 2-2 2-4"/></svg>',
  cond: '<svg viewBox="0 0 32 32"><path d="M16 4c4 6 8 10 8 15a8 8 0 01-16 0c0-5 4-9 8-15z"/></svg>',
  water: '<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="10"/><path d="M16 16l5-4"/></svg>',
};

/** One piece of equipment: the data for its map tag, plus `html` for the detail list. */
const box = o => ({ ...o, lines: (o.lines || []).filter(Boolean), html: `<button class="pm-box ${o.lv ? 'pm-' + o.lv : 'pm-none'}${o.wide ? ' pm-wide' : ''}" ${o.go ? `data-act="pm-go" data-to="${o.go}"` : 'disabled'}>
    <span class="pm-ico">${o.art || ICON[o.icon] || ''}</span><span class="pm-txt"><span class="pm-name">${esc(o.name)}</span><b class="pm-big">${o.big}</b>
    ${(o.lines || []).filter(Boolean).map(l => `<small>${l}</small>`).join('')}</span></button>` });

/** Runs of a per-day value (species or steamer on/off), oldest first: [{ v, from, to (last day, or null while it's still current) }]. */
function runs(key) {
  const days = Object.keys(S().days).filter(d => S().days[d][key] != null && d <= ymd()).sort(), out = [];
  days.forEach(d => { const v = S().days[d][key], last = out[out.length - 1];
    if (last && last.v === v) return; if (last) last.to = addDays(d, -1); out.push({ v, from: d, to: null }); });
  return out;
}
const dayCount = r => daysBetween(r.from, r.to || ymd()) + 1;
const dd = n => `${n} day${n === 1 ? '' : 's'}`;

function sanderBox() {
  const sp = speciesOn(ymd()), R = runs('species'), cur = R[R.length - 1], prev = R.slice(0, -1).reverse();
  return box({ go: 'sander', icon: 'sander', name: 'Sander', big: sp ? esc(sp.name) : '—',
    tag: cur ? [`since ${md(cur.from)} · ${dd(dayCount(cur))}`, prev[0] ? `before: ${prev[0].v} ${dayCount(prev[0])}d` : ''] : ['Tap to set species'],
    lines: cur ? [`Since ${md(cur.from)} (${dd(dayCount(cur))})`, ...prev.slice(0, 4).map(r => `${esc(r.v)}: ${md(r.from)}–${md(r.to)} (${dd(dayCount(r))})`)] : ['Tap to set species'] });
}
function siloBox() {
  const r = lastSounding();
  if (!r) return box({ go: 'silo', art: siloSvg(null, 110), name: 'Fuel silo', wide: true, big: '—', lines: ['Not logged'] });
  // Use the day-bin estimate when there's a day bin read after the sounding; otherwise the sounding itself.
  const S0 = siloLevel(ringsOf(r)), E = siloEstimate(), L = E || S0, burn = burnPerDay(), days = L.cuft != null && burn ? L.cuft / burn : null;
  return box({ go: 'silo', art: siloSvg(L.rings, 110), name: E ? 'Fuel silo · est.' : 'Fuel silo', wide: true, big: `${Math.round(L.pct)}%`, lv: siloStatus(days, L.pct), pct: L.pct,
    tag: [days != null ? `≈ ${fmtNum(days, 1)} days` : '', E ? `sounded ${Math.round(S0.pct)}% ${md(r.date)}` : ''],
    lines: [days != null ? `≈ ${fmtNum(days, 1)} days of fuel` : 'Days left needs day bin reads',
      E ? `Estimated: sounded ${Math.round(S0.pct)}% ${when(r)}, day bin drew ${fmtNum(Math.round(E.drawn))} ft³ by ${when(E.asOf)} (sander fill not counted)` : `Sounded ${when(r)}`] });
}
function daybinBox() {
  const u = lastUse('daybin'), def = meterDef('daybin');
  return box({ go: 'm:daybin', icon: 'daybin', name: 'Day bin', wide: true, big: u ? `${fmtNum(u.used)} cycles` : '—', tag: [u && def && def.per ? `${fmtNum(u.used * def.per)} ft³ · ${span(u)}` : ''],
    lines: u ? [def && def.per ? `${fmtNum(u.used * def.per)} ft³` : '', span(u)] : ['Needs two readings'] });
}
/** Latest sulfite and conductivity for a boiler as dot lines: [{ lv, t }]. */
function chemLines(b) {
  return ['sulfite', 'cond'].map(kind => { const t = tests().find(x => x.g === b && x.kind === kind); if (!t) return null;
    const r = latestFor(t.id), v = r ? r.v[t.id] : null, l = chemLevel(t, v);
    return { lv: l ? l.lv : '', t: `${kind === 'sulfite' ? 'Sulfite' : 'Cond.'} ${v != null ? `${fmtV(t, v)} ${kind === 'sulfite' ? 'ppm' : 'µS'}` : '—'}`, date: r && r.date }; }).filter(Boolean);
}
const chemText = c => `${c.t}${c.date ? ` (${md(c.date)})` : ''}${c.lv === 'bad' ? ' — out of range' : c.lv === 'amb' ? ' — near limit' : ''}`;

function boiler1Box() {
  const r = latest('b1', 'press'), p = r ? Number(r.press) : null, h = series('b1hrs').pop();
  return box({ go: 'b1', icon: 'boiler', name: 'Boiler 1 · wood', big: p != null ? `${fmtNum(p)} psi` : '—', lv: b1Level(p, r && r.status), wide: true, tag: chemLines('b1'),
    lines: [r ? `as of ${when(r)}` : 'No pressure logged', h ? `${fmtNum(h.value, 1)} hrs` : '', ...chemLines('b1').map(chemText)] });
}
function boiler2Box() {
  const u = lastUse('b2gas'), r = latest('b2', 'press');
  return box({ go: 'b2', icon: 'boiler', name: 'Boiler 2 · gas', big: u ? `${fmtNum(u.used / B2_PER_CCF, 1)} CCF` : '—', tag: [u ? span(u) : '', ...chemLines('b2')],
    lines: [u ? `gas used ${span(u)}` : 'Needs two gas readings', r ? `${fmtNum(r.press)} psi ${when(r)}` : '', ...chemLines('b2').map(chemText)] });
}
function gasBox() {
  const u = lastUse('gas'), rg = ringGas();
  return box({ go: 'm:gas', icon: 'gas', name: 'Main gas', big: u ? `${fmtNum(u.used, 1)} CCF` : '—', tag: [u ? span(u) : '', rg ? `ring gas ${fmtNum(rg.ccf, 1)}` : ''],
    lines: [u ? span(u) : 'Needs two readings', rg ? `Ring gas ${fmtNum(rg.ccf, 1)} CCF` : ''] });
}
function scrubBox() {
  const ts = (S().settings.scrubTasks || DEFAULT_TASKS).map(t => ({ t, st: taskStatus(t) }));
  const lv = ts.map(({ t, st }) => st.left == null ? '' : st.left <= 0 ? 'bad' : st.left <= t.every * 0.15 ? 'amb' : 'ok');
  const short = n => n.replace(/^Clean (scrubber )?/i, '').replace(/^./, c => c.toUpperCase());
  return box({ go: 'scrub', icon: 'scrub', name: 'Scrubber', big: '', lv: worst(lv), wide: true, parts: lv, tag: ts.map(({ t, st }, i) => ({ lv: lv[i], t: `${short(t.name).replace('Eliminators', 'Elim.')}: ${st.left == null ? (st.last ? 'needs hrs' : 'not logged') : st.left <= 0 ? `${fmtNum(-st.left, 0)} h over` : `${fmtNum(st.left, 0)} h left`}` })),
    lines: ts.map(({ t, st }) => `${esc(short(t.name))}: ${st.left == null ? (st.last ? 'needs hour reading' : 'not logged') : st.left <= 0 ? `<b>${fmtNum(-st.left, 0)} run hrs over</b>` : `${fmtNum(st.left, 0)} run hrs left`}`) });
}
function blowBox() {
  const c = blowNow(), open = c && c.valve === 'Open';
  return box({ go: 'blow', icon: 'gas', art: wheelSvg(c ? c.clock : 12, c && c.valve, 40), name: 'Blow-off valve', big: c ? (open ? 'Open' : 'Closed') : '—', lv: c ? (open ? 'amb' : 'ok') : '',
    tag: c ? [`spoke ${c.clock} o'clock`, `since ${when(c)}`] : ['Tap to log'], clock: c ? c.clock : 12, valve: c && c.valve,
    lines: c ? [`Marked spoke at ${c.clock} o'clock`, `Since ${when(c)}`, c.note ? esc(c.note) : ''] : ['Tap to log the valve'] });
}
function feedBox() {
  const c = feedNow(), on = !c || c.on, per = offPeriods()[0];
  const lv = !c ? '' : on ? 'ok' : ['Startup', 'Shutdown'].includes(c.reason) ? 'amb' : 'bad';
  return box({ go: 'feed', icon: 'daybin', name: 'Wood feed', big: c ? (on ? 'On' : 'Off') : '—', lv,
    tag: [], lines: c ? [on ? `On since ${when(c)}` : `Off since ${when(c)} · ${esc(c.reason || '')}`, !on && per ? `${fmtNum(per.hours, 1)} hrs on ring gas so far` : ''] : ['Tap to log wood feed on/off'] });
}
const FANK = { full: 'Full', ign: 'Ignition' };
const lastFan = k => [...S().fan].filter(r => r.kind === k).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''))).pop();
function fanBox() {
  const f = lastFan('full'), g = lastFan('ign');
  return box({ go: 'fan', icon: 'scrub', name: 'Combustion fan', big: f ? `${fmtNum(f.hz, 1)} Hz` : '—', full: f, ign: g,
    lines: [f ? `Full operating ${fmtNum(f.hz, 2)} Hz · ${when(f)}` : 'Full speed not set', g ? `Ignition ${fmtNum(g.hz, 2)} Hz · ${when(g)}` : 'Ignition speed not set'] });
}
function kilnBox() { return box({ icon: 'kiln', name: 'Kilns', big: '', lines: [] }); }
function steamerBox() {
  const st = steamerOn(ymd()), R = runs('steamer').filter(r => r.v), cur = st.on ? R[R.length - 1] : null, last = st.on ? R[R.length - 2] : R[R.length - 1];
  const tag = cur ? [`started ${md(cur.from)}`, `running ${dd(dayCount(cur))}`]
    : last ? [`last ran ${md(last.from)}–${md(last.to)}`, `${dd(dayCount(last))} · off since ${md(addDays(last.to, 1))}`] : ['Never logged on'];
  return box({ go: 'steamer', icon: 'steam', name: 'Walnut steamer', big: st.on ? 'On' : 'Off', lv: st.on ? 'amb' : '', tag,
    lines: [...tag, ...R.slice(0, cur ? -1 : undefined).reverse().slice(cur ? 0 : 1, 4).map(r => `Ran ${md(r.from)}–${md(r.to)} (${dd(dayCount(r))})`)] });
}
function condBox() {
  const t = tests().find(x => x.g === 'cond' && x.kind === 'ph'), r = t && latestFor(t.id), v = r ? r.v[t.id] : null;
  const l = t ? chemLevel(t, v) : null, steam = steamerOn(ymd()).on;
  return box({ go: 'chem', icon: 'cond', name: 'Condensate', big: v != null ? `pH ${fmtV(t, v)}` : '—', lv: l ? (steam && l.lv === 'ok' ? 'amb' : l.lv) : '', wide: true, tag: [steam ? 'Steamer on — watch' : t ? `target ${target(t)}` : ''],
    lines: [t ? `Target ${target(t)}` : '', r ? `as of ${md(r.date)}` : 'No pH logged', steam ? '<b>Steamer on — watch chemistry</b>' : ''] });
}
function waterBox() {
  const u = lastUse('water');
  return box({ go: 'm:water', icon: 'water', name: 'Makeup water', big: u ? `${fmtNum(u.used)} gal` : '—', tag: [u ? `used ${md(u.from.day)}→${md(u.to.day)}` : '', u ? 'from water meter' : ''],
    lines: u ? [`Used between the water meter reads of ${md(u.from.day)} and ${md(u.to.day)}`, `Meter now ${fmtNum(u.to.value)} gal`] : ['Needs two readings'] });
}

/* ---------- the drawing ---------- */
const TAG_LV = lv => lv ? 'pmt-' + lv : 'pmt-none';
/** Label tag: name, big number, up to two short lines. Returns svg. */
function tag(o, x, y, w) {
  const sub = (o.tag || []).filter(Boolean).slice(0, 3), big = o.big && o.big !== '' ? o.big : '';
  let ty = y + 13, out = `<text x="${x + 7}" y="${ty}" class="pmt-name">${esc(o.name)}</text>`;
  if (big) { ty += 17; out += `<text x="${x + 7}" y="${ty}" class="pmt-big">${big}</text>`; }
  sub.forEach(l => { ty += 14;
    out += typeof l === 'string' ? `<text x="${x + 7}" y="${ty}" class="pmt-sub">${esc(l)}</text>`
      : `<circle cx="${x + 11}" cy="${ty - 4}" r="4.5" class="pl ${TAG_LV(l.lv)}"/><text x="${x + 19}" y="${ty}" class="pmt-sub">${esc(l.t)}</text>`; });
  return `<g class="${TAG_LV(o.lv)}"><rect x="${x}" y="${y}" width="${w}" height="${ty - y + 7}" rx="7" class="pmt-bg"/>${out}</g>`;
}
/** Tappable group: invisible hit area + drawing + tag. */
const piece = (o, hit, art) => `<g class="pmg" ${o.go ? `data-act="pm-go" data-to="${o.go}" role="button" aria-label="${esc(o.name)}"` : ''}>
  <rect x="${hit[0]}" y="${hit[1]}" width="${hit[2]}" height="${hit[3]}" fill="transparent"/>${art}</g>`;

function siloArt(pct) {
  const x = 142, w = 56, top = 28, n = 7, secH = 22, store = (n - 1) * secH, bot = top + store;
  const fill = pct == null ? 0 : store * Math.min(100, pct) / 100;
  return `<path d="M${x} ${top} L${x + w / 2} 12 L${x + w} ${top}" class="pe"/><rect x="${x}" y="${top}" width="${w}" height="${n * secH}" class="pe"/>
    ${fill ? `<rect x="${x}" y="${(bot - fill).toFixed(1)}" width="${w}" height="${fill.toFixed(1)}" class="pe-dust"/>` : ''}
    ${[...Array(n)].map((_, i) => `<rect x="${x}" y="${top + i * secH}" width="${w}" height="${secH}" class="${i === n - 1 ? 'pe pe-hatch' : 'pe-sec'}"/>`).join('')}
    ${fill ? `<line x1="${x - 4}" x2="${x + w + 4}" y1="${(bot - fill).toFixed(1)}" y2="${(bot - fill).toFixed(1)}" class="pe-level"/>` : ''}
    <path d="M${x + 8} ${top + n * secH} v8 M${x + w - 8} ${top + n * secH} v8" class="pe"/>`;
}

function mapSvg(P) {
  const S1 = P.silo, art = {
    sander: `<rect x="14" y="140" width="86" height="34" rx="4" class="pe"/><rect x="22" y="128" width="70" height="12" rx="2" class="pe"/>
      <path d="M8 168 H106" class="pe-belt"/><circle cx="26" cy="180" r="4" class="pe"/><circle cx="88" cy="180" r="4" class="pe"/>
      <path d="M30 152 h54 M30 160 h54" class="pe-thin"/>`,
    daybin: `<path d="M252 118 H318 L298 160 H272 Z" class="pe"/><rect x="278" y="160" width="14" height="14" class="pe"/><path d="M256 126 H314" class="pe-thin"/>`,
    b2: `<rect x="18" y="318" width="96" height="40" rx="14" class="pe"/><rect x="50" y="306" width="10" height="12" class="pe"/><circle cx="96" cy="338" r="8" class="pe"/><path d="M30 358 v8 M102 358 v8" class="pe"/>`,
    b1: `<rect x="150" y="304" width="150" height="54" rx="18" class="pe"/><circle cx="170" cy="331" r="11" class="pe"/><path d="M166 331 l4 -6 l4 6 z" class="pe-flame"/>
      <path d="M190 314 h44 M190 324 h44 M190 334 h44 M190 344 h44" class="pe-thin"/><path d="M165 358 v8 M285 358 v8" class="pe"/>`,
    scrub: `<rect x="314" y="290" width="32" height="68" rx="4" class="pe"/><rect x="324" y="262" width="12" height="28" class="pe"/><path d="M300 318 H314" class="pe"/>
      <circle cx="330" cy="306" r="8" class="pl ${TAG_LV((P.scrub.parts || [])[0])}"/><path d="M330 306 l0 -6 M330 306 l5 3 M330 306 l-5 3" class="pe-blade"/>
      <path d="M319 330 l5 -5 l5 5 l5 -5 l5 5 l5 -5 M319 340 l5 -5 l5 5 l5 -5 l5 5 l5 -5" class="pe-chev ${TAG_LV((P.scrub.parts || [])[1])}"/>`,
    kilns: `<path d="M20 506 V474 L48 458 L76 474 V506 Z" class="pe"/><path d="M80 506 V474 L108 458 L136 474 V506 Z" class="pe"/><path d="M38 506 v-18 h20 v18 M98 506 v-18 h20 v18" class="pe-thin"/>`,
    steamer: `<rect x="212" y="470" width="116" height="36" rx="4" class="pe"/><path d="M232 462 c0 -6 6 -6 6 -12 M262 462 c0 -6 6 -6 6 -12 M292 462 c0 -6 6 -6 6 -12" class="pe-steam"/><path d="M226 506 v6 M314 506 v6" class="pe"/>`,
    cond: `<rect x="132" y="586" width="96" height="32" rx="16" class="pe"/><path d="M148 618 v8 M212 618 v8" class="pe"/>`,
    gasm: `<circle cx="22" cy="302" r="9" class="pe"/><path d="M22 302 l5 -4" class="pe-thin"/>`,
    water: `<circle cx="60" cy="602" r="9" class="pe"/><path d="M60 602 l4 -3" class="pe-thin"/>`,
  };
  const pipes = `
    <path d="M57 108 V8 H170 V12" class="pp-dust"/>
    <path d="M198 182 H232 V100 H285 V118" class="pp-dust"/>
    <path d="M285 174 V324" class="pp-dust"/><g transform="translate(0,20)">
    <path d="M0 302 H13 M31 302 H140 V331 H150" class="pp-gas"/><path d="M90 302 V318" class="pp-gas"/>
    <path d="M114 338 H136 V520 M150 348 H136" class="pp-steam"/><path d="M190 520 V488 M190 454 V444" class="pp-steam"/><path d="M185 448 L190 440 L195 448" class="pp-steam"/><g transform="translate(0,80)"><path d="M48 440 H270 M48 440 V458 M270 440 V470" class="pp-steam"/>
    <path d="M136 490 H176 V586" class="pp-cond"/>
    <path d="M0 602 H51 M69 602 H132" class="pp-water"/>
    <path d="M228 602 H352 V424" class="pp-cond"/><path d="M346 432 L352 422 L358 432" class="pp-cond"/></g></g>`;
  return `<svg class="pmap" viewBox="0 0 360 792" role="img" aria-label="Plant map">
    ${pipes}
    ${piece(P.sander, [2, 100, 116, 150], `<g transform="translate(0,-20)">${art.sander}</g>` + tag(P.sander, 4, 170, 116))}
    ${piece(S1, [130, 6, 82, 236], siloArt(S1.pct) + tag(S1, 124, 200, 98))}
    ${piece(P.daybin, [236, 110, 124, 118], art.daybin + tag(P.daybin, 232, 180, 126))}
    <g transform="translate(0,20)">
    ${piece(P.gas, [0, 228, 110, 84], art.gasm + tag(P.gas, 4, 230, 104))}
    ${piece(P.b2, [8, 280, 118, 180], art.b2 + tag(P.b2, 8, 372, 112))}
    ${piece(P.b1, [146, 296, 108, 164], art.b1 + tag(P.b1, 146, 372, 108))}
    ${piece(P.scrub, [304, 262, 56, 100], art.scrub + tag(P.scrub, 256, 372, 100))}
    ${piece(P.feed, [272, 212, 88, 56], `<rect x="277" y="222" width="16" height="12" rx="2" class="pl ${'pmt-' + (P.feed.lv || 'none')}"/>${P.feed.big === 'Off' ? '<path d="M279 224 l12 8 M291 224 l-12 8" class="pe-blade"/>' : ''}` + tag(P.feed, 293, 214, 66))}
    ${piece(P.fan, [232, 312, 66, 40], `<circle cx="246" cy="331" r="12" class="pe"/><path d="M246 331 l0 -9 M246 331 l8 5 M246 331 l-8 5" class="pe-fan"/>
      <text x="262" y="328" class="pmt-sub">Fan</text><text x="262" y="341" class="pmt-fan">${P.fan.full ? fmtNum(P.fan.full.hz, 0) + ' Hz' : '—'}</text>`)}
    ${piece(P.blow, [160, 438, 180, 70], wheelSvg(P.blow.clock, P.blow.valve, 34).replace('<svg class="wheel"', '<svg x="173" y="454" class="wheel"') + tag(P.blow, 214, 446, 120))}
    <g transform="translate(0,80)">${piece(P.kiln, [14, 452, 128, 104], art.kilns + tag(P.kiln, 16, 514, 122))}
    ${piece(P.steamer, [206, 446, 128, 110], art.steamer + tag(P.steamer, 208, 518, 122))}
    ${piece(P.water, [0, 590, 120, 78], art.water + tag(P.water, 4, 618, 108))}
    ${piece(P.cond, [124, 580, 120, 88], art.cond + tag(P.cond, 122, 630, 130))}</g></g>
  </svg>`;
}

route('plant', {
  tab: 'plant',
  render: () => {
    const P = { feed: feedBox(), fan: fanBox(), blow: blowBox(), sander: sanderBox(), silo: siloBox(), daybin: daybinBox(), b1: boiler1Box(), b2: boiler2Box(), gas: gasBox(), scrub: scrubBox(),
      kiln: kilnBox(), steamer: steamerBox(), cond: condBox(), water: waterBox() };
    return `<div class="pm">${mapSvg(P)}
      <p class="pm-key"><span class="pm-dot pm-ok"></span>OK <span class="pm-dot pm-amb"></span>Watch <span class="pm-dot pm-bad"></span>Act now <span class="pm-dot pm-none"></span>No status · tap any piece</p>
      <button class="link-btn center-btn" data-act="pm-go" data-to="boiler">Equipment details & history ›</button>
      <details class="card details"><summary>All numbers</summary><div class="pm-list">${Object.values(P).map(o => o.html).join('')}</div></details></div>`;
  },
});

/** Open the section behind a box. Sections on longer screens are scrolled into view. */
const scrollTo = text => setTimeout(() => {
  const h = [...document.querySelectorAll('#main .sec-head h2, #main .row b')].find(e => e.textContent.trim() === text);
  if (h) h.scrollIntoView({ behavior: 'smooth', block: 'start' });
}, 60);
act({
  'pm-b2log': () => bsSheet('b2'),
  'pm-steam': () => {
    const day = ymd(), on = !steamerOn(day).on;
    update(s => { const d = s.days[day] = s.days[day] || { items: {} }; d.steamer = on;
      const prev = Object.keys(s.days).filter(x => x < day && s.days[x].steamer != null).sort().pop();
      if ((prev ? !!s.days[prev].steamer : false) === on) delete d.steamer; });
    closeSheet(); render(); toast(`Steamer ${on ? 'on' : 'off'} from ${md(day)} on`);
  },
  'pm-go': el => {
    const to = el.dataset.to;
    if (to.startsWith('m:')) return go('history', { view: 'meters', meter: to.slice(2) });
    if (to === 'sander') return speciesSheet(ymd());
    if (to === 'blow') return blowSheet();
    if (to === 'feed') return feedSheet();
    if (to === 'fan') { const P = fanBox();
      return openSheet('Combustion fan', `<p class="muted small">Pick which setting to log.</p>${Object.entries(FANK).map(([k, t]) => { const r = k === 'full' ? P.full : P.ign;
        return `<button class="row" data-act="fan-edit" data-k="${k}"><span class="lbl"><b>${t} speed</b><small>${r ? `${fmtNum(r.hz, 2)} Hz · ${when(r)}` : 'Not set'}</small></span><span class="chev">›</span></button>`; }).join('')}`); }
    if (to === 'steamer') { const on = steamerOn(ymd()).on;
      return openSheet('Walnut steamer', `<p>The steamer is <b>${on ? 'on' : 'off'}</b>${steamerBox().tag.length ? ` — ${esc(steamerBox().tag.join(', '))}` : ''}.</p>
        <p class="muted small">Counted by the day. Turning it ${on ? 'off' : 'on'} applies from today.</p>
        <div class="btn-row"><button data-act="pm-steam" data-primary>Turn steamer ${on ? 'off' : 'on'} today</button><button class="secondary" data-act="sheet-close">Cancel</button></div>`); }
    if (to === 'silo') return siloSheet();
    if (to === 'b1') return bsSheet('b1');
    if (to === 'b2') return openSheet('Boiler 2 · gas', `<button class="row" data-act="pm-b2log"><span class="lbl"><b>Log Boiler 2 reading</b><small>Pressure, temperature, status</small></span><span class="chev">›</span></button>
      <button class="row" data-act="pm-go" data-to="m:b2gas"><span class="lbl"><b>Gas meter history</b><small>Readings and use between reads</small></span><span class="chev">›</span></button>`);
    if (to === 'scrub') { go('boiler'); return scrollTo('Scrubber cleaning'); }
    go(to);
  },
});
