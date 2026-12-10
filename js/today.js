// Today: the daily checklist, meter readings (one-at-a-time entry with checks) and the guided round.
import { S, update, unsavedChanges, getMeta } from './store.js';
import { meters, items, series, compare, meterDef, dayFlags, lateText } from './meters.js';
import { route, act, go, render, cur, back, pageHead } from './ui.js';
import { $, esc, ymd, addDays, parseYmd, mdy, md, longDate, nowHM, normTime, fmtNum, openSheet, closeSheet, toast, haptic, decOf } from './util.js';
import { readAloud } from './speak.js';
import { activeRunCard } from './procs.js';
import { timeField, readTime } from './fields.js';
import { chemTodayHtml } from './chem.js';
import { paperLogCard } from './week.js';

const dayData = day => (S().days[day] || {}).items || {};
const item = (day, id) => dayData(day)[id] || {};

export function setItem(day, id, patch) {
  update(s => {
    const d = s.days[day] = s.days[day] || { items: {} };
    d.items = d.items || {};
    const r = Object.assign({}, d.items[id], patch);
    Object.keys(r).forEach(k => { if (r[k] === '' || r[k] == null || r[k] === false) delete r[k]; });
    if (Object.keys(r).length) d.items[id] = r; else delete d.items[id];
    if (!Object.keys(d.items).length) delete s.days[day];
  });
}

export function progress(day) {
  const its = items(), d = dayData(day);
  const done = its.filter(i => i.meter ? d[i.id] && d[i.id].value != null : d[i.id] && d[i.id].done).length;
  return { done, total: its.length };
}

/** How overdue the backup is: null (fine), 'due' (changes > 1 day old) or 'urgent' (never, or 3+ days). */
export function backupState() {
  const m = getMeta();
  if (!Object.keys(S().days).length || !unsavedChanges()) return null;
  const since = m.lastBackupAt ? (Date.now() - m.lastBackupAt) / 864e5 : null;
  if (since == null || since >= 3) return 'urgent';
  return since >= 1 ? 'due' : null;
}

function backupStrip() {
  const st = backupState(); if (!st) return '';
  const m = getMeta(), days = m.lastBackupAt ? Math.floor((Date.now() - m.lastBackupAt) / 864e5) : null;
  return `<button class="strip${st === 'urgent' ? ' warn' : ''}" data-act="backup-save">${ICON.cloud}
    <span><b>${days == null ? 'No backup saved yet' : `Last backup ${days} day${days === 1 ? '' : 's'} ago`}</b><small>Your log is only on this phone</small></span><span class="strip-act">Save</span></button>`;
}

export const ICON = {
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  cloud: '<svg viewBox="0 0 24 24" class="ico" aria-hidden="true"><path d="M7 18a4.5 4.5 0 01-.6-8.96A6 6 0 0118 9a4 4 0 01-.5 9"/><path d="M12 12v8m0-8l-3 3m3-3l3 3"/></svg>',
  play: '<svg viewBox="0 0 24 24" class="ico" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none"/></svg>',
  doc: '<svg viewBox="0 0 24 24" class="ico" aria-hidden="true"><path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/></svg>',
};

export function ring(done, total, size = 64) {
  const C = 2 * Math.PI * 26, f = total ? done / total : 0;
  return `<svg class="ring${f === 1 ? ' full' : ''}" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="26" class="ring-bg"/>
    <circle cx="32" cy="32" r="26" class="ring-fg" stroke-dasharray="${(f * C).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 32 32)"/>
    <text x="32" y="37" text-anchor="middle">${f === 1 ? '✓' : Math.round(f * 100) + '%'}</text></svg>`;
}

let popId = null; // item just checked, animated once
function plainRow(day, it) {
  const r = item(day, it.id), pop = popId === it.id && r.done;
  return `<div class="item${r.done ? ' done' : ''}">
    <button class="check${pop ? ' pop' : ''}" data-act="chk-toggle" data-id="${it.id}" aria-pressed="${!!r.done}" aria-label="${esc(it.label)}">${ICON.check}</button>
    <button class="item-main" data-act="chk-edit" data-id="${it.id}"><span class="lbl">${esc(it.label)}${r.note ? `<small class="note">${esc(r.note)}</small>` : ''}</span>
      ${r.time ? `<span class="stamp">${esc(r.time)}</span>` : ''}<span class="more" aria-hidden="true">›</span></button></div>`;
}

