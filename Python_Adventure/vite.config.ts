import { defineConfig } from 'vite';

import { resolve } from 'node:path';

// 舊測試頁固定保留，包含相對路徑別名。
if (process.argv.includes('build') && ['dist','dist-v1.2'].some(dir => resolve(dir).toLowerCase() === resolve(process.env.PAGE_DIR ?? 'dist-v1.3').toLowerCase())) throw new Error('V1.1 與 V1.2 測試頁不能覆蓋。');
const outDir = `../${process.env.PAGE_DIR ?? 'dist-v1.3'}`;

// 小圖不塞進程式裡，用到才下載。
// base 用相對路徑，建置結果可放在校內網站的任何子目錄。
export default defineConfig({
  root: 'feasibility',
  base: './',
  build: { outDir, emptyOutDir: true, target: 'es2022', assetsInlineLimit: (file) => (file.endsWith('.webp') || /voice_[^/]+\.ogg$/.test(file) ? false : undefined) },
  // 正式素材在專案根目錄的 assets/，位於 root 之外，開發伺服器需明確允許。
  server: { port: 5173, strictPort: true, fs: { allow: ['..'] } },
  // school.test 只在自動測試中對應到本機，用來模擬「非 HTTPS 的校內網站」。
  preview: { host: '127.0.0.1', port: 4173, strictPort: true, allowedHosts: ['school.test'] },
});
