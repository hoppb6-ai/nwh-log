// Water chemistry: sulfite, conductivity (per boiler) and condensate pH, with targets, trends and chemical adjustments.
import { S, update, DEFAULT_CHEM } from './store.js';
import { route, act, go, render, cur } from './ui.js';
import { $, esc, uid, ymd, md, mdy, nowHM, fmtNum, stampMs, parseYmd, openSheet, closeSheet, toast, haptic } from './util.js';
import { timeField, readTime } from './fields.js';
import { setItem } from './today.js';
import { shareCanvas, SHARE } from './exports.js';
import { chemCards, defaultFrom } from './cards.js';
import { chemMapHtml } from './chemmap.js';

/* ---------- definitions ---------- */

/** What each test tells you to adjust. */
export const KINDS = {
  sulfite: { title: 'Sulfite', drives: 'Oxygen scavenger', low: 'raise oxygen scavenger feed', high: 'lower oxygen scavenger feed', adj: 'scav' },
  cond: { title: 'Conductivity', drives: 'Blowdown', low: 'reduce blowdown', high: 'increase blowdown', adj: 'blowdown' },
  ph: { title: 'Condensate pH', drives: 'Vola-mene', low: 'raise Vola-mene feed', high: 'lower Vola-mene feed', adj: 'volamene' },
};
export const ADJ = { scav: 'Oxygen scavenger', volamene: 'Vola-mene', blowdown: 'Blowdown', other: 'Other' };
/** Chemical feed pumps: one per chemical for the whole system. Stroke and speed 0–100 in steps of 5. */
export const PUMPS = { scav: { name: 'BWT-239 pump (oxygen scavenger)', kind: 'sulfite' }, volamene: { name: 'Vola-mene pump', kind: 'ph' } };
const STEP = 5;
/** Latest stroke/speed setting logged for a pump, or null. */
export const pumpNow = (w, upTo) => [...S().chemAdj].filter(a => a.what === w && a.stroke != null && (!upTo || (a.date + (a.time || '')) <= upTo)).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''))).pop() || null;

export const tests = () => S().settings.chem.tests;
const has = x => x != null && x !== '' && !isNaN(x);
export const groupName = g => g === 'cond' ? 'Condensate' : ((S().settings.boilers.find(b => b.id === g) || {}).name || g);
const groupShort = g => g === 'cond' ? 'Condensate' : groupName(g).replace(/^Boiler\s*/i, 'B');
export const label = t => `${groupName(t.g)} ${t.kind === 'ph' ? 'pH' : t.name.toLowerCase()}`;
export const shortLabel = t => `${groupShort(t.g)} ${t.kind === 'ph' ? 'pH' : t.name.toLowerCase()}`;
export const fmtV = (t, v) => fmtNum(v, Number(t.dec) || 0);
export const target = t => has(t.min) && has(t.max) ? `${t.min}–${t.max}` : has(t.max) ? `≤ ${fmtNum(t.max)}` : has(t.min) ? `≥ ${t.min}` : 'no target';
export const unitOf = t => t.kind === 'ph' ? '' : t.unit;

/** { lv: 'ok'|'amb'|'bad', dir: 'low'|'high'|null } or null. Amber = within 10% of the target range of a limit. */
export function chemLevel(t, v) {
  if (!has(v)) return null;
  v = Number(v);
  const lo = has(t.min) ? Number(t.min) : null, hi = has(t.max) ? Number(t.max) : null;
  if (lo != null && v < lo) return { lv: 'bad', dir: 'low' };
  if (hi != null && v > hi) return { lv: 'bad', dir: 'high' };
  const near = (lo != null && hi != null ? hi - lo : Math.abs(hi ?? lo ?? 0)) * 0.1;
  if (hi != null && v >= hi - near) return { lv: 'amb', dir: 'high' };
  if (lo != null && v <= lo + near) return { lv: 'amb', dir: 'low' };
  return { lv: 'ok', dir: null };
}
/** Plain-language status, e.g. "LOW — raise oxygen scavenger feed". */
export function advice(t, v) {
  const l = chemLevel(t, v); if (!l) return '';
  if (l.lv === 'ok') return 'In range';
  if (l.lv === 'amb') return `Near the ${l.dir} limit`;
  return `${l.dir === 'low' ? 'LOW' : 'HIGH'} — ${KINDS[t.kind] ? KINDS[t.kind][l.dir] : 'check'}`;
}

