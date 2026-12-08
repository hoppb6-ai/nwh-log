// Plant map: the home screen. A flow diagram of the boiler house — fuel in, steam out, condensate back —
// with one number and a green / yellow / red status on each piece. Tap a box to open its section.
import { S } from './store.js';
import { route, act, go } from './ui.js';
import { esc, ymd, md, fmtNum, round2 } from './util.js';
import { series, meterDef } from './meters.js';
import { latest } from './boiler.js';
import { lastSounding, ringsOf, siloLevel, burnPerDay, siloSvg } from './silo.js';
import { speciesOn, steamerOn } from './species.js';
import { tests, latestFor, chemLevel, fmtV, target } from './chem.js';
import { DEFAULT_TASKS, taskStatus } from './scrubber.js';
import { B2_PER_CCF } from './woodfeed.js';

/* ---------- status cutoffs (agreed 12/07/2026) ---------- */
/** Boiler 1 psi: green 60–70, yellow 71–90 or 45–59, red 91+ or under 45. */
export const b1Level = p => p == null ? '' : p >= 91 || p < 45 ? 'bad' : p > 70 || p < 60 ? 'amb' : 'ok';
/** Silo: red under 1 day of fuel or 95%+ full; yellow 1–3 days or 85%+ full; green otherwise. */
export const siloStatus = (days, pct) => (days != null && days < 1) || pct >= 95 ? 'bad' : (days != null && days <= 3) || pct >= 85 ? 'amb' : 'ok';
const worst = l => l.includes('bad') ? 'bad' : l.includes('amb') ? 'amb' : l.includes('ok') ? 'ok' : '';

/* ---------- numbers ---------- */
/** Use between the last two readings of a meter: { used, from, to } or null. */
function lastUse(id) {
  if (!meterDef(id)) return null;
  const s = series(id); if (s.length < 2) return null;
  const a = s[s.length - 2], b = s[s.length - 1];
  return { used: round2(b.value - a.value), from: a, to: b };
}
/** Ring gas over the latest stretch where both gas meters were read on the same two days (main CCF − Boiler 2 ft³ ÷ 100). */
function ringGas() {
  const m = series('gas'), b = series('b2gas'), bDays = new Map(b.map(r => [r.day, r.value]));
  const both = m.filter(r => bDays.has(r.day)); if (both.length < 2) return null;
  const x = both[both.length - 2], y = both[both.length - 1];
  return { ccf: round2((y.value - x.value) - (bDays.get(y.day) - bDays.get(x.day)) / B2_PER_CCF), from: x.day, to: y.day };
}
const when = r => r ? `${md(r.date)}${r.time ? ' ' + r.time : ''}` : '';
const span = u => `${md(u.from.day)}→${md(u.to.day)}`;

/* ---------- boxes ---------- */
const ICON = {
  sander: '<svg viewBox="0 0 32 32"><rect x="4" y="12" width="24" height="10" rx="2"/><circle cx="10" cy="25" r="2.5"/><circle cx="22" cy="25" r="2.5"/><path d="M8 12V8h16v4"/></svg>',
  daybin: '<svg viewBox="0 0 32 32"><path d="M6 6h20l-5 14h-10z"/><path d="M14 20v6h4v-6"/></svg>',
  boiler: '<svg viewBox="0 0 32 32"><rect x="5" y="9" width="22" height="18" rx="4"/><path d="M11 9V5M21 9V5"/><circle cx="16" cy="18" r="4"/></svg>',
  gas: '<svg viewBox="0 0 32 32"><path d="M16 4c5 6 8 10 8 15a8 8 0 01-16 0c0-3 2-6 4-8 0 3 1 5 3 5 0-5-2-8 1-12z"/></svg>',
  scrub: '<svg viewBox="0 0 32 32"><rect x="9" y="4" width="14" height="24" rx="3"/><path d="M12 10h8M12 15h8M12 20h8"/></svg>',
  kiln: '<svg viewBox="0 0 32 32"><path d="M4 26V12l12-7 12 7v14z"/><path d="M10 26v-8h12v8"/></svg>',
  steam: '<svg viewBox="0 0 32 32"><rect x="6" y="14" width="20" height="12" rx="2"/><path d="M11 10c0-2 2-2 2-4M16 10c0-2 2-2 2-4M21 10c0-2 2-2 2-4"/></svg>',
  cond: '<svg viewBox="0 0 32 32"><path d="M16 4c4 6 8 10 8 15a8 8 0 01-16 0c0-5 4-9 8-15z"/></svg>',
  water: '<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="10"/><path d="M16 16l5-4"/></svg>',
};

