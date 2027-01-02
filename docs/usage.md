# Using the addon

Details behind the [README](../README.md): what gets imported, what each setting does, and the limits to know about.

## How it works

```
   your bank                Enable Banking            Wealthfolio (your server)
  ┌─────────┐   PSD2     ┌────────────────┐      ┌──────────────────────────────┐
  │ accounts│◀──────────▶│  account info  │◀─────│  network broker (HTTPS only, │
  │  + SCA  │  consent   │      API       │ JWT  │  approved host)              │
  └─────────┘            └────────────────┘      │            ▲                 │
                                                 │  ┌─────────┴──────────┐      │
                                                 │  │  this addon        │      │
                                                 │  │  signs the JWT,    │      │
                                                 │  │  maps, dedupes     │      │
                                                 │  └─────────┬──────────┘      │
                                                 │            ▼                 │
                                                 │   cash activities in         │
                                                 │   your own accounts          │
                                                 └──────────────────────────────┘
```

You register an application with Enable Banking and get a private key. The
addon keeps that key in Wealthfolio's secrets vault, signs a one-hour token with
it, and hands the token to Wealthfolio's network broker, which is the only thing
allowed to call out. You authorize each bank once, at the bank. After that the
addon fetches booked transactions, turns each one into a deposit or a
withdrawal (a payment or a purchase on a credit card account), and skips anything
it has already imported.

