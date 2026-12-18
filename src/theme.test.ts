import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STYLES } from './styles';

// Wealthfolio hands its theme to the addon as CSS variables (light or dark, gain colors),
// so a literal color here would ignore it. Bank colors are user data and live in src/lib/bank.ts.
const SCANNED = ['styles.ts', 'components', 'pages'];
const LITERAL = [
  /#[0-9a-f]{3,8}\b/i,
  /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i,
  /(?:[:=]\s*|['"`])(?:white|black|red|green|blue|gray|grey|orange|yellow|purple|pink|brown|silver|navy|maroon|olive|teal|lime|aqua|fuchsia)(?=\s*['"`;},!)])/i,
];

// Names from apps/frontend/src/globals.css and the generated themes in Wealthfolio v3.13.1, all
// present since 3.13.0. Never --gain or --loss for a status: data-gain-colors="red-up" swaps them,
// and an error would turn green.
// A bank badge's tint is user data, computed in src/lib/bank.ts and set on the badge by BankMark.
const BANK_VARIABLES = new Set(['bank-ink', 'bank-fill', 'bank-ink-dark', 'bank-fill-dark']);
// The width of a menu's button, which the positioner of Wealthfolio's Select sets on its list.
const MENU_VARIABLES = new Set(['anchor-width']);

const HOST_VARIABLES = new Set([
  'background',
  'foreground',
  'card',
  'card-foreground',
  'popover',
  'popover-foreground',
  'primary',
  'primary-foreground',
  'secondary',
  'secondary-foreground',
  'muted',
  'muted-foreground',
  'accent',
  'accent-foreground',
  'border',
  'input',
  'input-bg',
  'ring',
  'color-black',
  // Shapes, as the @wealthfolio/ui Button, Card, Badge, Input and Switch read them.
  'radius',
  'card-border',
  'card-radius',
  'card-shadow',
  'badge-radius',
  'control-radius',
  'field-border',
  'field-shadow',
  'field-glow',
  'button-radius',
  'button-border',
  'button-image',
  'button-shadow',
  'button-weight',
  'button-outline-bg',
  'button-outline-border',
  'button-outline-hover-bg',
  'button-outline-image',
  'button-outline-shadow',
  'switch-on',
  'switch-off',
  'switch-thumb',
  'switch-thumb-shadow',
  'switch-thumb-size',
  'switch-width',
  'switch-height',
  // The segmented control, as the @wealthfolio/ui AnimatedToggleGroup reads it.
  'segmented-radius',
  'segmented-thumb',
  'segmented-thumb-image',
  'segmented-thumb-shadow',
  // The monospace font of the theme, which Cupertino replaces.
  'font-mono',
  ...['success', 'warning', 'destructive', 'info'].flatMap((s) => [
    s,
    `${s}-foreground`,
    `${s}-subtle`,
    `${s}-subtle-foreground`,
    `${s}-subtle-border`,
  ]),
]);

// Wealthfolio's text size scales the root font size, so a size in px would stay put. An SVG's
// fontSize attribute is in the units of its viewBox and scales with the SVG, so it is not matched.
const FIXED_FONT_SIZE = [/font-size\s*:\s*-?[\d.]+px/i, /fontSize\s*:\s*(?:-?[\d.]+\s*[,}]|['"`][^'"`]*px)/];

const root = new URL('./', import.meta.url);
const files = SCANNED.flatMap((entry) =>
  entry.includes('.')
    ? [entry]
    : readdirSync(new URL(entry, root), { recursive: true, encoding: 'utf8' })
        .filter((name) => /\.tsx?$/.test(name) && !name.endsWith('.test.ts'))
        .map((name) => `${entry}/${name}`),
);

describe('host theme', () => {
  it('scans the stylesheet, the components and the pages', () => {
    expect(files).toContain('styles.ts');
    expect(files.some((f) => f.startsWith('components/'))).toBe(true);
    expect(files.some((f) => f.startsWith('pages/'))).toBe(true);
  });

  it.each(files)('%s takes every color from the host theme', (file) => {
    const literals = readFileSync(new URL(file, root), 'utf8')
      .split('\n')
      .flatMap((line, i) => (LITERAL.some((re) => re.test(line)) ? [`${i + 1}: ${line.trim()}`] : []));
    expect(literals).toEqual([]);
  });

  it.each(files)('%s only reads variables the host defines', (file) => {
    const source = readFileSync(new URL(file, root), 'utf8');
    const used = [...source.matchAll(/var\(--([a-z0-9-]+)/g)].map((m) => m[1]);
    expect(
      used.filter((name) => !HOST_VARIABLES.has(name) && !BANK_VARIABLES.has(name) && !MENU_VARIABLES.has(name)),
    ).toEqual([]);
    expect(source).not.toMatch(/(?:^|[{;\s])--[a-z][a-z0-9-]*\s*:/m);
  });

  it.each(files)('%s sizes its text in rem, so it follows the host text size', (file) => {
    const fixed = readFileSync(new URL(file, root), 'utf8')
      .split('\n')
      .flatMap((line, i) => (FIXED_FONT_SIZE.some((re) => re.test(line)) ? [`${i + 1}: ${line.trim()}`] : []));
    expect(fixed).toEqual([]);
  });

  it('draws the switch with the host switch variables', () => {
    const rules = STYLES.split('\n').filter((line) => line.startsWith('.ebs-switch'));
    const css = rules.join('\n');
    expect(rules.length).toBeGreaterThan(0);
    for (const name of ['switch-off', 'switch-on', 'switch-thumb', 'switch-thumb-shadow', 'switch-thumb-size']) {
      expect(css).toContain(`var(--${name})`);
    }
    expect(css).not.toMatch(/var\(--(?:input|background|primary)\)/);
  });
});
