import { defineConfig } from 'vite';

// V1.2 的測試頁用 dist-v1.2；開發中的版本用 PAGE_DIR 指定另一個資料夾。dist 是固定的 V1.1，不可由這裡建置。
if (process.env.PAGE_DIR === 'dist' && process.argv.includes('build')) throw new Error('dist 是等待驗收的 V1.1，不能覆蓋。');
const outDir = `../${process.env.PAGE_DIR ?? 'dist-v1.2'}`;

// 小圖不塞進程式裡，用到才下載。
// base 用相對路徑，建置結果可放在校內網站的任何子目錄。
export default defineConfig({
  root: 'feasibility',
  base: './',
  build: { outDir, emptyOutDir: true, target: 'es2022', assetsInlineLimit: (file) => (file.endsWith('.webp') ? false : undefined) },
  // 正式素材在專案根目錄的 assets/，位於 root 之外，開發伺服器需明確允許。
  server: { port: 5173, strictPort: true, fs: { allow: ['..'] } },
  // school.test 只在自動測試中對應到本機，用來模擬「非 HTTPS 的校內網站」。
  preview: { host: '127.0.0.1', port: 4173, strictPort: true, allowedHosts: ['school.test'] },
});
