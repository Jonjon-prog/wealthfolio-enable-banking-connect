# AGENTS.md

Guidance for coding agents (Claude Code, CodeRabbit) when working in this repository.

## What this is

A [Wealthfolio](https://wealthfolio.app) addon (TypeScript, React 19, Vite library build) that imports bank transactions from any bank supported by Enable Banking as cash activities. It runs inside Wealthfolio, not as a standalone app: all I/O goes through the host's addon API (`ctx.api.*`).

It only fetches and imports. Matching transfers and categorizing are deliberately left to Wealthfolio and the user's own tooling, so do not add rules, classification or AI features here.

## Build & development commands

```bash
task check            # typecheck + lint + format check + tests with coverage + build (what CI runs)
task test             # vitest
task test:coverage    # coverage thresholds on src/lib
task lint             # eslint
task format           # prettier --write
task bundle           # build + zip into dist/, installable from Settings → Extensions
task demo             # the real UI against fictional data, http://localhost:5199

pnpm vitest run src/lib/bank.test.ts   # one file
```

## Layout

```
src/lib/        pure logic, no React, no host API — everything with tests lives here
src/hooks/      useBankSync: the only place that talks to ctx.api and holds state
src/pages/      one view per screen (overview, add bank, entries, settings)
src/components/ dialogs and UI primitives
src/i18n/       en.ts, the source bundle of every displayed string; one bundle per Wealthfolio language (fr.ts…); format.ts, the shared interpolation
src/styles.ts   one scoped stylesheet for layout, injected by BankSyncApp; colors come from the host theme
demo/           harness that renders BankSyncApp against a mocked AddonContext
```

## Conventions

- **Test first.** Write the failing test in `src/lib`, watch it fail, then implement. UI components are thin; push logic into `src/lib`. Behavior a component owns, such as a dialog's focus and closing rules, is tested with React Testing Library in a `*.test.tsx` file under jsdom (`src/components/dialogs.test.tsx`).
- Conventional commits (`feat:`, `fix:`, `docs:`, `refactor:`, `chore:`, ...), enforced by a commitlint hook and by CI. `feat` and `fix` decide the next version, so write them for the user, not for yourself.
- No narrating comments. Comment only a non-obvious reason, such as an API constraint.
- `src/lib/**` must stay free of `react` and of `@wealthfolio/addon-sdk` runtime imports (type imports are fine).
- **Texts.** Every string the addon shows comes from the `en` bundle (`src/i18n/en.ts`) through a literal key: no key built at run time. Components and pages call `t` from `useI18n()` (`src/i18n`). `src/lib` and the hooks return a `Message` built by `msg('key', params)` (`src/lib/message.ts`), and the component shows it with `text()` from `useI18n()`. A raw string `Wording` is only for bank, API and host messages, shown as they come, and for log entries stored before messages. `formatEnglish()` is for `logger.warn` and `Error.message` (and the log's English fields below), never for the screen. The bundle is the source and stays complete, in American English; plurals use `_one`/`_other` with `count`, never a hand-made `s`, and a sentence is one key, not pieces glued together. `src/i18n/en.test.ts` checks the `t('…')` and `msg('…')` keys both ways.
- **Languages.** Every Wealthfolio language has its bundle (`src/i18n/<code>.ts`, registered in `index.ts` under the exact host code, `zh-Hant` included), so nothing falls back to English. A change that adds or rewords a key does it in all 11 languages in the same PR: `src/i18n/bundles.test.ts` fails otherwise, and checks the placeholders and each language's plural forms (`Intl.PluralRules`: `_many` in French, six forms in Arabic, `_other` only in Japanese, Korean and Chinese). Use the words Wealthfolio uses in that language (`apps/frontend/src/i18n/locales/<code>/`); keep Enable Banking, Wealthfolio, bank names and texts from the bank, the API or the host as they are. Jory reviews French; for the others, say in the PR which choices are uncertain. Layout follows the writing direction: logical properties (`marginInlineStart`, `textAlign: 'end'`, `inset-inline-start`), never left or right; inserted values are isolated in Arabic by `useI18n` (`bidi.ts`).
- **Errors and log.** A non-2xx Enable Banking answer throws an `ApiError` (`src/lib/client.ts`) with `status`, `method`, `path` and `apiMessage` as separate fields: read those, not the rendered text. An error the addon words itself is an `AddonError` holding a `Message`; `wordingOf()` picks what to show. A log entry (`src/lib/log.ts`) keeps `title` and `detail` in English, so older versions can still read it, and the translatable message in `wording`; show it with `logWording()`.
- **Formats.** Numbers, amounts and dates follow the user's Wealthfolio settings, from the `FormattingProvider` the host wraps the addon in: `useAmountFormatting` and `useNumberFormatting` of `@wealthfolio/ui` in components, never `toLocaleString`, `toFixed` or a hand-made currency sign. A date or a relative time in a `Message` is a typed value (`calendarDate()`, `span()` in `src/lib/formatting.ts`), formatted by `text()`: a calendar date in the user's region without going through midnight UTC, a relative time in the interface language. `formatEnglish()` keeps the ISO date, so the log stays readable by older versions. A relative time is never stored, as it goes stale: `isKnown()` refuses it and `appendLog` keeps only its English text. Dates sent to the API or stored stay ISO.
- **Dialogs.** Use `HostDialog` (`src/components/ui.tsx`), built on the `Dialog` of `@wealthfolio/ui`, with a `DialogTitle`, hidden with `sr-only` when the design shows none. A click outside never closes it; set `keep` while the user has something to lose, and Escape is ignored too. Its dismissal buttons (Cancel, Save, Close) and the close cross always close it; other buttons, such as one asking for a confirmation, do not. Keep a draft in the dialog component itself, not in a child of `DialogContent`: the host dialog becomes a bottom sheet under 768 px wide and remounts its content when the window crosses that width. Do not restyle its background or border.
- **Colors.** No literal color in `src/styles.ts`, `src/components/` or `src/pages/`: only Wealthfolio's theme variables (`--background`, `--card`, `--muted-foreground`, `--border`, `--primary`…), which follow light, dark and the user's theme. Statuses use `--success`, `--warning` and `--destructive` (and their `-subtle` forms), never `--gain` or `--loss`: those swap with the user's gain colors, and an error would turn green. Bank colors in `src/lib/bank.ts` are user data and the one exception. `src/theme.test.ts` checks both rules.

## Things that are easy to get wrong

- **Activity types.** A credit is `DEPOSIT` and a debit is `WITHDRAWAL`, on a **cash** account. `CREDIT` shows as "Neutre" in Spending and `DEPOSIT` is hidden on credit-card accounts. Verified on Wealthfolio 3.13.
- **Spending tracking.** New accounts start untracked in Wealthfolio's Settings → Spending tracker; the addon cannot switch that on, it can only warn (`spending.getContext`).
- **Network.** The broker allows HTTPS to hosts declared in `manifest.json` and approved at install, blocks private addresses, forbids an `Authorization` header and injects a bearer from a secret. That is why the JWT is signed in the addon, stored with `secrets.set` and passed as `auth.secretKey`.
- **Credentials check.** Settings never writes `eb-app-id` or `eb-private-key` before `GET /application` answers for them (`checkCredentials`, then `storeCredentials`, in `src/lib/credentials.ts`). The check signs a short-lived token into its own secret, `eb-jwt-check`, so a sync running meanwhile keeps `eb-jwt`. The manifest does not grant `secrets.delete`, so that secret is blanked after each check: the host refuses an empty secret as a bearer, and the keychains of macOS and Windows and the web server's store all accept an empty value. What the check learns (name, environment, declared redirect URLs, day) is kept in storage under `eb-application`, nothing secret, and shown only for the id it was checked with. The id may be shown; the key is never read back for display. `useBankSync` runs these operations one at a time, since they share that secret and the vault and the hook outlives Settings, and a check of the saved credentials reads the id when it runs. `storeCredentials` and `ensureToken` share one lock (`withCredentialsLock`, `src/lib/token.ts`), since Settings and the background sync run in the same addon module: a token refresh never reads the credentials halfway through a replacement. `eb-jwt-exp` is dropped once the secrets are written; if that or a write fails, the previous id and key are put back and their cached token stays valid. A failed summary write does not undo a save. A confirmation before replacing another application belongs between the two calls, in `saveCredentials`.
- **Dedup id.** `sourceRecordId` is the bank's `entry_reference`, else `transaction_id`, else a deterministic hash with an occurrence counter. The host stores it as `addon:enable-banking-connect:<id>` and computes its idempotency key from that, so it only matches ids within one addon id. The importer and the Entries view share `resolveEntry` so they always agree.
- **Addon id.** `enable-banking-connect` lives in `manifest.json` and in `src/lib/addon-id.ts`, and the return page template (`docs/return-page.html`) carries it in its callback address; `src/release.test.ts` checks all three match. Up to 1.x it was `enable-banking-sync`, shared with two other addons. `legacyRefs` (`src/lib/entries.ts`) reads the references stored under that id, in this addon's format and in the other one's (`ref:<entry_reference>|…`), and `syncConnection` skips them so a migration does not import everything twice. Changing the id again means a new migration for every user.
- **Bank fields.** Some banks, Crédit Agricole among them, send no IBAN and no counterparty, only free text in `remittance_information`.
- **Consent renewal** creates a new session with new account uids; `renewConnection` carries links over by IBAN, else by name.
- **Versions and changelog** are owned by release-please. Never edit `version` in `package.json` or `manifest.json`, or `CHANGELOG.md`, by hand: merge the release PR it opens. `src/release.test.ts` checks that the two versions match.
- **Bank sign-in.** `useBankSync` reads `navigation.getRedirectUri()` once, on load, and exposes it as `hostRedirectUri` (absent on a host without it, such as 3.13.1); Settings shows it and `returnMode` (`src/lib/navigation.ts`) compares it with the saved return address, exactly, as Enable Banking does. `openAuthPage` then follows the mode. `flow` (desktop, mobile, or no `getRedirectUri`): `startRedirectFlow`, then `openExternal`, then nothing. `web-elsewhere` (on the web, an older install may still declare the addon route, `/addons/<id>`, where the bank comes back while the flow waits elsewhere): straight to `openExternal`. In both, the copy and paste fields stay on screen. `web-host` (on the web, the saved address is the host's own return page): the redirect flow only, and never a paste field (`pasteAllowed`), because that page hands the answer to a waiting tab and clears the query otherwise; after a stop the user starts again. Never change the saved address without the user: it must be declared at Enable Banking first. `connect` refuses without a saved address, before `startAuth`. The published SDK does not declare these methods yet, so `navigation.ts` holds the only local declaration. An older host rejects with "Unknown addon host API method" and its sandbox proxy defeats `typeof` checks, so detect by calling. Only an unsupported host moves on to `openExternal` (an older one, or the mobile app, which says "Sign-in redirects are not available in the mobile app"; "Sign-in results cannot be received right now" is passing and stays a stop): after a refusal, a second dialog would ask again. Their URL must be on an exact `network.allowedHosts` entry that the user approved, hence `tilisy.enablebanking.com`, `tilisy-sandbox.enablebanking.com` for a Sandbox application, and `enablebanking.com` for the Control Panel button (`openPage`, which leaves the address to copy unless the user declined). Never log the return address, the code or the state.
- Changing `manifest.json` permissions triggers a consent dialog at install; keep the set minimal. `src/release.test.ts` pins the hosts, the permission categories and the `secrets` methods. The temporary `eb-jwt-check` secret is removed with `secrets.delete`, blanked if that fails.

## Verifying a change in a real Wealthfolio

`task bundle`, install `dist/*.zip` from Settings → Extensions, approve `api.enablebanking.com`, `enablebanking.com`, `tilisy.enablebanking.com` and `tilisy-sandbox.enablebanking.com` (a zip install starts with every host unticked), open Enable Banking Connect. The demo harness does not exercise the real host.
