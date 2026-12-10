// History: month calendar, per-meter reading history and the data check list.
import { S } from './store.js';
import { route, act, go, cur } from './ui.js';
import { esc, ymd, parseYmd, pad2, mdy, md, fmtNum, decOf, WEEKDAYS, addDays, daysBetween, stampMs, round2 } from './util.js';
import { meters, series, compare, allFlags, dayFlags, vol, lateText } from './meters.js';
import { weekStartOf } from './week.js';
import { drawCharts } from './exports.js';
import { progress } from './today.js';
import { meterSheet } from './today.js';

function calendar(month) {
  const [y, m] = month.split('-').map(Number), first = new Date(y, m - 1, 1), ws = S().settings.weekStart ?? 1;
  const lead = (first.getDay() - ws + 7) % 7, days = new Date(y, m, 0).getDate(), today = ymd();
  const runs = new Set(S().runs.map(r => r.date)), chem = new Set(S().chem.map(r => r.date));
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push('<span></span>');
  for (let d = 1; d <= days; d++) {
    const k = `${y}-${pad2(m)}-${pad2(d)}`, p = progress(k), has = p.done > 0, fl = has && dayFlags(k).length;
    cells.push(`<button class="cal-d${k === today ? ' today' : ''}" data-act="cal-day" data-day="${k}" aria-label="${mdy(k)}${has ? `, ${p.done} of ${p.total} done` : ''}">
      <b>${d}</b><span class="dots">${has ? `<i class="${p.done === p.total ? 'full' : 'part'}"></i>` : ''}${chem.has(k) ? '<i class="chem"></i>' : ''}${runs.has(k) ? '<i class="run"></i>' : ''}${fl ? '<i class="flag">!</i>' : ''}</span></button>`);
  }
  const head = [...Array(7)].map((_, i) => `<span>${WEEKDAYS[(i + ws) % 7]}</span>`).join('');
  return `<div class="card cal"><div class="cal-nav"><button class="icon-btn" data-act="cal-month" data-n="-1" aria-label="Previous month">‹</button>
    <h2>${first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</h2><button class="icon-btn" data-act="cal-month" data-n="1" aria-label="Next month">›</button></div>
    <div class="cal-grid">${head}${cells.join('')}</div>
    <div class="legend"><span><i class="full"></i>All done</span><span><i class="part"></i>Partly done</span><span><i class="chem"></i>Water test</span><span><i class="run"></i>Procedure run</span><span><i class="flag">!</i>Reading to check</span></div></div>`;
}

/** 4.30: the date range on the Meters page. This week = Monday–Sunday (week start in Settings), resets on every visit. */
export function histRange({ rk = 'week', from, to } = {}) {
  const t = ymd();
  if (rk === 'week') { const f = weekStartOf(t); return { from: f, to: addDays(f, 6), label: `This week · ${md(f)} – ${md(addDays(f, 6))}` }; }
  if (rk === 'month') { const d = parseYmd(t), f = t.slice(0, 8) + '01', l = ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0)); return { from: f, to: l, label: parseYmd(f).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) }; }
  if (rk === 'all') return { from: '0000-01-01', to: '9999-12-31', label: 'All readings' };
  from = from || addDays(t, -29); to = to || t; if (to < from) [from, to] = [to, from];
  return { from, to, label: `${mdy(from)} – ${mdy(to)}` };
}
const inRange = (r, R) => r.day >= R.from && r.day <= R.to;
const num = (m, v) => fmtNum(v, Math.max(m.dec || 0, decOf(v)));
const short = l => l.replace(/ meter( reading)?$/i, '').replace(/ Gas Meter$/, ' gas');

/** First and last reading in the range and the usage between them. */
export function rangeTotal(m, R, ser = series(m.id)) {
  const s = ser.filter(r => inRange(r, R)), a = s[0] || null, b = s.length > 1 ? s[s.length - 1] : null;
  return { m, n: s.length, first: a, last: b, used: a && b ? round2(b.value - a.value) : null };
}
const usedText = (m, u) => u == null ? '—' : `${fmtNum(u, m.hours ? 1 : 0)}${m.hours ? ' hrs' : m.count ? ' ' + m.count : ''}${m.per ? ` = ${vol(m, u)}` : ''}`;

