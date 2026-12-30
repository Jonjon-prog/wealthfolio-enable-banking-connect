import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ADDON_ID } from './lib/addon-id';
import { CONTROL_PANEL_URL } from './lib/navigation';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const manifest = JSON.parse(read('manifest.json'));
const pkg = JSON.parse(read('package.json'));

describe('release consistency', () => {
  it('keeps manifest.json and package.json on the same version', () => {
    expect(manifest.version).toBe(pkg.version);
  });

  it('has a changelog entry for the current version', () => {
    expect(read('CHANGELOG.md')).toContain(`## [${pkg.version}]`);
  });

  it('asks for the Wealthfolio whose return addresses and approved hosts the setup guide relies on', () => {
    expect(manifest.minWealthfolioVersion).toBe('3.14.0');
  });

  it('names the repository of package.json, as Wealthfolio reads it at install', () => {
    expect(manifest.repository).toBe('https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect');
    expect(pkg.repository.url).toBe(`git+${manifest.repository}.git`);
  });

  it('declares the addon id, its route and its sidebar link with the id the code uses', () => {
    expect(manifest.id).toBe(ADDON_ID);
    expect(manifest.contributes.routes.map((r: { id: string }) => r.id)).toEqual([ADDON_ID]);
    expect(manifest.contributes.links.sidebar.map((l: { id: string; route: string }) => [l.id, l.route])).toEqual([
      [ADDON_ID, ADDON_ID],
    ]);
  });

  it('points the return page callback at the addon id', () => {
    expect(read('docs/return-page.html')).toContain(`wealthfolio://addon/${ADDON_ID}/callback`);
  });

  it('shows the same name in the extension list and in the sidebar', () => {
    expect(manifest.name).toBe('Enable Banking Connect');
    expect(manifest.contributes.links.sidebar[0].label).toBe(manifest.name);
  });

  it('only ever talks to Enable Banking, each host spelled out, with no wildcard', () => {
    expect(manifest.network.allowedHosts).toEqual([
      'api.enablebanking.com',
      'enablebanking.com',
      'tilisy-sandbox.enablebanking.com',
      'tilisy.enablebanking.com',
    ]);
  });

  it('lists the host of the Control Panel, as the host opens only an exact allowed host', () => {
    expect(manifest.network.allowedHosts).toContain(new URL(CONTROL_PANEL_URL).hostname);
  });

  it('declares each secrets method it calls, delete included', () => {
    const secrets = manifest.permissions.find((p: { category: string }) => p.category === 'secrets');
    expect(secrets.functions).toEqual(['get', 'set', 'use', 'delete']);
  });

  it('declares each activities method it calls, and no other one that writes', () => {
    const activities = manifest.permissions.find((p: { category: string }) => p.category === 'activities');
    expect(activities.functions).toEqual(['getAll', 'checkImport', 'import', 'update']);
    expect(activities.purpose).toMatch(/restore the bank's amount/);
  });

  it('asks for no more host permissions than it uses', () => {
    const categories = manifest.permissions.map((p: { category: string }) => p.category).sort();
    expect(categories).toEqual(['accounts', 'activities', 'external-links', 'network', 'secrets', 'spending']);
  });

  it('declares each navigation method it calls, since the host checks them one by one', () => {
    const links = manifest.permissions.find((p: { category: string }) => p.category === 'external-links');
    expect(links.functions).toEqual(['openExternal', 'startRedirectFlow']);
    expect(links.purpose).toMatch(/bank/i);
  });
});

describe('the regular expressions', () => {
  // The build keeps one as it is, and WebKit before Safari 16.4 then refuses the whole addon as it loads.
  it('hold no lookbehind, which the oldest browser of the build cannot read', () => {
    const files = readdirSync(new URL('.', import.meta.url), { recursive: true, encoding: 'utf8' });
    const sources = files.filter((file) => /\.tsx?$/.test(file) && !file.includes('.test.'));
    expect(sources.length).toBeGreaterThan(50);
    expect(sources.filter((file) => /\(\?<[=!]/.test(read(`src/${file}`)))).toEqual([]);
  });
});
