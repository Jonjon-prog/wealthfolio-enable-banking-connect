import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { en } from './en';

const SRC = join(__dirname, '..');
const PLURAL = /_(zero|one|two|few|many|other)$/;
// Translation calls: `t('key'` in components and pages, `msg('key'` in src/lib and the hooks.
const CALL = /\b(?:t|msg)\(/g;
const LITERAL_CALL = /\b(?:t|msg)\(\s*'([^']+)'/g;
// Where `msg` is defined and messages are rendered: it only passes on keys that `msg('key'` calls named.
const MESSAGE_MODULE = join(SRC, 'lib', 'message.ts');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

function leaves(bundle: object, prefix = ''): Array<[string, string]> {
  return Object.entries(bundle).flatMap(([key, value]) =>
    typeof value === 'string' ? [[`${prefix}${key}`, value]] : leaves(value, `${prefix}${key}.`),
  );
}

const sources = sourceFiles(SRC)
  .filter((path) => !path.startsWith(join(SRC, 'i18n')) && path !== MESSAGE_MODULE)
  .map((path) => ({ path: relative(SRC, path), text: readFileSync(path, 'utf8') }));
const entries = leaves(en);
const keys = new Set(entries.map(([key]) => key.replace(PLURAL, '')));

describe('the en bundle', () => {
  it('holds every key the code translates', () => {
    const missing = sources.flatMap(({ path, text }) =>
      [...text.matchAll(LITERAL_CALL)]
        .map((m) => m[1])
        .filter((key) => !keys.has(key))
        .map((key) => `${path}: ${key}`),
    );
    expect(missing).toEqual([]);
  });

  it('is only reached with literal keys, so the check above sees them all', () => {
    const dynamic = sources.flatMap(({ path, text }) => {
      const calls = text.match(CALL)?.length ?? 0;
      const literal = [...text.matchAll(LITERAL_CALL)].length;
      return calls === literal ? [] : [`${path}: ${calls - literal} call(s) without a literal key`];
    });
    expect(dynamic).toEqual([]);
  });

  it('has no key the code never uses', () => {
    const all = sources.map(({ text }) => text).join('\n');
    const unused = [...keys].filter((key) => !all.includes(`'${key}'`));
    expect(unused).toEqual([]);
  });

  it('gives every plural both its one and other forms', () => {
    const plurals = entries.map(([key]) => key).filter((key) => PLURAL.test(key));
    const incomplete = plurals
      .map((key) => key.replace(PLURAL, ''))
      .filter((base) => !plurals.includes(`${base}_one`) || !plurals.includes(`${base}_other`));
    expect([...new Set(incomplete)]).toEqual([]);
  });

  it('is written in American English', () => {
    const british =
      /\b\w*(authoris|organis|recognis|realis|initialis|customis|minimis|summaris|colour|behaviour|favour|honour|centre|licence|cancell|travell|catalogue)\w*/i;
    const found = entries.filter(([, value]) => british.test(value)).map(([key, value]) => `${key}: ${value}`);
    expect(found).toEqual([]);
  });
});
