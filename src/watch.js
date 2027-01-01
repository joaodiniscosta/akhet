// Watching an address: the last answers are kept in this browser, and only there, so the next check can say what changed.
const NAME = 'akhet.watch';
const WHOLE = 0.999;

export const loadWatch = () => {
  try {
    const w = JSON.parse(localStorage.getItem(NAME));
    return w?.address && w.seen ? w : null;
  } catch {
    return null;
  }
};
export const saveWatch = (w) => {
  try {
    if (w) localStorage.setItem(NAME, JSON.stringify(w));
    else localStorage.removeItem(NAME);
  } catch {
    /* private windows may refuse */
  }
};

/** The share of each recognised deposit that could leave, by either way, counting a penalty as money that got out. */
export function snapshot(rows) {
  const seen = {};
  for (const { p, r } of rows) {
    if (!p.known || !['open', 'partial', 'shut'].includes(r.verdict)) continue;
    const out =
      r.verdict === 'open'
        ? 1
        : Number(((r.forced ? r.forced.receive + r.forced.cost : r.receive) * 10000n) / p.value) / 10000;
    seen[`${p.chain}${p.token}${p.part ?? ''}`] = { name: p.title, unit: p.unit.symbol, share: Math.min(1, out) };
  }
  return seen;
}

/** What changed for the depositor: exits that no longer let everything out, and exits that do again. */
export function changes(before, now) {
  return Object.entries(now).flatMap(([key, { name, unit, share }]) => {
    const was = before[key];
    if (!was || was.share >= WHOLE === share >= WHOLE) return [];
    return [
      share >= WHOLE
        ? `${unit} in ${name}: everything could leave again.`
        : `${unit} in ${name}: ${share < 0.0001 ? 'nothing' : `only ${Math.floor(share * 100)}%`} could leave now.`,
    ];
  });
}

export async function askToNotify() {
  try {
    if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission();
  } catch {
    /* not on this browser */
  }
}
export function notify(lines) {
  try {
    if ('Notification' in window && Notification.permission === 'granted')
      new Notification('An exit changed', { body: lines.join('\n'), tag: 'akhet' });
  } catch {
    /* phones only allow this for installed apps */
  }
}
export const canNotify = () => {
  try {
    return Notification.permission === 'granted';
  } catch {
    return false;
  }
};
