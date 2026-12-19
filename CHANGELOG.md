# Changelog

## [2.1.0](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/compare/v2.0.0...v2.1.0) (2026-12-19)


### Features

* **banks:** ask each bank for the longest consent it allows ([db61f71](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/db61f7196390856e421e862054f304c81fd7fba9))
* **banks:** keep when each consent started ([dc9d834](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/dc9d8345dec421337249b3f9fbfb4fa255a830c2))
* **bank:** tint bank badges and brighten the palette ([02e2634](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/02e26348459c64e8ebe3462d727c1ccc2dc7aa15))
* **i18n:** translate the addon into every Wealthfolio language ([1c0ff9f](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/1c0ff9f05985d488ba6ffbf9334f1636d8b36b3a))
* **link:** let an account be left out of imports ([5eed22d](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/5eed22d2679f01a1db34acec7ff2d4fd2ac16223))
* **link:** suggest an import start date from existing activities ([5b66bde](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/5b66bde38b8e7626fcbe520f702ca4bff3f321ff))
* **log:** write a failed sync account by account ([fe0a015](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/fe0a01552909ff08c9a9a777ee831fbb13ed688c))
* **manifest:** allow opening the Enable Banking control panel ([be2ded0](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/be2ded0d65b373ec2665fb65c52bba9f74f4f91a))
* name the addon Enable Banking Connect ([43cd089](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/43cd089955068feb6d4dd823636a27b7f501e68f))
* **overview:** link and edit an account in one dialog ([19398f9](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/19398f9c98e7f8aa1f0a98ff0724893b970a3c0e))
* **overview:** show each bank with its consent and accounts ([21a281d](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/21a281db58682280476410929a6a3834a36e2dff))
* **overview:** show each failed account and the one action ([ea831c1](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/ea831c162c243248615463ba28b1ca27116b77e4))
* **overview:** tell a failed sync in the band, by its cause ([d3e919c](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/d3e919c7aded6aa073e9901987d0f9c4d6dd0c0a))
* **overview:** use the room on wide screens ([e6d865d](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/e6d865d7fe41587f0f7f2ec8c4d0642ea6c15642))
* **settings:** label the fields, verify the application on save and show it ([0091981](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/0091981d40899866e209841ed75437dc4dd955fa))
* **settings:** show the return address Wealthfolio expects and require one ([9c0e0c9](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/9c0e0c94964354d8c6f89d4862ab5eb2418d9063))
* **spending:** open the Spending tracker settings and recheck on return ([56687da](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/56687da57a7ac327b67cc01849666d7c96b90264))


### Bug Fixes