const byStamp = (a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''));
export const records = () => [...S().chem].sort(byStamp);
export const adjustments = () => [...S().chemAdj].sort(byStamp);
export const testsOn = day => records().filter(r => r.date === day);
export const adjOn = day => adjustments().filter(r => r.date === day);
/** Most recent record that has a value for test `id` (on or before `upTo`). */
export function latestFor(id, upTo) {
  const l = records().filter(r => has(r.v[id]) && (!upTo || r.date <= upTo));
  return l[l.length - 1] || null;
}
export const ptTime = r => stampMs(r.date, r.time) ?? parseYmd(r.date).getTime() + 12 * 3600e3;
export const adjText = (a, what = true) => [what && (ADJ[a.what] || a.what), PUMPS[a.what] ? '' : a.b ? (a.b === 'both' ? 'both boilers' : groupShort(a.b)) : '', a.stroke != null ? `Stroke ${a.stroke} · Speed ${a.speed}` : '', a.change].filter(Boolean).join(' · ');

/* ---------- small pieces ---------- */
function spark(t) {
  const pts = records().filter(r => has(r.v[t.id])).slice(-14).map(r => Number(r.v[t.id]));
  if (pts.length < 2) return '';
  const lo = Math.min(...pts, has(t.min) ? Number(t.min) : Infinity), hi = Math.max(...pts, has(t.max) ? Number(t.max) : -Infinity), sp = hi - lo || 1;
  const y = v => (26 - (v - lo) / sp * 24).toFixed(1), x = i => (i / (pts.length - 1) * 96 + 2).toFixed(1);
  const band = has(t.min) || has(t.max) ? `<rect x="0" width="100" y="${has(t.max) ? y(Number(t.max)) : 0}" height="${Math.max(0, (has(t.min) ? Number(y(Number(t.min))) : 28) - (has(t.max) ? Number(y(Number(t.max))) : 0))}" class="band"/>` : '';
  return `<svg class="spark" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true">${band}<polyline points="${pts.map((v, i) => x(i) + ',' + y(v)).join(' ')}"/></svg>`;
}

function tile(t) {
  const r = latestFor(t.id), v = r ? r.v[t.id] : null, l = chemLevel(t, v);
  return `<div class="tile chem-tile ${l ? l.lv : ''}${t.kind === 'ph' ? ' span2' : ''}"><small><b class="tl">${esc(label(t))}</b></small>
    <b>${r ? fmtV(t, v) : '—'}<span class="u">${esc(unitOf(t))}</span></b>${spark(t)}
    <small class="tgt">Target ${esc(target(t))}${r ? ` · ${md(r.date)} ${esc(r.time || '')}` : ''}</small>
    ${l ? `<small class="adv ${l.lv}">${esc(advice(t, v))}</small>` : ''}</div>`;
}

/** Compact grid of one test's values (Today screen and list rows). */
export function miniGrid(rec) {
  return `<span class="chem-mini">${tests().map(t => { const v = rec ? rec.v[t.id] : null, l = chemLevel(t, v);
    return `<span class="cm ${l ? l.lv : ''}"><small>${esc(groupShort(t.g))}</small><small>${esc(t.kind === 'ph' ? 'pH' : t.kind === 'cond' ? 'conduct.' : t.name.toLowerCase())}</small><b>${has(v) ? fmtV(t, v) : '—'}</b></span>`; }).join('')}</span>`;
}

/** Today-screen section for a day. */
export function chemTodayHtml(day) {
  const recs = testsOn(day), last = recs[recs.length - 1], adj = adjOn(day);
  const bad = last ? tests().filter(t => { const l = chemLevel(t, last.v[t.id]); return l && l.lv !== 'ok'; }) : [];
  return `<section><div class="sec-head"><h2>Water chemistry</h2><span class="count">${last ? 'daily test done' : ''}</span>
      <button class="small" data-act="chem-new" data-day="${day}">${last ? 'Edit test' : '＋ Log test'}</button></div>
    ${last ? `<button class="card chem-card" data-act="chem-edit" data-id="${last.id}">${miniGrid(last)}
        <span class="chem-foot">${last.time ? `Tested ${esc(last.time)}` : 'Tested'}${bad.length ? bad.map(t => `<small class="adv ${chemLevel(t, last.v[t.id]).lv}">${esc(shortLabel(t))}: ${esc(advice(t, last.v[t.id]))}</small>`).join('') : '<small class="adv ok">All in range</small>'}</span></button>`
      : '<div class="card empty-card"><span class="muted">No water test logged for this day.</span></div>'}
    ${adj.map(a => `<button class="strip adj" data-act="adj-edit" data-id="${a.id}">${WRENCH}<span><b>${esc(ADJ[a.what] || a.what)}</b><small>${esc(adjText(a, false))}</small></span><span class="stamp">${esc(a.time || '')}</span></button>`).join('')}</section>`;
}
const WRENCH = '<svg viewBox="0 0 24 24" class="ico" aria-hidden="true"><path d="M14.7 6.3a4 4 0 00-5.4 5.2L4 16.8V20h3.2l5.3-5.3a4 4 0 005.2-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/></svg>';

