import Horizon from './Horizon.jsx';
import { HOME } from './links.js';

const STUDY = [
  ['Under $1,000', 349, 21],
  ['$1,000 to $10,000', 278, 22],
  ['$10,000 to $100,000', 378, 38],
  ['$100,000 to $1 million', 407, 58],
  ['Over $1 million', 217, 69],
];

export function About() {
  return (
    <article className="page">
      <h1>Your balance is a promise. Akhet shows how much of it you could collect today.</h1>
      <div className="split">
        <div>
          <h2>Why it exists</h2>
          <p>
            Vaults and lending markets lend your deposit out. When too many people leave at once, the balance on your
            screen stays the same, but the withdrawal fails.
          </p>
          <p>Most tools show the balance. Akhet simulates the withdrawal, and tells you how much money would arrive.</p>
        </div>
        <div>
          <h2>When it’s useful</h2>
          <ul>
            <li>
              <strong>Before you deposit.</strong> Paste a vault’s address or link, and see whether your amount could
              leave today, and how the exit went over the last 90 days.
            </li>
            <li>
              <strong>While you hold.</strong> Check an address in seconds, and see which deposits are stuck, why, and
              how long it took before.
            </li>
            <li>
              <strong>When news breaks.</strong> Get the steps to withdraw straight from the contract, even if the
              website is down.
            </li>
          </ul>
        </div>
      </div>
      <div className="split">
        <div>
          <h2>The larger the deposit, the more often it’s stuck</h2>
          <p>
            On 25 December 2026, an early version of this simulation ran on 1,629 deposits in 201 Morpho vaults on
            Ethereum and Base. 208 couldn’t leave in full by the usual way. It didn’t try the second way out, which
            Akhet does now.
          </p>
          <p className="small">
            Vaults holding over $10,000, up to ten deposits each: the five largest, and five at random among the first
            sixty listed. Large deposits are over-represented.
          </p>
        </div>
        <table>
          <thead>
            <tr>
              <th scope="col">Deposit size</th>
              <th scope="col" className="n">
                Tested
              </th>
              <th scope="col" className="n">
                Stuck
              </th>
              <th scope="col" className="n">
                Share
              </th>
            </tr>
          </thead>
          <tbody>
            {STUDY.map(([size, tested, stuck]) => (
              <tr key={size}>
                <th scope="row">{size}</th>
                <td className="n">{tested}</td>
                <td className="n">{stuck}</td>
                <td className="n strong">{Math.round((stuck / tested) * 100)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="split">
        <div>
          <h2>Who sees the address</h2>
          <p>
            Akhet has no server. If you press Watch, the last answers are saved in your browser and nowhere else. Your
            browser asks Blockscout and public nodes run by PublicNode, dRPC, Tenderly and Base, so they can see the
            address you check. DefiLlama sees only which assets need a price, and GitHub serves the public record.
          </p>
        </div>
        <div>
          <h2>What it looks like when an exit closes</h2>
          <p>
            <a href={`${HOME}fluid/`}>Ninety days of trying to leave Fluid’s USD vault</a>, measured from old blocks.
          </p>
          <h2>The name</h2>
          <p>Akhet is Egyptian for the horizon, the place where the sun gets out.</p>
        </div>
      </div>
    </article>
  );
}

export function Method() {
  return (
    <article className="page">
      <h1>It doesn’t ask the contract. It tries to leave, and counts the money.</h1>
      <ol className="steps">
        <li>
          <h2>It finds your deposits</h2>
          <p>
            It reads the tokens the address holds, and asks each contract whether it’s a vault share or a market
            receipt. Aave, Spark and Compound are asked directly, because some of their deposits aren’t tokens.
          </p>
        </li>
        <li>
          <h2>It tries to leave</h2>
          <p>
            A node runs the real withdrawal from your address, in a simulation that changes nothing. If the contract
            refuses, Akhet searches for the most that would get through.
          </p>
        </li>
        <li>
          <h2>It counts the money</h2>
          <p>
            It measures the tokens that arrive instead of trusting what the contract reports. A contract that says it
            paid and didn’t is caught.
          </p>
        </li>
        <li>
          <h2>It asks a second node</h2>
          <p>
            Another node repeats the answer at the same block. If the two disagree, you see no answer instead of a
            guess.
          </p>
        </li>
      </ol>
      <div className="split">
        <div>
          <h2>How to read the drawing</h2>
          <p>
            Each block is one deposit, as wide as its value. The white part stands above the horizon and could leave
            now. The hatched part hangs below it and can’t.
          </p>
          <p>
            In this example the first deposit could leave in full, the second only in part, and the third not at all.
          </p>
        </div>
        <Horizon
          label="Three example deposits: one could leave in full, one in part, one not at all."
          blocks={[
            { id: 1, name: 'All', size: 5, share: 1 },
            { id: 2, name: '40%', size: 4, share: 0.4 },
            { id: 3, name: 'None', size: 2.5, share: 0 },
          ]}
        />
      </div>
      <div className="split">
        <div>
          <h2>The second way out</h2>
          <p>
            When a vault has no cash, its depositors aren’t always stuck. Morpho’s newer vaults let anyone{' '}
            <a href="https://docs.morpho.org/developers/earn/tutorials/force-deallocate/">
              pull cash back from the markets
            </a>{' '}
            the vault lent to, for a penalty of up to 2%.
          </p>
          <p>
            Akhet reads those markets, plans the cheapest way through them, and simulates it like any other exit. It’s
            shown in grey, with its cost, and never mixed with what leaves the usual way.
          </p>
        </div>
        <div>
          <h2>How the history is measured</h2>
          <p>
            Every few hours, a pretend depositor tries to leave each vault with $10,000, $100,000, $1 million and $10
            million. A node is told, for one simulated call, that the pretend address owns that many shares. No real
            wallet is looked at. Testing a vault before you deposit works the same way, with the amount you choose.
          </p>
        </div>
      </div>
      <div className="split">
        <div>
          <h2>What the total leaves out</h2>
          <p>
            Anyone can write a contract that claims to hold a million dollars, or that pays only in a simulation. The
            total has only the contracts that Akhet recognises: the markets of Aave, Spark and Compound, the vaults that
            Morpho, Euler and Fluid confirm are theirs, and a short list that includes the savings vaults of Sky and
            Ethena. What leaves the others is shown apart.
          </p>
          <p>Deposits without a dollar price, or without a clear answer, are listed but not added.</p>
        </div>
        <div>
          <h2>What it doesn’t check</h2>
          <p>
            Lido, Uniswap positions, deposits locked in staking contracts, Compound’s old version 2, and other networks.
            It doesn’t judge whether a vault is a good place for your money.
          </p>
          <p>
            Each deposit is tested on its own, so two that depend on the same cash might not both get out. In a rush for
            the exit, an answer can change within minutes.
          </p>
        </div>
      </div>
    </article>
  );
}