**Sync** asks the bank for its longest history, and an auto sync mostly for the recent
transactions alone ([details](#what-a-sync-asks-the-bank-for)). Every transaction has a
stable id, so running it twice does nothing the second time.

## How transactions are imported

Each booked transaction from the bank becomes one cash activity:

| Bank says | Account     | Becomes       | In Spending, once it tracks the account |
| --------- | ----------- | ------------- | --------------------------------------- |
| Debit     | any         | `WITHDRAWAL`  | Counts as spending                      |
| Credit    | credit card | `TRANSFER_IN` | A payment of the card, which it ignores |
| Credit    | any other   | `DEPOSIT`     | Categorizable as income                 |

The amount is always positive and the direction comes from the type. Pending
transactions are not fetched, only booked ones.

Every activity carries:

- **A stable id**, the bank's `entry_reference` (else a deterministic hash),
  stored by Wealthfolio as `addon:enable-banking-connect:<id>`. That is what
  makes a second sync a no-op. The bank's `transaction_id` never makes an id, as
  Enable Banking says it can change from one fetch to the next. It only helps to
  recognize what version 1.x imported: see
  [Migrating from enable-banking-sync](#migrating-from-enable-banking-sync). See also
  [References the bank repeats](#references-the-bank-repeats).
- **A description**, the bank's text for the transaction. When the bank sends none,
  it is the name of the other party.
- **A payee**, the name of the other party, when the bank gives it on its own. Some
  banks, such as Crédit Agricole, only send a text: the addon never guesses a name in
  it. In the accounts Spending tracks, Wealthfolio finds the payee by this name or
  creates it. Elsewhere it shows no payee.
- **No note**: that one is yours.
- **The raw bank transaction**, in the activity's metadata under
  `addons.enable-banking-connect.raw`, with the IBANs, bank transaction code and
  reference number lifted out when the bank provides them.

The addon creates cash accounts when you ask it to, and you can link a bank
account to any account you already have.

Versions up to 2.0 wrote the name and the text together in the note, as
"name — text". Transactions imported by them stay as they are, and this change alone
never imports them again. Spending rules test the note, the description and the payee each
on its own, so check yours after the update: a rule written for "name — text" as a whole no
longer matches, and a `^$` rule now matches every new transaction, by its empty note.

### Which account is which

When a bank sends several accounts, each one shows what the bank says of it: its
description or product, its type (checking, savings, card or loan), its holder, and
the end of its number. Banks do not all fill these in. A description or a product that
several accounts of the bank share does not name them: each is then called by the name
the bank gives it, often its holder. Two accounts that nothing tells apart are numbered
in the order the bank lists them, and so are the names proposed for their Wealthfolio
accounts. A card is only called a card, as the bank does not say
whether it is a credit card, so the addon still creates a cash account for it.

A bank connected with version 2.0 or earlier shows this once you renew it.

Some banks send no currency. The addon then assumes the euro, and says so once under the
accounts. A Wealthfolio account it creates is then in euros, while each transaction keeps
the currency the bank gives it.

### Archived or deleted Wealthfolio accounts

If you archive in Wealthfolio an account that a bank account feeds, the addon stops
syncing it: Wealthfolio no longer shows what it holds, so importing could lose or
repeat transactions. The overview marks it **Archived**. Restore it in Wealthfolio
under **Settings → Accounts**, which **Open Accounts** opens from its dialog, and it
goes on from its last sync, with what was booked meanwhile. What the bank stopped giving
while it was archived is not imported.

If you delete it, the bank account goes back to **To link**, with the date it imports
from, and nothing is imported until you choose another account.

### Credit card accounts

Wealthfolio refuses a `DEPOSIT` on a credit card account, so a credit arrives
there as a payment. The bank does not say which credits are refunds, so a few
things are left to you in Wealthfolio:

- **A refund arrives as a payment too**, and does not lower your spending. Change
  its type to Refund if you want it to.
- **Link each payment** to the withdrawal of the account that paid the card.
  Otherwise that withdrawal counts as spending, on top of the purchases it pays.

Versions up to 2.0 lost the credits of these accounts without a word. The first
sync after the update brings them back, as far as the bank's history goes. If you
typed some of them by hand, they would appear twice: **before you update**, still in
version 2.0, click the pencil of the account and set **Import entries booked from** to a
date after the last one you typed. That setting is now called **Import from**. Auto sync
may run as soon as the new version loads.

When Wealthfolio refuses some transactions, whatever the account, its line and the
history count them, and each sync tries them again.

### Transactions the addon cannot read

A bank may send a transaction without a day, an amount or a currency, or with an amount
that is no number. The addon never guesses: it imports the others, and counts that one on the line of its
account, in the history and on [Transactions](#transactions). Each sync reads it again and
imports it once the bank sends it whole. If the bank never does, add it by hand in
Wealthfolio: it is counted until the bank's history leaves it out, or, when it has a day,
until **Import from** is set after it.

### References the bank repeats

Most banks give each transaction a reference of its own. Some give the same one to several:
the addon then numbers them, and knows each one again by its amount, direction and day, in
whatever order the bank sends them. Changing the activity in Wealthfolio does not matter.

When the bank corrects the day of a transaction it already gave, by ten days at most,
nothing is imported again. After a long time without a sync, one whose reference is repeated
may still come twice, as nothing tells it from a new one. When the bank corrects the amount,
the transaction is imported beside the former one. You can delete the double in Wealthfolio.

Versions up to 2.0 could take a new transaction for a former one with the same reference,
and import the former one twice. The first sync after the update brings back the ones they
missed, as far as the bank's history goes. The doubles stay until you delete them.

## Transactions

![The list of transactions, one open: what the bank gave beside what Wealthfolio holds](img/transactions.png)

_Each transaction the bank returned, and whether it is in Wealthfolio. Open one to see why it is not, and import it._

**All transactions**, on the overview, lists what each bank returned over the last 30,
90 or 365 days, and whether it is in Wealthfolio. A transaction that is not says why:

| Tag                   | Why                                                   | What to do                                     |
| --------------------- | ----------------------------------------------------- | ---------------------------------------------- |
| Not imported yet      | No sync has imported it, or Wealthfolio refused it    | Sync, or open the line and import it alone     |
| Account not linked    | Its bank account feeds no Wealthfolio account         | Open the line, then **Link this account**      |
| Before the start date | It was booked before the **Import from** date you set | Nothing, or move that date in **Edit account** |

A band above the list counts those still to import or to link; **Show them** filters the
list. Those before the start date do not count.

Open a line to see what the bank gave beside what Wealthfolio holds. For a transaction not
imported, the detail says whether the next sync will import it, or a manual one, and what is
in the way: an account whose sync is paused, a consent that has ended, a refusal by
Wealthfolio. **Import this transaction** imports that one at once, without a call to the bank;
a later sync does not import it again. If you changed the activity in Wealthfolio since, the
detail shows it as it is now. The bank's raw answer and the identifiers are folded at the
bottom.

When the amount of the activity, or its currency, is no longer the bank's, its line has the tag
**Different amount**, and **Restore the bank's amount** sets it
back, with its currency, without a call to the bank. The rest of the activity stays as it is: its type, its date,
its note and its category. Three things to know:

- If the transaction is split in Spending, Wealthfolio erases the split when the amount changes.
- Wealthfolio changes both sides of a linked transfer, so a dialog first tells what changes in the
  other account. When the other side cannot be found, such as in an archived account, there is no
  button: change the amount from the activities in Wealthfolio.
- There is no button either on a linked transfer whose currency differs, as Wealthfolio refuses to
  change it there, nor once the activity became one that moves a security.

The activity is read again just before the write: nothing is written if its amount, currency, date
or type changed in Wealthfolio since the detail showed it, or its transfer. A note or a category
changed meanwhile stops nothing, and stays.

When the same Wealthfolio account holds another activity that looks like a transaction, such as
one typed by hand, one of a CSV or a copy left by an earlier version, its line has the tag
**Possible duplicate**, and a tab shows these lines alone. Open the line to compare them. If
they are the same, delete in Wealthfolio the one under **Other activity**, not the one the
addon imported: a later sync would bring that one back. The addon deletes nothing itself. For a pair made by 1.x and 2.0.0,
the detail says which one to delete when it can tell, and
[Migrating from enable-banking-sync](#migrating-from-enable-banking-sync) says how to find it.

![A line tagged Possible duplicate, open: under what the bank gave and what Wealthfolio holds, the other activity with its description, amount and date](img/possible-duplicate.png)

_A possible duplicate: here **Other activity** is one typed by hand, a day earlier._

A transaction not imported yet has no tag: its detail warns you, beside **Import this
transaction**, when an activity may already be it.

The list opens on the last 30 days: choose **Last 365 days** to see the older ones. None is
told past what the bank gives for that period, sometimes 90 days only: a line above the list names
the accounts whose history is shorter.

This is only a hint. Two real payments of the same amount, two days apart at most, can be told as
duplicates when the bank gives only one of them. An activity typed by hand or from a CSV is not
told when its amount differs from the bank's, and nothing is told near the start of the history
loaded.

Type in the search field, then press Enter: it looks in the name of the other party, the
bank's text and the bank reference. The number on each tab follows the search and the
account chosen.

The list stays as it was loaded, with the time shown, until you click **Reload from
banks**, choose a longer period, or come back more than an hour later: many banks accept
few requests a day. When an account cannot be reloaded, an alert says why and that account
keeps the transactions it had. When Wealthfolio itself cannot be read again, the lines stay
and an alert says that what shows as imported may be out of date. An account set to **Don't import** is never read.

The transactions of an account [archived in Wealthfolio](#archived-or-deleted-wealthfolio-accounts)
do not show, as Wealthfolio no longer says which ones it holds: a sentence above the list names
the account. They come back once you restore it. Those of an account whose Wealthfolio account
was deleted show as **Account not linked**.

A transaction [the addon cannot read](#transactions-the-addon-cannot-read) has no line: a
sentence above the list says how many there are, and in which accounts.

Some banks give [the same reference to several transactions](#references-the-bank-repeats).
One of them can be imported alone too, unless it could be one already imported whose day the
bank corrected: the detail then says that only a sync can tell.

## Settings

| Setting             | Where        | Default     | What it does                                                                                  |
| ------------------- | ------------ | ----------- | --------------------------------------------------------------------------------------------- |
| Sync automatically  | Overview     | off         | Syncs every linked account on a timer, **only while Wealthfolio is open** ([Limits](#limits)) |
| Frequency           | Overview     | 6 hours     | 6 or 24 hours                                                                                 |
| Sync this account   | Edit account | on          | Pauses one account without unlinking it                                                       |
| Import from         | Edit account | none        | Skips transactions booked before this date, for an account that already holds them from a CSV |
| Bank color          | Manage bank  | by position | The badge that marks a bank in the overview                                                   |
| Description rewrite | Settings     | no rule     | Find and replace in each transaction's description before import                              |

There is no period to choose and nothing to re-import. Transactions the addon already
imported are skipped, so repeating a sync is safe. **Settings** holds your Enable Banking
credentials, the return address and the description rewrite.

### What a sync asks the bank for

**Sync** always asks the bank for its longest history. An auto sync does so too the first
time, then asks only for the transactions since 60 days before the last sync, as many banks
allow few reads a day while you are away. It goes back to the longest history:

- once a week, and at the first sync after a renewal of the consent;
- while transactions are [refused](#credit-card-accounts) or
  [cannot be read](#transactions-the-addon-cannot-read), to try them again;
- after **Import from** was moved to an earlier date, or removed;
- when the shorter period brings an error or no answer, or when only older transactions tell
  whether one is new: at once, then for a week, or only once more when neither had an answer,
  as while offline.

A transaction the bank gives more than 60 days after its date, or an old one whose activity
you deleted, therefore waits for the next of these syncs. While auto sync runs, that is the
first one a week after the last time it read everything. It comes then if the bank still gives
it and if it is not before **Import from**. **Sync** brings it at once, on the same conditions.

## Rewrite descriptions

**Settings → Description rewrite** cleans the description of new imports. Each rule is a
regular expression (case-insensitive) and a replacement; leave the replacement
empty to remove the match, or use `$1` to keep a captured part. Rules run top to
bottom. The preview tries them, as you write them, on the last four transactions the
addon imported, or on three examples before the first import. **Save rules** applies
them; folding the card keeps the ones not saved yet, leaving Settings drops them.

![The Description rewrite card: three rules on the left, and on the right the latest transactions before and after them](img/description-rewrite.png)

_Each rule is tried on your latest transactions as you write it._

| Find                 | Replace with | Effect                      |
| -------------------- | ------------ | --------------------------- |
| `PAIEMENT PAR CARTE` |              | removes the label           |
| `X\d{4}`             |              | removes the card suffix     |
| `\d{2}/\d{2}`        |              | removes a date like `25/11` |

The rules never change the payee: Wealthfolio finds a payee again by the name the bank
gives, so a rule changed later would create a second one. If a bank puts a date or a
number in that name, add a rule in Wealthfolio's Spending that sets the payee. When the
rules empty a description, the name of the other party takes its place.

It only applies to new imports: transactions already in Wealthfolio keep their text.
The bank's original text stays in the transaction details, and the key used to skip
duplicates does not change, so editing a rule never imports anything twice.

## Limits

- **Auto sync is not a server job.** Wealthfolio does not run addon code on its
  server, so syncing happens only while someone has Wealthfolio open, and has
  opened the addon's page once since Wealthfolio was started or reloaded. If you
  need unattended syncing, run the import from a scheduler against Wealthfolio's
  API instead. It also waits, recording nothing, while no bank is connected or
  every consent has ended. Once a bank can sync again, it syncs when the
  interval since its last real run is over; **Sync** on the overview imports
  right away.
- **Several browser tabs share one auto sync.** While one tab runs it, the others
  leave it to that tab. If that tab is closed halfway, the auto sync starts again
  within about 25 minutes in a tab where the addon is open. **Sync** never waits for
  another tab, so pressing it during an auto sync may read a bank twice.
- **Consents expire**. Adding a bank asks for the longest consent the bank allows, or 90 days if the bank doesn't say; a renewal asks for the same ([details](enable-banking.md#renewing-a-consent)). The overview counts them down and
  [renewing](enable-banking.md#renewing-a-consent) keeps your links.
- **A consent may stay open.** When a bank is removed or renewed while Enable
  Banking cannot be reached, its former consent is not closed. The overview shows
  it until it is, with **Retry**
  ([details](enable-banking.md#a-consent-that-could-not-be-closed)).
- **Spending may not track an account.** Check it in Wealthfolio's **Settings → Spending
  tracker**, above all for a new account: an addon cannot turn the tracking on. Until an
  account is tracked, its activities appear under Investments. The addon warns you on each
  cash or credit card account that is not.
- **Banks differ.** Some send no IBAN and no counterparty, only free text, so
  matching transfers between your own accounts has to work from the wording and
  amounts. Crédit Agricole is one of them.
- **How much history you get** is the bank's decision and varies a lot. Some
  banks only go back about 90 days unless you re-authenticate, others go back
  more than a year. The addon asks for the longest, at each manual sync and at least once a
  week in auto sync, and uses whatever the bank returns.
  If the bank refuses a requested period (`Wrong transactions period requested`), the addon retries with the longest period the bank allows, then with the bank's own default, and the sync log says the history was limited, unless the bank still goes back before the **Import from** date of the account: nothing it imports is then missing.
- **Wealthfolio 3.14 or newer** is needed. On the desktop app, the bank returns
  to a page you host, and Wealthfolio brings its answer back to the addon. If
  that page cannot call the app, you paste its address into the addon (see
  [Desktop app](enable-banking.md#desktop-app)).

## Migrating from enable-banking-sync

Up to 1.x this addon had the id `enable-banking-sync`, which two other Enable Banking addons also use. Wealthfolio treats one id as one addon: installing one replaced the other, and they shared storage and secrets. From 2.0.0 the id is `enable-banking-connect`, so it installs next to them as a separate addon. That has consequences:

- **Nothing carries over.** Storage and secrets belong to the old id. Enter your Enable Banking application and key again, connect each bank again, and link each bank account to the Wealthfolio account it already fed. Do not let the addon create new accounts.
- **The return address changes** to `wealthfolio://addon/enable-banking-connect/callback`, and on a self-hosted Wealthfolio to `https://<your-wealthfolio-host>/addon-callback/enable-banking-connect`. Update your return page, or the whitelisted URL at Enable Banking.
- **Activities already imported stay where they are**, stored as `addon:enable-banking-sync:<id>`. Wealthfolio only matches ids within one addon id, so on its own it would import them again. Before importing, the addon reads each linked account's activities, finds those that this addon up to 1.x or the other Enable Banking Sync addon made, and skips their transactions. The sync counts them as already known. It knows them by the reference, the day, the direction and the amount the bank gave, so a new transaction under a reference your bank repeats is still imported. One comes in again if the bank has since changed its amount or moved it by more than ten days, and so does any whose activity you moved to another Wealthfolio account.
- **Transactions without a bank reference** were imported by this addon up to 1.x under the bank's `transaction_id`, which can change. The addon knows them again from the bank's data 1.x kept with each activity, even one you edited in Wealthfolio. One still comes in twice when the bank has since changed its day or its amount, changed both its text and its `transaction_id`, or given it a reference.
- **Version 2.0.0 did not know those**, and imported them a second time. Nothing is deleted for you: of each pair, remove the activity 1.x made. **All transactions** tags these pairs **Possible duplicate**, and the detail says which one to delete when it can tell. Choose **Last 365 days** first: a pair older than what the bank gives has no tag. When that does not tell, it is the one with the earlier time, as 2.0.0 dated its own at noon UTC. If you changed a date, or both show the same time, look at `sourceRecordId` in the activities Wealthfolio exports: it starts with `addon:enable-banking-sync:` for the one 1.x made. If you edited that one, make the same changes on the other first, as they go with it. Once removed, it comes back only if the bank has changed that transaction since, its text for example. Remove that one rather than the copy of 2.0.0: among several transactions of one day with the same amount and text, a copy may come back at each sync.
- **What the other addon imported without a bank reference** is not matched, nor is a CSV or a manual entry. For those, set **Import from** on each account to the day after the last one, but only when those activities hold everything up to that day: the addon imports nothing booked before it. When you link an account, the addon proposes that date for a CSV or manual entries, but only counts those dated before the first transaction an Enable Banking addon imported there. If they do not hold everything, choose **Full history** instead, or clear the date in the dialog of the account, then delete the duplicates.

In this order:

1. Turn off auto sync in the old addon, or uninstall it. If both sync the same accounts, the old one imports again what the new one added. Uninstalling an addon leaves its activities in Wealthfolio.
2. Install this addon and enter your application and key.
3. Connect a bank and link **one account only** to its existing Wealthfolio account, with **Import from** where needed: the first sync imports every account you linked.
4. Once it has synced, open **All transactions**, choose **Last 365 days** and look at the **Possible duplicate** tab, which only shows when there are some. Then look at the activities in Wealthfolio, as these duplicates have no tag:
   - one older than what the bank gives for that period, sometimes 90 days only;
   - one whose amount or day the bank changed, or both its text and its `transaction_id`;
   - one whose former activity is in another Wealthfolio account;
   - one the other addon imported without a bank reference.
5. If all is well, link the other accounts, then click **Sync** on the overview. Do it within an hour of the sign-in if you can: after that hour, many banks give the last 90 days only. If it has passed, [renew the consent](enable-banking.md#renewing-a-consent) before you sync.

See also [Connecting Enable Banking](enable-banking.md).
