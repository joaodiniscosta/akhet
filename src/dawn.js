import { useEffect } from 'react';
import { HOME } from './links.js';

const SUNRISE = 800; // as long as the sun takes to come up. What's read from the network arrives later, on the page itself
const EASE = 'cubic-bezier(0.3, 0.6, 0.1, 1)';

/** Opens the page. The line under the sun becomes the horizon of the drawing, and what can leave rises from it. */
function open(again) {
  const root = document.documentElement;
  const cover = document.querySelector('.dawn');
  if (!cover || root.dataset.dawn !== '') return;
  const end = () => cover.remove();
  const ground = again ? null : [...document.querySelectorAll('.horizon')].find((e) => e.offsetParent);
  const to = ground?.getBoundingClientRect();
  const y = to && to.top + (to.height - 1) / 2;
  const still = !to || y > window.innerHeight - 20 || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  root.dataset.dawn = still ? 'still' : 'over';
  setTimeout(() => {
    delete root.dataset.dawn;
  }, 700);
  if (still) {
    setTimeout(end, 360);
    return;
  }
  const move = (element, frame, options) =>
    element.animate([{}, frame], { duration: 560, easing: EASE, fill: 'forwards', ...options });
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
    move(sun.querySelector('circle'), { transform: 'translateY(21px)' }, { duration: 300 });
    move(sun.querySelector(':scope > path'), { opacity: 0 }, { duration: 200 });
  }
}

/** The sun comes up once a visit. Coming from another page of the site, the app only fades in. */
export function useDawn() {
  useEffect(() => {
    const from = window.navigation?.activation?.from; // the page before, if it's on the same site and the browser says
    const again = from && (from.url?.startsWith(HOME) ?? true); // Akhet's own pages don't give their address
    const timer = setTimeout(() => open(again), again ? 0 : Math.max(0, SUNRISE - performance.now()));
    return () => clearTimeout(timer);
  }, []);
}
