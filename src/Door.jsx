import { useEffect, useRef, useState } from 'react';

const still = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Eases from the last value to the new one, so the door swings when an answer arrives. */
function useSwing(target) {
  const [value, setValue] = useState(target);
  const now = useRef(target);
  useEffect(() => {
    const from = now.current;
    if (from === target) return undefined;
    if (still()) { now.current = target; setValue(target); return undefined; }
    let frame; let start;
    const step = (t) => {
      start ??= t;
      const p = Math.min(1, (t - start) / 900);
      now.current = from + (target - from) * (1 - (1 - p) ** 3);
      setValue(now.current);
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return value;
}

/** A door whose gap is the share that gets out: at 40%, two fifths of the doorway is clear. */
export default function Door({ share = 0, state = 'open' }) {
  const s = useSwing(state === 'waiting' || state === 'unknown' ? 0 : share);
  const W = 180; const H = 340; const x = 40; const y = 20;
  const edge = x + W * (1 - 0.86 * s);
  const lean = 30 * Math.sqrt(1 - (1 - 0.86 * s) ** 2);
  const floor = y + H;
  return (
    <svg className={`door is-${state}`} viewBox="0 0 330 420" aria-hidden="true">
      <polygon className="spill" points={`${edge},${floor} ${x + W},${floor} ${x + W + 94 * s},420 ${edge + 34 * s},420`} />
      <rect className="frame" x={x - 12} y={y - 12} width={W + 24} height={H + 12} />
      <rect className="light" x={x} y={y} width={W} height={H} />
      <polygon className="leaf" points={`${x},${y} ${edge},${y - lean * 0.3} ${edge},${floor + lean} ${x},${floor}`} />
      <polygon className="bar" points={`${x + (edge - x) * 0.12},${y + H * 0.53} ${x + (edge - x) * 0.9},${y + H * 0.53 + lean * 0.2} ${x + (edge - x) * 0.9},${y + H * 0.58 + lean * 0.24} ${x + (edge - x) * 0.12},${y + H * 0.58}`} />
      {state === 'unknown' && <text className="ask" x={x + W / 2} y={y + H * 0.4}>?</text>}
    </svg>
  );
}
