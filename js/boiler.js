// Boiler status: blow-off valve handwheel, boiler readings (pressure / temp / feed / status) and fan speed.
import { S, update } from './store.js';
import { route, act, render, pageHead } from './ui.js';
import { $, esc, uid, ymd, md, mdy, nowHM, fmtNum, stampMs, openSheet, closeSheet, toast, haptic } from './util.js';
import { timeField, readTime } from './fields.js';
import { siloCard } from './silo.js';
import { feedCard } from './woodfeed.js';
import { scrubCard } from './scrubber.js';

export const STATUSES = ['Running', 'Banked', 'Off', 'Alarm'];
const FAN_MAX = 60;
const FAN = { full: 'Full operating speed', ign: 'Ignition speed' };

export const blowNow = () => S().blowoff[S().blowoff.length - 1] || null;
export const boilers = () => S().settings.boilers;
const stamp = r => `${md(r.date)} ${r.time || ''}`.trim();
const sorted = l => [...l].sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));

/** Most recent entry for a boiler that has `field`. */
export function latest(b, field) {
  const l = S().boilerLog.filter(r => r.b === b && r[field] != null && r[field] !== '');
  return sorted(l).pop() || null;
}

/** Status colour for a reading. Low pressure only counts for Boiler 1 while it isn't shut off (Boiler 2 sits at 0 as backup). */
export function level(field, v, b, status) {
  const L = S().settings.limits;
  if (v == null || v === '') return '';
  const low = field === 'press' && b === 'b1' && status !== 'Off' && L.pLow != null;
  if (field === 'press') return v >= L.pMax || (low && v < L.pLowMax) ? 'bad' : v >= L.pAmber || (low && v < L.pLow) ? 'amb' : '';
  if (field === 'temp') return v >= L.tMax ? 'bad' : v >= L.tAmber ? 'amb' : '';
  return '';
}

/* ---------- handwheel ---------- */
export function wheelSvg(clock, valve, size) {
  const h = Number(clock) || 12, rot = (h % 12) * 30, R = 34, spokes = [72, 144, 216, 288];
  const ticks = [...Array(12)].map((_, i) => { const a = i * Math.PI / 6, r1 = 56, r2 = i % 3 ? 52 : 49;
    return `<line x1="${(Math.sin(a) * r1).toFixed(1)}" y1="${(-Math.cos(a) * r1).toFixed(1)}" x2="${(Math.sin(a) * r2).toFixed(1)}" y2="${(-Math.cos(a) * r2).toFixed(1)}" stroke="currentColor" opacity=".55" stroke-width="${i % 3 ? 1.2 : 2.4}"/>`; }).join('');
  const ring = valve === 'Open' ? 'var(--amb)' : valve === 'Closed' ? 'var(--ok)' : 'var(--line)';
  return `<svg class="wheel" width="${size}" height="${size}" viewBox="-60 -60 120 120" role="img" aria-label="Handwheel, marked spoke at ${h} o'clock, valve ${valve || 'not set'}">
    <circle r="59" fill="var(--card)" stroke="${ring}" stroke-width="2.5"/>${ticks}
    <g font-size="8" font-weight="700" fill="currentColor" text-anchor="middle"><text y="-41">12</text><text x="43" y="3">3</text><text y="47">6</text><text x="-43" y="3">9</text></g>
    <g transform="rotate(${rot})"><circle r="${R}" fill="none" stroke="var(--navy)" stroke-width="8"/>
      ${spokes.map(a => `<line x2="${(Math.sin(a * Math.PI / 180) * R).toFixed(2)}" y2="${(-Math.cos(a * Math.PI / 180) * R).toFixed(2)}" stroke="var(--navy)" stroke-width="6" stroke-linecap="round"/>`).join('')}
      <line y2="${-R - 4}" stroke="#E07B00" stroke-width="10" stroke-linecap="round"/><circle cy="${-R - 6}" r="8" fill="#E07B00"/>
      <text y="${-R - 3}" font-size="9" font-weight="900" fill="#fff" text-anchor="middle">M</text><circle r="9" fill="var(--navy)"/></g></svg>`;
}