/* ---------- Chem tab ---------- */
route('chem', {
  tab: 'chem',
  render: () => {
    const T = tests(), groups = [...new Set(T.map(t => t.g))];
    const feed = [...records().map(r => ({ r, k: 't' })), ...adjustments().map(r => ({ r, k: 'a' }))].sort((a, b) => byStamp(b.r, a.r)).slice(0, 20);
    return `${chemMapHtml()}
      <details class="card details"><summary>Test tiles & 24 h trends</summary>${groups.map(g => `<div class="sec-head"><h2>${esc(groupName(g))}</h2></div><div class="tiles two">${T.filter(t => t.g === g).map(tile).join('')}</div>`).join('')}</details>
      <div class="btn-row"><button data-act="chem-new">${testsOn(ymd()).length ? "Edit today's test" : '＋ Log test'}</button><button class="secondary" data-act="adj-new">${WRENCH} Log adjustment</button></div>
      <button class="wide chem-share" data-act="chem-png">${SHARE} Share chem PNG</button>
      <button class="card action" data-act="go" data-to="chemrep"><span class="action-ico">${CHART}</span><span class="lbl"><b>Chem report</b><small>Pick dates · trend charts · PNG, PDF or CSV</small></span><span class="chev">›</span></button>
      <div class="sec-head"><h2>Feed pumps</h2><span class="count">last 30 days</span></div>${Object.keys(PUMPS).map(pumpCard).join('')}
      <div class="sec-head"><h2>Recent</h2></div>
      <div class="card list">${feed.length ? feed.map(({ r, k }) => k === 't'
        ? `<button class="hrow" data-act="chem-edit" data-id="${r.id}"><span class="lbl">${miniGrid(r)}${r.note ? `<small class="note">${esc(r.note)}</small>` : ''}</span><span class="stamp">${md(r.date)}<br>${esc(r.time || '')}</span></button>`
        : `<button class="hrow" data-act="adj-edit" data-id="${r.id}"><span class="lbl"><b>${WRENCH} ${esc(ADJ[r.what] || r.what)}</b><small>${esc(adjText(r, false))}${r.note ? ' · ' + esc(r.note) : ''}</small></span><span class="stamp">${md(r.date)}<br>${esc(r.time || '')}</span></button>`).join('')
        : '<p class="muted pad">No tests yet. Tap <b>Log test</b> after you run your samples.</p>'}</div>`;
  },
});
/* ---------- feed pump settings vs. the test they drive ---------- */
function pumpCard(w) {
  const P = PUMPS[w], now = pumpNow(w), days = 30, t1 = Date.now(), t0 = t1 - days * 864e5;
  const W = 320, H = 130, L = 26, R = 30, T = 8, B = 20, pw = W - L - R, ph = H - T - B;
  const x = t => (L + Math.max(0, Math.min(1, (t - t0) / (t1 - t0))) * pw).toFixed(1), yP = v => (T + (1 - v / 100) * ph).toFixed(1);
  // Pump settings as step lines: the setting in force at the start of the window, then each change.
  const ch = adjustments().filter(a => a.what === w && a.stroke != null);
  const before = ch.filter(a => ptTime(a) < t0).pop(), inWin = ch.filter(a => ptTime(a) >= t0);
  const steps = k => { const pts = []; let v = before ? before[k] : null; if (v != null) pts.push([t0, v]);
    inWin.forEach(a => { if (v != null) pts.push([ptTime(a), v]); v = a[k]; pts.push([ptTime(a), v]); }); if (v != null) pts.push([t1, v]);
    return pts.length ? `<polyline class="pump-${k}" points="${pts.map(([t, v]) => `${x(t)},${yP(v)}`).join(' ')}"/>` : ''; };
  // The chemistry it drives, on its own scale (right axis), with the target band.
  const ts = tests().filter(t => t.kind === P.kind), recs = records().filter(r => ptTime(r) >= t0);
  const vals = recs.flatMap(r => ts.map(t => r.v[t.id]).filter(has).map(Number)), t = ts[0];
  let chem = '', axis = '';
  if (t) {
    const lo0 = Math.min(...vals, has(t.min) ? Number(t.min) : Infinity), hi0 = Math.max(...vals, has(t.max) ? Number(t.max) : -Infinity);
    if (isFinite(lo0) && isFinite(hi0)) {
      const pad = (hi0 - lo0) * 0.15 || 1, lo = lo0 - pad, hi = hi0 + pad, yC = v => (T + (1 - (v - lo) / (hi - lo)) * ph).toFixed(1);
      const band = has(t.min) || has(t.max) ? `<rect class="band" x="${L}" width="${pw}" y="${yC(has(t.max) ? Number(t.max) : hi)}" height="${Math.max(0, yC(has(t.min) ? Number(t.min) : lo) - yC(has(t.max) ? Number(t.max) : hi))}"/>` : '';
      chem = band + ts.map((tt, i) => { const p = recs.filter(r => has(r.v[tt.id])).map(r => `${x(ptTime(r))},${yC(Number(r.v[tt.id]))}`);
        return p.length ? `<polyline class="chem-line c${i}" points="${p.join(' ')}"/>${p.map(q => `<circle class="chem-dot c${i}" cx="${q.split(',')[0]}" cy="${q.split(',')[1]}" r="2.6"/>`).join('')}` : ''; }).join('');
      axis = `<text x="${W - R + 4}" y="${Number(yC(hi0)) + 3}" class="ax">${fmtV(t, hi0)}</text><text x="${W - R + 4}" y="${Number(yC(lo0)) + 3}" class="ax">${fmtV(t, lo0)}</text>`;
    }
  }
  const grid = [0, 50, 100].map(v => `<line x1="${L}" x2="${L + pw}" y1="${yP(v)}" y2="${yP(v)}" class="grid"/><text x="${L - 4}" y="${Number(yP(v)) + 3}" class="ax" text-anchor="end">${v}</text>`).join('');
  const legend = ts.length ? ts.map((tt, i) => `<span><i class="c${i}"></i>${esc(shortLabel(tt))}</span>`).join('') : '';
  return `<button class="card pump-card" data-act="adj-new" data-v="${w}"><span class="pump-head"><b>${esc(P.name)}</b>
      <span>${now ? `Stroke <b>${now.stroke}</b> · Speed <b>${now.speed}</b>` : '<span class="muted">Not set — tap to log</span>'}</span></span>
    <svg class="pump-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(P.name)} settings and ${esc(KINDS[P.kind].title)} over ${days} days">${grid}${chem}${steps('stroke')}${steps('speed')}${axis}
      <text x="${L}" y="${H - 5}" class="ax">${md(ymd(new Date(t0)))}</text><text x="${L + pw}" y="${H - 5}" class="ax" text-anchor="end">today</text></svg>
    <span class="pump-legend"><span><i class="stroke"></i>Stroke</span><span><i class="speed"></i>Speed</span>${legend}</span>
    ${now ? `<small class="muted">Last change ${md(now.date)} ${esc(now.time || '')}${now.change ? ` · ${esc(now.change)}` : ''}</small>` : ''}</button>`;
}

