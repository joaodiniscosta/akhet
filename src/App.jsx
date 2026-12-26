import { useCallback, useEffect, useRef, useState } from 'react';
import { createPublicClient, defineChain, fallback, getAddress, http, isAddress } from 'viem';
import Board from './Board.jsx';
import Results from './Results.jsx';
import { CHAINS, checkChain, marketBoard } from './engine/index.js';

const REPO = 'https://github.com/joaodiniscosta/akhet';
const EXAMPLE = '0x464C71f6c2F760DdA6093dCB91C24c39e5d6e18c'; // Aave's own treasury: a public institution, not a person
const ENS = defineChain({
  id: 1, name: 'Ethereum', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [] } },
  contracts: { ensUniversalResolver: { address: '0xeeeeeeee14d718c2b47d9923deab1335e144eeee', blockCreated: 23085558 } },
});
const STUDY = [['Under $1,000', 349, 21], ['$1,000 to $10,000', 278, 22], ['$10,000 to $100,000', 378, 38], ['$100,000 to $1 million', 407, 58], ['Over $1 million', 217, 69]];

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

const FRESH = { owner: null, chains: {}, positions: [], error: '' };

export default function App() {
  const [text, setText] = useState('');
  const [state, setState] = useState(FRESH);
  const [busy, setBusy] = useState(false);
  const live = useBoard();
  const run = useRef(0);

  const check = useCallback(async (input) => {
    const id = ++run.current;
    const mine = (change) => id === run.current && setState((s) => ({ ...s, ...change(s) }));
    setBusy(true);
    setState((s) => ({ ...s, error: '' }));
    try {
      const owner = await resolve(input);
      if (id !== run.current) return;
      window.history.replaceState(null, '', `#${owner}`);
      setState({ ...FRESH, owner });
      await Promise.all(Object.values(CHAINS).map(async (chain) => {
        const say = (info) => mine((s) => ({ chains: { ...s.chains, [chain.id]: { ...s.chains[chain.id], ...info } } }));
        say({ status: 'looking' });
        try {
          await checkChain(chain, owner, {
            onPositions: (list, info) => {
              say({ status: 'testing', ...info });
              mine((s) => ({ positions: [...s.positions, ...list.map((p) => ({ p, r: { verdict: 'waiting' } }))] }));
            },
            onResult: (p, r) => mine((s) => ({ positions: s.positions.map((x) => (x.p === p ? { p, r } : x)) })),
          });
          say({ status: 'done' });
        } catch { say({ status: 'failed' }); }
      }));
    } catch (e) {
      mine(() => ({ error: e.message }));
    } finally {
      if (id === run.current) setBusy(false);
    }
  }, []);

  useEffect(() => {
    let linked = '';
    try { linked = decodeURIComponent(window.location.hash.slice(1)); } catch { /* a broken link is no link */ }
    if (isAddress(linked, { strict: false })) { setText(linked); check(linked); }
  }, [check]);

  const { owner, chains, positions, error } = state;
  return (
    <>
      <header className="top">
        <a className="brand" href="./"><Mark />Akhet</a>
        <nav><a href="#method" onClick={(e) => { e.preventDefault(); document.getElementById('method').scrollIntoView(); }}>Method</a><a href={REPO}>Source code</a></nav>
      </header>
      <main>
        <section className={`ask${owner ? ' is-small' : ''}`}>
          <h1>Your balance is a promise. See how much of it you could withdraw right now.</h1>
          <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) check(text); }}>
            <label htmlFor="address">Ethereum or Base address</label>
            <div className="field">
              <input id="address" value={text} onChange={(e) => setText(e.target.value)} placeholder="0x… or name.eth" autoComplete="off" autoCapitalize="none" spellCheck="false" aria-describedby="promise" aria-invalid={Boolean(error)} />
              <button type="submit" disabled={busy}>{busy ? 'Checking' : 'Check deposits'}</button>
            </div>
            {error && <p className="error" role="alert">{error}</p>}
            <p id="promise">Akhet simulates withdrawing every deposit it finds in Aave, Spark and standard vaults. You don’t connect a wallet or sign anything. <button type="button" className="link" disabled={busy} onClick={() => { setText(EXAMPLE); check(EXAMPLE); }}>Try it with Aave’s treasury</button></p>
          </form>
        </section>

        {owner ? <Results key={owner} owner={owner} chains={chains} positions={positions} busy={busy} onAgain={() => check(owner)} /> : <Board {...live} />}

        <section className="split" aria-labelledby="study-title">
          <div>
            <h2 id="study-title">The larger the deposit, the more often it’s stuck</h2>
            <p>Vaults and lending markets lend your deposit out. When too many people leave at once, the balance on your screen stays the same, but the withdrawal fails.</p>
            <p>On 25 December 2026, an early version of this simulation ran on 1,629 deposits in 201 Morpho vaults on Ethereum and Base. 208 couldn’t leave in full.</p>
          </div>
          <div>
            <table className="study">
              <thead><tr><th scope="col">Deposit size</th><th scope="col" className="n">Tested</th><th scope="col" className="n">Stuck</th><th scope="col" className="n">Share</th></tr></thead>
              <tbody>{STUDY.map(([size, tested, stuck]) => <tr key={size}><th scope="row">{size}</th><td className="n">{tested}</td><td className="n">{stuck}</td><td className="n strong">{Math.round((stuck / tested) * 100)}%</td></tr>)}</tbody>
            </table>
            <p className="small">Vaults holding over $10,000, up to ten deposits each: the five largest, and five at random among the first sixty listed. Large deposits are over-represented.</p>
          </div>
        </section>

        <section className="method" id="method" aria-labelledby="method-title">
          <h2 id="method-title">How it knows</h2>
          <ol>
            <li><h3>It finds your deposits</h3><p>It reads the tokens the address holds, and every receipt from the main Aave and Spark markets. Then it asks each contract whether it’s a vault share or a market receipt.</p></li>
            <li><h3>It tries to leave</h3><p>A node runs the real withdrawal from your address, in a simulation that changes nothing. If the contract refuses, Akhet searches for the most that would get through.</p></li>
            <li><h3>It counts the money</h3><p>It measures the tokens that arrive instead of trusting what the contract reports. A contract that says it paid and didn’t is caught.</p></li>
            <li><h3>It asks a second node</h3><p>Another node repeats the answer at the same block. If the two disagree, you see no answer instead of a guess.</p></li>
          </ol>
          <div className="limits">
            <div><h3>What it doesn’t check</h3><p>Aave V4, Lido, Compound, Uniswap positions, deposits locked in staking contracts, and other networks. It doesn’t judge whether a vault is a good place for your money.</p></div>
            <div><h3>Who sees the address</h3><p>Akhet has no server and keeps nothing. Your browser asks Blockscout and public nodes run by PublicNode, dRPC, 1RPC and Base, so they can see the address you check. DefiLlama sees only which assets need a price.</p></div>
          </div>
        </section>
      </main>
      <footer>
        <p>Akhet is Egyptian for the horizon, the place where the sun gets out.</p>
        <p>Built by <a href="https://joaodiniscosta.github.io/portfolio/">João Dinis Costa</a>. Not financial advice.</p>
      </footer>
    </>
  );
}
