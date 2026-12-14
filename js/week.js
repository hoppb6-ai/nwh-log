// Weekly start / end / used for every meter, like the bottom of the paper weekly log: Monday to Monday.
// Start = the week-start day's reading (or the first one after it), End = the next week-start day's reading,
// or the latest so far while the week is still running. On the week-start day itself the table shows the week that just closed;
// the paper log card shows both that sheet (to close out) and the new one.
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
    ${paperLogCard(day)}</section>`;
}

/**
 * The bottom lines of the two paper weekly logs. Each sheet belongs to one Monday-to-Monday week:
 * Start = that Monday's reading, End = next Monday's reading, Water Meter Reading = that Monday's reading.
 * On a Monday the card shows two sheets: last week's to close out (Ends) and the new one (Starts + water).
 */
const SHEETS = [
  { name: 'Boiler #1 Log', lines: [['Gas Usage', 'gas'], ['Dust Usage', 'daybin'], ['Operation Hours', 'b1hrs'], ['Water Meter Reading', 'water', 'mon']] },
  { name: 'Boiler #2 Log', lines: [['Gas Usage', 'b2gas'], ['Water Meter Reading', 'water', 'mon']] },
];
/** Readings for the sheet that starts on Monday `M`: { start, end, mon } (by log day). */
function sheetNums(id, M) {
  const to = addDays(M, 7), s = series(id).filter(r => r.day >= M && r.day <= to);
  return { start: s.find(r => r.day < to) || null, end: s.find(r => r.day === to) || null, mon: s.find(r => r.day === M) || null };
}
function sheetBlock(M, title, { water = true } = {}) {
  const defs = Object.fromEntries(meters().map(m => [m.id, m])), to = addDays(M, 7);
  const n = (m, r) => r ? fmtNum(r.value, Math.max(m.dec || 0, decOf(r.value))) : '—';
  const body = SHEETS.map(sh => { const lines = sh.lines.filter(([, id, only]) => defs[id] && (water || only !== 'mon'));
    return `<div class="paper-sheet"><b>${esc(sh.name)}</b>${lines.map(([label, id, only]) => { const m = defs[id], x = sheetNums(id, M);
      return only === 'mon' ? `<div class="set-row line"><span>${esc(label)}<small>Mon ${md(M)}</small></span><span><b>${n(m, x.mon)}</b></span></div>`
        : `<div class="set-row line"><span>${esc(label)}</span><span class="pv"><span>Start <b>${n(m, x.start)}</b></span><span>End <b>${n(m, x.end)}</b></span></span></div>`; }).join('')}</div>`; }).join('');
  return `<h3 class="paper-week">${esc(title)}</h3>${body}`;
}
/** "For the paper logs" card for the day shown on Today. */
export function paperLogCard(day) {
  const M = weekStartOf(day), prev = addDays(M, -7), monday = day === M;
  const ids = [...new Set(SHEETS.flatMap(sh => sh.lines.map(l => l[1])))];
  const any = W => ids.some(id => { const x = sheetNums(id, W); return x.start || x.end; });
  if (!any(M) && !(monday && any(prev))) return '';
  const blocks = monday
    ? [sheetBlock(prev, `Close out · week of ${md(prev)}`, { water: false }), sheetBlock(M, `New sheet · week of ${md(M)}`)]
    : [sheetBlock(M, `This week's sheet · week of ${md(M)}`)];
  return `<div class="card paper"><h2>For the paper logs</h2>${blocks.join('')}
    <p class="muted small">Ends fill in when Monday ${md(addDays(M, 7))}'s readings are in.${monday ? ` Today's readings are the Ends for last week and the Starts for the new sheet.` : ''}</p></div>`;
}