function meterRow(day, m) {
  const r = item(day, m.id), c = compare(m.id, day), flag = c && c.flags.length;
  return `<button class="mrow${flag ? ' flag' : ''}${r.value == null ? ' empty' : ''}" data-act="meter-edit" data-id="${m.id}">
    <span class="lbl"><span class="name">${esc(m.label)}</span><small>${c ? esc(c.text) : r.note ? '' : 'Not read yet'}</small>${r.note ? `<small class="note">${esc(r.note)}</small>` : ''}${lateRow(day, r)}
      ${flag ? c.flags.map(f => `<small class="warn">${esc(f)}</small>`).join('') : ''}</span>
    <span class="val"><b>${r.value != null ? fmtNum(r.value, Math.max(m.dec || 0, decOf(r.value))) : '—'}</b>${r.value != null && (r.time || r.readDate) ? `<small>${r.readDate ? md(r.readDate) + ' ' : ''}${esc(r.time || '')}</small>` : ''}</span></button>`;
}

/** Small 'Entered later …' line for a reading typed in after the fact. */
export const lateRow = (day, r) => { const t = r && r.value != null ? lateText(r.entered, r.later, r.readDate || day, r.time) : ''; return t ? `<small class="late">${esc(t)}</small>` : ''; };

const shortDate = day => parseYmd(day).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });

route('today', {
  tab: 'today',
  render: ({ day = ymd() }) => {
    const isToday = day === ymd(), d = dayData(day), ms = meters(), plain = items().filter(i => !i.meter);
    const cDone = plain.filter(i => d[i.id] && d[i.id].done).length, mDone = ms.filter(m => d[m.id] && d[m.id].value != null).length;
    const flags = dayFlags(day), html = `${activeRunCard()}${backupStrip()}
      <div class="day-head"><button class="icon-btn ghost" data-act="day-shift" data-n="-1" aria-label="Previous day">‹</button>
        <label class="day-title"><span class="eyebrow">${isToday ? 'Today' : day < ymd() ? 'Past day' : 'Upcoming'}</span><b>${esc(shortDate(day))}</b>
          <input type="date" value="${day}" data-change="day-pick" aria-label="Pick a date"></label>
        <button class="icon-btn ghost" data-act="day-shift" data-n="1" aria-label="Next day">›</button></div>
      ${isToday ? '' : '<button class="link-btn center-btn" data-act="day-today">Back to today</button>'}
      <div class="card summary">${ring(mDone, ms.length)}
        <div><b>${mDone} of ${ms.length} meters read</b>
        ${flags.length ? `<small class="warn">${flags.length} reading${flags.length > 1 ? 's' : ''} to check</small>` : ''}</div></div>
      <section><div class="sec-head"><h2>Meter readings</h2><span class="count">${mDone}/${ms.length}</span>
        <button class="small" data-act="meter-seq">Enter readings</button></div>
        <div class="card list">${ms.map(m => meterRow(day, m)).join('')}</div></section>
      ${paperLogCard(day)}
      ${chemTodayHtml(day)}
      <button class="link-btn center-btn" data-act="round-start">${ICON.play} Guided round</button>`;
    popId = null;
    return html;
  },
});

const today = () => cur().params.day || ymd();

act({
  'day-shift': el => go('today', { day: addDays(today(), Number(el.dataset.n)) }, { replace: true }),
  'day-today': () => go('today', { day: ymd() }, { replace: true }),
  'day-pick': el => el.value && go('today', { day: el.value }, { replace: true }),
  'chk-toggle': el => {
    const day = today(), id = el.dataset.id, r = item(day, id);
    haptic();
    popId = r.done ? null : id;
    setItem(day, id, r.done ? { done: false } : { done: true, time: r.time || (day === ymd() ? nowHM() : '') });
    render();
  },
  'chk-edit': el => itemSheet(today(), el.dataset.id),
  'meter-edit': el => meterSheet(today(), el.dataset.id),
  'meter-seq': () => sessionSheet(),
  'round-start': () => go('round', { day: today(), i: 0 }),
  'sess-now': () => { closeSheet(); go('today', { day: ymd() }, { replace: true }); go('meterpick', { day: ymd(), mode: 'now' }); },
  'sess-later': () => {
    const d = today() < ymd() ? today() : addDays(ymd(), -1);
    openSheet('Earlier readings', `<p class="muted">Readings someone else took, or ones written on paper first. Pick when they were read once — every meter in this session uses it.</p>
      <label for="pDay">Day they were read</label><input type="date" id="pDay" value="${d}" max="${ymd()}">
      ${timeField('pTime', '')}
      <p class="muted small">You can still change the time on any one meter. These readings are marked <b>Entered later</b> with today's date and time.</p>
      <div class="btn-row"><button data-act="sess-go" data-primary>Start entering ›</button><button class="secondary" data-act="meter-seq">‹ Back</button></div>`);
  },
  'sess-go': () => {
    const day = $('#pDay').value; if (!day) { toast('Pick a date'); return; }
    if (day > ymd()) { toast('That date is in the future'); return; }
    let time; try { time = readTime('pTime'); } catch (e) { return; }
    closeSheet(); go('today', { day }, { replace: true });
    go('meterpick', { day, defTime: time || '', mode: 'later' });
  },
  'report-open': () => go('report', { day: today() }),
});