* **a11y:** keep a pasted return address when the dialog turns into a sheet ([988d5ea](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/988d5ea08606aca00ec1eeff565a402caf207127))
* **a11y:** keep Finish locked while a return address is sent ([547fa6d](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/547fa6d4be6395a174495c2858cd5ac5de1ee67d))
* **a11y:** name bank colors for screen readers ([a8974ca](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/a8974cabed419f28a6dbd2a2a650f92276e65e9c))
* **a11y:** use the Wealthfolio dialog so focus stays inside and edits survive ([82677fa](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/82677fa8cdb23ad7b9653d116ef7d37dc5009a56))
* **auth:** ask the bank's own consent length when it is not known ([5850c2e](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/5850c2eec551e19f64737fad43b2bc1aab44d69e))
* **auth:** ask the host for its return address again after a failed lookup ([41bc5bb](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/41bc5bb6f3f6a14885bd689f6231c82647a9b708))
* **auth:** close a new session the addon could not record ([a9e0ee3](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/a9e0ee3a1faef54f3ea6783fa82c69873eb10bdd))
* **auth:** close a waiting sign-in only on its own completion ([be95c82](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/be95c82ec82780aaf0dca343ad0c91df8762cdd4))
* **auth:** close the waiting sign-in once another tab connected the bank ([db9f80d](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/db9f80dc5007158579f989088db98788c694f1a3))
* **auth:** drop a removed bank's sign-in when its record fails ([b3f24cd](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/b3f24cdcd05e03b1132bfa34fb05a34afb10d52d))
* **auth:** end a sign-in to a bank when the bank is removed ([67f2e6e](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/67f2e6ecbbccbee7b0c3a30bd1c5454c59d62f0b))
* **auth:** end every sign-in to a removed bank, in any tab ([d4e227e](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/d4e227ebcfe4d825a216a5d43978ad6292e48288))
* **auth:** fall back to the browser on the mobile app ([8cb7216](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/8cb721615ecc5961997b7ba3adb801c1e6956820))
* **auth:** handle a bank redirect once when the formats change ([a6c5e08](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/a6c5e080c9ce7a3cbc6a0fc62d8832019681a6a9))
* **auth:** keep a later bank choice on screen during the list read ([4e64c5f](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/4e64c5fa497f78c4f5c80a3df90ddfe410b51d27))
* **auth:** keep a log failure from hiding that the bank was not saved ([fb959f8](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/fb959f86d39677ace1a28a8970762a5f43e30537))
* **auth:** keep a refusal from ending another sign-in ([a6b34de](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/a6b34def6cb33f37f2061d52fe42eb8a1322ed62))
* **auth:** keep a removed bank's sign-in ended whatever the timing ([88fa1b3](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/88fa1b329287d2e84235b775aed77768f1c380e3))
* **auth:** keep each finished sign-in until its tab closes it ([3252b64](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/3252b64d2f1bb8cb71d5b0639ca0286ef58e4cc2))
* **auth:** keep the bank's refusal on screen with a plain explanation ([20d63ac](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/20d63acbddd49431abf641c30e14ad4df1850d78))
* **auth:** keep the waiting sign-in in charge when its replacement fails ([87091a8](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/87091a861cd32d329fb9995b7709494244edf6a4))
* **auth:** let a bank answer be used again after a failure ([ab4270d](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/ab4270dba18bf5afce90abcdefa26d7a41508499))
* **auth:** let a sign-in still starting open when another one ends ([31893e7](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/31893e7cf6595d4986b87913aad0d795b536b593))
* **auth:** name the host to approve when Wealthfolio refuses it ([c2998ab](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/c2998ab0bf1c5e07016957cb396ccd677f488b9d))
* **auth:** open the bank only for the latest sign-in ([d255628](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/d2556280d8b890032ed36616e730fe63f946ed0a))
* **auth:** publish the sign-in marker before the log is read back ([56e3d7b](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/56e3d7b0a525cbd53e475efdeaefecbcf7c9f77d))
* **auth:** purge stale pending sign-ins and serialize their records ([c46c266](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/c46c266d719617cd1df91109d518bd7215600f61))
* **auth:** read the log back after the sign-in screen is cleared ([487c82d](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/487c82d92152ba97861d8b7bfe2a810f39cf1fc3))
* **auth:** say the sign-in timeout and the bank's refusal in the user's language ([848ede1](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/848ede1fb8f93ce399ed4151150bdbc452cbd803))
* **auth:** show the stop of the waiting sign-in once its replacement fails ([5abe7cd](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/5abe7cd9f700ef310a6b36f77fb684801a94728a))
* **auth:** skip the browser fallback for a superseded sign-in ([cdab69f](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/cdab69fd5896cd1baeba1e640429601cba7ced97))
* **auth:** stop offering to paste when Wealthfolio web keeps the return ([f066e11](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/f066e11ad47abc0582779e6aee15ce793249628e))
* **auth:** stop speaking for the sign-in before its marker is written ([80405da](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/80405da52aba594725d196762ff112fbb4de304b))
* **auth:** tell a waiting tab only of a refusal in the log ([9ec51ca](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/9ec51ca79cb2cf91927136445840ea760adf04d2))
* **auth:** tell the waiting tab when the bank refused in another tab ([1077695](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/1077695de62399496d96f0c36b66f95409921a78))
* **auth:** track the sign-in on screen apart from the latest request ([2f71ab8](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/2f71ab893faa2fe1be6ed5fe5aa2a81e24fd68ce))
* **auth:** wait for the web redirect flow only on its own return address ([153b5fd](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/153b5fd13a63aabc016f6ae435a4da96b82a7c23))
* **bank:** read only the legacy colors themselves, not object members ([d131377](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/d13137762a25fe0ed1efe505f213e7d1ac3447f1))
* **banks:** count a started day of consent as a day left ([6e2938c](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/6e2938ccfca7f4707d0d372365883aa20c4634f7))
* **banks:** keep an assumed currency out of the renewal tiebreak ([b30d215](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/b30d21582d480c3e801906e443d42c3aa6e57437))
* **banks:** keep same-named accounts apart at renewal ([736678f](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/736678fa6c379075ac07cb216e0dff011cf3b8eb))
* **banks:** never show an account id as its name ([ad59228](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/ad59228c4270a64e3e3b3b0afbf05ce167f757a5))
* **banks:** number the accounts a bank gives no name ([6e0f751](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/6e0f75138525e07c6eb966de5eb7694611e86223))
* **banks:** tell accounts in several currencies apart at renewal ([6a2fde6](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/6a2fde6d04b5169742c1ff987b99f796f54c7a21))
* **client:** encode the account id in the transactions path ([fdad402](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/fdad4025dd7e4086a42e5c8ef03eecb29f1a687d))
* **client:** explain an API call that Wealthfolio refuses without saying why ([6757545](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/6757545183a7757a25e777be66e0f76c8db189e5))
* **client:** keep ids out of the host log and banks in the auto sync log ([620648d](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/620648dd9ecf2036c15ad1c75f2c56d0936fca8d))
* **docs:** only say Copied when the copy worked ([7867d9d](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/7867d9d79ab8f10780e1a016ea68b8b43b7e1c37))
* **entries:** cover revoked consents in the ended session advice ([2853d61](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/2853d61973c11aff6ad504ec2ab8e74476eada55))
* **entries:** do not tell to renew one consent after a batch read fails ([43ed45d](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/43ed45d59e5f949600134626da833593bde8917b))
* **entries:** log a refusal to open the activities ([4ee0620](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/4ee0620070bb9b5f8f9284febc5b2c72177e4d11))
* **entries:** name the activity type in entry details ([9f2942c](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/9f2942caa9d25a940137c2080bc7b2b4b8443058))
* **entries:** name the period filter after its 365 days ([5c2f463](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/5c2f4636a9a24845e1331e31caf93ab7bdfea92b))
* **entries:** word an ended session without naming one bank ([2ad6252](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/2ad62525682fa6d629233489d452aa8ad514d74f))
* **errors:** drop empty API details and keep paths out of warnings ([c71bd77](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/c71bd77e01cb420a85ec1fc452a42f39e75a01e4))
* **i18n:** keep the page title as the sidebar names it ([7f67448](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/7f6744828e07cb33cb04f71a08ba38e0496d8355))
* **i18n:** make every sentence translatable as a whole ([58f7333](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/58f7333ea5be52aa0665dcdfcc4c68bf641be9c0))
* **i18n:** say a zero count as such in French and Portuguese ([635537e](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/635537e978c52ca72962cb35a61842eb25d72a44))
* **i18n:** say transaction in every language, as Wealthfolio does ([cbd0f9d](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/cbd0f9d65543e93d05b98c594c8250f017bdf5ee))
* **i18n:** say transactions in French, as Wealthfolio does ([8771efd](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/8771efd3af4341f32410cf001e14f6b93dcb4743))
* **link:** keep a typed date and word the proposal honestly ([c32ed20](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/c32ed202e45a4d7114580927622cbce7e707e98c))
* **link:** keep the last account choice and a valid account filter ([4e3bfaa](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/4e3bfaa0a37c57dfc8f47e08089e05dc5925774f))
* **overview:** clear the unreachable band once the host is approved ([4748770](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/4748770dc4aa5ad2e31147ba53345dc7a883305f))
* **overview:** create one account when saves overlap ([2b5e685](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/2b5e685b30f399ecf0c9dc1ff9d8742123bffe57))
* **overview:** fill only the first expired consent's Renew ([8cf110e](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/8cf110eece696ae47923d39863208b460ad658f2))
* **overview:** forget a pasted address on close and save once ([76b2b9b](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/76b2b9bda8f37ba4008830f73f5f5651eae2e3cb))
* **overview:** forget refused credentials once they are checked ([8200c62](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/8200c62a0c47f2291e3ccb6b5c64a94d332b99d5))
* **overview:** keep a line's details while another one syncs ([1a8a43c](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/1a8a43c3a4fbf02d426171131dee1e0d29613b86))
* **overview:** keep a pasted return address through a removal ([72d7a4d](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/72d7a4d85b222903166e22fb0961f1d14c28456d))
* **overview:** keep sentence cuts and the edges of narrow cards ([e3d1310](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/e3d1310ee4d89f5f8528908d3748301ed8de6cb2))
* **overview:** keep the newest log and totals on screen ([ea08538](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/ea08538ff13b119cb2e9e3b6fe3136022bb04403))
* **overview:** leave the dialogs for the Spending tracker ([5f7d694](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/5f7d6946af20358a5568a5d817bb7e9eb2fe7463))
* **overview:** match Manage bank's buttons to the overview's ([5f4efd3](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/5f4efd3d10bd335fe91762fd30a74db734ba9032))
* **overview:** read the totals back even without the run time ([89c95cb](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/89c95cb21c86a0036c706d05e2370317d726e43a))
* **overview:** refresh the schedule and totals after any auto sync ([0a99938](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/0a999382b6bbe1ed5c4431a3ceec63fee36a4fa7))
* **overview:** round the time left to the next sync ([16eaff0](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/16eaff0c832b86a9132fe9b1f3f11f6f7e44951e))
* **overview:** show the consent bar as soon as a bank is connected ([7b00f61](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/7b00f619527a65bef05d5e92750efa35370ca929))
* **overview:** show the latest totals, digits grouped ([78da648](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/78da64833a7ad3ebd8e97e29302536638041ae77))
* **overview:** show what an auto sync did without a reload ([366d377](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/366d377443e2cc8c3a5837b0069e0767721b3cc1))
* **overview:** time each import notice and history row apart ([00136b8](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/00136b806cf51f1ffcadb7229c94e667eb7e0146))
* **settings:** blank a first id too when a save is undone ([e1458a7](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/e1458a762030a501a14ca72fee15c8e5c1b8db16))
* **settings:** catch a mistyped application id and word the 401 and 403 from a real check ([d9f0d73](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/d9f0d732c7e68ed9a88ccae75b5d7719e1f81132))
* **settings:** date a credentials check when Enable Banking accepts it ([8b46804](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/8b468046c3ad64e6d18ce32ce5da886a68227c5e))
* **settings:** drop the token expiry after the credential writes too ([8a45eef](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/8a45eefb14c6e069617f50f01d77e946596225f8))
* **settings:** hide the Control Panel address after a successful open ([8a84066](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/8a840664feed836ceffd0fe2c065709fb2b2cc07))
* **settings:** save only addresses typed with https:// and hold the card while saving ([6257e15](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/6257e15605f1a5a101e092b85b61da9c40ddf25a))
* **settings:** serialize credential checks and keep a committed save consistent ([fe1074d](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/fe1074da482fbcf5086acf9d01e5dccf48330536))
* **settings:** share one lock between token refresh and credential writes ([4168577](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/4168577107aeddc9b56a7da6b2d2523d0d361974))
* **state:** ask again before removing a bank renewed in another tab ([27f9f1e](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/27f9f1e7211e15b1a379109e3e1a1c9b7971543a))
* **state:** ask again when a renewal lands while a consent closes ([5d75779](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/5d75779b6777f9099ea98e420f9296133d648481))
* **state:** ask again when an edit lands on a bank changed in another tab ([54be765](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/54be765fff3c7d557490b62407d3e9b8d16804b0))
* **state:** follow a linked account across renewals by its link ([4a97c90](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/4a97c90ef597ba13cd02070387ce95380015eeb8))
* **state:** follow an account only when one is the same bank account ([c5d503e](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/c5d503ec3b76c3b9d13931fe18b9277e33b78e38))
* **state:** keep a moved editor and its notice when a change ends late ([b2bcef2](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/b2bcef21561926969879d5f6f70f9a81e2e158ff))
* **state:** keep a moved editor open when an older save ends ([d751292](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/d7512927eb576d808576abac80f5f607596ec907))
* **state:** keep an older bank list read off the screen ([2cdce87](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/2cdce87736c5b2cafd2d24facfbc7009d3da77f6))
* **state:** keep bank changes made during a sync or in another tab ([9665bf4](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/9665bf44f4fa89ab16e6a9dbf9bfdcadb34831a0))
* **state:** name the account a failed create and link left behind ([b49c259](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/b49c259c5e3608c99f0f2fdd6cb153b7a0e60cf6))
* **sync:** keep a log failure from reporting a done action as failed ([b6c5b5f](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/b6c5b5f93e3e49787ddbab733e6f24b202171e08))
* **sync:** name the bank and explain common API errors ([e4c15d8](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/e4c15d82e10df18887acc30ff9484b7bdb244321))
* **sync:** pause the auto sync while no bank can sync ([4bc255f](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/4bc255f74b94c573f31eb53c54bfb0b7eddd1a55))
* **sync:** read the bank list once the auto sync is ready ([5d9395b](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/5d9395b2bc7fc469ae62534f3a045226be2397a9))
* **sync:** tell a closed session from refused credentials ([c6ddd63](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/c6ddd6386f0f06bb206e491a37b7a25bd66861a4))
* **sync:** tell a shared sync failure once and fix the demo scenario ([2d215dc](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/2d215dc20062c69bc231f3678ab7cde5903d0a64))
* **ui:** break a long account name inside its column ([a3bbf33](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/a3bbf338ba0f5a54bee80e6993e85a901a3c546d))
* **ui:** follow the host text size, button shape and switch colors ([cfa78a0](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/cfa78a0adb73589c8da299f5c83ca748db8e4578))
* **ui:** follow the host theme colors so the addon reads in dark mode ([946d815](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/946d815693c243fab42b57e77b938540f5b2869d))
* **ui:** format amounts and dates with the user's Wealthfolio settings ([5348710](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/53487100e368ce35d6b1cb148ad39404fb1a73b2))
* **ui:** keep a reopened editor open when an older save ends ([b2774ce](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/b2774cefab400696de3f53d4307da583ee86541b))
* **ui:** keep entry amounts readable when a row is open ([782df96](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/782df96bd5103976a1a620893d698a48e031b268))
* **ui:** mirror the layout for right-to-left languages ([cde35ef](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/cde35efb65ffd2d7daa659e6e7faae08d078508c))


