import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRITISH } from './i18n/british';

const ROOT = join(__dirname, '..');
// The bundles in other languages, where "centre", "licence" or "Organisation" are right. The en
// bundle stays checked, here and in en.test.ts.
const OTHER_LANGUAGES = ['ar', 'de', 'es', 'fr', 'it', 'ja', 'ko', 'pt', 'zh', 'zh-hant'].map(
  (code) => `src/i18n/${code}.ts`,
);
// CHANGELOG.md keeps released entries as they were written; the lock file holds other people's names;
// british.ts is the word list itself, and this file tests it with British words.
const SKIPPED = new Set([
  'CHANGELOG.md',
  'pnpm-lock.yaml',
  'src/i18n/british.ts',
  'src/spelling.test.ts',
  ...OTHER_LANGUAGES,
]);
const BINARY = /\.(png|jpe?g|gif|ico|webp|zip)$/i;

// Texts copied from someone else, kept as they write them. Each one is cut out before the check.
const COPIED = [
  // Wealthfolio's message when the user closes the sign-in (apps/frontend/src/addons/addon-redirect-flow.ts).
  'The sign-in was cancelled',
  // An `error_description` as a bank sends it back with `access_denied`.
  'User cancelled',
  // Part of a bank's name.
  'Centre-Est',
];

// Files Git tracks, so the local notes/ folder is never read.
const files = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' })
  .split('\0')
  .filter((path) => path && !SKIPPED.has(path) && !BINARY.test(path) && existsSync(join(ROOT, path)))
  .map((path) => ({ path, text: readFileSync(join(ROOT, path), 'utf8') }));

describe('the British spelling list', () => {
  it.each(['realistic', 'organism', 'cancellation', 'canceled', 'authorize', 'colorful'])('accepts %s', (word) => {
    expect(BRITISH.test(word)).toBe(false);
  });

  it.each(['cancelled', 'authorise', 'organisation', 'realised', 'recognising', 'colour'])('rejects %s', (word) => {
    expect(BRITISH.test(word)).toBe(true);
  });
});

describe('the repository', () => {
  it('is written in American English, outside of copied texts', () => {
    const found = files.flatMap(({ path, text }) =>
      text.split('\n').flatMap((line, index) => {
        const own = COPIED.reduce((rest, copied) => rest.split(copied).join(''), line);
        return [...own.matchAll(new RegExp(BRITISH.source, 'gi'))].map((m) => `${path}:${index + 1}: ${m[0]}`);
      }),
    );
    expect(found).toEqual([]);
  });

  it('only skips language bundles that exist', () => {
    expect(OTHER_LANGUAGES.filter((path) => !existsSync(join(ROOT, path)))).toEqual([]);
  });

  it('only lists copied texts it still holds', () => {
    const all = files.map(({ text }) => text).join('\n');
    expect(COPIED.filter((copied) => !all.includes(copied))).toEqual([]);
  });
});
