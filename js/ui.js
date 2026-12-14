// Tiny router and event delegation. Screens register a render function; buttons use data-act="name".
import { $, closeSheet } from './util.js';

const routes = {};
const actions = {};
let current = { name: 'today', params: {} };
const history = [];
const renderHooks = [];
export const onRender = f => renderHooks.push(f);

export function route(name, def) { routes[name] = def; }
/** Title row for sub-screens, with a back button. */
export const pageHead = (title, sub = '') => `<div class="page-head"><button class="icon-btn ghost" data-act="back" aria-label="Back">‹</button><div><h1>${title}</h1>${sub ? `<small>${sub}</small>` : ''}</div></div>`;
/** Register click handlers: act({ name: (el, event) => ... }) */
export function act(map) { Object.assign(actions, map); }
export const cur = () => current;

export function go(name, params = {}, { replace } = {}) {
  if (!routes[name]) name = 'today';
  if (!replace && current.name !== name) history.push(current);
  if (history.length > 30) history.shift();
  const changed = current.name !== name;
  current = { name, params };
  closeSheet(true);
  render();
  if (changed) { const m = $('#main'); m.classList.remove('enter'); void m.offsetWidth; m.classList.add('enter'); }
  window.scrollTo(0, 0);
}
export function back(fallback = 'today') {
  const p = history.pop();
  if (p) { current = p; render(); } else go(fallback, {}, { replace: true });
}

export function render() {
  const r = routes[current.name];
  const main = $('#main');
  main.innerHTML = r.render(current.params || {});
  main.dataset.screen = current.name;
  document.querySelectorAll('#tabs [data-tab]').forEach(b => b.setAttribute('aria-current', b.dataset.tab === (r.tab || current.name) ? 'page' : 'false'));
  if (r.after) r.after(main, current.params || {});
  renderHooks.forEach(f => f());
}

export function initEvents() {
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]'); if (!el || el.disabled) return;
    const f = actions[el.dataset.act];
    if (f) { e.preventDefault(); f(el, e); }
    else if (el.dataset.act === 'sheet-close') closeSheet();
    else if (el.dataset.act === 'go') go(el.dataset.to); // plain "open this page" rows (Settings, CI list, reports)
    else if (el.dataset.act === 'back') { e.preventDefault(); back(routes[current.name].tab || 'today'); }
  });
  document.addEventListener('change', e => {
    const el = e.target.closest('[data-change]'); if (!el) return;
    const f = actions[el.dataset.change]; if (f) f(el, e);
  });
  document.addEventListener('input', e => {
    const el = e.target.closest('[data-input]'); if (!el) return;
    const f = actions[el.dataset.input]; if (f) f(el, e);
  });
  // Enter in a sheet field triggers its primary button.
  document.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.target.tagName === 'TEXTAREA') return;
    const sheet = e.target.closest('.sheet'); if (!sheet) return;
    const p = sheet.querySelector('[data-primary]'); if (p) { e.preventDefault(); p.click(); }
  });
}
