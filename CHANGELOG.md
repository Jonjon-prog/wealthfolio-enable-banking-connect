# Changelog

## [2.1.0](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/compare/v2.0.0...v2.1.0) (2026-12-12)


### Features

* **i18n:** translate the addon into every Wealthfolio language ([1c0ff9f](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/1c0ff9f05985d488ba6ffbf9334f1636d8b36b3a))
* **manifest:** allow opening the Enable Banking control panel ([be2ded0](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/be2ded0d65b373ec2665fb65c52bba9f74f4f91a))
* name the addon Enable Banking Connect ([43cd089](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/43cd089955068feb6d4dd823636a27b7f501e68f))
* **settings:** label the fields, verify the application on save and show it ([0091981](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/0091981d40899866e209841ed75437dc4dd955fa))
* **settings:** show the return address Wealthfolio expects and require one ([9c0e0c9](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/9c0e0c94964354d8c6f89d4862ab5eb2418d9063))


### Bug Fixes

* **a11y:** keep a pasted return address when the dialog turns into a sheet ([988d5ea](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/988d5ea08606aca00ec1eeff565a402caf207127))
* **a11y:** keep Finish locked while a return address is sent ([547fa6d](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/547fa6d4be6395a174495c2858cd5ac5de1ee67d))
* **a11y:** name bank colors for screen readers ([a8974ca](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/a8974cabed419f28a6dbd2a2a650f92276e65e9c))
* **a11y:** use the Wealthfolio dialog so focus stays inside and edits survive ([82677fa](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/82677fa8cdb23ad7b9653d116ef7d37dc5009a56))
* **auth:** ask the host for its return address again after a failed lookup ([41bc5bb](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/41bc5bb6f3f6a14885bd689f6231c82647a9b708))
* **auth:** fall back to the browser on the mobile app ([8cb7216](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/8cb721615ecc5961997b7ba3adb801c1e6956820))
* **auth:** handle a bank redirect once when the formats change ([a6c5e08](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/a6c5e080c9ce7a3cbc6a0fc62d8832019681a6a9))
* **auth:** keep the waiting sign-in in charge when its replacement fails ([87091a8](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/87091a861cd32d329fb9995b7709494244edf6a4))
* **auth:** open the bank only for the latest sign-in ([d255628](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/d2556280d8b890032ed36616e730fe63f946ed0a))
* **auth:** show the stop of the waiting sign-in once its replacement fails ([5abe7cd](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/5abe7cd9f700ef310a6b36f77fb684801a94728a))
* **auth:** skip the browser fallback for a superseded sign-in ([cdab69f](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/cdab69fd5896cd1baeba1e640429601cba7ced97))
* **auth:** stop offering to paste when Wealthfolio web keeps the return ([f066e11](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/f066e11ad47abc0582779e6aee15ce793249628e))
* **auth:** track the sign-in on screen apart from the latest request ([2f71ab8](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/2f71ab893faa2fe1be6ed5fe5aa2a81e24fd68ce))
* **auth:** wait for the web redirect flow only on its own return address ([153b5fd](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/153b5fd13a63aabc016f6ae435a4da96b82a7c23))
* **client:** encode the account id in the transactions path ([fdad402](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/fdad4025dd7e4086a42e5c8ef03eecb29f1a687d))
* **docs:** only say Copied when the copy worked ([7867d9d](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/7867d9d79ab8f10780e1a016ea68b8b43b7e1c37))
* **entries:** name the activity type in entry details ([9f2942c](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/9f2942caa9d25a940137c2080bc7b2b4b8443058))
* **entries:** name the period filter after its 365 days ([5c2f463](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/5c2f4636a9a24845e1331e31caf93ab7bdfea92b))
* **i18n:** keep the page title as the sidebar names it ([7f67448](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/7f6744828e07cb33cb04f71a08ba38e0496d8355))
* **i18n:** make every sentence translatable as a whole ([58f7333](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/58f7333ea5be52aa0665dcdfcc4c68bf641be9c0))
* **i18n:** say a zero count as such in French and Portuguese ([635537e](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/635537e978c52ca72962cb35a61842eb25d72a44))
* **settings:** blank a first id too when a save is undone ([e1458a7](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/e1458a762030a501a14ca72fee15c8e5c1b8db16))
* **settings:** catch a mistyped application id and word the 401 and 403 from a real check ([d9f0d73](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/d9f0d732c7e68ed9a88ccae75b5d7719e1f81132))
* **settings:** drop the token expiry after the credential writes too ([8a45eef](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/8a45eefb14c6e069617f50f01d77e946596225f8))
* **settings:** hide the Control Panel address after a successful open ([8a84066](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/8a840664feed836ceffd0fe2c065709fb2b2cc07))
* **settings:** save only addresses typed with https:// and hold the card while saving ([6257e15](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/6257e15605f1a5a101e092b85b61da9c40ddf25a))
* **settings:** serialize credential checks and keep a committed save consistent ([fe1074d](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/fe1074da482fbcf5086acf9d01e5dccf48330536))
* **settings:** share one lock between token refresh and credential writes ([4168577](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/4168577107aeddc9b56a7da6b2d2523d0d361974))
* **ui:** follow the host theme colors so the addon reads in dark mode ([946d815](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/946d815693c243fab42b57e77b938540f5b2869d))
* **ui:** format amounts and dates with the user's Wealthfolio settings ([5348710](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/53487100e368ce35d6b1cb148ad39404fb1a73b2))
* **ui:** keep entry amounts readable when a row is open ([782df96](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/782df96bd5103976a1a620893d698a48e031b268))
* **ui:** mirror the layout for right-to-left languages ([cde35ef](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/cde35efb65ffd2d7daa659e6e7faae08d078508c))


