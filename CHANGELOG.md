# Changelog

## Unreleased

Wrong answers:

- An exit could be shown as open when only the simulation would be paid, when it takes more gas than a transaction can have, or when it refuses smart contract wallets.
- One node could take the whole check to an old block, hide deposits, vouch for a fake vault, or choose the address of a name.
- A partial amount could be confirmed by the node that found it. Small ones were up to 3% too low.
- When a node ran out of time, no other was asked.
- When a full exit paid less than the deposit was worth, the total hid the loss.
- The headline could say that all could leave while a deposit without a price was stuck.

Everything else:

- The steps to withdraw show the whole address that gets the money.
- The past of Base was measured on the wrong days: ninety days of it were really nine. `history/forget.mjs` takes them out, so they're measured again.
- An exit that closed after a day without answers is reported, and an alert needs two nodes.
- The job that writes the record no longer runs packages from npm.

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
