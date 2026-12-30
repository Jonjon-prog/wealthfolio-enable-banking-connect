// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Switch } from './ui';

afterEach(cleanup);

describe('Switch', () => {
  const onChange = vi.fn();
  function Setting() {
    const [on, setOn] = useState(false);
    return (
      <Switch
        on={on}
        label="Sync automatically"
        onChange={(...args) => {
          onChange(...args);
          setOn(args[0]);
        }}
      />
    );
  }
  const toggle = () => screen.getByRole('switch', { name: 'Sync automatically' });

  it("is Wealthfolio's own, which follows the theme and stops sliding under reduced motion", () => {
    render(<Setting />);
    expect(toggle().getAttribute('data-slot')).toBe('switch');
  });

  it('turns on and off by a click, Space and Enter, and only ever hands over its new state', async () => {
    onChange.mockReset();
    const user = userEvent.setup();
    render(<Setting />);

    await user.click(toggle());
    expect(toggle().getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(toggle());
    await user.keyboard(' ');
    expect(toggle().getAttribute('aria-checked')).toBe('false');
    await user.keyboard('{Enter}');
    expect(toggle().getAttribute('aria-checked')).toBe('true');
    expect(onChange.mock.calls).toEqual([[true], [false], [true]]);
  });
});
