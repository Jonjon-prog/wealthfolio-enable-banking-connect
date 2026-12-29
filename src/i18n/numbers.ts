import { stripBidiControls, type NumberFormatting } from '@wealthfolio/ui';
import type { Translate } from '.';

/**
 * The parameters whose number is a name rather than a quantity: an error code, a step or the steps done out of a "4"
 * written in the text, the rank of an account, which a Wealthfolio account may be named with.
 */
const RAW: ReadonlySet<string> = new Set(['status', 'number', 'done']);

/**
 * Writes each number given to `t` as the user's region does: "1 234 transactions", "1,234 transactions". The number
 * itself stays in the options, as `count` picks the plural form; `replace`, an option of i18next, holds what the
 * sentence shows. A text stays as it is, a number a component already formatted included. Wealthfolio isolates what it
 * formats on a right-to-left page: taken off here, as its own sentences keep their numbers bare.
 */
export function withFormattedNumbers(t: Translate, formatDecimal: NumberFormatting['formatDecimal']): Translate {
  return (key, options) => {
    if (!options) return t(key);
    const replace: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(options)) {
      replace[name] =
        typeof value === 'number' && !RAW.has(name)
          ? stripBidiControls(formatDecimal(value, { maximumFractionDigits: 0 }))
          : value;
    }
    return t(key, { ...options, replace });
  };
}
