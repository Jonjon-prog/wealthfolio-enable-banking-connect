import { useState, type CSSProperties } from 'react';
import { codeFor, demoPrivateKey, hostAccounts, signIns, type DemoSignIn } from './mock-context';
import { SCENARIOS, WEB_RETURN } from './scenarios';
import { useStore } from './store';
import {
  applyTheme,
  FONTS,
  GAIN_COLORS,
  MODES,
  TEXT_SIZES,
  THEMES,
  themeFrom,
  withTheme,
  withThemeId,
  type DemoTheme,
} from './theme';

const panel: CSSProperties = {
  maxWidth: 1280,
  margin: '0 auto',
  padding: '0 32px 120px',
  fontSize: 12,
  color: 'var(--foreground)',
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
};
const box: CSSProperties = {
  border: '1px dashed var(--muted-foreground)',
  borderRadius: 10,
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
};
const button: CSSProperties = {
  font: 'inherit',
  padding: '6px 12px',
  borderRadius: 8,
  border: '1px solid var(--input)',
  background: 'var(--input-bg)',
  color: 'var(--foreground)',
  cursor: 'pointer',
};

/** Stands in for the bank's page and the return page: builds the address the user would paste. */
function FictionalBank({ signIn }: { signIn: DemoSignIn }) {
  const [answer, setAnswer] = useState<{ n: number; url: string }>();
  const url = answer?.n === signIn.n ? answer.url : undefined;
  // Through URL, so a return address that already has a query keeps it.
  const reply = (params: Record<string, string>) => {
    const target = new URL(signIn.redirectUrl);
    Object.entries({ ...params, state: signIn.state }).forEach(([k, v]) => target.searchParams.set(k, v));
    setAnswer({ n: signIn.n, url: target.href });
  };

  return (
    <section style={box} aria-label="Fictional bank">
      <strong>
        Fictional bank · sign-in #{signIn.n} at {signIn.bank}
      </strong>
      <span>
        Answer the latest sign-in as the bank would, then paste the address in step 2. Not needed when the host brings
        the answer back on its own.
      </span>
      <div style={{ display: 'flex', gap: 8 }}>
        <button style={button} onClick={() => reply({ code: codeFor(signIn) })}>
          Authorize
        </button>
        <button
          style={button}
          onClick={() => reply({ error: 'access_denied', error_description: 'Consent denied by the user' })}
        >
          Refuse
        </button>
        <button
          style={button}
          onClick={() => reply({ error: 'server_error', error_description: 'The bank did not respond' })}
        >
          Unavailable
        </button>
      </div>
      {url && (
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            readOnly
            aria-label="Return address"
            value={url}
            onFocus={(e) => e.target.select()}
            style={{ ...button, flex: 1, cursor: 'text' }}
          />
          <button style={button} onClick={() => void navigator.clipboard.writeText(url)}>
            Copy
          </button>
        </div>
      )}
    </section>
  );
}

/**
 * A key file for Settings, named after a made-up application id as Enable Banking names its own. Generated here
 * at each click; it opens nothing, the demo never checks signatures.
 */
function DemoKey() {
  const download = async () => {
    const pem = await demoPrivateKey();
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([pem], { type: 'application/x-pem-file' }));
    link.download = `${crypto.randomUUID()}.pem`;
    link.click();
    URL.revokeObjectURL(link.href);
  };
  return (
    <section style={box} aria-label="Demo key">
      <strong>Demo key</strong>
      <span>
        A fictional private key for Settings and the setup guide, in a file named after a made-up application id.
      </span>
      <button style={{ ...button, alignSelf: 'flex-start' }} onClick={() => void download()}>
        Download a demo key
      </button>
    </section>
  );
}