### Changes

* **api:** classify each failure cause once ([e718b3a](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/e718b3a4f1b8381ae9f8917b46557cba8c9f9d0b))
* **i18n:** move sync, auth and log texts to the bundle ([af92596](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/af92596e8ad9b2b07404fd731e9873b66190bb60))
* **i18n:** move UI strings to registerTranslations ([2d7159a](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/2d7159a247aaadbf7478293d6b2d4315a5229368))
* **log:** keep the English text where older versions read it ([6f40f9d](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/6f40f9d9254f39c2298976e324c8570d3603b0e0))
* **overview:** derive the overview state in pure functions ([87b1afe](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/87b1afeb7ac68a10c2338ea6acfdd6ac877134a8))
* **setup:** derive setup progress from saved state ([8f9cad8](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/8f9cad8cde241d21c32d479e87f889332450302a))
* **sync:** keep each account's last result ([84a956a](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/84a956a2912fef1aa2f95a11dcd009b735c7efe3))
* **sync:** keep the newest account result and a unique match ([874c40a](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/874c40aad7acc25001e49f5fa3a29264edbf4e30))


### Documentation

* add a pre-push checklist to AGENTS.md ([0a4de00](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/0a4de00f0e4b56b2dc8cf8e8c30648ae97525f33))
* add a return page template ([1cdb51e](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/1cdb51e8174cfa1b8e2928683280a8342ae7c45c))
* cover the Sandbox and sign-in returns in a dev build ([5453583](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/54535838b1cba185c8ccdd88dc9a2e5e405c41de))
* describe the addon as it is today in the README ([9fc8516](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/9fc8516e4f2300b50ba9f768676693b9fa7391db))
* describe the credentials check in the setup guide ([a907c98](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/a907c98814edf6c0ba15c78624135ececd06e9cb))
* describe the demo's host themes ([8e9a984](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/8e9a98444ab68b7cf2ecd2a7dd918f9bc8686fe4))
* describe the failure band and the log by account ([959d6da](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/959d6da2993194d0a35b647551dd8ccb266a08d9))
* describe the return address card ([cf9fef2](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/cf9fef298fd2dfbe0a9e7450217cbadc3dcbb8f4))
* **development:** guard the web test setup against lost keys ([6b0a63d](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/6b0a63db965cad35596a379086f8d9399e4ee590))
* **development:** make the dev bundle steps safe to follow as written ([ec51799](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/ec517991ccf98cd0cde90a174a368bd9c66211b3))
* **development:** quote the clone path and keep the folder for untrust ([20c52a2](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/20c52a2fbf98bbd5df301bf8dfef411eefffe48d))
* **development:** retire the test return addresses after web tests ([254461e](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/254461ec7628720d0b85d92da9173d57d72c8cf9))
* **development:** test the addon on Wealthfolio web over local HTTPS ([cb72737](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/cb727379c7f161966a6a5afeb9f2e858c0fe6638))
* **development:** test the bank return with a rebuilt dev bundle ([b6a83bb](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/b6a83bb9d65dfbe2d8b500e5fd954981030eb04c))
* document the Sandbox sign-in and the hosts to approve ([d1a7b2a](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/d1a7b2aa27dc7b55e5490a3bac36734e4689f24e))
* **enable-banking:** clarify key download, later accounts and renewal length ([8720f9c](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/8720f9ccc3055b9b7bd49b45af14c1aa9949662f))
* **enable-banking:** lead with the restricted production app and its activation ([1c9a2d1](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/1c9a2d1a51c29561efd2bf1d5bb24c9c58004138))
* **enable-banking:** link all accounts at activation, without naming a later button ([80a1ba5](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/80a1ba58fdde312bb9f58fc8d93228075d19ccd4))
* **enable-banking:** match the Control Panel form and linked accounts list ([266ec4b](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/266ec4b6d6f4f0674b632131e3fc4d1c990690ab))
* **enable-banking:** say that a renewal does not cap the consent at the bank maximum ([19feb31](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/19feb31825a25d483c836f92c3c3bdb25f641bbb))
* **enable-banking:** state the 90-day consent request and isolate sandbox data ([d92d56b](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/d92d56b2ed0080406d01d28149d8c6d271266678))
* **enable-banking:** warn that a sandbox bank can replace a real connection ([b05634a](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/b05634a7e5daa0def3f027c4479ccdb8129e6d1f))
* give the web return address of newer Wealthfolio versions ([66939f0](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/66939f04af7924cc0e6811bf356f58ae3ee28186))
* say a renewal asks for the bank's own consent length ([2b8f1cd](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/2b8f1cd474563313c53a7033ba42db1fbba68bf1))
* say Spending tracker as Wealthfolio does ([afc70a0](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/afc70a094d0844a46e58dab0476a4c5c99c5a2bd))
* say which old demo addresses keep their theme ([16ef811](https://github.com/Jonjon-prog/wealthfolio-enable-banking-connect/commit/16ef811635cb1665c4ccb9548598060fb1316c7d))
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