/** 4.30: every meter-entry session starts by asking whose readings these are. */
function sessionSheet() {
  openSheet('Enter readings', `<p class="muted">Whose readings are these?</p>
    <button class="choice" data-act="sess-now"><b>Right now</b><small>I'm reading the meters now · ${esc(shortDate(ymd()))}, stamped with the current time</small></button>
    <button class="choice" data-act="sess-later"><b>Earlier readings</b><small>Someone else's, or from paper · pick the day and time once, marked entered later</small></button>`);
}

/* ---------- plain item sheet ---------- */
function itemSheet(day, id) {
  const it = items().find(i => i.id === id), r = item(day, id);
  openSheet(it.label, `<p class="muted">${esc(longDate(day))}</p>
    <label class="toggle"><input type="checkbox" id="isDone" ${r.done ? 'checked' : ''}> Done</label>
    ${timeField('isTime', r.time)}
    <label>Note</label><textarea id="isNote" rows="3" placeholder="Optional, e.g. Boiler off">${esc(r.note || '')}</textarea>
    <div class="btn-row"><button data-act="item-save" data-primary data-id="${id}">Save</button><button class="secondary" data-act="sheet-close">Cancel</button></div>`);
}
act({
  'item-save': el => {
    let time; try { time = readTime('isTime'); } catch (e) { return; }
    const done = $('#isDone').checked;
    setItem(today(), el.dataset.id, { done, time: time || (done && today() === ymd() ? nowHM() : ''), note: $('#isNote').value.trim() });
    closeSheet(); render(); toast('Saved');
  },
});

/* ---------- meter picker (v4.28): tap a meter to open its sheet; saving returns here ---------- */
let pickTime = '', pickMode = 'now';
route('meterpick', {
  tab: 'today',
  render: ({ day = ymd(), defTime = '', mode = 'now' }) => {
    pickTime = defTime || ''; pickMode = mode;
    const ms = meters(), done = ms.filter(m => item(day, m.id).value != null).length;
    return `${pageHead('Enter readings', `${esc(shortDate(day))} · ${done} of ${ms.length} entered`)}
      <div class="sess-banner${mode === 'later' ? ' later' : ''}">${mode === 'later'
        ? `<b>Earlier readings</b><span>Read ${esc(shortDate(day))}${defTime ? ' at ' + esc(defTime) : ''} · marked entered later</span>`
        : `<b>Right now</b><span>Each reading gets the current time</span>`}</div>
      <div class="card list mp-list">${ms.map(m => {
        const r = item(day, m.id), c = compare(m.id, day), flag = c && c.flags.length;
        const when = r.value != null ? [r.readDate && r.readDate !== day ? md(r.readDate) : '', r.time || ''].filter(Boolean).join(' ') : '';
        return `<button class="mrow mp-row${flag ? ' flag' : ''}${r.value == null ? ' empty' : ''}" data-act="mp-open" data-id="${m.id}" data-day="${day}">
          <span class="lbl"><span class="name">${flag ? '<span class="mp-bang" aria-label="Flagged">!</span> ' : ''}${esc(m.label)}</span>
            <small>${r.value != null ? `Entered${when ? ' · ' + esc(when) : ''}` : 'Not entered'}</small>${lateRow(day, r)}
            ${flag ? c.flags.map(f => `<small class="warn">${esc(f)}</small>`).join('') : ''}</span>
          <span class="val"><b>${r.value != null ? fmtNum(r.value, Math.max(m.dec || 0, decOf(r.value))) : '—'}</b></span><span class="chev">›</span></button>`; }).join('')}</div>
      <button class="secondary mp-done" data-act="mp-back">Done</button>`;
  },
});
act({
  'mp-open': el => meterSheet(el.dataset.day, el.dataset.id, false, item(el.dataset.day, el.dataset.id).value == null ? pickTime : '', { later: pickMode === 'later' }),
  'mp-back': () => back('today'),
});

