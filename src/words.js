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

/** The reason in a sentence. `pretend` is for somebody who only asks what would happen, and holds nothing yet. */
export function because(p, r, pretend = false) {
  if (r.verdict === 'waiting') return 'Simulating a full withdrawal.';
  if (r.verdict === 'unknown') {
    return (
      {
        pretend:
          'Akhet can only test this by pretending to hold it, and the contract keeps its balances in a way that leaves no room for that. An address that really holds it can still be checked.',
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
  if (pretend && r.refusal?.kind === 'gate') return 'The vault’s rules only let some addresses withdraw.';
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
        args: {
          aave: [
            ['asset', p.asset],
            ['amount', some ?? max],
            ['to', owner],
          ],
          // Cover earns nothing, and Compound takes only its exact amount.
          compound: [
            ['asset', p.asset],
            ['amount', some ?? (p.part === undefined ? max : p.balance.toString())],
          ],
          spoke: [
            ['reserveId', p.part],
            ['amount', some ?? max],
            ['onBehalfOf', owner],
          ],
        }[p.style ?? 'aave'],
      };
}

const long = (days) => (days < 1 ? 'under a day' : days < 1.5 ? 'a day' : `${Math.round(days)} days`);
const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

/**
 * What the record says to somebody who's stuck: how long this exit has been closed, and how long it took before.
 * It's about the $100,000 exit, which is the one that the record follows.
 */
export function pastOf({ spells, measured }) {
  if (!measured || !spells) return ''; // nobody has $100,000 in something that holds less
  const now = spells.find((s) => !s.ended);
  const before = spells.filter((s) => s.ended);
  const lasted = before.map((s) => s.days).sort((a, b) => a - b);
  const took =
    before.length < 3
      ? `for ${lasted.map(long).join(' and ')}`
      : `for ${long(lasted[Math.floor((lasted.length - 1) / 2)])} in the middle case and ${long(lasted.at(-1))} at most`;
  const history = before.length ? `closed ${times(before.length)} in ${measured} days, ${took}` : '';
  if (!now)
    return history
      ? `The $100,000 exit ${history}. That says how it went, not how it will go.`
      : `The $100,000 exit never closed in the ${measured} days on record. That says how it went, not how it will go.`;
  const since = now.whole
    ? `The $100,000 exit hasn’t worked in any of the ${measured} days on record.`
    : `The $100,000 exit has been closed for ${long(now.days)}.`;
  if (now.whole) return since;
  return `${since} ${history ? `Before that it ${history}.` : `Before that it hadn’t closed in the ${measured} days on record.`} That says how it went, not when it opens next.`;
}

/** The headline for somebody who asks about an amount: `size` is what they asked about, and `out` what would arrive. */
export const tried = (r, size, out) =>
  ({
    open: `${size} could leave now`,
    partial: `Only ${out} of ${size} could leave now`,
    shut: `${size} couldn’t leave now, and neither could less`,
    unknown: `No answer for ${size}`,
  })[r.verdict];

/** An amount as people write it: 25000, $25,000, 25k or 1.5m. Null if it isn't one, or if it's out of reason. */
export function sizeIn(text) {
  const [, n, letter] = /^\$?\s*(\d[\d,]*(?:\.\d+)?)\s*([km]?)$/i.exec(text.trim()) ?? [];
  const size = Number(n?.replaceAll(',', '')) * { '': 1, k: 1e3, m: 1e6 }[(letter ?? '').toLowerCase()];
  return size >= 1 && size <= 1e10 ? size : null;
}
