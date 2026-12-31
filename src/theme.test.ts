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
  'input-height',
  'ring',
  'color-black',
  // Shapes, as the @wealthfolio/ui Button, Card, Badge and Input read them.
  'radius',
  'card-bg',
  'card-border',
  'card-radius',
  'card-shadow',
  'card-title-case',
  'card-title-size',
  'card-title-tracking',
  'badge-radius',
  'control-radius',
  'field-border',
  'field-shadow',
  'field-glow',
  'surface-highlight',
  'button-radius',
  'button-border',
  'button-image',
  'button-shadow',
  'button-weight',
  'control-size',
  'button-destructive-bg',
  'button-destructive-border',
  'button-destructive-foreground',
  'button-destructive-hover-bg',
  'button-destructive-shadow',
  'button-outline-bg',
  'button-outline-border',
  'button-outline-hover-bg',
  'button-outline-image',
  'button-outline-shadow',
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

  // Its own rules came after the host's utilities and won over them, reduced motion included.
  it("leaves the look and the motion of the switch to Wealthfolio's own", () => {
    expect(readFileSync(new URL('components/ui.tsx', root), 'utf8')).toMatch(
      /import \{[^}]*\bSwitch\b[^}]*\} from '@wealthfolio\/ui'/,
    );
    const rules = STYLES.split('\n').filter((line) => /ebs-switch|role=switch|data-slot=switch/.test(line));
    expect(rules).toEqual([expect.stringMatching(/^\.ebs-still [^{]*\{transition:none\}$/)]);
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

  // The selectors, one by one, of every rule that sets a property, a list in :is() or :not() kept whole.
  const settersOf = (property: string) =>
    [...STYLES.matchAll(/([^{}\n]*)\{([^{}]*)\}/g)]
      .filter(([, , css]) => new RegExp(`(?:^|;)${property}:`).test(css))
      .flatMap(([, selectors]) => selectors.split(/,(?![^(]*\))/));

  describe('buttons', () => {
    const wide = STYLES.slice(0, STYLES.indexOf('@media (width<64rem),(pointer:coarse){'));
    const touch = STYLES.match(/@media \(width<64rem\),\(pointer:coarse\)\{\n([\s\S]*?)\n\}/)?.[1] ?? '';
    const rule = (selector: string, css = STYLES) =>
      css
        .split('\n')
        .filter((line) => line.startsWith(`${selector}{`))
        .map((line) => line.slice(selector.length + 1, -1))
        .join(';');

    it('have one small size in the whole addon, the one of the pages of Wealthfolio', () => {
      expect(rule('.ebs-btn-sm', wide)).toContain('min-height:2.25rem');
      expect(rule('.ebs-btn.ebs-ib', wide)).toContain('width:2.25rem;height:2.25rem');
      const sized = [...settersOf('min-height'), ...settersOf('height')];
      expect(sized.filter((one) => /\.ebs-(btn|ib|tx-reload|all)\S*$/.test(one)).sort()).toEqual([
        '.ebs-btn',
        '.ebs-btn-sm',
        '.ebs-btn.ebs-ib',
        '.ebs-btn.ebs-ib',
        '.ebs-btn:not(.ebs-btn-sm,.ebs-ib)',
      ]);
      expect(settersOf('width').filter((one) => /\.ebs-ib$/.test(one))).toEqual(['.ebs-btn.ebs-ib']);
    });

    it('take the height of a control from the theme, and 44 px on a narrow or a touch screen as in Wealthfolio', () => {
      expect(rule('.ebs-btn', wide)).toContain('min-height:var(--control-size)');
      expect(rule('.ebs-btn:not(.ebs-btn-sm,.ebs-ib)', touch)).toBe('min-height:2.75rem');
    });

    it('answer a finger on 44 px when small, without growing to the eye', () => {
      expect(rule(':is(.ebs-btn-sm,.ebs-ib)::after', touch)).toBe("content:'';position:absolute;inset:-.25rem");
      expect(rule('.ebs-btn', wide)).toContain('position:relative');
      expect(rule('.ebs-btn-sm', touch)).toBe('');
    });

    it('never share a point between the two buttons of an account', () => {
      const rem = (css: string, property: string) =>
        Number(css.match(new RegExp(`(?:^|;)${property}:(-?[\\d.]+)rem`))?.[1]);
      const beyond = -rem(rule('.ebs-act>.ebs-ib::after'), 'inset-inline');
      expect(beyond).toBeGreaterThan(0);
      expect(rem(rule('.ebs-act'), 'gap')).toBeGreaterThanOrEqual(2 * beyond);
    });

    it('keep a label of two lines clear of their edges', () => {
      expect(rule('.ebs-btn')).toContain('padding:.375rem 1.25rem');
      expect(rule('.ebs-btn')).toContain('text-align:center');
      expect(rule('.ebs-btn')).not.toContain('white-space');
      expect(rule('.ebs-btn-sm')).toContain('padding:.25rem 1rem');
      expect(settersOf('padding-block').filter((one) => /\.ebs-btn\S*$/.test(one))).toEqual([]);
    });

    it('set their icon before their text, at one size', () => {
      expect(rule('.ebs-btn')).toMatch(/display:inline-flex;align-items:center;/);
      expect(rule('.ebs-btn svg')).toBe('flex:none;width:1rem;height:1rem');
      expect(settersOf('width').filter((one) => /\.ebs-(btn|ib)\S* svg$/.test(one))).toEqual(['.ebs-btn svg']);
    });

    // Without a frame, its text is what the eye lines up: .5rem of margin and .5rem of padding are the 1rem of the card.
    it('line up the text of the button of the history with its title', () => {
      expect(rule('.ebs-all')).toBe('margin:.25rem .5rem .625rem;padding-inline:.5rem');
      expect(rule('.ebs-ph')).toContain('padding:.875rem 1rem .625rem');
    });

    it('draw an icon alone in one color, whatever the page or the dialog', () => {
      expect(rule('.ebs-btn.ebs-ib')).toContain('color:var(--muted-foreground)');
      expect(settersOf('color').filter((one) => one.includes('.ebs-ib'))).toEqual([
        '.ebs-btn.ebs-ib',
        '.ebs-ov .ebs-btn.ebs-ib.running',
      ]);
    });

    it('show the focus as Wealthfolio does', () => {
      const focus = STYLES.split('\n').find((line) => line.startsWith(':is(.ebs-btn,')) ?? '';
      expect(focus).toMatch(/:focus-visible\{outline:2px solid var\(--ring\);outline-offset:2px\}$/);
      expect(focus).toContain('.ebs-link');
    });

    // Filled red where the theme says so: a pale one on Cupertino.
    it('confirm a removal in the red of the theme, hovered too', () => {
      const filled = rule('.ebs-btn.ebs-btn-danger');
      expect(filled).toContain('background-color:var(--button-destructive-bg)');
      expect(filled).toContain('color:var(--button-destructive-foreground)');
      expect(filled).toContain('box-shadow:var(--button-destructive-shadow)');
      const hover = rule('.ebs-dialog .ebs-btn-danger:enabled:hover');
      expect(hover).toContain('background-color:var(--button-destructive-hover-bg)');
      expect(hover).toContain('color:var(--button-destructive-foreground)');
    });

    it('open that confirmation from an outlined button, as nothing is removed yet', () => {
      const opener = rule('.ebs-btn.ebs-btn-warn');
      expect(opener).toContain('border-color:var(--border)');
      expect(opener).toContain('background:none');
      expect(opener).toContain('color:var(--destructive-subtle-foreground)');
      expect(opener).not.toContain('--button-destructive');
    });
  });

  describe('fields, notes and alerts', () => {
    const BORDER = 'border:1px solid color-mix(in oklab,currentColor 12%,transparent)';
    const rule = (selector: string) =>
      STYLES.split('\n')
        .filter((line) => line.startsWith(`${selector}{`))
        .map((line) => line.slice(selector.length + 1, -1))
        .join(';');

    it('write a field at the size of Wealthfolio, larger under 768 px, where iOS zooms on a smaller one', () => {
      expect(rule('.ebs-input,.ebs-textarea')).toContain('font-size:.875rem;line-height:1.25rem');
      expect(STYLES).toContain('@media (width<768px){.ebs-input,.ebs-textarea{font-size:1rem;line-height:1.5rem}}');
      const sized = settersOf('font-size').filter((one) => /\.ebs-(input|textarea|url|mono)$/.test(one));
      // An address to copy is never typed in: larger, it would only take more lines.
      expect(new Set(sized)).toEqual(new Set(['.ebs-input', '.ebs-textarea', '.ebs-input.ebs-url']));
    });

    it('take the height of a field from the theme', () => {
      expect(rule('.ebs-input')).toContain('min-height:var(--input-height)');
    });

    it('show the example of a field in the muted color, whole, as it has to be read', () => {
      expect(rule(':is(.ebs-input,.ebs-textarea)::placeholder')).toBe('color:var(--muted-foreground);opacity:1');
    });

    it('frame a note and an alert as the alerts of Wealthfolio', () => {
      for (const one of ['.ebs-note', '.ebs-lctl.boxed,.ebs-kv .ebs-lctl', '.ebs-tx-alert', '.ebs-tx-todo']) {
        expect(rule(one)).toContain(BORDER);
      }
      expect(rule('.ebs-note')).toContain('padding:.75rem 1rem;font-size:.875rem;line-height:1.25rem');
    });

    // Its edges are those of the card: a frame of its own would draw a second border along them.
    it('leave a note against the edges of a card without a frame, but for the line above it', () => {
      expect(rule('.ebs-lcard>.ebs-note')).toContain('border-width:0;border-radius:0;box-shadow:none');
      expect(rule('.ebs-lcard>*+.ebs-note')).toBe('border-block-start-width:1px');
    });

    it('keep the color of an alert for its title, and write its sentences in the color of a text', () => {
      expect(rule('.ebs-lctl-m strong~span')).toBe('color:color-mix(in oklab,var(--foreground) 90%,transparent)');
      expect(rule('.ebs-lctl-m>svg')).toContain('background-color:color-mix(in oklab,currentColor 15%,transparent)');
    });

    it('write a dialog and the label of a field as Wealthfolio, never in capitals', () => {
      expect(rule('.ebs-dialog')).toBe('font-size:.875rem;line-height:1.25rem');
      expect(rule('.ebs-label')).toBe('font-size:.875rem;line-height:1.25rem;font-weight:500');
      expect(STYLES).not.toContain('text-transform:uppercase');
    });

    // The circle around its icon takes room a word needs there.
    it('narrow the sides of an alert on the narrowest page', () => {
      const tight = STYLES.match(/@container ebs-page \(width<20rem\)\{\n(\.ebs-lctl-m[\s\S]*?)\n\}/)?.[1] ?? '';
      expect(tight).toContain('.ebs-lctl-m{gap:.5rem}');
      expect(tight).toContain('.ebs-lctl.boxed,.ebs-kv .ebs-lctl{padding-inline:.625rem}');
    });
  });

  describe('card titles', () => {
    const TITLES = ':is(.ebs-bank-t,.ebs-ph,.ebs-lcard) h2';

    // Newspaper and Poster set them small, spaced and in capitals.
    it('take the size, the spacing and the case of the theme', () => {
      const title = STYLES.split('\n').find((line) => line.startsWith(`${TITLES}{`)) ?? '';
      expect(title).toContain('letter-spacing:var(--card-title-tracking)');
      expect(title).toContain('text-transform:var(--card-title-case)');
      expect(title).toContain('font-family:inherit');
    });

    // The size of the theme alone, 20 px on most, is the one of the title of the page.
    it('stay under the title of the page: 16 px at most on the overview, 18 px in Settings', () => {
      expect(rulesOf('.ebs-lcard h2').join()).toContain('font-size:min(var(--card-title-size),1.125rem)');
      const sizes = [...STYLES.matchAll(/var\(--card-title-size\)[^)]*\)/g)].map((m) => m[0]);
      expect(sizes).toEqual(['var(--card-title-size),1rem)', 'var(--card-title-size),1.125rem)']);
    });

    it('break a title of Settings longer than its card', () => {
      expect(rulesOf('.ebs-lcard h2').join()).toContain('overflow-wrap:break-word');
    });
  });

  describe('the tabs of Transactions', () => {
    const rule = (selector: string) => rulesOf(selector).join(';');

    // Filled in --foreground, the chosen one passed for a second filled button on the page.
    it('are drawn as a segmented choice of Wealthfolio, never as a filled button', () => {
      expect(rule('.ebs-tx-tabs')).toContain('background-color:var(--muted)');
      const chosen = rule('.ebs-tx-tab[aria-pressed=true]');
      expect(chosen).toContain('background-color:var(--segmented-thumb)');
      expect(chosen).toContain('background-image:var(--segmented-thumb-image)');
      expect(chosen).toContain('box-shadow:var(--segmented-thumb-shadow)');
      expect(chosen).not.toMatch(/background[^;]*var\(--(foreground|primary)\)/);
      expect(rule('.ebs-tx-tab')).toContain('border-radius:var(--segmented-radius)');
      expect(rule('.ebs-tx-tab>span')).toContain('border-radius:var(--badge-radius)');
    });

    // A full radius around two lines would draw a blob, its ends over the labels.
    it('wrap on a narrow screen, in a frame that stays a frame', () => {
      expect(rule('.ebs-tx-tabs')).toContain('flex-wrap:wrap');
      expect(rule('.ebs-tx-tabs')).toContain('border-radius:min(var(--segmented-radius),1.125rem)');
      expect(rule('.ebs-tx-tab')).not.toContain('white-space:nowrap');
    });
  });

  describe('the header of Transactions', () => {
    const WIDE = '@media (min-height:640px){@container ebs-page (min-width:56rem){\n';
    const [before, after = ''] = STYLES.split(WIDE);
    const kept = after.slice(0, after.indexOf('\n}}\n'));

    // On a phone or in a low window it would take the room of the list.
    it('stays in view on that page alone, in a window high and wide enough', () => {
      expect(kept).toContain('.ebs-tx .ebs-af-head{position:sticky;inset-block-start:0;');
      for (const line of kept.split('\n')) expect(line).toMatch(/^(@supports \([^{]*\)\{)?\.ebs-tx /);
      expect(before + after.slice(kept.length)).not.toContain('position:sticky');
    });

    it('lets the list show through as the header of Wealthfolio, less where nothing blurs it', () => {
      const [plain, blurred] = kept.split('@supports (backdrop-filter:blur(0)){');
      expect(plain).toContain('background-color:color-mix(in oklab,var(--background) 80%,transparent)');
      expect(plain).toContain('-webkit-backdrop-filter:blur(1.5rem);backdrop-filter:blur(1.5rem)');
      expect(blurred).toContain('background-color:color-mix(in oklab,var(--background) 60%,transparent)');
    });

    it('draws its line only once the page is scrolled', () => {
      expect(kept).toContain('border-block-end:1px solid transparent');
      expect(kept).toContain('.ebs-tx .ebs-af-head[data-stuck]::before{border-color:var(--border)}');
    });

    // The browser scrolls to what takes the focus, and would leave it under the header. The buttons of the header
    // itself are on screen already: with that margin, the list would move each time one of them takes the focus.
    it('never covers what takes the focus, nor moves the list for its own buttons', () => {
      const margins = kept.split('\n').filter((line) => line.includes('scroll-margin'));
      expect(margins).toEqual([
        '.ebs-tx :is(button,input,h2,pre):not(.ebs-af-head *){scroll-margin-block-start:5.5rem}',
      ]);
    });
  });

  // .ebs button{color:inherit} wins over one class alone: the color of the theme has to outweigh it.
  it('shows a link in the color of the theme, underlined without a hover, as a finger never hovers', () => {
    const link = rulesOf('.ebs-link').join(';');
    expect(link).toContain('text-decoration:underline');
    expect(link).not.toContain('color:var(');
    expect(rulesOf('button.ebs-link')).toEqual(['color:var(--primary)']);
    expect(rulesOf('.ebs-link:hover')).toEqual(['text-decoration-color:currentColor']);
  });

  it('keeps a link inside an alert in the color of the alert', () => {
    for (const one of ['.ebs-det .ebs-link', '.ebs-lctl .ebs-link', '.ebs .ebs-tx-todo>.ebs-link']) {
      expect(rulesOf(one).join(';')).toContain('color:inherit');
    }
  });

  it('draws an empty list of Transactions as the empty card of the overview', () => {
    const circle = rulesOf('.ebs-tx-empty>svg').join(';');
    expect(circle).toContain('width:5rem;height:5rem');
    expect(circle).toContain('background-color:var(--muted)');
    expect(rulesOf('.ebs-tx-empty>strong').join(';')).toContain('font-size:1.25rem');
  });

  // 13 px is no size of Wealthfolio, which writes in 12 and 14 px.
  it('writes in the sizes of Wealthfolio', () => {
    expect(settersOf('font-size').length).toBeGreaterThan(0);
    expect([...new Set(STYLES.match(/font-size:[\d.]+rem/g))]).not.toContain('font-size:.8125rem');
    for (const muted of ['.ebs-bank-t p', '.ebs-line-l span', '.ebs-cnt', '.ebs-hist-d', '.ebs-tx-date']) {
      expect(rulesOf(muted).join(';')).toContain('font-size:.75rem');
    }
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

  // The thumb slides on its own, inside the switch.
  it('holds the switch and the choice of the schedule still while the settings are read', () => {
    const still = [...STYLES.matchAll(/([^{}\n]*)\{transition:none\}/g)].flatMap((m) => m[1].split(','));
    for (const part of ['[role=switch]', '[role=switch] *', '.ebs-seg button']) {
      expect(still).toContain(`.ebs-still ${part}`);
    }
  });

  // A narrow screen with large text, the theme's mono font on top: what cannot wrap or shrink leaves its card.
  describe('on a narrow screen with large text', () => {
    // Every block of the narrow page: the overview has one, and so has Transactions.
    const narrow = [...STYLES.matchAll(/@container ebs-page \(max-width:34rem\)\{([\s\S]*?)\n\}/g)]
      .map((m) => m[1])
      .join('\n');
    const rule = (selector: string) => rulesOf(selector).join(';');
    const source = (file: string) => readFileSync(new URL(file, root), 'utf8');

    it('wraps the label of a button that reopens a bank', () => {
      expect(rule('.ebs-pending-actions>.ebs-btn')).toContain('max-width:100%');
      expect(rule('.ebs-pending-actions>.ebs-btn')).toContain('white-space:normal');
    });

    it.each(['components/PendingCard.tsx', 'components/BankWait.tsx'])(
      '%s puts the button under the address field when both do not fit',
      (file) => {
        expect(source(file)).toContain('className="ebs-paste"');
        expect(source(file)).not.toContain("flexWrap: 'nowrap'");
        expect(rule('.ebs-paste')).toContain('flex-wrap:wrap');
        expect(rule('.ebs-paste>.ebs-input')).toContain('flex:1 1 6rem');
        expect(rule('.ebs-paste>.ebs-input')).toContain('width:auto');
      },
    );

    // Under 20rem of page, which the default text size never meets on a screen of 320 px.
    const tight = [...STYLES.matchAll(/@container ebs-page \(width<20rem\)\{([\s\S]*?)\n\}/g)]
      .map((m) => m[1])
      .join('\n');
    const tightRule = (selector: string) =>
      [...tight.matchAll(/([^{}\n]*)\{([^{}]*)\}/g)]
        .filter(([, s]) => s.split(',').includes(selector))
        .map((m) => m[2])
        .join(';');

    describe('of an account line and the guide', () => {
      it('puts the buttons of an account under its text, which takes the whole line', () => {
        // With and without its last sync, so that the buttons stay in place as a sync starts.
        for (const line of ['.ebs-acct', '.ebs-acct.has-last']) {
          expect(tightRule(line)).toContain('grid-template-areas:"l l" "cnt act" "last last" "tags tags"');
        }
      });

      it('puts the button of an account to link beside its tag, or under it when both do not fit', () => {
        expect(tightRule('.ebs-acct.warn')).toContain('display:flex');
        expect(tightRule('.ebs-acct.warn>.ebs-line-l')).toContain('flex:1 0 100%');
        expect(tightRule('.ebs-acct.warn>.ebs-act')).toContain('margin-inline-start:auto');
        expect(rule('.ebs-line')).toContain('flex-wrap:wrap');
      });

      // Its label turns to "Copied", of another width: where it goes must not follow from it, or a click moves the page.
      it('puts Copy under its value in the form of the guide, whatever its label', () => {
        expect(tightRule('.ebs-kv>dd>.ebs-lgrow')).toBe('flex-basis:100%');
        expect(rule('.ebs-kv>dd>.ebs-lgrow')).toBe('flex-basis:100%');
      });

      it('leaves the title of the auto sync room beside its switch', () => {
        expect(tightRule('.ebs-g-switch')).toContain('gap:.5rem');
      });

      it('shortens the wires of the diagram before a name breaks', () => {
        expect(rule('.ebs-gw-node')).toContain('min-width:min-content');
        expect(rule('.ebs-gw-node')).toContain('overflow-wrap:normal');
        expect(tightRule('.ebs-gw-wire')).toContain('min-width:.5rem');
      });

      it('puts Replace under the line of the saved key, on its side, rather than cut its words', () => {
        expect(source('components/credentials-parts.tsx')).toMatch(
          /className="ebs-lgrow">\{t\('settings\.keyHidden'\)\}<\/span>\s*<button [^>]*className="ebs-link"/,
        );
        expect(rule('.ebs-lrow')).toContain('flex-wrap:wrap');
        expect(tightRule('.ebs-lrow>.ebs-lgrow:has(+.ebs-link)')).toBe('flex-basis:8rem');
        expect(tightRule('.ebs-lrow>.ebs-lgrow+.ebs-link')).toBe('margin-inline-start:auto');
      });
    });

    // The wire between two steps gets shorter than a chip with its sign beside its icon.
    describe('of the header of the guide', () => {
      const rem = (css: string, property: string) =>
        Number(css.match(new RegExp(`(?:^|;)${property}:(-?[\\d.]+)rem`))?.[1]);

      it('stands its chips up between two circles, clear of both', () => {
        const chip = tightRule('.ebs-gh .ebs-gh-chip');
        expect(chip).toContain('flex-direction:column');
        const bubble = rem(tightRule('.ebs-gh-bub'), 'width');
        const node = rem(tightRule('.ebs-gh-node'), 'width');
        const wide = 0.875 + 2 * 0.3125 + 0.125;
        expect(chip).toContain('padding:.25rem .3125rem');
        // 320 px in the largest text, 130%, less the padding of the page and of the header.
        const between = (320 / 20.8 - 2 - 2 * rem(tightRule('.ebs-gh'), 'padding-inline') - 3 * node) / 2;
        expect(between).toBeGreaterThan(wide);
        expect((between + node - bubble - wide) / 2).toBeGreaterThan(0.5);
      });

      it('keeps one height whatever the states: the circles and the wire set it, not the chips', () => {
        const bubble = tightRule('.ebs-gh-bub');
        expect(rem(bubble, 'height')).toBe(rem(bubble, 'width'));
        // The circle and the padding of its button, at its middle.
        expect(rem(tightRule('.ebs-gh-wire'), 'height')).toBe(rem(bubble, 'height') + 0.5);
      });

      it('stops a point before the chip, never over the circle it left', () => {
        for (const move of ['stop', 'bounce']) {
          expect(tightRule(`.ebs-gh-dots.${move}mid i`)).toBe(`animation-name:ebs-${move}-mid-tight`);
          const frames = STYLES.match(new RegExp(`@keyframes ebs-${move}-mid-tight\\{.*`))?.[0] ?? '';
          expect(frames).toContain('inset-inline-start:calc(50% - 1.2rem)');
          expect(frames).not.toContain('2.25rem');
        }
      });
    });

    it('keeps the room of a total on two lines while the line shows what it just imported', () => {
      expect(narrow).toMatch(/\.ebs-cnt\.flash\[data-held\]\{display:grid;/);
      expect(narrow).toMatch(/\.ebs-cnt\.flash\[data-held\]::before\{content:attr\(data-held\);[^}]*visibility:hidden/);
    });

    // The flash is bolder than the total: a hidden copy in its weight wraps where the total does not.
    it('measures the room of a total in the weight of the total, on narrow and wide pages', () => {
      const copies = rulesOf('.ebs-cnt.flash[data-held]::before');
      expect(copies).toHaveLength(2);
      for (const copy of copies) expect(copy).toContain('font-weight:400');
    });

    it('sends Retry under the error of the form of the guide rather than over it', () => {
      expect(rule('.ebs-kv>dd')).toContain('flex-wrap:wrap');
      expect(rule('.ebs-kv>dd>.ebs-lgrow:has(>.ebs-note)')).toContain('flex-basis:8rem');
    });

    it.each(['components/CredentialsCard.tsx', 'components/GuideKey.tsx'])(
      '%s sends Retry under the error of credentials that could not be read rather than over it',
      (file) => {
        expect(source(file)).toMatch(/className="ebs-lgrow">\s*<Note tone="bad">\{t\('settings\.unread'\)\}/);
        expect(rule('.ebs-lrow>.ebs-lgrow:has(>.ebs-note)')).toBe('flex-basis:8rem');
      },
    );

    it('sends how long the setup takes under its title rather than breaking the title', () => {
      expect(source('components/GuideWelcome.tsx')).toContain('className="ebs-gw-h"');
      expect(rule('.ebs-gw-h')).toContain('flex:1 0 auto');
      expect(rule('.ebs-gw-h')).toContain('max-width:100%');
    });

    it('wraps how long the access to a bank lasts rather than let it out of its row', () => {
      expect(rule('.ebs-bx-days')).toContain('flex:0 1 auto');
    });

    it('puts Link under the state of an account in Manage bank', () => {
      expect(rule('.ebs-bkl-e:has(>.ebs-btn-sm)')).toContain('flex-wrap:wrap');
      // The pencil of a linked account is a button too: it stays beside the name it goes with.
      expect(STYLES).not.toMatch(/\.ebs-bkl-e(:has\(>\.ebs-btn\))?\{[^}]*flex-wrap:wrap/);
    });

    it('shrinks the bank colors rather than letting them out of the dialog, still on one line', () => {
      expect(rule('.ebs-swatches')).toContain('flex-wrap:nowrap');
      expect(rule('.ebs-swatch')).toContain('flex:0 1 1.5rem');
      expect(rule('.ebs-swatch')).toContain('min-width:0');
      expect(rule('.ebs-swatch')).toContain('aspect-ratio:1');
    });

    it('keeps the bank name of Manage bank clear of the close cross', () => {
      expect(source('components/ManageBankDialog.tsx')).toContain('ebs-bank-id');
      expect(rule('.ebs-dialog .ebs-bank-id')).toContain('padding-inline-end:2.5rem');
      expect(rule('.ebs-bank-id strong')).toContain('overflow-wrap:anywhere');
    });

    it('puts Remove under its explanation when both do not fit', () => {
      expect(source('components/ManageBankDialog.tsx')).toContain('className="ebs-remove"');
      expect(rule('.ebs-remove')).toContain('flex-wrap:wrap');
      expect(rule('.ebs-remove>div')).toContain('flex:1 1 8rem');
    });

    it('puts Renew under the gauge of a consent', () => {
      expect(narrow).toMatch(/\.ebs-consent>\.ebs-line-r\{[^}]*flex-wrap:wrap/);
      // Only when the gauge at its narrowest and Renew do not fit: a wider basis would send Renew down sooner.
      expect(rule('.ebs-days')).toContain('min-width:7.5rem');
      expect(narrow).toMatch(/\.ebs-days\{flex:1 1 7\.5rem;/);
    });

    it('breaks a card title longer than its card, so the switch beside it stays in', () => {
      expect(rule('.ebs-ph h2')).toContain('min-width:0');
      expect(rule('.ebs-ph h2')).toContain('overflow-wrap:break-word');
      expect(rule('.ebs-ph h2')).toContain('hyphens:auto');
    });

    it('lets a choice of interval grow with its label', () => {
      expect(rule('.ebs-seg button')).toContain('min-height:2rem');
      expect(rule('.ebs-seg button')).not.toMatch(/(?:^|;)height:/);
    });

    it('sends the time of a history entry under its title rather than over it', () => {
      expect(rule('.ebs-hist-h')).toContain('flex-wrap:wrap');
      expect(rule('.ebs-hist-h strong')).toContain('flex:1 1 8rem');
      expect(rule('.ebs-hist-h strong')).toContain('overflow-wrap:break-word');
      expect(rule('.ebs-hist-h .ebs-when')).toContain('margin-inline-start:auto');
      // Its longest word counts as its narrowest width, up to that of the card, so the time leaves before a word breaks.
      expect(rule('.ebs-hist-h strong')).toContain('max-width:100%');
      expect(rule('.ebs-hist-h strong')).not.toContain('min-width');
      // A hyphen here would recut titles that fit on their lines: a long word goes on its own line instead.
      expect(rule('.ebs-hist-h strong')).not.toContain('hyphens');
    });

    // Wealthfolio's own trigger cuts its label with no ellipsis.
    it('wraps the label chosen in a menu', () => {
      expect(rule('.ebs-select')).toContain('height:auto');
      expect(rule('.ebs-select')).toContain('min-height:var(--input-height)');
      expect(rule('.ebs-select [data-slot=select-value]')).toContain('white-space:normal');
      expect(rule('.ebs-select [data-slot=select-value]')).toContain('display:block');
    });

    it('stacks the two filters of Transactions before cutting their labels', () => {
      expect(narrow).toMatch(/\.ebs-tx-menu\{flex:1 1 max-content;min-width:0;max-width:100%\}/);
    });

    it('breaks a word of the band wider than the band, a host name for one', () => {
      expect(narrow).toMatch(/\.ebs-band-m\{[^}]*flex-wrap:nowrap;overflow-wrap:anywhere/);
    });

    // Stretched with the menu, the search would set its two icons below the middle of its field.
    it('keeps the search of Transactions at its own height beside a menu of several lines', () => {
      expect(rule('.ebs-tx-filters')).toContain('align-items:flex-start');
    });

    it('wraps the label of the button of an address field once alone on its line and still too wide', () => {
      expect(rule('.ebs-paste>.ebs-btn')).toContain('max-width:100%');
      expect(rule('.ebs-paste>.ebs-btn')).toContain('white-space:normal');
    });

    it('wraps the label of the button of the empty card', () => {
      expect(rule('.ebs-empty .ebs-btn')).toContain('max-width:100%');
      expect(rule('.ebs-empty .ebs-btn')).toContain('white-space:normal');
    });

    it('breaks a bank name longer than its card', () => {
      expect(rule('.ebs-bank-t h2')).toContain('overflow-wrap:break-word');
    });

    // Up to 1024 px Wealthfolio's globals.css fades every button: a transition here would replace it, and the thumb
    // would jump.
    it('leaves the fade of a choice of interval to Wealthfolio', () => {
      expect(rule('.ebs-seg button')).not.toContain('transition');
    });

    it('keeps a label of two lines off the edges of its thumb', () => {
      expect(rule('.ebs-seg button')).toContain('padding:.25rem .5rem');
    });

    it('sends the tag of an archived account under its name rather than crush the name', () => {
      expect(source('components/ManageBankDialog.tsx')).toContain('className="ebs-bkl-n"');
      expect(rule('.ebs-bkl-n')).toContain('flex-wrap:wrap');
      expect(rule('.ebs-bkl-n')).toContain('min-width:0');
    });

    // Wealthfolio's globals.css sets break-word on every span up to 1024 px, over what a span would inherit.
    it('breaks a word wider than the band in its sentences too', () => {
      expect(narrow).toContain('.ebs-band-m span{overflow-wrap:anywhere}');
    });

    it('breaks a long word of a Wealthfolio account name rather than push its pencil out', () => {
      expect(rule('.ebs-bkl-n>.ebs-muted')).toContain('overflow-wrap:anywhere');
    });

    // One that cannot wrap scrolled the whole list sideways.
    it('wraps the tag of a bank already connected in the list of banks', () => {
      expect(rule('.ebs-bx-who .ebs-badge')).toBe('max-width:100%;white-space:normal');
    });

    // At 14 px, "Description" broke in the theme's mono font; a wider column would break the dates and the amounts.
    it('writes the names of the fields of a transaction small, on the line of their values', () => {
      expect(rule('.ebs-tx-fields dt')).toContain('font-size:.75rem');
      expect(rule('.ebs-tx-fields')).toContain('align-items:baseline');
      expect(narrow).toContain('.ebs-tx-fields{grid-template-columns:minmax(0,2fr) minmax(0,3fr)}');
    });

    // Under the name only: beside it, a tag that may wrap would let its column shrink.
    it('wraps a tag of an account wider than its line', () => {
      expect(narrow).toContain('.ebs-tags .ebs-badge{max-width:100%;white-space:normal}');
    });
  });

  // A choice that is switched off stays clickable, so its text keeps the contrast of a text.
  it('never dims the choice of interval of an auto sync that is off', () => {
    const off = [...STYLES.matchAll(/([^{}\n]*\.ebs-seg\.off[^{}\n]*)\{([^{}]*)\}/g)];
    expect(off.map((m) => m[2]).join(';')).not.toContain('opacity');
    expect(rulesOf('.ebs-seg.off button[aria-pressed=false]').join()).toBe('color:var(--muted-foreground)');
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
