// PIN lock. The PIN is never stored: only a salted PBKDF2 hash. It guards the screen, not the data itself.
import { $, esc } from './util.js';

const KEY = 'nwh4.pin';
const ITER = 150000;

const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function derive(pin, salt) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITER }, k, 256));
}
const rec = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } };

export const hasPin = () => !!(rec() && rec().hash);
export const pinDecided = () => rec() !== null; // false until the user sets a PIN or chooses "no PIN"

export async function setPin(pin) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  localStorage.setItem(KEY, JSON.stringify({ salt: b64(salt), hash: await derive(pin, salt), iter: ITER, len: pin.length }));
}
export function clearPin() { localStorage.setItem(KEY, JSON.stringify({ none: true })); }

export async function checkPin(pin) {
  const r = rec(); if (!r || !r.hash) return true;
  return (await derive(pin, unb64(r.salt))) === r.hash;
}

export const validPin = p => /^\d{4,8}$/.test(p);

/* ---------- lock screen ---------- */
let fails = 0, waitUntil = 0;

/** Show the lock screen. Resolves when unlocked. `mode`: 'unlock' | 'setup'. */
export function showLock(mode = 'unlock') {
  return new Promise(resolve => {
    const el = $('#lock');
    el.hidden = false; document.body.classList.add('locked');
    let entry = '', first = null;
    const title = () => mode === 'setup' ? (first == null ? 'Choose a PIN (4–8 digits)' : 'Enter it again') : 'Enter PIN';
    const render = msg => {
      el.innerHTML = `<div class="lock-box">
        <img src="icon-192.png" alt="" class="lock-icon"><h1>NWH Log</h1><p class="lock-title">${esc(title())}</p>
        <div class="pin-dots" aria-live="polite">${[...Array(Math.max(4, entry.length))].map((_, i) => `<i class="${i < entry.length ? 'on' : ''}"></i>`).join('')}</div>
        <p class="lock-msg">${esc(msg || '')}</p>
        <div class="pin-pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button data-k="${n}">${n}</button>`).join('')}
          <button data-k="del" aria-label="Delete">⌫</button><button data-k="0">0</button><button data-k="ok" class="ok" aria-label="Enter">✓</button></div>
        ${mode === 'setup' ? '<button class="link" data-k="skip">Use the app without a PIN</button><p class="muted small">The PIN keeps people from opening the app on your phone. It is stored only as a scrambled hash.</p>'
          : '<button class="link" data-k="forgot">Forgot PIN?</button>'}</div>`;
    };
    const done = () => { el.hidden = true; el.innerHTML = ''; document.body.classList.remove('locked'); el.onclick = null; document.onkeydown = null; resolve(); };
    const submit = async () => {
      if (mode === 'setup') {
        if (!validPin(entry)) { entry = ''; return render('Use 4 to 8 digits'); }
        if (first == null) { first = entry; entry = ''; return render(); }
        if (entry !== first) { first = null; entry = ''; return render("PINs didn't match — start again"); }
        await setPin(entry); return done();
      }
      if (Date.now() < waitUntil) { entry = ''; return render(`Too many tries. Wait ${Math.ceil((waitUntil - Date.now()) / 1000)} s`); }
      if (await checkPin(entry)) { fails = 0; return done(); }
      fails++; entry = '';
      if (fails >= 5) { waitUntil = Date.now() + 30000; fails = 0; return render('Too many tries. Wait 30 s'); }
      render('Wrong PIN');
    };
    const key = async k => {
      if (k === 'del') entry = entry.slice(0, -1);
      else if (k === 'ok') return submit();
      else if (k === 'skip') { clearPin(); return done(); }
      else if (k === 'forgot') {
        render('Without the PIN, the only way in is to erase the data on this phone and restore your last backup file. Type ERASE below to do that.');
        const t = prompt('Type ERASE to delete all NWH Log data on this phone.');
        if (t === 'ERASE') { localStorage.clear(); try { indexedDB.deleteDatabase('nwh4'); } catch (e) { /* ignore */ } location.reload(); }
        return;
      }
      else if (/^\d$/.test(k) && entry.length < 8) entry += k;
      render();
      if (mode === 'unlock' && entry.length >= 4 && entry.length === (rec().len || 0)) submit();
    };
    el.onclick = e => { const b = e.target.closest('[data-k]'); if (b) key(b.dataset.k); };
    document.onkeydown = e => { if (/^\d$/.test(e.key)) key(e.key); else if (e.key === 'Backspace') key('del'); else if (e.key === 'Enter') key('ok'); };
    render();
  });
}
