import { createStore, useStore } from './store';

type Kind = 'success' | 'error' | 'warning' | 'info';

interface Toast {
  id: number;
  kind: Kind;
  message: string;
  /** Set for what the mocked host does on its own, so it is not mistaken for a message from the addon. */
  fromHost?: boolean;
}

const LIFETIME_MS = 10_000;
const toasts = createStore<Toast[]>([]);
let nextId = 0;

function dismiss(id: number) {
  toasts.set(toasts.get().filter((t) => t.id !== id));
}

function push(kind: Kind, message: unknown, fromHost = false) {
  const id = ++nextId;
  toasts.set([...toasts.get(), { id, kind, message: String(message), fromHost }]);
  setTimeout(() => dismiss(id), LIFETIME_MS);
}

/** Stands in for `ctx.api.toast`, so the addon's messages show on the page and in screenshots. */
export const toastApi = {
  success: (message: unknown) => push('success', message),
  error: (message: unknown) => push('error', message),
  warning: (message: unknown) => push('warning', message),
  info: (message: unknown) => push('info', message),
};

export const hostNotice = (message: string) => push('info', message, true);

const ACCENT: Record<Kind, string> = {
  success: 'var(--success)',
  error: 'var(--destructive)',
  warning: 'var(--warning)',
  info: 'var(--info)',
};

export function Toasts() {
  const list = useStore(toasts);
  return (
    <div
      aria-live="polite"
      style={{
        position: 'fixed',
        right: 16,
        bottom: 16,
        width: 380,
        maxWidth: 'calc(100vw - 32px)',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        zIndex: 1000,
      }}
    >
      {list.map((t) => (
        <div
          key={t.id}
          role={t.kind === 'error' ? 'alert' : 'status'}
          style={{
            display: 'flex',
            gap: 10,
            alignItems: 'flex-start',
            padding: '10px 12px',
            background: 'var(--popover)',
            color: 'var(--popover-foreground)',
            border: '1px solid var(--border)',
            borderLeft: `4px solid ${ACCENT[t.kind]}`,
            borderRadius: 8,
            boxShadow: '0 4px 14px color-mix(in oklab, var(--color-black) 12%, transparent)',
            fontSize: 12,
            lineHeight: 1.45,
          }}
        >
          <div style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
            <strong style={{ display: 'block', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.6 }}>
              {t.fromHost ? 'Demo host' : t.kind}
            </strong>
            {t.message}
          </div>
          <button
            aria-label="Dismiss"
            onClick={() => dismiss(t.id)}
            style={{
              border: 0,
              background: 'transparent',
              cursor: 'pointer',
              fontSize: 14,
              color: 'var(--muted-foreground)',
            }}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
