const { defineConfig } = require('@playwright/test');
module.exports = defineConfig({
  testDir: './apps/auth_gateway/tests/browser', timeout: 35000,
  outputDir: './tmp/m4-runtime/browser-results',
  fullyParallel: false, workers: 1, reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:8770', headless: true,
    viewport: { width: 1440, height: 900 }, trace: 'off', video: 'off', screenshot: 'off' },
});
