// Start-up: load data, lock screen, tabs, auto-lock, service worker.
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

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    const mins = Number(S().settings.lockMin) || 5;
    if (hasPin() && hiddenAt && Date.now() - hiddenAt > mins * 60000) lock('unlock');
    else if (cur().name === 'today' || cur().name === 'run' || cur().name === 'plant') render(); // refresh dates/timers after a long pause
    hiddenAt = null;
  });

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
}
start();
