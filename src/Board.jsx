import { useState } from 'react';
import Horizon from './Horizon.jsx';
import Figures from './Figures.jsx';
import { dollars, percent } from './format.js';

/** Before anyone checks an address: the same question, asked of the largest lending market. */
export default function Board({ board, failed }) {
  const [active, setActive] = useState(null);
  if (!board) {
    return (
      <section className="panel" aria-labelledby="board-title">
        <h2 id="board-title">{failed ? 'The live market reading didn’t load' : 'Reading Aave’s market'}</h2>
        {failed && <p className="under">The public nodes didn’t answer. You can still check an address.</p>}
        <div className="horizon is-empty" />
      </section>
    );
  }
  return (
    <section className="panel" aria-labelledby="board-title">
      <h2 id="board-title">{dollars(board.free)} of {dollars(board.all)} in Aave could leave now</h2>
      <Figures items={[['Share', percent(board.free / board.all)], ['Lent out', dollars(board.all - board.free)], ['Assets', board.rows.length], ['Market', 'Aave V3, Ethereum'], ['Block', board.block.toLocaleString('en-GB')]]} />
      <Horizon
        label={`${percent(board.free / board.all)} of the money deposited in Aave V3 on Ethereum could leave now.`}
        blocks={board.rows.map((r) => ({ id: r.asset, name: r.symbol, size: r.all, share: r.share }))}
        active={active} onActive={setActive}
      />
      <div className="scroll">
        <table>
          <thead><tr><th scope="col">Asset</th><th scope="col" className="n extra">Price</th><th scope="col" className="n">Deposited</th><th scope="col" className="n">Could leave now</th><th scope="col" className="n extra">Lent out</th><th scope="col" className="n">Share</th></tr></thead>
          <tbody>
            {board.rows.map((r) => (
              <tr key={r.asset} className={active === r.asset ? 'is-active' : ''} onMouseEnter={() => setActive(r.asset)} onMouseLeave={() => setActive(null)}>
                <th scope="row">{r.symbol}</th><td className="n extra">{dollars(r.price)}</td><td className="n">{dollars(r.all)}</td><td className="n">{dollars(r.free)}</td><td className="n extra">{dollars(r.all - r.free)}</td><td className="n strong">{percent(r.share)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
