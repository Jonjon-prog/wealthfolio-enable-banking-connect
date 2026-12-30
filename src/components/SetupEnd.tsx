import { useNumberFormatting } from '@wealthfolio/ui';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import {
  END_MS,
  endColor,
  endNote,
  endSentence,
  endTitle,
  flightDelay,
  guideEnding,
  LAND_MS,
  landDelay,
  leftIn,
  MESSAGE_MS,
  openingMs,
  openMs,
  pillSpot,
  pillsOf,
  type EndAccount,
  type Ending,
} from '../lib/setup-end';
import { toTop } from './to-top';

type Color = ReturnType<typeof endColor>;

/** What the end screen changes on the overview under it. */
export interface EndView {
  /** The end screen covers the page, which cannot be used meanwhile. */
  covered: boolean;
  /** Nothing may move: the overview only fades in. */
  calm: boolean;
  /** What the pills still hold of each Wealthfolio account's total. */
  left?: ReadonlyMap<string, number>;
  /** The width of each number once complete, so nothing moves around the pill as it goes up. */
  widths?: ReadonlyMap<string, number>;
  /** When the line of each account that receives a pill lights up. */
  landing?: { color: Color; delays: ReadonlyMap<string, number> };
  /** The line of a bank account, by uid, for its pill to find it. */
  row: (uid: string, line: HTMLElement | null) => void;
}

interface Point {
  x: number;
  y: number;
}

/** `start` holds the first shape of the circle, for the next one to grow from. */
type Phase = 'start' | 'grow' | 'message' | 'open';

interface Running {
  ending: Ending;
  color: Color;
  phase: Phase;
  /** The middle of the import's step in the header, where the screen starts from. */
  from: Point;
  page: { width: number; height: number; rem: number };
}

interface Pills {
  own: EndAccount[];
  rest: number;
  /** What each one still holds. */
  left: number[];
  /** The width of each number once complete, so nothing moves around the pill as it goes up. */
  widths: ReadonlyMap<string, number>;
  /** How far each one flies, and its width as it leaves. */
  flights?: Array<Point & { width: number }>;
}

