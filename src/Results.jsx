import { Fragment, useState } from 'react';
import Horizon from './Horizon.jsx';
import { CHAINS, totals } from './engine/index.js';
import { usd } from './engine/prices.js';
import { amount, dollars, short } from './format.js';
import { because, byHand, status } from './words.js';

const RANK = { shut: 0, partial: 0, unknown: 1, waiting: 2, open: 3 };
const key = (p) => `${p.chain}${p.token}`;
const names = (chains, list) => Object.entries(chains).filter(([, c]) => list(c)).map(([id]) => CHAINS[id].name).join(' and ');
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function Copy({ value, children = 'Copy' }) {
  const [done, setDone] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1600); } catch { /* the text can still be selected */ } };
  return <button type="button" className="quiet" onClick={copy}>{done ? 'Copied' : children}</button>;
}

function Detail({ p, r, owner }) {
  const chain = CHAINS[p.chain];
  const hand = byHand(p, owner, r);
  return (
    <div className="detail">
      <div>
        <p className="why-not">{because(p, r)}</p>
        {r.verdict === 'partial' && <p>{amount(r.receive, p.unit)} could leave now, and {amount(p.value > r.receive ? p.value - r.receive : 0n, p.unit)} would stay.</p>}
        {!p.known && <p>Akhet doesn’t recognise who made this contract. {r.verdict === 'open' ? 'The money did arrive in the simulation.' : 'The deposit is left out of the total, because anyone can write a contract that claims to hold money.'}</p>}
        {r.block && <p className="proof">Block {r.block.toLocaleString('en-GB')}{r.checked ? `, ${count(r.checked, 'simulation', 'simulations')}` : ''}.{r.verdict !== 'unknown' && (r.confirmed ? ' A second node agrees.' : ' No second node was free to check.')}</p>}
      </div>
      <div>
        <h4>Leave without the website</h4>
        {r.verdict === 'shut' && <p>These steps wouldn’t work right now. Keep them for when the exit opens.</p>}
        <ol>
          <li>Open <a href={`${chain.explorer}/address/${hand.contract}#writeContract`} target="_blank" rel="noopener noreferrer">the contract on {chain.id === 1 ? 'Etherscan' : 'BaseScan'}</a> and check that the address is <code>{hand.contract}</code></li>
          <li>Find <code>{hand.fn}</code> under Write Contract, or Write as Proxy if there is one, and fill it in:
            <dl>{hand.args.map(([k, v]) => <div key={k}><dt>{k}</dt><dd><code>{v}</code> <Copy value={v} /></dd></div>)}</dl>
          </li>
          <li>Read what your wallet shows before you sign. The money should go to {short(owner)}.</li>
        </ol>
      </div>
    </div>
  );
}

