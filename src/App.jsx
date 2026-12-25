import { useCallback, useEffect, useRef, useState } from 'react';
import { createPublicClient, defineChain, fallback, getAddress, http, isAddress } from 'viem';
import Door from './Door.jsx';
import { CHAINS, checkChain } from './engine/index.js';
import { createRpc } from './engine/rpc.js';
import { decode, encode } from './engine/abi.js';
import { amount, percent, short } from './format.js';
import { because, byHand, headline } from './words.js';

const REPO = 'https://github.com/joaodiniscosta';
const EXAMPLE = '0x464C71f6c2F760DdA6093dCB91C24c39e5d6e18c'; // Aave's own treasury: a public institution, not a person
const USDC = { asset: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', receipt: '0x98C23E9d8f34FEFb1B7BD6a91B7FF122F4e16F5c' };
const ENS = defineChain({
  id: 1, name: 'Ethereum', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [] } },
  contracts: { ensUniversalResolver: { address: '0xeeeeeeee14d718c2b47d9923deab1335e144eeee', blockCreated: 23085558 } },
});
const ORDER = { shut: 0, partial: 1, unknown: 2, waiting: 3, open: 4 };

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

/** The door on the front page is a real reading: free cash in Aave's largest dollar market. */
function useLiveDoor() {
  const [live, setLive] = useState(null);
  useEffect(() => {
    let on = true;
    (async () => {
      const rpc = createRpc(CHAINS[1].nodes);
      const block = await rpc.block();
      const { replies } = await rpc.call([
        { to: USDC.asset, data: encode('balanceOf', [USDC.receipt]) },
        { to: USDC.receipt, data: '0x18160ddd' },
      ], block);
      const free = decode('balanceOf', replies[0].data); const all = decode('balanceOf', replies[1].data);
      if (on && free !== undefined && all) setLive({ share: Math.min(1, Number((free * 10000n) / all) / 10000), block });
    })().catch(() => {});
    return () => { on = false; };
  }, []);
  return live;
}

function Copy({ value }) {
  const [done, setDone] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1600); } catch { /* the text can still be selected */ } };
  return <button type="button" className="copy" onClick={copy}>{done ? 'Copied' : 'Copy'}</button>;
}

function Position({ p, r, owner }) {
  const chain = CHAINS[p.chain];
  const hand = byHand(p, owner, r);
  const settled = r.verdict !== 'waiting';
  return (
    <li className={`position is-${r.verdict}`}>
      <Door share={r.verdict === 'open' ? 1 : r.share ?? 0} state={r.verdict} />
      <div className="position-text">
        <h3>{headline(r)}</h3>
        <p className="where">{amount(p.value, p.unit)} in {p.title}, on {chain.name}</p>
        <p>{because(p, r)}</p>
        {p.known === false && <p className="caution">This market isn’t one Firedrill knows. Its contract could answer anything.</p>}
        {r.verdict === 'partial' && <p className="split"><strong>{amount(r.receive, p.unit)}</strong> could leave now, and <strong>{amount(p.value > r.receive ? p.value - r.receive : 0n, p.unit)}</strong> would stay.</p>}
        {settled && (
          <details>
            <summary>How to leave without the website</summary>
            {r.verdict === 'shut' && <p>These steps wouldn’t work right now. Keep them for when the exit opens.</p>}
            <ol>
              <li>Open <a href={`${chain.explorer}/address/${hand.contract}#writeContract`} target="_blank" rel="noopener noreferrer">the contract on {chain.id === 1 ? 'Etherscan' : 'BaseScan'}</a> and check that the address is <code>{hand.contract}</code> <Copy value={hand.contract} /></li>
              <li>Find <code>{hand.fn}</code> under Write Contract, or Write as Proxy if there is one, and fill it in:
                <dl>{hand.args.map(([k, v]) => <div key={k}><dt>{k}</dt><dd><code>{v}</code> <Copy value={v} /></dd></div>)}</dl>
              </li>
              <li>Read what your wallet shows before you sign. The money should go to {short(owner)}.</li>
            </ol>
          </details>
        )}
        {settled && r.block && (
          <p className="proof">Block {r.block.toLocaleString('en-GB')}{r.checked ? `, ${r.checked} ${r.checked === 1 ? 'simulation' : 'simulations'}` : ''}.{r.verdict !== 'unknown' && (r.confirmed ? ' A second node agrees.' : ' No second node was free to check.')}</p>
        )}
      </div>
    </li>
  );
}

const FRESH = { owner: null, chains: {}, positions: [], error: '' };

