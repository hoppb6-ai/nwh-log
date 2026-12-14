// Reports and the Export tab: daily report, range spreadsheets and a build-your-own export, shown on screen and shared as PNG, PDF or CSV.
import { S } from './store.js';
import { route, act, go, cur, pageHead, render } from './ui.js';
import { esc, ymd, addDays, mdy, md, longDate, fmtNum, decOf, parseYmd, shareFiles, toast, round2, openSheet } from './util.js';
import { meters, items, series, compare, dayFlags, allFlags, vol } from './meters.js';
import { weekRows, weekStartOf } from './week.js';
import { progress } from './today.js';
import { meterCards, chemCards } from './cards.js';
import { chemDoc, chemDaySections, chemDayOff, records as chemRecords } from './chem.js';

/* A document is { title, subtitle, summary: [text | { t, warn }], sections: [{ heading, cols: [{ label, w, align }], rows: [[cell]], flagCells: Set<"row:col">, totalRow } | { heading, chart }] } */
const chipOf = c => typeof c === 'string' ? { t: c, warn: /to check|out of range/.test(c) && !/^No /.test(c) } : c;

const U = () => S().settings.units;
const inDay = (l, day) => l.filter(r => r.date === day).sort((a, b) => (a.time || '').localeCompare(b.time || ''));

export function dailyDoc(day) {
  const d = (S().days[day] || {}).items || {}, set = S().settings;
  const sections = [];
  const plain = items().filter(i => !i.meter), doneN = plain.filter(i => d[i.id] && d[i.id].done).length;
  sections.push({ heading: `Checklist (${doneN}/${plain.length} done)`, cols: [{ label: 'Item', w: 4 }, { label: 'Done', w: 1 }, { label: 'Time', w: 1 }, { label: 'Note', w: 4 }],
    rows: plain.map(i => { const r = d[i.id] || {}; return [i.label, r.done ? '✓' : '', r.time || '', r.note || '']; }) });
  const mf = new Set(), msDone = meters().filter(m => d[m.id] && d[m.id].value != null).length;
  sections.push({ heading: `Meter readings (${msDone}/${meters().length})`, cols: [{ label: 'Meter', w: 3 }, { label: 'Reading', w: 2, align: 'r' }, { label: 'Read at', w: 2 }, { label: 'Used / ran', w: 3 }, { label: 'Note / check', w: 4 }],
    rows: meters().map((m, i) => { const r = d[m.id] || {}, c = compare(m.id, day); if (c && c.flags.length) { mf.add(`${i}:1`); mf.add(`${i}:4`); }
      return [m.label, r.value != null ? fmtNum(r.value, Math.max(m.dec || 0, decOf(r.value))) : '', r.value != null ? `${md(r.readDate || day)} ${r.time || ''}` : '', c ? c.text : '', [r.note, ...(c ? c.flags.map(f => '! ' + f) : [])].filter(Boolean).join(' · ')]; }),
    flagCells: mf });
  sections.push(...chemDaySections(day));
  const bl = inDay(S().boilerLog, day), nm = b => (set.boilers.find(x => x.id === b) || { name: b }).name;
  if (bl.length) sections.push({ heading: 'Boiler readings', cols: [{ label: 'Time', w: 1 }, { label: 'Boiler', w: 2 }, { label: `Pressure (${U().press})`, w: 2, align: 'r' }, { label: `Temp (${U().temp})`, w: 2, align: 'r' }, { label: `Feed (${U().feed})`, w: 2, align: 'r' }, { label: 'Status / note', w: 3 }],
    rows: bl.map(r => [r.time || '', nm(r.b), r.press != null ? fmtNum(r.press) : '', r.temp != null ? fmtNum(r.temp) : '', r.feed != null ? fmtNum(r.feed, 1) : '', [r.status, r.note].filter(Boolean).join(' · ')]) });
  const bo = inDay(S().blowoff, day);
  if (bo.length) sections.push({ heading: 'Blow-off valve', cols: [{ label: 'Time', w: 1 }, { label: 'Valve', w: 2 }, { label: 'Spoke', w: 2 }, { label: 'Note', w: 6 }], rows: bo.map(r => [r.time || '', r.valve, `${r.clock} o'clock`, r.note || '']) });
  const fan = inDay(S().fan, day);
  if (fan.length) sections.push({ heading: 'Fan speed', cols: [{ label: 'Time', w: 1 }, { label: 'Setting', w: 3 }, { label: 'Hz', w: 1, align: 'r' }, { label: 'Note', w: 5 }], rows: fan.map(r => [r.time || '', r.kind === 'ign' ? 'Ignition speed' : 'Full operating speed', fmtNum(r.hz, 2), r.note || '']) });
  const runs = S().runs.filter(r => r.date === day);
  runs.forEach(r => sections.push({ heading: `Procedure: ${r.name} (${r.time})`, cols: [{ label: 'Time', w: 1 }, { label: 'Step', w: 10 }], rows: r.steps.map(s => [s.time || '—', s.text]) }));
  const nf = dayFlags(day).length, nc = chemDayOff(day), nt = chemRecords().filter(r => r.date === day).length;
  return { title: `Daily report — ${longDate(day)}`, subtitle: [set.employer, set.operator && 'Operator: ' + set.operator].filter(Boolean).join(' · '), sections, file: `NWH-Daily-${day}`,
    summary: [`Checklist ${doneN}/${plain.length}`, `Meters ${msDone}/${meters().length}`, nf ? `${nf} reading${nf > 1 ? 's' : ''} to check` : 'No readings to check', nt && { t: nc ? `${nc} chem result${nc > 1 ? 's' : ''} out of range` : 'Chem in range', warn: !!nc }, runs.length && `${runs.length} procedure run${runs.length > 1 ? 's' : ''}`].filter(Boolean) };
}

