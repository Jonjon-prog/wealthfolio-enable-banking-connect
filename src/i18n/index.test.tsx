// @vitest-environment jsdom
import { DirectionProvider, FormattingProvider } from '@wealthfolio/ui';
import { cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { msg } from '../lib/message';
import { installTestI18n } from '../test-utils/i18n';
import { useI18n } from '.';

afterEach(cleanup);

/** What the hook gives in an interface language, with the formats of a region. */
function shownIn(language: string, locale: string) {
  installTestI18n(() => language);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <DirectionProvider direction={language === 'ar' ? 'rtl' : 'ltr'}>
      <FormattingProvider locale={locale} uiLocale={language}>
        {children}
      </FormattingProvider>
    </DirectionProvider>
  );
  return renderHook(() => useI18n(), { wrapper }).result.current;
}

describe('useI18n', () => {
  it('formats the numbers of a sentence with the region, by t, text and sentences alike', () => {
    for (const [locale, number] of [
      ['fr-FR', '1\u202f234'],
      ['en-US', '1,234'],
      ['ar-EG', '١٬٢٣٤'],
    ]) {
      const { t, text, sentences } = shownIn('fr', locale);
      const expected = `${number} nouvelles transactions importées`;
      expect(t('sync.imported', { count: 1234 })).toBe(expected);
      expect(text(msg('sync.imported', { count: 1234 }))).toBe(expected);
      expect(sentences(msg('sync.imported', { count: 1234 }))).toEqual([{ text: expected, after: '' }]);
    }
  });

  it('leaves a number bare in Arabic', () => {
    expect(shownIn('ar', 'ar-EG').t('sync.imported', { count: 1234 })).not.toMatch(/[\u2066-\u2069]/);
  });
});
