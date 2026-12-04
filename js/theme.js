// Light / dark / follow-the-phone theme.
import { S } from './store.js';

export function applyTheme() {
  const t = (S() && S().settings.theme) || 'auto';
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = dark ? '#0E1A2B' : '#1F3A5F';
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
