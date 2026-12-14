// Meter readings: history, usage between reads, and sanity checks (lower values, impossible run time, bad read dates).
import { S } from './store.js';
import { addDays, daysBetween, fmtNum, md, round2, stampMs, ymd, pad2 } from './util.js';

/** Boiler 2's gas meter reads in cubic feet; the main meter in CCF (100 ft³). */
export const B2_PER_CCF = 100;
export const items = () => S().settings.checklist;
export const meters = () => { const all = items().filter(i => i.meter); return S().settings.meterOrder.map(id => all.find(i => i.id === id)).filter(Boolean); };
export const plainItems = () => items().filter(i => !i.meter);
export const meterDef = id => items().find(i => i.id === id);

/** Volume for a count-type meter with a factor (day bin: 1 cycle = 0.5 ft³), e.g. '20 ft³'; '' when the meter has none. */
export const vol = (def, n) => def && def.per && n != null ? `${fmtNum(round2(n * def.per), Number.isInteger(round2(n * def.per)) ? 0 : 1)} ${def.perUnit || ''}`.trim() : '';

/** All readings for a meter, ordered by log day. */
export function series(id) {
  const out = [];
  for (const day of Object.keys(S().days).sort()) {
    const r = (S().days[day].items || {})[id];
    if (r && r.value != null && r.value !== '' && !isNaN(r.value)) out.push({ day, value: Number(r.value), date: r.readDate || day, time: r.time || '', reviewed: !!r.reviewed, entered: r.entered || null, later: !!r.later });
  }
  return out;
}

const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** Typical usage per day, from consecutive-day reads only (ignores gaps). */
export function typicalPerDay(id, ser = series(id)) {
  const per = [];
  for (let i = 1; i < ser.length; i++) {
    const gap = daysBetween(ser[i - 1].date, ser[i].date);
    if (gap === 1) { const d = ser[i].value - ser[i - 1].value; if (d >= 0) per.push(d); }
  }
  return median(per);
}

/**
 * Compare the reading logged on `day` with the previous reading.
 * Returns null when there is no reading that day, else
 * { cur, prev, diff, hours (elapsed between reads or null), text, flags: [string] }.
 */
export function compare(id, day, ser = series(id)) {
  const def = meterDef(id); if (!def) return null;
  const i = ser.findIndex(r => r.day === day); if (i < 0) return null;
  const cur = ser[i], prev = ser[i - 1] || null, flags = [];
  const badStamp = r => Math.abs(daysBetween(r.day, r.date)) > 1;

  if (badStamp(cur)) flags.push(`Read date ${md(cur.date)} is more than a day from the log day ${md(day)}`);
  if (!prev) return { cur, prev, diff: null, hours: null, text: 'First reading', flags: cur.reviewed ? [] : flags, reviewed: !!cur.reviewed };

  const diff = round2(cur.value - prev.value);
  // A previous read with an impossible date can't be trusted for elapsed time; don't let one bad stamp flag the next day too.
  const a = badStamp(prev) ? null : stampMs(prev.date, prev.time), b = stampMs(cur.date, cur.time);
  const hours = a != null && b != null ? round2((b - a) / 36e5) : null;
  const dayGap = daysBetween(prev.date, cur.date);

  if (cur.date < prev.date || (hours != null && hours <= 0)) flags.push(`Read ${md(cur.date)}${cur.time ? ' ' + cur.time : ''} is not after the previous read ${md(prev.date)}${prev.time ? ' ' + prev.time : ''}`);
  // Two different log days read within the hour almost always means one read date is wrong (e.g. "Next day" picked by mistake).
  if (hours != null && hours > 0 && hours < 1 && prev.day !== cur.day) flags.push(`Read only ${Math.round(hours * 60)} min after the reading for log day ${md(prev.day)} — one of the read dates is probably wrong`);
  if (diff < 0) flags.push(`Lower than the previous reading (${fmtNum(prev.value, def.dec || 0)} on ${md(prev.date)}) — typo or meter rollover?`);
  if (def.hours && hours != null && hours > 0 && diff > hours + 0.25) flags.push(`Ran ${fmtNum(diff, 2)} hrs but only ${fmtNum(hours, 1)} hrs passed between reads`);
  if (!def.hours && diff > 0) {
    const typ = typicalPerDay(id, ser), span = hours != null && hours > 0 ? hours / 24 : Math.max(dayGap, 1);
    if (typ && span < 0.25 && diff > typ * Math.max(span, 0.05) * 4 + typ * 0.1) flags.push(`Used ${fmtNum(diff)}${def.per ? ' ' + (def.count || 'counts') : ''} in only ${fmtNum(hours, 1)} hrs (typical is ${fmtNum(typ)}/day) — check the read date`);
    // 4.30: much more than normal over a normal gap (e.g. a typo with an extra digit). Needs some history first.
    else if (typ && span >= 0.25 && ser.length >= 6 && diff > typ * span * 3 + typ * 0.5) flags.push(`Used ${fmtNum(diff)}${def.per ? ' ' + (def.count || 'counts') : ''} over ${span < 1.5 ? `${fmtNum(span * 24, 0)} hrs` : `${fmtNum(span, 1)} days`} — about ${fmtNum(diff / (typ * span), 0)}× the typical ${fmtNum(typ)}/day. Typo?`);
  }

  const over = hours != null ? ` over ${fmtNum(hours, 1)} hrs` : dayGap > 1 ? ` since ${md(prev.date)}` : '';
  const text = def.hours ? `Ran ${fmtNum(diff, 2)} hrs${over}` : def.per ? `Used ${fmtNum(diff)} ${def.count || 'counts'} = ${vol(def, diff)}${over}` : `Used ${fmtNum(diff)}${over}`;
  return { cur, prev, diff, hours, text, flags: cur.reviewed ? [] : flags, reviewed: cur.reviewed && flags.length > 0 };
}

/** Every flagged reading, newest first. */
export function allFlags() {
  const out = [];
  for (const m of meters()) {
    const ser = series(m.id);
    for (const r of ser) { const c = compare(m.id, r.day, ser); if (c && c.flags.length) out.push({ id: m.id, label: m.label, day: r.day, flags: c.flags }); }
  }
  return out.sort((a, b) => b.day.localeCompare(a.day));
}

/** Flags for one day (all meters). */
export function dayFlags(day) {
  return meters().flatMap(m => { const c = compare(m.id, day); return c ? c.flags.map(f => ({ id: m.id, label: m.label, text: f })) : []; });
}

export const nextDay = d => addDays(d, 1);

/**
 * 'Entered later 12/10 17:05' when a reading was typed in well after it was read (an "Earlier" session,
 * or a reading fixed afterwards), else ''. `entered` is when it was saved (ms), `later` the session mark.
 */
export function lateText(entered, later, date, time) {
  if (!entered) return '';
  const st = stampMs(date, time), e = new Date(entered);
  const late = later || (st != null ? entered - st > 3600e3 : ymd(e) > date);
  return late ? `Entered later ${md(ymd(e))} ${pad2(e.getHours())}:${pad2(e.getMinutes())}` : '';
}
