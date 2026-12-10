// 4.30: reads a meter reading back out loud, digit by digit ("four, five, two, point, five"),
// so a mistyped digit is heard before the reading is saved. Uses the phone's built-in voice; works offline.
import { S } from './store.js';

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const supported = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';

export const readAloud = {
  /** On unless turned off in More → Settings → Display. */
  on: () => S().settings.readAloud !== false && supported(),
  /** Say a reading digit by digit. Must be called from a tap (iOS only speaks after a user action). */
  number(raw) {
    if (!readAloud.on()) return;
    const text = String(raw ?? '').replace(/[^0-9.]/g, '').split('').map(c => c === '.' ? 'point' : WORDS[Number(c)]).join(', ');
    if (!text) return;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text); u.lang = 'en-US'; u.rate = 0.95;
      speechSynthesis.speak(u);
    } catch (e) { /* no voice available */ }
  },
  stop() { try { if (supported()) speechSynthesis.cancel(); } catch (e) { /* ignore */ } },
};
