// History: month calendar, per-meter reading history and the data check list.
import { S } from './store.js';
import { route, act, go, cur } from './ui.js';
import { esc, ymd, parseYmd, pad2, mdy, md, fmtNum, decOf, WEEKDAYS } from './util.js';
import { meters, series, compare, allFlags, dayFlags, vol } from './meters.js';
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

function meterHistory(id) {
  const m = meters().find(x => x.id === id) || meters()[0]; if (!m) return '';
  const ser = series(m.id);
  return `<div class="seg wrap">${meters().map(x => `<button data-act="hist-meter" data-id="${x.id}" class="${x.id === m.id ? 'on' : ''}">${esc(x.label.replace(/ meter( reading)?$/i, '').replace(/ Gas Meter$/, ' gas'))}</button>`).join('')}</div>
    <div class="card"><h2>${esc(m.label)}</h2>${ser.length ? `<table class="tbl"><thead><tr><th>Read</th><th class="r">Reading</th><th class="r">${m.hours ? 'Ran' : 'Used'}</th></tr></thead><tbody>
      ${ser.slice().reverse().map(r => { const c = compare(m.id, r.day, ser);
        return `<tr class="${c && c.flags.length ? 'flag' : ''}" data-act="hist-open" data-day="${r.day}" data-id="${m.id}"><td>${md(r.date)} ${esc(r.time)}${r.date !== r.day ? `<small>log ${md(r.day)}</small>` : ''}</td>
          <td class="r">${fmtNum(r.value, Math.max(m.dec || 0, decOf(r.value)))}</td><td class="r">${c && c.diff != null ? fmtNum(c.diff, m.hours ? 2 : 0) + (m.per ? `<small>${esc(vol(m, c.diff))}</small>` : '') : '—'}${c && c.flags.length ? ' <b class="warn">!</b>' : ''}</td></tr>`; }).join('')}</tbody></table>`
      : '<p class="muted">No readings yet.</p>'}</div>`;
}

function checks() {
  const f = allFlags(), byDay = {};
  f.forEach(x => (byDay[x.day] = byDay[x.day] || []).push(x));
  return `<div class="card"><h2>Readings to check</h2><p class="muted small">Lower than the previous reading, more run time than clock time, read dates out of order, or much more usage than normal for the time between reads. Open a reading to fix it, or mark it as checked.</p></div>
    ${f.length ? Object.entries(byDay).map(([day, l]) => `<div class="card"><h3>Log day ${mdy(day)}</h3>${l.map(x => `<button class="row" data-act="hist-open" data-day="${x.day}" data-id="${x.id}"><span class="lbl"><b>${esc(x.label)}</b>${x.flags.map(t => `<small class="warn">${esc(t)}</small>`).join('')}</span><span class="chev">›</span></button>`).join('')}</div>`).join('') : '<div class="card"><p class="ok-t">✓ Nothing to check</p></div>'}`;
}

route('history', {
  tab: 'history',
  render: ({ view = 'cal', month = ymd().slice(0, 7), meter }) => {
    const n = allFlags().length;
    return `<div class="seg"><button data-act="hist-view" data-v="cal" class="${view === 'cal' ? 'on' : ''}">Calendar</button><button data-act="hist-view" data-v="meters" class="${view === 'meters' ? 'on' : ''}">Meters</button>
        <button data-act="hist-view" data-v="checks" class="${view === 'checks' ? 'on' : ''}">Checks${n ? ` <span class="badge">${n}</span>` : ''}</button></div>
      ${view === 'cal' ? calendar(month) : view === 'meters' ? meterHistory(meter) : checks()}`;
  },
});
const P = () => cur().params;
act({
  'hist-view': el => go('history', Object.assign({}, P(), { view: el.dataset.v }), { replace: true }),
  'hist-meter': el => go('history', Object.assign({}, P(), { meter: el.dataset.id }), { replace: true }),
  'cal-month': el => { const d = parseYmd((P().month || ymd().slice(0, 7)) + '-01'); d.setMonth(d.getMonth() + Number(el.dataset.n)); go('history', Object.assign({}, P(), { month: ymd(d).slice(0, 7) }), { replace: true }); },
  'cal-day': el => go('today', { day: el.dataset.day }),
  'hist-open': el => { go('today', { day: el.dataset.day }); meterSheet(el.dataset.day, el.dataset.id); },
});
