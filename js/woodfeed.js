// Wood feed on/off log for the dust boiler. Feed is switched by hand; when it's off the boiler runs on ring gas
// alone and can't hold pressure, so each off period is logged with a reason (e.g. ran out of dust).
import { S, update } from './store.js';
import { act, render } from './ui.js';
import { $, esc, uid, ymd, md, nowHM, fmtNum, stampMs, openSheet, closeSheet, toast } from './util.js';
import { timeField, readTime } from './fields.js';

/** Boiler 2's gas meter reads in cubic feet; the main meter in CCF (100 ft³). */
export const B2_PER_CCF = 100;
export const REASONS = ['Out of dust', 'Breakdown / repair', 'Startup', 'Shutdown', 'Other'];
const sorted = () => [...(S().woodFeed || [])].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
export const feedNow = () => sorted().pop() || null;
const ms = r => stampMs(r.date, r.time);

/** Off periods: [{ off, on (or null if still off), hours, reason, note }], newest first. */
export function offPeriods() {
  const out = []; let cur = null;
  for (const r of sorted()) {
    if (!r.on && !cur) cur = { off: r, on: null, reason: r.reason || 'Other', note: r.note || '' };
    else if (r.on && cur) { cur.on = r; out.push(cur); cur = null; }
  }
  if (cur) out.push(cur);
  out.forEach(p => {
    p.hours = ((p.on ? ms(p.on) : Date.now()) - ms(p.off)) / 36e5;
    // Ring gas burned = main gas meter use minus Boiler 2's meter use over the outage (B2 is downstream of the main meter).
    // The main meter reads in CCF and Boiler 2's in cubic feet, so Boiler 2 is divided by 100 before subtracting.
    const d = k => p.on && p.off[k] != null && p.on[k] != null ? p.on[k] - p.off[k] : null;
    const main = d('gasMain'), b2 = d('gasB2');
    p.gas = main == null ? null : { main, b2, ring: b2 == null ? null : main - b2 / B2_PER_CCF };
  });
  return out.reverse();
}

/** True when wood feed was off at any point between two times (ms). Used to keep those days out of fuel averages. */
export function feedOffBetween(a, b) {
  return offPeriods().some(p => ms(p.off) < b && (p.on ? ms(p.on) : Date.now()) > a);
}

export function feedCard() {
  const c = feedNow(), on = !c || c.on, per = offPeriods(), recent = per.filter(p => Date.now() - ms(p.off) < 30 * 864e5);
  const tot = recent.reduce((s, p) => s + p.hours, 0), dust = recent.filter(p => p.reason === 'Out of dust');
  return `<button class="card bo-card${on ? ' closed' : ' open'}" data-act="feed-edit">
      <div class="bo-info"><b class="bo-state">${c ? (on ? 'Wood feed on' : 'Wood feed off') : 'Wood feed'}</b>
        ${c ? `<small>Since ${md(c.date)} ${esc(c.time)}${!on ? ` · ${esc(c.reason || '')}` : ''}${!on ? ` · ${fmtNum(per[0].hours, 1)} hrs on ring gas` : ''}</small>` : '<small>Log when wood feed goes off and back on</small>'}
        ${per[0] && per[0].on && per[0].gas ? `<small>Last outage: ${gasText(per[0].gas)}</small>` : ''}
        ${recent.length ? `<small>Last 30 days: off ${recent.length}× · ${fmtNum(tot, 1)} hrs${dust.length ? ` · out of dust ${dust.length}×` : ''}</small>` : ''}
        <span class="link-like">${on ? 'Log wood feed off ›' : 'Log wood feed back on ›'}</span></div></button>
    ${per.length ? `<details class="card details"><summary>Wood feed off history</summary>${per.slice(0, 15).map(p => `<div class="hist"><span>${md(p.off.date)} ${esc(p.off.time)}</span><span><b>${esc(p.reason)}</b> · ${p.on ? `${fmtNum(p.hours, 1)} hrs${p.gas ? ` · ${gasText(p.gas)}` : ''}` : 'still off'}</span></div>`).join('')}</details>` : ''}`;
}

const gasText = g => g.ring != null ? `${fmtNum(g.ring, 1)} CCF ring gas` : `${fmtNum(g.main)} CCF on main gas meter`;

let reason = null;
export function feedSheet() {
  const c = feedNow(), turningOff = !c || c.on; reason = null;
  openSheet(turningOff ? 'Wood feed off' : 'Wood feed back on', `${turningOff ? `<label>Why</label><div class="seg wrap" id="fReason">${REASONS.map(r => `<button type="button" data-act="feed-reason" data-v="${esc(r)}">${esc(r)}</button>`).join('')}</div>`
      : `<p class="muted">Off since ${md(c.date)} ${esc(c.time)} · ${esc(c.reason || '')}. Furnace must be at 650°F before wood feed goes on.</p>`}
    ${timeField('fTime', nowHM())}
    <div class="grid2"><label>Main gas meter (CCF)<input id="fGasMain" inputmode="decimal" autocomplete="off" placeholder="optional"></label>
      <label>Boiler 2 gas meter (ft³)<input id="fGasB2" inputmode="decimal" autocomplete="off" placeholder="optional"></label></div>
    <p class="muted small">Read both when the feed goes off and again when it's back on, and the app works out the ring gas that outage burned (main minus Boiler 2).</p>
    <label>Note</label><input id="fNote" placeholder="Optional">
    <div class="btn-row"><button data-act="feed-save" data-v="${turningOff ? 'off' : 'on'}" data-primary>Save</button></div>`);
}

act({
  'feed-edit': feedSheet,
  'feed-reason': el => { reason = el.dataset.v; document.querySelectorAll('#fReason button').forEach(b => b.classList.toggle('on', b === el)); },
  'feed-save': el => {
    const on = el.dataset.v === 'on';
    if (!on && !reason) { toast('Pick a reason'); return; }
    let t; try { t = readTime('fTime'); } catch (e) { return; }
    const c = feedNow();
    if (c && stampMs(ymd(), t) <= ms(c)) { toast(`Time must be after the last change (${md(c.date)} ${c.time})`); return; }
    const num = id => { const v = $(id).value.trim(); return v === '' ? null : Number(v); }, gm = num('#fGasMain'), gb = num('#fGasB2');
    if ([gm, gb].some(v => v != null && (isNaN(v) || v < 0))) { toast('Check the gas meter numbers'); return; }
    if (on && c) { // a meter reading lower than at shut-off is almost always a typo
      if (gm != null && c.gasMain != null && gm < c.gasMain && !confirm(`Main gas ${fmtNum(gm)} is lower than at shut-off (${fmtNum(c.gasMain)}). Save anyway?`)) return;
      if (gb != null && c.gasB2 != null && gb < c.gasB2 && !confirm(`Boiler 2 gas ${fmtNum(gb)} is lower than at shut-off (${fmtNum(c.gasB2)}). Save anyway?`)) return;
    }
    update(s => { s.woodFeed = s.woodFeed || []; s.woodFeed.push({ id: uid('wf'), date: ymd(), time: t, on, reason: on ? '' : reason, note: $('#fNote').value.trim(), gasMain: gm, gasB2: gb }); });
    closeSheet(); render(); toast(on ? 'Wood feed on' : 'Wood feed off logged');
  },
});
