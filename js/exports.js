// Reports: daily report and range spreadsheets, shown on screen and exported as PNG, PDF or CSV.
import { S } from './store.js';
import { route, act, go, cur } from './ui.js';
import { esc, ymd, addDays, mdy, md, longDate, fmtNum, decOf, parseYmd, shareFiles, toast } from './util.js';
import { meters, items, series, compare, dayFlags } from './meters.js';
import { progress } from './today.js';

/* A document is { title, subtitle, sections: [{ heading, cols: [{ label, w, align }], rows: [[cell]], flagRows: Set<index> }] } */

const U = () => S().settings.units;
const inDay = (l, day) => l.filter(r => r.date === day).sort((a, b) => (a.time || '').localeCompare(b.time || ''));

export function dailyDoc(day) {
  const d = (S().days[day] || {}).items || {}, set = S().settings;
  const sections = [];
  const plain = items().filter(i => !i.meter), doneN = plain.filter(i => d[i.id] && d[i.id].done).length;
  sections.push({ heading: `Checklist (${doneN}/${plain.length} done)`, cols: [{ label: 'Item', w: 4 }, { label: 'Done', w: 1 }, { label: 'Time', w: 1 }, { label: 'Note', w: 4 }],
    rows: plain.map(i => { const r = d[i.id] || {}; return [i.label, r.done ? '✓' : '', r.time || '', r.note || '']; }) });
  const mf = new Set();
  sections.push({ heading: 'Meter readings', cols: [{ label: 'Meter', w: 3 }, { label: 'Reading', w: 2, align: 'r' }, { label: 'Read at', w: 2 }, { label: 'Used / ran', w: 3 }, { label: 'Note / check', w: 4 }],
    rows: meters().map((m, i) => { const r = d[m.id] || {}, c = compare(m.id, day); if (c && c.flags.length) mf.add(i);
      return [m.label, r.value != null ? fmtNum(r.value, Math.max(m.dec || 0, decOf(r.value))) : '', r.value != null ? `${md(r.readDate || day)} ${r.time || ''}` : '', c ? c.text : '', [r.note, ...(c ? c.flags.map(f => '! ' + f) : [])].filter(Boolean).join(' · ')]; }),
    flagRows: mf });
  const bl = inDay(S().boilerLog, day), nm = b => (set.boilers.find(x => x.id === b) || { name: b }).name;
  if (bl.length) sections.push({ heading: 'Boiler readings', cols: [{ label: 'Time', w: 1 }, { label: 'Boiler', w: 2 }, { label: `Pressure (${U().press})`, w: 2, align: 'r' }, { label: `Temp (${U().temp})`, w: 2, align: 'r' }, { label: `Feed (${U().feed})`, w: 2, align: 'r' }, { label: 'Status / note', w: 3 }],
    rows: bl.map(r => [r.time || '', nm(r.b), r.press != null ? fmtNum(r.press) : '', r.temp != null ? fmtNum(r.temp) : '', r.feed != null ? fmtNum(r.feed, 1) : '', [r.status, r.note].filter(Boolean).join(' · ')]) });
  const bo = inDay(S().blowoff, day);
  if (bo.length) sections.push({ heading: 'Blow-off valve', cols: [{ label: 'Time', w: 1 }, { label: 'Valve', w: 2 }, { label: 'Spoke', w: 2 }, { label: 'Note', w: 6 }], rows: bo.map(r => [r.time || '', r.valve, `${r.clock} o'clock`, r.note || '']) });
  const fan = inDay(S().fan, day);
  if (fan.length) sections.push({ heading: 'Fan speed', cols: [{ label: 'Time', w: 1 }, { label: 'Setting', w: 3 }, { label: 'Hz', w: 1, align: 'r' }, { label: 'Note', w: 5 }], rows: fan.map(r => [r.time || '', r.kind === 'ign' ? 'Ignition speed' : 'Full operating speed', fmtNum(r.hz, 2), r.note || '']) });
  const runs = S().runs.filter(r => r.date === day);
  runs.forEach(r => sections.push({ heading: `Procedure: ${r.name} (${r.time})`, cols: [{ label: 'Time', w: 1 }, { label: 'Step', w: 10 }], rows: r.steps.map(s => [s.time || '—', s.text]) }));
  return { title: `Daily report — ${longDate(day)}`, subtitle: [set.employer, set.operator && 'Operator: ' + set.operator].filter(Boolean).join(' · '), sections, file: `NWH-Daily-${day}` };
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
    return { title: 'Boiler log', subtitle: range, file: `NWH-Boiler-${from}-to-${to}`,
      sections: [{ heading: '', cols: [{ label: 'Date', w: 1.2 }, { label: 'Time', w: 1 }, { label: 'What', w: 2 }, { label: `Press (${U().press})`, w: 1.5, align: 'r' }, { label: `Temp (${U().temp})`, w: 1.5, align: 'r' }, { label: `Feed (${U().feed})`, w: 1.5, align: 'r' }, { label: 'Details', w: 5 }], rows }] };
  }
  if (kind === 'meters') {
    const ms = meters(), flags = new Set(), rows = [];
    days.forEach(day => {
      const d = (S().days[day] || {}).items || {};
      if (!ms.some(m => d[m.id] && d[m.id].value != null)) return;
      if (dayFlags(day).length) flags.add(rows.length);
      rows.push([md(day), ...ms.flatMap(m => { const r = d[m.id], c = compare(m.id, day); return [r && r.value != null ? fmtNum(r.value, Math.max(m.dec || 0, decOf(r.value))) : '', c && c.diff != null ? fmtNum(c.diff, m.hours ? 2 : 0) + (c.flags.length ? ' !' : '') : '']; })]);
    });
    const tot = ['Total', ...ms.flatMap(m => { const s = series(m.id).filter(r => r.day >= from && r.day <= to); const t = s.length > 1 ? s[s.length - 1].value - s[0].value : null; return ['', t != null ? fmtNum(t, m.hours ? 2 : 0) : '']; })];
    const short = l => l.replace(/ meter( reading)?$/i, '').replace(/ Gas Meter$/, ' gas').replace(/ hour$/i, ' hrs');
    return { title: 'Meter readings', subtitle: range, file: `NWH-Meters-${from}-to-${to}`,
      sections: [{ heading: '', cols: [{ label: 'Date', w: 1 }, ...ms.flatMap(m => [{ label: short(m.label), w: 1.6, align: 'r' }, { label: m.hours ? 'Ran' : 'Used', w: 1.1, align: 'r' }])], rows: rows.length ? [...rows, tot] : [], flagRows: flags }] };
  }
  // checklist
  const plain = items().filter(i => !i.meter);
  const rows = days.filter(d => S().days[d]).map(day => { const d = S().days[day].items || {}, p = progress(day);
    return [md(day), `${p.done}/${p.total}`, ...plain.map(i => d[i.id] && d[i.id].done ? '✓ ' + (d[i.id].time || '') : ''), plain.map(i => d[i.id] && d[i.id].note ? `${i.label}: ${d[i.id].note}` : '').filter(Boolean).join(' · ')]; });
  return { title: 'Daily checklist', subtitle: range, file: `NWH-Checklist-${from}-to-${to}`,
    sections: [{ heading: '', cols: [{ label: 'Date', w: 1 }, { label: 'Done', w: 0.9 }, ...plain.map(i => ({ label: i.label.replace(/ system check$/, ' check'), w: 1.3 })), { label: 'Notes', w: 3.5 }], rows }] };
}

