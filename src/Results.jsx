import { Fragment, memo, useCallback, useMemo, useState } from 'react';
import Figures from './Figures.jsx';
import Horizon from './Horizon.jsx';
import { CHAINS, totals } from './engine/index.js';
import { usd } from './engine/prices.js';
import { amount, dollars, percent, short } from './format.js';
import { because, byHand, reason, status } from './words.js';

const FIRST = 25;
const money = (p, value) => (p.price === null ? amount(value, p.unit) : dollars(usd(p, value)));
const key = (p) => `${p.chain}${p.token}`;
const names = (chains, list) => Object.entries(chains).filter(([, c]) => list(c)).map(([id]) => CHAINS[id].name).join(' and ');
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const left = (p, r) => (r.verdict === 'open' || r.receive > p.value ? 0n : p.value - r.receive);
const isStuck = ({ r }) => r.verdict === 'shut' || r.verdict === 'partial';

function Copy({ value, children = 'Copy' }) {
  const [done, setDone] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1600); } catch { /* the text can still be selected */ } };
  return <button type="button" className="quiet" onClick={copy}>{done ? 'Copied' : children}</button>;
}

function Detail({ p, r, owner }) {
  const chain = CHAINS[p.chain];
  const hand = byHand(p, owner, r);
  const answered = r.verdict !== 'unknown';
  return (
    <div className="detail">
      <div>
        <p className="why-not">{because(p, r)}</p>
        <dl className="values">
          <div><dt>Deposit</dt><dd>{amount(p.value, p.unit)}</dd></div>
          <div><dt>Value</dt><dd>{dollars(usd(p, p.value))}</dd></div>
          {answered && <div><dt>Could leave now</dt><dd>{amount(r.receive, p.unit)}</dd></div>}
          {answered && <div><dt>Would stay</dt><dd>{amount(left(p, r), p.unit)}</dd></div>}
          <div><dt>Network</dt><dd>{chain.name}</dd></div>
        </dl>
        {p.maker === 'Morpho' && r.verdict !== 'open' && <p>Akhet tests the standard withdrawal. When cash runs short, Morpho’s own app can offer <a href="https://docs.morpho.org/get-started/resources/apps/vault/" target="_blank" rel="noopener noreferrer">other ways out of some vaults</a>, so check there too.</p>}
        {!p.known && <p>Akhet doesn’t recognise who made this contract. {r.verdict === 'open' ? 'The money did arrive in the simulation.' : 'The deposit is left out of the total, because anyone can write a contract that claims to hold money.'}</p>}
        {r.block && <p className="proof">Block {r.block.toLocaleString('en-GB')}{r.checked ? `, ${count(r.checked, 'simulation', 'simulations')}` : ''}.{answered && (r.confirmed ? ' A second node agrees.' : ' No second node was free to check.')}</p>}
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

const Row = memo(function Row({ p, r, owner, isActive, isOpen, onToggle, onActive }) {
  const id = key(p);
  const settled = r.verdict !== 'waiting';
  const answered = settled && r.verdict !== 'unknown';
  const why = reason(r);
  const toggle = () => settled && onToggle(id);
  return (
    <Fragment>
      <tr id={`row-${id}`} className={`row is-${r.verdict}${settled ? ' is-settled' : ''}${isActive ? ' is-active' : ''}`} onMouseEnter={() => onActive(id)} onMouseLeave={() => onActive(null)} onClick={toggle}>
        <th scope="row"><button type="button" className="expand" disabled={!settled} aria-expanded={isOpen} onClick={(e) => { e.stopPropagation(); toggle(); }}>{amount(p.value, p.unit)}</button></th>
        <td className="where">{p.title}{!p.known && <span className="note">Unrecognised</span>}</td>
        <td className="net">{CHAINS[p.chain].name}</td>
        <td className="n">{dollars(usd(p, p.value))}</td>
        <td className="n late">{answered && money(p, r.receive)}</td>
        <td className="n late">{answered && money(p, left(p, r))}</td>
        <td className="n strong late">{status(r)}</td>
        <td className="why late">{why}</td>
        <td className="brief late" aria-hidden="true">
          <strong>{p.price === null ? 'No price' : answered && r.verdict !== 'open' ? `${dollars(usd(p, r.receive))} of ${dollars(usd(p, p.value))}` : dollars(usd(p, p.value))}</strong>
          <span>{status(r)}{why && `, ${why.toLowerCase()}`}</span>
        </td>
      </tr>
      <tr className="opened" hidden={!settled}><td colSpan="9"><div className={`fold${isOpen ? ' is-open' : ''}`} inert={!isOpen}><div>{isOpen !== undefined && <Detail p={p} r={r} owner={owner} />}</div></div></td></tr>
    </Fragment>
  );
});

export default function Results({ owner, asked, chains, positions, busy, onAgain }) {
  const [active, setActive] = useState(null);
  const [open, setOpen] = useState({}); // undefined: never opened, so its detail isn't built yet
  const [show, setShow] = useState('all');
  const [more, setMore] = useState(false);
  const toggle = useCallback((id) => setOpen((o) => ({ ...o, [id]: !o[id] })), []);

  // Nothing is listed until both networks have said what they hold, so the list never shifts once it's there.
  const found = Object.values(chains);
  const ready = !busy || (found.length === Object.keys(CHAINS).length && found.every((c) => c.status !== 'looking'));
  const listed = ready ? positions : [];

  const failed = names(chains, (c) => c.status === 'failed');
  const cut = names(chains, (c) => c.list === 'cut');
  const missing = names(chains, (c) => c.list === 'missing');
  const whole = !failed && !cut && !missing;
  const sum = totals(listed);
  const worth = ({ p }) => usd(p, p.value) ?? 0;
  // The order depends only on what's known before the tests: recognised first, then the largest. Results never move a row.
  const order = useMemo(() => [...listed].sort((a, b) => Number(b.p.known) - Number(a.p.known) || worth(b) - worth(a)), [listed]);
  const stuck = order.filter(isStuck);
  const free = order.filter(({ r }) => r.verdict === 'open');
  const chosen = { all: order, stuck, free }[show];
  const shown = more ? chosen : chosen.slice(0, FIRST);
  const rest = chosen.slice(FIRST);
  const drawn = order.filter((x) => worth(x) > 0 && (busy ? x.p.known : x.r.verdict !== 'unknown' && (x.p.known || x.r.verdict === 'open'))).sort((a, b) => worth(b) - worth(a));
  const tested = listed.length - sum.waiting;
  const block = Math.max(0, ...listed.map(({ r }) => r.block ?? 0));

  const title = () => {
    if (!ready) return 'Looking for deposits';
    if (!listed.length) {
      if (failed.includes(' and ')) return 'The check couldn’t run';
      return whole ? 'No deposits found in Aave, Spark or standard vaults' : 'No deposits found, but the check is incomplete';
    }
    if (busy) return `Testing ${count(listed.length, 'deposit', 'deposits')}`;
    if (!sum.counted) return `${count(listed.length, 'deposit', 'deposits')} found, none with a dollar value`;
    if (sum.all - sum.free < Math.max(0.01, sum.all * 0.0001)) return whole && !sum.unanswered ? `All ${dollars(sum.all)} could leave now` : `All ${dollars(sum.all)} found so far could leave now`;
    return `${dollars(sum.free)} of ${dollars(sum.all)} could leave now`;
  };
  const out = [
    sum.claims && `${sum.claims} stuck and unrecognised`,
    sum.unpriced && `${sum.unpriced} without a price`,
    sum.unanswered && `${sum.unanswered} with no answer`,
  ].filter(Boolean);
  const pick = (id) => {
    setShow('all'); setMore(true); setOpen((o) => ({ ...o, [id]: true }));
    requestAnimationFrame(() => document.getElementById(`row-${id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  };
  const choose = (id) => { setShow(id); setMore(false); };

  return (
    <section className="panel" aria-labelledby="results-title" aria-busy={busy}>
      <div className="headline">
        <h2 id="results-title" aria-live="polite">{title()}</h2>
        <p className={busy ? 'is-away' : ''}><button type="button" className="quiet" disabled={busy} onClick={onAgain}>Check again</button><Copy value={window.location.href}>Copy link</Copy></p>
      </div>
      {asked.toLowerCase() !== owner.toLowerCase() && <p className="under">{asked} is <span className="address">{owner}</span></p>}
      {failed && ready && <p className="caution">{failed} couldn’t be checked, because the public nodes didn’t answer. Check again in a minute.</p>}
      {cut && ready && <p className="caution">This address holds a lot of tokens on {cut}, so some vaults may be missing. The Aave and Spark markets were still checked.</p>}
      {missing && ready && <p className="caution">The public token list for {missing} didn’t answer. Aave and Spark were checked straight from the chain, but vaults may be missing.</p>}

      {(!ready || listed.length > 0) && (
        <>
          <Figures items={[
            ['Could leave', ready && sum.counted ? dollars(sum.free) : '–'], ['Would stay', ready && sum.counted ? dollars(Math.max(0, sum.all - sum.free)) : '–'],
            ['Share', ready && sum.counted ? percent(sum.all ? sum.free / sum.all : 1) : '–'], ['Deposits', ready ? listed.length : '–'], ['Stuck', ready ? stuck.length : '–'],
          ]} />
          <div className="progress" role="status">
            <div className={busy ? '' : 'is-done'}><span className={ready ? '' : 'is-looking'} style={{ transform: `scaleX(${ready && listed.length ? tested / listed.length : 1})` }} /></div>
            <p>{!ready ? 'Reading Ethereum and Base'
              : busy ? `${tested} of ${listed.length} tested`
                : out.length ? `Not in the total: ${out.join(', ')}.`
                  : `Tested at block ${block.toLocaleString('en-GB')}. A second node agreed on ${listed.filter(({ r }) => r.confirmed).length} of ${listed.length}.`}</p>
          </div>
          {ready ? drawn.length > 0 && (
            <Horizon
              label={title()} active={active} onActive={setActive} onPick={pick}
              blocks={drawn.map((x) => ({ id: key(x.p), name: x.p.unit.symbol, size: worth(x), share: x.r.verdict === 'open' ? 1 : x.r.share ?? 0, waiting: x.r.verdict === 'waiting' }))}
            />
          ) : <div className="horizon is-empty" />}
        </>
      )}

      {ready && listed.length > 0 && (
        <div className="list">
          <div className="filters" role="group" aria-label="Which deposits to show">
            {[['all', 'All', order.length], ['stuck', 'Stuck', stuck.length], ['free', 'Could leave', free.length]].map(([id, name, n]) => <button key={id} type="button" aria-pressed={show === id} onClick={() => choose(id)}>{name} <span>{n}</span></button>)}
          </div>
          {chosen.length === 0 ? <p className="nothing">{busy ? 'None so far.' : 'None.'}</p> : (
            <table className="results">
              <colgroup><col style={{ width: '17%' }} /><col style={{ width: '22%' }} /><col style={{ width: '9%' }} /><col style={{ width: '10%' }} /><col style={{ width: '13%' }} /><col style={{ width: '11%' }} /><col style={{ width: '8%' }} /><col style={{ width: '10%' }} /></colgroup>
              <thead><tr><th scope="col">Deposit</th><th scope="col">Where</th><th scope="col">Network</th><th scope="col" className="n">Value</th><th scope="col" className="n">Could leave now</th><th scope="col" className="n">Would stay</th><th scope="col" className="n">Share</th><th scope="col">Why</th></tr></thead>
              <tbody>{shown.map(({ p, r }) => <Row key={key(p)} p={p} r={r} owner={owner} isActive={active === key(p)} isOpen={open[key(p)]} onToggle={toggle} onActive={setActive} />)}</tbody>
            </table>
          )}
          {!more && rest.length > 0 && <button type="button" className="quiet" onClick={() => setMore(true)}>Show the other {rest.length}, worth {dollars(rest.reduce((s, x) => s + worth(x), 0))} together</button>}
        </div>
      )}
    </section>
  );
}