export function rangeDoc(kind, from, to) {
  const days = []; for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  const set = S().settings, range = `${mdy(from)} – ${mdy(to)}`;
  if (kind === 'boiler') {
    const inR = r => r.date >= from && r.date <= to, nm = b => (set.boilers.find(x => x.id === b) || { name: b }).name;
    const rows = [
      ...S().boilerLog.filter(inR).map(r => [r.date, r.time || '', nm(r.b), r.press != null ? fmtNum(r.press) : '', r.temp != null ? fmtNum(r.temp) : '', r.feed != null ? fmtNum(r.feed, 1) : '', [r.status, r.note].filter(Boolean).join(' · ')]),
      ...S().blowoff.filter(inR).map(r => [r.date, r.time || '', 'Blow-off', '', '', '', `${r.valve} · spoke ${r.clock} o'clock${r.note ? ' · ' + r.note : ''}`]),
      ...S().fan.filter(inR).map(r => [r.date, r.time || '', 'Fan', '', '', '', `${r.kind === 'ign' ? 'Ignition' : 'Full'} ${fmtNum(r.hz, 2)} Hz${r.note ? ' · ' + r.note : ''}`]),
    ].sort((a, b) => (a[0] + a[1]).localeCompare(b[0] + b[1])).map(r => [md(r[0]), ...r.slice(1)]);
    return { title: 'Boiler log', subtitle: range, summary: [`${rows.length} entries`], file: `NWH-Boiler-${from}-to-${to}`,
      sections: [{ heading: '', cols: [{ label: 'Date', w: 1.2 }, { label: 'Time', w: 1 }, { label: 'What', w: 2 }, { label: `Press (${U().press})`, w: 1.5, align: 'r' }, { label: `Temp (${U().temp})`, w: 1.5, align: 'r' }, { label: `Feed (${U().feed})`, w: 1.5, align: 'r' }, { label: 'Details', w: 5 }], rows }] };
  }
  if (kind === 'meters') {
    const ms = meters(), flags = new Set(), rows = [];
    let nFlag = 0;
    days.forEach(day => {
      const d = (S().days[day] || {}).items || {};
      if (!ms.some(m => d[m.id] && d[m.id].value != null)) return;
      const ri = rows.length;
      rows.push([md(day), ...ms.flatMap((m, k) => { const r = d[m.id], c = compare(m.id, day);
        const col = 1 + ms.slice(0, k).reduce((n, x) => n + (x.per ? 3 : 2), 0);
        if (c && c.flags.length) { for (let j = 0; j < (m.per ? 3 : 2); j++) flags.add(`${ri}:${col + j}`); nFlag++; }
        const cells = [r && r.value != null ? fmtNum(r.value, Math.max(m.dec || 0, decOf(r.value))) : '', c && c.diff != null ? fmtNum(c.diff, m.hours ? 2 : 0) + (c.flags.length ? ' !' : '') : ''];
        return m.per ? [...cells, c && c.diff != null ? fmtNum(round2(c.diff * m.per), Number.isInteger(round2(c.diff * m.per)) ? 0 : 1) : ''] : cells; })]);
    });
    const tot = ['Total', ...ms.flatMap(m => { const s = series(m.id).filter(r => r.day >= from && r.day <= to); const t = s.length > 1 ? s[s.length - 1].value - s[0].value : null; const cells = ['', t != null ? fmtNum(t, m.hours ? 2 : 0) : '']; return m.per ? [...cells, t != null ? fmtNum(round2(t * m.per), Number.isInteger(round2(t * m.per)) ? 0 : 1) : ''] : cells; })];
    const short = l => l.replace(/ meter( reading)?$/i, '').replace(/ Gas Meter$/, ' gas').replace(/ hour$/i, ' hrs');
    return { title: 'Meter readings', subtitle: range, file: `NWH-Meters-${from}-to-${to}`, cards: () => meterCards(from, to),
      sections: [{ heading: '', cols: [{ label: 'Date', w: 1 }, ...ms.flatMap(m => [{ label: short(m.label), w: 1.6, align: 'r' }, { label: m.hours ? 'Ran' : 'Used', w: 1.1, align: 'r' }, ...(m.per ? [{ label: m.perUnit || 'Vol', w: 1.1, align: 'r' }] : [])])], rows: rows.length ? [...rows, tot] : [], flagCells: flags, totalRow: true }],
      summary: [`${rows.length} days with readings`, nFlag ? `${nFlag} reading${nFlag > 1 ? 's' : ''} to check (highlighted)` : 'No readings to check'] };
  }
  // checklist
  const plain = items().filter(i => !i.meter);
  const rows = days.filter(d => S().days[d]).map(day => { const d = S().days[day].items || {}, p = progress(day);
    return [md(day), `${p.done}/${p.total}`, ...plain.map(i => d[i.id] && d[i.id].done ? '✓ ' + (d[i.id].time || '') : ''), plain.map(i => d[i.id] && d[i.id].note ? `${i.label}: ${d[i.id].note}` : '').filter(Boolean).join(' · ')]; });
  const full = rows.filter(r => { const [a, b] = r[1].split('/'); return a === b; }).length;
  return { title: 'Daily checklist', subtitle: range, summary: [`${rows.length} days logged`, `${full} complete`], file: `NWH-Checklist-${from}-to-${to}`,
    sections: [{ heading: '', cols: [{ label: 'Date', w: 1 }, { label: 'Done', w: 0.9 }, ...plain.map(i => ({ label: i.label.replace(/ system check$/, ' check'), w: 1.3 })), { label: 'Notes', w: 3.5 }], rows }] };
}