const CHART = '<svg viewBox="0 0 24 24" class="ico" aria-hidden="true"><path d="M4 4v16h16"/><path d="M7 15l4-4 3 3 5-6"/></svg>';

/* ---------- test sheet ---------- */
let tctx = null;
function testSheet(rec, day) {
  tctx = { id: rec ? rec.id : null };
  const T = tests(), groups = [...new Set(T.map(t => t.g))];
  openSheet(rec ? 'Edit water test' : 'Log water test', `
    ${groups.map(g => `<h3 class="grp">${esc(groupName(g))}</h3><div class="grid2">${T.filter(t => t.g === g).map(t => { const v = rec && has(rec.v[t.id]) ? rec.v[t.id] : '', prev = latestFor(t.id);
      return `<label>${esc(t.kind === 'ph' ? 'pH' : t.name)}${unitOf(t) ? ` <span class="muted">(${esc(t.unit)})</span>` : ''}<input id="cv-${t.id}" inputmode="decimal" autocomplete="off" value="${v}" data-input="chem-live" data-t="${t.id}" placeholder="${prev && (!rec || prev.id !== rec.id) ? 'last ' + fmtV(t, prev.v[t.id]) : ''}">
        <small id="cl-${t.id}" class="lvl">Target ${esc(target(t))}</small></label>`; }).join('')}</div>`).join('')}
    <div class="grid2"><label>Date<input type="date" id="cDate" value="${rec ? rec.date : day || ymd()}"></label><div>${timeField('cTime', rec ? rec.time : nowHM())}</div></div>
    <label>Note</label><input id="cNote" value="${esc(rec && rec.note || '')}" placeholder="Optional">
    <div class="btn-row"><button data-act="chem-save" data-primary>Save</button>${rec ? '<button class="danger secondary" data-act="chem-del">Delete</button>' : '<button class="secondary" data-act="sheet-close">Cancel</button>'}</div>`);
  T.forEach(t => chemLive(t.id));
  setTimeout(() => { const i = $(`#cv-${T[0] && T[0].id}`); if (i && !rec) i.focus(); }, 80);
}
function chemLive(id) {
  const t = tests().find(x => x.id === id), i = $('#cv-' + id), out = $('#cl-' + id); if (!t || !i || !out) return;
  const raw = i.value.replace(/[^0-9.]/g, ''); if (raw !== i.value) i.value = raw;
  const l = raw === '' ? null : chemLevel(t, Number(raw));
  out.className = 'lvl' + (l ? ' adv ' + l.lv : '');
  out.textContent = l ? advice(t, Number(raw)) : `Target ${target(t)}`;
}

