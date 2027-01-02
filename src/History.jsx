import { useState } from 'react';
import Copy from './Copy.jsx';
import Strip from './Strip.jsx';
import Sun from './Sun.jsx';
import { useSort } from './sort.jsx';
import { CHAINS } from './engine/chains.ts';
import { HOME } from './links.js';
import { DAYS, RECORD, SIZE, feedOf, linkOf } from './record.js';
import { venue } from '../history/format.mjs';
import { dollars } from './format.js';
import { mixes } from './words.js';

const FIRST = 25;
const SIZES = ['Under $10,000', '$10,000', '$100,000', '$1 million', '$10 million'];
const when = (t) =>
  new Date(t * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const day = (t) => new Date(t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
export const openShare = (e) =>
  e.open === null ? '–' : e.open >= 0.9995 ? '100%' : `${Math.floor(e.open * 1000) / 10}%`;

const COLUMNS = {
  exit: { name: 'Exit', get: (e) => e.name, up: true },
  all: { name: 'Deposited', get: (e) => e.all },
  now: { name: 'Largest exit now', get: (e) => e.now.usual * 5 + e.now.either },
  open: { name: '$100k worked', get: (e) => e.open },
};

export default function History({ record, failed }) {
  const [show, setShow] = useState('all');
  const [more, setMore] = useState(false);
  const { sorted, head, menu } = useSort(COLUMNS);
  if (!record) {
    return (
      <section className="panel" aria-labelledby="history-title">
        <h1 id="history-title">{failed ? 'The record didn’t load' : 'Opening the record'}</h1>
        {failed && <p className="under">GitHub didn’t answer. Try again in a minute.</p>}
        {!failed && (
          <div className="horizon is-empty">
            <Sun />
          </div>
        )}
      </section>
    );
  }
  const { exits, times, events } = record;
  const live = exits.filter((e) => e.now);
  const works = live.filter((e) => e.now.usual >= SIZE);
  const order = [...live].sort(
    (a, b) => Number(a.now.usual >= SIZE) - Number(b.now.usual >= SIZE) || a.open - b.open || b.all - a.all,
  );
  const lists = {
    all: order,
    closed: order.filter((e) => e.now.usual < SIZE),
    ever: order.filter((e) => e.open < 0.9995),
  };
  const chosen = sorted(lists[show]);
  const shown = more ? chosen : chosen.slice(0, FIRST);
  const choose = (id) => {
    setShow(id);
    setMore(false);
  };
  return (
    <section className="panel" aria-labelledby="history-title">
      <h1 id="history-title" key="read">
        {works.length} of {live.length} exits could pay out $100,000 now
      </h1>
      <p className="lead">
        Akhet tries to leave the vaults of Morpho’s list and of Fluid, and every asset in the markets of Aave and
        Compound, on Ethereum and Base, if it holds over $1{'\u00a0'}million. It uses a pretend depositor, so nobody’s
        wallet is on record.
      </p>
      <div className="figures">
        <dl>
          <div>
            <dt>Latest</dt>
            <dd>{when(times.at(-1))}</dd>
          </div>
          <div>
            <dt>Measurements</dt>
            <dd>{times.length}</dd>
          </div>
          <div>
            <dt>Since</dt>
            <dd>{day(times[0])}</dd>
          </div>
          <div>
            <dt>Ever closed</dt>
            <dd>{lists.ever.length}</dd>
          </div>
        </dl>
        <p className="key">
          <span>
            <i className="swatch" />
            Worked
          </span>
          <span>
            <i className="swatch is-second" />
            Second way out
          </span>
          <span>
            <i className="swatch is-not" />
            Didn’t
          </span>
        </p>
      </div>

      <div className="list">
        <div className="filters" role="group" aria-label="Which exits to show">
          {[
            ['all', 'All'],
            ['closed', 'Closed now'],
            ['ever', 'Ever closed'],
          ].map(([id, name]) => (
            <button key={id} type="button" aria-pressed={show === id} onClick={() => choose(id)}>
              {name} <span>{lists[id].length}</span>
            </button>
          ))}
        </div>
        {chosen.length > 1 && menu('closed first')}
        {chosen.length === 0 ? (
          <p className="nothing">None.</p>
        ) : (
          <table className="record">
            <colgroup>
              <col style={{ width: '24%' }} />
              <col style={{ width: '9%' }} />
              <col style={{ width: '16%' }} />
              <col style={{ width: '13%' }} />
              <col style={{ width: '28%' }} />
              <col style={{ width: '10%' }} />
            </colgroup>
            <thead>
              <tr>
                {head('exit')}
                {head('all', 'n')}
                {head('now', 'n')}
                {head('open', 'n')}
                <th scope="col">Last {DAYS} days</th>
                <th scope="col">Alerts</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((e) => (
                <tr key={e.key}>
                  <th scope="row">
                    <a href={`${HOME}#${linkOf(e.key)}`}>{e.name}</a>{' '}
                    {mixes(e.name) && <span className="note">Look-alike letters</span>}
                    <span className="place">
                      {venue(e)}, {CHAINS[e.chain].name}
                    </span>
                  </th>
                  <td className="n">{dollars(e.all)}</td>
                  <td className="n">
                    {SIZES[e.now.usual]}
                    {e.now.either > e.now.usual && <span className="place">{SIZES[e.now.either]} the second way</span>}
                  </td>
                  <td className="n strong">{openShare(e)}</td>
                  <td className="days">
                    <Strip exit={e} />
                  </td>
                  <td className="alerts">
                    <Copy value={feedOf(e.key)}>Copy feed</Copy>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!more && chosen.length > FIRST && (
          <button type="button" className="quiet" onClick={() => setMore(true)}>
            Show the other {chosen.length - FIRST}
          </button>
        )}
      </div>

      <div className="below">
        <div>
          <h2>Latest changes</h2>
          {events.length === 0 ? (
            <p>No $100,000 exit has closed or opened since the record began.</p>
          ) : (
            <ul>
              {events.slice(0, 8).map((e) => (
                <li key={`${e.key}${e.time}`}>
                  <span>{when(e.time)}</span> {e.text}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h2>Get told when one closes</h2>
          <p>
            Each exit has its own feed. Paste it into any feed reader, or into a service that turns feeds into email or
            phone alerts. An alert goes out only after a second measurement agrees.
          </p>
          <p>
            <Copy value={`${RECORD}feed.xml`}>Copy the feed for every exit</Copy>
          </p>
        </div>
      </div>
      <p className="proof">
        “Largest exit” is the largest of $10,000, $100,000, $1 million and $10 million that worked, at the prices of the
        day. The past was measured once a day from old blocks, and the present every few hours. An exit stays in the
        record until it holds under $100,000, even if Morpho stops listing it. The days before the record began cover
        only what was listed when it did, so they can look a little better than they were. The full record is public, in{' '}
        <a href="https://github.com/joaodiniscosta/akhet/tree/data">the data branch</a>.
      </p>
    </section>
  );
}
