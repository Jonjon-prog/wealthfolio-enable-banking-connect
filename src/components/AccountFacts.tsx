import { useI18n } from '../i18n';
import { accountFacts, accountNumber } from '../lib/accounts';
import type { LinkedAccount } from '../lib/state';

/** Under the title of a bank account, what its bank says of it: its type and its holder, then the end of its number. */
export function AccountFacts({
  account,
  bankAccounts,
  id,
}: {
  account: LinkedAccount;
  bankAccounts: readonly LinkedAccount[];
  id?: string;
}) {
  const { text } = useI18n();
  const facts = accountFacts(account, bankAccounts, text);
  const number = accountNumber(account, bankAccounts);
  if (!facts && !number) return null;
  return (
    <div id={id} className="ebs-facts">
      {facts && <span>{text(facts)}</span>}
      {/* Left to right in Arabic too: dots and digits alone would be turned around. */}
      {number && (
        <span className="ebs-mono">
          <bdi dir="ltr">{number}</bdi>
        </span>
      )}
    </div>
  );
}
