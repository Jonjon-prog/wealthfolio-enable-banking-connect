# wealthfolio-enable-banking-connect

> Import your bank transactions into [Wealthfolio](https://wealthfolio.app).

A Wealthfolio addon that connects to your banks through [Enable Banking](https://enablebanking.com) and imports what your accounts did, as plain cash activities. Wealthfolio's categories and budgets take it from there.

[![ci](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/actions/workflows/ci.yml/badge.svg)](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE.md)

![The overview](docs/img/overview.png)

## What you get

- **Any bank** Enable Banking supports, several at once, across 30 European countries.
- **Safe to re-run.** Syncing twice never duplicates anything.
- **Automatic sync** while Wealthfolio is open, if you want it.
- **An entries view** that shows what each bank returned and whether it is in Wealthfolio yet, with the raw data one click away.
- **Your key stays yours.** It lives in Wealthfolio's secrets vault, and the addon only reads accounts, it cannot move money.

It only imports. Deciding what a transaction is, a transfer, groceries, salary, is left to Wealthfolio's rules or your own tooling.

In Wealthfolio it shows as **Enable Banking Connect**, with the addon id `enable-banking-connect`. Coming from an addon with the id `enable-banking-sync`? Read [Migrating from enable-banking-sync](docs/usage.md#migrating-from-enable-banking-sync) first.

## Install

You need Wealthfolio 3.13 or newer, either served over HTTPS or the desktop app with a small redirect page of your own ([desktop setup](docs/enable-banking.md#desktop-app)). On a desktop app that offers sign-in redirects, you come back from your bank automatically; otherwise you paste the address your bank returned to.

1. Download the zip from the [latest release](../../releases/latest).
2. In Wealthfolio, go to **Settings → Add-ons**, install it from the file and approve the permissions. Tick the hosts the addon needs:
   - `api.enablebanking.com`: the Enable Banking API, for every call.
   - `tilisy.enablebanking.com`: your bank's sign-in page, which the addon opens in your browser.
   - `enablebanking.com`: the Control Panel button in Settings.
   - `tilisy-sandbox.enablebanking.com`: only with a Sandbox application, where the fake banks sign you in.

   Opening those pages in your browser is the `external-links` permission. Every zip install, an update included, starts with these hosts unticked: tick them again. To change them later, open Wealthfolio's **Settings → Add-ons**, choose Enable Banking Connect, then **View permissions**. When a host is missing, the addon names it and says where to tick it.

3. Create an Enable Banking **production application** in restricted mode and activate it with **Activate by linking accounts**, authorizing your own accounts. Until then it is Inactive and returns no account. [This guide](docs/enable-banking.md) walks through it, starting with your return address.
4. Open **Enable Banking Connect → Settings** and enter the application id and its private key.
5. Open **Add a bank**, pick yours and authorize it again, this time from the addon, then link each account.
6. In Wealthfolio's **Settings → Spending tracker**, turn on tracking for the new accounts, so they count as spending.

## The return page (desktop app)

Enable Banking only sends you back to an HTTPS address, and the desktop app has none. So you whitelist a small static page of your own, for example `https://example.com/wf-callback`, and enter that same address in **Enable Banking Connect → Settings**.

After you authorize, your bank opens that page with `?code=…&state=…`. The page should:

- forward its query string unchanged to the addon's return address:

  ```
  wealthfolio://addon/enable-banking-connect/callback
  ```

  On a desktop app that offers sign-in redirects, Wealthfolio checks the `state` and finishes the connection on its own. Keep the address exact: no trailing slash.

- also show its own address with a copy button. On any other Wealthfolio, or in a browser, you paste that address into the addon instead.
- log nothing and load nothing from elsewhere, with a `no-referrer` policy. Its address carries a one-time code, useless without your private key, but it has no reason to leave the page.

[`docs/return-page.html`](docs/return-page.html) does all of this: put it on any static HTTPS host as it is. If your host lets you set headers, also send `Referrer-Policy: no-referrer` and `Cache-Control: no-store`.

A self-hosted Wealthfolio served over HTTPS needs no such page: the bank returns to `https://<your-wealthfolio-host>/addon-callback/enable-banking-connect` on versions newer than 3.13.1, or to `/addons/enable-banking-connect` on 3.13.1. Details in [Connecting Enable Banking](docs/enable-banking.md#1-choose-your-return-address).

## Good to know

- Automatic sync only runs while Wealthfolio is open in a browser tab.
- Bank consents expire. The addon asks each bank for the longest one it allows, often 180 days, or 90 days if the bank doesn't say. The addon counts them down and renewing keeps your setup.
- How far back you get depends on your bank.

More in [Using the addon](docs/usage.md).

## Docs

- [Connecting Enable Banking](docs/enable-banking.md)
- [Using the addon](docs/usage.md)
- [Development and releases](docs/development.md)
- [Security](SECURITY.md)

## Credits

This addon started from [merlindorin/wealthfolio-enable-banking-sync](https://github.com/merlindorin/wealthfolio-enable-banking-sync) by merlindorin, released under the MIT License, and is now maintained separately by Jonjon-prog.

## License

MIT, see [LICENSE.md](LICENSE.md).
