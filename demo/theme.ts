/** Wealthfolio's themes, in its picker order (themes/generated/registry.ts). */
export const THEMES = [
  'signature',
  'classic',
  'ember',
  'cupertino',
  'newspaper',
  'cyber',
  'terminal',
  'poster',
] as const;
export const MODES = ['light', 'dark'] as const;
export const GAIN_COLORS = ['green-up', 'red-up', 'red-up-blue-down'] as const;
export const FONTS = ['sans', 'mono', 'serif'] as const;
/** The Text size setting (themes/text-size.ts): 87.5 %, 100 %, 115 % and 130 % of the root font size. */
export const TEXT_SIZES = ['small', 'default', 'large', 'extra-large'] as const;

export type Theme = (typeof THEMES)[number];
export type Mode = (typeof MODES)[number];
export type GainColors = (typeof GAIN_COLORS)[number];
export type Font = (typeof FONTS)[number];
export type TextSize = (typeof TEXT_SIZES)[number];

export interface DemoTheme {
  theme: Theme;
  mode: Mode;
  gain: GainColors;
  font: Font;
  text: TextSize;
}

/** The font each theme suggests; Wealthfolio applies it when the user picks the theme. */
const SUGGESTED_FONT: Partial<Record<Theme, Font>> = {
  signature: 'sans',
  classic: 'mono',
  cupertino: 'sans',
  terminal: 'mono',
  poster: 'sans',
};

/** Wealthfolio's defaults for a new profile: Signature, light, green up, its sans font, default size. */
export const DEFAULT_THEME: DemoTheme = {
  theme: 'signature',
  mode: 'light',
  gain: 'green-up',
  font: 'sans',
  text: 'default',
};

const fontFor = (theme: Theme): Font => SUGGESTED_FONT[theme] ?? DEFAULT_THEME.font;

const pick = <T extends string>(options: readonly T[], value: string | null): T | undefined =>
  options.find((o) => o === value);

/**
 * Reads the choice from the address. An unknown value falls back to the default. Before the eight themes,
 * `theme` held the mode of the only theme, Classic: `?theme=dark` still opens Classic in dark.
 */
export function themeFrom(params: URLSearchParams): DemoTheme {
  const raw = params.get('theme');
  const legacy = pick(MODES, raw);
  const theme = legacy ? 'classic' : (pick(THEMES, raw) ?? DEFAULT_THEME.theme);
  return {
    theme,
    mode: pick(MODES, params.get('mode')) ?? legacy ?? DEFAULT_THEME.mode,
    gain: pick(GAIN_COLORS, params.get('gain')) ?? DEFAULT_THEME.gain,
    font: pick(FONTS, params.get('font')) ?? fontFor(theme),
    text: pick(TEXT_SIZES, params.get('text')) ?? DEFAULT_THEME.text,
  };
}

/** Picking a theme also picks the font it suggests, as in Wealthfolio's Settings → Appearance. */
export const withThemeId = (current: DemoTheme, theme: Theme): DemoTheme => ({
  ...current,
  theme,
  font: SUGGESTED_FONT[theme] ?? current.font,
});

/** Keeps the choice in the address, so a reload or another scenario opens with it. Defaults are left out. */
export function withTheme(params: URLSearchParams, choice: DemoTheme) {
  const next = new URLSearchParams(params);
  const defaults: DemoTheme = { ...DEFAULT_THEME, font: fontFor(choice.theme) };
  for (const key of ['theme', 'mode', 'gain', 'font', 'text'] as const) {
    if (choice[key] === defaults[key]) next.delete(key);
    else next.set(key, choice[key]);
  }
  return next;
}

/**
 * Sets what Wealthfolio's applyHostTheme (addons/iframe/addon-sandbox-theme.ts) sets in the addon's frame:
 * data-theme, the mode class and color scheme, data-text-size and data-gain-colors on <html>, and the font class
 * on <body>. The variables come from host-theme.css instead of the host's computed values.
 */
export function applyTheme({ theme, mode, gain, font, text }: DemoTheme) {
  const html = document.documentElement;
  html.setAttribute('data-theme', theme);
  html.setAttribute('data-text-size', text);
  html.setAttribute('data-gain-colors', gain);
  html.classList.remove(...MODES);
  html.classList.add(mode);
  html.style.colorScheme = mode;
  document.body.classList.remove(...FONTS.map((f) => `font-${f}`));
  document.body.classList.add(`font-${font}`);
}
