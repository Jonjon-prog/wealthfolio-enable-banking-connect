# wealthfolio-enable-banking-connect

> Import your bank transactions into [Wealthfolio](https://wealthfolio.app).

A Wealthfolio addon that connects to your banks through [Enable Banking](https://enablebanking.com) and imports what your accounts did, as plain cash activities. It only imports: categorizing and matching transfers are left to Wealthfolio and your own tooling.

[![ci](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/actions/workflows/ci.yml/badge.svg)](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE.md)

![The overview](docs/img/overview.png)

## Status

The published version is **v2.0.0**, the one you can install today. This page describes the version in preparation, which is ahead of it. What only exists there is marked _(in preparation)_.

What the version in preparation adds:

- the addon is named Enable Banking Connect, instead of Enable Banking Sync;
- an overview that shows each bank with its consent gauge, its accounts and the next sync;
- a failed sync explained account by account, with the one action that fixes it;
- each bank asked for the longest consent it allows, and the start of each consent kept;
- an import start date suggested from the activities an account already holds;
- the addon translated into every Wealthfolio language;
- the application checked with Enable Banking when you save it, and the return address Wealthfolio expects shown in Settings;
- a button that opens Wealthfolio's Spending tracker settings;
- bank accounts you can leave out of imports;
- bank badges tinted to match your theme.

## What you get

- **Any bank** Enable Banking supports, several at once, across Europe.
- **Safe to re-run.** Syncing twice never duplicates anything.
- **Automatic sync** while Wealthfolio is open, if you want it.
- **A Transactions page** that shows what each bank returned and whether it is in Wealthfolio yet, with the raw data one click away.
- **Consents you can follow.** The addon counts each bank consent down, and renewing keeps your accounts linked.
- **Cleaner descriptions.** Optional find-and-replace rules tidy the text of new imports.
- **Clear failures** _(in preparation)_. A failed sync says which bank and account it hit, why, and what to do.
- **Your key stays yours.** It lives in Wealthfolio's secrets vault, and the addon only reads accounts, it cannot move money.

It only imports. Deciding what a transaction is, a transfer, groceries, salary, is left to Wealthfolio's rules or your own tooling.

The addon id is `enable-banking-connect`. Wealthfolio shows the name **Enable Banking Sync** in v2.0.0 and **Enable Banking Connect** _(in preparation)_. Coming from an addon with the id `enable-banking-sync`? Read [Migrating from enable-banking-sync](docs/usage.md#migrating-from-enable-banking-sync) first.

## Install

This installs v2.0.0, the published version. You need Wealthfolio 3.13 or newer, either served over HTTPS or the desktop app with a small redirect page of your own ([desktop setup](docs/enable-banking.md#desktop-app)). On a desktop app that offers sign-in redirects, you come back from your bank automatically; otherwise you paste the address your bank returned to.

1. Download the zip from the [latest release](../../releases/latest).
2. In Wealthfolio, go to **Settings → Add-ons**, install it from the file and approve the permissions, including the hosts `api.enablebanking.com` and `tilisy.enablebanking.com`. Opening your bank's page in your browser is the `external-links` permission.

   _(In preparation.)_ Two more hosts are needed: `enablebanking.com` for the Control Panel button in Settings, and `tilisy-sandbox.enablebanking.com`, only with a Sandbox application. Every zip install, an update included, starts with the hosts unticked: tick them again. To change them later, open **Settings → Add-ons**, choose Enable Banking Connect, then **View permissions**. When a host is missing, the addon names it and says where to tick it.

3. Create an Enable Banking **production application** in restricted mode and activate it with **Activate by linking accounts**, authorizing your own accounts. Until then it is Inactive and returns no account. [This guide](docs/enable-banking.md) walks through it, starting with your return address.
4. Open the addon's **Settings** and enter the application id and its private key. _(In preparation.)_ The addon checks them with Enable Banking before it saves them.
5. Open **Add a bank**, pick yours and authorize it again, this time from the addon, then link each account.
6. In Wealthfolio's **Settings → Spending tracker**, turn on tracking for the new accounts, so they count as spending.

## The return page (desktop app)

Enable Banking only sends you back to an HTTPS address, and the desktop app has none. So you whitelist a small static page of your own, for example `https://example.com/wf-callback`, and enter that same address in the addon's **Settings**.

After you authorize, your bank opens that page with `?code=…&state=…`. The page should:

- forward its query string unchanged to the addon's return address:

  ```
  wealthfolio://addon/enable-banking-connect/callback
  ```

  On a desktop app that offers sign-in redirects, Wealthfolio checks the `state` and finishes the connection on its own. Keep the address exact: no trailing slash.

- also show its own address with a copy button. On any other Wealthfolio, or in a browser, you paste that address into the addon instead.
- log nothing and load nothing from elsewhere, with a `no-referrer` policy. Its address carries a one-time code, useless without your private key, but it has no reason to leave the page.

[`docs/return-page.html`](docs/return-page.html) does all of this: put it on any static HTTPS host as it is. If your host lets you set headers, also send `Referrer-Policy: no-referrer` and `Cache-Control: no-store`.

A self-hosted Wealthfolio served over HTTPS needs no such page: the bank returns to `/addons/enable-banking-connect` on Wealthfolio 3.13.1, or to `/addon-callback/enable-banking-connect` on later versions _(in preparation: it needs a Wealthfolio release that is not out yet)_. Details in [Connecting Enable Banking](docs/enable-banking.md#1-choose-your-return-address).

## Good to know

- Automatic sync only runs while Wealthfolio is open in a browser tab.
- Bank consents expire. v2.0.0 asks for 90 days. _(In preparation.)_ The addon asks each bank for the longest consent it allows, often 180 days, and 90 days only if the bank doesn't say. The addon counts them down and renewing keeps your setup.
- How far back you get depends on your bank.

More in [Using the addon](docs/usage.md).

## Docs

- [Connecting Enable Banking](docs/enable-banking.md)
- [Using the addon](docs/usage.md)
- [Development and releases](docs/development.md)
- [Security](SECURITY.md)

## Credits

This project started from [merlindorin/wealthfolio-enable-banking-sync](https://github.com/merlindorin/wealthfolio-enable-banking-sync) by merlindorin, released under the MIT License. Most of it has been rewritten since, and it is now maintained by Jonjon-prog. The original copyright line stays in [LICENSE.md](LICENSE.md), as the MIT License requires.

## License

MIT, see [LICENSE.md](LICENSE.md).
