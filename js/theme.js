// Light / dark / follow-the-phone theme.
import { S } from './store.js';

export const DEFAULT_PALETTE = 'navy';
/** Colour schemes: id -> [name, header, primary, background, accent] (accent/background used for the preview swatch). */
export const PALETTES = {
  navy: ['Plant navy', '#1C3557', '#2B4C78', '#F3F4F1', '#E07B00'],
  hardwood: ['Hardwood', '#1F3D33', '#245041', '#F4F1EA', '#C0722A'],
  graphite: ['Graphite', '#23272E', '#2D3440', '#F2F2F0', '#F28C1B'],
  steel: ['Steel blue', '#0F3B57', '#11618F', '#F1F5F8', '#19A1C9'],
};

export function applyTheme() {
  const t = (S() && S().settings.theme) || 'auto';
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.dataset.palette = (S() && S().settings.palette) || DEFAULT_PALETTE;
  const m = document.querySelector('meta[name="theme-color"]');
  if (m) m.content = getComputedStyle(document.documentElement).getPropertyValue('--head').trim() || '#1C3557';
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