/* ---------- meter sheet ---------- */
let mctx = null; // { day, id, seq, defTime, later, after, pending }

function previewSeries(id, day, val, readDate, time) {
  const ser = series(id).filter(r => r.day !== day);
  if (val !== '' && val != null && !isNaN(val)) ser.push({ day, value: Number(val), date: readDate || day, time: time || '' });
  return ser.sort((a, b) => a.day.localeCompare(b.day));
}

export function meterSheet(day, id, seq, defTime = '', { later = false, after = null } = {}) {
  mctx = { day, id, seq: !!seq, defTime, later, after, pending: null };
  const m = meterDef(id), r = item(day, id);
  const prev = series(id).filter(x => x.day < day).pop();
  const cmp = compare(id, day), flagged = cmp && cmp.flags.length > 0;
  const rd = r.readDate || day, opt = rd === day ? 'log' : rd === addDays(day, 1) ? 'next' : 'other';
  const late = r.value != null ? lateText(r.entered, r.later, r.readDate || day, r.time) : '';
  openSheet(m.label, `<div id="mForm"><p class="muted">Log day ${mdy(day)}</p>
    ${later ? '<p class="sess-note">Earlier readings session · will be marked <b>entered later</b></p>' : late ? `<p class="sess-note">${esc(late)}</p>` : ''}
    <div class="prev">Previous: ${prev ? `<b>${fmtNum(prev.value, Math.max(m.dec || 0, decOf(prev.value)))}</b> <span>${mdy(prev.date)} ${esc(prev.time)}</span>` : '<span>none</span>'}</div>
    <input id="mVal" class="big-in" inputmode="decimal" enterkeyhint="done" autocomplete="off" placeholder="Reading${m.hours ? ' (hrs)' : ''}" value="${r.value != null ? r.value : ''}" data-input="meter-preview" aria-label="${esc(m.label)} reading">
    <div id="mPrev" class="preview"></div>
    <label>Read on</label><div class="seg" role="radiogroup">
      <button type="button" data-act="rd-opt" data-v="log" class="${opt === 'log' ? 'on' : ''}">Log day ${md(day)}</button>
      <button type="button" data-act="rd-opt" data-v="next" class="${opt === 'next' ? 'on' : ''}">Next day ${md(addDays(day, 1))}</button>
      <button type="button" data-act="rd-opt" data-v="other" class="${opt === 'other' ? 'on' : ''}">Other</button></div>
    <input type="date" id="mDate" value="${rd}" ${opt === 'other' ? '' : 'hidden'} data-change="meter-preview">
    ${timeField('mTime', r.time || (r.value == null ? defTime || (day === ymd() ? nowHM() : '') : ''))}
    <label>Note</label><input id="mNote" value="${esc(r.note || '')}" placeholder="Optional, e.g. Boiler off">
    <div class="btn-row"><button data-act="meter-save" data-primary>Save</button>
      ${r.value != null || r.note ? '<button class="danger secondary" data-act="meter-clear">Clear</button>' : ''}</div>
    ${flagged ? '<button class="secondary" data-act="meter-reviewed">Checked — it\'s correct (hide the warning)</button>' : ''}</div>
    <div id="mBack" hidden></div>`);
  meterPreview();
  setTimeout(() => { const i = $('#mVal'); if (i) { i.focus(); i.select(); } }, 80);
}
function readDateNow() {
  const on = document.querySelector('.sheet .seg .on'), v = on ? on.dataset.v : 'log';
  return v === 'log' ? mctx.day : v === 'next' ? addDays(mctx.day, 1) : ($('#mDate').value || mctx.day);
}
function meterPreview() {
  if (!mctx || !$('#mPrev')) return;
  const raw = $('#mVal').value.replace(/[^0-9.]/g, ''); if (raw !== $('#mVal').value) $('#mVal').value = raw;
  if (raw === '') { $('#mPrev').innerHTML = ''; return; }
  const t = normTime($('#mTime') ? $('#mTime').value : '') || '';
  const c = compare(mctx.id, mctx.day, previewSeries(mctx.id, mctx.day, raw, readDateNow(), t));
  $('#mPrev').innerHTML = c ? `<span>${esc(c.text)}</span>${c.flags.map(f => `<small class="warn">${esc(f)}</small>`).join('')}` : '';
}
/**
 * Save button on the meter sheet: validate, then show the readback (big number, usage, any warnings, spoken aloud).
 * Nothing is stored until Confirm. Clearing a value (note only) saves straight away.
 */