### Changes

* **i18n:** move sync, auth and log texts to the bundle ([af92596](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/af92596e8ad9b2b07404fd731e9873b66190bb60))
* **i18n:** move UI strings to registerTranslations ([2d7159a](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/2d7159a247aaadbf7478293d6b2d4315a5229368))
* **log:** keep the English text where older versions read it ([6f40f9d](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/6f40f9d9254f39c2298976e324c8570d3603b0e0))


### Documentation

* add a return page template ([1cdb51e](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/1cdb51e8174cfa1b8e2928683280a8342ae7c45c))
* cover the Sandbox and sign-in returns in a dev build ([5453583](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/54535838b1cba185c8ccdd88dc9a2e5e405c41de))
* describe the credentials check in the setup guide ([a907c98](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/a907c98814edf6c0ba15c78624135ececd06e9cb))
* describe the return address card ([cf9fef2](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/cf9fef298fd2dfbe0a9e7450217cbadc3dcbb8f4))
* document the Sandbox sign-in and the hosts to approve ([d1a7b2a](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/d1a7b2aa27dc7b55e5490a3bac36734e4689f24e))
* **enable-banking:** clarify key download, later accounts and renewal length ([8720f9c](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/8720f9ccc3055b9b7bd49b45af14c1aa9949662f))
* **enable-banking:** lead with the restricted production app and its activation ([1c9a2d1](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/1c9a2d1a51c29561efd2bf1d5bb24c9c58004138))
* **enable-banking:** link all accounts at activation, without naming a later button ([80a1ba5](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/80a1ba58fdde312bb9f58fc8d93228075d19ccd4))
* **enable-banking:** match the Control Panel form and linked accounts list ([266ec4b](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/266ec4b6d6f4f0674b632131e3fc4d1c990690ab))
* **enable-banking:** say that a renewal does not cap the consent at the bank maximum ([19feb31](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/19feb31825a25d483c836f92c3c3bdb25f641bbb))
* **enable-banking:** state the 90-day consent request and isolate sandbox data ([d92d56b](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/d92d56b2ed0080406d01d28149d8c6d271266678))
* **enable-banking:** warn that a sandbox bank can replace a real connection ([b05634a](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/b05634a7e5daa0def3f027c4479ccdb8129e6d1f))
* give the web return address of newer Wealthfolio versions ([66939f0](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/66939f04af7924cc0e6811bf356f58ae3ee28186))
* say Spending tracker as Wealthfolio does ([afc70a0](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/afc70a094d0844a46e58dab0476a4c5c99c5a2bd))
* use American spelling and document msg() for library texts ([ab55349](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/ab553497e06fbbd6e2408d33a210474ee9d731be))

## [2.0.0](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/compare/v1.4.0...v2.0.0) (2026-12-09)


### ⚠ BREAKING CHANGES

