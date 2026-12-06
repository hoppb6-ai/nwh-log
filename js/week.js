// Weekly start / end / used for every meter, like the bottom of the paper weekly log.
// Start = first reading logged in the week, End = latest reading logged in the week (up to the day shown).
import { S } from './store.js';
import { esc, md, addDays, parseYmd, fmtNum, decOf, round2 } from './util.js';
import { meters, series, vol } from './meters.js';

export function weekStartOf(day) {
  const ws = S().settings.weekStart ?? 1, d = parseYmd(day);
  return addDays(day, -((d.getDay() - ws + 7) % 7));
}

export function weekRows(day) {
  const from = weekStartOf(day);
  return meters().map(m => {
    const s = series(m.id).filter(r => r.day >= from && r.day <= day);
    const a = s[0] || null, b = s.length > 1 ? s[s.length - 1] : null;
    return { m, start: a, end: b, used: a && b ? round2(b.value - a.value) : null };
  });
}

export function weekCard(day) {
  const from = weekStartOf(day), rows = weekRows(day);
  if (!rows.some(r => r.start)) return '';
  const n = (m, v) => fmtNum(v, Math.max(m.dec || 0, decOf(v)));
  return `<section><div class="sec-head"><h2>This week</h2><span class="count">${md(from)} – ${md(day)}</span></div>
    <div class="card"><table class="tbl week"><thead><tr><th>Meter</th><th class="r">Start</th><th class="r">End</th><th class="r">Used</th></tr></thead><tbody>
    ${rows.map(({ m, start, end, used }) => `<tr><td>${esc(m.label.replace(/ meter( reading)?$/i, '').replace(/ Gas Meter$/, ' gas'))}</td>
      <td class="r">${start ? `${n(m, start.value)}<small>${md(start.day)}</small>` : '—'}</td>
      <td class="r">${end ? `${n(m, end.value)}<small>${md(end.day)}</small>` : '—'}</td>
      <td class="r">${used != null ? `<b>${fmtNum(used, m.hours ? 1 : 0)}</b>${m.hours ? '<small>hrs</small>' : m.per ? `<small>${esc(vol(m, used))}</small>` : ''}` : '—'}</td></tr>`).join('')}
    </tbody></table><p class="muted small">Start is the first reading this week, End the latest. Same math as the bottom of the paper weekly log.</p></div></section>`;
}
