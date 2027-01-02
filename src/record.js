import { useEffect, useState } from 'react';
import { isMarket, latest, unpack, venue } from '../history/format.mjs';

export const RECORD = 'https://raw.githubusercontent.com/joaodiniscosta/akhet/data/';
export const SIZE = 2; // the $100,000 exit, third on the scale from 0 to 4
export const DAYS = 90;
export const feedOf = (key) => `${RECORD}feeds/${key.replace(':', '-')}.xml`;
export const keyOf = (chain, at, part) => `${chain.slug}:${at.toLowerCase()}${part === undefined ? '' : `-${part}`}`;
/** The same exit, as a link names it. */
export const linkOf = (key) => key.replace(':', '-');
/** An asset's name says little without the market that it's in. */
export const named = (e) => (isMarket(e) ? `${e.name} in ${venue(e)}` : e.name);

/**
 * Each time that the $100,000 exit was closed, oldest first, in days. It opened at some moment before the first measurement
 * that says so, and closed after the last one that says it was open, so the lengths are close, not exact.
 */
export function spellsOf(log, times) {
  const spells = [];
  let first = null;
  times.forEach((time, i) => {
    const seen = unpack(log[i]);
    if (!seen) return;
    first ??= time;
    const last = spells.at(-1);
    const closed = seen.usual < SIZE;
    if (closed && (!last || last.ended)) spells.push({ from: time, to: time, ended: false });
    else if (!last || last.ended) return;
    else Object.assign(last, { to: time, ended: !closed });
  });
  return spells.map(({ from, to, ended }) => ({ ended, whole: !ended && from === first, days: (to - from) / 86400 }));
}

let loading;
const load = () =>
  (loading ??= Promise.all(
    ['history.json', 'events.json'].map(async (name) => {
      const response = await fetch(RECORD + name, { signal: AbortSignal.timeout(20000) });
      if (!response.ok) throw new Error(`The record answered ${response.status}`);
      return response.json();
    }),
  )
    .then(([history, events]) => ({ ...read(history), events }))
    .catch((e) => {
      loading = undefined;
      throw e;
    }));

/** Turns the compact record into one entry a day for each exit. A day counts as open only as far as its worst measurement. */
export function read({ times, items }) {
  const today = Math.floor(times.at(-1) / 86400);
  const exits = Object.entries(items).map(([key, { log, ...item }]) => {
    const days = Array(DAYS).fill(null);
    times.forEach((time, i) => {
      const seen = unpack(log[i]);
      const k = DAYS - 1 - (today - Math.floor(time / 86400));
      if (!seen || k < 0) return;
      const day = (days[k] ??= { usual: 4, either: 4, open: 0, n: 0 });
      day.usual = Math.min(day.usual, seen.usual);
      day.either = Math.min(day.either, seen.either);
      day.n += 1;
      day.open += seen.usual >= SIZE ? 1 : 0;
    });
    const measured = days.filter(Boolean);
    return {
      key,
      ...item,
      days,
      now: latest(log, times),
      spells: item.of < SIZE ? null : spellsOf(log, times),
      measured: measured.length,
      open: measured.length ? measured.reduce((s, d) => s + d.open / d.n, 0) / measured.length : null,
    };
  });
  return { exits, byKey: new Map(exits.map((e) => [e.key, e])), times };
}

/** The vaults in the record, so that the check looks into them even if the public token list leaves them out. */
export const vaultsIn = (chain) => async () =>
  (await load()).exits.filter((e) => e.chain === chain.id && !isMarket(e)).map((e) => e.at);

export function useRecord(wanted) {
  const [state, setState] = useState({});
  useEffect(() => {
    if (!wanted) return undefined;
    let on = true;
    load().then(
      (record) => on && setState({ record }),
      () => on && setState({ failed: true }),
    );
    return () => {
      on = false;
    };
  }, [wanted]);
  return state;
}
