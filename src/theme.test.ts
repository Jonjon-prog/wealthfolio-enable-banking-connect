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

// Names from apps/frontend/src/globals.css and the generated themes in Wealthfolio v3.14.1, all
// present since 3.13.0. Never --gain or --loss for a status: data-gain-colors="red-up" swaps them,
// and an error would turn green.
// A bank's tint is user data, computed in src/lib/bank.ts and set by BankMark and BankLabel.
const BANK_VARIABLES = new Set([
  'bank-ink',
  'bank-fill',
  'bank-ink-dark',
  'bank-fill-dark',
  'bank-text',
  'bank-text-dark',
]);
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
  'card-bg',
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
  'button-destructive-border',
  'button-destructive-shadow',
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

  // A container width can be fractional (scaling, zoom, text size): a step written as max-width:34rem and
  // min-width:34.0625rem leaves widths between them with neither layout.
  it('meets each narrow layout of the page with its wide one, with no width left between them', () => {
    const queries = [...STYLES.matchAll(/@container ebs-page \(([^)]*)\)/g)].map((m) => m[1]);
    const narrow = queries.flatMap((q) => q.match(/^max-width:(.+)$/)?.slice(1) ?? []);
    expect(narrow.length).toBeGreaterThan(0);
    for (const width of narrow) expect(queries).toContain(`width>${width}`);
    expect(queries.filter((q) => q.startsWith('min-width:'))).not.toContainEqual(expect.stringMatching(/\.0625rem$/));
  });

  it('lets the count and the last sync of an account wrap on a narrow page', () => {
    const narrow = STYLES.slice(STYLES.indexOf('@container ebs-page (max-width:34rem)'));
    expect(narrow).toMatch(/\.ebs-cnt,\.ebs-last\{[^}]*white-space:normal/);
  });

  // The tags column takes its content's width first: without a floor, a long tag and its button left the
  // name a few pixels, one letter per line.
  it('keeps room for the name of an account beside its tags', () => {
    expect(STYLES).toMatch(/^\.ebs-acct\{[^}]*grid-template-columns:minmax\(10rem,1fr\) auto auto auto;/m);
  });

  // With that floor, a button that cannot wrap pushed the row's actions out of the card in the theme's mono font.
  it('lets the label of the button beside an account wrap when the row is too tight', () => {
    expect(STYLES).toMatch(/^\.ebs-ov \.ebs-acct \.ebs-tags \.ebs-btn\{[^}]*white-space:normal/m);
  });

  it('lets the last sync of an account wrap beside its tags too', () => {
    const rules = [...STYLES.matchAll(/([^{}\n]*)\{([^{}]*)\}/g)].filter(([, selector]) =>
      /\.ebs-last\b/.test(selector),
    );
    expect(rules.length).toBeGreaterThan(0);
    for (const [, , declarations] of rules) expect(declarations).not.toContain('white-space:nowrap');
  });

  // Wealthfolio's stylesheet has a utility of that name, which drew a second, dark border around the badge.
  it('names no variant of a badge after a Tailwind utility', () => {
    expect(STYLES).not.toMatch(/\.outline\b/);
    expect(STYLES).toContain('.ebs-badge.plain{');
  });

  it('gives the pencil of Manage bank the color of the overview one', () => {
    const color = (selector: string) =>
      STYLES.match(
        new RegExp(`(?:^|[},])(?:[^{}]*,)?${selector}(?:,[^{]*)?\\{(?:[^}]*;)?color:var\\(--([a-z-]+)\\)`, 'm'),
      )?.[1];
    expect(color('\\.ebs-bkl \\.ebs-ib')).toBe(color('\\.ebs-ov \\.ebs-ib'));
    expect(color('\\.ebs-bkl \\.ebs-ib:enabled:hover')).toBe(color('\\.ebs-ov \\.ebs-ib:enabled:hover'));
  });

  // Manage bank lives in a portal outside .ebs-ov, so the overview's button rules miss its Link.
  it('sets the icon of a button in Manage bank before its text, at the size of the overview', () => {
    const rule = (selector: string) => STYLES.match(new RegExp(`(?:^|[},])${selector}[,{][^}]*}`, 'm'))?.[0] ?? '';
    expect(rule('\\.ebs-bkl \\.ebs-btn')).toMatch(/display:inline-flex/);
    expect(rule('\\.ebs-bkl \\.ebs-btn')).toMatch(/align-items:center/);
    expect(rule('\\.ebs-bkl \\.ebs-btn svg')).toMatch(/width:1rem;height:1rem/);
  });

  it('gives the tabs of Transactions and their numbers the shapes of the host', () => {
    expect(STYLES).toMatch(/^\.ebs-tx-tab\{[^}]*border-radius:var\(--button-radius\)/m);
    expect(STYLES).toMatch(/^\.ebs-tx-tab>span\{[^}]*border-radius:var\(--badge-radius\)/m);
  });

  // --card-border is see-through on Signature and Cupertino, where only a card's shadow tells it from the page.
  it('frames the two sides of a transaction with a border every theme shows, on an opaque card', () => {
    const box = STYLES.match(/^\.ebs-tx-box\{[^}]*}/m)?.[0] ?? '';
    expect(box).toContain('border:1px solid var(--border)');
    expect(box).toContain('border-radius:var(--card-radius)');
    expect(box).toContain('background-color:var(--card)');
  });

  it('fades what an import just brought, never its frame, which was there before', () => {
    const faded = [...STYLES.matchAll(/([^{}]*\.ebs-tx-side\.just[^{}]*)\{/g)].map((m) => m[1]);
    expect(faded).toHaveLength(2);
    for (const selectors of faded) {
      for (const one of selectors.split(',').filter((s) => s.includes('.just'))) {
        expect(one.trim()).toBe('.ebs-tx-side.just>:not(h2)');
      }
    }
  });

  it('fades an alert of Transactions in 200 ms at most under reduced motion', () => {
    const reduced = STYLES.slice(STYLES.lastIndexOf('@media (prefers-reduced-motion:reduce)'));
    expect(reduced).toMatch(/\.ebs-tx-alert[^{}]*\{[^}]*animation-duration:\.2s/);
  });

  const rulesOf = (selector: string) =>
    [...STYLES.matchAll(/([^{}\n]*)\{([^{}]*)\}/g)].filter(([, s]) => s.split(',').includes(selector)).map((m) => m[2]);

  // Wealthfolio 3.14.0 has no --card-bg.
  it('paints its cards as Wealthfolio does, and falls back where the theme has no card fill', () => {
    const fills = [...rulesOf('.ebs-card'), ...rulesOf('.ebs-panel'), ...rulesOf('.ebs-band.fail')].join(';');
    expect(fills.match(/var\(--card-bg,var\(--card\)\)/g)).toHaveLength(3);
    for (const [read] of STYLES.matchAll(/var\(--card-bg[^)]*\)?/g)) expect(read).toBe('var(--card-bg,var(--card)');
  });

  // A see-through ring would let the color of the bank under it show.
  it('keeps the ring around a hovered badge opaque', () => {
    const ring = [...rulesOf('.ebs-bank-badge:hover .ebs-mark'), ...rulesOf('.dark .ebs-bank-badge:hover .ebs-mark')];
    expect(ring).toHaveLength(2);
    for (const rule of ring) expect(rule).toContain('0 0 0 2px var(--card),');
  });

  it('changes the icon and the light of the band without a fade, which would play as the page opens', () => {
    expect(rulesOf('.ebs-band-ic svg').join()).not.toContain('transition');
    expect(rulesOf('.ebs-led').join()).not.toContain('transition');
  });

  it('holds the switch and the choice of the schedule still while the settings are read', () => {
    const still = '.ebs-still .ebs-switch,.ebs-still .ebs-switch::after,.ebs-still .ebs-seg{transition:none}';
    expect(STYLES).toContain(still);
  });

  it('keeps the title and the text of a dialog clear of its close cross, on both sides where they are centered', () => {
    expect(STYLES).toMatch(/^\.ebs-dialog \[data-slot=dialog-header\]\{padding-inline-end:2\.5rem\}/m);
    expect(STYLES).toMatch(
      /@media \(width<640px\)\{\.ebs-dialog \[data-slot=dialog-header\]\{padding-inline-start:2\.5rem\}\}/,
    );
  });

  // Wealthfolio's own duration is important in its utilities layer: only an important rule of an earlier layer wins.
  it('fades a dialog in and out within 200 ms under reduced motion', () => {
    const reduced = STYLES.split('@media (prefers-reduced-motion:reduce){').slice(1).join();
    expect(reduced).toMatch(/@layer base\{\.ebs-dialog\{transition-duration:\.2s!important\}\}/);
  });
});
