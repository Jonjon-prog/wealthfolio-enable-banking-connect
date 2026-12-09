# Changelog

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
