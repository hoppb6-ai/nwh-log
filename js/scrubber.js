// Scrubber cleanings counted in scrubber run hours, not calendar days, so boiler downtime doesn't use up the interval.
// Fan: every 168 run hrs (a week of running). Eliminators: every 504 run hrs (about three weeks). Both editable.
import { S, update } from './store.js';
import { act, render } from './ui.js';
import { $, esc, uid, ymd, md, nowHM, fmtNum, round2, stampMs, openSheet, closeSheet, toast } from './util.js';
import { timeField, readTime } from './fields.js';
import { series, meterDef } from './meters.js';

export const DEFAULT_TASKS = [
  { id: 'fan', name: 'Clean scrubber fan', every: 168 },
  { id: 'elim', name: 'Clean eliminators', every: 504 },
];
const METER = 'scrubhrs';
const tasks = () => S().settings.scrubTasks || DEFAULT_TASKS;
const logOf = id => (S().scrubClean || []).filter(r => r.task === id).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
const hrsSeries = () => series(METER);
const latestHrs = () => { const s = hrsSeries(); return s.length ? s[s.length - 1] : null; };

/** Scrubber run hours per calendar day over the last ~7 days of reads (for "about N days"). */
function runRate() {
  const s = hrsSeries().filter(r => r.time); if (s.length < 2) return null;
  const b = s[s.length - 1], tb = stampMs(b.date, b.time), a = s.find(r => (tb - stampMs(r.date, r.time)) / 864e5 <= 7.5) || s[s.length - 2];
  const days = (tb - stampMs(a.date, a.time)) / 864e5;
  return days >= 0.5 && b.value >= a.value ? (b.value - a.value) / days : null;
}

/** Status for a task: { last, since (run hrs), left, pct, avg (run hrs between cleanings), n } */
export function taskStatus(t) {
  const L = logOf(t.id), last = L[L.length - 1] || null, cur = latestHrs();
  const since = last && cur && last.hrs != null ? round2(cur.value - last.hrs) : null;
  const gaps = []; for (let i = 1; i < L.length; i++) if (L[i].hrs != null && L[i - 1].hrs != null) gaps.push(L[i].hrs - L[i - 1].hrs);
  return { last, since, left: since != null ? round2(t.every - since) : null, pct: since != null ? Math.min(100, since / t.every * 100) : 0,
    avg: gaps.length ? gaps.reduce((x, y) => x + y, 0) / gaps.length : null, n: gaps.length };
}

export function scrubCard() {
  if (!meterDef(METER)) return '';
  const rate = runRate();
  return `<div class="card">${tasks().map(t => { const st = taskStatus(t), over = st.left != null && st.left <= 0, soon = st.left != null && !over && st.left <= t.every * 0.15;
    const days = st.left != null && st.left > 0 && rate ? st.left / rate : null;
    return `<button class="scrub-row" data-act="scrub-log" data-id="${t.id}"><span class="lbl"><b>${esc(t.name)}</b>
      <small>${st.since == null ? (st.last ? 'Needs a scrubber hour reading' : 'Not logged yet — tap when you clean it')
        : over ? `<span class="bad-t">Due — ${fmtNum(-st.left, 0)} run hrs over</span>`
        : `${fmtNum(st.since, 0)} of ${t.every} run hrs · ${fmtNum(st.left, 0)} to go${days != null ? ` (≈ ${fmtNum(days, 1)} days at current running)` : ''}`}</small>
      ${st.last ? `<small>Last ${md(st.last.date)} ${esc(st.last.time)}${st.avg != null ? ` · avg ${fmtNum(st.avg, 0)} run hrs between (${st.n})` : ''}</small>` : ''}
      <span class="bar"><i class="${over ? 'bad' : soon ? 'amb' : ''}" style="width:${st.pct.toFixed(1)}%"></i></span></span><span class="chev">›</span></button>`; }).join('')}
    <p class="muted small">Counted in scrubber run hours from the hour meter, so days the boiler is down don't count.</p></div>`;
}

let task = null;
function scrubSheet(id) {
  task = tasks().find(t => t.id === id); const cur = latestHrs(), st = taskStatus(task), L = logOf(id).slice(-8).reverse();
  openSheet(task.name, `<p class="muted">Log a cleaning. The interval restarts from the scrubber hour meter reading below.</p>
    <label for="scHrs">Scrubber hour meter at cleaning</label><input id="scHrs" class="big-in" inputmode="decimal" autocomplete="off" value="${cur ? cur.value : ''}" placeholder="hrs">
    <small class="muted">${cur ? `Filled in from the last reading (${md(cur.day)} ${esc(cur.time)}). Change it if you read the meter at the cleaning.` : 'No scrubber hour readings yet.'}</small>
    ${timeField('scTime', nowHM())}<label>Note</label><input id="scNote" placeholder="Optional">
    <div class="btn-row"><button data-act="scrub-save" data-primary>Log cleaning</button></div>
    <details class="card details"><summary>Interval</summary><label>Every (scrubber run hrs)<input inputmode="numeric" value="${task.every}" data-change="scrub-every"></label>
      <p class="muted small">168 = a week of running, 504 = three weeks.</p></details>
    ${L.length ? `<details class="card details"><summary>History</summary>${L.map(r => `<div class="hist"><span>${md(r.date)} ${esc(r.time)}</span><span>${r.hrs != null ? `${fmtNum(r.hrs, 1)} hrs` : '—'}${r.note ? ` · ${esc(r.note)}` : ''}</span></div>`).join('')}</details>` : ''}`);
}

act({
  'scrub-log': el => scrubSheet(el.dataset.id),
  'scrub-save': () => {
    const v = $('#scHrs').value.trim(), hrs = v === '' ? null : Number(v);
    if (hrs != null && (isNaN(hrs) || hrs < 0)) { toast('Check the hour meter number'); return; }
    let t; try { t = readTime('scTime'); } catch (e) { return; }
    const last = taskStatus(task).last;
    if (hrs != null && last && last.hrs != null && hrs < last.hrs && !confirm(`${fmtNum(hrs, 1)} is lower than at the last cleaning (${fmtNum(last.hrs, 1)}). Save anyway?`)) return;
    update(s => { s.scrubClean = s.scrubClean || []; s.scrubClean.push({ id: uid('sc'), task: task.id, date: ymd(), time: t, hrs, note: $('#scNote').value.trim() }); });
    closeSheet(); render(); toast(`${task.name} logged`);
  },
  'scrub-every': el => {
    const n = Math.round(Number(el.value)); if (!n || n < 1) { toast('Enter run hours'); return; }
    update(s => { s.settings.scrubTasks = tasks().map(t => t.id === task.id ? { ...t, every: n } : t); }); task = tasks().find(t => t.id === task.id); render();
  },
});
