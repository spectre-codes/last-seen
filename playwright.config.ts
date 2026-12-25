import { defineConfig } from '@playwright/test';

// Uses the installed Google Chrome with a fresh profile and the real GPU, without opening a window.
export default defineConfig({
  testDir: 'tests/browser',
  timeout: 60_000,
  // The story runs on the tests' own clock, so running three at once changes no result.
  workers: 3,
  fullyParallel: true,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:5199/last-seen/',
    channel: process.env.PW_CHANNEL ?? 'chrome',
    launchOptions: { args: process.env.PW_SOFTWARE ? [] : ['--use-angle=gl-egl', '--ozone-platform=headless', '--ignore-gpu-blocklist'] },
  },
  webServer: { command: 'npx vite --port 5199 --strictPort', url: 'http://localhost:5199/last-seen/', reuseExistingServer: true },
});
