// Species the sander is running. One pick carries forward day to day until changed, and the day bin
// cycle meter is averaged per species so you can see how much each one burns.
import { S, update } from './store.js';
import { act, render, cur } from './ui.js';
import { esc, md, ymd, fmtNum, openSheet, closeSheet, toast } from './util.js';
import { series, compare, meterDef } from './meters.js';

export const DEFAULT_SPECIES = ['Red oak', 'Soft maple', 'Hard maple', 'Walnut'];
const list = () => S().settings.species || DEFAULT_SPECIES;

/** The species running on `day`: that day's pick, or the latest earlier pick. { name, from } or null. */
export function speciesOn(day) {
  const days = Object.keys(S().days).filter(d => d <= day && S().days[d].species).sort();
  const d = days[days.length - 1];
  return d ? { name: S().days[d].species, from: d } : null;
}

/** Day bin use per species from back-to-back daily reads (about 24 hrs apart, no warnings). */
export function speciesStats() {
  const def = meterDef('daybin'); if (!def) return [];
  const ser = series('daybin'), by = {};
  for (const r of ser) {
    const c = compare('daybin', r.day, ser);
    if (!c || c.diff == null || c.diff < 0 || c.flags.length || c.hours == null || c.hours < 18 || c.hours > 30) continue;
    const sp = speciesOn(c.prev.day); if (!sp) continue; // dust burned between reads came from what ran after the earlier read
    (by[sp.name] = by[sp.name] || []).push(c.diff * 24 / c.hours);
  }
  return Object.entries(by).map(([name, a]) => ({ name, days: a.length, perDay: a.reduce((x, y) => x + y, 0) / a.length }))
    .sort((a, b) => b.days - a.days);
}

export function speciesCard(day) {
  const sp = speciesOn(day);
  return `<div class="card list"><button class="row" data-act="sp-open"><span class="lbl"><b>Sander running</b>
    <small>${sp ? `${esc(sp.name)}${sp.from !== day ? ` · since ${md(sp.from)}` : ''}` : 'Not set — tap to pick'}</small></span><span class="chev">›</span></button></div>`;
}

let spDay = null;
export function speciesSheet(day) {
  spDay = day;
  const sp = speciesOn(day), set = S().days[day] && S().days[day].species, st = speciesStats(), def = meterDef('daybin');
  openSheet('Sander running', `<p class="muted">From ${md(day)} on, until you change it. Pick when the sander switches to a new run.</p>
    <div class="seg wrap">${list().map(n => `<button type="button" data-act="sp-pick" data-v="${esc(n)}" class="${sp && sp.name === n ? 'on' : ''}">${esc(n)}</button>`).join('')}</div>
    <div class="btn-row"><button class="secondary" data-act="sp-add">＋ Add species</button>${set ? '<button class="secondary" data-act="sp-clear">Undo change on this day</button>' : ''}</div>
    <div class="card"><h2>Day bin use by species</h2>${st.length ? st.map(s => `<div class="set-row line"><span><b>${esc(s.name)}</b> <small class="muted">${s.days} day${s.days > 1 ? 's' : ''}</small></span>
      <span>${fmtNum(Math.round(s.perDay))} cycles/day${def && def.per ? ` · ${fmtNum(Math.round(s.perDay * def.per))} ${esc(def.perUnit || '')}` : ''}</span></div>`).join('')
      : '<p class="muted small">Fills in as you log daily day bin readings with a species set. Days with a reading warning are left out.</p>'}</div>`);
}

const setDay = (day, v) => update(s => { const d = s.days[day] = s.days[day] || { items: {} }; if (v) d.species = v; else delete d.species; });

act({
  'sp-open': () => speciesSheet(spDayFromRoute()),
  'sp-pick': el => { setDay(spDay, el.dataset.v); closeSheet(); render(); toast(`${el.dataset.v} from ${md(spDay)} on`); },
  'sp-clear': () => { setDay(spDay, null); closeSheet(); render(); },
  'sp-add': () => {
    const n = (prompt('Species name') || '').trim(); if (!n) return;
    if (list().some(x => x.toLowerCase() === n.toLowerCase())) { toast('Already in the list'); return; }
    update(s => { s.settings.species = [...list(), n]; }); speciesSheet(spDay);
  },
});

// Today's route holds the shown day; fall back to today.
const spDayFromRoute = () => (cur() && cur().params && cur().params.day) || ymd();
