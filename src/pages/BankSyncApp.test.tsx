// @vitest-environment jsdom
import type { AddonContext } from '@wealthfolio/addon-sdk';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BankSync } from '../hooks/useBankSync';
import { installTestI18n } from '../test-utils/i18n';
import { BankSyncApp } from './BankSyncApp';

const hook = vi.hoisted(() => ({ app: {} as unknown }));
vi.mock('../hooks/useBankSync', () => ({ useBankSync: () => hook.app }));
vi.mock('./GuideView', () => ({
  GuideView: ({ onFinish }: { onFinish: () => void }) => (
    <>
      <h1 tabIndex={-1}>Guide</h1>
      <p>the guide</p>
      <button onClick={onFinish}>Finish</button>
    </>
  ),
}));
vi.mock('./AddBankView', () => ({ AddBankView: () => <p>the bank page</p> }));
vi.mock('./OverviewView', () => ({
  OverviewView: () => (
    <>
      <h1 tabIndex={-1}>Overview</h1>
      <p>the overview</p>
    </>
  ),
}));
vi.mock('./OpeningView', () => ({ OpeningView: () => <p>opening</p> }));
vi.mock('./SettingsView', () => ({ SettingsView: () => <h1 tabIndex={-1}>Settings</h1> }));
vi.mock('../components/OpenDialog', () => ({ OpenDialog: () => null }));

beforeAll(() => installTestI18n());

afterEach(cleanup);

const shown = (view: BankSync['view'], guideOpen: boolean | undefined) => {
  hook.app = { view, guideOpen };
  render(<BankSyncApp ctx={{} as AddonContext} search="" />);
  const texts = screen.getAllByText(/./, { selector: 'p' }).map((p) => p.textContent);
  cleanup();
  return texts;
};

describe('BankSyncApp', () => {
  it('shows a bank sign-in in the guide while the guide is open, else on its own page', () => {
    for (const view of ['add', 'renew'] as const) {
      expect(shown(view, true)).toEqual(['the guide']);
      expect(shown(view, false)).toEqual(['the bank page']);
    }
    expect(shown('guide', true)).toEqual(['the guide']);
    expect(shown('overview', false)).toEqual(['the overview']);
  });

  it('shows the wheel alone until it knows whether the guide is open, over an answer read on load too', () => {
    expect(shown('opening', undefined)).toEqual(['opening']);
    expect(shown('add', undefined)).toEqual(['opening']);
    expect(shown('renew', undefined)).toEqual(['opening']);
  });

  describe('the guide reopened from Settings', () => {
    /** The page, scrolled down to the link of Settings or to the last button of a step. */
    const open = (app: Partial<BankSync>) => {
      hook.app = app;
      const root = document.createElement('div');
      document.body.append(root);
      const at = (next: Partial<BankSync>) => {
        hook.app = next;
        view.rerender(<BankSyncApp ctx={{} as AddonContext} search="" />);
      };
      const view = render(<BankSyncApp ctx={{} as AddonContext} search="" />, { container: root });
      const down = () => (root.scrollTop = 300);
      return { root, at, down };
    };
    const title = () => screen.getByRole('heading', { level: 1 });

    it('opens and closes at the top of the page, the focus on its title', () => {
      const focused = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
      try {
        const { root, at, down } = open({ view: 'settings', guideOpen: false });
        for (const [next, name] of [
          [{ view: 'guide', guideOpen: true, reopened: true }, 'Guide'],
          [{ view: 'settings', guideOpen: false, reopened: false }, 'Settings'],
          // The setup itself, not over.
          [{ view: 'guide', guideOpen: true, reopened: false }, 'Guide'],
        ] as Array<[Partial<BankSync>, string]>) {
          down();
          at(next);
          expect(root.scrollTop).toBe(0);
          expect(title().textContent).toBe(name);
          expect(document.activeElement).toBe(title());
        }
        at({ view: 'guide', guideOpen: true, reopened: true });
        down();
        at({ view: 'overview', guideOpen: false, reopened: false, connections: [], log: [] });
        expect(root.scrollTop).toBe(0);
        expect(document.activeElement).toBe(title());
      } finally {
        focused.mockRestore();
      }
    });

    it('takes no focus while the user is elsewhere in Wealthfolio, nor as the page opens', () => {
      const focused = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
      try {
        const { at } = open({ view: 'settings', guideOpen: false });
        expect(document.activeElement).toBe(document.body);
        at({ view: 'guide', guideOpen: true, reopened: true });
        expect(document.activeElement).toBe(document.body);
      } finally {
        focused.mockRestore();
      }
    });

    it('ends on Finish without the end screen of a first setup', () => {
      const finishImport = vi.fn();
      open({ view: 'guide', guideOpen: true, reopened: true, finishImport });
      act(() => screen.getByRole('button', { name: 'Finish' }).click());
      expect(finishImport).toHaveBeenCalledExactlyOnceWith();
    });
  });
});
