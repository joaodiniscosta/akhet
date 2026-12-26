# Akhet

**How much of your DeFi deposit could you withdraw right now?** Paste an address. Akhet simulates withdrawing every deposit it finds in Aave, Spark and ERC-4626 vaults on Ethereum and Base, and answers in dollars.

You don't connect a wallet or sign anything, and there's no server.

## Why

Vaults and lending markets lend your deposit out. When too many people leave at once, the balance on your screen stays the same, but the withdrawal fails.

On 25 December 2026 an early version of this simulation ran on 1,629 deposits in 201 listed Morpho vaults:

| Deposit size | Tested | Couldn't leave in full | Share |
| --- | ---: | ---: | ---: |
| Under $1,000 | 349 | 21 | 6% |
| $1,000 to $10,000 | 278 | 22 | 8% |
| $10,000 to $100,000 | 378 | 38 | 10% |
| $100,000 to $1 million | 407 | 58 | 14% |
| Over $1 million | 217 | 69 | 32% |

The sample covers vaults with over $10,000 and up to ten deposits each, the five largest and five at random among the first sixty listed, so large deposits are over-represented.

Reading a contract's own limit isn't enough: of 875 full exits that worked in Morpho's newer vaults, 872 came from contracts whose `maxRedeem` said zero.

## How it works

1. **Find.** Blockscout lists the tokens an address holds. The receipts of the main Aave and Spark markets are read from the chain, so those never depend on the list.
2. **Try.** `eth_call` runs the real `redeem` or `withdraw`. If it reverts, a search finds the largest amount that goes through, rounded down.
3. **Measure.** The call goes through [a small probe](contracts/Probe.sol) that a state override places at the depositor's own address, for that one simulation. The vault sees the depositor as `msg.sender` and `tx.origin`, and the probe counts the tokens that arrive. What the contract claims to have paid is ignored.
4. **Confirm.** A second node repeats the answer at the same block. If they disagree, no answer is shown.

## What it's built to survive

| Problem | What happens |
| --- | --- |
| A contract says it paid and didn't | The probe counts nothing arriving, so the exit isn't called open |
| A fake vault claims you own millions | Only vaults that Morpho's or Euler's factory confirms can add stuck money to the total |
| A fake receipt claims to belong to Aave | It's dropped, because Aave's own list doesn't include it |
| A token burns all the gas | It's isolated and skipped |
| A node fails, lies or ignores the probe | Another node answers, or you see "No answer". A node failure is never shown as a closed exit |
| The token list is down or cut short | Aave and Spark are still checked, and the page says the check is incomplete |

The tests cover these. [The probe's tests](test/probe.test.js) run on a real EVM and check that the committed bytecode matches the source. [A weekly job](.github/workflows/live.yml) runs the whole check against the real chains.

## What it doesn't do

- It doesn't check Aave V4, Lido, Compound, Uniswap positions, staked receipts or other networks.
- It tests the standard withdrawal only. When cash runs short, Morpho's app can offer [other routes out of some vaults](https://docs.morpho.org/get-started/resources/apps/vault/).
- Each deposit is tested on its own. Two that depend on the same cash could each work, but not together.
- An answer is true at one block. In a rush for the exit it can change within minutes.
- Prices come from Aave's oracle, or DefiLlama for assets that Aave doesn't list.

## Running it

```bash
npm install
npm run dev
npm test         # no network needed
npm run live     # against the real chains
npm run probe    # rebuild the probe's bytecode
```

`src/engine` has no dependency on the interface, so it can run anywhere with `fetch`.

Made by [João Dinis Costa](https://joaodiniscosta.github.io/portfolio/). MIT licence. Not financial advice.
