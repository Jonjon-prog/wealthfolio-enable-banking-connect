# Connecting Enable Banking

This addon reads your accounts through [Enable Banking](https://enablebanking.com), a PSD2 open-banking provider. You register **your own application** with them, which gives you a private key the addon uses to sign its requests. Nothing goes through a server of mine: the key stays in your Wealthfolio.

This guide takes you from nothing to a first synced bank, with your real accounts. It uses Enable Banking's **restricted production mode**, meant for evaluation and individual non-commercial use. A production application starts **Inactive** and only becomes usable once you link your own accounts to it (step 3). Skipping that step is the usual reason for a bank that returns no account.

- [1. Choose your return address](#1-choose-your-return-address)
- [2. Create a production application](#2-create-a-production-application)
- [3. Activate the application](#3-activate-the-application)
- [4. Give the credentials to the addon](#4-give-the-credentials-to-the-addon)
- [5. Connect a bank](#5-connect-a-bank)
- [6. Optional: try the Sandbox](#6-optional-try-the-sandbox)
- [Renewing a consent](#renewing-a-consent)
- [Troubleshooting](#troubleshooting)
- [Sources](#sources)

## 1. Choose your return address

After you authorize access, your bank sends your browser back to a **redirect URL** that you declare on your Enable Banking application. Decide on it first, because the application form asks for it.

| You run Wealthfolio…            | Your return address                                                           |
| ------------------------------- | ----------------------------------------------------------------------------- |
| in a browser, served over HTTPS | `https://<your-wealthfolio-host>/addon-callback/enable-banking-connect`       |
| as the desktop app              | a small page you host yourself, for example `https://example.com/wf-callback` |

**In a browser**, Wealthfolio has its own return page, `/addon-callback/enable-banking-connect`: it hands the bank's answer to the tab where you started, which finishes the connection, so keep that tab open and come back within 10 minutes. If that page says Wealthfolio could not confirm the sign-in, start the connection again: the addon offers no paste field there, since that page keeps nothing to paste. If you used the addon on Wealthfolio 3.13, its Settings may still hold the addon page, `/addons/enable-banking-connect`: the addon then opens your bank in a new tab instead, and the connection finishes when the bank returns there. To change to the return page, declare it on your Enable Banking application, which accepts several redirect URLs, then press **Use this address** in Settings. Your Wealthfolio needs a real TLS hostname.

**On the desktop app** there is no address for the bank to return to, so you host a tiny static page. What it must do is described in [The return page (desktop app)](../README.md#the-return-page-desktop-app), and [`return-page.html`](return-page.html) is a ready-made one.

### Desktop app

You come back from the bank in one of two ways:

- **Automatic return**, on the desktop app. After you confirm in Wealthfolio's dialog, which says the result comes back to this extension, your bank opens in your browser. Once you authorize, your page forwards its query string unchanged to `wealthfolio://addon/enable-banking-connect/callback`, exactly, with no trailing slash. `enable-banking-connect` is the `id` in the addon's `manifest.json`. Wealthfolio checks the `state` and hands the answer to the addon, which finishes the connection.
- **Copy and paste**, on the mobile app, or when your page only shows the address it was opened with. Your bank opens in your browser if Wealthfolio can open it, otherwise copy the link the addon shows. After you authorize, copy the full address of your page and paste it into the addon, which checks the `state` and finishes the connection.

The link and the paste field stay on the page in both cases, under **The return doesn't happen on its own?**, so you can always fall back to copy and paste, for example after declining the dialog or after the 10 minutes Wealthfolio waits for an automatic return.

If the bank refuses, the sign-in is over and nothing is connected. The addon says why in your language, and whether to try again now or later; the bank's own words stay under **What the bank answered** and in the sync history. **Try again** starts a new sign-in with the same bank.

Keep that page static: no analytics or third-party scripts, and a `no-referrer` policy, because its address carries the one-time authorization code. The code is useless without your private key, but it has no reason to leave the page.

You can change the redirect URLs of an application in the Control Panel later.

## 2. Create a production application

Sign in at [enablebanking.com/sign-in](https://enablebanking.com/sign-in): enter your email and follow the one-time link they send you. A new account is created the first time. Then open **API applications** in the Control Panel and fill in the form to register a new application.

| Field                             | What to enter                                                                                                                 |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Environment                       | **Production**.                                                                                                               |
| Private key                       | Choose **Generate in the browser** and export the private key. The key is saved on your machine and not transmitted.          |
| Application name                  | Shown to you at your bank when you authorize access. Pick something you will recognize, such as `Wealthfolio`.                |
| Allowed redirect URLs             | The address from [step 1](#1-choose-your-return-address), exactly as the addon will use it. One URL per line.                 |
| Description                       | Shown to end users during consent. One sentence is enough, for example `Personal import of my transactions into Wealthfolio.` |
| Email for data protection matters | Your own email address.                                                                                                       |
| Privacy URL                       | A full `https://` URL, for example a page you host that says the data stays on your own Wealthfolio.                          |
| Terms URL                         | A full `https://` URL, for example a short page you host.                                                                     |

The addon's setup guide gives these values, ready to copy. In a browser served over HTTPS, your return address is already filled in.

![Step 1 of the setup guide on the desktop app: each field of the form with its value and a Copy button, and the three steps of the return page](img/guide-application.png)

_Step 1 of the setup guide, on the desktop app: the values to copy, and the return page to host._

Enable Banking says it does not check the privacy and terms links or the email for an application activated in restricted mode. On a Production application the form does not mark them optional, unlike on a Sandbox one, so give real values.

If you choose **Generate outside the browser** instead, you create the key yourself and paste its public certificate. The addon then needs the private key file, not the certificate, and the application id is on the application's page in the Control Panel.

Press **Register**. With a key generated in the browser, your browser saves a file named after the application id, for example `aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.pem`. **That file is the only copy of the private key.** Store it somewhere safe, and note the application id: it is the file name without `.pem`.

The application now shows as **Inactive**. It cannot return any account yet. Once activated, its page shows the id with an **active** status, the environment **Production**, the service **Account Information Restricted**, and a **Linked accounts** list.

## 3. Activate the application

In the Control Panel, open your new application and press **Activate by linking accounts**. Enable Banking sends you through its authorization page to your bank's, where you approve the accounts you want to use. When you confirm an account link, the application becomes **Active** in restricted mode.

Two things to know:

- **Link every account you want to import.** In restricted mode the API only returns the accounts you linked here. An account you leave out will not show up in the addon. Link them all at activation. You can link another one later from your application's **Linked accounts**, by choosing a country, a bank and a usage type (**Personal** or **Business**), and you can unlink an account there too. Then, in the addon, click **Renew** on the consent line of that bank and approve all its accounts, the new one included: an account left out of the new session loses its link.
- **You will authorize your bank a second time, from the addon, and that is normal.** Activation does not grant the addon any access: Enable Banking states that access must still be authorized through the API, even with the same account. You do that in [step 5](#5-connect-a-bank).

The application stays in restricted mode until an agreement is signed with Enable Banking, which this addon does not need.

## 4. Give the credentials to the addon

The first time, **Enable Banking Connect** opens on a setup guide. It gives you the values for the form of [step 2](#2-create-a-production-application), takes the return address, then the key, and shows what is left to fix on the application. It then connects your bank and links its accounts, as [step 5](#5-connect-a-bank) tells, and ends with the first sync. **Skip for now** leaves it until the addon is loaded again, and it no longer opens once a linked account has synced.

Without the guide, open **Enable Banking Connect → Settings** in Wealthfolio. The credentials and the return address have a card each, saved with its own button:

![Settings, with the credentials and the return address side by side](img/settings.png)

_Settings, once Enable Banking has confirmed everything._

**Enable Banking credentials.** Drop the `.pem` file, or click to choose it. Enable Banking names the file after the application id, so the file fills the **Application ID** too; type it yourself if the file was renamed. **Paste the text** takes the content of the file instead, including the `BEGIN` and `END` lines, and the id is then yours to type. An id you typed stays when you add a file named after another one: the card says that the two do not go together, and **Use this ID** takes the one of the file.

Press **Check and save**. The addon first asks Enable Banking which application the id and key open, and saves them only if it answers: a refused pair changes nothing that was saved, and the card says why. If they open another application than the saved one, the card names both and asks first: **Change application**, or keep the saved one. The banks already connected may then have to be reconnected, as their consents were given to the application saved before.

Once saved, the card shows the application, its environment, its id, whether it is active and when Enable Banking last accepted it. **Check again** asks once more. The key goes into Wealthfolio's secrets vault and is never shown again: the card only says that one is saved, and **Replace** takes a new file. When Enable Banking refuses the saved credentials, in this check or in a sync, the card says since when, until it accepts them again. Credentials saved by an older version show "Not checked yet" until you press **Check now**.

**Several devices.** If you pair devices in Wealthfolio, save the key on one of them only, and sync there. Wealthfolio copies the addon's settings and bank list to the others, but not the key, so they say that the credentials are missing, which is expected. The transactions reach them through Wealthfolio's own device sync. With the key on two devices, a sync run offline on one can undo a bank you added or renewed on the other.

**Uninstalling.** First remove each bank in the addon, so that its consent is closed, then uninstall the addon. Wealthfolio deletes the addon's settings and bank list, but keeps the saved key in its secrets vault. To make that key useless, remove the application in the Enable Banking Control Panel, from the menu with three dots.

**Return address.** It is the address from [step 1](#1-choose-your-return-address), exactly as declared on the application, and **How it works** in the card sums up what to do with it:

- **In a browser**, the card shows the address Wealthfolio provides, which cannot be changed. **Copy** it for the application form, and **Use this address** saves it. If another address is saved, the card says so: the connection still works, your bank opens in a new tab and returns to the address you saved. **Enter another address** is there for a page of your own.
- **On the desktop app**, type the `https://` address of your return page, then **Save address**. **How it works** copies the code of that page, already set to forward the answer to the addon.

The addon only saves a full `https://` address, kept as you typed it, trailing slash included, since Enable Banking compares it character by character. Until one is saved, the addon asks for it before you can add a bank.

If the saved address was not among the redirect URLs declared on the application at the last check, the card says so and lists the ones that were: the bank would refuse to send you back. Declare the address on the application at Enable Banking, then press **Check again**, or save an address the application already declares. **Save address** only saves it in the addon: it neither declares it at Enable Banking nor checks the application again.

The addon accepts the key as a **`.pem` file or as pasted text**, in either format:

| First line                        | What happens                        |
| --------------------------------- | ----------------------------------- |
| `-----BEGIN PRIVATE KEY-----`     | Used as is.                         |
| `-----BEGIN RSA PRIVATE KEY-----` | Converted for you when you save it. |

Two things it will refuse, with a message that says why: a **certificate** (`BEGIN CERTIFICATE`), which is not the private key, and a key **encrypted with a passphrase**.

## 5. Connect a bank

The setup guide leads there after the key. Later, open **Enable Banking Connect → Add a bank**:

![Choosing a bank: the country, the search, the list of banks and the button that opens the one chosen](img/add-bank.png)

_A bank you already connected says so._

1. Pick the country, then search your bank by name.
2. Pick the bank whose accounts you linked in step 3 and press the button that opens it, such as **Open Example Bank**. Confirm in Wealthfolio's dialog, and your bank's own authorization page opens in your browser.
3. Log in and approve access again. You are sent back to the addon page. If your bank's page did not open, press **Reopen the bank page**. The link to copy and the field for the address you came back to are under **The return doesn't happen on its own?**: click it if they do not show. With Wealthfolio's own return page there is no field, as [step 1](#1-choose-your-return-address) explains. On the desktop app, see [Desktop app](#desktop-app).

   ![Waiting for the bank: buttons to reopen its page or cancel, then the link to copy and the field where the address is pasted](img/sign-in-wait.png)

   _While the bank answers: the link to copy, and the field for the address you came back to._

4. The addon lists the accounts your bank shared. Choose where each one goes, and what to import.

   ![Three accounts found: one linked to a Wealthfolio account with Starting from a date, one with Create a Wealthfolio account and Full history, one with Don't import](img/link-accounts.png)

   _One account imported from a date, one created with its full history, one set to **Don't import**._

5. In Wealthfolio's **Settings → Spending tracker**, check that Spending tracks these accounts, otherwise their activities show under Investments. The addon warns you when a cash or credit card account is not tracked.

If the list of accounts is empty, see [Troubleshooting](#troubleshooting).

The first sync starts once the accounts are linked: one button does both, such as **Link 2 accounts and sync**. In the setup guide it is **Link 2 accounts and continue**, and the last step has **Start the first sync**. See the [usage guide](usage.md#how-transactions-are-imported) for what gets imported.

## 6. Optional: try the Sandbox

A **Sandbox** application only talks to Enable Banking's fake banks. Use it to check that your key, return address and the whole flow work, without any real account.

Register it like in [step 2](#2-create-a-production-application), but choose **Sandbox**. The form then only asks for an application name and the redirect URLs. Use another application id and key in the addon, and switch back to your production application when you are done. Link Sandbox accounts only to a separate test account in Wealthfolio, and remove the Sandbox connection before you switch back. A sync imports fake transactions into any account it is linked to, and switching back does not remove them. Do not connect in the Sandbox a bank you already connected for real: the addon matches connections by bank name and country, not by environment, so the Sandbox connection would replace the real one, and removing it would delete the real one too. Test credentials for the fake banks are on Enable Banking's [Sandbox page](https://enablebanking.com/docs/api/sandbox/).

The fake banks sign you in on `tilisy-sandbox.enablebanking.com`: approve that host when you install the addon, or later in Wealthfolio's Settings → Add-ons, on the card of Enable Banking Connect, under View permissions. Only a Sandbox application needs it: leave it unticked with a production application. Then the Sandbox works as production does, and you come back the same way.

With Mock ASPSP, add at least one fictional account with **Add** before you confirm, otherwise the return carries `error=invalid_request`. Never type anything real into that form: what you enter stays at Enable Banking.

## Renewing a consent

Open banking consents expire, and the overview counts them down for every bank. Before one ends, click **Renew** on its consent line: the addon opens a page named after the bank and waits while you authorize again, then comes back to the overview. The new session replaces the old one and **keeps** your account links, import dates and bank color. A consent that ends does not delete anything already imported.

![The overview with a consent that ends in 10 days: its line is highlighted, with a Renew button](img/consent-ending.png)

_A consent about to end: **Renew** is on its line._

If Wealthfolio closes before the bank answers, the overview tells the sign-in still waiting for a day: paste there the address the bank returned to, reopen the bank, or give it up.

When you add a bank, the addon asks for the longest consent the bank allows, often 180 days. The maximum is set by each bank and Enable Banking refuses a date past it, so the addon asks for an hour less, in case your computer's clock is ahead. A renewal reads the bank's maximum from Enable Banking's bank list first, so it asks for the same length as a new bank does. If that list cannot be read, or does not give a maximum for the bank, the addon asks for 90 days, so for a bank that allows less, check the date the overview shows. Enable Banking's sign-in page opens in Wealthfolio's language when it is translated into it (English, French, German, Italian or Spanish); otherwise it chooses the language itself.

### A consent that could not be closed

When you remove or renew a bank, the addon closes the consent it no longer uses. If Enable Banking cannot be reached, or refuses, that consent stays open until its end date, though the addon imports nothing with it. The overview then shows it above your banks, with its end date. The addon tries to close it again once each time it loads, and you can click **Retry** at any time. **Ignore** makes the addon forget it, for example once you revoked it from your bank: it no longer shows, and stays open until its end date if you did not revoke it.

If the overview says that Enable Banking does not know the consent, it was probably opened with another application than the one saved in Settings. Revoke it from your bank, or save that other application again and click **Retry**. The addon does not try such a consent on its own.

## Troubleshooting

When a sync fails, the overview names the accounts and the cause, with a button when something can fix it. What Enable Banking answered is under **Details**.

![The overview after a failed sync: an alert names the two accounts and the cause, with a Retry button, and their lines are in red](img/sync-failed.png)

_When a sync fails: which accounts, why, and what to do next._

| What you see                                                                                                 | What it means                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `This is a certificate, not the private key`                                                                 | You picked the wrong file. Use the `.pem` downloaded when you registered the application.                                                                                                                                                                                                                                                                                                                                                                                |
| `This key is encrypted with a passphrase`                                                                    | Remove the passphrase from the key first, then use it here.                                                                                                                                                                                                                                                                                                                                                                                                              |
| Enable Banking credentials missing                                                                           | Application id or key is missing. Save them in Settings.                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `error 401`, or Enable Banking refused the application ID and key                                            | The id and the key do not match, for example a production id with a Sandbox key or the reverse, or the key was regenerated. Use the id that matches the `.pem` file name. Settings checks the pair when you save it, and **Check again** checks the saved one.                                                                                                                                                                                                           |
| `Application does not exist`, or Enable Banking does not know the application ID                             | The id is not one Enable Banking knows, usually because a character is missing or left over. Use the id that matches the `.pem` file name.                                                                                                                                                                                                                                                                                                                               |
| Enable Banking could not be reached, or Wealthfolio refused the request                                      | Check your connection, then check that `api.enablebanking.com` is ticked for the addon in Wealthfolio's Settings → Add-ons → Enable Banking Connect → View permissions. Wealthfolio does not tell the addon which host it refused, on the web or on desktop. If the host is ticked, the addon's warning in the console (`got no answer`) shows Wealthfolio's own text.                                                                                                   |
| The bank returns no account                                                                                  | The application is not activated, or the account is not linked to it in the Control Panel. In restricted mode the API only returns linked accounts. Link every account you need, as in [step 3](#3-activate-the-application).                                                                                                                                                                                                                                            |
| The bank sent no account that can be read                                                                    | Enable Banking knows the accounts but cannot read any of them, as when they are blocked or closed. Check them with your bank. Linking them again in the Control Panel does not help.                                                                                                                                                                                                                                                                                     |
| The bank page says the redirect URL is not allowed                                                           | The redirect URL in the addon is not exactly one of the URLs declared on the application, including the scheme and the trailing path.                                                                                                                                                                                                                                                                                                                                    |
| The sign-in says the bank did not give authorization (`invalid_request` under **What the bank answered**)    | In Sandbox, Mock ASPSP answers this when no test account was added before you authorize: add one, then open your bank again. In production, try again later, and if it persists, open an issue with the text under **What the bank answered**.                                                                                                                                                                                                                           |
| `Unknown authorization state; start the connection again`                                                    | You came back from the bank in another browser or after clearing the addon's storage. Start **Add a bank** again.                                                                                                                                                                                                                                                                                                                                                        |
| `This sign-in was given up or its bank was removed, so nothing was connected`                                | You gave up this sign-in, or removed its bank, often in another tab. To connect the bank, start **Add a bank** again.                                                                                                                                                                                                                                                                                                                                                    |
| Your bank is not in the list                                                                                 | It is not available in the chosen environment or country. Sandbox only lists test banks.                                                                                                                                                                                                                                                                                                                                                                                 |
| `Bank consent for ... expired`                                                                               | Click **Renew** on its consent line.                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `The bank did not answer Enable Banking, or refused the request` (`error 400, Error interacting with ASPSP`) | The bank was unavailable, or it no longer honors the consent, as may happen when another connection to the same bank replaced it. Try again later; if it keeps failing, click **Renew** on its consent line.                                                                                                                                                                                                                                                             |
| `The consent for this bank has expired, was revoked or no longer exists`                                     | Click **Renew** on its consent line.                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Network error on the first call                                                                              | Tick the hosts in the install dialog, or later in Wealthfolio's Settings → Add-ons → Enable Banking Connect → View permissions: `api.enablebanking.com` for the API, `tilisy.enablebanking.com` for your bank's page (`tilisy-sandbox.enablebanking.com` with a Sandbox application) and `enablebanking.com` for the Control Panel button. Installing a new zip asks for them again, unticked. When Wealthfolio refuses a host, the addon names it and where to tick it. |

If you hit something else, open an issue with the error text and no credentials.

## Sources

What this guide says about Enable Banking comes from their documentation:

- [Whitelisting own accounts for restricted API usage in production](https://enablebanking.com/docs/api/linked-accounts/): the Inactive and Active states, **Activate by linking accounts**, and the extra authorization through the API.
- [Control Panel](https://enablebanking.com/docs/api/control-panel/): the application form, the key generated in the browser and the restricted mode.
- [Quick start](https://enablebanking.com/docs/api/quick-start): the application name, redirect URLs and the `.pem` file named after the application id.
- [FAQ](https://enablebanking.com/docs/faq): the empty account list in restricted mode, the checks on the privacy and terms links, and the consent validity, which depends on the bank.

Enable Banking may change its portal. If a field differs from this guide, follow their documentation.
