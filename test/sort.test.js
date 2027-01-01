// @vitest-environment node
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import Board from '../src/Board.jsx';

const row = (symbol, all, share) => ({
  asset: symbol,
  receipt: symbol,
  symbol,
  price: 1,
  all,
  free: all * share,
  share,
});
const board = {
  block: 1,
  all: 3_150_000,
  free: 1_000_000,
  rows: [row('AAA', 2e6, 0.5), row('BBB', 1.1e6, 0), row('CCC', 100_000, 1), row('DDD', 99_999, 1)],
};

test('small markets wait behind a button, and still count in the total', () => {
  const html = renderToStaticMarkup(createElement(Board, { board }));
  expect([...html.matchAll(/<th scope="row"><a [^>]*>(\w+)/g)].map((m) => m[1])).toEqual(['AAA', 'BBB', 'CCC']);
  expect(html).toContain('Show 1 with under $100,000 deposited');
  expect(html).toContain('<dt>Assets</dt><dd>4</dd>');
  expect(html).toContain('DDD'); // it is in the drawing
});
test('nothing small, no button', () => {
  expect(
    renderToStaticMarkup(createElement(Board, { board: { ...board, rows: board.rows.slice(0, 3) } })),
  ).not.toContain('Show');
});
