// Species the sander is running and whether the walnut steamer is on. Both carry forward day to day until
// changed. The day bin cycle meter is averaged per species so you can see how much each one burns.
//
// The logic: the sander blows dust into the silo and the boiler burns from the silo, so what burns today was
// sanded days ago. A day only counts toward a species once that species has been running for longer than the
// silo lag (default 7 days), so the silo has turned over to it. Steamer days are kept apart, because steaming
// raises the steam load no matter what species is burning.
import { S, update } from './store.js';
import { act, render, cur } from './ui.js';
import { $, esc, md, ymd, addDays, fmtNum, openSheet, closeSheet, toast } from './util.js';
import { series, compare, meterDef } from './meters.js';
import { feedOffBetween } from './woodfeed.js';
import { stampMs } from './util.js';

// From the 'Choosing Firewood - BTU content by Species' printout: specific gravity at 12% MC and MBTU per cord.
// A cubic foot of dry dust weighs in proportion to specific gravity, so SG is the best guide to heat per ft³.
export const SPECIES_INFO = {
  'Hickory': { sg: 0.72, mbtu: 27.7, sheet: 'Hickory, Shagbark' }, 'White oak': { sg: 0.68, mbtu: 25.7, sheet: 'Oak, White' },
  'Hard maple': { sg: 0.60, mbtu: 24, sheet: 'Maple, Sugar' }, 'Red oak': { sg: 0.63, mbtu: 24, sheet: 'Oak, Red' },
  'White ash': { sg: 0.58, mbtu: 23.6, sheet: 'Ash, White' }, 'Bigleaf maple': { sg: 0.48, mbtu: 22.7, sheet: 'Maple, Bigleaf' },
  'Walnut': { sg: 0.55, mbtu: 20.2, sheet: 'Walnut, Black' }, 'Cherry': { sg: 0.50, mbtu: 20, sheet: 'Cherry' },
  'Soft maple': { sg: 0.51, mbtu: 18.7, sheet: 'Maple, Red' }, 'Alder': { sg: 0.43, mbtu: 17.2, sheet: 'Alder' },
  'Basswood': { sg: 0.37, mbtu: 13.8, sheet: 'Basswood' },
};
export const DEFAULT_SPECIES = ['Red oak', 'White oak', 'Hard maple', 'Soft maple', 'Walnut', 'Cherry', 'White ash', 'Hickory', 'Bigleaf maple', 'Alder', 'Basswood'];
const list = () => S().settings.species || DEFAULT_SPECIES;

/** The species running on `day`: that day's pick, or the latest earlier pick. { name, from } or null. */
export function speciesOn(day) {
  const days = Object.keys(S().days).filter(d => d <= day && S().days[d].species).sort();
  const d = days[days.length - 1];
  return d ? { name: S().days[d].species, from: d } : null;
}

/** Is the walnut steamer on for `day`? The latest on/off set on or before that day; off if never set. */
export function steamerOn(day) {
  const days = Object.keys(S().days).filter(d => d <= day && S().days[d].steamer != null).sort();
  const d = days[days.length - 1];
  return d ? { on: !!S().days[d].steamer, from: d } : { on: false, from: null };
}
export const lagDays = () => Number(S().settings.fuelLag ?? 7);

/**
 * Day bin use per species from back-to-back daily reads (18–30 hrs apart, no warnings).
 * Returns { rows: [{ name, days, perDay }], steam: { days, perDay } | null, skipped: { turnover, noSpecies } }.
 */
export function speciesStats() {
  const def = meterDef('daybin'), out = { rows: [], steam: null, skipped: { turnover: 0, noSpecies: 0, feedOff: 0 } }; if (!def) return out;
  const ser = series('daybin'), by = {}, steam = [], lag = lagDays();
  for (const r of ser) {
    const c = compare('daybin', r.day, ser);
    if (!c || c.diff == null || c.diff < 0 || c.flags.length || c.hours == null || c.hours < 18 || c.hours > 30) continue;
    const per = c.diff * 24 / c.hours;
    if (feedOffBetween(stampMs(c.prev.date, c.prev.time), stampMs(r.date, r.time))) { out.skipped.feedOff++; continue; } // ran on ring gas part of the day
    if (steamerOn(c.prev.day).on || steamerOn(r.day).on) { steam.push(per); continue; }
    const sp = speciesOn(c.prev.day); if (!sp) { out.skipped.noSpecies++; continue; }
    if (sp.from > addDays(c.prev.day, -lag)) { out.skipped.turnover++; continue; } // silo still holds the previous species
    (by[sp.name] = by[sp.name] || []).push(per);
  }
  const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
  out.rows = Object.entries(by).map(([name, a]) => ({ name, days: a.length, perDay: avg(a) })).sort((a, b) => b.days - a.days);
  if (steam.length) out.steam = { days: steam.length, perDay: avg(steam) };
  return out;
}

