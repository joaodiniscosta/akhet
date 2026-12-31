import { defineConfig } from '@playwright/test';
import config from './playwright.config.js';

// The same browsers, on the site that people open. One test at a time, because the free nodes count the requests.
export default defineConfig({
  ...config,
  testDir: 'test/published',
  webServer: undefined,
  workers: 1,
  retries: 2,
  timeout: 90_000,
  expect: { timeout: 30_000 },
  use: { ...config.use, baseURL: process.env.SITE ?? 'https://joaodiniscosta.github.io/akhet/' },
});
