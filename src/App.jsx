import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { getAddress } from 'viem';
import { About, Method } from './Pages.jsx';
import History from './History.jsx';
import { named, useRecord, vaultsIn } from './record.js';
import { askToNotify, canNotify, changes, loadWatch, notify, saveWatch, snapshot } from './watch.js';
import { short } from './format.js';
import { readInput } from './ask.js';
import { HOME, keepIn, wanted } from './links.js';
import { useDawn } from './dawn.js';
import Board from './Board.jsx';
import Exit from './Exit.jsx';
import Results from './Results.jsx';
import { CHAINS, checkChain, exitKey, findExits, marketBoard, readKey, receiptOf } from './engine/index.ts';

const EXAMPLE = '0x464C71f6c2F760DdA6093dCB91C24c39e5d6e18c'; // Aave's own treasury: a public institution, not a person
/** Aave's market, read the first time that it's shown. */
function useBoard(shown) {
  const [state, setState] = useState({});
  useEffect(() => {
    if (!shown || state.board) return undefined;
    let on = true;
    marketBoard(CHAINS[1]).then(
      (board) => on && setState({ board }),
      () => on && setState({ failed: true }),
    );
    return () => {
      on = false;
    };
  }, [shown, state.board]);
  return state;
}

const Mark = () => (
  <svg viewBox="0 0 32 20" width="38" height="24" aria-hidden="true">
    <path d="M7 10a9 9 0 0 1 18 0Z" fill="currentColor" />
    <path d="M0 10.500H32M8 11a8 8 0 0 0 16 0" stroke="currentColor" strokeWidth="1.700" fill="none" />
  </svg>
);

const VIEWS = { history: 'History', about: 'About', method: 'Method' };
const EVERY = 10 * 60 * 1000; // how often a watched address is checked again while the page is open

/** The check that an address bar asks for, or null if it names a page or nothing. */
const opens = (hash) => {
  const asked = readInput(hash);
  return asked?.key || asked?.owner || asked?.address ? asked : null;
};

/**
 * What the text is about: an address to check, and a promise of the vault or market that may be there instead.
 * An address can be either, and only the networks know which.
 */
async function understand(text) {
  const asked = readInput(text);
  if (!asked)
    throw new Error(
      'That isn’t an address. Paste one that starts with 0x, a link to a vault, or an ENS name such as name.eth.',
    );
  if (asked.key) return { key: asked.key };
  if (asked.owner) return { owner: getAddress(asked.owner.toLowerCase()), at: `address-${asked.owner}` };
  if (asked.asset) {
    const receipt = await receiptOf(asked.chain, asked.asset);
    if (!receipt) throw new Error(`Aave’s main market on ${asked.chain.name} doesn’t have that asset.`);
    return { key: exitKey({ chain: asked.chain.id, at: receipt }) };
  }
  const owner = getAddress((asked.address ?? (await (await import('./ens.js')).resolve(asked.name))).toLowerCase());
  const exit = findExits(owner).then(
    (keys) => keys.find((key) => readKey(key).chain === asked.near) ?? keys[0],
    () => null,
  );
  return { owner, at: owner, name: asked.name, exit };
}

/** Runs the check on every chain. Each reports as it goes, and one that fails doesn't stop the other. */
const scan = (owner, { onChain, onPositions, onResult }) =>
  Promise.all(
    Object.values(CHAINS).map(async (chain) => {
      onChain(chain, { status: 'looking' });
      try {
        await checkChain(chain, owner, {
          onPositions: (list, info) => {
            onChain(chain, { status: 'testing', ...info });
            onPositions(list);
          },
          onResult,
          vaults: vaultsIn(chain),
        });
        onChain(chain, { status: 'done' });
      } catch {
        onChain(chain, { status: 'failed' });
      }
    }),
  );

const FRESH = { owner: null, exit: null, chains: {}, positions: [], error: '' };