/** Stands in for Wealthfolio's Settings → Accounts, then for the user who comes back to the addon. */
function HostAccounts() {
  const accounts = useStore(hostAccounts);
  const change = (next: typeof accounts) => {
    hostAccounts.set(next);
    window.dispatchEvent(new Event('focus'));
  };
  return (
    <section style={box} aria-label="Wealthfolio accounts">
      <strong>Wealthfolio accounts</strong>
      {accounts.map((a) => (
        <div key={a.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <span>
            {a.name}
            {a.isArchived && ' (archived)'}
          </span>
          <button
            style={button}
            aria-label={`${a.isArchived ? 'Restore' : 'Archive'} ${a.name}`}
            onClick={() => change(accounts.map((b) => (b.id === a.id ? { ...b, isArchived: !b.isArchived } : b)))}
          >
            {a.isArchived ? 'Restore' : 'Archive'}
          </button>
          <button
            style={button}
            aria-label={`Delete ${a.name}`}
            onClick={() => change(accounts.filter((b) => b.id !== a.id))}
          >
            Delete
          </button>
        </div>
      ))}
    </section>
  );
}

const TEXT_SIZE_LABELS: Record<DemoTheme['text'], string> = {
  small: 'small 87.5%',
  default: 'default 100%',
  large: 'large 115%',
  'extra-large': 'extra large 130%',
};

/** Stands in for Wealthfolio's Settings → Appearance: theme, mode, gain and loss colors, font and text size. */
function HostTheme({ value, onChange }: { value: DemoTheme; onChange: (next: DemoTheme) => void }) {
  const choice = <K extends keyof DemoTheme>(
    key: K,
    label: string,
    options: readonly DemoTheme[K][],
    labelOf: (option: DemoTheme[K]) => string = (option) => option,
  ) => (
    <div role="group" aria-label={label} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
      <span style={{ minWidth: 150 }}>{label}</span>
      {options.map((option) => (
        <button
          key={option}
          aria-pressed={value[key] === option}
          style={{ ...button, fontWeight: value[key] === option ? 700 : 400 }}
          onClick={() =>
            onChange(key === 'theme' ? withThemeId(value, option as DemoTheme['theme']) : { ...value, [key]: option })
          }
        >
          {labelOf(option)}
        </button>
      ))}
    </div>
  );

  return (
    <section style={box} aria-label="Host theme">
      <strong>Host theme</strong>
      {choice('theme', 'Theme', THEMES)}
      {choice('mode', 'Mode', MODES)}
      {choice('gain', 'Gain and loss colors', GAIN_COLORS)}
      {choice('font', 'Font', FONTS)}
      {choice('text', 'Text size', TEXT_SIZES, (size) => TEXT_SIZE_LABELS[size])}
    </section>
  );
}

export function DemoPanel({ current }: { current: string }) {
  const list = useStore(signIns);
  const latest = list.at(-1);
  const known = SCENARIOS.find((s) => s.id === current);
  const [theme, setTheme] = useState(() => themeFrom(new URLSearchParams(window.location.search)));
  const changeTheme = (next: DemoTheme) => {
    applyTheme(next);
    setTheme(next);
    const params = withTheme(new URLSearchParams(window.location.search), next).toString();
    window.history.replaceState(null, '', params ? `?${params}` : window.location.pathname);
  };
  const search = new URLSearchParams(window.location.search);
  const lang = search.get('lang');
  const locale = search.get('locale');
  const linkTo = (scenario: string) =>
    `?${withTheme(new URLSearchParams({ scenario, ...(lang && { lang }), ...(locale && { locale }) }), theme).toString()}`;

  return (
    <footer style={panel}>
      <HostTheme value={theme} onChange={changeTheme} />
      <DemoKey />
      <HostAccounts />
      {/* The web host's own return page hands the answer to the waiting tab and leaves nothing to paste. */}
      {latest && latest.redirectUrl !== WEB_RETURN && <FictionalBank signIn={latest} />}
      <nav style={box} aria-label="Demo scenarios">
        <strong>Demo scenarios</strong>
        <span>
          {known ? (
            <>
              <code>?scenario={known.id}</code>: {known.description}
            </>
          ) : (
            <>
              Unknown scenario <code>{current}</code>. Pick one below.
            </>
          )}
        </span>
        <ul style={{ margin: 0, paddingLeft: 18, columns: '2 320px', lineHeight: 1.8 }}>
          {SCENARIOS.map((s) => (
            <li key={s.id}>
              <a
                href={linkTo(s.id)}
                aria-current={s.id === current ? 'page' : undefined}
                style={{ color: 'var(--foreground)', fontWeight: s.id === current ? 700 : 400 }}
              >
                {s.title}
              </a>{' '}
              <code style={{ color: 'var(--muted-foreground)' }}>{s.id}</code>
            </li>
          ))}
        </ul>
      </nav>
    </footer>
  );
}
