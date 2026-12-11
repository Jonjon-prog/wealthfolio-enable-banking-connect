import './host-components.css';
import './host-theme.css';

export const THEMES = ['light', 'dark'] as const;
export const GAIN_COLORS = ['green-up', 'red-up', 'red-up-blue-down'] as const;

export type Theme = (typeof THEMES)[number];
export type GainColors = (typeof GAIN_COLORS)[number];

export interface DemoTheme {
  theme: Theme;
  gain: GainColors;
}

const pick = <T extends string>(options: readonly T[], value: string | null): T =>
  options.find((o) => o === value) ?? options[0];

export const themeFrom = (params: URLSearchParams): DemoTheme => ({
  theme: pick(THEMES, params.get('theme')),
  gain: pick(GAIN_COLORS, params.get('gain')),
});

/** Sets what Wealthfolio's applyHostTheme sets on the iframe's <html>: the class, the color scheme and data-gain-colors. */
export function applyTheme({ theme, gain }: DemoTheme) {
  const html = document.documentElement;
  html.classList.remove(...THEMES);
  html.classList.add(theme);
  html.style.colorScheme = theme;
  html.setAttribute('data-gain-colors', gain);
}

/** Keeps the choice in the address, so a reload or another scenario opens with it. */
export function withTheme(params: URLSearchParams, { theme, gain }: DemoTheme) {
  const next = new URLSearchParams(params);
  if (theme === 'light') next.delete('theme');
  else next.set('theme', theme);
  if (gain === 'green-up') next.delete('gain');
  else next.set('gain', gain);
  return next;
}