/** One tappable box: icon (or custom art), name, one big number, small lines and a status colour. */
const box = ({ go: to, icon, art, name, big, lines = [], lv = '', wide }) => `<button class="pm-box ${lv ? 'pm-' + lv : 'pm-none'}${wide ? ' pm-wide' : ''}" ${to ? `data-act="pm-go" data-to="${to}"` : 'disabled'}>
    <span class="pm-ico">${art || ICON[icon] || ''}</span><span class="pm-txt"><span class="pm-name">${esc(name)}</span><b class="pm-big">${big}</b>
    ${lines.filter(Boolean).map(l => `<small>${l}</small>`).join('')}</span></button>`;

function sanderBox() {
  const sp = speciesOn(ymd());
  return box({ go: 'sander', icon: 'sander', name: 'Sander', big: sp ? esc(sp.name) : '—', lines: [sp ? `Since ${md(sp.from)}` : 'Tap to set species'] });
}
function siloBox() {
  const r = lastSounding();
  if (!r) return box({ go: 'silo', art: siloSvg(null, 110), name: 'Fuel silo', wide: true, big: '—', lines: ['Not logged'] });
  const L = siloLevel(ringsOf(r)), burn = burnPerDay(), days = L.cuft != null && burn ? L.cuft / burn : null;
  return box({ go: 'silo', art: siloSvg(L.rings, 110), name: 'Fuel silo', wide: true, big: `${Math.round(L.pct)}%`, lv: siloStatus(days, L.pct),
    lines: [days != null ? `≈ ${fmtNum(days, 1)} days of fuel` : 'Days left needs day bin reads', when(r)] });
}
function daybinBox() {
  const u = lastUse('daybin'), def = meterDef('daybin');
  return box({ go: 'm:daybin', icon: 'daybin', name: 'Day bin', wide: true, big: u ? `${fmtNum(u.used)} cycles` : '—',
    lines: u ? [def && def.per ? `${fmtNum(u.used * def.per)} ft³` : '', span(u)] : ['Needs two readings'] });
}
function boiler1Box() {
  const r = latest('b1', 'press'), p = r ? Number(r.press) : null, h = series('b1hrs').pop();
  return box({ go: 'boiler', icon: 'boiler', name: 'Boiler 1 · wood', big: p != null ? `${fmtNum(p)} psi` : '—', lv: b1Level(p), wide: true,
    lines: [r ? `as of ${when(r)}` : 'No pressure logged', h ? `${fmtNum(h.value, 1)} hrs` : ''] });
}
function boiler2Box() {
  const u = lastUse('b2gas'), r = latest('b2', 'press');
  return box({ go: 'm:b2gas', icon: 'boiler', name: 'Boiler 2 · gas', big: u ? `${fmtNum(u.used / B2_PER_CCF, 1)} CCF` : '—',
    lines: [u ? `gas used ${span(u)}` : 'Needs two gas readings', r ? `${fmtNum(r.press)} psi ${when(r)}` : ''] });
}
function gasBox() {
  const u = lastUse('gas'), rg = ringGas();
  return box({ go: 'm:gas', icon: 'gas', name: 'Main gas', big: u ? `${fmtNum(u.used, 1)} CCF` : '—',
    lines: [u ? span(u) : 'Needs two readings', rg ? `Ring gas ${fmtNum(rg.ccf, 1)} CCF` : ''] });
}
function scrubBox() {
  const ts = (S().settings.scrubTasks || DEFAULT_TASKS).map(t => ({ t, st: taskStatus(t) }));
  const lv = ts.map(({ t, st }) => st.left == null ? '' : st.left <= 0 ? 'bad' : st.left <= t.every * 0.15 ? 'amb' : 'ok');
  const short = n => n.replace(/^Clean (scrubber )?/i, '').replace(/^./, c => c.toUpperCase());
  return box({ go: 'scrub', icon: 'scrub', name: 'Scrubber', big: '', lv: worst(lv), wide: true,
    lines: ts.map(({ t, st }) => `${esc(short(t.name))}: ${st.left == null ? (st.last ? 'needs hour reading' : 'not logged') : st.left <= 0 ? `<b>${fmtNum(-st.left, 0)} run hrs over</b>` : `${fmtNum(st.left, 0)} run hrs left`}`) });
}
function kilnBox() { return box({ icon: 'kiln', name: 'Kilns', big: 'On', lines: ['Assumed running'] }); }
function steamerBox() {
  const st = steamerOn(ymd());
  return box({ go: 'steamer', icon: 'steam', name: 'Walnut steamer', big: st.on ? 'On' : 'Off', lv: st.on ? 'amb' : '', lines: [st.from ? `Since ${md(st.from)}` : 'Never set'] });
}
function condBox() {
  const t = tests().find(x => x.g === 'cond' && x.kind === 'ph'), r = t && latestFor(t.id), v = r ? r.v[t.id] : null;
  const l = t ? chemLevel(t, v) : null, steam = steamerOn(ymd()).on;
  return box({ go: 'chem', icon: 'cond', name: 'Condensate', big: v != null ? `pH ${fmtV(t, v)}` : '—', lv: l ? (steam && l.lv === 'ok' ? 'amb' : l.lv) : '', wide: true,
    lines: [t ? `Target ${target(t)}` : '', r ? `as of ${md(r.date)}` : 'No pH logged', steam ? '<b>Steamer on — watch chemistry</b>' : ''] });
}
function waterBox() {
  const u = lastUse('water');
  return box({ go: 'm:water', icon: 'water', name: 'Makeup water', big: u ? fmtNum(u.used) : '—', lines: [u ? span(u) : 'Needs two readings'] });
}

