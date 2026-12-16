import { describe, expect, it } from 'vitest';
import { formatEnglish, msg, type Wording } from './message';
import { summarizeRun as summarize, type RunTotals } from './run-summary';

const totals = { imported: 3, duplicates: 40, limited: false, errors: [] as Wording[] };

/** The summary in English, as the log reads today. */
function summarizeRun(...args: [Parameters<typeof summarize>[0], RunTotals]) {
  const { ok, title, detail } = summarize(...args);
  return { ok, title: formatEnglish(title), detail: formatEnglish(detail) };
}

describe('summarizeRun', () => {
  it('describes a clean manual sync', () => {
    expect(summarizeRun('manual', totals)).toEqual({
      ok: true,
      title: 'Manual sync',
      detail: 'New: 3, already in Wealthfolio: 40',
    });
  });

  it('says so in the title when it failed, and lists the errors', () => {
    expect(summarizeRun('manual', { ...totals, errors: ['a', 'b'] })).toEqual({
      ok: false,
      title: 'Manual sync failed',
      detail: 'a; b',
    });
    expect(summarizeRun('manual', { ...totals, errors: ['x'] })).toMatchObject({
      ok: false,
      title: 'Manual sync failed',
    });
  });

  it('joins our own errors and raw ones, each worded as before', () => {
    const errors = [msg('errors.consentExpired', { bank: 'Example Bank', date: '2026-12-01' }), 'rate limited'];
    expect(summarizeRun('manual', { ...totals, errors }).detail).toBe(
      'Bank consent for Example Bank expired on 2026-12-01; reconnect it; rate limited',
    );
  });

  it('tells when the bank limited how far back it went', () => {
    expect(summarizeRun('manual', { ...totals, limited: true }).detail).toBe(
      'New: 3, already in Wealthfolio: 40. The bank limits how far back it goes, so the oldest transactions were not fetched.',
    );
  });
});
