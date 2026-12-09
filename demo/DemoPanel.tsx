import { useState, type CSSProperties } from 'react';
import { codeFor, signIns, type DemoSignIn } from './mock-context';
import { SCENARIOS } from './scenarios';
import { useStore } from './store';

const panel: CSSProperties = {
  maxWidth: 1280,
  margin: '0 auto',
  padding: '0 32px 120px',
  fontSize: 12,
  color: '#151515',
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
};
const box: CSSProperties = {
  border: '1px dashed #8d8a78',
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
  border: '1px solid #8d8a78',
  background: '#ffffff',
  color: '#151515',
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
          Authorise
        </button>
        <button style={button} onClick={() => reply({ error: 'access_denied' })}>
          Refuse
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

export function DemoPanel({ current }: { current: string }) {
  const list = useStore(signIns);
  const latest = list.at(-1);
  const known = SCENARIOS.find((s) => s.id === current);

  return (
    <footer style={panel}>
      {latest && <FictionalBank signIn={latest} />}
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
                href={`?scenario=${s.id}`}
                aria-current={s.id === current ? 'page' : undefined}
                style={{ color: '#234e78', fontWeight: s.id === current ? 700 : 400 }}
              >
                {s.title}
              </a>{' '}
              <code style={{ color: '#6b6a5e' }}>{s.id}</code>
            </li>
          ))}
        </ul>
      </nav>
    </footer>
  );
}
