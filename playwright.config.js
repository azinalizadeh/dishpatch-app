import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir:'tests/browser', workers:1,
  use:{ baseURL:'http://127.0.0.1:3100', browserName:'chromium', channel:process.env.PLAYWRIGHT_CHANNEL || undefined },
  webServer:{ command:'node tests/browser-server.js', url:'http://127.0.0.1:3100', reuseExistingServer:false }
});
