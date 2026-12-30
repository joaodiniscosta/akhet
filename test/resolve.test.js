import { expect, it } from 'vitest';
import { agreed } from '../src/resolve.js';

const [A, B] = ['0x1111111111111111111111111111111111111111', '0x2222222222222222222222222222222222222222'];
const ask = (answers) => {
  const left = [...answers];
  return agreed('name.eth', left, async (node) => {
    if (node === 'down') throw new Error('offline');
    return node;
  });
};

it('uses a name only when two nodes agree on its address', async () => {
  expect(await ask([A, A, B])).toBe(A);
  expect(await ask(['down', A, A])).toBe(A);
  expect(await ask([null, null])).toBeNull();
  await expect(ask([B, A, A])).rejects.toThrow('different addresses');
  await expect(ask([A, null])).rejects.toThrow('different addresses');
  await expect(ask(['down', A, 'down'])).rejects.toThrow('couldn’t be looked up');
});
