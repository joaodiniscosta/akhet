# Akhet

**How much of your DeFi deposit could you withdraw right now?** Paste an address. Akhet simulates withdrawing every deposit it finds in Aave, Spark, Compound and ERC-4626 vaults on Ethereum and Base, and answers in dollars.

**Thinking about a vault?** Paste its address, or its link from Morpho, Aave, Euler or Etherscan. Akhet tries to leave it with the amount you choose, and shows how the exit went over the last 90 days.

You don't connect a wallet or sign anything, and there's no server.

<a href="https://joaodiniscosta.github.io/akhet/"><img src="docs/demo.webp" width="100%" alt="Demo of Akhet: 59% of the money in Aave could leave now. The treasury of Aave is checked, 133 deposits are tested, and $12.1M of its $14.5M could leave. One deposit of $2.35M is stuck because the market has no free cash. The public record shows which exits closed, and the same check runs on a phone."></a>

**[Open Akhet](https://joaodiniscosta.github.io/akhet/)** or [watch the demo as a video](https://joaodiniscosta.github.io/akhet/demo.mp4). The check in it is a real one from 26 December 2026, sped up.

## Why

Vaults and lending markets lend your deposit out. When too many people leave at once, the balance on your screen stays the same, but the withdrawal fails.

On 25 December 2026 an early version of this simulation ran on 1,629 deposits in 201 listed Morpho vaults:

| Deposit size           | Tested | Couldn't leave in full | Share |
| ---------------------- | -----: | ---------------------: | ----: |
| Under $1,000           |    349 |                     21 |    6% |
| $1,000 to $10,000      |    278 |                     22 |    8% |
| $10,000 to $100,000    |    378 |                     38 |   10% |
| $100,000 to $1 million |    407 |                     58 |   14% |
| Over $1 million        |    217 |                     69 |   32% |

These figures can't be checked from this repository: neither the script of that first run nor its raw data was kept. The sample covers vaults with over $10,000 and up to ten deposits each, the five largest and five at random among the first sixty listed, so large deposits are over-represented.

That version tried the usual withdrawal only. Akhet now also tries the second way out described below.

Reading a contract's own limit isn't enough: of 875 full exits that worked in Morpho's newer vaults, 872 came from contracts whose `maxRedeem` said zero. This comes from the same run.

## How it works

1. **Find.** Blockscout lists the tokens an address holds. The vaults in the public record are checked too, and Euler's whole list when Blockscout doesn't answer. The receipts of the main Aave and Spark markets, and the deposits that Compound and Aave V4 only write down, are read from the chain, so those never depend on the list. Two nodes are asked, and what they disagree on is left out, with a warning.
2. **Try.** `eth_call` runs the real `redeem` or `withdraw`. If it reverts, a search finds the largest amount that goes through, rounded down. The search assumes that when an amount can leave, smaller ones can too: a contract with a minimum, or other odd rules, may let out more than Akhet finds.
3. **Measure.** The call goes through [a small probe](contracts/Probe.sol) that a state override places at the depositor's own address, for that one simulation. The vault sees the depositor as `msg.sender`, and as `tx.origin` too unless the depositor is a smart contract wallet, and the probe counts the tokens that arrive. What the contract claims to have paid is ignored.
4. **Confirm.** A second node repeats the answer at the same block. If they disagree, no answer is shown.
5. **Look for a second way out.** Morpho's newer vaults let any depositor [pull cash back from the markets](https://docs.morpho.org/developers/earn/tutorials/force-deallocate/) the vault lent to, for a penalty of up to 2%. When the usual exit falls short, Akhet plans the cheapest way through those markets, simulates it the same way, and shows what arrives, what it costs and the exact call.

```mermaid
sequenceDiagram
    participant P as This page
    participant A as Node A
    participant B as Node B
    P->>A: Pretend the probe's code is at the depositor's address, and run the full exit
    Note over A: The probe calls redeem or withdraw as the depositor and counts the tokens that arrive
    A-->>P: Paid, refused, or out of gas
    loop If it was refused, up to four times
        P->>A: The same exit, with 15 smaller amounts at once
        A-->>P: The largest one that pays
    end
    P->>B: The same question, at the same block
    B-->>P: If the two disagree, no answer is shown
```

## Before you deposit

A vault or market can be tested without holding it. For one simulated call, a state override gives an address that nobody uses the shares it needs, and that address tries to leave: once with the amount you choose, and once with everything that the vault holds, which shows the most that could leave at once. It works for standard vaults and for the markets of Aave, Spark and Compound. Some contracts keep balances in a way that can't be pretended, and then the page says so.

The answer is about the exit, as if you already held the deposit. It doesn't try the deposit itself, and a yes isn't advice.

Everything in the public record has a page with its own link, such as [`/v/ethereum-0x273d…9012/`](https://joaodiniscosta.github.io/akhet/v/ethereum-0x273da948aca9261043fbdb2a857bc255ecc29012/). [`scripts/pages.mjs`](scripts/pages.mjs) writes them at each build, with [a list](https://joaodiniscosta.github.io/akhet/v/) that links to all of them.

## The public record

[A job](.github/workflows/history.yml) that GitHub starts every few hours tries to leave every listed Morpho vault, Fluid's vaults, the main savings vaults, and every asset in the main markets of Aave and Compound, if it holds over $1 million, on both chains, with $10,000, $100,000, $1 million and $10 million. The depositor is pretend: a state override gives an address that nobody uses the shares it needs, for that one call. No real wallet is looked at or recorded.

The results are in [the data branch](https://github.com/joaodiniscosta/akhet/tree/data), and the History tab reads them from there. The days before the record began were measured from old blocks, once a day, and so are the last 90 days of anything that joins it. Several places to deposit in Aave V4 share the cash of one hub, and the largest stands for all of them. A vault stays in it until it holds under $100,000, even if Morpho stops listing it.

| File                      | What it holds                                                                                 |
| ------------------------- | --------------------------------------------------------------------------------------------- |
| `history.json`            | Every measurement, one character each. [`format.mjs`](history/format.mjs) reads and writes it |
| `events.json`             | Each time a $100,000 exit closed, opened or left the record, once a second measurement agreed |
| `feed.xml`, `feeds/*.xml` | The same as Atom feeds, for all exits and for each one                                        |

To post the changes to a Telegram channel too, set the repository secrets `TELEGRAM_TOKEN` and `TELEGRAM_CHAT`.

## What it's built to survive

| Problem                                 | What happens                                                                                                                                                                                                       |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A contract says it paid and didn't      | The probe counts nothing arriving, so the exit isn't called open                                                                                                                                                   |
| A fake vault claims you own millions    | Only contracts that Akhet recognises count in the total                                                                                                                                                            |
| A fake receipt claims to belong to Aave | It's dropped, because Aave's own list doesn't include it                                                                                                                                                           |
| A token burns all the gas               | It's isolated and skipped                                                                                                                                                                                          |
| A node fails, or ignores the probe      | Another node answers, or you see "No answer". A node failure is never shown as a closed exit                                                                                                                       |
| A node lies                             | A second one disagrees, and you see "No answer". If no second node is free, the answer says so                                                                                                                     |
| A contract pays only the simulation     | It's asked again as a plain account. It also pretends to pay for gas, because a trap could look for that. There will always be another way to tell, so what an unrecognised contract pays is left out of the total |
| The token list is down or cut short     | Aave, Spark and Compound are still checked, and the page says the check is incomplete                                                                                                                              |

The tests cover these. [The probe's tests](test/probe.test.js) run on a real EVM and check that the committed bytecode matches the source. [A weekly job](.github/workflows/live.yml) runs the whole check against the real chains.

## What it doesn't do

- It doesn't check Lido, Uniswap positions, staked receipts, Compound V2 or other networks.
- How long an exit was closed before says how it went, not when it opens next.
- The second way out covers Morpho's newer vaults and their direct markets. It doesn't try leaving with a share of the loans instead of cash.
- Watching an address works while the page is open. There's no server to do it after that. The feeds don't need the page.
- Each deposit is tested on its own. Two that depend on the same cash could each work, but not together.
- Two nodes that lie together aren't caught. Smaller Morpho vaults, and vaults by others, are found only if Blockscout lists them.
- An answer is true at one block. In a rush for the exit it can change within minutes.
- Prices come from Aave's oracle, or DefiLlama for assets that Aave doesn't list. The oracle of Aave's version 2 is the last one asked, and it's out of date for a few assets.

## Where things are

| Path                     | What it holds                                                                      |
| ------------------------ | ---------------------------------------------------------------------------------- |
| `src/engine/index.ts`    | The whole check on one network, from an address to an answer for each deposit      |
| `src/engine/discover.ts` | Which tokens are deposits, and which of them can be trusted                        |
| `src/engine/drill.ts`    | One exit: everything first, then the largest amount that works, then a second node |
| `src/engine/ledgers.ts`  | Deposits that are only written down: Compound's and Aave V4's                      |
| `src/engine/exit.ts`     | One vault or market, tested by an address that holds nothing                       |
| `src/engine/second.ts`   | The second way out of Morpho's newer vaults                                        |
| `src/engine/rpc.ts`      | The nodes. It keeps "the contract said no" apart from "the node failed"            |
| `src/engine/types.ts`    | The words the engine uses, such as what a reply, a position and a result can be    |
| `contracts/Probe.sol`    | The probe that counts the money. It's never deployed                               |
| `history/`               | The job that measures, and the format of the public record                         |
| `src/*.jsx`              | The pages                                                                          |
| `fluid/`                 | The article about Fluid's USD vault, with its measurements                         |
| `test/`                  | A made-up network, a real EVM for the probe, and the built app in two browsers     |

The engine is in TypeScript, uses only [viem](https://viem.sh) and doesn't know that there are pages, so it can run anywhere with `fetch`. Node runs it as it is, from version 22.18.

## Running it

```bash
npm install
npm run dev
npm run lint           # types, ESLint and Prettier
npm test               # no network needed
npm run build          # production build in ./dist
npm run test:browser   # the built app in a computer's browser and an iPhone's, with accessibility checks
npm run live           # against the real chains
npm run probe          # rebuild the probe's bytecode
node history/record.mjs data   # add one measurement to a local record
```

Every change goes through [the same steps](.github/workflows/deploy.yml), side by side:

| Step        | What it does                                                                                        |
| ----------- | --------------------------------------------------------------------------------------------------- |
| `code`      | Types, lint, unit and property tests with a minimum coverage, and known flaws in the packages       |
| `app`       | The built app in a computer's browser and an iPhone's, with accessibility checks                    |
| `network`   | The engine against the real chains                                                                  |
| `forks`     | If the engine changed, some answers on each chain against the same exits, executed on a local fork  |
| `ready`     | Passes only if all of those did. Without it, nothing is published                                   |
| `published` | After publishing: the site's files are the ones that were tested, and it works with the real chains |

If something still gets through, [Restore](.github/workflows/restore.yml) puts an earlier commit back. Every week, [the full comparison](.github/workflows/audit.yml) runs with hundreds of exits. To change something, start with [CONTRIBUTING](CONTRIBUTING.md). What changed in each version is in the [CHANGELOG](CHANGELOG.md).

Made by [João Dinis Costa](https://joaodiniscosta.github.io/portfolio/). [AGPL-3.0](LICENSE): use it, change it and share it, but if you publish a changed version, also as a website, its code has to be open under the same licence, with my name kept. Not financial advice.