/* ---------- on-screen ---------- */
function docHtml(doc, { head = true } = {}) {
  const fc = (s, i, j) => s.flagCells && s.flagCells.has(`${i}:${j}`) ? ' flag' : '';
  const top = head ? `<div class="doc-head"><img src="icon-192.png" alt="" width="40" height="40"><div><h2>${esc(doc.title)}</h2>${doc.subtitle ? `<small>${esc(doc.subtitle)}</small>` : ''}</div></div>` : '';
  return `<div class="doc">${top}
    ${doc.summary ? `<div class="chips">${doc.summary.map(chipOf).map(c => `<span class="chip${c.warn ? ' warn' : ''}">${esc(c.t)}</span>`).join('')}</div>` : ''}
    ${doc.sections.map((s, si) => `${s.heading ? `<h3>${esc(s.heading)}</h3>` : ''}${s.chart ? `<div class="card chart-card"><canvas data-chart="${si}" role="img" aria-label="${esc(s.heading)} chart"></canvas></div>` : s.rows.length ? `<div class="card tbl-wrap"><table class="tbl"><thead><tr>${s.cols.map(c => `<th class="${c.align || ''}">${esc(c.label)}</th>`).join('')}</tr></thead>
      <tbody>${s.rows.map((r, i) => `<tr class="${s.totalRow && i === s.rows.length - 1 ? 'total' : ''}">${r.map((c, j) => `<td class="${s.cols[j].align || ''}${fc(s, i, j)}">${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '<p class="muted">Nothing logged.</p>'}`).join('')}</div>`;
}

function rangeFor(key) {
  const t = ymd(), d = parseYmd(t), ws = S().settings.weekStart ?? 1;
  if (key === 'today') return [t, t];
  if (key === 'week') return [addDays(t, -((d.getDay() - ws + 7) % 7)), t];
  if (key === '7') return [addDays(t, -6), t];
  if (key === '30') return [addDays(t, -29), t];
  if (key === 'month') return [t.slice(0, 8) + '01', t];
  if (key === 'lastmonth') { const f = new Date(d.getFullYear(), d.getMonth() - 1, 1); return [ymd(f), addDays(t.slice(0, 8) + '01', -1)]; }
  const all = Object.keys(S().days).sort(); return [all[0] || t, t];
}

let lastDoc = null;
route('report', {
  tab: 'export',
  render: ({ day = ymd() }) => {
    lastDoc = dailyDoc(day);
    return `${pageHead('Daily report')}<div class="day-head"><button class="icon-btn ghost" data-act="rep-shift" data-n="-1" aria-label="Previous day">‹</button><label class="day-title"><span class="eyebrow">Report for</span><b>${esc(parseYmd(day).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }))}</b><input type="date" value="${day}" data-change="rep-pick" aria-label="Pick a date"></label><button class="icon-btn ghost" data-act="rep-shift" data-n="1" aria-label="Next day">›</button></div>
      ${exportBar()}${docHtml(lastDoc, { head: false })}`;
  },
  after: main => drawCharts(main, lastDoc),
});
route('chemrep', {
  tab: 'export',
  render: ({ key = '30', from, to }) => {
    if (key !== 'custom') { to = ymd(); const n = { 7: 6, 14: 13, 30: 29, 90: 89 }[key]; from = n != null ? addDays(to, -n) : (chemRecords()[0] || { date: addDays(to, -29) }).date; }
    lastDoc = Object.assign(chemDoc(from, to), { cards: () => chemCards(from, to) });
    return `${pageHead('Chem report')}
      <div class="seg wrap">${[['7', '7 days'], ['14', '14 days'], ['30', '30 days'], ['90', '90 days'], ['all', 'All'], ['custom', 'Custom']].map(([k, l]) => `<button data-act="cr-key" data-k="${k}" class="${key === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      ${key === 'custom' ? `<div class="grid2"><label>From<input type="date" value="${from}" data-change="cr-from"></label><label>To<input type="date" value="${to}" data-change="cr-to"></label></div>` : ''}
      ${exportBar()}${docHtml(lastDoc)}`;
  },
  after: main => drawCharts(main, lastDoc),
});
route('sheet', {
  tab: 'export',
  render: ({ kind = 'meters', key = '30', from, to }) => {
    if (key !== 'custom') [from, to] = rangeFor(key);
    lastDoc = rangeDoc(kind, from, to);
    return `${pageHead('Spreadsheets')}
      <div class="seg">${[['meters', 'Meters'], ['checklist', 'Checklist'], ['boiler', 'Boiler log']].map(([k, l]) => `<button data-act="sh-kind" data-k="${k}" class="${kind === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="seg wrap">${[['week', 'This week'], ['7', 'Last 7'], ['30', 'Last 30'], ['month', 'This month'], ['lastmonth', 'Last month'], ['all', 'All'], ['custom', 'Custom']].map(([k, l]) => `<button data-act="sh-key" data-k="${k}" class="${key === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      ${key === 'custom' ? `<div class="grid2"><label>From<input type="date" value="${from}" data-change="sh-from"></label><label>To<input type="date" value="${to}" data-change="sh-to"></label></div>` : ''}
      ${exportBar()}${docHtml(lastDoc)}`;
  },
});
/* ---------- Export tab (4.30): pick what goes in, the dates and the format ---------- */
const shortL = l => l.replace(/ meter( reading)?$/i, '').replace(/ Gas Meter$/, ' gas');
const nOf = (m, v) => fmtNum(v, Math.max(m.dec || 0, decOf(v)));
const named = (doc, heading) => doc.sections.map((x, i) => i === 0 && !x.heading ? Object.assign({}, x, { heading }) : x);
const EXP = [
  { k: 'meters', l: 'Meter readings', d: 'Every reading with used / ran', build: (f, t) => named(rangeDoc('meters', f, t), 'Meter readings') },
  { k: 'totals', l: 'Meter totals', d: 'First, last and used per meter for the dates', build: (f, t) => [{ heading: 'Meter totals', cols: [{ label: 'Meter', w: 2 }, { label: 'First', w: 2, align: 'r' }, { label: 'Last', w: 2, align: 'r' }, { label: 'Used / ran', w: 2, align: 'r' }],
    rows: meters().map(m => { const s = series(m.id).filter(r => r.day >= f && r.day <= t), a = s[0], b = s.length > 1 ? s[s.length - 1] : null, u = a && b ? round2(b.value - a.value) : null;
      return [shortL(m.label), a ? `${nOf(m, a.value)} (${md(a.date)})` : '', b ? `${nOf(m, b.value)} (${md(b.date)})` : '', u != null ? fmtNum(u, m.hours ? 1 : 0) + (m.hours ? ' hrs' : '') + (m.per ? ` = ${vol(m, u)}` : '') : '']; }) }] },
  { k: 'paper', l: 'Paper log numbers', d: 'Weekly start / end / used, Monday to Monday', build: (f, t) => {
    const rows = []; let n = 0;
    for (let ws = weekStartOf(f); ws <= t && n < 60; ws = addDays(ws, 7), n++) weekRows(addDays(ws, 1)).forEach(({ m, start, end, used }) => { if (start) rows.push([`${md(ws)} – ${md(addDays(ws, 7))}`, shortL(m.label), nOf(m, start.value), end ? nOf(m, end.value) : '', used != null ? fmtNum(used, m.hours ? 1 : 0) + (m.per ? ` (${vol(m, used)})` : '') : '']); });
    return [{ heading: 'Paper log numbers (week to week)', cols: [{ label: 'Week', w: 2 }, { label: 'Meter', w: 2.5 }, { label: 'Start', w: 2, align: 'r' }, { label: 'End', w: 2, align: 'r' }, { label: 'Used', w: 2.5, align: 'r' }], rows }]; } },
  { k: 'checklist', l: 'Daily checklist', d: 'Done items, times and notes per day', build: (f, t) => named(rangeDoc('checklist', f, t), 'Daily checklist') },
  { k: 'boiler', l: 'Boiler log', d: 'Pressure, temp, feed, blow-off and fan', build: (f, t) => named(rangeDoc('boiler', f, t), 'Boiler log') },
  { k: 'chem', l: 'Water chemistry', d: 'Tests, adjustments and trend charts', build: (f, t) => chemDoc(f, t).sections },
  { k: 'flags', l: 'Readings to check', d: 'Flagged meter readings', build: (f, t) => [{ heading: 'Readings to check', cols: [{ label: 'Log day', w: 1.2 }, { label: 'Meter', w: 2.5 }, { label: 'Problem', w: 7 }],
    rows: allFlags().filter(x => x.day >= f && x.day <= t).reverse().map(x => [md(x.day), x.label, x.flags.join(' · ')]) }] },
  { k: 'runs', l: 'Procedure runs', d: 'Startups and shutdowns logged', build: (f, t) => [{ heading: 'Procedure runs', cols: [{ label: 'Date', w: 1.2 }, { label: 'Time', w: 1 }, { label: 'Procedure', w: 4 }, { label: 'Summary', w: 5 }],
    rows: S().runs.filter(r => r.date >= f && r.date <= t).map(r => [md(r.date), r.time || '', r.name, r.summary || '']) }] },
  { k: 'ci', l: 'CI wish list', d: 'All ideas (not limited by the dates)', build: () => [{ heading: 'CI wish list', cols: [{ label: 'Idea', w: 2.5 }, { label: 'Status', w: 1.3 }, { label: 'Problem', w: 4 }, { label: 'Fix', w: 4 }, { label: 'Next step', w: 2.5 }, { label: 'From', w: 1.3 }],
    rows: (S().ci || []).map(c => [c.title || '', c.status || '', c.problem || '', c.idea || '', c.next || '', c.from || '']) }] },
];
let expSel = new Set(['meters', 'totals']);
export function customDoc(keys, from, to) {
  const set = S().settings, picked = EXP.filter(e => keys.includes(e.k));
  return { title: 'NWH export', subtitle: [`${mdy(from)} – ${mdy(to)}`, set.operator && 'Operator: ' + set.operator].filter(Boolean).join(' · '),
    summary: picked.map(e => e.l), file: `NWH-Export-${from}-to-${to}`, sections: picked.flatMap(e => e.build(from, to)) };
}
let expRange = ['', ''];
route('export', {
  tab: 'export',
  render: ({ key = 'week', from, to }) => {
    if (key !== 'custom') [from, to] = rangeFor(key);
    expRange = [from, to];
    lastDoc = expSel.size ? customDoc([...expSel], from, to) : null;
    return `<div class="sec-head"><h2>Quick shares</h2><span class="count">use the dates below</span></div><div class="card list">
        <div class="row"><span class="lbl">Meter readings image<small>Day cards, like the original meter sheet · PNG</small></span>
          <span class="row-btns"><button class="secondary" data-act="exq-view" data-k="meter">View</button><button class="secondary" data-act="exq-meter" aria-label="Share meter readings image">${SHARE}</button></span></div>
        <div class="row"><span class="lbl">Chem image<small>Tests and adjustments as day cards · PNG</small></span>
          <span class="row-btns"><button class="secondary" data-act="exq-view" data-k="chem">View</button><button class="secondary" data-act="exq-chem" aria-label="Share chem image">${SHARE}</button></span></div>
        <button class="row" data-act="ci-share"${(S().ci || []).length ? '' : ' disabled'}><span class="lbl">CI wish list<small>As text, to paste in a message or email</small></span>${SHARE}</button>
        <button class="row" data-act="report-open"><span class="lbl">Daily report<small>Checklist, meters and chem for one day</small></span><span class="chev">›</span></button>
        <button class="row" data-act="go" data-to="chemrep"><span class="lbl">Chem report<small>Targets, trend charts and adjustments</small></span><span class="chev">›</span></button>
        <button class="row" data-act="go" data-to="sheet"><span class="lbl">Spreadsheets<small>Meters, checklist or boiler log over a date range</small></span><span class="chev">›</span></button></div>
      <div class="sec-head"><h2>Build an export</h2></div>
      <div class="seg wrap">${[['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['lastmonth', 'Last month'], ['all', 'All'], ['custom', 'Custom']].map(([k, l]) => `<button data-act="ex-key" data-k="${k}" class="${key === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      ${key === 'custom' ? `<div class="grid2"><label>From<input type="date" value="${from}" data-change="ex-from"></label><label>To<input type="date" value="${to}" data-change="ex-to"></label></div>` : `<p class="muted small center">${mdy(from)} – ${mdy(to)}</p>`}
      <div class="card list exp-pick">${EXP.map(e => `<label class="toggle exp-row"><input type="checkbox" data-change="ex-sel" data-k="${e.k}" ${expSel.has(e.k) ? 'checked' : ''}><span class="lbl"><b>${esc(e.l)}</b><small>${esc(e.d)}</small></span></label>`).join('')}</div>
      ${lastDoc ? `${exportBar()}<div class="sec-head"><h2>Preview</h2></div>${docHtml(lastDoc)}` : '<p class="muted center">Tick at least one item to export.</p>'}`;
  },
  after: main => { if (lastDoc) drawCharts(main, lastDoc); },
});
act({
  'ex-key': el => { const p = Object.assign({}, cur().params, { key: el.dataset.k }); if (el.dataset.k === 'custom' && !p.from) [p.from, p.to] = rangeFor('30'); go('export', p, { replace: true }); },
  'ex-from': el => el.value && go('export', Object.assign({}, cur().params, { from: el.value }), { replace: true }),
  'ex-to': el => el.value && go('export', Object.assign({}, cur().params, { to: el.value }), { replace: true }),
  'ex-sel': el => { if (el.checked) expSel.add(el.dataset.k); else expSel.delete(el.dataset.k); const y = window.scrollY; render(); window.scrollTo(0, y); },
  'exq-meter': async el => { el.disabled = true; await shareCanvas(meterCards(...expRange)); el.disabled = false; },
  'exq-chem': async el => { el.disabled = true; await shareCanvas(chemCards(...expRange)); el.disabled = false; },
  'exq-view': el => { const c = (el.dataset.k === 'chem' ? chemCards : meterCards)(...expRange); viewPng(el.dataset.k === 'chem' ? 'Chem image' : 'Meter readings image', [{ canvas: c.canvas, name: c.file + '.png' }]); },
});

const exportBar = () => `<div class="btn-row export"><button class="secondary" data-act="exp-view">View PNG</button><button data-act="exp" data-f="png">${SHARE} Share PNG</button><button class="secondary" data-act="exp" data-f="pdf">PDF</button><button class="secondary" data-act="exp" data-f="csv">CSV</button></div>`;
export const SHARE = '<svg viewBox="0 0 24 24" class="ico" aria-hidden="true"><path d="M12 15V3m0 0L8 7m4-4l4 4"/><path d="M7 10H6a2 2 0 00-2 2v7a2 2 0 002 2h12a2 2 0 002-2v-7a2 2 0 00-2-2h-1"/></svg>';
const P = () => cur().params;
act({
  'rep-shift': el => go('report', { day: addDays(P().day || ymd(), Number(el.dataset.n)) }, { replace: true }),
  'rep-pick': el => el.value && go('report', { day: el.value }, { replace: true }),
  'sh-kind': el => go('sheet', Object.assign({}, P(), { kind: el.dataset.k }), { replace: true }),
  'sh-key': el => { const p = Object.assign({}, P(), { key: el.dataset.k }); if (el.dataset.k === 'custom' && !p.from) [p.from, p.to] = rangeFor('30'); go('sheet', p, { replace: true }); },
  'sh-from': el => el.value && go('sheet', Object.assign({}, P(), { from: el.value }), { replace: true }),
  'sh-to': el => el.value && go('sheet', Object.assign({}, P(), { to: el.value }), { replace: true }),
  'exp-view': () => { if (lastDoc) viewPng(lastDoc.title, pngPages(lastDoc)); },
  'pv-zoom': el => { const v = document.querySelector('.png-view'); v.classList.toggle('zoom'); el.textContent = v.classList.contains('zoom') ? 'Fit to screen' : 'Zoom in'; },
  'pv-share': async el => { if (!viewing) return; el.disabled = true;
    try { const files = await Promise.all(viewing.map(p => new Promise(res => p.canvas.toBlob(b => res(new File([b], p.name, { type: 'image/png' })), 'image/png'))));
      const r = await shareFiles(files, viewing[0].name.replace(/\.png$/, '')); if (r !== 'cancelled') toast('PNG ready'); }
    catch (e) { console.error(e); toast('Export failed: ' + e.message); }
    el.disabled = false; },
  'exp': async el => { if (!lastDoc) return; el.disabled = true; await exportDoc(lastDoc, el.dataset.f); el.disabled = false; },
  'cr-key': el => { const p = Object.assign({}, P(), { key: el.dataset.k }); if (el.dataset.k === 'custom' && !p.from) [p.from, p.to] = [addDays(ymd(), -29), ymd()]; go('chemrep', p, { replace: true }); },
  'cr-from': el => el.value && go('chemrep', Object.assign({}, P(), { from: el.value }), { replace: true }),
  'cr-to': el => el.value && go('chemrep', Object.assign({}, P(), { to: el.value }), { replace: true }),
});

/** The PNG pages a document exports as: [{ canvas, name }] (card images are one page; tall docs may split). */
function pngPages(doc) {
  if (doc.cards) { const c = doc.cards(); return [{ canvas: c.canvas, name: c.file + '.png' }]; }
  const pages = renderPages(doc, { tall: true });
  return pages.map((canvas, i) => ({ canvas, name: `${doc.file}${pages.length > 1 ? '-p' + (i + 1) : ''}.png` }));
}
/** Show the exact PNG(s) that Share would send, full width, with Zoom and Share. */
let viewing = null, viewUrls = [];
function viewPng(title, pages) {
  viewing = pages; viewUrls.forEach(u => URL.revokeObjectURL(u)); viewUrls = [];
  openSheet(title, `<p class="muted small">This is the exact image that gets shared.${pages.length > 1 ? ` ${pages.length} images.` : ''}</p>
    <div class="png-view">${pages.map((p, i) => `<img id="pv${i}" alt="${esc(p.name)}">`).join('')}</div>
    <div class="btn-row"><button data-act="pv-share">${SHARE} Share PNG</button><button class="secondary" data-act="pv-zoom">Zoom in</button></div>`,
    { wide: true, onClose: () => { viewing = null; viewUrls.forEach(u => URL.revokeObjectURL(u)); viewUrls = []; } });
  pages.forEach((p, i) => p.canvas.toBlob(b => { const u = URL.createObjectURL(b); viewUrls.push(u); const img = document.getElementById('pv' + i); if (img) img.src = u; }, 'image/png'));
}

/** Share one rendered card image ({ canvas, file }) as a PNG. */
export async function shareCanvas({ canvas, file }) {
  try {
    const blob = await new Promise(res => canvas.toBlob(res, 'image/png'));
    const r = await shareFiles([new File([blob], file + '.png', { type: 'image/png' })], file);
    if (r !== 'cancelled') toast('PNG ready');
  } catch (e) { console.error(e); toast('Export failed: ' + e.message); }
}

/** Share a document as PNG (one tall image), PDF (letter pages) or CSV. */
export async function exportDoc(doc, f) {
  try {
    let files;
    if (f === 'png' && doc.cards) return await shareCanvas(doc.cards());
    if (f === 'csv') files = [new File([toCsv(doc)], doc.file + '.csv', { type: 'text/csv' })];
    else {
      const pages = renderPages(doc, { tall: f === 'png' });
      if (f === 'png') files = await Promise.all(pages.map((c, i) => new Promise(res => c.toBlob(b => res(new File([b], `${doc.file}${pages.length > 1 ? '-p' + (i + 1) : ''}.png`, { type: 'image/png' })), 'image/png'))));
      else files = [new File([toPdf(pages)], doc.file + '.pdf', { type: 'application/pdf' })];
    }
    const r = await shareFiles(files, doc.title);
    if (r !== 'cancelled') toast(f.toUpperCase() + ' ready');
  } catch (e) { console.error(e); toast('Export failed: ' + e.message); }
}

/* ---------- CSV ---------- */
export function toCsv(doc) {
  const q = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const out = [[doc.title], [doc.subtitle || '']];
  if (doc.summary) out.push([doc.summary.map(chipOf).map(c => c.t).join(' · ')]);
  doc.sections.forEach(s => { if (s.chart) { out.push([], [s.heading]); s.chart.series.forEach(se => se.pts.forEach(p => { const d = new Date(p.t); out.push([se.label, ymd(d), `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, p.v]); })); return; }
    out.push([]); if (s.heading) out.push([s.heading]); out.push(s.cols.map(c => c.label)); s.rows.forEach(r => out.push(r)); });
  return '﻿' + out.map(r => r.map(q).join(',')).join('\r\n');
}