export function speciesCard(day) {
  const sp = speciesOn(day), st = steamerOn(day);
  return `<div class="card list"><button class="row" data-act="sp-open"><span class="lbl"><b>Sander running</b>
    <small>${sp ? `${esc(sp.name)}${sp.from !== day ? ` · since ${md(sp.from)}` : ''}` : 'Not set — tap to pick'}</small></span><span class="chev">›</span></button>
    <button class="row" data-act="st-toggle"><span class="lbl"><b>Walnut steamer</b>
    <small>${st.on ? `On${st.from !== day ? ` · since ${md(st.from)}` : ''}` : 'Off'}</small></span><span class="badge${st.on ? '' : ' off'}">${st.on ? 'On' : 'Off'}</span></button></div>`;
}

let spDay = null;
export function speciesSheet(day) {
  spDay = day;
  const sp = speciesOn(day), set = S().days[day] && S().days[day].species, st = speciesStats(), def = meterDef('daybin');
  openSheet('Sander running', `<p class="muted">From ${md(day)} on, until you change it. Pick when the sander switches to a new run.</p>
    <div class="seg wrap">${list().map(n => `<button type="button" data-act="sp-pick" data-v="${esc(n)}" class="${sp && sp.name === n ? 'on' : ''}">${esc(n)}</button>`).join('')}</div>
    <div class="btn-row"><button class="secondary" data-act="sp-add">＋ Add species</button>${set ? '<button class="secondary" data-act="sp-clear">Undo change on this day</button>' : ''}</div>
    <div class="card"><h2>Day bin use by species</h2>${[...st.rows, ...(st.steam ? [{ name: 'Steamer days (any species)', ...st.steam }] : [])].map(row).join('')
      || '<p class="muted small">Fills in as you log daily day bin readings with a species set.</p>'}
      <p class="muted small">Counts a day once the species has run longer than the silo lag, so the silo has turned over to it. Steamer days, days the wood feed was off, and readings with a warning are kept out of the species averages.${st.skipped.turnover ? ` ${st.skipped.turnover} day${st.skipped.turnover > 1 ? 's' : ''} waiting on silo turnover.` : ''}</p>
      <label for="spLag">Silo lag (days from sander to boiler)</label><input id="spLag" inputmode="numeric" value="${lagDays()}" data-change="sp-lag"></div>
    <details class="card details"><summary>Heat per ft³ by species (your BTU printout)</summary>
      <p class="muted small">Dry dust weighs in proportion to specific gravity, so a ft³ of red oak (SG 0.63) carries about ${Math.round((0.63 / 0.51 - 1) * 100)}% more fuel than soft maple (0.51). Relative to red oak:</p>
      ${Object.entries(SPECIES_INFO).sort((a, b) => b[1].sg - a[1].sg).map(([n, I]) => `<div class="set-row line"><span>${esc(n)} <small class="muted">${esc(I.sheet)}</small></span><span>SG ${I.sg} · <b>${Math.round(I.sg / 0.63 * 100)}%</b></span></div>`).join('')}</details>`);
  function row(s) { const I = SPECIES_INFO[s.name]; return `<div class="set-row line"><span><b>${esc(s.name)}</b> <small class="muted">${s.days} day${s.days > 1 ? 's' : ''}${I ? ` · SG ${I.sg}` : ''}</small></span>
      <span>${fmtNum(Math.round(s.perDay))} cycles/day${def && def.per ? ` · ${fmtNum(Math.round(s.perDay * def.per))} ${esc(def.perUnit || '')}` : ''}</span></div>`; }
}

const setDay = (day, v) => update(s => { const d = s.days[day] = s.days[day] || { items: {} }; if (v) d.species = v; else delete d.species; });

act({
  'sp-open': () => speciesSheet(spDayFromRoute()),
  'sp-pick': el => { setDay(spDay, el.dataset.v); closeSheet(); render(); toast(`${el.dataset.v} from ${md(spDay)} on`); },
  'sp-clear': () => { setDay(spDay, null); closeSheet(); render(); },
  'sp-lag': el => { const n = Math.round(Number(el.value)); if (isNaN(n) || n < 0 || n > 60) { toast('Days, 0–60'); return; } update(s => { s.settings.fuelLag = n; }); speciesSheet(spDay); },
  'st-toggle': () => {
    const day = spDayFromRoute(), on = !steamerOn(day).on;
    update(s => { const d = s.days[day] = s.days[day] || { items: {} }; d.steamer = on;
      // If that matches the day before, the change isn't needed: drop it so the earlier setting carries on.
      const prev = Object.keys(s.days).filter(x => x < day && s.days[x].steamer != null).sort().pop();
      if ((prev ? !!s.days[prev].steamer : false) === on) delete d.steamer; });
    render(); toast(`Steamer ${on ? 'on' : 'off'} from ${md(day)} on`);
  },
  'sp-add': () => {
    const n = (prompt('Species name') || '').trim(); if (!n) return;
    if (list().some(x => x.toLowerCase() === n.toLowerCase())) { toast('Already in the list'); return; }
    update(s => { s.settings.species = [...list(), n]; }); speciesSheet(spDay);
  },
});

// Today's route holds the shown day; fall back to today.
const spDayFromRoute = () => (cur() && cur().params && cur().params.day) || ymd();
