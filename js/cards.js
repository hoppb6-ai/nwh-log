// "Card" PNG exports: one card per day in a 3-column grid, like the original NWH Meter Readings image.
import { S } from './store.js';
import { items, series, compare, vol } from './meters.js';
import { fmtNum, decOf, addDays } from './util.js';
import { tests, records, adjustments, chemLevel, fmtV, target, unitOf, label, adjText } from './chem.js';

const FONT = '-apple-system, "Helvetica Neue", Arial, sans-serif';
const W = 1020, MX = 24, GAP = 12, COLS = 3, CW = (W - 2 * MX - GAP * (COLS - 1)) / COLS, PADX = 14;
const C = { navy: '#1C3557', ink: '#1D2733', muted: '#5F6B7A', faint: '#8A94A3', line: '#E6E8EB', border: '#DADFE5', head2: '#DCE4EF',
  green: '#12805C', purple: '#5B3FD6', red: '#C62828', amber: '#A85F00', adj: '#6B45B0' };
const f = (w, px) => `${w} ${px}px ${FONT}`;
const mmdd = d => d.slice(5);
const hm = h => { const m = Math.round(h * 60); return `${Math.floor(m / 60)}h${m % 60 ? ` ${String(m % 60).padStart(2, '0')}m` : ''}`; };

function wrapText(ctx, text, w) {
  const out = []; let line = '';
  for (const word of String(text).split(' ')) { const t = line ? line + ' ' + word : word; if (ctx.measureText(t).width > w && line) { out.push(line); line = word; } else line = t; }
  if (line) out.push(line); return out;
}