function saveMeter() {
  const raw = $('#mVal').value.trim();
  let time; try { time = readTime('mTime'); } catch (e) { return false; }
  if (raw !== '' && isNaN(Number(raw))) { toast('Enter a number'); return false; }
  const readDate = readDateNow(), val = raw === '' ? null : Number(raw), note = $('#mNote').value.trim();
  mctx.pending = { val, raw, readDate, time, note };
  if (val == null) return commitMeter();
  const m = meterDef(mctx.id), ser = previewSeries(mctx.id, mctx.day, val, readDate, time), c = compare(mctx.id, mctx.day, ser);
  // Catch bad read dates/times now, not weeks later: check this reading and the one after it.
  const nxt = ser.find(r => r.day > mctx.day);
  const probs = [...(c ? c.flags : []),
    ...(nxt ? (compare(mctx.id, nxt.day, ser) || { flags: [] }).flags.filter(f => !/^Read date/.test(f)).map(f => `Next reading (log ${md(nxt.day)}): ${f}`) : [])];
  const unit = m.hours ? 'hrs' : m.count || '';
  $('#mBack').innerHTML = `<div class="rb"><span class="eyebrow">Check the reading</span>
      <div class="rb-num">${fmtNum(val, Math.max(m.dec || 0, decOf(raw)))}${unit ? `<small>${esc(unit)}</small>` : ''}</div>
      <p class="rb-used">${c ? esc(c.text) : ''}</p>
      ${probs.map(f => `<p class="warn rb-warn">${esc(f)}</p>`).join('')}
      <p class="muted small">Read ${md(readDate)}${time ? ' ' + esc(time) : ''} · log day ${md(mctx.day)}${mctx.later ? ' · marked entered later' : ''}</p>
      <div class="btn-row"><button data-act="meter-confirm" data-primary class="${probs.length ? 'warn-btn' : ''}">${probs.length ? 'Save anyway' : '✓ Confirm'}</button><button class="secondary" data-act="meter-fix">Fix</button></div>
      ${readAloud.on() ? '<button class="link-btn center-btn" data-act="meter-say">🔊 Say it again</button>' : ''}</div>`;
  $('#mForm').hidden = true; $('#mBack').hidden = false;
  $('#mForm [data-primary]').removeAttribute('data-primary');
  $('#mBack [data-primary]').focus();
  readAloud.number(raw);
  return false;
}
/** Store the pending reading, then go on (next round step, or back to the list). */
function commitMeter() {
  const { day, id, pending: p, after } = mctx;
  // Editing a reading clears an earlier "checked" mark so the new value is checked again.
  setItem(day, id, { value: p.val, readDate: p.val != null && p.readDate !== day ? p.readDate : null, time: p.time, note: p.note, done: p.val != null || !!p.note, reviewed: null,
    entered: p.val != null ? Date.now() : null, later: p.val != null && mctx.later ? true : null });
  readAloud.stop(); haptic();
  if (after) { closeSheet(true); after(); toast('Reading saved'); return true; }
  closeSheet(); render(); toast('Reading saved');
  return true;
}
act({
  'meter-preview': meterPreview,
  'rd-opt': el => {
    document.querySelectorAll('.sheet .seg button').forEach(b => b.classList.toggle('on', b === el));
    $('#mDate').hidden = el.dataset.v !== 'other'; meterPreview();
  },
  'meter-save': () => saveMeter(),
  'meter-confirm': () => commitMeter(),
  'meter-fix': () => { readAloud.stop(); $('#mBack').hidden = true; $('#mForm').hidden = false; $('#mForm [data-act="meter-save"]').setAttribute('data-primary', ''); const i = $('#mVal'); i.focus(); i.select(); },
  'meter-say': () => mctx && mctx.pending && readAloud.number(mctx.pending.raw),
  'meter-reviewed': () => { setItem(mctx.day, mctx.id, { reviewed: true }); closeSheet(); render(); toast('Marked as checked'); },
  'meter-clear': () => {
    if (!confirm('Clear this reading?')) return;
    setItem(mctx.day, mctx.id, { value: null, readDate: null, time: null, note: null, done: null, reviewed: null });
    closeSheet(); render();
  },
});
document.addEventListener('input', e => { if (e.target && e.target.id === 'mTime') meterPreview(); });