/* ---------- canvas pages (landscape US Letter, 200 dpi) ---------- */
const PW = 2200, PH = 1700, M = 100, FONT = '-apple-system, "Helvetica Neue", Arial, sans-serif';
function wrap(ctx, text, w) {
  const words = String(text ?? '').split(/(\s+)/), lines = []; let line = '';
  for (const wd of words) {
    if (ctx.measureText(line + wd).width <= w || !line) { line += wd; continue; }
    lines.push(line.trimEnd()); line = wd.trimStart();
    while (ctx.measureText(line).width > w && line.length > 1) { let k = line.length; while (k > 1 && ctx.measureText(line.slice(0, k)).width > w) k--; lines.push(line.slice(0, k)); line = line.slice(k); }
  }
  if (line) lines.push(line.trimEnd());
  return lines.length ? lines : [''];
}
const LOGO = new Image(); LOGO.src = 'icon-192.png';
const NAVY = '#1C3557', INK = '#16202B', MUTED = '#667085', LINE = '#E1E5EA', ZEBRA = '#F7F8F6', FLAG_BG = '#FFE9BF', FLAG_INK = '#8A4B00';

/**
 * Draw the document onto canvases. Paged: landscape letter pages (for PDF).
 * tall: one long image (for PNG, easy to read on a phone), split only if it would be too big for iOS.
 */
