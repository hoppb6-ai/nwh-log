// Wood feed on/off log for the dust boiler. Feed is switched by hand; when it's off the boiler runs on ring gas
// alone and can't hold pressure, so each off period is logged with a reason (e.g. ran out of dust).
import { S, update } from './store.js';
import { act, render } from './ui.js';
import { $, esc, uid, ymd, md, nowHM, fmtNum, stampMs, openSheet, closeSheet, toast } from './util.js';
import { timeField, readTime } from './fields.js';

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
  out.forEach(p => { p.hours = ((p.on ? ms(p.on) : Date.now()) - ms(p.off)) / 36e5; });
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
        ${recent.length ? `<small>Last 30 days: off ${recent.length}× · ${fmtNum(tot, 1)} hrs${dust.length ? ` · out of dust ${dust.length}×` : ''}</small>` : ''}
        <span class="link-like">${on ? 'Log wood feed off ›' : 'Log wood feed back on ›'}</span></div></button>
    ${per.length ? `<details class="card details"><summary>Wood feed off history</summary>${per.slice(0, 15).map(p => `<div class="hist"><span>${md(p.off.date)} ${esc(p.off.time)}</span><span><b>${esc(p.reason)}</b> · ${p.on ? `${fmtNum(p.hours, 1)} hrs` : 'still off'}</span></div>`).join('')}</details>` : ''}`;
}

let reason = null;
function feedSheet() {
  const c = feedNow(), turningOff = !c || c.on; reason = null;
  openSheet(turningOff ? 'Wood feed off' : 'Wood feed back on', `${turningOff ? `<label>Why</label><div class="seg wrap" id="fReason">${REASONS.map(r => `<button type="button" data-act="feed-reason" data-v="${esc(r)}">${esc(r)}</button>`).join('')}</div>`
      : `<p class="muted">Off since ${md(c.date)} ${esc(c.time)} · ${esc(c.reason || '')}. Furnace must be at 650°F before wood feed goes on.</p>`}
    ${timeField('fTime', nowHM())}<label>Note</label><input id="fNote" placeholder="Optional">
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
    update(s => { s.woodFeed = s.woodFeed || []; s.woodFeed.push({ id: uid('wf'), date: ymd(), time: t, on, reason: on ? '' : reason, note: $('#fNote').value.trim() }); });
    closeSheet(); render(); toast(on ? 'Wood feed on' : 'Wood feed off logged');
  },
});
