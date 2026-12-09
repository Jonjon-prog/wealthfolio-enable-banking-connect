# Connecting Enable Banking

This addon reads your accounts through [Enable Banking](https://enablebanking.com), a PSD2 open-banking provider. You register **your own application** with them, which gives you a private key the addon uses to sign its requests. Nothing goes through a server of mine: the key stays in your Wealthfolio.

This guide takes you from nothing to a first synced bank.

- [1. Create an Enable Banking account](#1-create-an-enable-banking-account)
- [2. Register an application](#2-register-an-application)
- [3. Check the private key](#3-check-the-private-key)
- [4. Whitelist the redirect URL](#4-whitelist-the-redirect-url)
- [5. Give the credentials to the addon](#5-give-the-credentials-to-the-addon)
- [6. Connect a bank](#6-connect-a-bank)
- [7. Sandbox or real banks](#7-sandbox-or-real-banks)
- [Renewing a consent](#renewing-a-consent)
- [Troubleshooting](#troubleshooting)

## 1. Create an Enable Banking account

Go to the [sign-in page](https://enablebanking.com/sign-in), enter your email and follow the one-time link they send you. A new account is created automatically the first time. You land in the **Control Panel**, where you manage applications.

## 2. Register an application

In the Control Panel, open **API applications** and fill in **Add a new application**:

- **Environment**: keep **Sandbox** for now. It gives you fake banks so you can try everything without touching a real account. See [step 7](#7-sandbox-or-real-banks) for real banks.
- **Private key**: keep the default option, where your web browser generates the key.
- **Application name**: shown to you at your bank when you authorise access, so pick something you will recognise, such as `My Wealthfolio`.
- **Redirect URLs**: the page your bank sends you back to. See [step 4](#4-whitelist-the-redirect-url).

Press **Register**. Your browser saves a file named after the application id, for example `aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.pem`. **That file is the only copy of the private key**: Enable Banking does not keep it. Store it somewhere safe, and note the application id (the file name without `.pem`).

## 3. Check the private key

Nothing to convert. The addon accepts the key as a **`.pem` file or as pasted text**, in either format:

| First line                        | What happens                        |
| --------------------------------- | ----------------------------------- |
| `-----BEGIN PRIVATE KEY-----`     | Used as is.                         |
| `-----BEGIN RSA PRIVATE KEY-----` | Converted for you when you save it. |

Two things it will refuse, with a message that says why: a **certificate** (`BEGIN CERTIFICATE`), which is not the private key, and a key **encrypted with a passphrase**.

## 4. Whitelist the redirect URL

After you authorise access, your bank sends your browser back to a URL you whitelisted. For this addon it is the addon's own page on your Wealthfolio:

```
https://<your-wealthfolio-host>/addons/enable-banking-connect
```

Enable Banking requires **HTTPS**, so your Wealthfolio needs a real TLS hostname. The redirect is handled by the addon page itself, which reads the `code` and `state` from the URL, so it works for a self-hosted Wealthfolio served over HTTPS.

### Desktop app

The desktop app has no HTTPS address for the bank to return to. Whitelist instead an HTTPS page you control, for example `https://example.com/wf-callback`, and enter that URL as the addon's redirect URL.

How you come back from the bank depends on your Wealthfolio:

- **Automatic return**, on a desktop app whose addon API offers sign-in redirects. After you confirm in Wealthfolio's dialog, which says the result comes back to this extension, your bank opens in your browser. Once you authorise, your page forwards its query string unchanged to `wealthfolio://addon/enable-banking-connect/callback`, exactly, with no trailing slash. `enable-banking-connect` is the `id` in the addon's `manifest.json`. Wealthfolio checks the `state` and hands the answer to the addon, which finishes the connection.
- **Copy and paste**, on any other version, or when your page only shows the address it was opened with. Your bank opens in your browser if Wealthfolio can open it, otherwise copy the link the addon shows. After you authorise, copy the full address of your page and paste it into the addon, which checks the `state` and finishes the connection.

The link and the paste field stay on screen in both cases, so you can always fall back to copy and paste, for example after declining the dialog or after the 10 minutes Wealthfolio waits for an automatic return.

Keep that page static: no analytics or third-party scripts, and a `no-referrer` policy, because its address carries the one-time authorisation code. The code is useless without your private key, but it has no reason to leave the page.

You can edit the whitelisted URLs of an application in the Control Panel at any time.

## 5. Give the credentials to the addon

Open **Bank Sync → Settings** in Wealthfolio and fill in the credentials card:

![The settings screen with the credentials form](img/settings.png)

| Field          | Value                                                                                     |
| -------------- | ----------------------------------------------------------------------------------------- |
| Application ID | The id from step 2                                                                        |
| Private key    | Choose the `.pem` file, or paste its whole content, including the `BEGIN` and `END` lines |
| Redirect URL   | The URL from step 4, exactly as whitelisted                                               |

Choosing the file also fills the application id, because Enable Banking names the file after it. The form tells you whether the key is valid before you save. Press **Save credentials**. The key goes into Wealthfolio's secrets vault and is never shown again, which is why the form is empty afterwards and the title only gains a ✓.

## 6. Connect a bank

Open **Bank Sync → Add a bank**:

![Choosing a bank](img/add-bank.png)

1. Pick the country and press **List banks**, then search by name. The list is whatever your Enable Banking environment offers.
2. Pick your bank. Confirm in Wealthfolio's dialog, and your bank's own authorisation page opens in your browser. If it does not, copy the link the addon shows into your browser.
3. Log in and approve access, as you would for any open-banking app. You are sent back to the addon page. On the desktop app, see [Desktop app](#desktop-app) for how you come back.
4. The addon lists the accounts your bank shared. For each one, **link it to a Wealthfolio account**, or create a new cash account.
5. If you created accounts, turn on **Spending** for them in Wealthfolio under Settings → Suivi des dépenses, otherwise their activities show under Investments. The addon warns you when an account is not tracked.

The first sync starts when you press **Sync** on an account, or on the next automatic sync. See the [usage guide](usage.md#how-transactions-are-imported) for what gets imported.

## 7. Sandbox or real banks

A **Sandbox** application only talks to Enable Banking's fake banks. It is the right place to check that your key, redirect URL and the whole flow work.

To link your own real accounts, you need an application in the **Production** environment. Enable Banking offers a restricted production mode meant for connecting your own accounts for personal use, without a commercial contract. Their [quick start](https://enablebanking.com/docs/api/quick-start) and [FAQ](https://enablebanking.com/docs/faq) describe how to request it. Registering a production application can ask for a description, a data-protection contact email and privacy and terms URLs, as their API reference lists.

Once you have a production application, repeat steps 2 to 5 with its id, key and redirect URL.

## Renewing a consent

Open banking consents expire. The addon asks each bank for the longest consent it allows, never more than 90 days, and shows the countdown on the overview. Before it ends, open **Manage bank → Renew consent** and authorise again. The new session replaces the old one and **keeps** your account links, import dates and bank color. A consent that ends does not delete anything already imported.

## Troubleshooting

| What you see                                              | What it means                                                                                                         |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `This is a certificate, not the private key`              | You picked the wrong file. Use the `.pem` downloaded when you registered the application.                             |
| `This key is encrypted with a passphrase`                 | Remove the passphrase from the key first, then use it here.                                                           |
| `Enable Banking credentials are not configured`           | Application id or key is missing. Save them in Settings.                                                              |
| `... failed (401)`                                        | The id and the key do not match, or the key was regenerated. Use the id that matches the `.pem` file name.            |
| The bank page says the redirect URL is not allowed        | The redirect URL in the addon is not exactly one of the whitelisted URLs, including the scheme and the trailing path. |
| `Unknown authorisation state; start the connection again` | You came back from the bank in another browser or after clearing the addon's storage. Start **Add a bank** again.     |
| Your bank is not in the list                              | It is not available in the chosen environment or country. Sandbox only lists test banks.                              |
| `Bank consent for ... expired`                            | Renew it from **Manage bank**.                                                                                        |
| Network error on the first call                           | Approve the hosts `api.enablebanking.com` and `tilisy.enablebanking.com` in the install dialog.                       |

If you hit something else, open an issue with the error text and no credentials.
