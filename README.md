# Firedrill

**Could you get your DeFi deposit out right now?** Paste an address. Firedrill simulates withdrawing every deposit it finds and shows which exits work.

You don't connect a wallet or sign anything, and there's no server.

## Why

Vaults and lending markets lend your deposit out. When too many people leave at once, the balance on your screen stays the same, but the withdrawal fails.

On 25 December 2026 the same simulation ran on 1,629 deposits in 201 listed Morpho vaults on Ethereum and Base:

| | |
| --- | --- |
| Deposits that couldn't leave in full | 208 of 1,629 |
| Vaults where none of the deposits tried could leave in full | 9 of 201 |
| Full exits that worked in Vault V2 contracts | 875 |
| Of those, contracts whose own `maxRedeem` said zero | 872 |

The last row is why it simulates instead of reading a number. The sample covers vaults with over $10,000 and up to ten deposits each, the five largest and five at random among the first sixty listed, so large deposits are over-represented.

## How it works

1. **Find.** Blockscout lists the tokens an address holds, and the receipts of the main Aave and Spark markets are read from the chain, so those never depend on the list. Each contract is asked whether it's an ERC-4626 share or a receipt from an Aave-style market. Balances are read again on-chain.
2. **Try.** `eth_call` runs the real `redeem` or `withdraw` with the depositor as sender. If it reverts, a search finds the largest amount that goes through, rounded down.
3. **Confirm.** A second node repeats the answer at the same block. If they disagree, no answer is shown.

A node failure is never reported as a closed exit. The tests cover that, along with lying nodes, tokens that burn all the gas, and contracts that accept a withdrawal and pay nothing.

## What it doesn't do

- It doesn't check Aave V4, Lido, Compound, Uniswap positions, staked receipts or other networks.
- It believes the amount a contract says it would pay. A malicious contract could lie.
- An answer is true at one block. In a rush for the exit it can change within minutes.

## Running it

```bash
npm install
npm run dev
npm test
npm run build
```

`src/engine` has no dependency on the interface, so it can run anywhere with `fetch`.

Made by [João Dinis Costa](https://joaodiniscosta.github.io/portfolio/). Not financial advice.