export function renderPages(doc, { tall = false } = {}) {
  const PGH = tall ? 7200 : PH;
  const pages = []; let ctx, y;
  const fs = 29, lh = 38, pad = 14, BAND = 170, CH = 400;
  const newPage = () => {
    const c = document.createElement('canvas'); c.width = PW; c.height = PGH; pages.push(c);
    ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, PW, PGH); ctx.textBaseline = 'top';
    ctx.fillStyle = NAVY; ctx.fillRect(0, 0, PW, BAND);
    let tx = M; if (LOGO.complete && LOGO.naturalWidth) { ctx.drawImage(LOGO, M, 35, 100, 100); tx = M + 130; }
    ctx.fillStyle = '#fff'; ctx.font = `700 50px ${FONT}`; ctx.fillText(doc.title, tx, 40);
    ctx.fillStyle = '#C9D6E8'; ctx.font = `30px ${FONT}`; ctx.fillText(doc.subtitle || '', tx, 104);
    ctx.fillStyle = '#E07B00'; ctx.fillRect(0, BAND, PW, 6);
    y = BAND + 50;
    if (pages.length === 1 && doc.summary) {
      ctx.font = `600 28px ${FONT}`; let x = M;
      doc.summary.map(chipOf).forEach(c => { const w = ctx.measureText(c.t).width + 40;
        if (x + w > PW - M) { x = M; y += 68; }
        ctx.fillStyle = c.warn ? FLAG_BG : '#EDF1F6'; roundRect(ctx, x, y, w, 52, 26); ctx.fill();
        ctx.fillStyle = c.warn ? FLAG_INK : NAVY; ctx.fillText(c.t, x + 20, y + 12); x += w + 16; });
      y += 90;
    }
  };
  const heading = (t, cont) => { ctx.fillStyle = NAVY; ctx.font = `700 ${cont ? 30 : 34}px ${FONT}`; ctx.fillText(t + (cont ? ' (continued)' : ''), M, y); y += cont ? 48 : 54; };
  newPage();
  for (const s of doc.sections) {
    if (s.chart) {
      if (y + 54 + CH > PGH - M) newPage();
      if (s.heading) heading(s.heading);
      drawChart(ctx, M, y, PW - 2 * M, CH, s.chart, PRINT_THEME);
      y += CH + 44; continue;
    }
    const tw = PW - 2 * M, wsum = s.cols.reduce((a, c) => a + c.w, 0), cw = s.cols.map(c => c.w / wsum * tw);
    const header = () => {
      ctx.font = `700 ${fs - 5}px ${FONT}`;
      const hl = s.cols.map((c, i) => wrap(ctx, c.label.toUpperCase(), cw[i] - 2 * pad)), h = Math.max(...hl.map(l => l.length)) * (lh - 6) + 2 * pad;
      ctx.fillStyle = MUTED;
      let x = M; hl.forEach((l, i) => { l.forEach((t, k) => ctx.fillText(t, s.cols[i].align === 'r' ? x + cw[i] - pad - ctx.measureText(t).width : x + pad, y + pad + k * (lh - 6))); x += cw[i]; });
      y += h; ctx.fillStyle = NAVY; ctx.fillRect(M, y - 3, tw, 3);
    };
    if (y > PGH - M - 220) newPage();
    if (s.heading) heading(s.heading);
    if (!s.rows.length) { ctx.fillStyle = MUTED; ctx.font = `italic ${fs}px ${FONT}`; ctx.fillText('Nothing logged.', M, y); y += lh + 30; continue; }
    header();
    s.rows.forEach((r, ri) => {
      const total = s.totalRow && ri === s.rows.length - 1;
      ctx.font = `${total ? '700 ' : ''}${fs}px ${FONT}`;
      const cl = r.map((c, i) => wrap(ctx, c, cw[i] - 2 * pad)), h = Math.max(...cl.map(l => l.length)) * lh + 2 * pad - 8;
      if (y + h > PGH - M) { newPage(); if (s.heading) heading(s.heading, true); header(); ctx.font = `${total ? '700 ' : ''}${fs}px ${FONT}`; }
      if (ri % 2 && !total) { ctx.fillStyle = ZEBRA; ctx.fillRect(M, y, tw, h); }
      let x = M;
      cl.forEach((l, i) => {
        const flag = s.flagCells && s.flagCells.has(`${ri}:${i}`);
        if (flag) { ctx.fillStyle = FLAG_BG; ctx.fillRect(x + 2, y + 2, cw[i] - 4, h - 4); }
        ctx.fillStyle = flag ? FLAG_INK : INK; ctx.font = `${flag || total ? '700 ' : ''}${fs}px ${FONT}`;
        l.forEach((t, k) => ctx.fillText(t, s.cols[i].align === 'r' ? x + cw[i] - pad - ctx.measureText(t).width : x + pad, y + pad + k * lh)); x += cw[i]; });
      ctx.strokeStyle = total ? NAVY : LINE; ctx.lineWidth = total ? 3 : 2; ctx.beginPath(); ctx.moveTo(M, total ? y : y + h); ctx.lineTo(M + tw, total ? y : y + h); ctx.stroke();
      y += h;
    });
    y += 44;
  }
  if (tall) { // trim the last image to its content
    const last = pages[pages.length - 1], c = document.createElement('canvas'); c.width = PW; c.height = Math.min(PGH, Math.max(y + 60, 700));
    c.getContext('2d').drawImage(last, 0, 0); pages[pages.length - 1] = c;
  }
  const stamp = 'NWH Log · generated ' + new Date().toLocaleString('en-US', { hourCycle: 'h23' });
  pages.forEach((c, i) => { const x = c.getContext('2d'); x.fillStyle = MUTED; x.font = `24px ${FONT}`; x.textBaseline = 'alphabetic';
    x.fillText(stamp, M, c.height - 40); if (pages.length > 1) { const t = `Page ${i + 1} of ${pages.length}`; x.fillText(t, PW - M - x.measureText(t).width, c.height - 40); } });
  return pages;
}

