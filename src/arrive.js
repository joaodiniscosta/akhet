// What's further down comes up when it's reached, like the sun in the first moment. This only says what's still below:
// the styles do the rest, so without them, or without this, everything is simply there.
const PARTS = '.panel > *, .page > *, .split > *, .steps > li, .below > *, tbody > tr, .story li, footer > *';

const up = (part, turn) => {
  seen.unobserve(part);
  if (!part.dataset.rise) return; // it was on the screen from the start
  part.style.setProperty('--turn', Math.min(turn, 6));
  part.dataset.rise = 'up';
  setTimeout(() => {
    delete part.dataset.rise;
    part.style.removeProperty('--turn');
  }, 2000);
};
const seen = new IntersectionObserver((entries) => {
  let turn = 0; // what arrives together comes up one after another
  for (const { target, isIntersecting, boundingClientRect, rootBounds } of entries) {
    if (isIntersecting) up(target, turn++);
    else if (boundingClientRect.top >= rootBounds.bottom) target.dataset.rise = 'below';
  }
});
const watch = (node) => {
  if (!(node instanceof HTMLElement)) return;
  if (node.matches(PARTS)) seen.observe(node);
  for (const part of node.querySelectorAll(PARTS)) seen.observe(part);
};
watch(document.body);
new MutationObserver((changes) => changes.forEach((c) => c.addedNodes.forEach(watch))).observe(document.body, {
  childList: true,
  subtree: true,
});
