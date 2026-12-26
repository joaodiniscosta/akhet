import { useState } from 'react';
import Horizon from './Horizon.jsx';
import { dollars, percent } from './format.js';

/** Before anyone checks an address: the same question, asked of the largest lending market. */
export default function Board({ board, failed }) {
  const [active, setActive] = useState(null);
  const [all, setAll] = useState(false);
  if (!board) {
    return (
      <section className="panel" aria-labelledby="board-title">
        <h2 id="board-title">{failed ? 'The live market reading didn’t load' : 'Reading Aave’s market'}</h2>
        <p className="under">{failed ? 'The public nodes didn’t answer. You can still check an address.' : 'How much is deposited, and how much could leave.'}</p>
        <div className="horizon is-empty" />
      </section>
    );
  }
  const rows = all ? board.rows : board.rows.slice(0, 8);
  return (
    <section className="panel" aria-labelledby="board-title">
      <h2 id="board-title">Right now, {dollars(board.free)} of the {dollars(board.all)} in Aave could leave</h2>
      <p className="under">Aave V3 on Ethereum at block {board.block.toLocaleString('en-GB')}. The rest is lent out. White is cash that could be paid back now.</p>
      <Horizon
        label={`${percent(board.free / board.all)} of the money deposited in Aave V3 on Ethereum could leave now.`}
        blocks={board.rows.map((r) => ({ id: r.asset, name: r.symbol, size: r.all, share: r.share }))}
        active={active} onActive={setActive}
      />
      <div className="scroll">
        <table>
          <thead><tr><th scope="col">Asset</th><th scope="col" className="n">Deposited</th><th scope="col" className="n">Could leave now</th><th scope="col" className="n">Share</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.asset} className={active === r.asset ? 'is-active' : ''} onMouseEnter={() => setActive(r.asset)} onMouseLeave={() => setActive(null)}>
                <th scope="row">{r.symbol}</th><td className="n">{dollars(r.all)}</td><td className="n">{dollars(r.free)}</td><td className="n strong">{percent(r.share)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {board.rows.length > 8 && <button type="button" className="quiet" onClick={() => setAll(!all)}>{all ? 'Show the largest 8' : `Show all ${board.rows.length}`}</button>}
    </section>
  );
}
