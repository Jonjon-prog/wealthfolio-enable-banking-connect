import { describe, expect, it } from 'vitest';
import { DEFAULT_THEME, themeFrom, withTheme, withThemeId } from './theme';

const read = (query: string) => themeFrom(new URLSearchParams(query));

describe('themeFrom', () => {
  it("opens on Wealthfolio's defaults", () => {
    expect(read('')).toEqual({ theme: 'signature', mode: 'light', gain: 'green-up', font: 'sans', text: 'default' });
  });

  it('keeps the meaning of an address from before the eight themes', () => {
    expect(read('theme=dark')).toEqual({ ...DEFAULT_THEME, theme: 'classic', mode: 'dark', font: 'mono' });
    expect(read('theme=dark&mode=light&gain=red-up')).toMatchObject({
      theme: 'classic',
      mode: 'light',
      gain: 'red-up',
    });
  });

  it('reads every choice', () => {
    expect(read('theme=poster&mode=dark&gain=red-up-blue-down&font=serif&text=extra-large')).toEqual({
      theme: 'poster',
      mode: 'dark',
      gain: 'red-up-blue-down',
      font: 'serif',
      text: 'extra-large',
    });
  });

  it('falls back to the default for an unknown value', () => {
    expect(read('theme=solarized&mode=dim&gain=blue&font=cursive&text=huge')).toEqual(DEFAULT_THEME);
  });

  it("uses the theme's suggested font unless one is given", () => {
    expect(read('theme=terminal').font).toBe('mono');
    expect(read('theme=ember').font).toBe('sans');
    expect(read('theme=terminal&font=serif').font).toBe('serif');
  });
});

describe('withTheme', () => {
  it('writes only what differs from the defaults and keeps the other parameters', () => {
    const params = withTheme(new URLSearchParams('scenario=connected&theme=dark'), {
      ...DEFAULT_THEME,
      mode: 'dark',
      text: 'large',
    });
    expect(params.toString()).toBe('scenario=connected&mode=dark&text=large');
  });

  it("leaves out the theme's suggested font and reads back the same choice", () => {
    const choice = { ...DEFAULT_THEME, theme: 'classic' as const, font: 'mono' as const };
    const params = withTheme(new URLSearchParams(), choice);
    expect(params.toString()).toBe('theme=classic');
    expect(themeFrom(params)).toEqual(choice);
  });
});

describe('withThemeId', () => {
  it('applies the font a theme suggests and keeps the font otherwise', () => {
    expect(withThemeId(DEFAULT_THEME, 'terminal').font).toBe('mono');
    expect(withThemeId({ ...DEFAULT_THEME, font: 'serif' }, 'cyber').font).toBe('serif');
  });
});
