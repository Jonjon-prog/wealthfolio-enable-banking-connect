/** The types this addon gives an activity. */
export type ImportedType = 'DEPOSIT' | 'WITHDRAWAL' | 'TRANSFER_IN';

export const CREDIT_CARD = 'CREDIT_CARD';

/**
 * The type of a bank transaction on a Wealthfolio account of that type. A credit card refuses a DEPOSIT: its credits
 * are TRANSFER_IN, a payment, as in Wealthfolio's own OFX import, since the bank does not say which one is a refund,
 * and a payment taken for one would lower the spending. An unknown type counts as a cash account, as a
 * TRANSFER_IN on one would stay there with the wrong type, while Wealthfolio's check tells a card (`checkRows`).
 */
export function activityTypeFor(isCredit: boolean, accountType: string | undefined): ImportedType {
  if (!isCredit) return 'WITHDRAWAL';
  return accountType === CREDIT_CARD ? 'TRANSFER_IN' : 'DEPOSIT';
}

/**
 * The type of each Wealthfolio account by its id, read for each import as the user can change it. Wealthfolio leaves
 * out the archived accounts, whose type is then unknown, and so is every type when the read fails.
 */
export async function readAccountTypes(
  accounts: { getAll(): Promise<ReadonlyArray<{ id: string; accountType: string }>> },
  warn: (message: string) => void,
): Promise<ReadonlyMap<string, string>> {
  try {
    return new Map((await accounts.getAll()).map((a) => [a.id, a.accountType]));
  } catch {
    warn('The types of the Wealthfolio accounts could not be read');
    return new Map();
  }
}
