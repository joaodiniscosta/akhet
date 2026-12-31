import { dollars, percent } from './format.js';

/** The answer in one line. `whole` is whether everything the address holds was found. */
export function headline(sum, whole) {
  // A price can go missing on any day. What's stuck without one can't be in the dollars, so it's said in words.
  const more = sum.stuck ? `, and ${sum.stuck} stuck without a price` : '';
  if (!sum.counted) return `${dollars(sum.unsure)} could leave now, from contracts Akhet doesn’t recognise${more}`;
  if (more) return `${dollars(sum.free)} of ${dollars(sum.all)} could leave now${more}`;
  if (sum.all - sum.free < Math.max(0.01, sum.all * 0.0001))
    return !whole || sum.unanswered
      ? `All ${dollars(sum.all)} found so far could leave now`
      : sum.claims
        ? `All ${dollars(sum.all)} in contracts Akhet recognises could leave now` // and something else is stuck
        : `All ${dollars(sum.all)} could leave now`;
  return `${dollars(sum.free)} of ${dollars(sum.all)} could leave now`;
}

/** Whether two deposits that could leave are in the same asset, and so might need the same cash. */
export function mayCompete(rows) {
  const seen = new Set();
  return rows.some(({ p, r }) => {
    if (r.verdict !== 'open' && r.verdict !== 'partial') return false;
    const asset = `${p.chain}${p.asset.toLowerCase()}`;
    return seen.has(asset) || !seen.add(asset);
  });
}

const LATIN = /\p{Script=Latin}/u;
const OTHER = /(?!\p{Script=Latin})\p{L}/u;
/** Whether a name mixes alphabets. A Cyrillic К looks like a Latin one, so a name can pass for another. */
export const mixes = (name) => LATIN.test(name) && OTHER.test(name.replace(/[µΞξτ]/g, ''));

/** One or two words for the table. */
export function status(r) {
  return { open: 'All', partial: percent(r.share), shut: 'None', unknown: 'No answer', waiting: 'Testing' }[r.verdict];
}

/** How much less arrives than the deposit is said to be worth, in hundredths. */
const lostPart = (p, r) => (r.receive < p.value ? Number(((p.value - r.receive) * 10000n) / p.value) / 100 : 0);

/** The reason in a word or two. The full sentence is one click away. */
export function reason(r, p) {
  if (r.verdict === 'open') return lostPart(p, r) >= 0.1 ? `${lostPart(p, r)}% less arrives` : '';
  if (r.verdict === 'waiting') return '';
  if (r.verdict === 'unknown')
    return (
      { disagree: 'Nodes disagree', answer: 'No money arrives', code: 'Wallets differ', gas: 'Too much gas' }[r.why] ??
      'Nodes busy'
    );
  return {
    cash: 'No free cash',
    shortfall: 'Contract fails',
    debt: 'Covers a loan',
    paused: 'Paused',
    gate: 'Not allowed',
    wait: 'Waiting period',
    silent: 'Refused',
    other: 'Refused',
  }[r.refusal?.kind ?? 'silent'];
}

// The contract writes this text, so anything that looks like a link is left out.
const quote = (said) => (said && !/https?:|www\.|\.[a-z]{2,}/i.test(said) ? ` Its answer was “${said}”.` : '');

export function because(p, r) {
  if (r.verdict === 'waiting') return 'Simulating a full withdrawal.';
  if (r.verdict === 'unknown') {
    return (
      {
        disagree: 'Two nodes gave different answers for the same block, so neither is shown. Check again in a minute.',
        code: 'The contract answers a plain account differently from this simulation, so there’s no telling what you would get.',
        gas: 'The withdrawal takes more gas than one transaction can have, so it couldn’t be sent as it is.',
        answer: 'The contract accepts the withdrawal, but no money arrives. It may use a request queue.',
      }[r.why] ??
      'The public nodes didn’t finish the simulation. This says nothing about your deposit. Check again in a minute.'
    );
  }
  if (r.verdict === 'open') {
    const lost = lostPart(p, r);
    return lost >= 0.1
      ? `The full withdrawal works, but ${lost}% less arrives than the ${p.kind} says the deposit is worth.`
      : 'The full withdrawal works at this block.';
  }
  const thing = p.kind === 'vault' ? 'vault' : 'market';
  return {
    cash: `The ${thing} doesn’t hold enough free cash to pay you in full. More may appear as borrowers repay or others deposit.`,
    shortfall: `The ${thing}’s contract fails while gathering the cash to pay you.`,
    debt: 'You have a loan against this deposit. Taking more out would leave the loan without enough cover. Repay some of it first.',
    paused: `Withdrawals from this ${thing} are paused.`,
    gate: 'The vault’s rules don’t let this address withdraw.',
    wait: 'The contract refuses an instant withdrawal. It may have a waiting period or a queue.',
    silent: 'The contract refuses the withdrawal and gives no reason.',
    other: `The contract refuses the withdrawal.${quote(r.refusal?.said)}`,
  }[r.refusal?.kind ?? 'silent'];
}

export function byHand(p, owner, r) {
  const max = '115792089237316195423570985008687907853269984665640564039457584007913129639935';
  const some = r.verdict === 'partial' ? r.out.toString() : null;
  return p.kind === 'vault'
    ? {
        contract: p.token,
        fn: 'redeem',
        args: [
          ['shares', some ?? p.balance.toString()],
          ['receiver', owner],
          ['owner', owner],
        ],
      }
    : {
        contract: p.pool,
        fn: 'withdraw',
        args: [
          ['asset', p.asset],
          ['amount', some ?? max],
          ['to', owner],
        ],
      };
}