/* ---------- on-screen ---------- */
function docHtml(doc) {
  return `<div class="doc"><h2>${esc(doc.title)}</h2>${doc.subtitle ? `<p class="muted">${esc(doc.subtitle)}</p>` : ''}
    ${doc.sections.map(s => `${s.heading ? `<h3>${esc(s.heading)}</h3>` : ''}${s.rows.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr>${s.cols.map(c => `<th class="${c.align || ''}">${esc(c.label)}</th>`).join('')}</tr></thead>
      <tbody>${s.rows.map((r, i) => `<tr class="${s.flagRows && s.flagRows.has(i) ? 'flag' : ''}">${r.map((c, j) => `<td class="${s.cols[j].align || ''}">${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '<p class="muted">Nothing logged.</p>'}`).join('')}</div>`;
}

function rangeFor(key) {
  const t = ymd(), d = parseYmd(t), ws = S().settings.weekStart ?? 1;
  if (key === 'week') return [addDays(t, -((d.getDay() - ws + 7) % 7)), t];
  if (key === '7') return [addDays(t, -6), t];
  if (key === '30') return [addDays(t, -29), t];
  if (key === 'month') return [t.slice(0, 8) + '01', t];
  if (key === 'lastmonth') { const f = new Date(d.getFullYear(), d.getMonth() - 1, 1); return [ymd(f), addDays(t.slice(0, 8) + '01', -1)]; }
  const all = Object.keys(S().days).sort(); return [all[0] || t, t];
}

let lastDoc = null;
route('report', {
  tab: 'more',
  render: ({ day = ymd() }) => {
    lastDoc = dailyDoc(day);
    return `<div class="date-nav"><button class="icon-btn" data-act="rep-shift" data-n="-1" aria-label="Previous day">‹</button><label class="date-lbl"><b>Daily report</b><span>${mdy(day)}</span><input type="date" value="${day}" data-change="rep-pick" aria-label="Pick a date"></label><button class="icon-btn" data-act="rep-shift" data-n="1" aria-label="Next day">›</button></div>
      ${exportBar()}${docHtml(lastDoc)}`;
  },
});
route('sheet', {
  tab: 'more',
  render: ({ kind = 'meters', key = '30', from, to }) => {
    if (key !== 'custom') [from, to] = rangeFor(key);
    lastDoc = rangeDoc(kind, from, to);
    return `<h1 class="scr-title">Spreadsheets</h1>
      <div class="seg">${[['meters', 'Meters'], ['checklist', 'Checklist'], ['boiler', 'Boiler log']].map(([k, l]) => `<button data-act="sh-kind" data-k="${k}" class="${kind === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="seg wrap">${[['week', 'This week'], ['7', 'Last 7'], ['30', 'Last 30'], ['month', 'This month'], ['lastmonth', 'Last month'], ['all', 'All'], ['custom', 'Custom']].map(([k, l]) => `<button data-act="sh-key" data-k="${k}" class="${key === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      ${key === 'custom' ? `<div class="grid2"><label>From<input type="date" value="${from}" data-change="sh-from"></label><label>To<input type="date" value="${to}" data-change="sh-to"></label></div>` : ''}
      ${exportBar()}${docHtml(lastDoc)}`;
  },
});
const exportBar = () => `<div class="btn-row export"><button class="secondary" data-act="exp" data-f="pdf">PDF</button><button class="secondary" data-act="exp" data-f="png">PNG</button><button class="secondary" data-act="exp" data-f="csv">CSV</button></div>`;
const P = () => cur().params;
act({
  'rep-shift': el => go('report', { day: addDays(P().day || ymd(), Number(el.dataset.n)) }, { replace: true }),
  'rep-pick': el => el.value && go('report', { day: el.value }, { replace: true }),
  'sh-kind': el => go('sheet', Object.assign({}, P(), { kind: el.dataset.k }), { replace: true }),
  'sh-key': el => { const p = Object.assign({}, P(), { key: el.dataset.k }); if (el.dataset.k === 'custom' && !p.from) [p.from, p.to] = rangeFor('30'); go('sheet', p, { replace: true }); },
  'sh-from': el => el.value && go('sheet', Object.assign({}, P(), { from: el.value }), { replace: true }),
  'sh-to': el => el.value && go('sheet', Object.assign({}, P(), { to: el.value }), { replace: true }),
  'exp': async el => {
    const f = el.dataset.f, doc = lastDoc; if (!doc) return;
    el.disabled = true;
    try {
      let files;
      if (f === 'csv') files = [new File([toCsv(doc)], doc.file + '.csv', { type: 'text/csv' })];
      else {
        const pages = renderPages(doc);
        if (f === 'png') files = await Promise.all(pages.map((c, i) => new Promise(res => c.toBlob(b => res(new File([b], `${doc.file}${pages.length > 1 ? '-p' + (i + 1) : ''}.png`, { type: 'image/png' })), 'image/png'))));
        else files = [new File([toPdf(pages)], doc.file + '.pdf', { type: 'application/pdf' })];
      }
      const r = await shareFiles(files, doc.title);
      if (r !== 'cancelled') toast(f.toUpperCase() + ' ready');
    } catch (e) { console.error(e); toast('Export failed: ' + e.message); }
    el.disabled = false;
  },
});

/* ---------- CSV ---------- */
export function toCsv(doc) {
  const q = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const out = [[doc.title], [doc.subtitle || '']];
  doc.sections.forEach(s => { out.push([]); if (s.heading) out.push([s.heading]); out.push(s.cols.map(c => c.label)); s.rows.forEach(r => out.push(r)); });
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
export function renderPages(doc) {
  const pages = []; let ctx, y;
  const fs = 30, lh = 38, pad = 12;
  const newPage = () => {
    const c = document.createElement('canvas'); c.width = PW; c.height = PH; pages.push(c);
    ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, PW, PH); ctx.textBaseline = 'top';
    ctx.fillStyle = '#1F3A5F'; ctx.font = `700 46px ${FONT}`; ctx.fillText(doc.title, M, M - 30);
    ctx.fillStyle = '#4A5568'; ctx.font = `28px ${FONT}`; ctx.fillText(doc.subtitle || '', M, M + 28);
    y = M + 90;
  };
  newPage();
  for (const s of doc.sections) {
    const tw = PW - 2 * M, wsum = s.cols.reduce((a, c) => a + c.w, 0), cw = s.cols.map(c => c.w / wsum * tw);
    const header = () => {
      ctx.font = `700 ${fs - 4}px ${FONT}`;
      const hl = s.cols.map((c, i) => wrap(ctx, c.label, cw[i] - 2 * pad)), h = Math.max(...hl.map(l => l.length)) * (lh - 4) + 2 * pad;
      ctx.fillStyle = '#E8EDF4'; ctx.fillRect(M, y, tw, h); ctx.fillStyle = '#1F3A5F';
      let x = M; hl.forEach((l, i) => { l.forEach((t, k) => ctx.fillText(t, s.cols[i].align === 'r' ? x + cw[i] - pad - ctx.measureText(t).width : x + pad, y + pad + k * (lh - 4))); x += cw[i]; });
      y += h;
    };
    if (y > PH - M - 200) newPage();
    if (s.heading) { ctx.fillStyle = '#1F3A5F'; ctx.font = `700 34px ${FONT}`; ctx.fillText(s.heading, M, y); y += 52; }
    if (!s.rows.length) { ctx.fillStyle = '#6B7686'; ctx.font = `italic ${fs}px ${FONT}`; ctx.fillText('Nothing logged.', M, y); y += lh + 24; continue; }
    header();
    s.rows.forEach((r, ri) => {
      ctx.font = `${fs}px ${FONT}`;
      const cl = r.map((c, i) => wrap(ctx, c, cw[i] - 2 * pad)), h = Math.max(...cl.map(l => l.length)) * lh + 2 * pad - 8;
      if (y + h > PH - M) { newPage(); if (s.heading) { ctx.fillStyle = '#1F3A5F'; ctx.font = `700 30px ${FONT}`; ctx.fillText(s.heading + ' (cont.)', M, y); y += 46; } header(); ctx.font = `${fs}px ${FONT}`; }
      const flag = s.flagRows && s.flagRows.has(ri);
      if (flag) { ctx.fillStyle = '#FFF4DC'; ctx.fillRect(M, y, tw, h); } else if (ri % 2) { ctx.fillStyle = '#F6F8FB'; ctx.fillRect(M, y, tw, h); }
      ctx.fillStyle = '#1A202C';
      let x = M; cl.forEach((l, i) => { l.forEach((t, k) => ctx.fillText(t, s.cols[i].align === 'r' ? x + cw[i] - pad - ctx.measureText(t).width : x + pad, y + pad + k * lh)); x += cw[i]; });
      ctx.strokeStyle = '#D5DCE6'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(M, y + h); ctx.lineTo(M + tw, y + h); ctx.stroke();
      y += h;
    });
    y += 40;
  }
  const stamp = 'Generated ' + new Date().toLocaleString('en-US', { hourCycle: 'h23' });
  pages.forEach((c, i) => { const x = c.getContext('2d'); x.fillStyle = '#6B7686'; x.font = `24px ${FONT}`; x.textBaseline = 'alphabetic';
    x.fillText(stamp, M, PH - 50); const t = `Page ${i + 1} of ${pages.length}`; x.fillText(t, PW - M - x.measureText(t).width, PH - 50); });
  return pages;
}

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