/** Logging a test also ticks the sample items on the checklist for that day. */
const SAMPLE_ITEMS = ['samples', 'wscheck'];
function tickSamples(day, time) {
  const its = S().settings.checklist.map(i => i.id), d = (S().days[day] || {}).items || {};
  SAMPLE_ITEMS.forEach(id => { if (its.includes(id) && !(d[id] && d[id].done)) setItem(day, id, { done: true, time: time || '' }); });
}

act({
  'chem-png': async el => { el.disabled = true; const d = ymd(); await shareCanvas(chemCards(defaultFrom(d), d)); el.disabled = false; },
  'chem-new': el => { const day = el.dataset.day || (cur().name === 'today' && cur().params.day) || ymd(), ex = testsOn(day).pop(); testSheet(ex || null, day); },
  'chem-edit': el => { const r = S().chem.find(x => x.id === el.dataset.id); if (r) testSheet(r); },
  'chem-live': el => chemLive(el.dataset.t),
  'chem-save': () => {
    let time; try { time = readTime('cTime'); } catch (e) { return; }
    const date = $('#cDate').value || ymd(), v = {};
    for (const t of tests()) {
      const raw = $('#cv-' + t.id).value.trim(); if (raw === '') continue;
      const n = Number(raw);
      if (isNaN(n) || n < 0 || (t.kind === 'ph' && n > 14)) { toast(`${label(t)}: check the number`); $('#cv-' + t.id).focus(); return; }
      v[t.id] = n;
    }
    const note = $('#cNote').value.trim();
    if (!Object.keys(v).length && !note) return toast('Enter at least one result');
    // One test a day: saving onto a day that already has a test replaces it.
    const clash = S().chem.filter(x => x.date === date && x.id !== tctx.id);
    if (clash.length && !confirm(`${mdy(date)} already has a test. Replace it with this one?`)) return;
    update(s => {
      if (clash.length) s.chem = s.chem.filter(x => !clash.includes(x));
      const rec = tctx.id ? s.chem.find(x => x.id === tctx.id) : null;
      const out = Object.assign(rec || { id: uid('ch') }, { date, time: time || nowHM(), v });
      if (note) out.note = note; else delete out.note;
      if (!rec) s.chem.push(out);
    });
    tickSamples(date, time);
    haptic(); closeSheet(); render();
    const off = tests().filter(t => { const l = chemLevel(t, v[t.id]); return l && l.lv === 'bad'; });
    toast(off.length ? `Saved · ${off.map(t => `${shortLabel(t)} ${advice(t, v[t.id])}`).join(' · ')}` : 'Test saved · all in range', off.length ? 5000 : 2200);
  },
  'chem-del': () => { if (!confirm('Delete this water test?')) return; update(s => { s.chem = s.chem.filter(x => x.id !== tctx.id); }); closeSheet(); render(); },
});

