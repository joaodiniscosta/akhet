import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  base: './',
  plugins: [react()],
  test: {
    include: ['test/*.test.js'],
    // Under what there is today, so that new code without tests is noticed.
    coverage: {
      include: ['src/engine/**', 'src/words.js', 'src/resolve.js', 'src/record.js', 'history/format.mjs'],
      thresholds: { lines: 86, branches: 82 },
    },
  },
});