function blowCard() {
  const c = blowNow(), hist = S().blowoff.slice(-6).reverse(), open = c && c.valve === 'Open';
  return `<button class="card bo-card${open ? ' open' : c ? ' closed' : ''}" data-act="blow-edit">
      <div class="bo-wheel">${wheelSvg(c ? c.clock : 12, c && c.valve, 92)}</div>
      <div class="bo-info"><b class="bo-state">${c ? (open ? 'Open' : 'Closed') : 'Not set'}</b>
        ${c ? `<small>Marked spoke at ${c.clock} o'clock</small><small>Since ${md(c.date)} ${esc(c.time)}</small>${c.note ? `<small class="note">${esc(c.note)}</small>` : ''}` : '<small>Tap to log the valve</small>'}
        <span class="link-like">Log a change ›</span></div></button>
    ${hist.length > 1 ? `<details class="card details"><summary>Blow-off history</summary>${hist.map(r => `<div class="hist"><span>${stamp(r)}</span><span><b>${esc(r.valve)}</b> · ${r.clock} o'clock</span></div>`).join('')}</details>` : ''}`;
}

/** Tiny trend line of the last 24 h of a field (needs 2+ points). */
function spark(b, f) {
  const since = Date.now() - 864e5, pts = sorted(S().boilerLog.filter(r => r.b === b && r[f] != null))
    .map(r => ({ t: stampMs(r.date, r.time), v: Number(r[f]) })).filter(p => p.t != null && p.t >= since);
  if (pts.length < 2) return '';
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t || t0 + 1, lo = Math.min(...pts.map(p => p.v)), hi = Math.max(...pts.map(p => p.v));
  const x = t => ((t - t0) / Math.max(1, t1 - t0) * 96 + 2).toFixed(1), y = v => (hi === lo ? 14 : 26 - (v - lo) / (hi - lo) * 24).toFixed(1);
  return `<svg class="spark" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts.map(p => x(p.t) + ',' + y(p.v)).join(' ')}"/></svg>`;
}

function readingTile(b, f, label, unit) {
  const r = latest(b, f), lv = r ? level(f, r[f], b, r.status) : '';
  return `<div class="tile ${lv}"><small>${label}</small><b>${r ? fmtNum(r[f], f === 'feed' ? 1 : 0) : '—'}<span class="u">${esc(unit)}</span></b>${spark(b, f)}<small>${r ? stamp(r) : 'No reading'}</small></div>`;
}

function boilerCard(b) {
  const U = S().settings.units, st = latest(b.id, 'status');
  const recent = sorted(S().boilerLog.filter(r => r.b === b.id)).slice(-6).reverse();
  return `<div class="sec-head"><h2>${esc(b.name)}</h2><span class="count">${esc(b.fuel || '')}</span>${st ? `<span class="status-tag st-${st.status}">${esc(st.status)}</span>` : ''}</div>
    <div class="card"><div class="status-row" role="group" aria-label="${esc(b.name)} status">${STATUSES.map(s => `<button class="st st-${s}${st && st.status === s ? ' on' : ''}" data-act="bs-status" data-b="${b.id}" data-s="${s}" aria-pressed="${!!(st && st.status === s)}">${s}</button>`).join('')}</div>
    <div class="tiles">${readingTile(b.id, 'press', 'Pressure', U.press)}${readingTile(b.id, 'temp', 'Temp', U.temp)}${readingTile(b.id, 'feed', 'Feed', U.feed)}</div>
    <button class="secondary wide" data-act="bs-log" data-b="${b.id}">＋ Log readings</button>
    ${recent.length ? `<details><summary>Recent readings</summary>${recent.map(r => `<button class="hist" data-act="bs-edit" data-id="${r.id}"><span>${stamp(r)}</span><span>${[r.press != null && `${fmtNum(r.press)} ${esc(U.press)}`, r.temp != null && `${fmtNum(r.temp)}${esc(U.temp)}`, r.feed != null && `${fmtNum(r.feed, 1)}${esc(U.feed)}`, r.status].filter(Boolean).join(' · ')}</span></button>`).join('')}</details>` : ''}</div>`;
}

function fanCard() {
  const last = k => sorted(S().fan.filter(r => r.kind === k)).pop();
  return `<div class="sec-head"><h2>Fan speed</h2><span class="count">last settings</span></div>
    <div class="tiles two">${Object.entries(FAN).map(([k, t]) => { const r = last(k);
      return `<button class="tile card-tile" data-act="fan-edit" data-k="${k}"><small>${t}</small><b>${r ? fmtNum(r.hz, 2) : '—'}<span class="u">Hz</span></b>${fanArc(r ? r.hz : 0)}<small>${r ? (r.note ? esc(r.note) : stamp(r)) : 'Tap to set'}</small></button>`; }).join('')}</div>`;
}
const fanArc = hz => { const f = Math.max(0, Math.min(1, (Number(hz) || 0) / FAN_MAX)), L = 125.7;
  return `<svg class="arc" viewBox="0 0 100 54" aria-hidden="true"><path d="M10 50a40 40 0 0180 0" class="arc-bg"/><path d="M10 50a40 40 0 0180 0" class="arc-fg" stroke-dasharray="${(f * L).toFixed(1)} ${L}"/></svg>`; };

route('boiler', { tab: 'plant', render: () => `${pageHead('Equipment details', 'Readings, logs and history behind the plant map')}${boilers().map(boilerCard).join('')}<div class="sec-head"><h2>Blow-off valve</h2></div>${blowCard()}${fanCard()}<div class="sec-head"><h2>Wood feed</h2></div>${feedCard()}<div class="sec-head"><h2>Fuel silo</h2></div>${siloCard()}<div class="sec-head"><h2>Scrubber cleaning</h2></div>${scrubCard()}` });

/* ---------- blow-off sheet ---------- */
let blow = null;
export function blowSheet() {
  const c = blowNow();
  blow = { valve: c ? (c.valve === 'Open' ? 'Closed' : 'Open') : 'Open', clock: c ? c.clock : 12 };
  openSheet('Blow-off valve', `<div class="bo-edit"><div id="boWheel">${wheelSvg(blow.clock, blow.valve, 150)}</div>
    <label>Valve</label><div class="seg" id="boValve">${['Open', 'Closed'].map(v => `<button type="button" data-act="bo-valve" data-v="${v}" class="${blow.valve === v ? 'on' : ''}">${v}</button>`).join('')}</div>
    <label>Marked spoke position (o'clock)</label><div class="clock-grid">${[...Array(12)].map((_, i) => `<button type="button" data-act="bo-clock" data-h="${i + 1}" class="${blow.clock === i + 1 ? 'on' : ''}">${i + 1}</button>`).join('')}</div>
    ${timeField('boTime', nowHM())}<label>Note</label><input id="boNote" placeholder="Optional">
    <div class="btn-row"><button data-act="bo-save" data-primary>Save</button><button class="secondary" data-act="sheet-close">Cancel</button></div></div>`);
}
const boRefresh = () => {
  $('#boWheel').innerHTML = wheelSvg(blow.clock, blow.valve, 150);
  document.querySelectorAll('#boValve button').forEach(b => b.classList.toggle('on', b.dataset.v === blow.valve));
  document.querySelectorAll('.clock-grid button').forEach(b => b.classList.toggle('on', Number(b.dataset.h) === blow.clock));
};
export function logBlow(valve, clock, note, time) {
  update(s => s.blowoff.push({ id: uid('bo'), date: ymd(), time: time || nowHM(), valve, clock: Number(clock) || 12, note: note || '' }));
}
act({
  'blow-edit': blowSheet,
  'bo-valve': el => { blow.valve = el.dataset.v; boRefresh(); },
  'bo-clock': el => { blow.clock = Number(el.dataset.h); haptic(); boRefresh(); },
  'bo-save': () => { let t; try { t = readTime('boTime'); } catch (e) { return; }
    logBlow(blow.valve, blow.clock, $('#boNote').value.trim(), t); closeSheet(); render(); toast('Blow-off logged'); },
});

/* ---------- boiler readings ---------- */
let bsCtx = null;
export function bsSheet(bid, rec) {
  const b = boilers().find(x => x.id === bid), U = S().settings.units, L = S().settings.limits;
  bsCtx = { b: bid, id: rec ? rec.id : null };
  const v = f => rec && rec[f] != null ? rec[f] : '';
  const prev = f => { const r = latest(bid, f); return r ? `last ${fmtNum(r[f], f === 'feed' ? 1 : 0)} · ${stamp(r)}` : ''; };
  openSheet(`${b.name} readings`, `<div class="grid3">
      <label>Pressure (${esc(U.press)})<input id="bsP" inputmode="decimal" value="${v('press')}" data-input="bs-check"><small class="muted">${prev('press')}</small></label>
      <label>Temp (${esc(U.temp)})<input id="bsT" inputmode="decimal" value="${v('temp')}" data-input="bs-check"><small class="muted">${prev('temp')}</small></label>
      <label>Feed (${esc(U.feed)})<input id="bsF" inputmode="decimal" value="${v('feed')}"><small class="muted">${prev('feed')}</small></label></div>
    <p id="bsWarn" class="warn"></p>
    <label>Status</label><div class="seg" id="bsSt">${['', ...STATUSES].map(s => `<button type="button" data-act="bs-st" data-s="${s}" class="${(rec ? rec.status || '' : '') === s ? 'on' : ''}">${s || 'No change'}</button>`).join('')}</div>
    ${timeField('bsTime', rec ? rec.time : nowHM())}${rec ? `<p class="muted">Logged ${mdy(rec.date)}</p>` : ''}
    <label>Note</label><input id="bsNote" value="${esc(rec && rec.note || '')}" placeholder="Optional">
    <div class="btn-row"><button data-act="bs-save" data-primary>Save</button>${rec ? '<button class="danger secondary" data-act="bs-del">Delete</button>' : '<button class="secondary" data-act="sheet-close">Cancel</button>'}</div>
    <p class="muted small">Pressure warning at ${L.pAmber}, alarm at ${L.pMax} ${esc(U.press)} (Boiler 1 low: warning under ${L.pLow}, alarm under ${L.pLowMax}); temp warning at ${L.tAmber}, alarm at ${L.tMax}${esc(U.temp)}. Change in More › Settings.</p>`);
  setTimeout(() => $('#bsP') && $('#bsP').focus(), 80);
}
const num = id => { const v = $(id).value.trim(); return v === '' ? null : Number(v); };
act({
  'bs-log': el => bsSheet(el.dataset.b),
  'bs-edit': el => { const r = S().boilerLog.find(x => x.id === el.dataset.id); if (r) bsSheet(r.b, r); },
  'bs-st': el => document.querySelectorAll('#bsSt button').forEach(b => b.classList.toggle('on', b === el)),
  'bs-check': () => {
    const p = num('#bsP'), t = num('#bsT'), w = [];
    const pl = level('press', p, bsCtx.b), L = S().settings.limits, lowP = p != null && L.pLow != null && p < L.pLow;
    if (pl === 'bad') w.push(lowP ? `Pressure ${p} is very low — Boiler 2 should be carrying the load` : `Pressure ${p} is at or above the alarm limit`);
    else if (pl === 'amb') w.push(lowP ? `Pressure ${p} is low` : `Pressure ${p} is high`);
    if (level('temp', t) === 'bad') w.push(`Temp ${t} is at or above the alarm limit`); else if (level('temp', t) === 'amb') w.push(`Temp ${t} is high`);
    $('#bsWarn').textContent = w.map(x => '! ' + x).join('  ');
  },
  'bs-save': () => {
    let time; try { time = readTime('bsTime'); } catch (e) { return; }
    const r = { press: num('#bsP'), temp: num('#bsT'), feed: num('#bsF') };
    if (Object.values(r).some(v => v != null && isNaN(v))) return toast('Readings must be numbers');
    const stEl = $('#bsSt .on'), status = stEl ? stEl.dataset.s : '', note = $('#bsNote').value.trim();
    if (r.press == null && r.temp == null && r.feed == null && !status && !note) return toast('Enter at least one reading');
    update(s => {
      const rec = bsCtx.id ? s.boilerLog.find(x => x.id === bsCtx.id) : null;
      const out = Object.assign(rec || { id: uid('bs'), b: bsCtx.b, date: ymd() }, { time: time || nowHM() });
      ['press', 'temp', 'feed'].forEach(k => { if (r[k] == null) delete out[k]; else out[k] = r[k]; });
      if (status) out.status = status; else delete out.status;
      if (note) out.note = note; else delete out.note;
      if (!rec) s.boilerLog.push(out);
    });
    closeSheet(); render(); toast('Readings saved');
  },
  'bs-del': () => { if (!confirm('Delete this entry?')) return; update(s => { s.boilerLog = s.boilerLog.filter(x => x.id !== bsCtx.id); }); closeSheet(); render(); },
  'bs-status': el => {
    update(s => s.boilerLog.push({ id: uid('bs'), b: el.dataset.b, date: ymd(), time: nowHM(), status: el.dataset.s }));
    haptic(); render(); toast(`${el.dataset.s} logged`);
  },
});

/* ---------- fan ---------- */
let fanK = 'full';
function fanSheet(k) {
  fanK = k; const last = sorted(S().fan.filter(r => r.kind === k)).pop();
  openSheet(FAN[k], `<p class="prev">Last: ${last ? `<b>${fmtNum(last.hz, 2)} Hz</b> <span>${mdy(last.date)} ${esc(last.time)}</span>` : 'none'}</p>
    <div class="fan-row"><button type="button" class="secondary" data-act="fan-step" data-d="-0.5">−0.5</button>
      <input id="fanIn" class="big-in" inputmode="decimal" value="${last ? last.hz : ''}" placeholder="0.00" aria-label="Hz"><span class="u">Hz</span>
      <button type="button" class="secondary" data-act="fan-step" data-d="0.5">+0.5</button></div>
    <label>Note</label><input id="fanNote" placeholder="Optional">
    <div class="btn-row"><button data-act="fan-save" data-primary>Save</button><button class="secondary" data-act="sheet-close">Cancel</button></div>`);
}
act({
  'fan-edit': el => fanSheet(el.dataset.k),
  'fan-step': el => { const i = $('#fanIn'); i.value = Math.min(FAN_MAX, Math.max(0, Math.round(((Number(i.value) || 0) + Number(el.dataset.d)) * 100) / 100)); },
  'fan-save': () => {
    const v = Number($('#fanIn').value);
    if ($('#fanIn').value.trim() === '' || isNaN(v)) return toast('Enter Hz');
    if (v < 0 || v > FAN_MAX) return toast(`Must be 0–${FAN_MAX} Hz`);
    update(s => s.fan.push({ id: uid('f'), kind: fanK, date: ymd(), time: nowHM(), hz: v, note: $('#fanNote').value.trim() }));
    closeSheet(); render(); toast('Fan speed saved');
  },
});
