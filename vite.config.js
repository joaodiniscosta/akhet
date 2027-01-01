import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { rolldownOptions: { input: ['index.html', 'fluid/index.html'] } },
  test: {
    include: ['test/*.test.js'],
    testTimeout: 30_000, // the probe's tests burn a lot of gas on purpose, and GitHub's machines can be slow
    // Under what there is today, so that new code without tests is noticed.
    coverage: {
      include: ['src/engine/**', 'src/words.js', 'src/resolve.js', 'src/record.js', 'history/format.mjs'],
      thresholds: { lines: 86, branches: 82 },
    },
  },
});
