// Today: the daily checklist, meter readings (one-at-a-time entry with checks) and the guided round.
import { S, update, unsavedChanges, getMeta } from './store.js';
import { meters, items, series, compare, meterDef, dayFlags } from './meters.js';
import { route, act, go, render, cur, back, pageHead } from './ui.js';
import { $, esc, ymd, addDays, parseYmd, mdy, md, longDate, nowHM, normTime, fmtNum, openSheet, closeSheet, toast, haptic, decOf } from './util.js';
import { activeRunCard } from './procs.js';
import { timeField, readTime } from './fields.js';
import { chemTodayHtml } from './chem.js';
import { paperLogCard } from './week.js';
import { shareCanvas, SHARE } from './exports.js';
import { meterCards, defaultFrom } from './cards.js';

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
    <span class="lbl"><span class="name">${esc(m.label)}</span><small>${c ? esc(c.text) : r.note ? '' : 'Not read yet'}</small>${r.note ? `<small class="note">${esc(r.note)}</small>` : ''}
      ${flag ? c.flags.map(f => `<small class="warn">${esc(f)}</small>`).join('') : ''}</span>
    <span class="val"><b>${r.value != null ? fmtNum(r.value, Math.max(m.dec || 0, decOf(r.value))) : '—'}</b>${r.value != null && (r.time || r.readDate) ? `<small>${r.readDate ? md(r.readDate) + ' ' : ''}${esc(r.time || '')}</small>` : ''}</span></button>`;
}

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
        ${mDone < ms.length ? '<button class="small" data-act="meter-seq">Enter readings</button>' : ''}</div>
        <div class="card list">${ms.map(m => meterRow(day, m)).join('')}</div></section>
      ${paperLogCard(day)}
      ${chemTodayHtml(day)}
      <div class="btn-row share-row"><button data-act="today-png">${SHARE} Share meter PNG</button><button class="secondary" data-act="report-open">${ICON.doc} Report</button></div>
      <button class="link-btn center-btn" data-act="round-start">${ICON.play} Guided round</button>
      <button class="link-btn center-btn" data-act="past-open">${ICON.doc} Enter readings for a past day</button>`;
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
  'meter-seq': () => go('meterpick', { day: today() }),
  'round-start': () => go('round', { day: today(), i: 0 }),
  'past-open': () => {
    const d = today() < ymd() ? today() : addDays(ymd(), -1);
    openSheet('Enter a past day', `<p class="muted">For readings someone else took, or ones you wrote on paper first.</p>
      <label for="pDay">Log day</label><input type="date" id="pDay" value="${d}" max="${ymd()}">
      ${timeField('pTime', '')}
      <p class="muted small">The time they were read. It fills in for every meter, and you can change it on any one.</p>
      <div class="btn-row"><button data-act="past-go" data-primary>Start entering ›</button></div>`);
  },
  'past-go': () => {
    const day = $('#pDay').value; if (!day) { toast('Pick a date'); return; }
    if (day > ymd()) { toast('That date is in the future'); return; }
    let time; try { time = readTime('pTime'); } catch (e) { return; }
    closeSheet(); go('today', { day }, { replace: true });
    go('meterpick', { day, defTime: time || '' });
  },
  'report-open': () => go('report', { day: today() }),
  'today-png': async el => { el.disabled = true; const d = today(); await shareCanvas(meterCards(defaultFrom(d), d)); el.disabled = false; },
});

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
let pickTime = '';
route('meterpick', {
  tab: 'today',
  render: ({ day = ymd(), defTime = '' }) => {
    pickTime = defTime || '';
    const ms = meters(), done = ms.filter(m => item(day, m.id).value != null).length;
    return `${pageHead('Enter readings', `${esc(shortDate(day))} · ${done} of ${ms.length} entered`)}
      <div class="card list mp-list">${ms.map(m => {
        const r = item(day, m.id), c = compare(m.id, day), flag = c && c.flags.length;
        const when = r.value != null ? [r.readDate && r.readDate !== day ? md(r.readDate) : '', r.time || ''].filter(Boolean).join(' ') : '';
        return `<button class="mrow mp-row${flag ? ' flag' : ''}${r.value == null ? ' empty' : ''}" data-act="mp-open" data-id="${m.id}" data-day="${day}">
          <span class="lbl"><span class="name">${flag ? '<span class="mp-bang" aria-label="Flagged">!</span> ' : ''}${esc(m.label)}</span>
            <small>${r.value != null ? `Entered${when ? ' · ' + esc(when) : ''}` : 'Not entered'}</small>
            ${flag ? c.flags.map(f => `<small class="warn">${esc(f)}</small>`).join('') : ''}</span>
          <span class="val"><b>${r.value != null ? fmtNum(r.value, Math.max(m.dec || 0, decOf(r.value))) : '—'}</b></span><span class="chev">›</span></button>`; }).join('')}</div>
      <button class="secondary mp-done" data-act="mp-back">Done</button>`;
  },
});
act({
  'mp-open': el => meterSheet(el.dataset.day, el.dataset.id, false, item(el.dataset.day, el.dataset.id).value == null ? pickTime : ''),
  'mp-back': () => back('today'),
});

