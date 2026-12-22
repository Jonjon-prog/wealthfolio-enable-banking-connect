// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installTestI18n } from '../test-utils/i18n';
import { OpeningView } from './OpeningView';

beforeAll(() => installTestI18n());

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('OpeningView', () => {
  it('shows nothing at first, then says it is loading once that takes a while', () => {
    vi.useFakeTimers();
    const { container } = render(<OpeningView />);
    act(() => {
      vi.advanceTimersByTime(299);
    });
    expect(screen.getByRole('status').textContent).toBe('');
    expect(container.querySelector('svg')).toBeNull();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByRole('status').textContent).toBe('Loading…');
  });
});
