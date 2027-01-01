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

const MONEY_IN: readonly string[] = ['DEPOSIT', 'TRANSFER_IN', 'CREDIT', 'INTEREST'];
const MONEY_OUT: readonly string[] = ['WITHDRAWAL', 'TRANSFER_OUT', 'FEE', 'TAX'];

/** The asset Wealthfolio may give an activity that is only cash. */
const CASH_ASSET = /^\$?CASH[-_:][A-Z]{3}$/i;

/**
 * The way an activity moves money, as the bank would tell it. Undefined when it moves more than money, as a purchase of
 * shares does, whose amount is a total Wealthfolio checks.
 */
export function moneyDirection(activityType: string, assetId?: string | null): 'CRDT' | 'DBIT' | undefined {
  const asset = assetId?.trim();
  if (asset && !CASH_ASSET.test(asset)) return undefined;
  if (MONEY_IN.includes(activityType)) return 'CRDT';
  return MONEY_OUT.includes(activityType) ? 'DBIT' : undefined;
}
