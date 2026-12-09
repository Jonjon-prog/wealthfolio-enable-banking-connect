import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Wealthfolio hands its theme to the addon as CSS variables (light or dark, gain colours),
// so a literal colour here would ignore it. Bank colours are user data and live in src/lib/bank.ts.
const SCANNED = ['styles.ts', 'components', 'pages'];
const LITERAL = [
  /#[0-9a-f]{3,8}\b/i,
  /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i,
  /(?:[:=]\s*|['"`])(?:white|black|red|green|blue|gray|grey|orange|yellow|purple|pink|brown|silver|navy|maroon|olive|teal|lime|aqua|fuchsia)(?=\s*['"`;},!)])/i,
];

// Names from apps/frontend/src/globals.css in Wealthfolio v3.13.1. Never --gain or --loss for a
// status: data-gain-colors="red-up" swaps them, and an error would turn green.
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
  ...['success', 'warning', 'destructive', 'info'].flatMap((s) => [
    s,
    `${s}-foreground`,
    `${s}-subtle`,
    `${s}-subtle-foreground`,
    `${s}-subtle-border`,
  ]),
]);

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

  it.each(files)('%s takes every colour from the host theme', (file) => {
    const literals = readFileSync(new URL(file, root), 'utf8')
      .split('\n')
      .flatMap((line, i) => (LITERAL.some((re) => re.test(line)) ? [`${i + 1}: ${line.trim()}`] : []));
    expect(literals).toEqual([]);
  });

  it.each(files)('%s only reads variables the host defines', (file) => {
    const source = readFileSync(new URL(file, root), 'utf8');
    const used = [...source.matchAll(/var\(--([a-z0-9-]+)/g)].map((m) => m[1]);
    expect(used.filter((name) => !HOST_VARIABLES.has(name))).toEqual([]);
    expect(source).not.toMatch(/(?:^|[{;\s])--[a-z][a-z0-9-]*\s*:/m);
  });
});