/* ---------- guided round ---------- */
function steps() {
  const out = []; let metersAdded = false;
  for (const it of items()) {
    if (it.meter) { if (!metersAdded) { meters().forEach(m => out.push(m)); metersAdded = true; } }
    else out.push(it);
  }
  return out;
}
route('round', {
  tab: 'today',
  render: ({ day, i }) => {
    const st = steps();
    if (i >= st.length) {
      const d = dayData(day);
      const missed = st.filter(it => it.meter ? !(d[it.id] && d[it.id].value != null) : !(d[it.id] && d[it.id].done));
      const flags = dayFlags(day);
      return `<div class="round"><h1>Round summary</h1><p class="muted">${esc(longDate(day))}</p>
        ${missed.length ? `<div class="card"><h3>Not done (${missed.length})</h3>${missed.map(m => `<button class="row" data-act="round-go" data-i="${st.indexOf(m)}">${esc(m.label)} ›</button>`).join('')}</div>` : '<div class="card ok-card"><h3>✓ Everything done</h3></div>'}
        ${flags.length ? `<div class="card"><h3>Needs a look</h3>${flags.map(f => `<p class="warn">${esc(f.label)}: ${esc(f.text)}</p>`).join('')}</div>` : ''}
        <div class="btn-row"><button data-act="round-finish">Finish</button><button class="secondary" data-act="report-open-day" data-day="${day}">Daily report</button></div></div>`;
    }
    const it = st[i], r = item(day, it.id), c = it.meter ? compare(it.id, day) : null;
    const prev = it.meter ? series(it.id).filter(x => x.day < day).pop() : null;
    return `<div class="round"><div class="round-top"><button class="icon-btn" data-act="round-exit" aria-label="Exit round">✕</button><span>Step ${i + 1} of ${st.length}</span>
        <div class="bar"><i style="width:${Math.round(i / st.length * 100)}%"></i></div></div>
      <h1>${esc(it.label)}</h1>
      ${it.meter ? `<div class="prev">Previous: ${prev ? `<b>${fmtNum(prev.value, Math.max(it.dec || 0, decOf(prev.value)))}</b> <span>${mdy(prev.date)} ${esc(prev.time)}</span>` : 'none'}</div>
        <div class="round-val">${r.value != null ? `<b>${fmtNum(r.value, Math.max(it.dec || 0, decOf(r.value)))}</b>${c ? `<small>${esc(c.text)}</small>${c.flags.map(f => `<small class="warn">${esc(f)}</small>`).join('')}` : ''}` : '<span class="muted">Not read yet</span>'}</div>
        <button class="big" data-act="round-meter" data-id="${it.id}">${r.value != null ? 'Change reading' : 'Enter reading'}</button>`
      : `<button class="big${r.done ? ' done' : ''}" data-act="round-check" data-id="${it.id}">${r.done ? `✓ Done ${esc(r.time || '')}` : 'Mark done'}</button>
        <button class="secondary" data-act="chk-edit-round" data-id="${it.id}">Add note / time</button>${r.note ? `<p class="note">${esc(r.note)}</p>` : ''}`}
      <div class="btn-row round-nav"><button class="secondary" data-act="round-go" data-i="${Math.max(0, i - 1)}" ${i ? '' : 'disabled'}>‹ Back</button><button data-act="round-go" data-i="${i + 1}">${i === st.length - 1 ? 'Summary' : 'Next ›'}</button></div></div>`;
  },
});
act({
  'round-go': el => go('round', { day: cur().params.day, i: Number(el.dataset.i) }, { replace: true }),
  'round-exit': () => go('today', { day: cur().params.day }, { replace: true }),
  'round-finish': () => { go('today', { day: cur().params.day }, { replace: true }); toast('Round finished'); },
  'round-check': el => {
    const { day, i } = cur().params, r = item(day, el.dataset.id);
    haptic();
    if (r.done) { setItem(day, el.dataset.id, { done: false }); render(); return; }
    setItem(day, el.dataset.id, { done: true, time: r.time || (day === ymd() ? nowHM() : '') });
    go('round', { day, i: i + 1 }, { replace: true });
  },
  'chk-edit-round': el => { itemSheet(cur().params.day, el.dataset.id); },
  'round-meter': el => { roundMeter(cur().params.day, el.dataset.id); },
  'report-open-day': el => go('report', { day: el.dataset.day }),
});
function roundMeter(day, id) {
  const { i } = cur().params;
  meterSheet(day, id, false, '', { after: () => go('round', { day, i: i + 1 }, { replace: true }) });
  document.querySelector('.sheet [data-act="meter-save"]').textContent = 'Save & next ›';
}