/** Usage per day between consecutive readings, for the trend chart. */
function usageChart(m, R, ser) {
  const pts = [];
  ser.forEach((r, i) => {
    if (!i || !inRange(r, R)) return;
    const c = compare(m.id, r.day, ser); if (!c || c.diff == null) return;
    const span = c.hours != null && c.hours >= 6 ? c.hours / 24 : Math.max(daysBetween(c.prev.date, r.date), 1);
    pts.push({ t: stampMs(r.date, r.time) ?? parseYmd(r.date).getTime() + 12 * 3600e3, v: round2(c.diff / span), out: c.flags.length > 0 });
  });
  if (!pts.length) return null;
  const t0 = R.from > '0000-01-01' ? parseYmd(R.from).getTime() : Math.min(...pts.map(p => p.t)) - 864e5 / 2;
  const t1 = R.to < '9999-12-31' ? Math.max(parseYmd(R.to).getTime() + 864e5 - 1, ...pts.map(p => p.t)) : Math.max(...pts.map(p => p.t)) + 864e5 / 2;
  return { t0, t1, dec: m.hours ? 1 : 0, band: null, marks: [], series: [{ label: m.hours ? 'Hours run per day' : `${m.count ? m.count[0].toUpperCase() + m.count.slice(1) : 'Used'} per day`, pts }] };
}