* the addon installs as a new addon with the id enable-banking-connect. Storage and secrets do not carry over: enter the Enable Banking application and key again, reconnect each bank and link each account to its existing Wealthfolio account. The return address becomes wealthfolio://addon/enable-banking-connect/callback, or /addons/enable-banking-connect on a self-hosted Wealthfolio. Set Import from for entries the old addon imported without a bank reference. See docs/usage.md.

### Features

* **auth:** bring the bank's answer back automatically on desktop ([1eed860](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/1eed860f134820bdcc11f409914c57c2fe99fb18))
* **auth:** keep why a sign-in fell back to pasting on screen ([89a429d](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/89a429df48eebe6adf81920f1d7dfedd3c612463))
* connect from the desktop app by pasting the return address ([633103a](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/633103adbfed88a16a712f8a0f5e379cac82697d))
* rename the addon id to enable-banking-connect ([6736dfa](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/6736dfab03628cf0e95d6ab0313f9e9623a430de))
* skip entries booked before a start date per account ([4307e10](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/4307e102c7104287fdcf95bc6d8d05bfed85531a))


### Bug Fixes

* close the bank consent when a bank is removed or renewed ([77bf469](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/77bf46910c5b4b84780f729b5abd5db7ea4feca8))
* date imported entries at noon UTC ([d457682](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/d457682f53a721803945014dd93253b917d9e728))
* keep automatic syncs at least 6 hours apart ([dbeceee](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/dbeceeed71dff26ab402ff1bad4a7f2be803af0d))
* never create an account in the XXX currency ([80c6097](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/80c609708c963f523cf8ecffbda1c8bbb1192d3f))
* stop using transaction_id as the dedup id ([a902469](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/a9024691969deb23765c9f6abc1eec440cd0e712))


### Documentation

* explain the main branch rules and the release PR approval ([16f61cd](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/16f61cd7c574fbb62ec4fd6d7fb95123cb4c0b3b))

## [1.4.0](https://github.com/merlindorin/wealthfolio-enable-banking-sync/compare/v1.3.0...v1.4.0) (2026-11-27)


### Features