/* ---------- adjustment sheet ---------- */
let actx = null;
function adjSheet(rec, preset) {
  actx = { id: rec ? rec.id : null };
  const what = rec ? rec.what : preset || 'scav', b = rec ? rec.b || '' : 'both';
  const lastOf = w => adjustments().filter(a => a.what === w).pop();
  const bOpts = [...S().settings.boilers.map(x => [x.id, groupShort(x.id)]), ['both', 'Both'], ['', '—']];
  openSheet(rec ? 'Edit adjustment' : 'Log adjustment', `
    <label>What did you adjust?</label><div class="seg wrap" id="aWhat">${Object.entries(ADJ).map(([k, l]) => `<button type="button" data-act="adj-what" data-v="${k}" class="${what === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div id="aPump"></div>
    <div id="aBWrap"><label>Boiler</label><div class="seg" id="aB">${bOpts.map(([k, l]) => `<button type="button" data-act="adj-b" data-v="${k}" class="${b === k ? 'on' : ''}">${esc(l)}</button>`).join('')}</div></div>
    <label for="aChange">Change</label><input id="aChange" value="${esc(rec ? rec.change || '' : '')}" placeholder="e.g. pump 40% → 45%, or timer 20 → 30 s">
    <p id="aLast" class="muted small"></p>
    <div class="grid2"><label>Date<input type="date" id="aDate" value="${rec ? rec.date : ymd()}"></label><div>${timeField('aTime', rec ? rec.time : nowHM())}</div></div>
    <label>Note</label><input id="aNote" value="${esc(rec && rec.note || '')}" placeholder="Optional, e.g. why">
    <div class="btn-row"><button data-act="adj-save" data-primary>Save</button>${rec ? '<button class="danger secondary" data-act="adj-del">Delete</button>' : '<button class="secondary" data-act="sheet-close">Cancel</button>'}</div>`);
  const showLast = () => { const w = $('#aWhat .on').dataset.v, l = lastOf(w); $('#aLast').textContent = l && (!rec || l.id !== rec.id) ? `Last ${ADJ[w].toLowerCase()} change: ${adjText(l)} (${mdy(l.date)})` : ''; };
  actx.showLast = showLast; showLast();
  actx.rec = rec; actx.pump = {}; pumpFields();
}
/** Stroke / speed steppers for pump adjustments, starting from the setting in force before this change. */
function pumpFields() {
  const w = $('#aWhat .on').dataset.v, P = PUMPS[w], rec = actx.rec;
  $('#aBWrap').hidden = !!P;
  if (!P) { $('#aPump').innerHTML = ''; actx.pump = {}; return; }
  const st = a => a.date + (a.time || ''), others = adjustments().filter(a => a.what === w && a.stroke != null && (!rec || a.id !== rec.id));
  const was = (rec ? others.filter(a => st(a) <= st(rec)) : others).pop() || null;
  actx.pump = { w, was, stroke: rec && rec.what === w && rec.stroke != null ? rec.stroke : was ? was.stroke : 50, speed: rec && rec.what === w && rec.speed != null ? rec.speed : was ? was.speed : 50 };
  drawPump();
}
function drawPump() {
  const p = actx.pump, row = k => `<div class="stepper"><span class="lbl">${k === 'stroke' ? 'Stroke' : 'Speed'}${p.was ? `<small>was ${p.was[k]}</small>` : ''}</span>
    <button type="button" class="secondary" data-act="pump-step" data-k="${k}" data-d="-1" aria-label="${k} down 5">−5</button><b class="step-val${p.was && p.was[k] !== p[k] ? ' changed' : ''}">${p[k]}</b>
    <button type="button" class="secondary" data-act="pump-step" data-k="${k}" data-d="1" aria-label="${k} up 5">+5</button></div>`;
  $('#aPump').innerHTML = `<label>${esc(PUMPS[p.w].name)} setting (0–100, steps of 5)</label><div class="card steppers">${row('stroke')}${row('speed')}</div>`;
}
act({
  'adj-new': el => adjSheet(null, el.dataset.v),
  'adj-edit': el => { const r = S().chemAdj.find(x => x.id === el.dataset.id); if (r) adjSheet(r); },
  'adj-what': el => { document.querySelectorAll('#aWhat button').forEach(b => b.classList.toggle('on', b === el)); actx.showLast(); pumpFields(); },
  'pump-step': el => { const k = el.dataset.k, p = actx.pump; p[k] = Math.max(0, Math.min(100, Math.round((p[k] + Number(el.dataset.d) * STEP) / STEP) * STEP)); haptic(); drawPump(); },
  'adj-b': el => document.querySelectorAll('#aB button').forEach(b => b.classList.toggle('on', b === el)),
  'adj-save': () => {
    let time; try { time = readTime('aTime'); } catch (e) { return; }
    const change = $('#aChange').value.trim(), note = $('#aNote').value.trim(), w = $('#aWhat .on').dataset.v, p = PUMPS[w] ? actx.pump : null;
    if (!p && !change && !note) { toast('Describe the change'); $('#aChange').focus(); return; }
    if (p && p.was && p.was.stroke === p.stroke && p.was.speed === p.speed && !change && !note) { toast('Stroke and speed are unchanged'); return; }
    update(s => {
      const rec = actx.id ? s.chemAdj.find(x => x.id === actx.id) : null;
      const out = Object.assign(rec || { id: uid('ca') }, { date: $('#aDate').value || ymd(), time: time || nowHM(), what: w, b: p ? '' : $('#aB .on').dataset.v, change });
      if (p) { out.stroke = p.stroke; out.speed = p.speed; } else { delete out.stroke; delete out.speed; }
      if (note) out.note = note; else delete out.note;
      if (!rec) s.chemAdj.push(out);
    });
    haptic(); closeSheet(); render(); toast('Adjustment logged');
  },
  'adj-del': () => { if (!confirm('Delete this adjustment?')) return; update(s => { s.chemAdj = s.chemAdj.filter(x => x.id !== actx.id); }); closeSheet(); render(); },
});

/* ---------- report document (used by exports.js) ---------- */
/** Chart + table document for a date range. */
export function chemDoc(from, to) {
  const T = tests(), recs = records().filter(r => r.date >= from && r.date <= to), adj = adjustments().filter(r => r.date >= from && r.date <= to);
  const sections = [];
  // 1. where things stand now
  const sf = new Set();
  const srows = T.map((t, i) => { const r = latestFor(t.id, to), v = r ? r.v[t.id] : null, l = chemLevel(t, v);
    if (l && l.lv !== 'ok') { sf.add(`${i}:1`); sf.add(`${i}:4`); }
    return [label(t), r ? `${fmtV(t, v)} ${unitOf(t)}`.trim() : '—', r ? `${md(r.date)} ${r.time || ''}` : '', `${target(t)} ${unitOf(t)}`.trim(), r ? advice(t, v) : 'No test yet']; });
  sections.push({ heading: 'Latest results', cols: [{ label: 'Test', w: 3 }, { label: 'Result', w: 1.8, align: 'r' }, { label: 'Tested', w: 1.6 }, { label: 'Target', w: 1.8 }, { label: 'Status', w: 4.4 }], rows: srows, flagCells: sf });
  // 2. a chart per kind (sulfite, conductivity, pH), with adjustment markers
  const t0 = parseYmd(from).getTime(), t1 = parseYmd(to).getTime() + 864e5;
  Object.entries(KINDS).forEach(([k, K]) => {
    const ts = T.filter(t => t.kind === k); if (!ts.length) return;
    const same = ts.every(t => t.min === ts[0].min && t.max === ts[0].max);
    sections.push({ heading: `${K.title}${unitOf(ts[0]) ? ` (${ts[0].unit})` : ''} → ${K.drives}`, chart: {
      t0, t1, dec: Number(ts[0].dec) || 0,
      band: same ? { min: has(ts[0].min) ? Number(ts[0].min) : null, max: has(ts[0].max) ? Number(ts[0].max) : null } : null,
      series: ts.map(t => ({ label: ts.length > 1 ? groupName(t.g) : label(t), pts: recs.filter(r => has(r.v[t.id])).map(r => { const v = Number(r.v[t.id]), l = chemLevel(t, v); return { t: ptTime(r), v, out: l && l.lv === 'bad' }; }) })),
      marks: adj.filter(a => a.what === K.adj || a.what === 'other').map(a => ({ t: ptTime(a), label: `${md(a.date)} ${a.change || ADJ[a.what]}` })),
    } });
  });
  // 3. every test
  const tf = new Set();
  const rows = recs.map((r, i) => [md(r.date), r.time || '', ...T.map((t, j) => { const v = r.v[t.id], l = chemLevel(t, v);
    if (l && l.lv === 'bad') tf.add(`${i}:${j + 2}`);
    return has(v) ? fmtV(t, v) + (l && l.lv === 'bad' ? (l.dir === 'low' ? ' ↓' : ' ↑') : '') : ''; }), r.note || '']);
  sections.push({ heading: 'Tests', cols: [{ label: 'Date', w: 1 }, { label: 'Time', w: 1 }, ...T.map(t => ({ label: `${shortLabel(t)} ${target(t)}`, w: 1.5, align: 'r' })), { label: 'Note', w: 3 }], rows, flagCells: tf });
  sections.push({ heading: 'Adjustments', cols: [{ label: 'Date', w: 1 }, { label: 'Time', w: 1 }, { label: 'What', w: 2 }, { label: 'Boiler', w: 1.4 }, { label: 'Change', w: 4 }, { label: 'Note', w: 3.6 }],
    rows: adj.map(a => [md(a.date), a.time || '', ADJ[a.what] || a.what, a.b === 'both' ? 'Both' : a.b ? groupShort(a.b) : '', a.change || '', a.note || '']) });
  const nOut = recs.reduce((n, r) => n + T.filter(t => { const l = chemLevel(t, r.v[t.id]); return l && l.lv === 'bad'; }).length, 0);
  const nowOff = srows.filter((_, i) => sf.has(`${i}:1`)).length;
  const set = S().settings;
  return { title: 'Water chemistry', subtitle: [`${mdy(from)} – ${mdy(to)}`, set.employer].filter(Boolean).join(' · '), file: `NWH-Chem-${from}-to-${to}`, sections,
    summary: [`${recs.length} test${recs.length === 1 ? '' : 's'}`, { t: nOut ? `${nOut} result${nOut > 1 ? 's' : ''} out of range` : 'All results in range', warn: !!nOut },
      { t: nowOff ? `${nowOff} need attention now` : 'Latest results OK', warn: !!nowOff }, `${adj.length} adjustment${adj.length === 1 ? '' : 's'}`] };
}

/** Sections for the daily report. */
export function chemDaySections(day) {
  const T = tests(), recs = testsOn(day), adj = adjOn(day), out = [];
  if (recs.length) {
    const f = new Set();
    out.push({ heading: 'Water chemistry', cols: [{ label: 'Time', w: 1 }, ...T.map(t => ({ label: `${shortLabel(t)} ${target(t)}`, w: 1.6, align: 'r' })), { label: 'Status / note', w: 4 }],
      rows: recs.map((r, i) => [r.time || '', ...T.map((t, j) => { const v = r.v[t.id], l = chemLevel(t, v); if (l && l.lv === 'bad') { f.add(`${i}:${j + 1}`); f.add(`${i}:${T.length + 1}`); }
        return has(v) ? fmtV(t, v) + (l && l.lv === 'bad' ? (l.dir === 'low' ? ' ↓' : ' ↑') : '') : ''; }),
        [...T.filter(t => { const l = chemLevel(t, r.v[t.id]); return l && l.lv === 'bad'; }).map(t => `${shortLabel(t)} ${advice(t, r.v[t.id])}`), r.note].filter(Boolean).join(' · ') || 'All in range']),
      flagCells: f });
  }
  if (adj.length) out.push({ heading: 'Chemical adjustments', cols: [{ label: 'Time', w: 1 }, { label: 'What', w: 2 }, { label: 'Boiler', w: 1.4 }, { label: 'Change', w: 4 }, { label: 'Note', w: 3.6 }],
    rows: adj.map(a => [a.time || '', ADJ[a.what] || a.what, a.b === 'both' ? 'Both' : a.b ? groupShort(a.b) : '', a.change || '', a.note || '']) });
  return out;
}
export const chemDayOff = day => testsOn(day).reduce((n, r) => n + tests().filter(t => { const l = chemLevel(t, r.v[t.id]); return l && l.lv === 'bad'; }).length, 0);

/* ---------- settings: targets ---------- */
route('setChem', {
  tab: 'more',
  render: () => `<div class="page-head"><button class="icon-btn ghost" data-act="back" aria-label="Back">‹</button><div><h1>Water chemistry targets</h1><small>From your chemical program</small></div></div>
    ${tests().map((t, i) => `<div class="card"><h2>${esc(label(t))}</h2><div class="grid3">
      <label>Min<input inputmode="decimal" value="${has(t.min) ? t.min : ''}" placeholder="none" data-change="ct-num" data-i="${i}" data-k="min"></label>
      <label>Max<input inputmode="decimal" value="${has(t.max) ? t.max : ''}" placeholder="none" data-change="ct-num" data-i="${i}" data-k="max"></label>
      ${t.kind === 'ph' ? `<label>Decimals<select data-change="ct-dec" data-i="${i}">${[1, 2].map(n => `<option ${Number(t.dec) === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`
        : `<label>Unit<input value="${esc(t.unit)}" data-change="ct-unit" data-i="${i}"></label>`}</div>
      <p class="muted small">Used for: ${esc(KINDS[t.kind].drives)}. Results within 10% of a limit show amber.</p></div>`).join('')}
    <button class="secondary wide" data-act="ct-reset">Reset to 20–50 ppm, ≤ 5000 µS/cm, pH 8–8.5</button>`,
});
act({
  'ct-num': el => { const raw = el.value.trim(), n = Number(raw); if (raw !== '' && isNaN(n)) return toast('Enter a number or leave blank');
    update(s => { s.settings.chem.tests[Number(el.dataset.i)][el.dataset.k] = raw === '' ? null : n; }); toast('Saved'); },
  'ct-unit': el => update(s => { s.settings.chem.tests[Number(el.dataset.i)].unit = el.value.trim(); }),
  'ct-dec': el => update(s => { s.settings.chem.tests[Number(el.dataset.i)].dec = Number(el.value); }),
  'ct-reset': () => { if (!confirm('Reset all chemistry targets?')) return; update(s => { s.settings.chem.tests = JSON.parse(JSON.stringify(DEFAULT_CHEM)); }); render(); },
});
