import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { registerTranslations, type AddonContext, type AddonEnableFunction } from '@wealthfolio/addon-sdk';
import { resources } from './i18n';
import { createSyncDeps } from './lib/api-deps';
import { ADDON_ID } from './lib/addon-id';
import { autoSyncIfDue } from './lib/auto-sync';
import { autoSyncClaim } from './lib/auto-sync-claim';
import { API_HOST, approvedHostsOnce, hostStatus } from './lib/host-approval';
import { BankSyncApp } from './pages/BankSyncApp';

const AUTO_SYNC_CHECK_MS = 15 * 60_000;

let addonCtx: AddonContext | undefined;

const AddonRoute = ({ location }: { location?: { search?: string } }) => (
  <QueryClientProvider client={addonCtx!.api.query.getClient() as QueryClient}>
    <BankSyncApp ctx={addonCtx!} search={location?.search ?? ''} visit={location} />
  </QueryClientProvider>
);

const enable: AddonEnableFunction = (ctx) => {
  registerTranslations(resources);
  addonCtx = ctx;

  ctx.router.add({
    id: ADDON_ID,
    path: `/addons/${ADDON_ID}`,
    component: AddonRoute,
  });

  const claim = autoSyncClaim({
    storage: ctx.api.storage,
    now: Date.now,
    // It only tells two tabs apart.
    id: `${Date.now()}-${Math.random()}`,
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  });
  const runAutoSync = () =>
    autoSyncIfDue({
      storage: ctx.api.storage,
      createSyncDeps: () => createSyncDeps(ctx.api),
      now: Date.now,
      log: (message) => ctx.api.logger.warn(message),
      apiHostBlocked: async () => {
        const approvals = await approvedHostsOnce(ctx.api.network);
        return hostStatus(approvals, API_HOST)?.approved === false;
      },
      claim,
    }).catch((error) => ctx.api.logger.error(`Auto sync failed: ${error instanceof Error ? error.message : error}`));

  void runAutoSync();
  const timer = setInterval(() => void runAutoSync(), AUTO_SYNC_CHECK_MS);

  // eslint-disable-next-line @typescript-eslint/no-misused-promises -- the SDK says void, but Wealthfolio awaits it
  ctx.onDisable(() => {
    clearInterval(timer);
    addonCtx = undefined;
    // Wealthfolio waits for it, a second at most, before it drops the frame and the pass with it: once loaded again,
    // as after a change of permissions, the addon then syncs at once.
    return claim.stop();
  });
};

export default enable;
