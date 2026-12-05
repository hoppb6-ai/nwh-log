// Small shared helpers: dates, formatting, escaping, DOM, toast, sheets, sharing.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export const uid = (p = '') => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
export const clone = o => JSON.parse(JSON.stringify(o));

/* ---------- dates (always local time, YYYY-MM-DD strings) ---------- */
export const pad2 = n => String(n).padStart(2, '0');
export const ymd = (d = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
export function parseYmd(s) { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); }
export const addDays = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
export const daysBetween = (a, b) => Math.round((parseYmd(b) - parseYmd(a)) / 864e5);
export const mdy = s => s ? `${s.slice(5, 7)}/${s.slice(8, 10)}/${s.slice(0, 4)}` : '';
export const md = s => s ? `${s.slice(5, 7)}/${s.slice(8, 10)}` : '';
export const nowHM = () => { const d = new Date(); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const longDate = s => parseYmd(s).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

/** Normalise typed times: "930" -> "09:30", "1345" -> "13:45", "9:5" -> "09:05". Returns '' if empty, null if invalid. */
export function normTime(v) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  let h, m;
  const c = s.match(/^(\d{1,2}):(\d{1,2})$/);
  if (c) { h = +c[1]; m = +c[2]; }
  else if (/^\d{3,4}$/.test(s)) { h = +s.slice(0, -2); m = +s.slice(-2); }
  else if (/^\d{1,2}$/.test(s)) { h = +s; m = 0; }
  else return null;
  if (h > 23 || m > 59) return null;
  return `${pad2(h)}:${pad2(m)}`;
}
export const validHM = t => /^\d{2}:\d{2}$/.test(t || '');

/** Milliseconds for a date + optional HH:MM (null time -> null). */
export function stampMs(date, time) {
  if (!date || !validHM(time)) return null;
  const d = parseYmd(date); const [h, m] = time.split(':').map(Number); d.setHours(h, m, 0, 0); return d.getTime();
}

/* ---------- numbers ---------- */
export const fmtNum = (n, dec = 0) => n == null || n === '' || isNaN(n) ? '—'
  : Number(n).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
export const round2 = n => Math.round(n * 100) / 100;
export const decOf = n => { const m = String(n).match(/\.(\d+)/); return m ? Math.min(2, m[1].length) : 0; };

/* ---------- toast ---------- */
let toastT;
export function toast(msg, ms = 2200) {
  const t = $('#toast'); if (!t) return;
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms);
}

export const haptic = () => { try { navigator.vibrate && navigator.vibrate(10); } catch (e) { /* not supported on iOS */ } };

/* ---------- bottom sheet ---------- */
let sheetClose = null;
/** Open a bottom sheet. `html` is the body; returns the sheet element. onClose runs when dismissed. */
export function openSheet(title, html, { onClose, wide } = {}) {
  closeSheet(true);
  const wrap = $('#sheet');
  wrap.innerHTML = `<div class="sheet-back" data-act="sheet-close"></div>
    <div class="sheet${wide ? ' wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="sheet-head"><h2>${esc(title)}</h2><button class="icon-btn" data-act="sheet-close" aria-label="Close">✕</button></div>
      <div class="sheet-body">${html}</div></div>`;
  wrap.hidden = false; document.body.classList.add('sheet-open');
  sheetClose = onClose || null;
  return $('.sheet', wrap);
}
export function closeSheet(silent) {
  const wrap = $('#sheet'); if (!wrap || wrap.hidden) return;
  wrap.hidden = true; wrap.innerHTML = ''; document.body.classList.remove('sheet-open');
  const f = sheetClose; sheetClose = null; if (f && !silent) f();
}

/* ---------- files ---------- */
export function downloadBlob(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

/**
 * Hand files to the user: iOS share sheet when available (Save to Files, AirDrop, Mail...), else download.
 * Resolves to 'shared' | 'downloaded' | 'cancelled'.
 */
export async function shareFiles(files, title) {
  try {
    if (navigator.canShare && navigator.share && navigator.canShare({ files })) {
      await navigator.share({ files, title });
      return 'shared';
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return 'cancelled';
    // fall through to download on other errors
  }
  files.forEach(f => downloadBlob(f, f.name));
  return 'downloaded';
}

/**
 * Let the user pick a file. The input is attached to the page (iOS can ignore the choice otherwise),
 * and no type filter is used by default because iOS greys out .json files saved by other apps.
 */
export function pickFile(accept) {
  return new Promise(res => {
    const i = document.createElement('input'); i.type = 'file'; if (accept) i.accept = accept;
    i.style.cssText = 'position:fixed;left:-1000px;top:0;opacity:0';
    document.body.appendChild(i);
    const done = f => { i.remove(); res(f); };
    i.addEventListener('change', () => done(i.files && i.files[0] ? i.files[0] : null));
    i.addEventListener('cancel', () => done(null));
    i.click();
  });
}
