const { defineConfig } = require('@playwright/test');
module.exports = defineConfig({
  testDir: './apps/cathlab_demo/tests/browser', timeout: 45000,
  fullyParallel: false, workers: 1, reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:8766', headless: true, trace: 'retain-on-failure' },
  webServer: { command: '.venv\\Scripts\\python.exe -m apps.cathlab_demo.cine --port 8766',
    url: 'http://127.0.0.1:8766/demo-config', reuseExistingServer: false, timeout: 30000 },
});