/** What a pill never lands on, on the line of the number. */
const NOT_OVER = '.ebs-line-l strong,.ebs-line-l span,.ebs-tags,.ebs-act,.ebs-last';
/** What would scroll the page under the screen, whose accounts the pills aim at. */
const SCROLL_KEYS = [' ', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'];

const middle = (box: DOMRect): Point => ({ x: box.left + box.width / 2, y: box.top + box.height / 2 });

/** The middle of an element of the end screen where the layout sets it, whatever moves it meanwhile. */
function restingAt(element: HTMLElement, within: HTMLElement): Point {
  let [x, y] = [element.offsetWidth / 2, element.offsetHeight / 2];
  for (let e: HTMLElement | null = element; e && e !== within; e = e.offsetParent as HTMLElement | null) {
    x += e.offsetLeft;
    y += e.offsetTop;
  }
  return { x, y };
}

/** How far each pill flies: to the number of its account, on the overview under the screen. */
function flightsOf(own: EndAccount[], rows: ReadonlyMap<string, HTMLElement>, screen: HTMLElement) {
  const rtl = getComputedStyle(screen).direction === 'rtl';
  const gap = 0.625 * parseFloat(getComputedStyle(document.documentElement).fontSize);
  return [...screen.querySelectorAll<HTMLElement>('.ebs-end-pill.own')].map((pill, i) => {
    const line = rows.get(own[i].uid);
    const count = line?.querySelector('.ebs-cnt');
    const width = pill.offsetWidth;
    if (!line || !count) return { x: 0, y: 0, width };
    const to = pillSpot({
      count: count.getBoundingClientRect(),
      row: line.getBoundingClientRect(),
      around: [...line.querySelectorAll(NOT_OVER)].map((e) => e.getBoundingClientRect()),
      size: { width, height: pill.offsetHeight },
      gap,
      rtl,
    });
    const at = restingAt(pill, screen);
    return { x: to.x - at.x, y: to.y - at.y, width };
  });
}

function primaryOf(root: HTMLElement) {
  const probe = document.createElement('i');
  // Mixed with itself, any notation of the theme comes back in sRGB.
  probe.style.color = 'color-mix(in srgb,var(--primary) 100%,var(--primary))';
  root.append(probe);
  const { color } = getComputedStyle(probe);
  probe.remove();
  return color;
}

/** What the pills aim at: once it changes, the overview is shown as it is. */
const aimedAt = ({ connections, stats, busy, waiting, leftOpen, accountNames, warningFor }: BankSync) =>
  JSON.stringify([
    connections.map(({ sessionId, validUntil, accounts }) => [sessionId, validUntil, accounts]),
    // Read again on return: a longer name or the tag of Spending can move the lines.
    connections.flatMap(({ accounts }) =>
      accounts.map(({ accountId }) => accountId && [accountNames.get(accountId), !!warningFor(accountId)]),
    ),
    stats,
    busy,
    waiting,
    leftOpen,
  ]);

/**
 * The end of the setup guide, from the click on Finish to the overview: `start` is that click, in a guide reopened as
 * in the first one, with or without an import. Three seconds at most,
 * that a click or Escape cuts short, and so does any change the pills could miss: a timer ends it, never the end of a
 * motion, which a hidden page may hold back.
 */
export function useSetupEnd(
  app: BankSync,
  visit: unknown,
  page: RefObject<HTMLElement | null>,
): { start: () => void; view: EndView; screen: ReactNode } {
  const { text } = useI18n();
  const { formatDecimal } = useNumberFormatting();
  const [running, setRunning] = useState<Running>();
  const [pills, setPills] = useState<Pills>();
  const [landing, setLanding] = useState<EndView['landing']>();
  const [calm, setCalm] = useState(false);
  const [said, setSaid] = useState('');
  // Leaving the overview ends it, or it would fade in again at each return.
  if (calm && app.view !== 'overview') setCalm(false);
  const rows = useRef(new Map<string, HTMLElement>());
  const back = useRef<HTMLDivElement>(null);
  const front = useRef<HTMLDivElement>(null);
  const toFocus = useRef(false);
  /** Whether the end plays, known at once: React may render its end after a timer that was due. */
  const playing = useRef(false);

  const covered = running !== undefined;
  const inGuide = running?.phase === 'start' || running?.phase === 'grow';

  const close = () => {
    playing.current = false;
    setRunning(undefined);
    setPills(undefined);
    toFocus.current = true;
  };
  /** Cut short: the overview as it is, at once. */
  const stop = () => {
    if (!playing.current) return;
    close();
    setLanding(undefined);
    if (inGuide && app.view === 'guide') app.finishImport('shown');
  };
  // The timers and the listeners outlive the render that set them.
  const latest = useRef({ app, close, stop });
  useLayoutEffect(() => {
    latest.current = { app, close, stop };
  });

  const start = () => {
    const root = page.current;
    const ending = guideEnding(app);
    if (running || !root || !ending) return;
    setSaid(text(endSentence(ending, formatDecimal(ending.total, { maximumFractionDigits: 0 }))));
    if (window.matchMedia?.('(prefers-reduced-motion:reduce)').matches) {
      setCalm(true);
      toFocus.current = true;
      app.finishImport('told');
      return;
    }
    const { documentElement: html } = document;
    const size = {
      width: html.clientWidth,
      height: window.innerHeight,
      rem: parseFloat(getComputedStyle(html).fontSize),
    };
    const step = root.querySelector('.ebs-gh-node:last-child .ebs-gh-bub');
    const from = step ? middle(step.getBoundingClientRect()) : { x: 0, y: 0 };
    const first: Running = { ending, color: endColor(primaryOf(root)), phase: 'start', from, page: size };
    playing.current = true;
    flushSync(() => setRunning(first));
    // The first shape has to be drawn for the circle to grow from it.
    back.current?.getBoundingClientRect();
    front.current?.focus({ preventScroll: true });
    setRunning({ ...first, phase: 'grow' });
  };

  useEffect(() => {
    if (!said) return;
    const timer = setTimeout(() => setSaid(''), END_MS);
    return () => clearTimeout(timer);
  }, [said]);

  const ending = running?.ending;
  const color = running?.color;
  useEffect(() => {
    if (!ending || !color) return;
    let own: EndAccount[] = [];
    let frame = 0;
    const to = (phase: Phase) => setRunning((r) => r && { ...r, phase });

    const message = () => {
      if (!playing.current) return;
      flushSync(() => {
        latest.current.app.finishImport('shown');
        to('message');
      });
      if (!playing.current) return;
      // The overview is there, under the screen: which accounts it shows, then where their pills go.
      toTop(page.current);
      const widths = new Map<string, number>();
      for (const [uid, line] of rows.current) {
        const box = line.querySelector('.ebs-cnt')?.getBoundingClientRect();
        if (box?.width && box.top >= 0 && box.bottom <= window.innerHeight) widths.set(uid, box.width);
      }
      const chosen = pillsOf(ending.accounts, new Set(widths.keys()));
      own = chosen.own;
      const next: Pills = { ...chosen, left: own.map((a) => a.imported), widths };
      flushSync(() => setPills(next));
      if (front.current) setPills({ ...next, flights: flightsOf(own, rows.current, front.current) });
    };

    const open = () => {
      if (!playing.current) return;
      to('open');
      if (!own.length) return;
      setLanding({ color, delays: new Map(own.map(({ uid }, i) => [uid, landDelay(i)])) });
      const since = performance.now();
      const count = () => {
        const left = own.map((a, i) => leftIn(a.imported, i, performance.now() - since));
        setPills((p) => (p && p.left.some((n, i) => n !== left[i]) ? { ...p, left } : p));
        if (left.some((n) => n > 0)) frame = requestAnimationFrame(count);
      };
      frame = requestAnimationFrame(count);
    };

    const timers = [
      setTimeout(message, MESSAGE_MS),
      setTimeout(open, openMs(ending.total > 0)),
      setTimeout(() => latest.current.close(), END_MS),
    ];
    return () => {
      timers.forEach(clearTimeout);
      cancelAnimationFrame(frame);
    };
  }, [ending, color, page]);

  // The light of the last line outlives the screen by a moment.
  useEffect(() => {
    if (!landing) return;
    const timer = setTimeout(() => setLanding(undefined), Math.max(0, ...landing.delays.values()) + LAND_MS);
    return () => clearTimeout(timer);
  }, [landing]);

  // Whatever moves the accounts or their numbers, or takes the page away.
  const elsewhere = covered && app.view !== (inGuide ? 'guide' : 'overview');
  const aim = covered ? aimedAt(app) : undefined;
  const aimed = useRef<{ aim: string | undefined; visit: unknown }>({ aim, visit });
  useLayoutEffect(() => {
    const was = aimed.current;
    aimed.current = { aim, visit };
    if (!covered) return;
    if (elsewhere || visit !== was.visit || (was.aim !== undefined && was.aim !== aim)) latest.current.stop();
  }, [covered, elsewhere, aim, visit]);

  useEffect(() => {
    const screen = front.current;
    if (!covered || !screen) return;
    const { innerWidth: width, innerHeight: height } = window;
    const resized = () => {
      if (window.innerWidth !== width || window.innerHeight !== height) latest.current.stop();
    };
    const hidden = () => document.hidden && latest.current.stop();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') latest.current.stop();
      else if (SCROLL_KEYS.includes(e.key)) e.preventDefault();
    };
    const still = (e: Event) => e.preventDefault();
    window.addEventListener('resize', resized);
    document.addEventListener('visibilitychange', hidden);
    document.addEventListener('keydown', key);
    screen.addEventListener('wheel', still, { passive: false });
    screen.addEventListener('touchmove', still, { passive: false });
    return () => {
      window.removeEventListener('resize', resized);
      document.removeEventListener('visibilitychange', hidden);
      document.removeEventListener('keydown', key);
      screen.removeEventListener('wheel', still);
      screen.removeEventListener('touchmove', still);
    };
  }, [covered]);

  // Once the overview can be used, it shows from its top, where the band tells what came, and the focus goes to its
  // title, unless the user is elsewhere in Wealthfolio.
  useLayoutEffect(() => {
    if (covered || !toFocus.current) return;
    toFocus.current = false;
    if (app.view !== 'overview') return;
    toTop(page.current);
    if (document.hasFocus()) page.current?.querySelector('h1')?.focus({ preventScroll: true });
  }, [covered, app.view, page]);

  const row = useCallback((uid: string, line: HTMLElement | null) => {
    if (line) rows.current.set(uid, line);
    else rows.current.delete(uid);
  }, []);
  const held = new Map<string, number>();
  pills?.own.forEach(({ accountId }, i) => held.set(accountId, (held.get(accountId) ?? 0) + pills.left[i]));

  return {
    start,
    view: { row, covered, calm, landing, widths: pills?.widths, ...(held.size > 0 && { left: held }) },
    screen: (
      <>
        <p className="ebs-sr" role="status">
          {said}
        </p>
        {running && <EndScreen running={running} pills={pills} back={back} front={front} onSkip={() => stop()} />}
      </>
    ),
  };
}

