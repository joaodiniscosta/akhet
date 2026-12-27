import { useEffect } from 'react';

const LEAST = 1150; // the sun takes this long to come up, and less would only be a flicker
const MOST = 2600; // after that the page opens anyway, so nobody waits to type an address
const EASE = 'cubic-bezier(0.3, 0.6, 0.1, 1)';

/** Opens the page. The line under the sun becomes the horizon of the drawing, and what can leave rises from it. */
function open() {
  const root = document.documentElement;
  const cover = document.querySelector('.dawn');
  if (!cover || root.dataset.dawn !== '') return;
  root.dataset.dawn = 'over';
  setTimeout(() => {
    delete root.dataset.dawn;
  }, 1900);
  cover.classList.add('is-over');
  const end = () => cover.remove();
  const ground = [...document.querySelectorAll('.horizon')].find((e) => e.offsetParent);
  const to = ground?.getBoundingClientRect();
  const y = to && to.top + (to.height - 1) / 2;
  if (!to || y > window.innerHeight - 20 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    setTimeout(end, 500);
    return;
  }
  const move = (element, frame, options) =>
    element.animate([{}, frame], { duration: 780, easing: EASE, fill: 'forwards', ...options });
  const line = cover.querySelector('.line');
  const from = line.getBoundingClientRect();
  move(line, {
    transform: `translate(${to.left - from.left}px, ${y - from.top}px) scaleX(${to.width / from.width})`,
  }).finished.then(end, end);
  const sun = cover.querySelector('.sun');
  const at = sun.getBoundingClientRect();
  move(sun, {
    transform: `translate(${to.left + to.width / 2 - at.left - at.width / 2}px, ${y - at.top - at.height / 2}px)`,
  });
  if (!ground.classList.contains('is-empty')) {
    // the drawing is there already, so the sun goes under
    move(sun.querySelector('circle'), { transform: 'translateY(21px)' }, { duration: 420 });
    move(sun.querySelector(':scope > path'), { opacity: 0 }, { duration: 260 });
  }
}

/** Keeps the first moment until there's something to show, within limits. */
export function useDawn(ready) {
  useEffect(() => {
    const timer = setTimeout(open, Math.max(0, (ready ? LEAST : MOST) - performance.now()));
    return () => clearTimeout(timer);
  }, [ready]);
}
