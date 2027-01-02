import { useCallback, useEffect, useRef, useState } from 'react';
import Copy from './Copy.jsx';
import Figures from './Figures.jsx';
import Horizon from './Horizon.jsx';
import Strip from './Strip.jsx';
import Sun from './Sun.jsx';
import { openShare } from './History.jsx';
import { checkExit, readKey } from './engine/index.ts';
import { usd } from './engine/prices.ts';
import { HOME, linkTo } from './links.js';
import { feedOf, keyOf } from './record.js';
import { amount, dollars, percent } from './format.js';
import { because, mixes, pastOf, sizeIn, tried } from './words.js';

const SIZES = [1_000, 10_000, 100_000, 1_000_000];
const NOTHING = { exit: null, block: 0, amount: null, most: null, missing: false, failed: false };

/** One vault or market, for somebody who's thinking about it: could a deposit of this size leave today, and in the last 90 days? */
export default function Exit({ id, record }) {
  const { chain, at, part } = readKey(id);
  const past = record?.byKey.get(keyOf(chain, at, part));
  const [asked, setAsked] = useState(10_000);
  const [typed, setTyped] = useState('');
  const [state, setState] = useState(NOTHING);
  const [busy, setBusy] = useState(true);
  const run = useRef(0);

  const check = useCallback(
    async (size) => {
      const mine = ++run.current;
      const tell = (change) => mine === run.current && setState((s) => ({ ...s, ...change }));
      setAsked(size);
      setBusy(true);
      tell({ amount: null, missing: false, failed: false });
      const here = readKey(id);
      try {
        const found = await checkExit(here.chain, here.at, size, {
          part: here.part,
          onExit: (exit, block) => tell({ exit, block }),
          onAmount: (attempt) => tell({ amount: attempt }),
          onMost: (attempt) => tell({ most: attempt }),
        });
        if (!found) tell({ missing: true });
      } catch {
        tell({ failed: true });
      }
      if (mine === run.current) setBusy(false);
    },
    [id],
  );
  useEffect(() => {
    check(10_000);
    return () => {
      run.current += 1;
    };
  }, [check]);

  const { exit, block, most } = state;
  // Compound has one market for each asset, so its name already says which.
  const inMarket = exit?.kind === 'market' && exit.style !== 'compound';
  const name = exit ? (inMarket ? `${exit.unit.symbol} in ${exit.title}` : exit.title) : past?.name;
  const size = exit?.price === null ? `${asked.toLocaleString('en-GB')} ${exit.unit.symbol}` : dollars(asked);
  const worth = (value) => (exit.price === null ? amount(value, exit.unit) : dollars(usd(exit, value)));
  const answered = (attempt) => attempt && attempt.result.verdict !== 'unknown';
  const all = exit?.held ?? 0n;
  const r = state.amount?.result;
  // Both searches stop a hair under the most there is, so the one that got further counts.
  const some = answered(state.amount) ? r.receive : 0n;
  const free = !answered(most)
    ? null
    : most.result.verdict === 'open'
      ? all
      : most.result.receive > some
        ? most.result.receive
        : some;
  const share = free === null || !all ? 0 : Math.min(1, Number((free * 10000n) / all) / 10000);
  const p = exit && state.amount && { ...exit, value: state.amount.assets };

  const title = () => {
    if (state.missing) return 'There’s no vault or market at this address';
    if (state.failed) return 'The check couldn’t run';
    if (!exit) return 'Opening the vault';
    if (!r) return `Trying to leave with ${size}`;
    return tried(r, size, r.receive === undefined ? '' : worth(r.receive));
  };
  const ask = (e) => {
    e.preventDefault();
    const wanted = sizeIn(typed);
    if (wanted) check(wanted);
  };

  return (
    <section className="panel" aria-labelledby="exit-title" aria-busy={busy}>
      <div className="headline">
        <h2 id="exit-title" aria-live="polite">
          <span key={title()}>{title()}</span>
        </h2>
        <p>
          <button type="button" className="quiet" disabled={busy} onClick={() => check(asked)}>
            Check again
          </button>
          <Copy value={linkTo(id, Boolean(past))}>Copy link</Copy>
        </p>
      </div>
      <p className="under">
        <span>
          {name && (
            <>
              <strong>{name}</strong>
              {exit?.maker && !exit.title.startsWith(exit.maker) && `, ${exit.maker}`}, {chain.name}.{' '}
            </>
          )}
          <a href={`${chain.explorer}/address/${at}`} target="_blank" rel="noopener noreferrer" className="address">
            {at}
          </a>
        </span>
      </p>
      {state.missing && (
        <p className="under">
          Akhet knows standard vaults, and the markets of Aave, Spark and Compound.{' '}
          <a href={`${HOME}#address-${at}`}>Check what this address has deposited</a>
        </p>
      )}
      {state.failed && <p className="under">The public nodes didn’t answer. Check again in a minute.</p>}
      {exit && !exit.known && (
        <p className="caution">
          Akhet doesn’t recognise who made this contract. Anyone can write one that pays out in a simulation and keeps
          real money, so a good answer here means little.
        </p>
      )}
      {exit && mixes(exit.title) && (
        <p className="caution">The name mixes letters from different alphabets, so it can pass for another vault’s.</p>
      )}

      {!state.missing && (
        <>
          <form className="sizes" onSubmit={ask}>
            <span id="sizes-name">If you had</span>
            <span role="group" aria-labelledby="sizes-name">
              {SIZES.map((n) => (
                <button key={n} type="button" className="quiet" aria-pressed={asked === n} onClick={() => check(n)}>
                  {n < 1e6 ? dollars(n) : '$1M'}
                </button>
              ))}
            </span>
            <label>
              <span className="unseen">Another amount</span>
              <input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                inputMode="decimal"
                placeholder="Other, such as 25k"
                autoComplete="off"
              />
            </label>
            <button type="submit" className="quiet" disabled={!sizeIn(typed)}>
              Try it
            </button>
          </form>
          <Figures
            items={[
              ['Largest exit now', free === null ? '–' : worth(free)],
              ['Deposited', exit ? worth(all) : '–'],
              ['Share', free === null ? '–' : percent(share)],
              ...(past || !record ? [['$100k worked', past ? openShare(past) : '–']] : []),
              ['Block', block ? block.toLocaleString('en-GB') : '–'],
            ]}
          />
          {exit ? (
            <Horizon
              label={
                free === null
                  ? 'How much of it could leave isn’t known yet.'
                  : `${percent(share)} of everything deposited here could leave at once.`
              }
              blocks={[{ id, name: exit.unit.symbol, size: 1, share, waiting: free === null }]}
            />
          ) : (
            <div className="horizon is-empty">{busy && <Sun />}</div>
          )}
          <div className="below is-first">
            <div>
              <h2>With {size}</h2>
              <p key={Boolean(r)}>{r ? because(p, r, true) : 'Simulating the withdrawal.'}</p>
              {exit && state.amount && state.amount.assets > all && (
                <p>
                  Only {worth(all)} is deposited here in all, so nobody could have {size}.
                </p>
              )}
              {r?.forced && (
                <p>
                  There’s a second way out: Morpho’s forced exit would bring {worth(r.forced.receive)}, for a penalty of{' '}
                  {worth(r.forced.cost)}.
                </p>
              )}
              {r && r.verdict !== 'unknown' && (
                <p className="proof">
                  Simulated at block {block.toLocaleString('en-GB')}, as somebody who already held it.{' '}
                  {r.confirmed ? 'A second node agrees.' : 'No second node was free to check.'} It says whether the exit
                  works now, not whether this is a good place for your money.
                </p>
              )}
            </div>
            <div>
              <h2>The last 90 days</h2>
              {past ? (
                <>
                  <Strip exit={past} />
                  {pastOf(past) && <p>{pastOf(past)}</p>}
                  <p>
                    <Copy value={feedOf(past.key)}>Copy alert feed</Copy>
                  </p>
                </>
              ) : (
                <p key={Boolean(record)}>
                  {record
                    ? 'This one isn’t in the public record, so there’s no past to show. The record follows listed vaults and markets that hold over $1 million.'
                    : 'Opening the public record.'}
                </p>
              )}
            </div>
          </div>
          {exit && (
            <p className="proof">
              Already in it? Paste your own address above, and Akhet tests your deposit and gives the steps to leave.{' '}
              {exit.kind === 'vault' && <a href={`${HOME}#address-${at}`}>See what the vault itself has deposited</a>}
            </p>
          )}
        </>
      )}
    </section>
  );
}
