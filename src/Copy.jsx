import { useState } from 'react';

export default function Copy({ value, children = 'Copy' }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setDone(true);
      setTimeout(() => setDone(false), 1600);
    } catch {
      /* the text can still be selected */
    }
  };
  return (
    <button type="button" className="quiet" onClick={copy}>
      {done ? 'Copied' : children}
    </button>
  );
}