/** Shared page: header band, card grid, key. cards: [{ day, time, rows: [{ value, right, rightColor, sub, subColor }], notes: [text] }] */
function page({ title, lines, right, cards, key, legend, foot, badges = false }) {
  // measure
  const mctx = document.createElement('canvas').getContext('2d');
  const cardH = cards.map(c => { let h = 64 + 8; c.rows.forEach(r => { h += r.sub ? 68 : 44; });
    mctx.font = f('600', 14); c.noteLines = c.notes.flatMap(n => wrapText(mctx, n, CW - 2 * PADX)); h += c.noteLines.length ? c.noteLines.length * 19 + 10 : 0; return h + 6; });
  const rowsH = []; for (let i = 0; i < cards.length; i += COLS) rowsH.push(Math.max(...cardH.slice(i, i + COLS)));
  const HEAD = 158, keyRows = Math.ceil(key.length / 2);
  const H = HEAD + 26 + rowsH.reduce((a, b) => a + b + GAP, 0) + (cards.length ? 0 : 60) + 30 + 34 + keyRows * 36 + 44 + (foot ? 52 : 0) + 20;
  const scale = Math.min(2, Math.sqrt(15.5e6 / (W * H)));
  const cv = document.createElement('canvas'); cv.width = Math.round(W * scale); cv.height = Math.round(H * scale);
  const ctx = cv.getContext('2d'); ctx.scale(scale, scale); ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  // header
  ctx.fillStyle = C.navy; ctx.fillRect(0, 0, W, HEAD);
  ctx.fillStyle = '#fff'; ctx.font = f('700', 40); ctx.fillText(title, MX, 64);
  ctx.font = f('400', 22); ctx.fillStyle = C.head2;
  lines.forEach((t, i) => ctx.fillText(t, MX, 104 + i * 32));
  ctx.textAlign = 'right'; right.forEach((t, i) => ctx.fillText(t, W - MX, 104 + i * 32)); ctx.textAlign = 'left';
  // cards
  let y = HEAD + 26;
  if (!cards.length) { ctx.fillStyle = C.muted; ctx.font = f('italic 400', 22); ctx.fillText('Nothing logged in this range.', MX, y + 30); y += 60; }
  rowsH.forEach((rh, ri) => {
    cards.slice(ri * COLS, ri * COLS + COLS).forEach((c, ci) => {
      const x = MX + ci * (CW + GAP);
      ctx.fillStyle = '#fff'; ctx.strokeStyle = C.border; ctx.lineWidth = 1.5; rr(ctx, x, y, CW, rh, 10); ctx.fill(); ctx.stroke();
      // date pill + time
      ctx.font = f('700', 26); const pw = ctx.measureText(mmdd(c.day)).width + 40;
      ctx.strokeStyle = C.navy; ctx.lineWidth = 2.2; rr(ctx, x + 16, y + 18, pw, 40, 20); ctx.stroke();
      ctx.fillStyle = C.navy; ctx.fillText(mmdd(c.day), x + 36, y + 47);
      if (c.time) { ctx.fillStyle = C.ink; ctx.font = f('700', 21); ctx.fillText(c.time, x + pw + 26, y + 46);
        const tw = ctx.measureText(c.time).width; ctx.fillStyle = C.muted; ctx.font = f('400', 15); ctx.fillText(c.timeLabel || 'read time', x + pw + 34 + tw, y + 45); }
      let ry = y + 72;
      c.rows.forEach((r, k) => {
        const h = r.sub ? 68 : 44;
        if (k) { ctx.strokeStyle = C.line; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x + PADX, ry); ctx.lineTo(x + CW - PADX, ry); ctx.stroke(); }
        const vx = badges ? x + PADX + 34 : x + PADX;
        if (badges) badge(ctx, k + 1, x + PADX + 13, ry + 23);
        ctx.fillStyle = r.valueColor || C.ink; ctx.font = f('700', 27); ctx.fillText(r.value, vx, ry + 32);
        if (r.unit) { const vw = ctx.measureText(r.value).width; ctx.fillStyle = C.muted; ctx.font = f('600', 15); ctx.fillText(r.unit, vx + vw + 5, ry + 31); }
        ctx.textAlign = 'right'; ctx.fillStyle = r.rightColor || C.green; ctx.font = f('700', 20); ctx.fillText(r.right, x + CW - PADX, ry + 31);
        if (r.sub) { ctx.fillStyle = r.subColor || C.muted; ctx.font = f('600', 18); ctx.fillText(r.sub, x + CW - PADX, ry + 56); }
        ctx.textAlign = 'left'; ry += h;
      });
      if (c.noteLines.length) { ry += 4; ctx.fillStyle = C.adj; ctx.font = f('600', 14); c.noteLines.forEach(t => { ry += 19; ctx.fillText(t, x + PADX, ry); }); }
    });
    y += rh + GAP;
  });
  // key
  y += 18; ctx.strokeStyle = C.line; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(MX, y); ctx.lineTo(W - MX, y); ctx.stroke();
  y += 36; ctx.fillStyle = C.navy; ctx.font = f('700', 21); ctx.fillText(badges ? 'KEY · the number beside each reading' : 'KEY · readings top to bottom in each day', MX, y);
  key.forEach((t, i) => { const kx = MX + (i % 2) * (W - 2 * MX) / 2, ky = y + 36 + Math.floor(i / 2) * 36;
    ctx.font = f('400', 20); ctx.fillStyle = C.ink;
    if (badges) { badge(ctx, i + 1, kx + 13, ky - 7); ctx.font = f('400', 20); ctx.fillStyle = C.ink; ctx.fillText(t, kx + 34, ky); }
    else ctx.fillText(`${i + 1}. ${t}`, kx, ky); });
  y += 36 + keyRows * 36 + 6;
  let lx = MX; legend.forEach(([sym, col, txt]) => { ctx.font = f('700', 19); ctx.fillStyle = col; ctx.fillText(sym, lx, y); lx += ctx.measureText(sym).width + 6;
    ctx.font = f('400', 19); ctx.fillStyle = C.ink; ctx.fillText(txt, lx, y); lx += ctx.measureText(txt).width + 22; });
  if (foot) { ctx.fillStyle = C.muted; ctx.font = f('400', 16); wrapText(ctx, foot, W - 2 * MX).forEach((t, i) => ctx.fillText(t, MX, y + 32 + i * 22)); }
  return cv;
}
/** Numbered circle that matches a reading to its line in the key. */
function badge(c, n, cx, cy) {
  c.fillStyle = C.navy; c.beginPath(); c.arc(cx, cy, 13, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#fff'; c.font = f('700', n > 9 ? 13 : 15); c.textAlign = 'center'; c.fillText(String(n), cx, cy + 5); c.textAlign = 'left';
}
function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }

const days = (from, to) => { const l = []; for (let d = from; d <= to; d = addDays(d, 1)) l.push(d); return l; };
const generated = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `Generated ${p(d.getMonth() + 1)}/${p(d.getDate())}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`; };
const mdy = d => `${d.slice(5, 7)}/${d.slice(8, 10)}/${d.slice(0, 4)}`;