let histChart = null; // chart doc drawn after render
function meterHistory(P) {
  const all = P.meter === 'all', m = all ? null : meters().find(x => x.id === P.meter) || meters()[0]; if (!all && !m) return '';
  const R = histRange(P), rk = P.rk || 'week', hv = P.hv || 'list';
  histChart = null;
  const pick = `<label for="histMeter" class="sr-only">Meter</label><select id="histMeter" class="hist-pick" data-change="hist-meter-sel"><option value="all"${all ? ' selected' : ''}>All meters (totals)</option>${meters().map(x => `<option value="${x.id}"${!all && x.id === m.id ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select>
    <div class="seg">${[['week', 'This week'], ['month', 'This month'], ['all', 'All'], ['custom', 'Custom']].map(([k, l]) => `<button data-act="hist-rk" data-k="${k}" class="${rk === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    ${rk === 'custom' ? `<div class="grid2"><label>From<input type="date" value="${R.from}" data-change="hist-from"></label><label>To<input type="date" value="${R.to}" data-change="hist-to"></label></div>` : ''}`;
  if (all) {
    const rows = meters().map(x => rangeTotal(x, R));
    return `${pick}<div class="card"><h2>${esc(R.label)}</h2><table class="tbl"><thead><tr><th>Meter</th><th class="r">First</th><th class="r">Last</th><th class="r">Used</th></tr></thead><tbody>
      ${rows.map(({ m: x, first, last, used }) => `<tr data-act="hist-meter" data-id="${x.id}"><td>${esc(short(x.label))}</td>
        <td class="r">${first ? `${num(x, first.value)}<small>${md(first.date)}</small>` : '—'}</td><td class="r">${last ? `${num(x, last.value)}<small>${md(last.date)}</small>` : '—'}</td>
        <td class="r"><b>${used != null ? fmtNum(used, x.hours ? 1 : 0) : '—'}</b>${used != null && (x.hours || x.per) ? `<small>${x.hours ? 'hrs' : esc(vol(x, used))}</small>` : ''}</td></tr>`).join('')}</tbody></table>
      <p class="muted small">Used = last reading minus first reading in the range. Tap a meter to see its readings.</p></div>`;
  }
  const ser = series(m.id), inR = ser.filter(r => inRange(r, R)), T = rangeTotal(m, R, ser);
  const total = `<div class="card range-total"><span class="eyebrow">${esc(R.label)}</span>
    <div class="rt-grid"><div><small>First</small><b>${T.first ? num(m, T.first.value) : '—'}</b><small>${T.first ? md(T.first.date) : ''}</small></div>
      <div><small>Last</small><b>${T.last ? num(m, T.last.value) : '—'}</b><small>${T.last ? md(T.last.date) : ''}</small></div>
      <div class="used"><small>${m.hours ? 'Ran' : 'Used'}</small><b>${T.used != null ? fmtNum(T.used, m.hours ? 1 : 0) : '—'}</b><small>${T.used != null ? esc(usedText(m, T.used).replace(/^[\d,.]+ ?/, '')) : `${T.n} reading${T.n === 1 ? '' : 's'}`}</small></div></div></div>
    <div class="seg"><button data-act="hist-hv" data-v="list" class="${hv === 'list' ? 'on' : ''}">List</button><button data-act="hist-hv" data-v="chart" class="${hv === 'chart' ? 'on' : ''}">Chart</button></div>`;
  if (hv === 'chart') {
    const ch = usageChart(m, R, ser);
    if (ch) histChart = { sections: [{ heading: ch.series[0].label, chart: ch }] };
    return `${pick}${total}${ch ? `<div class="card chart-card"><canvas data-chart="0" role="img" aria-label="${esc(ch.series[0].label)} chart"></canvas>
      <p class="muted small">${esc(ch.series[0].label)} between readings, so every-other-day reads compare fairly. Red rings are readings flagged to check.</p></div>` : '<div class="card"><p class="muted">Not enough readings in this range to chart.</p></div>'}`;
  }
  return `${pick}${total}<div class="card">${inR.length ? `<table class="tbl"><thead><tr><th>Read</th><th class="r">Reading</th><th class="r">${m.hours ? 'Ran' : 'Used'}</th></tr></thead><tbody>
      ${inR.slice().reverse().map(r => { const c = compare(m.id, r.day, ser), late = lateText(r.entered, r.later, r.date, r.time);
        return `<tr class="${c && c.flags.length ? 'flag' : ''}" data-act="hist-open" data-day="${r.day}" data-id="${m.id}"><td>${md(r.date)} ${esc(r.time)}${r.date !== r.day ? `<small>log ${md(r.day)}</small>` : ''}${late ? `<small class="late">${esc(late)}</small>` : ''}</td>
          <td class="r">${num(m, r.value)}</td><td class="r">${c && c.diff != null ? fmtNum(c.diff, m.hours ? 2 : 0) + (m.per ? `<small>${esc(vol(m, c.diff))}</small>` : '') : '—'}${c && c.flags.length ? ' <b class="warn">!</b>' : ''}</td></tr>`; }).join('')}</tbody></table>`
      : '<p class="muted">No readings in this range.</p>'}</div>`;
}

function checks() {
  const f = allFlags(), byDay = {};
  f.forEach(x => (byDay[x.day] = byDay[x.day] || []).push(x));
  return `<div class="card"><h2>Readings to check</h2><p class="muted small">Lower than the previous reading, more run time than clock time, read dates out of order, or much more usage than normal for the time between reads. Open a reading to fix it, or mark it as checked.</p></div>
    ${f.length ? Object.entries(byDay).map(([day, l]) => `<div class="card"><h3>Log day ${mdy(day)}</h3>${l.map(x => `<button class="row" data-act="hist-open" data-day="${x.day}" data-id="${x.id}"><span class="lbl"><b>${esc(x.label)}</b>${x.flags.map(t => `<small class="warn">${esc(t)}</small>`).join('')}</span><span class="chev">›</span></button>`).join('')}</div>`).join('') : '<div class="card"><p class="ok-t">✓ Nothing to check</p></div>'}`;
}

route('history', {
  tab: 'history',
  render: ({ view = 'cal', month = ymd().slice(0, 7) }) => {
    const n = allFlags().length;
    return `<div class="seg"><button data-act="hist-view" data-v="cal" class="${view === 'cal' ? 'on' : ''}">Calendar</button><button data-act="hist-view" data-v="meters" class="${view === 'meters' ? 'on' : ''}">Meters</button>
        </div>
      ${view === 'meters' ? meterHistory(cur().params) : calendar(month)}`;
  },
  after: main => { if (histChart) drawCharts(main, histChart); },
});
const P = () => cur().params;
act({
  'hist-view': el => go('history', Object.assign({}, P(), { view: el.dataset.v }), { replace: true }),
  'hist-meter-sel': el => go('history', Object.assign({}, P(), { meter: el.value }), { replace: true }),
  'hist-meter': el => go('history', Object.assign({}, P(), { meter: el.dataset.id }), { replace: true }),
  'hist-rk': el => { const p = Object.assign({}, P(), { rk: el.dataset.k }); if (el.dataset.k === 'custom' && !p.from) Object.assign(p, histRange({ rk: 'month' })); go('history', p, { replace: true }); },
  'hist-from': el => el.value && go('history', Object.assign({}, P(), { from: el.value }), { replace: true }),
  'hist-to': el => el.value && go('history', Object.assign({}, P(), { to: el.value }), { replace: true }),
  'hist-hv': el => go('history', Object.assign({}, P(), { hv: el.dataset.v }), { replace: true }),
  'cal-month': el => { const d = parseYmd((P().month || ymd().slice(0, 7)) + '-01'); d.setMonth(d.getMonth() + Number(el.dataset.n)); go('history', Object.assign({}, P(), { month: ymd(d).slice(0, 7) }), { replace: true }); },
  'cal-day': el => go('today', { day: el.dataset.day }),
  'hist-open': el => { go('today', { day: el.dataset.day }); meterSheet(el.dataset.day, el.dataset.id); },
});