* rewrite transaction descriptions with find and replace rules ([78df6c7](https://github.com/merlindorin/wealthfolio-enable-banking-sync/commit/78df6c7390edb1eab93ac3bd1ab5d0f04d8b05c4))


### Changes

* remove Re-import history, every sync already imports everything ([f49c95c](https://github.com/merlindorin/wealthfolio-enable-banking-sync/commit/f49c95c2ecd4ecc6f5843d5d98a93402a794a1a7))

## [1.3.0](https://github.com/merlindorin/wealthfolio-enable-banking-sync/compare/v1.2.1...v1.3.0) (2026-11-27)


### Features

* accept the private key as a file or as pasted text ([dcd11a6](https://github.com/merlindorin/wealthfolio-enable-banking-sync/commit/dcd11a6c2432bd28cfeba1c4c14e4c7975e58a1d))
* add the Bank Sync interface ([4acff05](https://github.com/merlindorin/wealthfolio-enable-banking-sync/commit/4acff05aa43ee4d09995500ec216d21930675fc4))
* import bank transactions through Enable Banking ([67f73cc](https://github.com/merlindorin/wealthfolio-enable-banking-sync/commit/67f73ccc217c7baa70283516925a3f5dd9c4803e))


### Bug Fixes

* fall back to a shorter period when the bank refuses the requested one ([3d6ad2a](https://github.com/merlindorin/wealthfolio-enable-banking-sync/commit/3d6ad2a6d80c31839c7d8490231c69efa4fae0be))
* remove the close button from the modals ([c5c4d48](https://github.com/merlindorin/wealthfolio-enable-banking-sync/commit/c5c4d48206244c43fca46b4490cd3159e41c2db4))
* show the error messages in the auto sync log ([9d3bee8](https://github.com/merlindorin/wealthfolio-enable-banking-sync/commit/9d3bee8f58dd240233faa72bbc8272f6180c0a03))


### Changes

* always fetch the bank's full history on every sync ([37c73be](https://github.com/merlindorin/wealthfolio-enable-banking-sync/commit/37c73be50855ff2c4959f8c6d30df902b1a0a8be))
* keep the history options per account and trim Settings ([18feed8](https://github.com/merlindorin/wealthfolio-enable-banking-sync/commit/18feed849b74b933c0c2e671d31b78c7363b294b))


### Documentation

* document the addon and the Enable Banking setup ([0c2928e](https://github.com/merlindorin/wealthfolio-enable-banking-sync/commit/0c2928eeeb5ef14752bac9bf01ef4beec0f970b0))
* fix the release zip name in the README ([2fecec0](https://github.com/merlindorin/wealthfolio-enable-banking-sync/commit/2fecec0afbfb1fd30e82aa7540a41a90f602c780))
* point the Enable Banking guide at the usage guide ([2425f86](https://github.com/merlindorin/wealthfolio-enable-banking-sync/commit/2425f86bdc2b570183587352451a9ac4746b389f))
* remove screenshots that no page uses ([4e1ef3f](https://github.com/merlindorin/wealthfolio-enable-banking-sync/commit/4e1ef3f3b711170069e9d87bfc89a8a3384cc48f))
* shorten the README and move the detail into docs ([6581e1f](https://github.com/merlindorin/wealthfolio-enable-banking-sync/commit/6581e1fe75a07c9ca0e0cb00ae144c50fcbfc3c1))

## [1.2.1](https://github.com/merlindorin/wealthfolio-enable-banking-sync/compare/v1.2.0...v1.2.1) (2026-11-27)


### Bug Fixes

* fall back to a shorter period when the bank refuses the requested one ([3d6ad2a](https://github.com/merlindorin/wealthfolio-enable-banking-sync/commit/3d6ad2a6d80c31839c7d8490231c69efa4fae0be))
* remove the close button from the modals ([c5c4d48](https://github.com/merlindorin/wealthfolio-enable-banking-sync/commit/c5c4d48206244c43fca46b4490cd3159e41c2db4))


### Changes

* always fetch the bank's full history on every sync ([37c73be](https://github.com/merlindorin/wealthfolio-enable-banking-sync/commit/37c73be50855ff2c4959f8c6d30df902b1a0a8be))


### Documentation

* remove screenshots that no page uses ([4e1ef3f](https://github.com/merlindorin/wealthfolio-enable-banking-sync/commit/4e1ef3f3b711170069e9d87bfc89a8a3384cc48f))

## [1.2.0](https://github.com/merlindorin/wealthfolio-enable-banking-sync/compare/v1.1.2...v1.2.0) (2026-11-27)


### Features

* accept the private key as a file or as pasted text ([dcd11a6](https://github.com/merlindorin/wealthfolio-enable-banking-sync/commit/dcd11a6c2432bd28cfeba1c4c14e4c7975e58a1d))


### Bug Fixes

* show the error messages in the auto sync log ([9d3bee8](https://github.com/merlindorin/wealthfolio-enable-banking-sync/commit/9d3bee8f58dd240233faa72bbc8272f6180c0a03))


### Changes

* keep the history options per account and trim Settings ([18feed8](https://github.com/merlindorin/wealthfolio-enable-banking-sync/commit/18feed849b74b933c0c2e671d31b78c7363b294b))


### Documentation

* fix the release zip name in the README ([2fecec0](https://github.com/merlindorin/wealthfolio-enable-banking-sync/commit/2fecec0afbfb1fd30e82aa7540a41a90f602c780))
* point the Enable Banking guide at the usage guide ([2425f86](https://github.com/merlindorin/wealthfolio-enable-banking-sync/commit/2425f86bdc2b570183587352451a9ac4746b389f))
* shorten the README and move the detail into docs ([6581e1f](https://github.com/merlindorin/wealthfolio-enable-banking-sync/commit/6581e1fe75a07c9ca0e0cb00ae144c50fcbfc3c1))

## [1.1.2] - 2026-11-27

First public release.

### Added

- Connect any bank supported by Enable Banking, several at once, with a consent length that follows each bank's own limit.
- Import booked transactions as cash `DEPOSIT` / `WITHDRAWAL` activities, deduplicated by the bank's entry reference, with the full raw bank entry kept in the activity metadata.
- Overview with one line per account (sync, re-import history, edit), sync schedule, sync log and a consent countdown per bank.
- Optional auto sync while Wealthfolio is open, every 1, 6 or 24 hours.
- Entries view: everything the banks return, imported or not, with the raw JSON and the matching Wealthfolio activity for debugging.
- Edit account (linked Wealthfolio account, import start date, pause) and manage bank (color, renew consent, remove) dialogs.
- Warning when a linked account is not tracked by Wealthfolio's Spending.
- Renewing a consent keeps the links, import dates and color of its accounts.
