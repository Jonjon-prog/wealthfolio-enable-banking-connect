// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installTestI18n } from '../test-utils/i18n';
import { CopyField } from './CopyField';

beforeAll(() => installTestI18n());

const ADDRESS = 'https://example.com/wf-callback';
const writeText = vi.fn(async (_: string) => {});
const toast = () => ({ success: vi.fn(), info: vi.fn(), error: vi.fn() });
type Toast = Parameters<typeof CopyField>[0]['toast'];

beforeEach(() => {
  vi.useFakeTimers();
  writeText.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const button = (name: string) => screen.queryByRole('button', { name });
const click = (name: string) => act(async () => void fireEvent.click(button(name)!));
const wait = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));

describe('CopyField', () => {
  it('says Copied in the button for a second and a half, aloud too, and shows no toast', async () => {
    const t = toast();
    render(<CopyField value={ADDRESS} label="Address" blocked="blocked" toast={t as unknown as Toast} />);
    expect(screen.getByRole('status').textContent).toBe('');

    await click('Copy');
    expect(writeText).toHaveBeenCalledWith(ADDRESS);
    expect(button('Copied')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Copied');
    expect(t.success).not.toHaveBeenCalled();

    await wait(1400);
    expect(button('Copied')).toBeTruthy();
    await wait(100);
    expect(button('Copy')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('counts the time again from the last copy', async () => {
    render(<CopyField value={ADDRESS} label="Address" blocked="blocked" toast={toast() as unknown as Toast} />);
    await click('Copy');
    await wait(1000);
    await click('Copied');
    await wait(1000);
    expect(button('Copied')).toBeTruthy();
    await wait(500);
    expect(button('Copy')).toBeTruthy();
  });

  it('no longer says Copied of another value', async () => {
    const t = toast() as unknown as Toast;
    const { rerender } = render(<CopyField value={ADDRESS} label="Address" blocked="blocked" toast={t} />);
    await click('Copy');
    rerender(<CopyField value={`${ADDRESS}/2`} label="Address" blocked="blocked" toast={t} />);
    expect(button('Copied')).toBeNull();
  });

  it.each([
    ['a field', false],
    ['a wrapped address', true],
  ])('selects the value of %s and says how to copy it where the frame blocks the clipboard', async (_, wrap) => {
    writeText.mockRejectedValue(new Error('blocked by permissions policy'));
    const t = toast();
    render(<CopyField value={ADDRESS} label="Address" blocked="blocked" toast={t as unknown as Toast} wrap={wrap} />);

    await click('Copy');
    expect(t.info).toHaveBeenCalledWith('blocked');
    expect(button('Copied')).toBeNull();
    const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'Address' });
    const selected = wrap ? getSelection()!.toString() : field.value.slice(field.selectionStart!, field.selectionEnd!);
    expect(selected).toBe(ADDRESS);
  });
});
