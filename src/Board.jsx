import { useState } from 'react';
import { CHAINS, exitKey } from './engine/index.ts';
import { HOME } from './links.js';
import Horizon from './Horizon.jsx';
import Figures from './Figures.jsx';
import Sun from './Sun.jsx';
import { useSort } from './sort.jsx';
import { dollars, percent } from './format.js';

const SMALL = 100_000; // markets this small say little, and there are many of them
const COLUMNS = {
  asset: { name: 'Asset', get: (r) => r.symbol, up: true },
  price: { name: 'Price', get: (r) => r.price },
  all: { name: 'Deposited', get: (r) => r.all },
  free: { name: 'Could leave now', get: (r) => r.free },
  lent: { name: 'Lent out', get: (r) => r.all - r.free },
  share: { name: 'Share', get: (r) => r.share },
};

/** Before anyone checks an address: the same question, asked of the largest lending market. */
export default function Board({ board, failed }) {
  const [active, setActive] = useState(null);
  const [more, setMore] = useState(false);
  const { sorted, head } = useSort(COLUMNS);
  if (!board) {
    return (
      <section className="panel" aria-labelledby="board-title">
        <h2 id="board-title">
          {failed ? 'The live market reading didn’t load' : 'Reading how much could leave Aave now'}
        </h2>
        {failed && <p className="under">The public nodes didn’t answer. You can still check an address.</p>}
        {!failed && (
          <Figures
            key="figures"
            items={[
              ['Share', '–'],
              ['Lent out', '–'],
              ['Assets', '–'],
              ['Market', 'Aave V3'],
              ['Network', 'Ethereum'],
              ['Block', '–'],
            ]}
          />
        )}
        <div className="horizon is-empty">{!failed && <Sun />}</div>
      </section>
    );
  }
  const small = board.rows.filter((r) => r.all < SMALL);
  const shown = sorted(more ? board.rows : board.rows.filter((r) => r.all >= SMALL));
  return (
    <section className="panel" aria-labelledby="board-title">
      <h2 id="board-title" key="read">
        {dollars(board.free)} of {dollars(board.all)} in Aave could leave now
      </h2>
      <Figures
        key="figures"
        items={[
          ['Share', percent(board.free / board.all)],
          ['Lent out', dollars(board.all - board.free)],
          ['Assets', board.rows.length],
          ['Market', 'Aave V3'],
          ['Network', 'Ethereum'],
          ['Block', board.block.toLocaleString('en-GB')],
        ]}
      />
      <Horizon
        label={`${percent(board.free / board.all)} of the money deposited in Aave V3 on Ethereum could leave now.`}
        blocks={board.rows.map((r) => ({ id: r.asset, name: r.symbol, size: r.all, share: r.share }))}
        active={active}
        onActive={setActive}
      />
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {head('asset')}
              {head('price', 'n extra')}
              {head('all', 'n')}
              {head('free', 'n')}
              {head('lent', 'n extra')}
              {head('share', 'n')}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr
                key={r.asset}
                className={active === r.asset ? 'is-active' : ''}
                onMouseEnter={() => setActive(r.asset)}
                onMouseLeave={() => setActive(null)}
              >
                <th scope="row">
                  <a href={`${HOME}#${exitKey({ chain: CHAINS[1].id, at: r.receipt })}`}>{r.symbol}</a>
                </th>
                <td className="n extra">{dollars(r.price)}</td>
                <td className="n">{dollars(r.all)}</td>
                <td className="n">{dollars(r.free)}</td>
                <td className="n extra">{dollars(r.all - r.free)}</td>
                <td className="n strong">{percent(r.share)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {small.length > 0 && (
        <button type="button" className="quiet more" aria-expanded={more} onClick={() => setMore(!more)}>
          {more ? 'Hide' : 'Show'} {small.length} with under $100,000 deposited
        </button>
      )}
    </section>
  );
}
