// Today: the daily checklist, meter readings (one-at-a-time entry with checks) and the guided round.
import { S, update, unsavedChanges, getMeta } from './store.js';
import { meters, items, series, compare, meterDef, dayFlags } from './meters.js';
import { route, act, go, render, cur } from './ui.js';
import { $, esc, ymd, addDays, mdy, md, longDate, nowHM, normTime, fmtNum, openSheet, closeSheet, toast, haptic, decOf } from './util.js';
import { activeRunCard } from './procs.js';
import { timeField, readTime } from './fields.js';

const dayData = day => (S().days[day] || {}).items || {};
const item = (day, id) => dayData(day)[id] || {};

function setItem(day, id, patch) {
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

function backupBanner() {
  const m = getMeta();
  const hasData = Object.keys(S().days).length > 0;
  if (!hasData || !unsavedChanges()) return '';
  const since = m.lastBackupAt ? Math.floor((Date.now() - m.lastBackupAt) / 864e5) : null;
  const urgent = since == null || since >= 3;
  if (!urgent && since < 1) return '';
  return `<div class="banner${urgent ? ' urgent' : ''}"><div><b>${since == null ? 'No backup saved yet' : `Last backup ${since} day${since === 1 ? '' : 's'} ago`}</b>
    <small>Your log lives only on this phone. Save a backup file to iCloud Drive or Files.</small></div>
    <button data-act="backup-save">Save backup</button></div>`;
}

function plainRow(day, it, n) {
  const r = item(day, it.id);
  return `<div class="row chk${r.done ? ' done' : ''}">
    <button class="check" data-act="chk-toggle" data-id="${it.id}" aria-pressed="${!!r.done}" aria-label="${esc(it.label)}">${r.done ? '✓' : ''}</button>
    <button class="row-main" data-act="chk-edit" data-id="${it.id}"><span class="n">${n}.</span><span class="lbl">${esc(it.label)}${r.note ? `<small class="note">${esc(r.note)}</small>` : ''}</span>
    <span class="time">${r.time ? esc(r.time) : r.done ? '' : '<i>--:--</i>'}</span></button></div>`;
}

function meterRows(day) {
  const ms = meters();
  const doneN = ms.filter(m => item(day, m.id).value != null).length;
  return `<div class="meter-block"><div class="mb-head"><b>Meter readings</b><span class="pill${doneN === ms.length ? ' ok' : ''}">${doneN}/${ms.length}</span>
      ${doneN < ms.length ? `<button class="small" data-act="meter-seq">Enter readings ›</button>` : ''}</div>
    ${ms.map(m => {
      const r = item(day, m.id), c = compare(m.id, day);
      return `<button class="row meter${c && c.flags.length ? ' flag' : ''}" data-act="meter-edit" data-id="${m.id}">
        <span class="lbl">${esc(m.label)}${c ? `<small>${esc(c.text)}</small>` : r.note ? '' : '<small class="muted">Not read</small>'}${r.note ? `<small class="note">${esc(r.note)}</small>` : ''}
        ${c && c.flags.length ? c.flags.map(f => `<small class="warn">! ${esc(f)}</small>`).join('') : ''}</span>
        <span class="val">${r.value != null ? fmtNum(r.value, Math.max(m.dec || 0, decOf(r.value))) : '—'}${r.value != null && (r.time || r.readDate) ? `<small>${r.readDate ? md(r.readDate) + ' ' : ''}${esc(r.time || '')}</small>` : ''}</span></button>`;
    }).join('')}</div>`;
}

route('today', {
  tab: 'today',
  render: ({ day = ymd() }) => {
    const p = progress(day), isToday = day === ymd();
    let n = 0, metersShown = false;
    const rows = items().map(it => {
      if (it.meter) { if (metersShown) return ''; metersShown = true; n++; return meterRows(day); }
      return plainRow(day, it, ++n);
    }).join('');
    const flags = dayFlags(day);
    return `${backupBanner()}${activeRunCard()}
      <div class="date-nav"><button class="icon-btn" data-act="day-shift" data-n="-1" aria-label="Previous day">‹</button>
        <label class="date-lbl"><b>${isToday ? 'Today' : esc(longDate(day).split(',')[0])}</b><span>${mdy(day)}</span>
          <input type="date" value="${day}" data-change="day-pick" aria-label="Pick a date"></label>
        <button class="icon-btn" data-act="day-shift" data-n="1" aria-label="Next day">›</button>
        ${isToday ? '' : '<button class="small secondary" data-act="day-today">Today</button>'}</div>
      <div class="card"><div class="card-head"><h2>Daily checklist</h2><span class="pill${p.done === p.total ? ' ok' : ''}">${p.done}/${p.total}</span></div>
        <div class="bar"><i style="width:${Math.round(p.done / Math.max(1, p.total) * 100)}%"></i></div>
        ${flags.length ? `<p class="warn-box">! ${flags.length} reading${flags.length > 1 ? 's' : ''} need${flags.length > 1 ? '' : 's'} a look (shown below)</p>` : ''}
        ${rows}</div>
      <div class="btn-row"><button data-act="round-start">▶ Guided round</button><button class="secondary" data-act="report-open">Daily report</button></div>`;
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
    setItem(day, id, r.done ? { done: false } : { done: true, time: r.time || (day === ymd() ? nowHM() : '') });
    render();
  },
  'chk-edit': el => itemSheet(today(), el.dataset.id),
  'meter-edit': el => meterSheet(today(), el.dataset.id),
  'meter-seq': () => { const day = today(), first = meters().find(m => item(day, m.id).value == null); if (first) meterSheet(day, first.id, true); },
  'round-start': () => go('round', { day: today(), i: 0 }),
  'report-open': () => go('report', { day: today() }),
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

/* ---------- meter sheet ---------- */
let mctx = null; // { day, id, seq }

function previewSeries(id, day, val, readDate, time) {
  const ser = series(id).filter(r => r.day !== day);
  if (val !== '' && val != null && !isNaN(val)) ser.push({ day, value: Number(val), date: readDate || day, time: time || '' });
  return ser.sort((a, b) => a.day.localeCompare(b.day));
}

export function meterSheet(day, id, seq) {
  mctx = { day, id, seq: !!seq };
  const m = meterDef(id), r = item(day, id), ms = meters(), idx = ms.findIndex(x => x.id === id);
  const prev = series(id).filter(x => x.day < day).pop();
  const cmp = compare(id, day), flagged = cmp && cmp.flags.length > 0;
  const rd = r.readDate || day, opt = rd === day ? 'log' : rd === addDays(day, 1) ? 'next' : 'other';
  openSheet(m.label, `<p class="muted">${seq ? `Meter ${idx + 1} of ${ms.length} · ` : ''}Log day ${mdy(day)}</p>
    <div class="prev">Previous: ${prev ? `<b>${fmtNum(prev.value, Math.max(m.dec || 0, decOf(prev.value)))}</b> <span>${mdy(prev.date)} ${esc(prev.time)}</span>` : '<span>none</span>'}</div>
    <input id="mVal" class="big-in" inputmode="decimal" enterkeyhint="${seq ? 'next' : 'done'}" autocomplete="off" placeholder="Reading${m.hours ? ' (hrs)' : ''}" value="${r.value != null ? r.value : ''}" data-input="meter-preview" aria-label="${esc(m.label)} reading">
    <div id="mPrev" class="preview"></div>
    <label>Read on</label><div class="seg" role="radiogroup">
      <button type="button" data-act="rd-opt" data-v="log" class="${opt === 'log' ? 'on' : ''}">Log day ${md(day)}</button>
      <button type="button" data-act="rd-opt" data-v="next" class="${opt === 'next' ? 'on' : ''}">Next day ${md(addDays(day, 1))}</button>
      <button type="button" data-act="rd-opt" data-v="other" class="${opt === 'other' ? 'on' : ''}">Other</button></div>
    <input type="date" id="mDate" value="${rd}" ${opt === 'other' ? '' : 'hidden'} data-change="meter-preview">
    ${timeField('mTime', r.time || (r.value == null && day === ymd() ? nowHM() : ''))}
    <label>Note</label><input id="mNote" value="${esc(r.note || '')}" placeholder="Optional, e.g. Boiler off">
    <div class="btn-row">${seq && idx < ms.length - 1 ? '<button data-act="meter-save" data-next="1" data-primary>Save & next ›</button>' : '<button data-act="meter-save" data-primary>Save</button>'}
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
  $('#mPrev').innerHTML = c ? `<span>${esc(c.text)}</span>${c.flags.map(f => `<small class="warn">! ${esc(f)}</small>`).join('')}` : '';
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
  }
  const { day, id, seq } = mctx, note = $('#mNote').value.trim();
  // Editing a reading clears an earlier "checked" mark so the new value is checked again.
  setItem(day, id, { value: val, readDate: val != null && readDate !== day ? readDate : null, time, note, done: val != null || !!note, reviewed: null });
  haptic();
  const ms = meters(), i = ms.findIndex(x => x.id === id);
  if (next && ms[i + 1]) { render(); meterSheet(day, ms[i + 1].id, seq); return true; }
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
        ${flags.length ? `<div class="card"><h3>Needs a look</h3>${flags.map(f => `<p class="warn">! ${esc(f.label)}: ${esc(f.text)}</p>`).join('')}</div>` : ''}
        <div class="btn-row"><button data-act="round-finish">Finish</button><button class="secondary" data-act="report-open-day" data-day="${day}">Daily report</button></div></div>`;
    }
    const it = st[i], r = item(day, it.id), c = it.meter ? compare(it.id, day) : null;
    const prev = it.meter ? series(it.id).filter(x => x.day < day).pop() : null;
    return `<div class="round"><div class="round-top"><button class="icon-btn" data-act="round-exit" aria-label="Exit round">✕</button><span>Step ${i + 1} of ${st.length}</span>
        <div class="bar"><i style="width:${Math.round(i / st.length * 100)}%"></i></div></div>
      <h1>${esc(it.label)}</h1>
      ${it.meter ? `<div class="prev">Previous: ${prev ? `<b>${fmtNum(prev.value, Math.max(it.dec || 0, decOf(prev.value)))}</b> <span>${mdy(prev.date)} ${esc(prev.time)}</span>` : 'none'}</div>
        <div class="round-val">${r.value != null ? `<b>${fmtNum(r.value, Math.max(it.dec || 0, decOf(r.value)))}</b>${c ? `<small>${esc(c.text)}</small>${c.flags.map(f => `<small class="warn">! ${esc(f)}</small>`).join('')}` : ''}` : '<span class="muted">Not read yet</span>'}</div>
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
