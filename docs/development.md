# Development

You need [Node](https://nodejs.org) 24 and [pnpm](https://pnpm.io). [Task](https://taskfile.dev) is optional; every task has a plain `pnpm` equivalent.

```sh
pnpm install
task check          # typecheck, lint, format, tests with coverage, build
task test           # just the tests
task demo           # the real UI on fictional data: http://localhost:5199
task bundle         # the installable zip: dist/
```

`task demo` renders the addon against a mocked Wealthfolio, with a made-up bank and made-up transactions, so you can work on the interface without an Enable Banking account. The screenshots in the docs come from it.

The logic lives in `src/lib`, free of React and of the host, and is where the tests are. The screens are thin. [AGENTS.md](../AGENTS.md) maps the repository and lists the traps.

Changes follow [Conventional Commits](https://www.conventionalcommits.org/) and tests come first.

## Demo scenarios

Add `?scenario=<name>` to the address to start the demo in a given state. Without it, the demo opens `connected`. Every scenario is listed, with a link, at the bottom of the page. The addon's toasts show in a stack at the bottom right, so they appear in screenshots; messages labeled "Demo host" come from the mocked Wealthfolio, not from the addon.

Add `&lang=<code>` to render the addon in another Wealthfolio language, such as `&lang=fr`. Wealthfolio's translation runtime only exists inside its sandbox, so the demo installs a stand-in (`demo/i18n.ts`) that resolves keys with the addon's own `src/i18n/format.ts`: a language without a bundle, or a key missing from it, falls back to English, and a key missing from English shows as the key itself.

The **Host theme** box at the bottom stands in for Wealthfolio's Settings → Appearance: the eight themes (`signature`, `classic`, `ember`, `cupertino`, `newspaper`, `cyber`, `terminal`, `poster`), light or dark, the three gain and loss colors (`green-up`, `red-up`, `red-up-blue-down`), the font (`sans`, `mono`, `serif`) and the text size (`small` 87.5 %, `default`, `large` 115 %, `extra-large` 130 %). It sets what Wealthfolio's `applyHostTheme` sets in the addon's frame: `data-theme`, the `light` or `dark` class and `color-scheme`, `data-text-size` and `data-gain-colors` on `<html>`, and the font class on `<body>`. The choice stays in the address (`&theme=poster&mode=dark&gain=red-up&font=serif&text=large`), so another scenario opens with it; Wealthfolio's defaults are left out: Signature, light, green up, default size, and the font the theme suggests (mono for Classic and Terminal, sans otherwise), as picking a theme in Wealthfolio applies it. An unknown value falls back to the default. An address from before the eight themes that names a mode keeps its meaning: `&theme=dark` opens Classic in dark, as it did. One without `theme` used to open Classic in light and now opens Signature; add `&theme=classic` to get Classic back. The variables come from `demo/host-theme.css`: the values of the eight themes, measured in a running Wealthfolio and brought up to its v3.14.1 sources, limited to what the addon and the `@wealthfolio/ui` classes read; its header says how. The demo does not load Wealthfolio's fonts, so Inter, JetBrains Mono and Merriweather show only when installed. With `red-up`, an error must stay red and a success green: statuses never use `--gain` or `--loss`. The classes of `@wealthfolio/ui` components, such as the dialogs, come from `demo/host-components.css`: Tailwind generates them from the published package when the demo starts, as Wealthfolio builds the stylesheet it sends to the addon's frame. Only that package is scanned, so a Tailwind class written in `src/` that Wealthfolio never emits stays unstyled in the demo too.

| Scenario                     | What it shows                                                                                                                                                                                                                                                                                                                      |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `connected`                  | One bank, two linked accounts, auto sync on, seven runs in the history. Three transactions are not imported yet: **Sync** imports them and shows +2 and +1 on the lines for 4 seconds.                                                                                                                                             |
| `first-run`                  | Nothing saved: the setup guide opens on its welcome, on the desktop app. **Get started**, type a return address, **Continue**, then drop the file from **Download a demo key** and **Check and save**.                                                                                                                             |
| `guide-web`                  | The same on Wealthfolio web: step 1 gives the address of Wealthfolio, which **Continue** saves.                                                                                                                                                                                                                                    |
| `guide-web-http`             | Wealthfolio web opened on http: step 1 gives its address, and **Enter another address** takes the https one of a page the user hosts.                                                                                                                                                                                              |
| `guide-web-other-address`    | Wealthfolio web with the address of an older version saved: the guide opens on the key, and step 1 offers **Use this address**.                                                                                                                                                                                                    |
| `guide-host-unknown`         | A host that does not tell the address it expects: step 1 takes any https address.                                                                                                                                                                                                                                                  |
| `guide-unread`               | The saved return address could not be read: step 1 offers **Retry** and saves nothing over it.                                                                                                                                                                                                                                     |
| `guide-key`                  | The return address is saved, the key is not: step 2 with its form, then the bank.                                                                                                                                                                                                                                                  |
| `guide-unchecked`            | Credentials saved by an older version, never checked: **Check now** is the filled button of step 2.                                                                                                                                                                                                                                |
| `guide-to-fix`               | The last check found the return address undeclared and the application not active: step 2 shows both. **Check again** finds them fixed.                                                                                                                                                                                            |
| `guide-refused`              | Enable Banking refused the saved key before any sync: step 2 offers to replace it.                                                                                                                                                                                                                                                 |
| `guide-host-unapproved`      | The user left `api.enablebanking.com` unticked: step 2 asks for it in place of the key, with **Open Add-ons**.                                                                                                                                                                                                                     |
| `guide-bank`                 | The first two steps are done: step 3 lists the banks. Open **Example Bank**, link its three accounts, then **Start the first sync** in step 4.                                                                                                                                                                                     |
| `guide-bank-paste`           | The same on a host that opens the browser and waits for nothing: the return address is to paste under the wait.                                                                                                                                                                                                                    |
| `guide-bank-refused`         | The bank answers `access_denied`: step 3 fails, with a new try or another bank.                                                                                                                                                                                                                                                    |
| `guide-bank-empty`           | The bank sends no account: step 3 lists what to do in the Control Panel.                                                                                                                                                                                                                                                           |
| `guide-to-link`              | A bank connected, none of its accounts linked: step 3 opens with it chosen, and **View its accounts** lists them.                                                                                                                                                                                                                  |
| `guide-none-imported`        | A bank connected, every account left out of imports: step 3 says so.                                                                                                                                                                                                                                                               |
| `guide-import`               | Three accounts linked, never synced: one tracked by Spending, one not, and one feeding a securities account, which its card leaves out. Step 4 imports them in turn, tells what each brought and offers the auto sync. **Finish** plays the end, then the overview.                                                                |
| `guide-import-empty`         | The same with a bank that has no transaction to give: a successful import that says so.                                                                                                                                                                                                                                            |
| `guide-import-known`         | The same with every transaction already in Wealthfolio: the import adds none, and says why.                                                                                                                                                                                                                                        |
| `guide-import-failed`        | The bank fails for one account, once: step 4 says why, and **Retry** asks for that account alone.                                                                                                                                                                                                                                  |
| `guide-import-limited`       | The bank refuses the longest history: the import succeeds and says that the oldest transactions are missing.                                                                                                                                                                                                                       |
| `guide-import-refused`       | Enable Banking refuses the key during the import: step 4 leads back to step 2.                                                                                                                                                                                                                                                     |
| `guide-import-part-refused`  | Wealthfolio refuses two transactions of **Card account** alone. **Finish** plays the end, then one item needs attention.                                                                                                                                                                                                           |
| `guide-import-many`          | Two banks and seven accounts, one with a long name, one without a transaction: for the lines of step 4.                                                                                                                                                                                                                            |
| `guide-pending`              | A sign-in to Demo Credit Union left waiting in a tab closed since: step 3 tells it above the choice of the bank, with the field to paste.                                                                                                                                                                                          |
| `guide-import-pending`       | The same sign-in while three accounts are ready to import: step 4 says so in one line, which leads to step 3.                                                                                                                                                                                                                      |
| `aside-nothing`              | The setup guide left on step 1 with nothing saved: the overview says 0 of 4, and **Continue** leads to step 1. The harness clicks **Skip for now** itself in every `aside-` scenario.                                                                                                                                              |
| `aside-no-bank`              | The guide left with no bank: 2 of 4, **Continue** is the one filled button.                                                                                                                                                                                                                                                        |
| `aside-never-synced`         | The guide left with three accounts linked ten minutes ago and never synced: 3 of 4, and the band says no sync took place.                                                                                                                                                                                                          |
| `aside-paused`               | The same accounts, all paused: step 4 says nothing can be imported, and **Resume and import** lifts the pauses first.                                                                                                                                                                                                              |
| `aside-expired`              | The same accounts once their consent ended: every **Renew** is outlined.                                                                                                                                                                                                                                                           |
| `aside-host-unapproved`      | The guide left with no bank and `api.enablebanking.com` not approved: the band alone says so.                                                                                                                                                                                                                                      |
| `guide-reopened`             | Every account synced: the harness opens the guide again by its link in Settings, on its welcome. Step 3 chooses no bank, step 4 has nothing to import and **Finish** plays the end, which says the accounts synced already. **Leave the guide** goes back to Settings; a value typed there and not saved asks first.               |
| `guide-reopened-left`        | The same with a third account never synced: step 4 imports that one alone, and **Finish** plays the end of a first setup, with one pill.                                                                                                                                                                                           |
| `guide-reopened-paused`      | The same account, paused: step 4 has nothing to import for now, **Finish** leaves it so and plays the end, which says the guide is finished, and **Resume and import** lifts its pause alone.                                                                                                                                      |
| `guide-reopened-archived`    | Every account synced, the Wealthfolio account of **Joint account** archived since: **Finish** plays the end, which says the guide is finished, never that all is set.                                                                                                                                                              |
| `guide-return-on-load`       | The addon opens on the bank's answer in its address: the wheel, then the found accounts in step 3.                                                                                                                                                                                                                                 |
| `no-return-address`          | Credentials saved on a newer web host, but no return address any more: the overview says so, and **Open settings** leads there. Settings shows the address of Wealthfolio, read-only: **Use this address** saves it, **Enter another address** opens a field.                                                                      |
| `credentials-refused`        | Credentials saved but not checked, and every API call answers 401, as for a production id with a Sandbox key. In Settings, **Check now**: the card says the credentials are refused, and since when.                                                                                                                               |
| `credentials-unknown-id`     | Credentials saved but not checked, and every API call answers 403 `Application does not exist`, as for an id copied with a character missing. In Settings, **Check now**.                                                                                                                                                          |
| `settings-other-application` | Settings with every line checked, on the desktop app. **Check again**: the marks fade, then come back one by one. **Replace**, then the file from **Download a demo key** and **Check and save**: the key opens another application, which changes only once confirmed.                                                            |
| `settings-unchecked`         | Credentials saved by an older version, never checked: **Check now** is the filled button.                                                                                                                                                                                                                                          |
| `settings-refused`           | A check was refused five minutes ago, after the last sync: Settings still says so after a reload, with when. **Check again** is refused too.                                                                                                                                                                                       |
| `settings-inactive`          | The last check found an application not active yet. **Check again** finds it active.                                                                                                                                                                                                                                               |
| `settings-undeclared`        | The last check did not find the saved return address on the application: Settings lists the ones that are declared. **Check again** finds it.                                                                                                                                                                                      |
| `settings-offline`           | No call reaches Enable Banking. **Check again**: the check did not go through, and what the last one learned still shows.                                                                                                                                                                                                          |
| `settings-rules`             | Three description rewrite rules, folded at the bottom of Settings: the preview tries them on the latest transactions as they are written.                                                                                                                                                                                          |
| `bank-no-accounts`           | The bank connects but the session has no account, as with a restricted production app not activated yet. Connect any bank.                                                                                                                                                                                                         |
| `bank-unreadable-accounts`   | The bank sends two accounts without an id, as Enable Banking does for accounts blocked or closed: Add a bank says none can be read, without the Control Panel steps. Connect Example Bank.                                                                                                                                         |
| `account-details`            | Thirteen accounts of every type: two share a description, so their holder names them, cards that only their number tells apart, two that nothing does and are numbered, a loan with a long description, one named by its IBAN alone. See **Manage bank** and an account dialog; connect Sample Online Bank for the found accounts. |
| `card-account`               | A current account and an unlinked card account (`cash_account_type: "CARD"`, a placeholder) whose payments repeat the first.                                                                                                                                                                                                       |
| `spending-off`               | Connected, with Spending disabled in Wealthfolio.                                                                                                                                                                                                                                                                                  |
| `spending-untracked`         | Connected, with the joint account not tracked by Spending. The card feeds a securities account, which Spending cannot track: nothing is said of it.                                                                                                                                                                                |
| `consent-ending`             | Connected, but the consent ends in 9 days and the card account is not linked: two items need attention. **Renew** opens **Renew Example Bank** at its sign-in; **Link** opens the account editor.                                                                                                                                  |
| `untracked-paused`           | Connected, with the current account paused, so its line cannot sync, and the joint account not tracked by Spending.                                                                                                                                                                                                                |
| `accounts-gone`              | The Wealthfolio account of the joint account is archived and the one of the card was deleted: neither syncs, and each line says why. The **Wealthfolio accounts** box at the bottom restores, archives or deletes them, as if the user came back from Wealthfolio's settings.                                                      |
| `guide-account-archived`     | The setup guide on its import, with the only account linked archived in Wealthfolio: nothing to import for now. Restore or delete it in the same box.                                                                                                                                                                              |
| `untracked-rows`             | No account tracked by Spending: one paused, one whose last sync failed, one whose **Sync** imports two transactions, and one to link. For the width their names keep.                                                                                                                                                              |
| `no-bank`                    | Credentials and return address saved, the only bank removed after a few syncs: the overview says the imported transactions stay and asks for a bank again. Auto sync stays on, paused.                                                                                                                                             |
| `no-bank-host-unapproved`    | The same overview with `api.enablebanking.com` not approved: the band says no bank can be connected, and offers **Open Add-ons**.                                                                                                                                                                                                  |
| `no-bank-no-credentials`     | The same overview without credentials: the band offers **Open settings**.                                                                                                                                                                                                                                                          |
| `slow-sync`                  | The bank takes 4 seconds per account to answer: **Sync** shows each line waiting, syncing, then what it brought, and the band counts the accounts done.                                                                                                                                                                            |
| `slow-banks`                 | Five accounts in three banks, 3 seconds each, one of which fails: its line says so at once, the band only once every account is done.                                                                                                                                                                                              |
| `one-new`                    | One new transaction: **Sync** says so, and a second one says that there is nothing new.                                                                                                                                                                                                                                            |
| `no-currency`                | The bank sends no currency: the accounts show EUR, and **Manage bank** says once, under them, that it is assumed.                                                                                                                                                                                                                  |
| `unnamed-accounts`           | The bank names none of its two accounts in euros, one stored under its uid by version 2.0: they are numbered in the order of the bank, and **Add a bank** explains it.                                                                                                                                                             |
| `start-unknown`              | Enable Banking does not say when the consent started (`GET /sessions` answers 500): the consent line shows the days left without a bar.                                                                                                                                                                                            |
| `first-sync`                 | Accounts just linked and one successful first sync. Auto sync is off.                                                                                                                                                                                                                                                              |
| `sync-bank-error`            | The transactions call answers 400 `Error interacting with ASPSP` for both accounts, and the last auto sync logged it. The band names the bank and both accounts, with the API text under **Details**, and their lines say why. **Retry** meets the same answer. Or open **All transactions**.                                      |
| `sync-credentials-refused`   | The same with 401, as for a key that does not match the id: the band says that the credentials are refused, and **Open settings** leads there.                                                                                                                                                                                     |
| `sync-period-limit`          | The bank refuses the longest history with 422 "transactions period", so the sync falls back to the default period.                                                                                                                                                                                                                 |
| `sync-rejected`              | Wealthfolio refuses the transactions of one account without an error: the band and the line say that none was imported. **Sync** and **Retry** meet the same refusal, and so does the import of one transaction alone.                                                                                                             |
| `credit-card`                | A card linked to a credit card account, with a payment and a refund to import: **Transactions** calls both a payment, **Sync** imports them, and a second one brings nothing.                                                                                                                                                      |
| `sync-partly-refused`        | Wealthfolio refuses two transactions of the card alone and calls the import a success: the line of the account and the log count them, and the band says one item needs attention.                                                                                                                                                 |
| `sync-unreadable`            | The bank sends two transactions of **Current account** without an amount or a day: **Sync** imports the others, the line of the account and the log count those two, and **Transactions** names the account.                                                                                                                       |
| `entries`                    | **Transactions** opens over four accounts, one to link, with more than 25 lines and the three reasons for a transaction not imported. Two CITY TRANSIT of **Card account** are alike and can each be imported alone; the two BOOKSHOP AVENUE share one reference, so neither can be imported alone.                                |
| `entries-failed`             | **Reload from banks** fails for two accounts, which keep what they had: one alert, with the time of that list, the bank's answer under **Details** and a **Retry** for those two alone.                                                                                                                                            |
| `entries-causes`             | One alert per cause: a consent revoked (**Renew**), a bank that fails (**Retry**), too many requests (no button).                                                                                                                                                                                                                  |
| `entries-locked`             | The credentials are refused: one alert for every bank, which leads to Settings, and no list.                                                                                                                                                                                                                                       |
| `entries-limited`            | Choose **Last 365 days**: the bank refuses that period for one account, and a line names it as shorter.                                                                                                                                                                                                                            |
| `entries-doubles`            | Four lines tagged **Possible duplicate** and their tab: typed by hand, there three times, another amount too, and a pair of 1.x and 2.0.0. Two identical purchases the bank gives both are not told, and BOOKSHOP AVENUE, not imported yet, warns in its detail.                                                                   |
| `consent-expired`            | The consent ended 3 days ago and the last auto sync failed: **Renew** on its card is the filled button and auto sync shows paused. **Renew** connects again on **Renew Example Bank**, keeps the links and goes back to the overview.                                                                                              |
| `add-connected`              | Four of the five banks of France already connected: **Add a bank** labels them, then **View its accounts** opens Manage bank on the overview, or **Renew** opens the page of a bank whose consent ended (Example Savings) or was revoked (Demo Credit Union).                                                                      |
| `renew-wait`                 | The consent ended, on a host that only opens the browser: **Renew** opens **Renew Example Bank** at the wait. **Cancel** or the arrow goes back to the overview; finish with the fictional bank.                                                                                                                                   |
| `renew-refused`              | The same, and the bank answers `access_denied`: **Renew Example Bank** offers **Try again**, never another bank.                                                                                                                                                                                                                   |
| `renew-no-accounts`          | The same, and the renewed session has no account: the Control Panel steps, with **Reopen Example Bank** only.                                                                                                                                                                                                                      |
| `renew-not-saved`            | The same, and Wealthfolio cannot write the bank list: nothing was connected, **Reopen Example Bank** only.                                                                                                                                                                                                                         |
| `renew-spent`                | The same, and Enable Banking answers 422 to the bank's code, as for one used or expired: the answer is no longer valid, **Reopen Example Bank** only.                                                                                                                                                                              |
| `renew-by-hash`              | The bank sends no IBAN, two accounts share a name and two have none, one of them left out of imports: only the hash of each account tells them apart. **Renew**: the bank lists them in another order, each keeps its Wealthfolio account, and nothing is left to link.                                                            |
| `pending-one`                | A renewal of Example Bank left waiting in a tab closed 12 minutes ago: the overview tells it above the banks, with the field to paste, **Reopen Example Bank** and **Give up**. Answer it with the fictional bank and paste the address.                                                                                           |
| `pending-two`                | Two banks connected, and sign-ins to Example Bank and to a new Demo Credit Union left waiting: one sentence names both, each with its **Reopen**, across both columns of banks from 80rem.                                                                                                                                         |
| `consent-not-closed`         | Enable Banking answers 503 the first time each consent is closed. Remove Example Bank: a toast, then a card above the banks with **Retry**, which closes it, and **Ignore**. **Renew** does the same with the previous consent, without a toast.                                                                                   |
| `consent-closed-on-load`     | A consent an earlier removal left open: the addon closes it shortly after it opens, the card goes and the history says **Consent closed**.                                                                                                                                                                                         |
| `consent-unknown`            | No bank left and two consents still open: one Enable Banking does not know, which only **Retry** tries again, and one its bank refuses to close until the second click.                                                                                                                                                            |
| `return-code`                | A newer desktop host: `startRedirectFlow` brings the code back on its own. `?empty` opens this one.                                                                                                                                                                                                                                |
| `return-error`               | `startRedirectFlow` returns `error: "access_denied"` with a made-up description, as the return page forwards it: the sign-in area explains it in the user language, keeps the bank text under **What the bank answered** and offers **Try again**; a toast announces it and the overview log keeps the bank text.                  |
| `return-server-error`        | The same with `error: "server_error"`: the sentence says the bank or Enable Banking did not answer, and to try again later.                                                                                                                                                                                                        |
| `return-on-load-refused`     | The addon opens on a refusal in its address, as when the bank returns to the addon route an older web install saved: the add bank view explains it, and **Try again** starts a new sign-in with Demo Credit Union, for the 30 days that bank allows.                                                                               |
| `return-on-load-renewal`     | The addon opens on the bank's answer to a renewal in its address: the wheel shows under **Renew Example Bank** once its sign-in is read, then the overview says Example Bank reconnected.                                                                                                                                          |
| `return-declined`            | `startRedirectFlow` rejects because the user declined: the sign-in falls back to pasting, with the reason on screen.                                                                                                                                                                                                               |
| `return-timeout`             | `startRedirectFlow` gives up after a short wait with "The sign-in did not complete in time", as the real host does after 10 minutes: the sentence says so in the user language and offers to paste; the host text stays under **Details**.                                                                                         |
| `web-redirect`               | A newer web host whose return page is the saved address: `startRedirectFlow` brings the code back on its own, with nothing to paste. Settings shows that address read-only, and declared.                                                                                                                                          |
| `web-redirect-declined`      | The same, but the user declines the dialog: no paste field, only the reason and **Reopen the bank page**.                                                                                                                                                                                                                          |
| `web-timeout`                | The same web host gives up waiting: nothing can be pasted, so the sentence asks to open the bank again, with the host text under **Details**.                                                                                                                                                                                      |
| `web-old-address`            | The same web host with the addon route still saved: `openExternal` opens the bank, then the user pastes the return address. Settings says another address is saved and offers Wealthfolio's own.                                                                                                                                   |
| `host-unapproved`            | The user left `tilisy.enablebanking.com` unticked: the redirect flow and `openExternal` refuse the page. The sign-in names the host to tick and keeps the link to copy; in Settings, the Control Panel button does the same for `enablebanking.com`.                                                                               |
| `host-unapproved-sandbox`    | The same for `tilisy-sandbox.enablebanking.com`: the sentence says it is only for a Sandbox application.                                                                                                                                                                                                                           |
| `api-host-unapproved`        | The user left `api.enablebanking.com` unticked: every API call is refused with the generic text Wealthfolio hands to addons ("Check your input and try again."). **Check now**, **Sync** and the bank list say Enable Banking could not be reached or Wealthfolio refused the request, and name the host to tick.                  |
| `api-host-exact`             | The same refusal with Wealthfolio's exact text, should a host pass it on: the sentence says the request was blocked because `api.enablebanking.com` is not approved.                                                                                                                                                               |
| `host-open-external`         | An older host without `startRedirectFlow`: `openExternal` opens the bank, then the user pastes the return address.                                                                                                                                                                                                                 |
| `host-copy-link`             | A host with neither method: the user copies the link, then pastes the return address.                                                                                                                                                                                                                                              |

On an older host, a missing method rejects with "Unknown addon host API method", as Wealthfolio's sandbox does. A host with `startRedirectFlow` also answers `getRedirectUri`: `wealthfolio://addon/enable-banking-connect/callback` on desktop, `https://wealthfolio.example.com/addon-callback/enable-banking-connect` on the web. Every other scenario saves `https://example.com/wf-callback`, a return page for the desktop app. When the user has to paste, the **Fictional bank** box at the bottom of the page answers the latest sign-in: **Authorize**, **Refuse** (`access_denied`) or **Unavailable** (`server_error`) builds the return address to paste.

Everything in the scenarios is made up: banks, accounts, amounts, codes and error bodies. The error bodies only carry the words the addon reacts to; the real API words them its own way. The private key is generated in the browser at each load, and **Download a demo key** makes another one, in a file named after a made-up application id. The mocked `GET /application` answers for any key with a made-up application, "Demo application" (Production), that declares every return address the scenarios save; scenarios with saved credentials start with its check from the day before. Scenarios live in `demo/scenarios.ts`.

## Testing the bank return in a Wealthfolio dev build

On macOS, a `wealthfolio://addon/enable-banking-connect/callback` return opens the installed app in `/Applications`, not your dev build. The installed app drops it, because no sign-in of its own is waiting for that `state`. It may also show `Unknown authorization state; start the connection again` before any API call; the code stays usable.

The simplest way to test is to paste the return address into the dev build. Nothing else changes on your machine.

To get the automatic return in a dev build, point the `wealthfolio://` scheme at a rebuilt dev bundle for the time of the test. Running the app with `pnpm tauri dev` did not receive the address in our test, so use the bundle.

1. Stop `pnpm tauri dev`, then build the dev bundle from your Wealthfolio clone. It takes about 2 minutes:

   ```bash
   pnpm tauri build --debug --bundles app --no-sign \
     --config apps/tauri/tauri.dev.conf.json \
     --config '{"bundle":{"createUpdaterArtifacts":false}}'
   ```

   The result is `target/debug/bundle/macos/Wealthfolio (Development).app`, with the id `com.teymz.wealthfolio.dev`. Keep the `--debug` flag: the "Deep link received" message below is a debug log.

2. Open **that bundle** and wait until it has finished loading. An address that arrives while the app starts is lost. Open the app before you approve anything at the bank.

3. Save this script as `handler.swift`, anywhere outside the repository. Without an argument it prints the app that opens `wealthfolio://`. With the path of an app, it makes that app the one. Run it with its full path, as below, from any folder. Note the first answer: it is the app to restore.

   ```swift
   import AppKit

   // swift handler.swift                      print the app that opens wealthfolio://
   // swift handler.swift "/path/to/App.app"   make that app open wealthfolio://
   let probe = URL(string: "wealthfolio://addon/enable-banking-connect/callback")!

   func current() -> String {
       NSWorkspace.shared.urlForApplication(toOpen: probe)?.path ?? "none"
   }

   if CommandLine.arguments.count > 1 {
       let app = URL(fileURLWithPath: CommandLine.arguments[1])
       let done = DispatchSemaphore(value: 0)
       NSWorkspace.shared.setDefaultApplication(at: app, toOpenURLsWithScheme: "wealthfolio") { error in
           if let error { print("failed: \(error.localizedDescription)") }
           done.signal()
       }
       done.wait()
   }
   print(current())
   ```

   ```bash
   swift /path/to/handler.swift
   swift /path/to/handler.swift "/path/to/wealthfolio/target/debug/bundle/macos/Wealthfolio (Development).app"
   ```

4. Check the switch with a made-up address, then look for the log line:

   ```bash
   LOG="$HOME/Library/Logs/com.teymz.wealthfolio.dev/Wealthfolio (Development).log"
   before=$(grep -c "Deep link received" "$LOG")
   open "wealthfolio://addon/enable-banking-connect/callback?state=probe"
   sleep 3
   after=$(grep -c "Deep link received" "$LOG")
   echo "$before -> $after"
   ```

   A higher second number means the dev bundle got it. The same number means it did not: do not start a sign-in.

5. Connect with a Sandbox application. The bank return then comes back on its own. It needs `tilisy-sandbox.enablebanking.com` approved: tick it when you install the addon, because installing from a zip leaves every host unticked ([Sandbox](enable-banking.md#6-optional-try-the-sandbox)).

6. **Always point the scheme back to the installed app**, otherwise real bank returns land in the dev build, then check the answer:

   ```bash
   swift /path/to/handler.swift "<the app noted in step 3>"
   ```

   It must print the path you noted in step 3, usually `/Applications/Wealthfolio.app`.

Never run a test sign-in with a real bank already synced in your installed app: with the same Enable Banking application, the new connection may replace its consent. Prefer the Sandbox.

## Testing on Wealthfolio web

The `web-host` mode, where the bank returns to Wealthfolio web's own page, `/addon-callback/enable-banking-connect`, only runs on a real Wealthfolio web server. Enable Banking requires an HTTPS return address, so the server sits behind [Caddy](https://caddyserver.com) on `https://localhost:8443`.

The server is the official [`wealthfolio/wealthfolio`](https://hub.docker.com/r/wealthfolio/wealthfolio) Docker image, at a pinned version. The web redirect flow needs Wealthfolio 3.14 or newer.

The commands use `~/wf-web-test` as the test folder.

1. Install Docker 28 or newer (Docker Desktop on macOS), and Caddy, with `brew install caddy` on macOS.

2. Create the test folder outside any repository and outside `/tmp`, which macOS empties at restart, then its data folder and the server's secret key:

   ```bash
   mkdir -m 700 ~/wf-web-test && mkdir ~/wf-web-test/data && (umask 077; openssl rand -base64 32 > ~/wf-web-test/secret-key)
   ```

   If the folder already exists, keep its `secret-key`: it encrypts the addon's secrets in the test database, and a new key cannot read them. A folder from the earlier procedure, which built the server from a Wealthfolio clone, works with the image and that same key. Its `target` folder can be deleted. If an existing folder has no `data` folder, create it with `mkdir ~/wf-web-test/data`: the server's container does not start without it.

3. Start the server in its own terminal:

   ```bash
   docker run --rm --init --name wf-web-test \
     --user "$(id -u):$(id -g)" \
     -p 127.0.0.1:8088:8088 \
     --mount type=bind,source="$HOME/wf-web-test/data",target=/data \
     --mount type=bind,source="$HOME/wf-web-test/secret-key",target=/run/secrets/wf-key,readonly \
     -e WF_SECRET_KEY_FILE=/run/secrets/wf-key \
     -e WF_AUTH_REQUIRED=false \
     -e WF_CORS_ALLOW_ORIGINS=https://localhost:8443 \
     wealthfolio/wealthfolio:3.14.1
   ```

   The server reads the key from the mounted file, so its value never appears in a command. `--user` runs it as you instead of the image's own user, so that it can read the key and write in `data`. `--init` lets Ctrl+C stop it.

   `WF_AUTH_REQUIRED=false` starts it with no password, which is acceptable only while nothing but your machine can reach it. Inside the container the server listens on every address, so `-p` is what keeps it off your local network. **Never write `-p 8088:8088`**. Do not use Wealthfolio's `compose.yml` for this either: it publishes the port on every interface, so adding `WF_AUTH_REQUIRED=false` to it would expose a Wealthfolio without a password. Docker releases older than 28.0.0 also let machines on the same network segment reach a port published on `127.0.0.1`.

   Other containers running on this machine can reach it too, without going through `-p`, even from another Docker network: run none you do not trust during the test.

4. Save this as `~/wf-web-test/Caddyfile`, with your home folder in the `storage` line:

   ```
   {
   	admin localhost:2019
   	skip_install_trust
   	auto_https disable_redirects
   	storage file_system "/Users/<you>/wf-web-test/caddy/caddy"
   }

   localhost:8443 {
   	bind 127.0.0.1 [::1]
   	reverse_proxy 127.0.0.1:8088
   }
   ```

   Then start Caddy in its own terminal:

   ```bash
   cd ~/wf-web-test && XDG_DATA_HOME=$HOME/wf-web-test/caddy XDG_CONFIG_HOME=$HOME/wf-web-test/caddy-config caddy run --config ~/wf-web-test/Caddyfile
   ```

   **Do not use `caddy reverse-proxy --from localhost:8443` instead.** It listens on every interface and on port 80, which exposes a Wealthfolio without a password to your local network.

5. While Caddy runs, trust its local certificate. It asks for your macOS password and adds "Caddy Local Authority" to the System keychain:

   ```bash
   XDG_DATA_HOME=$HOME/wf-web-test/caddy caddy trust --address localhost:2019
   ```

   Firefox keeps its own certificate store: use Safari or Chrome.

6. In your Sandbox application at Enable Banking, declare `https://localhost:8443/addon-callback/enable-banking-connect`. To test the older address too (the `web-elsewhere` mode), also declare `https://localhost:8443/addons/enable-banking-connect`. Enable Banking accepts `https://localhost`.

7. Open `https://localhost:8443` and go through the first launch with made-up values. Run `task bundle` in this repository, install the zip from Settings → Add-ons and tick the four hosts, as in [Verifying a change in a real Wealthfolio](../AGENTS.md#verifying-a-change-in-a-real-wealthfolio). In the addon's Settings, click **Use this address**, then give the Sandbox credentials. Connect the Mock ASPSP bank, with a test account added before you authorize ([Sandbox](enable-banking.md#6-optional-try-the-sandbox)).

8. On the web, the addon's `logger` lines go to the browser console, not to the server's output.

9. To stop, press Ctrl+C in each terminal. Closing the window is not always enough: Caddy survived it once. `caddy stop` stops it through its admin address, and `docker stop wf-web-test` stops the server.

10. Once you are done testing, remove the certificate from the System keychain. This works with Caddy stopped:

    ```bash
    caddy untrust --cert "$HOME/wf-web-test/caddy/caddy/pki/authorities/local/root.crt"
    ```

    Run `brew uninstall caddy` if you installed Caddy only for this. Once `caddy untrust` has succeeded, and not before, since it needs the certificate in that folder, delete `~/wf-web-test`: it holds the test database and the addon's secrets, including your Enable Banking private key. `docker image rm wealthfolio/wealthfolio:3.14.1` frees the space the image takes. If you no longer need them, remove the `localhost` return addresses from the Sandbox application at Enable Banking.

## Commits

Commits follow [Conventional Commits](https://www.conventionalcommits.org/), and that is enforced: a `commit-msg` hook runs [commitlint](https://commitlint.js.org) as soon as you install the dependencies, and CI lints every pushed commit and the title of every pull request.

```
feat: add a thing          → minor release
fix: correct a thing       → patch release
feat!: change a thing      → major release (or a BREAKING CHANGE: footer)
docs, refactor, perf       → listed in the changelog
chore, ci, test, build     → no release on their own
```

## Releasing

Releases are automated with [release-please](https://github.com/googleapis/release-please). Nothing to run by hand.

1. Commits land on `main`.
2. release-please opens, and keeps up to date, a pull request titled `chore(main): release X.Y.Z`. It holds the new version in `package.json` and `manifest.json` and the new `CHANGELOG.md` section, all computed from the commits since the last release.
3. Merge that pull request when you want to ship. release-please tags `vX.Y.Z` and creates the GitHub release.
4. The same workflow then builds the addon and attaches the zip and a `SHA256SUMS` file to the release.

## Protecting `main`

The `protect-main` ruleset applies to `main`: no deletion, no force push, a linear history, changes only through a pull request merged with **Rebase and merge** (so release-please reads every commit), and the `check` and `conventional commits` jobs must pass. A repository admin can bypass it only when merging a pull request, for an emergency.

A pull request opened with the default Actions token waits for a manual approval before its CI runs. The `release-please` workflow also starts CI on the release branch, so the results show in Actions, but those runs do not count as the PR's required checks. Before merging a release pull request, open it and click **Approve and run workflows**. To skip that step, store a fine-grained personal access token with read and write access to contents and pull requests on this repository as the `RELEASE_PLEASE_TOKEN` secret.
