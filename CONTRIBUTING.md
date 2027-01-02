# Contributing

Akhet does one thing: it says how much of a deposit could leave right now, and it would rather give no answer than a wrong one. Changes that make its answers truer, or cover more deposits, are welcome.

## What helps most

- **A wrong answer.** Open an issue with the network, the contract and the block. With those three, anyone can repeat it.
- **A refusal that nobody explains.** If a deposit says "Refused" and you know what the contract meant, its error belongs in `src/engine/reasons.ts`.
- **Another market or vault.** Open an issue first, so we can agree on how to tell a real one from a fake.

A security problem doesn't go in an issue: see [SECURITY](SECURITY.md).

## Before a pull request

```bash
npm install
npm run lint           # types, ESLint and Prettier. npm run format fixes the format
npm test
npm run build
npx playwright install chromium webkit   # once
npm run test:browser
```

- A change to an answer needs a test that failed before it. `test/fake.js` is a made-up network where a contract is a few lines.
- The engine, in `src/engine`, doesn't import anything from the pages.
- If a node fails, the answer is "No answer", never "closed".
- After changing `contracts/Probe.sol`, run `npm run probe`. The tests check that the bytecode matches the source.
- New text in the app is short, in plain words, and says what happened rather than what somebody should do with their money.

## Where a change goes

To `dev`, in a pull request. `main` is what's published, and what measures the public record.

- **A version** is one pull request from `dev` to `main`, with the changelog. Merge it with a merge commit, because a squash would make the two branches different.
- **An urgent fix** is a pull request to `main`, and then another from `main` to `dev`.

By sending a change you agree that it's published under the same licence as the rest, the [AGPL-3.0](LICENSE).
