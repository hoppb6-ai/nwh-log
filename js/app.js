// Start-up: load data, lock screen, tabs, auto-lock, keep the screen on, service worker.
import { loadState, requestPersist, S, onChange } from './store.js';
import { initEvents, go, render, act, cur, onRender } from './ui.js';
import { backupState } from './today.js';
import { $ } from './util.js';
import { hasPin, pinDecided, showLock } from './pin.js';
import { applyTheme } from './theme.js';
import './fields.js';
import './today.js';
import './history.js';
import './boiler.js';
import './chem.js';
import './procs.js';
import './exports.js';
import './settings.js';
import './reference.js';
import './b1manual.js';
import { seedCI } from './ci.js';
import './plant.js';

let hiddenAt = null, locking = false;

// Keep the screen on while the app is open. The phone drops the lock when the app is hidden or the phone is locked,
// so it's asked for again on coming back and on the next tap (some iOS versions only grant it after a tap).
let wake = null;
async function keepAwake() {
  if (!('wakeLock' in navigator) || document.hidden || (wake && !wake.released)) return;
  try { wake = await navigator.wakeLock.request('screen'); } catch (e) { /* not allowed right now; the next tap tries again */ }
}

async function lock(mode) {
  if (locking) return; locking = true;
  await showLock(mode); locking = false; render();
}

act({ tab: el => go(el.dataset.tab, {}, { replace: true }), 'lock-now': () => hasPin() && lock('unlock') });

async function start() {
  loadState(); seedCI(); applyTheme(); initEvents();
  const hdr = () => { const st = backupState(), d = $('#hdrBackup .hdr-dot'); d.hidden = !st; d.classList.toggle('warn', st === 'urgent'); $('#hdrBackup').setAttribute('aria-label', st ? 'Save backup (due)' : 'Save backup'); };
  onRender(hdr); onChange(hdr);
  go('plant', {}, { replace: true });
  if (!pinDecided()) await lock('setup');
  else if (hasPin()) await lock('unlock');
  requestPersist();
  keepAwake(); document.addEventListener('pointerdown', keepAwake, { passive: true });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    keepAwake();
    const mins = Number(S().settings.lockMin) || 5;
    if (hasPin() && hiddenAt && Date.now() - hiddenAt > mins * 60000) lock('unlock');
    else if (cur().name === 'today' || cur().name === 'run' || cur().name === 'plant') render(); // refresh dates/timers after a long pause
    hiddenAt = null;
  });

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
}
start();
