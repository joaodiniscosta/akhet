import { percent } from './format.js';

export function headline(r) {
  return {
    open: 'All of it gets out',
    partial: `${percent(r.share)} gets out`,
    shut: 'None of it gets out',
    unknown: 'No clear answer',
    waiting: 'Trying the door',
  }[r.verdict];
}

// The contract writes this text, so anything that looks like a link is left out.
const quote = (said) => (said && !/https?:|www\.|\.[a-z]{2,}/i.test(said) ? ` Its answer was “${said}”.` : '');

export function because(p, r) {
  if (r.verdict === 'waiting') return 'Simulating a full withdrawal.';
  if (r.verdict === 'unknown') {
    return {
      disagree: 'Two nodes gave different answers for the same block, so neither is shown. Run the drill again in a minute.',
      answer: 'The contract accepts the withdrawal but doesn’t report paying anything. It may use a request queue.',
    }[r.why] ?? 'The public nodes didn’t finish the simulation. This says nothing about your deposit. Run the drill again in a minute.';
  }
  if (r.verdict === 'open') {
    const lost = p.kind === 'vault' && r.receive < p.value ? Number(((p.value - r.receive) * 10000n) / p.value) / 100 : 0;
    return lost >= 0.1 ? `The full withdrawal works at this block, but you’d receive ${lost}% less than the vault says it’s worth.` : 'The full withdrawal works at this block.';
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
    ? { contract: p.token, fn: 'redeem', args: [['shares', some ?? p.balance.toString()], ['receiver', owner], ['owner', owner]] }
    : { contract: p.pool, fn: 'withdraw', args: [['asset', p.asset], ['amount', some ?? max], ['to', owner]] };
}
