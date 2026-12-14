// Weekly start / end / used for every meter, like the bottom of the paper weekly log: Monday to Monday.
// Start = the week-start day's reading (or the first one after it), End = the next week-start day's reading,
// or the latest so far while the week is still running. On the week-start day itself it shows the week that just closed.
import { S } from './store.js';
import { esc, md, addDays, parseYmd, fmtNum, decOf, round2 } from './util.js';
import { meters, series, vol } from './meters.js';

export function weekStartOf(day) {
  const ws = S().settings.weekStart ?? 1, d = parseYmd(day);
  return addDays(day, -((d.getDay() - ws + 7) % 7));
}

/** The week shown for `day`: { from, to } where `to` is the next week-start day. */
export function weekFor(day) {
  let from = weekStartOf(day); if (from === day) from = addDays(from, -7); // week-start day closes the previous week
  return { from, to: addDays(from, 7) };
}

export function weekRows(day) {
  const { from, to } = weekFor(day);
  return meters().map(m => {
    const s = series(m.id).filter(r => r.day >= from && r.day <= to);
    const a = s[0] || null, b = s.length > 1 ? s[s.length - 1] : null;
    return { m, start: a, end: b, used: a && b ? round2(b.value - a.value) : null };
  });
}

export function weekCard(day) {
  const { from, to } = weekFor(day), rows = weekRows(day);
  if (!rows.some(r => r.start)) return '';
  const closed = rows.some(r => r.end && r.end.day === to);
  const n = (m, v) => fmtNum(v, Math.max(m.dec || 0, decOf(v)));
  return `<section><div class="sec-head"><h2>${closed ? 'Week' : 'This week'}</h2><span class="count">${md(from)} – ${md(to)}${closed ? '' : ' · so far'}</span></div>
    <div class="card"><table class="tbl week"><thead><tr><th>Meter</th><th class="r">Start</th><th class="r">End</th><th class="r">Used</th></tr></thead><tbody>
    ${rows.map(({ m, start, end, used }) => `<tr><td>${esc(m.label.replace(/ meter( reading)?$/i, '').replace(/ Gas Meter$/, ' gas'))}</td>
      <td class="r">${start ? `${n(m, start.value)}<small>${md(start.day)}</small>` : '—'}</td>
      <td class="r">${end ? `${n(m, end.value)}<small>${md(end.day)}</small>` : '—'}</td>
      <td class="r">${used != null ? `<b>${fmtNum(used, m.hours ? 1 : 0)}</b>${m.hours ? '<small>hrs</small>' : m.per ? `<small>${esc(vol(m, used))}</small>` : ''}` : '—'}</td></tr>`).join('')}
    </tbody></table><p class="muted small">Monday to Monday, like the paper weekly log. Until next Monday's reading is in, End is the latest reading so far.</p></div>
    ${paperCard(rows, n, from, to, weekStartOf(day))}</section>`;
}

/** Just the paper log lines for the week of `day` (the weekly start/end table is left to the exports). */
export function paperLogCard(day) {
  const { from, to } = weekFor(day), rows = weekRows(day);
  if (!rows.some(r => r.start)) return '';
  const n = (m, v) => fmtNum(v, Math.max(m.dec || 0, decOf(v)));
  return paperCard(rows, n, from, to, weekStartOf(day));
}

/** The bottom lines of the two paper weekly logs, filled in from the same numbers.
 *  Water Meter Reading is the reading on the Monday of the shown day's week (log day), not a start/end pair.
 *  On a Monday that's today's reading, for the new sheet, while gas/dust/hours still close out last week's sheet. */
const SHEETS = [
  { name: 'Boiler #1 Log', lines: [['Gas Usage', 'gas'], ['Dust Usage', 'daybin'], ['Operation Hours', 'b1hrs'], ['Water Meter Reading', 'water', 'mon']] },
  { name: 'Boiler #2 Log', lines: [['Gas Usage', 'b2gas'], ['Water Meter Reading', 'water', 'mon']] },
];
function paperCard(rows, n, from, to, mon) {
  const by = Object.fromEntries(rows.map(r => [r.m.id, r]));
  // End numbers only show once the week is finished (next Monday's reading is in), so nothing half-done gets copied.
  const done = r => r && r.end && r.end.day === to;
  // Water: the reading on the Monday of the shown day's own week (on a Monday, that Monday), for the new sheet; blank if none.
  const monRead = r => r ? series(r.m.id).find(x => x.day === mon) : null;
  const v = (r, k) => k === 'mon' ? (monRead(r) ? n(r.m, monRead(r).value) : '—') : k === 'end' ? (done(r) ? n(r.m, r.end.value) : '—') : r && r[k] ? n(r.m, r[k].value) : '—';
  const ids = new Set(SHEETS.flatMap(sh => sh.lines.filter(l => l[2] !== 'mon').map(l => l[1]))), open = rows.some(r => ids.has(r.m.id) && r.start && !done(r));
  return `<div class="card paper"><h2>For the paper logs</h2>${open ? `<p class="muted small">End numbers fill in when Monday ${md(to)}'s readings are in.</p>` : ''}${SHEETS.map(sh => `<div class="paper-sheet"><b>${esc(sh.name)}</b>
    ${sh.lines.filter(([, id]) => by[id]).map(([label, id, only]) => { const r = by[id];
      return only === 'mon' ? `<div class="set-row line"><span>${esc(label)}<small>Mon ${md(mon)}</small></span><span><b>${v(r, 'mon')}</b></span></div>`
        : `<div class="set-row line"><span>${esc(label)}</span><span class="pv"><span>Start <b>${v(r, 'start')}</b></span><span>End <b>${v(r, 'end')}</b></span></span></div>`; }).join('')}</div>`).join('')}</div>`;
}
