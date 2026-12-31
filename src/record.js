import { useEffect, useState } from 'react';
import { latest, unpack } from '../history/format.mjs';

export const RECORD = 'https://raw.githubusercontent.com/joaodiniscosta/akhet/data/';
export const SIZE = 2; // the $100,000 exit, third on the scale from 0 to 4
export const DAYS = 90;
export const feedOf = (key) => `${RECORD}feeds/${key.replace(':', '-')}.xml`;
export const keyOf = (chain, at) => `${chain.slug}:${at.toLowerCase()}`;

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
      measured: measured.length,
      open: measured.length ? measured.reduce((s, d) => s + d.open / d.n, 0) / measured.length : null,
    };
  });
  return { exits, byKey: new Map(exits.map((e) => [e.key, e])), times };
}

/** The vaults in the record, so that the check looks into them even if the public token list leaves them out. */
export const vaultsIn = (chain) => async () =>
  (await load()).exits.filter((e) => e.chain === chain.id && e.type !== 'market').map((e) => e.at);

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
