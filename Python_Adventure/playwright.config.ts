import { defineConfig } from '@playwright/test';

// 使用本機已安裝的瀏覽器，不另外下載。
// 預設測 Chrome 與 Edge；只測其中一個：npx playwright test --project=chrome
const launchOptions = { args: ['--host-resolver-rules=MAP school.test 127.0.0.1'] };

export default defineConfig({
  testDir: 'feasibility/tests',
  testMatch: '*.spec.ts',
  timeout: 90_000,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://school.test:4180', viewport: { width: 1440, height: 1000 }, launchOptions },
  projects: [
    { name: 'chrome', use: { channel: 'chrome' } },
    { name: 'edge', use: { channel: 'msedge' } },
  ],
  // 使用獨立的埠，測試期間仍可開啟測試頁（4173）
  webServer: { command: 'npm run preview -- --port 4180', url: 'http://127.0.0.1:4180', reuseExistingServer: false },
});