export default function App() {
  const [text, setText] = useState('');
  const [state, setState] = useState(FRESH);
  const [busy, setBusy] = useState(false);
  const live = useLiveDoor();
  const run = useRef(0);
  const results = useRef(null);

  const drill = useCallback(async (input) => {
    const id = ++run.current;
    const mine = (change) => id === run.current && setState((s) => ({ ...s, ...change(s) }));
    setBusy(true);
    setState(FRESH);
    try {
      const owner = await resolve(input);
      if (id !== run.current) return;
      window.history.replaceState(null, '', `#${owner}`);
      mine(() => ({ owner }));
      requestAnimationFrame(() => results.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
      await Promise.all(Object.values(CHAINS).map(async (chain) => {
        const say = (info) => mine((s) => ({ chains: { ...s.chains, [chain.id]: { ...s.chains[chain.id], ...info } } }));
        say({ status: 'looking' });
        try {
          await checkChain(chain, owner, {
            onPositions: (list, info) => {
              say({ status: 'testing', count: list.length, ...info });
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
    const linked = decodeURIComponent(window.location.hash.slice(1));
    if (linked && isAddress(linked, { strict: false })) { setText(linked); drill(linked); }
  }, [drill]);

  const { owner, chains, positions, error } = state;
  // With a handful of deposits, show them all. With more, the exits that work go in a fold.
  const many = positions.length > 8;
  const quiet = ({ r }) => r.verdict === 'open' || r.verdict === 'waiting';
  const sorted = busy && !many ? positions : [...positions].sort((a, b) => ORDER[a.r.verdict] - ORDER[b.r.verdict]);
  const shown = many ? sorted.filter((x) => !quiet(x)) : sorted;
  const folded = many ? sorted.filter(quiet) : [];
  const failed = Object.entries(chains).filter(([, c]) => c.status === 'failed').map(([id]) => CHAINS[id].name);
  const cut = Object.entries(chains).filter(([, c]) => c.list === 'cut').map(([id]) => CHAINS[id].name);
  const missing = Object.entries(chains).filter(([, c]) => c.list === 'missing').map(([id]) => CHAINS[id].name);
  const whole = !failed.length && !cut.length && !missing.length;
  const stuck = positions.filter(({ r }) => r.verdict === 'shut' || r.verdict === 'partial').length;
  const waiting = positions.filter(({ r }) => r.verdict === 'waiting').length;

  let summary = '';
  if (owner && busy) summary = positions.length ? `Testing ${positions.length} ${positions.length === 1 ? 'exit' : 'exits'}, ${waiting} to go` : 'Looking for deposits on Ethereum and Base.';
  else if (owner && positions.length) summary = stuck ? `${stuck} of ${positions.length} ${positions.length === 1 ? 'deposit' : 'deposits'} couldn’t leave in full.` : positions.some(({ r }) => r.verdict === 'unknown') ? 'Some exits gave no clear answer.' : !whole ? `${positions.length === 1 ? 'The one deposit' : `All ${positions.length} deposits`} found so far could leave in full.` : positions.length === 1 ? 'Your deposit could leave in full.' : `All ${positions.length} deposits could leave in full.`;
  else if (owner && failed.length < 2) summary = whole ? 'No deposits found in Aave-style markets or standard vaults.' : 'No deposits found, but the check is incomplete.';

  return (
    <>
      <header className="top"><a href="./">Firedrill</a><a href="#how" onClick={(e) => { e.preventDefault(); document.getElementById('how').scrollIntoView({ behavior: 'smooth' }); }}>How it works</a></header>
      <main>
        <section className="hero">
          <div className="hero-text">
            <h1>Could you get your deposit out right now?</h1>
            <p className="lead">Paste an address. Firedrill simulates withdrawing every deposit it finds, and shows which exits work.</p>
            <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) drill(text); }}>
              <label htmlFor="address">Address or ENS name</label>
              <div className="field">
                <input id="address" value={text} onChange={(e) => setText(e.target.value)} placeholder="0x… or name.eth" autoComplete="off" autoCapitalize="none" spellCheck="false" aria-describedby="promise" aria-invalid={Boolean(error)} />
                <button type="submit" disabled={busy}>{busy ? 'Running' : 'Run the drill'}</button>
              </div>
              {error && <p className="error" role="alert">{error}</p>}
              <p id="promise">You don’t connect a wallet or sign anything. <button type="button" className="link" disabled={busy} onClick={() => { setText(EXAMPLE); drill(EXAMPLE); }}>Try it with Aave’s treasury</button></p>
            </form>
          </div>
          <figure className="hero-door">
            <span className="sign" aria-hidden="true">Exit</span>
            <Door share={live?.share ?? 0} state={live ? 'live' : 'waiting'} />
            <figcaption>{live ? <>Right now, {percent(live.share)} of the USDC deposited in Aave V3 on Ethereum could leave. The rest is lent out.</> : 'Reading how much USDC could leave Aave.'}</figcaption>
          </figure>
        </section>

        {owner && (
          <section className="results" ref={results} aria-labelledby="results-title">
            <h2 id="results-title" aria-live="polite">{summary || 'The drill couldn’t run.'}</h2>
            <p className="who">{owner}</p>
            {failed.length > 0 && <p className="caution">{failed.join(' and ')} couldn’t be checked, because the public services didn’t answer. Run the drill again in a minute.</p>}
            {cut.length > 0 && <p className="caution">This address holds a lot of tokens on {cut.join(' and ')}, so some vaults may be missing below. The Aave and Spark markets were still checked.</p>}
            {missing.length > 0 && <p className="caution">The public list of tokens for {missing.join(' and ')} didn’t answer. The Aave and Spark markets were checked straight from the chain, but deposits in vaults may be missing below.</p>}
            <ul className="positions">{shown.map(({ p, r }) => <Position key={`${p.chain}${p.token}`} p={p} r={r} owner={owner} />)}</ul>
            {folded.length > 0 && (
              <details className="folded">
                <summary>{busy ? `${folded.length} open or still being tested` : `Show the ${folded.length} that could leave in full`}</summary>
                <ul className="positions">{folded.map(({ p, r }) => <Position key={`${p.chain}${p.token}`} p={p} r={r} owner={owner} />)}</ul>
              </details>
            )}
            {!busy && positions.length > 0 && <p className="after">This was true at the block shown. In a rush for the exit, it can change within minutes. <button type="button" className="link" onClick={() => drill(owner)}>Run it again</button></p>}
          </section>
        )}

        <section className="why" aria-labelledby="why-title">
          <h2 id="why-title">A balance isn’t an exit</h2>
          <div className="columns">
            <p>Vaults and lending markets lend your deposit out. When too many people leave at once, the balance on your screen stays the same, but the withdrawal fails.</p>
            <p>On 25 December 2026, the same simulation ran on 1,629 deposits in 201 listed Morpho vaults on Ethereum and Base. 208 couldn’t leave in full. In 9 vaults, none of the deposits tried could.</p>
            <p>The contracts don’t always say so. Of the 875 full exits that worked in the newer vaults, 872 came from contracts whose own limit, <code>maxRedeem</code>, reads zero. That’s why Firedrill tries the withdrawal instead of reading a number.</p>
          </div>
          <p className="method">Vaults holding over $10,000, up to ten deposits each: the five largest and five at random among the first sixty listed. Large deposits are over-represented, and they get stuck more often.</p>
        </section>

        <section className="how" id="how" aria-labelledby="how-title">
          <h2 id="how-title">How a drill runs</h2>
          <ol>
            <li><h3>Find the deposits</h3><p>It lists the tokens the address holds and every receipt from the main Aave and Spark markets, then asks each contract whether it’s a share in a standard ERC-4626 vault or a receipt from an Aave-style market.</p></li>
            <li><h3>Try to leave</h3><p>It simulates the real withdrawal, with that address as the sender. If the contract refuses, it searches for the largest amount that would get through.</p></li>
            <li><h3>Ask someone else</h3><p>A second, independent node repeats the answer at the same block. If the two disagree, you see no answer instead of a guess.</p></li>
          </ol>
          <div className="columns limits">
            <div><h3>What it doesn’t check</h3><p>Aave V4, Lido, Compound, Uniswap positions, deposits locked in staking contracts, and other networks. It doesn’t judge whether a vault is a good place for your money.</p></div>
            <div><h3>Who sees the address</h3><p>Firedrill has no server and keeps nothing. Your browser asks Blockscout and public nodes run by PublicNode, dRPC, 1RPC and Base, so they can see the address you check.</p></div>
            <div><h3>What it trusts</h3><p>It believes the amount each contract says it would pay. A malicious contract could lie, so an open door isn’t a guarantee.</p></div>
          </div>
        </section>
      </main>
      <footer>
        <p>Built by <a href="https://joaodiniscosta.github.io/portfolio/">João Dinis Costa</a>. <a href={REPO}>GitHub</a>. Not financial advice.</p>
      </footer>
    </>
  );
}