const flow = (cls = '') => `<div class="pm-flow ${cls}" aria-hidden="true">↓</div>`;

route('plant', {
  tab: 'plant',
  render: () => `<div class="pm">
    <div class="pm-lane"><h2>Fuel</h2><div class="pm-row">${sanderBox()}<span class="pm-arrow" aria-hidden="true">→</span>${siloBox()}</div>${flow('pm-flow-s')}<div class="pm-row">${daybinBox()}</div></div>${flow()}
    <div class="pm-lane"><h2>Boilers</h2><div class="pm-row">${boiler1Box()}</div><div class="pm-row">${gasBox()}${boiler2Box()}</div><div class="pm-row">${scrubBox()}</div></div>${flow()}
    <div class="pm-lane"><h2>Steam out</h2><div class="pm-row">${kilnBox()}${steamerBox()}</div></div>${flow()}
    <div class="pm-lane"><h2>Return</h2><div class="pm-row">${condBox()}</div><div class="pm-row">${waterBox()}</div></div>
    <p class="pm-key"><span class="pm-dot pm-ok"></span>OK <span class="pm-dot pm-amb"></span>Watch <span class="pm-dot pm-bad"></span>Act now <span class="pm-dot pm-none"></span>No status</p></div>`,
});

/** Open the section behind a box. Sections on longer screens are scrolled into view. */
const scrollTo = text => setTimeout(() => {
  const h = [...document.querySelectorAll('#main .sec-head h2, #main .row b')].find(e => e.textContent.trim() === text);
  if (h) h.scrollIntoView({ behavior: 'smooth', block: 'start' });
}, 60);
act({
  'pm-go': el => {
    const to = el.dataset.to;
    if (to.startsWith('m:')) return go('history', { view: 'meters', meter: to.slice(2) });
    if (to === 'sander') { go('today'); setTimeout(() => { const b = document.querySelector('#main [data-act="sp-open"]'); if (b) b.click(); }, 60); return; }
    if (to === 'steamer') { go('today'); return scrollTo('Walnut steamer'); }
    if (to === 'silo') { go('boiler'); return scrollTo('Fuel silo'); }
    if (to === 'scrub') { go('boiler'); return scrollTo('Scrubber cleaning'); }
    go(to);
  },
});
