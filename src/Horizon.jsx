import Sun from './Sun.jsx';

/**
 * One block per deposit, as wide as its value. It stands above the horizon by the share that can leave now,
 * and what can't leave hangs below. The part with a second way out is solid grey. The table under it holds the same numbers.
 */
export default function Horizon({ blocks, label, active, onActive, onPick }) {
  const all = blocks.reduce((sum, b) => sum + b.size, 0);
  // Slivers thinner than a third of a percent can't be read or pointed at, so they share one block.
  const large = blocks.filter((b) => b.size / all >= 0.0035);
  const small = blocks.filter((b) => b.size / all < 0.0035);
  const rest = small.reduce((sum, b) => sum + b.size, 0);
  const shown =
    rest > 0
      ? [
          ...large,
          {
            id: 'rest',
            name: `${small.length} more`,
            size: rest,
            share: small.reduce((sum, b) => sum + b.size * b.share, 0) / rest,
            second: small.reduce((sum, b) => sum + b.size * (b.second ?? 0), 0) / rest,
          },
        ]
      : large;
  return (
    <div className="horizon" role="img" aria-label={label} onMouseLeave={() => onActive?.(null)}>
      <Sun />
      {shown.map((b, i) => (
        <div
          key={b.id}
          className={`block${b.waiting ? ' is-waiting' : ''}${active === b.id ? ' is-active' : ''}`}
          style={{ flexGrow: b.size / all, '--share': b.share, '--second': b.second ?? 0, '--i': Math.min(i, 30) }}
          onMouseEnter={() => onActive?.(b.id)}
          onClick={() => b.id !== 'rest' && onPick?.(b.id)}
        >
          <span className="free" />
          <span className="held" />
          <span className="second" />
          <span className="name">{b.name}</span>
        </div>
      ))}
    </div>
  );
}