/* ---------- trend chart (canvas; used for exports and on screen) ---------- */
const PRINT_THEME = { fs: 24, lw: 4, dot: 7, ink: INK, muted: MUTED, line: LINE, band: 'rgba(46,125,50,.11)', bandLine: '#2E7D32', colors: [NAVY, '#E07B00'], mark: '#7B4FB8', bad: '#C62828', bg: '#fff' };
function niceStep(x) { const p = Math.pow(10, Math.floor(Math.log10(x))), m = x / p; return (m < 1.5 ? 1 : m < 3 ? 2 : m < 7 ? 5 : 10) * p; }

/** c = { t0, t1, dec, band: { min, max } | null, series: [{ label, pts: [{ t, v, out }] }], marks: [{ t, label }] } */
export function drawChart(ctx, X, Y, W, H, c, th) {
  const f = th.fs, font = w => `${w || ''} ${f}px ${FONT}`;
  ctx.save(); ctx.textBaseline = 'middle';
  const vals = c.series.flatMap(s => s.pts.map(p => p.v)), b = c.band || {};
  const edges = [b.min, b.max].filter(v => v != null);
  let lo = Math.min(...vals, ...edges), hi = Math.max(...vals, ...edges);
  if (!isFinite(lo)) { lo = 0; hi = 1; }
  const padv = (hi - lo) * 0.15 || Math.abs(hi) * 0.1 || 1; lo -= padv; hi += padv;
  if (lo < 0 && Math.min(...vals, ...edges) >= 0) lo = 0;
  const step = niceStep((hi - lo) / 4), dec = Math.max(0, -Math.floor(Math.log10(step)));
  ctx.font = font(); const labW = Math.max(...[lo, hi].map(v => ctx.measureText(fmtNum(v, dec)).width)) + f * 0.8;
  const px = X + labW, py = Y + f * 2.2, pw = W - labW - f * 0.6, ph = H - f * 2.2 - f * 2;
  const xs = t => px + (t - c.t0) / Math.max(1, c.t1 - c.t0) * pw, ys = v => py + ph - (v - lo) / (hi - lo) * ph;
  // legend
  let lx = X; ctx.font = font('600');
  c.series.forEach((s, i) => { ctx.fillStyle = th.colors[i % th.colors.length]; ctx.fillRect(lx, Y + f * 0.4, f * 1.2, f * 0.36); lx += f * 1.6;
    ctx.fillStyle = th.ink; ctx.fillText(s.label, lx, Y + f * 0.6); lx += ctx.measureText(s.label).width + f * 1.2; });
  if (c.band) { ctx.fillStyle = th.band; ctx.fillRect(lx, Y + f * 0.1, f * 1.2, f); ctx.strokeStyle = th.bandLine; ctx.lineWidth = th.lw / 2; ctx.strokeRect(lx, Y + f * 0.1, f * 1.2, f); lx += f * 1.6;
    ctx.fillStyle = th.ink; ctx.fillText('Target', lx, Y + f * 0.6); lx += ctx.measureText('Target').width + f * 1.2; }
  if (c.marks.length) { ctx.strokeStyle = th.mark; ctx.lineWidth = th.lw / 2; ctx.setLineDash([f * 0.3, f * 0.25]); ctx.beginPath(); ctx.moveTo(lx + f * 0.6, Y); ctx.lineTo(lx + f * 0.6, Y + f * 1.2); ctx.stroke(); ctx.setLineDash([]);
    lx += f * 1.4; ctx.fillStyle = th.ink; ctx.fillText('Adjustment', lx, Y + f * 0.6); }
  // band + grid
  if (c.band) {
    const top = b.max != null ? ys(b.max) : py, bot = b.min != null ? ys(b.min) : py + ph;
    ctx.fillStyle = th.band; ctx.fillRect(px, Math.max(py, top), pw, Math.min(py + ph, bot) - Math.max(py, top));
  }
  ctx.font = font(); ctx.lineWidth = Math.max(1, th.lw / 3);
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) {
    const yy = ys(v); ctx.strokeStyle = th.line; ctx.beginPath(); ctx.moveTo(px, yy); ctx.lineTo(px + pw, yy); ctx.stroke();
    ctx.fillStyle = th.muted; ctx.textAlign = 'right'; ctx.fillText(fmtNum(v, dec), px - f * 0.4, yy);
  }
  if (c.band) { ctx.strokeStyle = th.bandLine; ctx.lineWidth = th.lw / 2; ctx.setLineDash([f * 0.4, f * 0.3]);
    [b.min, b.max].filter(v => v != null).forEach(v => { const yy = ys(v); ctx.beginPath(); ctx.moveTo(px, yy); ctx.lineTo(px + pw, yy); ctx.stroke(); }); ctx.setLineDash([]); }
  // x axis: day labels
  const days = (c.t1 - c.t0) / 864e5, every = days <= 8 ? 1 : days <= 16 ? 2 : days <= 35 ? 7 : days <= 100 ? 14 : 30;
  ctx.fillStyle = th.muted; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  for (let i = 0; i <= days; i += every) { const d = new Date(c.t0); d.setDate(d.getDate() + i); const t = d.getTime(); if (t > c.t1) break;
    ctx.strokeStyle = th.line; ctx.beginPath(); ctx.moveTo(xs(t), py + ph); ctx.lineTo(xs(t), py + ph + f * 0.3); ctx.stroke();
    ctx.fillText(`${d.getMonth() + 1}/${d.getDate()}`, Math.min(px + pw - f, Math.max(px + f, xs(t))), py + ph + f * 0.5); }
  ctx.strokeStyle = th.muted; ctx.lineWidth = Math.max(1, th.lw / 3); ctx.beginPath(); ctx.moveTo(px, py + ph); ctx.lineTo(px + pw, py + ph); ctx.stroke();
  // adjustment markers
  ctx.save(); ctx.beginPath(); ctx.rect(px, Y, pw, H); ctx.clip();
  ctx.font = font('600'); ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  c.marks.forEach((m, i) => { const x = xs(m.t); ctx.strokeStyle = th.mark; ctx.lineWidth = th.lw / 2; ctx.setLineDash([f * 0.3, f * 0.25]);
    ctx.beginPath(); ctx.moveTo(x, py); ctx.lineTo(x, py + ph); ctx.stroke(); ctx.setLineDash([]);
    const t = m.label.length > 28 ? m.label.slice(0, 27) + '…' : m.label, w = ctx.measureText(t).width, tx = x + w + f * 0.6 > px + pw ? x - w - f * 0.4 : x + f * 0.3;
    ctx.fillStyle = th.bg; ctx.globalAlpha = .85; ctx.fillRect(tx - f * 0.15, py + f * 0.2 + (i % 2) * f * 1.3, w + f * 0.3, f * 1.15); ctx.globalAlpha = 1;
    ctx.fillStyle = th.mark; ctx.fillText(t, tx, py + f * 0.28 + (i % 2) * f * 1.3); });
  ctx.restore();
  // series
  c.series.forEach((s, i) => {
    const col = th.colors[i % th.colors.length], pts = [...s.pts].sort((a, b2) => a.t - b2.t);
    ctx.strokeStyle = col; ctx.lineWidth = th.lw; ctx.lineJoin = 'round'; ctx.beginPath();
    pts.forEach((p, k) => k ? ctx.lineTo(xs(p.t), ys(p.v)) : ctx.moveTo(xs(p.t), ys(p.v))); ctx.stroke();
    pts.forEach(p => { ctx.beginPath(); ctx.arc(xs(p.t), ys(p.v), th.dot, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill();
      if (p.out) { ctx.beginPath(); ctx.arc(xs(p.t), ys(p.v), th.dot * 1.9, 0, Math.PI * 2); ctx.strokeStyle = th.bad; ctx.lineWidth = th.lw * 0.7; ctx.stroke(); } });
  });
  if (!vals.length) { ctx.fillStyle = th.muted; ctx.font = font('italic'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('No tests in this range', px + pw / 2, py + ph / 2); }
  ctx.restore();
}

/** Draw the doc's charts into the <canvas data-chart> elements shown on screen, in the current colours. */
export function drawCharts(root, doc) {
  const css = getComputedStyle(document.documentElement), v = n => css.getPropertyValue(n).trim(), dpr = window.devicePixelRatio || 1;
  const dark = document.documentElement.dataset.theme === 'dark';
  root.querySelectorAll('canvas[data-chart]').forEach(cv => {
    const s = doc.sections[Number(cv.dataset.chart)]; if (!s || !s.chart) return;
    const w = cv.clientWidth || 320, h = 230; cv.width = w * dpr; cv.height = h * dpr; cv.style.height = h + 'px';
    const ctx = cv.getContext('2d'); ctx.clearRect(0, 0, cv.width, cv.height);
    drawChart(ctx, 0, 0, cv.width, cv.height, s.chart, { fs: 11.5 * dpr, lw: 2.2 * dpr, dot: 3.4 * dpr, ink: v('--text'), muted: v('--muted'), line: v('--line'),
      band: dark ? 'rgba(108,192,112,.13)' : 'rgba(46,125,50,.10)', bandLine: v('--ok'), colors: [v('--navy'), v('--accent') || '#E07B00'], mark: dark ? '#C3A6F0' : '#7B4FB8', bad: v('--bad'), bg: v('--card') });
  });
}

function roundRect(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }

/* ---------- minimal PDF: one JPEG image per landscape letter page ---------- */
export function toPdf(pages) {
  const enc = new TextEncoder(), parts = [], offsets = [];
  let len = 0;
  const push = p => { const b = typeof p === 'string' ? enc.encode(p) : p; parts.push(b); len += b.length; };
  const obj = (n, body) => { offsets[n] = len; push(`${n} 0 obj\n`); body(); push('\nendobj\n'); };
  const jpgs = pages.map(c => { const b = atob(c.toDataURL('image/jpeg', 0.9).split(',')[1]); const a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; });
  const n = pages.length, W = 792, H = 612;
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => push(`<< /Type /Pages /Count ${n} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`));
  pages.forEach((c, i) => {
    const p = 3 + i * 3, content = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
    obj(p, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${p + 2} 0 R >> >> /Contents ${p + 1} 0 R >>`));
    obj(p + 1, () => push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
    obj(p + 2, () => { push(`<< /Type /XObject /Subtype /Image /Width ${c.width} /Height ${c.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpgs[i].length} >>\nstream\n`); push(jpgs[i]); push('\nendstream'); });
  });
  const xref = len, count = 3 + n * 3;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let i = 1; i < count; i++) push(String(offsets[i]).padStart(10, '0') + ' 00000 n \n');
  push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}
