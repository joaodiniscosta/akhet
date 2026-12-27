import { useState } from 'react';

/**
 * Sorting for a table. `columns` maps an id to { name, get, up }: `get` reads the value, and `up` says that
 * the smallest comes first, as for names. Without a choice the rows keep the order they came in.
 */
export function useSort(columns, enabled = true) {
  const [by, setBy] = useState(null); // { id, up }
  const now = enabled ? by : null;
  const pick = (id) =>
    setBy((b) => {
      const { up = false } = columns[id];
      return b?.id !== id ? { id, up } : b.up === up ? { id, up: !up } : null;
    });
  const sorted = (rows) => {
    if (!now) return rows;
    const { get } = columns[now.id];
    const sign = now.up ? 1 : -1;
    return [...rows].sort((a, b) => {
      const [x, y] = [get(a), get(b)];
      if (x === null || y === null) return Number(x === null) - Number(y === null); // what isn't known goes last, either way
      return sign * (typeof x === 'string' ? x.localeCompare(y, 'en', { sensitivity: 'base' }) : x - y);
    });
  };
  const head = (id, className = '') => (
    <th
      scope="col"
      key={id}
      className={className}
      aria-sort={now?.id === id ? (now.up ? 'ascending' : 'descending') : undefined}
    >
      <button type="button" className="sort" disabled={!enabled} onClick={() => pick(id)}>
        {columns[id].name}
      </button>
    </th>
  );
  /** Small screens show cards without column names, so the same choice is a menu there. */
  const menu = (usual) => (
    <label className="sort-menu">
      Sort by
      <select
        value={now ? `${now.id}${now.up ? '+' : '-'}` : ''}
        disabled={!enabled}
        onChange={({ target: { value } }) => setBy(value ? { id: value.slice(0, -1), up: value.endsWith('+') } : null)}
      >
        <option value="">{usual}</option>
        {Object.entries(columns).flatMap(([id, { name, up }]) =>
          (up
            ? [
                ['+', 'A to Z'],
                ['-', 'Z to A'],
              ]
            : [
                ['-', 'highest first'],
                ['+', 'lowest first'],
              ]
          ).map(([sign, how]) => (
            <option key={id + sign} value={id + sign}>
              {name}, {how}
            </option>
          )),
        )}
      </select>
    </label>
  );
  return { sorted, head, menu };
}
