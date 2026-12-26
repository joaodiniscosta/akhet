import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { createPublicClient, defineChain, fallback, getAddress, http, isAddress } from 'viem';
import { About, Method } from './Pages.jsx';
import Board from './Board.jsx';
import Results from './Results.jsx';
import { CHAINS, checkChain, marketBoard } from './engine/index.js';

const EXAMPLE = '0x464C71f6c2F760DdA6093dCB91C24c39e5d6e18c'; // Aave's own treasury: a public institution, not a person
const ENS = defineChain({
  id: 1, name: 'Ethereum', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [] } },
  contracts: { ensUniversalResolver: { address: '0xeeeeeeee14d718c2b47d9923deab1335e144eeee', blockCreated: 23085558 } },
});

async function resolve(text) {
  const input = text.trim();
  if (isAddress(input, { strict: false })) return getAddress(input.toLowerCase());
  if (!/^[^\s/]+\.[a-z]+$/i.test(input)) throw new Error('That isn’t an address. Paste one that starts with 0x, or an ENS name such as name.eth.');
  const { normalize } = await import('viem/ens');
  const client = createPublicClient({ chain: ENS, transport: fallback(CHAINS[1].nodes.map((n) => http(n.url))) });
  const found = await client.getEnsAddress({ name: normalize(input) }).catch((e) => {
    if (e.walk?.((x) => x.name === 'ContractFunctionRevertedError')) return null;
    throw new Error('The name couldn’t be looked up right now. Try again, or paste the address.');
  });
  if (!found) throw new Error(`${input} doesn’t point to an address.`);
  return found;
}

function useBoard() {
  const [state, setState] = useState({});
  useEffect(() => {
    let on = true;
    marketBoard(CHAINS[1]).then((board) => on && setState({ board }), () => on && setState({ failed: true }));
    return () => { on = false; };
  }, []);
  return state;
}

const Mark = () => (
  <svg viewBox="0 0 32 20" width="38" height="24" aria-hidden="true"><path d="M7 10a9 9 0 0 1 18 0Z" fill="currentColor" /><path d="M0 10.500H32M8 11a8 8 0 0 0 16 0" stroke="currentColor" strokeWidth="1.700" fill="none" /></svg>
);

const VIEWS = { about: 'About', method: 'Method' };
const readHash = () => { try { return decodeURIComponent(window.location.hash.slice(1)); } catch { return ''; } };

const FRESH = { owner: null, chains: {}, positions: [], error: '' };

export default function App() {
  const [text, setText] = useState('');
  const [state, setState] = useState(FRESH);
  const [busy, setBusy] = useState(false);
  const live = useBoard();
  const run = useRef(0);

  const check = useCallback(async (input) => {
    const id = ++run.current;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); // puts the phone's keyboard away
    window.scrollTo({ top: 0, behavior: 'smooth' });
    // Redrawing for every answer makes the page stutter, so answers are gathered and shown four times a second.
    const news = new Map();
    let timer = null;
    const show = () => {
      clearTimeout(timer); timer = null;
      if (!news.size) return;
      const batch = new Map(news); news.clear();
      mine((s) => ({ positions: s.positions.map((x) => (batch.has(x.p) ? { p: x.p, r: batch.get(x.p) } : x)) }));
    };
    const mine = (change) => id === run.current && setState((s) => ({ ...s, ...change(s) }));
    setBusy(true);
    setState((s) => ({ ...s, error: '' }));
    try {
      const owner = await resolve(input);
      if (id !== run.current) return;
      window.history.replaceState(null, '', `#${owner}`);
      setState({ ...FRESH, owner, asked: input.trim() });
      await Promise.all(Object.values(CHAINS).map(async (chain) => {
        const say = (info) => mine((s) => ({ chains: { ...s.chains, [chain.id]: { ...s.chains[chain.id], ...info } } }));
        say({ status: 'looking' });
        try {
          await checkChain(chain, owner, {
            onPositions: (list, info) => {
              say({ status: 'testing', ...info });
              mine((s) => ({ positions: [...s.positions, ...list.map((p) => ({ p, r: { verdict: 'waiting' } }))] }));
            },
            onResult: (p, r) => { news.set(p, r); timer ??= setTimeout(show, 250); },
          });
          say({ status: 'done' });
        } catch { say({ status: 'failed' }); }
      }));
    } catch (e) {
      mine(() => ({ error: e.message }));
    } finally {
      show();
      if (id === run.current) setBusy(false);
    }
  }, []);

  // The part of the address after # is either a page or a deposit address, so both can be shared and Back works.
  const [view, setView] = useState('check');
  const current = useRef(null);
  current.current = state.owner;
  useEffect(() => {
    const go = () => {
      const hash = readHash();
      setView(VIEWS[hash] ? hash : 'check');
      window.scrollTo(0, 0);
      if (isAddress(hash, { strict: false }) && hash.toLowerCase() !== current.current?.toLowerCase()) { setText(hash); check(hash); }
    };
    go();
    window.addEventListener('hashchange', go);
    return () => window.removeEventListener('hashchange', go);
  }, [check]);

  const { owner, chains, positions, error } = state;
  const tab = (id, href, name) => <a href={href} aria-current={view === id ? 'page' : undefined}>{name}</a>;
  return (
    <>
      <header className="top">
        <a className="brand" href="./"><Mark />Akhet</a>
        <nav aria-label="Pages">{tab('check', owner ? `#${owner}` : '#', 'Check')}{Object.entries(VIEWS).map(([id, name]) => <Fragment key={id}>{tab(id, `#${id}`, name)}</Fragment>)}</nav>
      </header>
      <main>
        <div hidden={view !== 'check'}>
          <section className="ask">
            <h1 className="unseen">How much of your DeFi deposits could you withdraw right now?</h1>
            <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) check(text); }}>
              <div className="field">
                <input id="address" aria-label="Ethereum or Base address, or ENS name" value={text} onChange={(e) => setText(e.target.value)} placeholder="Address or ENS name" autoComplete="off" autoCapitalize="none" spellCheck="false" aria-invalid={Boolean(error)} />
                <button type="submit" disabled={busy}>{busy ? 'Checking' : 'Check'}</button>
              </div>
              {error && <p className="error" role="alert">{error}</p>}
              {!owner && <p className="hint">See how much of your DeFi deposits you could withdraw right now. No wallet, nothing to sign. <button type="button" className="link" disabled={busy} onClick={() => { setText(EXAMPLE); check(EXAMPLE); }}>Try Aave’s treasury</button></p>}
            </form>
          </section>
          {owner ? <Results key={owner} owner={owner} asked={state.asked} chains={chains} positions={positions} busy={busy} onAgain={() => check(owner)} /> : <Board {...live} />}
        </div>
        {view === 'about' && <About />}
        {view === 'method' && <Method />}
      </main>
      <footer>
        <p>Built by <a href="https://joaodiniscosta.github.io/portfolio/">João Dinis Costa</a>. <a href="https://github.com/joaodiniscosta/akhet">Source code</a></p>
        <p>Not financial advice.</p>
      </footer>
    </>
  );
}
