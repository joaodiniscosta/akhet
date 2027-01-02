import { Fragment, memo, useCallback, useMemo, useState } from 'react';
import Copy from './Copy.jsx';
import Figures from './Figures.jsx';
import Horizon from './Horizon.jsx';
import Strip from './Strip.jsx';
import Sun from './Sun.jsx';
import { useSort } from './sort.jsx';
import { openShare } from './History.jsx';
import { feedOf, keyOf } from './record.js';
import { CHAINS, totals } from './engine/index.ts';
import { usd } from './engine/prices.ts';
import { amount, dollars, percent } from './format.js';
import { because, byHand, headline, mayCompete, mixes, pastOf, reason, status } from './words.js';

const FIRST = 25;
const money = (p, value) => (p.price === null ? amount(value, p.unit) : dollars(usd(p, value)));
const key = (p) => `${p.chain}${p.token}${p.part ?? ''}`; // one contract can keep several deposits
const names = (chains, list) =>
  Object.entries(chains)
    .filter(([, c]) => list(c))
    .map(([id]) => CHAINS[id].name)
    .join(' and ');
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// What stays after the best way out. A penalty is a cost, not money left behind.
const taken = (r) => (r.forced ? r.forced.receive + r.forced.cost : r.receive);
const left = (p, r) => (r.verdict === 'open' || taken(r) >= p.value - p.value / 1000n ? 0n : p.value - taken(r));
const isLimited = ({ r }) => r.verdict === 'shut' || r.verdict === 'partial';
const isStuck = (x) => isLimited(x) && left(x.p, x.r) > 0n;
const secondShare = (p, r) =>
  r.forced ? Math.max(0, Math.min(1, Number((taken(r) * 10000n) / p.value) / 10000) - (r.share ?? 0)) : 0;
const why = (p, r) =>
  r.forced ? `Second way: ${percent(Math.min(1, Number((taken(r) * 10000n) / p.value) / 10000))}` : reason(r, p);

function Second({ p, r, owner }) {
  const { forced } = r;
  const chain = CHAINS[p.chain];
  return (
    <>
      <h4>Second way out</h4>
      <p>
        Morpho lets any depositor pull cash back from the markets this vault lent to, for a penalty its curator sets.
        Simulated from this address, <strong>{amount(forced.receive, p.unit)}</strong> arrives
        {forced.cost > 0n ? (
          <>
            , and the penalty costs <strong>{amount(forced.cost, p.unit)}</strong>
          </>
        ) : (
          ', with no penalty'
        )}
        .
      </p>
      <ol>
        <li>
          Morpho’s own app offers this for some vaults, and limits what you can lose if the price moves.{' '}
          <a href="https://docs.morpho.org/get-started/resources/apps/vault/" target="_blank" rel="noopener noreferrer">
            Look there first.
          </a>
        </li>
        <li>
          To do it directly, open{' '}
          <a href={`${chain.explorer}/address/${p.token}#writeContract`} target="_blank" rel="noopener noreferrer">
            the vault on {chain.id === 1 ? 'Etherscan' : 'BaseScan'}
          </a>
          , check that the address is <code>{p.token}</code>, and find <code>multicall</code> under Write Contract.
        </li>
        <li>
          Paste this into its one field. It pulls cash from {count(forced.markets, 'market', 'markets')} and then
          withdraws to this address.{' '}
          <Copy value={`[${forced.calls.map((c) => `"${c}"`).join(',')}]`}>Copy the call</Copy>
        </li>
        <li>
          Check again right before you sign, because these amounts are only good for minutes. If less cash is left by
          then, the call fails and nothing leaves. If the penalty has gone up, what you don’t take out pays for it. The
          money goes to <code>{owner}</code>, which has to be your own wallet.
        </li>
      </ol>
    </>
  );
}