/** Meter readings, one card per day that has readings (checklist order, like the original). */
export function meterCards(from, to) {
  const set = S().settings, ms = items().filter(i => i.meter), all = days(from, to);
  const sers = Object.fromEntries(ms.map(m => [m.id, series(m.id)]));
  const cards = all.map(day => {
    const d = (S().days[day] || {}).items || {};
    if (!ms.some(m => d[m.id] && d[m.id].value != null)) return null;
    const times = ms.map(m => d[m.id] && d[m.id].value != null ? d[m.id].time : '').filter(Boolean); // first meter read, like the original
    return { day, time: times[0] || '', notes: [], rows: ms.map(m => {
      const r = d[m.id], c = compare(m.id, day, sers[m.id]), dec = m.dec || 0;
      if (!r || r.value == null) return { value: '—', valueColor: C.faint, right: 'not read', rightColor: C.faint };
      const value = Number(r.value).toFixed(Math.max(dec, decOf(r.value)));
      if (!c || c.diff == null) return { value, right: '—', rightColor: C.faint };
      const flag = c.flags.length > 0, dd = m.hours ? (dec || 1) : 0;
      const right = flag ? `! ${c.diff > 0 ? '+' : ''}${fmtNum(c.diff, dd)}` : c.diff === 0 ? '○ 0' : `▲ +${fmtNum(c.diff, dd)}`;
      return { value, right, rightColor: flag ? C.red : c.diff === 0 ? C.purple : C.green,
        sub: m.hours ? (c.hours != null ? `in ${hm(c.hours)}` : 'in —') : m.per ? vol(m, c.diff) : null, subColor: flag ? C.red : C.muted };
    }) };
  }).filter(Boolean);
  return { file: `NWH-Meters-${from}-to-${to}`, canvas: page({ title: 'NWH Meter Readings',
    lines: [`${mdy(from)} – ${mdy(to)} · ${cards.length} day${cards.length === 1 ? '' : 's'} with readings`, set.operator ? `Operator: ${set.operator}` : ''].filter(Boolean),
    right: [generated(), set.employer || ''], cards, key: ms.map(m => m.label), badges: true,
    legend: [['▲ +n', C.green, 'used'], ['○ 0', C.purple, 'no use'], ['!', C.red, 'check (lower / too high / bad time)'], ['—', C.muted, 'no previous read']],
    foot: 'Hour meters: "in 20h 10m" = real time between that read and the previous one. Red if it ran longer than the time that passed (+0.25 h).' }) };
}

const STAT = { ok: ['✓ in range', C.green], low: ['▼ LOW', C.red], high: ['▲ HIGH', C.red], nearlow: ['● near low', C.amber], nearhigh: ['● near high', C.amber] };

/** Water chemistry, one card per day with a test (same look as the meter cards). */
export function chemCards(from, to) {
  const set = S().settings, T = tests(), recs = records(), adj = adjustments();
  const cards = days(from, to).map(day => {
    const r = recs.filter(x => x.date === day).pop(), a = adj.filter(x => x.date === day);
    if (!r && !a.length) return null;
    return { day, time: r ? r.time : '', timeLabel: 'test time', notes: [...a.map(x => `⚙ ${x.time || ''} ${adjText(x)}`.replace(/\s+/g, ' ')), ...(r && r.note ? [r.note] : [])],
      rows: r ? T.map(t => { const v = r.v[t.id], l = chemLevel(t, v);
        if (v == null || v === '') return { value: '—', valueColor: C.faint, right: 'not tested', rightColor: C.faint };
        const st = l.lv === 'ok' ? STAT.ok : l.lv === 'bad' ? STAT[l.dir] : STAT['near' + l.dir];
        return { value: fmtV(t, v), unit: unitOf(t), right: st[0], rightColor: st[1], valueColor: l.lv === 'bad' ? C.red : C.ink }; }) : [] };
  }).filter(Boolean);
  const n = cards.filter(c => c.rows.length).length;
  return { file: `NWH-Chem-${from}-to-${to}`, canvas: page({ title: 'NWH Water Chemistry',
    lines: [`${mdy(from)} – ${mdy(to)} · ${n} test${n === 1 ? '' : 's'}`, set.operator ? `Operator: ${set.operator}` : ''].filter(Boolean),
    right: [generated(), set.employer || ''], cards, key: T.map(t => `${label(t)} (${target(t)}${unitOf(t) ? ' ' + t.unit : ''})`),
    legend: [['✓', C.green, 'in range'], ['●', C.amber, 'near a limit'], ['▼▲', C.red, 'out of range'], ['⚙', C.adj, 'adjustment']],
    foot: 'Sulfite → oxygen scavenger · Conductivity → blowdown · Condensate pH → Vola-mene. Amber = within 10% of a limit.' }) };
}

/** Default range: start of last week through `to` (two weeks of cards). */
export function defaultFrom(to) {
  const ws = S().settings.weekStart ?? 1, d = new Date(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 1, Number(to.slice(8, 10)));
  return addDays(to, -((d.getDay() - ws + 7) % 7) - 7);
}