export default function Results({ owner, chains, positions, busy, onAgain }) {
  const [active, setActive] = useState(null);
  const [open, setOpen] = useState(null);
  const [all, setAll] = useState(false);

  const failed = names(chains, (c) => c.status === 'failed');
  const cut = names(chains, (c) => c.list === 'cut');
  const missing = names(chains, (c) => c.list === 'missing');
  const whole = !failed && !cut && !missing;
  const sum = totals(positions);
  const stays = ({ p, r }) => (r.verdict === 'open' ? 0 : (usd(p, p.value) ?? 0) - (usd(p, r.receive ?? 0n) ?? 0));
  const sorted = [...positions].sort((a, b) => RANK[a.r.verdict] - RANK[b.r.verdict] || Number(b.p.known) - Number(a.p.known) || stays(b) - stays(a) || (usd(b.p, b.p.value) ?? 0) - (usd(a.p, a.p.value) ?? 0));
  const shown = all ? sorted : sorted.slice(0, 12);
  const drawn = positions.filter(({ p, r }) => usd(p, p.value) > 0 && r.verdict !== 'unknown' && (p.known || r.verdict === 'open')).sort((a, b) => usd(b.p, b.p.value) - usd(a.p, a.p.value));

  const title = () => {
    if (!positions.length) {
      if (busy) return 'Looking for deposits on Ethereum and Base';
      if (failed.includes(' and ')) return 'The check couldn’t run';
      return whole ? 'No deposits found in Aave, Spark or standard vaults' : 'No deposits found, but the check is incomplete';
    }
    if (busy && !sum.counted) return `Testing ${count(positions.length, 'deposit', 'deposits')}`;
    if (!sum.counted) return `${count(positions.length, 'deposit', 'deposits')} found, none with a dollar value`;
    const part = `${dollars(sum.free)} of ${dollars(sum.all)}`;
    if (busy) return `${part} so far, ${sum.waiting} to test`;
    if (sum.all - sum.free < Math.max(0.01, sum.all * 0.0001)) return whole && !sum.unanswered ? `All ${dollars(sum.all)} could leave now` : `All ${dollars(sum.all)} found so far could leave now`;
    return `${part} could leave now`;
  };
  const pick = (id) => { setAll(true); setOpen(id); requestAnimationFrame(() => document.getElementById(`row-${id}`)?.scrollIntoView({ block: 'center' })); };

  return (
    <section className="panel" aria-labelledby="results-title">
      <h2 id="results-title" aria-live="polite">{title()}</h2>
      <p className="under"><span className="address">{owner}</span> {!busy && <><button type="button" className="quiet" onClick={onAgain}>Check again</button> <Copy value={window.location.href}>Copy link</Copy></>}</p>
      {failed && <p className="caution">{failed} couldn’t be checked, because the public nodes didn’t answer. Check again in a minute.</p>}
      {cut && <p className="caution">This address holds a lot of tokens on {cut}, so some vaults may be missing. The Aave and Spark markets were still checked.</p>}
      {missing && <p className="caution">The public token list for {missing} didn’t answer. Aave and Spark were checked straight from the chain, but vaults may be missing.</p>}
      {!busy && sum.claims > 0 && <p className="caution">{count(sum.claims, 'deposit is', 'deposits are')} stuck in contracts Akhet doesn’t recognise. The stuck part is listed below but not added to the total.</p>}
      {!busy && sum.unpriced > 0 && <p className="caution">{count(sum.unpriced, 'deposit has', 'deposits have')} no dollar price, so the total leaves {sum.unpriced === 1 ? 'it' : 'them'} out.</p>}
      {!busy && sum.unanswered > 0 && <p className="caution">{count(sum.unanswered, 'deposit', 'deposits')} gave no clear answer, so the total leaves {sum.unanswered === 1 ? 'it' : 'them'} out.</p>}

      {drawn.length > 0 && (
        <Horizon
          label={title()} active={active} onActive={setActive} onPick={pick}
          blocks={drawn.map(({ p, r }) => ({ id: key(p), name: p.unit.symbol, size: usd(p, p.value), share: r.verdict === 'open' ? 1 : r.share ?? 0, waiting: r.verdict === 'waiting' }))}
        />
      )}
      {positions.length > 0 && (
        <div className="scroll">
          <table className="results">
            <thead><tr><th scope="col">Deposit</th><th scope="col">Where</th><th scope="col" className="n">Value</th><th scope="col" className="n">Could leave now</th><th scope="col" className="n">Share</th></tr></thead>
            <tbody>
              {shown.map(({ p, r }) => {
                const id = key(p); const isOpen = open === id; const settled = r.verdict !== 'waiting';
                return (
                  <Fragment key={id}>
                    <tr id={`row-${id}`} className={`is-${r.verdict}${active === id ? ' is-active' : ''}`} onMouseEnter={() => setActive(id)} onMouseLeave={() => setActive(null)}>
                      <th scope="row"><button type="button" className="expand" disabled={!settled} aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : id)}>{amount(p.value, p.unit)}</button></th>
                      <td className="where">{p.title}{!p.known && <span className="note">Unrecognised</span>}<span className="note">{CHAINS[p.chain].name}</span></td>
                      <td className="n" data-label="Value">{dollars(usd(p, p.value))}</td>
                      <td className="n" data-label="Could leave now">{settled && r.verdict !== 'unknown' ? (p.price === null ? amount(r.receive, p.unit) : dollars(usd(p, r.receive))) : ''}</td>
                      <td className="n strong" data-label="Share">{status(r)}</td>
                    </tr>
                    {isOpen && settled && <tr className="opened"><td colSpan="5"><Detail p={p} r={r} owner={owner} /></td></tr>}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {sorted.length > 12 && <button type="button" className="quiet" onClick={() => setAll(!all)}>{all ? 'Show the first 12' : `Show all ${sorted.length}`}</button>}
      {!busy && positions.length > 0 && <p className="after">Each deposit is tested on its own, at the block shown. In a rush for the exit, the answer can change within minutes.</p>}
    </section>
  );
}
