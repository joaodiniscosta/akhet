// What somebody pasted: an address, a name, or a link to a vault from the site they were looking at.
import { readKey } from './engine/exit.ts';
import { CHAINS } from './engine/chains.ts';

const ADDRESS = /0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/; // what's longer is a transaction or a Morpho market, not an address
const OURS = /(?:#|\/v\/)([a-z]+-0x[0-9a-f]{40}(?:-\d{1,3})?)\/?$/i;
const NAME = /^[^\s/]+\.[a-z]+$/i;

/** The network that a link is about, if it says so. Only used to choose when both have something at the address. */
const networkOf = (text) => {
  const words = text.toLowerCase().split(/[^a-z0-9]+/);
  if (words.some((w) => ['base', 'basescan', '8453'].includes(w))) return CHAINS[8453];
  return words.some((w) => ['ethereum', 'mainnet', 'etherscan'].includes(w)) ? CHAINS[1] : null;
};

/**
 * Reads what was typed. Gives one of these, or null:
 * `{ key }` for an exit, `{ owner }` for an address that has to be treated as a depositor's, `{ address, near }`,
 * `{ asset, chain }` for Aave's own links, which name the asset and not the contract, and `{ name }` for an ENS name.
 */
export function readInput(input) {
  const text = input.trim();
  if (readKey(text)) return { key: text.toLowerCase() };
  const [, owner] = /^address-(0x[0-9a-fA-F]{40})$/.exec(text) ?? [];
  if (owner) return { owner };
  const isLink = /^(https?:\/\/|[\w-]+(\.[\w-]+)+\/)/i.test(text);
  if (!isLink) {
    if (/^0x[0-9a-fA-F]{40}$/i.test(text)) return { address: text, near: null };
    return NAME.test(text) ? { name: text } : null;
  }
  const near = networkOf(text);
  const asset = /[?&]underlyingAsset=(0x[0-9a-fA-F]{40})/.exec(text)?.[1];
  if (asset) return near && /[?&]marketName=proto_(mainnet|base)_v3\b/.test(text) ? { asset, chain: near } : null;
  const key = OURS.exec(text)?.[1]; // one of our own links
  if (key && readKey(key)) return { key: key.toLowerCase() };
  const address = ADDRESS.exec(text)?.[0];
  return address ? { address, near } : null;
}