export default function App() {
  const [text, setText] = useState('');
  const [state, setState] = useState(FRESH);
  const [busy, setBusy] = useState(false);
  const live = useBoard(!state.owner && !state.exit && !opens(wanted()) && !VIEWS[wanted()]);
  useDawn();
  const run = useRef(0);
  const place = useRef(''); // what's shown, as the address bar names it
  const current = useRef(null);
  current.current = state.owner;

  const [watch, setWatch] = useState(loadWatch);
  const [news, setNews] = useState([]);
  const keep = useRef(watch);
  const hold = useCallback((w) => {
    keep.current = w;
    saveWatch(w);
    setWatch(w);
  }, []);

  /** Compares a finished check with the last one kept for a watched address, and keeps the new one. */
  const compare = useCallback(
    (owner, rows) => {
      const w = keep.current;
      if (w?.address !== owner) return [];
      const now = snapshot(rows);
      const lines = changes(w.seen, now);
      hold({ ...w, at: Date.now(), seen: { ...w.seen, ...now } });
      return lines;
    },
    [hold],
  );

  /** Shows one vault or market. Whatever check was running stops counting. */
  const openExit = useCallback((key) => {
    run.current += 1;
    keepIn(key);
    place.current = key;
    setBusy(false);
    setNews([]);
    setState({ ...FRESH, exit: key });
  }, []);

  const check = useCallback(
    async (input) => {
      const id = ++run.current;
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); // puts the phone's keyboard away
      window.scrollTo({ top: 0, behavior: 'smooth' });
      // Redrawing for every answer makes the page stutter, so answers are gathered and shown four times a second.
      const answers = new Map();
      let shown = 0;
      let timer = null;
      const mine = (change) => id === run.current && setState((s) => ({ ...s, ...change(s) }));
      const show = () => {
        clearTimeout(timer);
        timer = null;
        if (answers.size === shown) return;
        shown = answers.size;
        mine((s) => ({
          positions: s.positions.map((x) =>
            answers.has(x.p) && x.r.verdict === 'waiting' ? { p: x.p, r: answers.get(x.p) } : x,
          ),
        }));
      };
      setBusy(true);
      setNews([]);
      setState((s) => ({ ...s, error: '' }));
      try {
        const { key, owner, at, name, exit } = await understand(input);
        if (id !== run.current) return;
        if (key) {
          openExit(key);
          return;
        }
        keepIn(at);
        place.current = at;
        setState({ ...FRESH, owner, asked: name ?? owner });
        exit?.then((found) => found && id === run.current && openExit(found));
        await scan(owner, {
          onChain: (chain, info) =>
            mine((s) => ({ chains: { ...s.chains, [chain.id]: { ...s.chains[chain.id], ...info } } })),
          onPositions: (list) =>
            mine((s) => ({ positions: [...s.positions, ...list.map((p) => ({ p, r: { verdict: 'waiting' } }))] })),
          onResult: (p, r) => {
            answers.set(p, r);
            timer ??= setTimeout(show, 250);
          },
        });
        if (id === run.current)
          setNews(
            compare(
              owner,
              [...answers].map(([p, r]) => ({ p, r })),
            ),
          );
      } catch (e) {
        mine(() => ({ error: e.message }));
      } finally {
        show();
        if (id === run.current) setBusy(false);
      }
    },
    [compare, openExit],
  );

  // While the page is open, a watched address is checked again in the background and the page is updated in one go.
  useEffect(() => {
    if (!watch?.address) return undefined;
    const timer = setInterval(async () => {
      const id = run.current;
      const { address } = keep.current ?? {};
      if (!address || busyNow.current) return;
      const chains = {};
      const rows = new Map();
      await scan(address, {
        onChain: (chain, info) => {
          chains[chain.id] = { ...chains[chain.id], ...info };
        },
        onPositions: (list) => list.forEach((p) => rows.set(p, { verdict: 'unknown', why: 'node' })),
        onResult: (p, r) => rows.set(p, r),
      });
      if (Object.values(chains).some((c) => c.status === 'failed') || keep.current?.address !== address) return;
      const positions = [...rows].map(([p, r]) => ({ p, r }));
      const lines = compare(address, positions);
      if (lines.length) notify(lines);
      if (id === run.current && !busyNow.current && current.current === address) {
        setState((s) => ({ ...s, chains, positions }));
        if (lines.length) setNews(lines);
      }
    }, EVERY);
    return () => clearInterval(timer);
  }, [watch?.address, compare]);
  const busyNow = useRef(false);
  busyNow.current = busy;

  const toggleWatch = () => {
    if (watch?.address === state.owner) {
      hold(null);
      return;
    }
    askToNotify().finally(() => setWatch((w) => (w ? { ...w } : w))); // shows the right hint once the person has answered
    hold({ address: state.owner, asked: state.asked, at: Date.now(), seen: snapshot(state.positions) });
  };

  // The part of the address after # is a page, a deposit address or an exit, so all of them can be shared and Back works.
  const [view, setView] = useState('check');
  useEffect(() => {
    const go = () => {
      const hash = wanted();
      setView(VIEWS[hash] ? hash : 'check');
      window.scrollTo(0, 0);
      const asked = opens(hash);
      if (asked && hash.toLowerCase() !== place.current?.toLowerCase()) {
        setText(asked.key ? readKey(asked.key).at : (asked.owner ?? asked.address));
        check(hash);
      } else if (!hash && place.current) {
        run.current += 1;
        place.current = '';
        setText('');
        setBusy(false);
        setNews([]);
        setState(FRESH);
      }
    };
    // The page of a vault is two folders down, so its links would load the app again. They only change what's shown.
    const stay = (e) => {
      const link = e.target.closest('a');
      if (link?.href.split('#')[0] !== HOME || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      if (link.href !== window.location.href) window.history.pushState(null, '', link.href);
      go();
    };
    go();
    document.addEventListener('click', stay);
    window.addEventListener('popstate', go);
    return () => {
      document.removeEventListener('click', stay);
      window.removeEventListener('popstate', go);
    };
  }, [check]);

  const { owner, exit, chains, positions, error } = state;
  const past = useRecord(view === 'history' || Boolean(owner || exit));
  const followed = exit && past.record?.byKey.get(exit.replace('-', ':'));
  const watching = Boolean(owner) && watch?.address === owner;
  const tab = (id, href, name) => (
    <a href={href} aria-current={view === id ? 'page' : undefined}>
      {name}
    </a>
  );
  return (
    <>
      <header className="top">
        <a className="brand" href={HOME}>
          <Mark />
          Akhet
        </a>
        <nav aria-label="Pages">
          {tab('check', `${HOME}#${(owner || exit) && place.current ? place.current : ''}`, 'Check')}
          {Object.entries(VIEWS).map(([id, name]) => (
            <Fragment key={id}>{tab(id, `${HOME}#${id}`, name)}</Fragment>
          ))}
        </nav>
      </header>
      <main>
        <div hidden={view !== 'check'}>
          <section className="ask">
            <h1 className="unseen">
              {exit
                ? `Could you leave ${followed ? named(followed) : 'this vault'} today?`
                : 'How much of your DeFi deposits could you withdraw right now?'}
            </h1>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (text.trim()) check(text);
              }}
            >
              <div className="field">
                <input
                  id="address"
                  aria-label="Ethereum or Base address, ENS name or vault link"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Address, ENS name or vault link"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck="false"
                  aria-invalid={Boolean(error)}
                />
                <button type="submit" disabled={busy}>
                  {busy ? 'Checking' : 'Check'}
                </button>
              </div>
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              {watch && !owner && !exit && (
                <p className="hint">
                  You’re watching {watch.asked && !watch.asked.startsWith('0x') ? watch.asked : short(watch.address)},
                  last checked{' '}
                  {new Date(watch.at).toLocaleString('en-GB', {
                    day: 'numeric',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                  .{' '}
                  <button
                    type="button"
                    className="link"
                    disabled={busy}
                    onClick={() => {
                      setText(watch.asked || watch.address);
                      check(watch.asked || watch.address);
                    }}
                  >
                    Check it now
                  </button>{' '}
                  <button type="button" className="link" onClick={() => hold(null)}>
                    Stop watching
                  </button>
                </p>
              )}
              {watching && !busy && (
                <p className="hint">
                  Watching. This page checks again every 10 minutes while it’s open
                  {canNotify() ? ' and sends a notification if an exit changes' : ', and shows here if an exit changes'}
                  . Next time you visit, it tells you what changed.
                </p>
              )}
              {!owner && !exit && !watch && (
                <p className="hint">
                  See how much of your DeFi deposits you could withdraw right now, or test a vault before you put money
                  in it. No wallet, nothing to sign.{' '}
                  <button
                    type="button"
                    className="link"
                    disabled={busy}
                    onClick={() => {
                      setText(EXAMPLE);
                      check(EXAMPLE);
                    }}
                  >
                    Try Aave’s treasury
                  </button>
                </p>
              )}
            </form>
          </section>
          {owner ? (
            <Results
              key={owner}
              owner={owner}
              asked={state.asked}
              chains={chains}
              positions={positions}
              busy={busy}
              onAgain={() => check(owner)}
              record={past.record}
              watching={watching}
              news={news}
              onWatch={toggleWatch}
            />
          ) : exit ? (
            <Exit key={exit} id={exit} record={past.record} />
          ) : (
            <Board {...live} />
          )}
        </div>
        {view === 'history' && <History {...past} />}
        {view === 'about' && <About />}
        {view === 'method' && <Method />}
      </main>
      <footer>
        <p>
          Built by <a href="https://joaodiniscosta.github.io/portfolio/">João Dinis Costa</a>.{' '}
          <a href="https://github.com/joaodiniscosta/akhet">Source code</a>. <a href={`${HOME}v/`}>All vaults</a>
        </p>
        <p>Not financial advice.</p>
      </footer>
    </>
  );
}
