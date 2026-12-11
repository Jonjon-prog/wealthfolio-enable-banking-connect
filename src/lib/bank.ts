import { calendarDate, span } from './formatting';
import { msg, type Wording } from './message';
import type { Connection, LinkedAccount } from './state';

// The user picks a bank's color, so these are data, not theme colors. Every one is dark and
// carries light initials, which read the same on Wealthfolio's light and dark themes.
export const BANK_COLORS = ['#35500a', '#234e78', '#7a4a00', '#8a1c14', '#5a3a7a', '#151515'];
export const BANK_INK = '#fffcf0';

/** What a screen reader says for a bank color; a color from elsewhere is shown as stored. */
export function colorName(color: string): Wording {
  switch (color) {
    case '#35500a':
      return msg('manageBank.colors.oliveGreen');
    case '#234e78':
      return msg('manageBank.colors.blue');
    case '#7a4a00':
      return msg('manageBank.colors.brown');
    case '#8a1c14':
      return msg('manageBank.colors.red');
    case '#5a3a7a':
      return msg('manageBank.colors.purple');
    case '#151515':
      return msg('manageBank.colors.black');
    default:
      return color;
  }
}

const DAY_MS = 86_400_000;
const FILLER_WORDS = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'of', 'the', 'and', 'et']);
const SOON_DAYS = 15;

export function bankInitials(name: string): string {
  const words = name.split(/\s+/).filter((w) => w && !FILLER_WORDS.has(w.toLowerCase()));
  const initials = words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? name).slice(0, 2);
  return initials.toUpperCase();
}

export const defaultBankColor = (index: number) => BANK_COLORS[index % BANK_COLORS.length];

export function setBankColor(connections: Connection[], sessionId: string, color: string): Connection[] {
  return connections.map((c) => (c.sessionId === sessionId ? { ...c, color } : c));
}

export function updateAccount(
  connections: Connection[],
  sessionId: string,
  uid: string,
  patch: Partial<Pick<LinkedAccount, 'accountId' | 'syncEnabled' | 'importFrom'>>,
): Connection[] {
  return connections.map((c) =>
    c.sessionId === sessionId ? { ...c, accounts: c.accounts.map((a) => (a.uid === uid ? { ...a, ...patch } : a)) } : c,
  );
}

export const removeConnection = (connections: Connection[], sessionId: string) =>
  connections.filter((c) => c.sessionId !== sessionId);

export const daysLeft = (validUntil: string, now: number) =>
  Math.max(0, Math.floor((Date.parse(validUntil) - now) / DAY_MS));

export function consentTone(days: number): 'ok' | 'soon' | 'expired' {
  if (days <= 0) return 'expired';
  return days < SOON_DAYS ? 'soon' : 'ok';
}

/** How long ago, formatted where shown: compute it at each render, never store it. */
export function timeAgo(timestamp: number | undefined, now: number): Wording {
  if (timestamp === undefined) return msg('time.never');
  if (now - timestamp < 60_000) return msg('time.justNow');
  return span(timestamp - now);
}

const CARRIED = ['accountId', 'syncEnabled', 'importFrom', 'lastSyncedOn', 'lastSyncedAt'] as const;

export function renewConnection(connections: Connection[], fresh: Connection): Connection[] {
  const index = connections.findIndex(
    (c) => c.aspsp.name === fresh.aspsp.name && c.aspsp.country === fresh.aspsp.country,
  );
  if (index < 0) return [...connections, fresh];

  const old = connections[index];
  const findOld = (a: LinkedAccount) =>
    old.accounts.find((o) => (a.iban && o.iban ? a.iban === o.iban : o.name === a.name));
  const merged: Connection = {
    ...fresh,
    color: old.color ?? fresh.color,
    accounts: fresh.accounts.map((a) => {
      const previous = findOld(a);
      if (!previous) return a;
      const carried: Partial<LinkedAccount> = {};
      CARRIED.forEach((key) => {
        if (previous[key] !== undefined) Object.assign(carried, { [key]: previous[key] });
      });
      return { ...a, ...carried };
    }),
  };
  return connections.map((c, i) => (i === index ? merged : c));
}

type Synced = Array<Pick<LinkedAccount, 'lastSyncedAt' | 'lastSyncedOn'>>;

// The latest sync: a timestamp, else the date older versions saved.
function lastSync(accounts: Synced): { at: number } | { on: string } | null {
  const at = Math.max(0, ...accounts.map((a) => a.lastSyncedAt ?? 0));
  if (at) return { at };
  const on = accounts
    .map((a) => a.lastSyncedOn)
    .filter((d): d is string => !!d)
    .sort()
    .pop();
  return on ? { on } : null;
}

/** When the accounts last synced, as a value under a "Last sync" label. */
export function syncLabel(accounts: Synced, now: number): Wording {
  const last = lastSync(accounts);
  if (!last) return msg('time.never');
  return 'at' in last ? timeAgo(last.at, now) : msg('time.on', { date: calendarDate(last.on) });
}

/** When the accounts last synced, as a whole sentence, so each language words it its own way. */
export function syncedLabel(accounts: Synced, now: number): Wording {
  const last = lastSync(accounts);
  if (!last) return msg('overview.syncedNever');
  if ('on' in last) return msg('overview.syncedOn', { date: calendarDate(last.on) });
  if (now - last.at < 60_000) return msg('overview.syncedJustNow');
  return msg('overview.syncedAgo', { when: span(last.at - now) });
}