function Detail({ p, r, owner, past }) {
  const chain = CHAINS[p.chain];
  const hand = byHand(p, owner, r);
  const answered = r.verdict !== 'unknown';
  return (
    <div className="detail">
      <div>
        <p className="why-not">{because(p, r)}</p>
        <dl className="values">
          <div>
            <dt>Deposit</dt>
            <dd>{amount(p.value, p.unit)}</dd>
          </div>
          <div>
            <dt>Value</dt>
            <dd>{dollars(usd(p, p.value))}</dd>
          </div>
          {past && (
            <div>
              <dt>$100,000 exit</dt>
              <dd>
                Worked {openShare(past)} of the last {past.measured} days
              </dd>
            </div>
          )}
          {answered && (
            <div>
              <dt>Could leave now</dt>
              <dd>{amount(r.receive, p.unit)}</dd>
            </div>
          )}
          {answered && (
            <div>
              <dt>Would stay</dt>
              <dd>{amount(left(p, r), p.unit)}</dd>
            </div>
          )}
          {r.forced && (
            <div>
              <dt>Second way out</dt>
              <dd>{amount(r.forced.receive, p.unit)}</dd>
            </div>
          )}
          <div>
            <dt>Network</dt>
            <dd>{chain.name}</dd>
          </div>
        </dl>
        {past && (
          <>
            <Strip exit={past} />
            {isLimited({ r }) && pastOf(past) && <p>{pastOf(past)}</p>}
            <p>
              <Copy value={feedOf(past.key)}>Copy alert feed</Copy>
            </p>
          </>
        )}
        {p.forced && !r.forced && isLimited({ r }) && (
          <p>Akhet also tried Morpho’s forced exit. It wouldn’t bring out more right now.</p>
        )}
        {!p.known && (
          <p>
            Akhet doesn’t recognise who made this contract.{' '}
            {r.verdict === 'open'
              ? 'The money arrived in the simulation, but it’s left out of the total, because a contract can be written to pay only in one.'
              : 'The deposit is left out of the total, because anyone can write a contract that claims to hold money.'}
          </p>
        )}
        {r.block && (
          <p className="proof">
            Block {r.block.toLocaleString('en-GB')}
            {r.checked ? `, ${count(r.checked, 'simulation', 'simulations')}` : ''}.
            {answered && (r.confirmed ? ' A second node agrees.' : ' No second node was free to check.')}
          </p>
        )}
      </div>
      <div>
        {r.forced && <Second p={p} r={r} owner={owner} />}
        {!(r.forced && r.verdict === 'shut') && (
          <>
            <h4>Leave without the website</h4>
            {r.verdict === 'shut' && <p>These steps wouldn’t work right now. Keep them for when the exit opens.</p>}
            <ol>
              <li>
                Open{' '}
                <a
                  href={`${chain.explorer}/address/${hand.contract}#writeContract`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  the contract on {chain.id === 1 ? 'Etherscan' : 'BaseScan'}
                </a>{' '}
                and check that the address is <code>{hand.contract}</code>
              </li>
              <li>
                Find <code>{hand.fn}</code> under Write Contract, or Write as Proxy if there is one, and fill it in:
                <dl>
                  {hand.args.map(([k, v]) => (
                    <div key={k}>
                      <dt>{k}</dt>
                      <dd>
                        <code>{v}</code> <Copy value={v} />
                      </dd>
                    </div>
                  ))}
                </dl>
              </li>
              <li>
                Read what your wallet shows before you sign. The money goes to <code>{owner}</code>. Compare all of it:
                if that isn’t your own wallet, for example because you opened a link, somebody else would be paid.
              </li>
            </ol>
          </>
        )}
      </div>
    </div>
  );
}

const Row = memo(function Row({ p, r, owner, past, isActive, isOpen, onToggle, onActive }) {
  const id = key(p);
  const settled = r.verdict !== 'waiting';
  const answered = settled && r.verdict !== 'unknown';
  const reasoned = why(p, r);
  const toggle = () => settled && onToggle(id);
  return (
    <Fragment>
      <tr
        id={`row-${id}`}
        className={`row is-${r.verdict}${r.forced ? ' has-second' : ''}${settled ? ' is-settled' : ''}${isActive ? ' is-active' : ''}`}
        onMouseEnter={() => onActive(id)}
        onMouseLeave={() => onActive(null)}
        onClick={toggle}
      >
        <th scope="row">
          <button
            type="button"
            className="expand"
            disabled={!settled}
            aria-expanded={isOpen}
            onClick={(e) => {
              e.stopPropagation();
              toggle();
            }}
          >
            {amount(p.value, p.unit)}
          </button>
        </th>
        <td className="where">
          {p.title} {!p.known && <span className="note">Unrecognised</span>}{' '}
          {mixes(p.title) && <span className="note">Look-alike letters</span>}
        </td>
        <td className="net">{CHAINS[p.chain].name}</td>
        <td className="n">{dollars(usd(p, p.value))}</td>
        <td className="n late">{answered && money(p, r.receive)}</td>
        <td className="n late">{answered && money(p, left(p, r))}</td>
        <td className="n strong late">{status(r)}</td>
        <td className="why late">{reasoned}</td>
        <td className="brief late" aria-hidden="true">
          <strong>
            {p.price === null
              ? 'No price'
              : answered && r.verdict !== 'open'
                ? `${dollars(usd(p, r.receive))} of ${dollars(usd(p, p.value))}`
                : dollars(usd(p, p.value))}
          </strong>
          <span>
            {status(r)}
            {reasoned && `, ${reasoned[0].toLowerCase()}${reasoned.slice(1)}`}
          </span>
        </td>
      </tr>
      <tr className="opened" hidden={!settled}>
        <td colSpan="9">
          <div className={`fold${isOpen ? ' is-open' : ''}`} inert={!isOpen}>
            <div>{isOpen !== undefined && <Detail p={p} r={r} owner={owner} past={past} />}</div>
          </div>
        </td>
      </tr>
    </Fragment>
  );
});

const worth = ({ p }) => usd(p, p.value) ?? 0;
const inDollars = (x, value) => usd(x.p, value) ?? null;
const answered = ({ r }) => ['open', 'partial', 'shut'].includes(r.verdict);
const COLUMNS = {
  deposit: { name: 'Deposit', get: ({ p }) => p.unit.symbol, up: true },
  where: { name: 'Where', get: ({ p }) => p.title, up: true },
  net: { name: 'Network', get: ({ p }) => CHAINS[p.chain].name, up: true },
  value: { name: 'Value', get: (x) => inDollars(x, x.p.value) },
  free: { name: 'Could leave now', get: (x) => (answered(x) ? inDollars(x, x.r.receive) : null) },
  left: { name: 'Would stay', get: (x) => (answered(x) ? inDollars(x, left(x.p, x.r)) : null) },
  share: { name: 'Share', get: (x) => (answered(x) ? (x.r.verdict === 'open' ? 1 : (x.r.share ?? 0)) : null) },
};

const NONE = []; // always the same one, so nothing is worked out again while there is nothing

export default function Results({ owner, asked, chains, positions, busy, record, watching, news, onWatch, onAgain }) {
  const [active, setActive] = useState(null);
  const [open, setOpen] = useState({}); // undefined: never opened, so its detail isn't built yet
  const [show, setShow] = useState('all');
  const [more, setMore] = useState(false);
  const toggle = useCallback((id) => setOpen((o) => ({ ...o, [id]: !o[id] })), []);

  // Nothing is listed until both networks have said what they hold, so the list never shifts once it's there.
  const found = Object.values(chains);
  const ready = !busy || (found.length === Object.keys(CHAINS).length && found.every((c) => c.status !== 'looking'));
  const listed = ready ? positions : NONE;

  const failed = names(chains, (c) => c.status === 'failed');
  const cut = names(chains, (c) => c.list === 'cut');
  const missing = names(chains, (c) => c.list === 'missing');
  const disputed = names(chains, (c) => c.disputed > 0);
  const alone = names(chains, (c) => c.alone);
  const whole = !failed && !cut && !missing && !disputed && !alone;
  const sum = totals(listed);
  // The order depends only on what's known before the tests: recognised first, then the largest. Results never move a row.
  const order = useMemo(
    () => [...listed].sort((a, b) => Number(b.p.known) - Number(a.p.known) || worth(b) - worth(a)),
    [listed],
  );
  const stuck = order.filter(isStuck);
  const second = order.filter(({ r }) => r.forced);
  const free = order.filter(({ r }) => r.verdict === 'open');
  const { sorted, head, menu } = useSort(COLUMNS, !busy); // while deposits are being tested, no row moves
  const chosen = sorted({ all: order, stuck, second, free }[show]);
  const shown = more ? chosen : chosen.slice(0, FIRST);
  const rest = chosen.slice(FIRST);
  const drawn = order
    .filter(
      (x) =>
        worth(x) > 0 &&
        (x.p.known || (!busy && !sum.counted && x.r.verdict === 'open')) &&
        (busy || x.r.verdict !== 'unknown'),
    )
    .sort((a, b) => worth(b) - worth(a));
  const tested = listed.length - sum.waiting;
  const block = Math.max(0, ...listed.map(({ r }) => r.block ?? 0));

  const title = () => {
    if (!ready) return 'Looking for deposits';
    if (!listed.length) {
      if (failed.includes(' and ')) return 'The check couldn’t run';
      return whole
        ? 'No deposits found in Aave, Spark, Compound or standard vaults'
        : 'No deposits found, but the check is incomplete';
    }
    if (busy) return `Testing ${count(listed.length, 'deposit', 'deposits')}`;
    if (!sum.counted && !sum.unsure)
      return `${count(listed.length, 'deposit', 'deposits')} found, none with a dollar value`;
    return headline(sum, whole);
  };
  const out = [
    sum.unsure > 0 && `${dollars(sum.unsure)} that left contracts Akhet doesn’t recognise`,
    sum.claims && `${sum.claims} stuck and unrecognised`,
    sum.unpriced && `${sum.unpriced} without a price`,
    sum.unanswered && `${sum.unanswered} with no answer`,
  ].filter(Boolean);
  const pick = (id) => {
    setShow('all');
    setMore(true);
    setOpen((o) => ({ ...o, [id]: true }));
    requestAnimationFrame(() =>
      document.getElementById(`row-${id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }),
    );
  };
  const choose = (id) => {
    setShow(id);
    setMore(false);
  };

  return (
    <section className="panel" aria-labelledby="results-title" aria-busy={busy}>
      <div className="headline">
        <h2 id="results-title" aria-live="polite">
          <span key={title()}>{title()}</span>
        </h2>
        <p className={busy ? 'is-away' : ''}>
          <button type="button" className="quiet" disabled={busy} onClick={onAgain}>
            Check again
          </button>
          <Copy value={window.location.href}>Copy link</Copy>
          <button type="button" className="quiet" aria-pressed={watching} disabled={busy} onClick={onWatch}>
            {watching ? 'Watching' : 'Watch'}
          </button>
        </p>
      </div>
      {asked.toLowerCase() !== owner.toLowerCase() && (
        <p className="under">
          {asked} is <span className="address">{owner}</span>
        </p>
      )}
      {news?.length > 0 && (
        <div className="caution" role="status">
          <strong>Changed since the last check</strong>
          <ul>
            {news.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}
      {failed && ready && (
        <p className="caution">
          {failed} couldn’t be checked, because the public nodes didn’t answer. Check again in a minute.
        </p>
      )}
      {disputed && ready && (
        <p className="caution">
          Two nodes disagreed about something this address holds on {disputed}, so that was left out. A strange token
          can cause it, and so can a faulty node. Check again in a minute.
        </p>
      )}
      {alone && ready && !disputed && (
        <p className="caution">
          No second node was free to check which deposits this address has on {alone}, so there may be others. Check
          again in a minute.
        </p>
      )}
      {cut && ready && (
        <p className="caution">
          This address holds a lot of tokens on {cut}, so some vaults may be missing. Aave, Spark and Compound were
          still checked, and so were the vaults that Akhet could find by itself.
        </p>
      )}
      {missing && ready && (
        <p className="caution">
          The public token list for {missing} didn’t answer. Aave, Spark and Compound were checked straight from the
          chain, and so were the vaults that Akhet could find by itself, but others may be missing.
        </p>
      )}

      {(!ready || listed.length > 0) && (
        <>
          <Figures
            items={[
              ['Could leave', ready && sum.counted ? dollars(sum.free) : '–'],
              ...(sum.second > 0 ? [['Second way out', `+${dollars(sum.second)}`]] : []),
              ...(sum.lost > 0 ? [['Lost on the way out', dollars(sum.lost)]] : []),
              [
                'Would stay',
                ready && sum.counted ? dollars(Math.max(0, sum.all - sum.free - sum.second - sum.lost)) : '–',
              ],
              ['Share', ready && sum.counted ? percent(sum.all ? sum.free / sum.all : 1) : '–'],
              ['Deposits', ready ? listed.length : '–'],
              ['Stuck', ready ? stuck.length : '–'],
            ]}
            second={sum.second > 0}
          />
          <div className="progress" role="status">
            <div className={busy ? '' : 'is-done'}>
              <span
                className={ready ? '' : 'is-looking'}
                style={{ transform: `scaleX(${ready && listed.length ? tested / listed.length : 1})` }}
              />
            </div>
            <p>
              {!ready
                ? 'Reading Ethereum and Base'
                : busy
                  ? `${tested} of ${listed.length} tested`
                  : out.length
                    ? `Not in the total: ${out.join(', ')}.`
                    : `Tested at block ${block.toLocaleString('en-GB')}. A second node agreed on ${listed.filter(({ r }) => r.confirmed).length} of ${listed.length}.`}
            </p>
          </div>
          {!busy && mayCompete(listed) && (
            <p className="under">
              Each deposit was tested alone. Where two need the same cash, less may leave if you take out both.
            </p>
          )}
          {ready ? (
            drawn.length > 0 && (
              <Horizon
                label={title()}
                active={active}
                onActive={setActive}
                onPick={pick}
                blocks={drawn.map((x) => ({
                  id: key(x.p),
                  name: x.p.unit.symbol,
                  size: worth(x),
                  share: x.r.verdict === 'open' ? 1 : (x.r.share ?? 0),
                  second: secondShare(x.p, x.r),
                  waiting: x.r.verdict === 'waiting',
                }))}
              />
            )
          ) : (
            <div className="horizon is-empty">
              <Sun />
            </div>
          )}
        </>
      )}

      {ready && listed.length > 0 && (
        <div className="list">
          <div className="filters" role="group" aria-label="Which deposits to show">
            {[
              ['all', 'All', order.length],
              ['stuck', 'Stuck', stuck.length],
              ...(second.length ? [['second', 'Second way out', second.length]] : []),
              ['free', 'Could leave', free.length],
            ].map(([id, name, n]) => (
              <button key={id} type="button" aria-pressed={show === id} onClick={() => choose(id)}>
                {name} <span>{n}</span>
              </button>
            ))}
          </div>
          {chosen.length > 1 && menu('largest first')}
          {chosen.length === 0 ? (
            <p className="nothing">{busy ? 'None so far.' : 'None.'}</p>
          ) : (
            <table className="results">
              <colgroup>
                <col style={{ width: '16%' }} />
                <col style={{ width: '22%' }} />
                <col style={{ width: '9%' }} />
                <col style={{ width: '10%' }} />
                <col style={{ width: '13%' }} />
                <col style={{ width: '11%' }} />
                <col style={{ width: '8%' }} />
                <col style={{ width: '11%' }} />
              </colgroup>
              <thead>
                <tr>
                  {head('deposit')}
                  {head('where')}
                  {head('net')}
                  {head('value', 'n')}
                  {head('free', 'n')}
                  {head('left', 'n')}
                  {head('share', 'n')}
                  <th scope="col">Why</th>
                </tr>
              </thead>
              <tbody>
                {shown.map(({ p, r }) => (
                  <Row
                    key={key(p)}
                    p={p}
                    r={r}
                    owner={owner}
                    past={record?.byKey.get(keyOf(CHAINS[p.chain], p.token, p.part))}
                    isActive={active === key(p)}
                    isOpen={open[key(p)]}
                    onToggle={toggle}
                    onActive={setActive}
                  />
                ))}
              </tbody>
            </table>
          )}
          {!more && rest.length > 0 && (
            <button type="button" className="quiet" onClick={() => setMore(true)}>
              Show the other {rest.length}, worth {dollars(rest.reduce((s, x) => s + worth(x), 0))} together
            </button>
          )}
        </div>
      )}
    </section>
  );
}