const TITLE_REM = 3.25;

/** The shape of the cover: a circle that grows over the guide, all of the page, then a hole that opens in it. */
function cover({ phase, from, page: { width, height, rem } }: Running) {
  if (phase === 'start') return `circle(1.5rem at ${from.x}px ${from.y}px)`;
  if (phase === 'grow') {
    const radius = Math.hypot(Math.max(from.x, width - from.x), Math.max(from.y, height - from.y));
    return `circle(${Math.ceil(radius)}px at ${from.x}px ${from.y}px)`;
  }
  const [x, y] = [width / 2, Math.min(height / 2, 20 * rem)];
  // The overview may have no scrollbar where the guide had one, so the cover goes past the page as it was.
  const [right, bottom] = [2 * width, 2 * height];
  const r = phase === 'open' ? Math.ceil(Math.hypot(x, height - y) + 2 * rem) : 0.1;
  const hole = `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
  return `path(evenodd,"M${-width} 0L${right} 0L${right} ${bottom}L${-width} ${bottom}Z${hole}")`;
}

function EndScreen({
  running,
  pills,
  back,
  front,
  onSkip,
}: {
  running: Running;
  pills: Pills | undefined;
  back: RefObject<HTMLDivElement | null>;
  front: RefObject<HTMLDivElement | null>;
  onSkip: () => void;
}) {
  const { t, text } = useI18n();
  const { formatDecimal } = useNumberFormatting();
  const number = (n: number) => formatDecimal(n, { maximumFractionDigits: 0 });
  const { ending, color, phase } = running;
  const open = phase === 'open';
  const clipPath = cover(running);
  /** When a pill appears, then, once the overview opens, when it goes. */
  const appears = (i: number, gone: number) => `${360 + 30 * i}ms${open ? `,${gone}ms` : ''}`;
  const lines = (pills?.own.length ?? 0) + (pills?.rest ? 1 : 0);
  /** A sentence, on its own line, rather than a number after the title. */
  const apart = ending.known || ending.idle !== undefined;

  return (
    <>
      <div
        ref={back}
        className={`ebs-end-bg ${color} ${phase}`}
        style={{ clipPath, ...(open && { transitionDuration: `${openingMs(ending.total > 0)}ms` }) }}
      />
      <div
        ref={front}
        className={`ebs-end ${color} ${phase}`}
        tabIndex={-1}
        // The second click of a double-click on Finish is not one on the screen.
        onClick={(e) => e.detail < 2 && onSkip()}
      >
        {(phase === 'message' || open) && (
          <div
            className="ebs-end-m"
            aria-hidden="true"
            // The title in the middle, or higher where the pills would not fit under it.
            style={{ top: `max(1rem,min(50%,20rem,100% - ${TITLE_REM + 1.75 + 2 * lines}rem) - ${TITLE_REM}rem)` }}
          >
            <div className="ebs-end-h">
              <span className="ebs-end-tick">
                <svg viewBox="0 0 24 24">
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
              </span>
              <p>
                <strong>{text(endTitle(ending))}</strong>{' '}
                <span className={apart ? 'ebs-end-n own' : 'ebs-end-n'}>
                  {!apart && <span className="ebs-end-dot">· </span>}
                  {text(endNote(ending, number(ending.total)))}
                </span>
              </p>
            </div>
            {pills?.own.map(({ uid }, i) => {
              const flight = pills.flights?.[i];
              const n = pills.left[i];
              return (
                <span
                  key={uid}
                  className="ebs-end-pill own"
                  style={{
                    animationDelay: appears(i, 1_540),
                    ...(flight && { minWidth: flight.width }),
                    ...(open && {
                      transform: flight && `translate(${flight.x}px,${flight.y}px)`,
                      transitionDelay: `${flightDelay(i)}ms`,
                    }),
                  }}
                >
                  {n ? t('guide.import.added', { number: number(n) }) : number(0)}
                </span>
              );
            })}
            {!!pills?.rest && (
              <span className="ebs-end-pill" style={{ animationDelay: appears(pills.own.length, 0) }}>
                {t('guide.import.added', { number: number(pills.rest) })}
              </span>
            )}
          </div>
        )}
      </div>
    </>
  );
}
