// Walnut steamer on/off, counted by the day. A day's setting carries forward until changed; off if never set.
// While it's on, treated steam goes out to the steamer and that condensate isn't returned, so condensate pH is watched.
import { S } from './store.js';

/** Is the walnut steamer on for `day`? The latest on/off set on or before that day; off if never set. */
export function steamerOn(day) {
  const days = Object.keys(S().days).filter(d => d <= day && S().days[d].steamer != null).sort();
  const d = days[days.length - 1];
  return d ? { on: !!S().days[d].steamer, from: d } : { on: false, from: null };
}
