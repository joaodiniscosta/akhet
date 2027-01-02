# Changelog

## Unreleased

New:

- A vault can be tested before depositing. Paste its address or its link, choose an amount, and see whether it could leave now, the most that could, and how the exit went over the last 90 days.
- Compound V3, Aave V4 and Fluid's vaults, with the steps to leave each of them. Aave's tokenized V4 vaults are recognised too.
- Somebody who's stuck reads how long that exit has been closed, and how long it took before.
- Each exit in the public record has a page of its own, so a link says what it's about, and a list links to all of them.
- The record follows Compound V3, Aave V4, Fluid and the main savings vaults, and fills in their last 90 days.
- An article about Fluid's USD vault in December 2026, with its own measurements.
- Fixed: when a token burns all the gas instead of refusing, as USDT does when the cash is short, the largest amount that can leave is found instead of giving no answer.

Wrong answers:

- An exit could be shown as open when only the simulation would be paid, when it takes more gas than a transaction can have, or when it refuses smart contract wallets.
- One node could take the whole check to an old block, hide deposits, vouch for a fake vault, say what kind of account an address is, or choose the address of a name.
- A partial amount could be confirmed by the node that found it. Small ones were up to 3% too low, and an exit with a minimum could be missed.
- When a node ran out of time, no other was asked. When only one had listed the deposits, nothing said so, and a token that burns gas could cause that on purpose.
- One empty entry in the public token list failed the check of the whole network.
- When a full exit paid less than the deposit was worth, the total hid the loss.
- The headline could say that all could leave while a deposit without a price, or in a contract Akhet doesn't recognise, was stuck. Fewer have none now, because Aave's older oracle is asked too.
- The front page counted the cash of paused assets.
- Ninety days of Base's past in the record were really nine. The next runs measure them again.

What changes in the page:

- The total has only the contracts that Akhet recognises, now with the savings vaults of Sky and Ethena. What leaves the others is shown apart, because a contract can be written to pay only in a simulation.
- The steps to withdraw show the whole address that gets the money, for the second way out too.
- Vaults in the public record and Euler's own list are checked even if the public token list leaves them out.
- It says when deposits may need the same cash, and marks names that mix alphabets.
- The page opens in half the time, without waiting for the network. What arrives comes up softly, the drawing rises from the horizon as the sun goes under, and nothing jumps.
- Going down a page, each section opens with its line, its title comes out from behind it, and the drawings rise when they're reached.
- The links on a vault's own page no longer load the app again.

Everything else:

- Tenderly replaces 1RPC, which failed often and passed the address on to other companies.
- A vault stays in the record until it holds under $100,000, and then the feeds say that it left. An exit that closed after a day without answers is reported, and an alert needs two nodes.
- The job that writes the record no longer runs packages from npm, and what it receives from the job that does is checked and kept away from git's settings.
- The app opens with a third less code. The names of Ethereum's name service are read by a part that loads when somebody types one.

## 1.2.0, 27 December 2026

- The engine is written in TypeScript.
- Fixed: after a market short of cash refused a withdrawal, the same refusal from another deposit could get the wrong explanation until the page was reloaded.
- Fixed: an exit that no node had answered for days could still show its old answer as the latest. Now it's kept for one day.
- Fixed: the feeds link to the app's own address.
- The built app is tested in two browsers before each publication, with accessibility checks.
- A picture and a description when the link is shared.

## 1.1.0, 26 December 2026

- A second way out for Morpho's newer vaults, with what it costs and the exact call.
- A public record of every main exit, measured several times a day, with feeds and a History page.
- An address can be watched, and the page says what changed.
- Every table can be sorted, and the page opens with a sunrise.
- The licence is the AGPL-3.0.

## 1.0.0, 26 December 2026

- Every exit is measured by a probe that counts the tokens that arrive, instead of believing the contract.
- Answers in dollars, with a new interface.

## 0.1.0, 25 December 2026

- The first version, called Firedrill: it simulates leaving every deposit an address holds, and a second node confirms.
