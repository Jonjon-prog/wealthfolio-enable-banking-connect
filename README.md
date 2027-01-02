# wealthfolio-enable-banking-connect

> Import your bank transactions into [Wealthfolio](https://wealthfolio.app).

A Wealthfolio addon that connects to your banks through [Enable Banking](https://enablebanking.com) and imports what your accounts did, as plain cash activities. It only imports: categorizing and matching transfers are left to Wealthfolio and your own tooling.

[![ci](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/actions/workflows/ci.yml/badge.svg)](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE.md)

![The overview: three banks, how long each consent lasts, and the last syncs](docs/img/overview.png)

_The overview: every bank, how long its consent lasts, and the last syncs._

## What you get

- **A setup guide.** Four steps lead you from nothing to your first import. It opens on its own the first time.
- **Any bank** Enable Banking supports, several at once. These are European banks, in [30 countries](https://enablebanking.com/docs/markets): the EU, Norway, Iceland and Liechtenstein.
- **An overview.** Each bank shows its accounts and how long its consent still lasts. When a sync fails, it says which account, why, and what to do.
- **A Transactions page.** It lists what each bank returned and whether it is in Wealthfolio. A transaction that is not says why.
- **Safe to re-run.** A second sync skips what is already imported.
- **Automatic sync** while Wealthfolio is open, if you want it.
- **Cleaner descriptions.** Optional find-and-replace rules tidy the text of new imports.
- **Your language and your theme.** The addon speaks the 11 languages of Wealthfolio, and follows your theme, text size and formats.
- **Your key stays yours.** It lives in Wealthfolio's secrets vault. The addon only reads your bank accounts: it cannot move money.

It only imports. Deciding what a transaction is, a transfer, groceries, salary, is left to Wealthfolio's rules or your own tooling.

![The list of transactions, one open: what the bank gave beside what Wealthfolio holds](docs/img/transactions.png)

_Each transaction the bank returned, and whether it is in Wealthfolio. Open one to see why it is not, and import it._

![The overview after a failed sync: an alert names the two accounts and the cause, with a Retry button, and their lines are in red](docs/img/sync-failed.png)

_When a sync fails: which accounts, why, and what to do next._

## Install

You need Wealthfolio 3.14 or newer, either served over HTTPS or as the desktop app. The desktop app also needs [a small web page of your own](#the-return-page-desktop-app), where your bank sends you back.

Coming from an addon with the id `enable-banking-sync`? Read [Migrating from enable-banking-sync](docs/usage.md#migrating-from-enable-banking-sync) first.

1. Download the zip from the [latest release](../../releases/latest).
2. In Wealthfolio, go to **Settings → Add-ons**, install it from the file and approve the permissions. Tick the hosts yourself, as they all start unticked:

   | Host                               | What it is for                                                                                |
   | ---------------------------------- | --------------------------------------------------------------------------------------------- |
   | `api.enablebanking.com`            | Required: every call to Enable Banking                                                        |
   | `tilisy.enablebanking.com`         | Needed to open your bank's sign-in page                                                       |
   | `enablebanking.com`                | Optional: the button that opens the Enable Banking Control Panel                              |
   | `tilisy-sandbox.enablebanking.com` | Optional: only for a [Sandbox](docs/enable-banking.md#6-optional-try-the-sandbox) application |

   To change them later, open **Settings → Add-ons**, choose Enable Banking Connect, then **View permissions**.

   ![The permissions of Enable Banking Connect in Wealthfolio: of its four network hosts, api.enablebanking.com and tilisy.enablebanking.com are ticked](docs/img/approve-hosts.png)

   _**View permissions**, where you can change the hosts later: here, the two you need are ticked. The install dialog lists the same four._

Then open **Enable Banking Connect**. Its setup guide leads you through steps 3 to 5, and [Connecting Enable Banking](docs/enable-banking.md) explains each one in detail.

![The welcome page of the setup guide, with its four steps](docs/img/setup-guide.png)

_The setup guide opens on its four steps._

3. Create your own Enable Banking **production application** and give the addon its key.
4. Activate the application with **Activate by linking accounts**, authorizing your own accounts. Until then it returns no account.
5. Connect your bank, authorizing it again, this time for the addon. Link each account, then start the first sync.
6. In Wealthfolio's **Settings → Spending tracker**, check that the accounts you import into are tracked, so that their transactions count as spending.

## Updating

Wealthfolio does not tell you when a new version of this addon is out. To hear of it, use GitHub: at the top of the repository page, choose **Watch**, then **Custom**, then **Releases**.

Install the new zip over the old one, as in steps 1 and 2 above, without uninstalling: your key, your banks and your links stay. Tick the hosts again, as Wealthfolio unticks them at every install from a zip.

Coming from version 2.0.0? Read [How transactions are imported](docs/usage.md#how-transactions-are-imported) **before** you update, above all if you use a credit card account or rules in Spending.

## The return page (desktop app)

Enable Banking only sends you back to an HTTPS address, and the desktop app has none. So you host a small static page of your own, for example at `https://example.com/wf-callback`. You declare that address on your Enable Banking application and give the same one to the addon.

[`docs/return-page.html`](docs/return-page.html) is a ready-made page: put it on any static HTTPS host as it is. If your host lets you set headers, also send `Referrer-Policy: no-referrer` and `Cache-Control: no-store`.

After you authorize, your bank opens that page with `?code=…&state=…`. If you write your own, it should:

- forward its query string unchanged to the addon's return address, exactly, with no trailing slash. Wealthfolio then checks the `state` and finishes the connection:

  ```
  wealthfolio://addon/enable-banking-connect/callback
  ```

- also show its own address with a copy button. When the page cannot open the app, you paste that address into the addon instead.
- log nothing and load nothing from elsewhere, with a `no-referrer` policy. Its address carries a one-time code, useless without your private key, but it has no reason to leave the page.

A Wealthfolio served over HTTPS needs no such page: it has its own, `/addon-callback/enable-banking-connect`. Details in [Connecting Enable Banking](docs/enable-banking.md#1-choose-your-return-address).

## Good to know

- Automatic sync only runs while Wealthfolio is open, once you have opened the addon's page since it started.
- Bank consents expire. The addon asks each bank for the longest one it allows, often 180 days, and counts it down. Renewing keeps your accounts linked.
- How far back you get depends on your bank. Many give their whole history only for about an hour after the sign-in, so run the first sync right away.

More in [Using the addon](docs/usage.md).

## Your data

Your transactions go from your bank to Enable Banking, then to your Wealthfolio. This addon has no server of its own, and no telemetry.

- It only calls `api.enablebanking.com`, through Wealthfolio and once you approve that host. The other hosts in [`manifest.json`](manifest.json) are pages it opens in your browser.
- Your private key stays in Wealthfolio's secrets vault. The addon signs its requests with it, and never sends it to Enable Banking.
- Wealthfolio keeps each transaction with the bank's raw data, IBANs included when the bank sends them.

More in [Security](SECURITY.md).

## Docs

- [Connecting Enable Banking](docs/enable-banking.md)
- [Using the addon](docs/usage.md)
- [Development and releases](docs/development.md)
- [Security](SECURITY.md)

## Credits

This project started from [merlindorin/wealthfolio-enable-banking-sync](https://github.com/merlindorin/wealthfolio-enable-banking-sync) by merlindorin, released under the MIT License. Most of it has been rewritten since, and it is now maintained by Jonjon-prog. The original copyright line stays in [LICENSE.md](LICENSE.md), as the MIT License requires.

This is an independent project, not affiliated with or endorsed by Wealthfolio or Enable Banking. Wealthfolio is a trademark of Teymz Inc.

## License

MIT, see [LICENSE.md](LICENSE.md).