/* ---------- meter sheet ---------- */
let mctx = null; // { day, id, seq }

function previewSeries(id, day, val, readDate, time) {
  const ser = series(id).filter(r => r.day !== day);
  if (val !== '' && val != null && !isNaN(val)) ser.push({ day, value: Number(val), date: readDate || day, time: time || '' });
  return ser.sort((a, b) => a.day.localeCompare(b.day));
}

export function meterSheet(day, id, seq, defTime = '') {
  mctx = { day, id, seq: !!seq, defTime };
  const m = meterDef(id), r = item(day, id);
  const prev = series(id).filter(x => x.day < day).pop();
  const cmp = compare(id, day), flagged = cmp && cmp.flags.length > 0;
  const rd = r.readDate || day, opt = rd === day ? 'log' : rd === addDays(day, 1) ? 'next' : 'other';
  openSheet(m.label, `<p class="muted">Log day ${mdy(day)}</p>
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
    ${flagged ? '<button class="secondary" data-act="meter-reviewed">Checked — it\'s correct (hide the warning)</button>' : ''}`);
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
/** Save the open meter sheet. Returns true when saved. `next` opens the following meter. */
function saveMeter(next) {
  const raw = $('#mVal').value.trim();
  let time; try { time = readTime('mTime'); } catch (e) { return false; }
  if (raw !== '' && isNaN(Number(raw))) { toast('Enter a number'); return false; }
  const readDate = readDateNow(), val = raw === '' ? null : Number(raw);
  if (val != null) {
    const c = compare(mctx.id, mctx.day, previewSeries(mctx.id, mctx.day, val, readDate, time));
    if (c && c.diff != null && c.diff < 0 && !confirm(`${fmtNum(val)} is lower than the previous reading (${fmtNum(c.prev.value)}). Save anyway?`)) return false;
    // Catch bad read dates/times now, not weeks later: check this reading and the one after it.
    const ser = previewSeries(mctx.id, mctx.day, val, readDate, time), nxt = ser.find(r => r.day > mctx.day);
    const probs = [...(c ? c.flags.filter(f => !/^Lower than/.test(f)) : []),
      ...(nxt ? (compare(mctx.id, nxt.day, ser) || { flags: [] }).flags.filter(f => !/^Read date/.test(f)).map(f => `Next reading (log ${md(nxt.day)}): ${f}`) : [])];
    if (probs.length && !confirm(`Check the read date and time:\n\n• ${probs.join('\n• ')}\n\nSave anyway?`)) return false;
  }
  const { day, id, seq } = mctx, note = $('#mNote').value.trim();
  // Editing a reading clears an earlier "checked" mark so the new value is checked again.
  setItem(day, id, { value: val, readDate: val != null && readDate !== day ? readDate : null, time, note, done: val != null || !!note, reviewed: null });
  haptic();
  closeSheet(); render(); toast('Reading saved');
  return true;
}
act({
  'meter-preview': meterPreview,
  'rd-opt': el => {
    document.querySelectorAll('.sheet .seg button').forEach(b => b.classList.toggle('on', b === el));
    $('#mDate').hidden = el.dataset.v !== 'other'; meterPreview();
  },
  'meter-save': el => saveMeter(!!el.dataset.next),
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
  meterSheet(day, id, false);
  const btn = document.querySelector('.sheet [data-act="meter-save"]');
  btn.dataset.act = 'round-meter-save'; btn.textContent = 'Save & next ›';
}
act({
  'round-meter-save': () => {
    const { day, i } = cur().params;
    if (saveMeter(false)) go('round', { day, i: i + 1 }, { replace: true });
  },
});
