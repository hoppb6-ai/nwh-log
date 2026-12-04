// Shared form fields.
import { $, esc, normTime, nowHM, toast } from './util.js';
import { act } from './ui.js';

export function timeField(id, val) {
  return `<label for="${id}">Time (24 h)</label><div class="time-row"><input id="${id}" class="time-in" inputmode="numeric" placeholder="HH:MM" value="${esc(val || '')}" maxlength="5" autocomplete="off">
    <button type="button" class="secondary" data-act="time-now" data-for="${id}">Now</button></div>`;
}
export function readTime(id) {
  const v = normTime($('#' + id).value);
  if (v === null) { toast('Time must be HH:MM, 00:00–23:59'); $('#' + id).focus(); throw new Error('bad time'); }
  return v;
}
act({ 'time-now': el => { $('#' + el.dataset.for).value = nowHM(); } });
