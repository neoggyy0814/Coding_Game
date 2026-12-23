import { defineConfig } from 'vite';

// base 用相對路徑，建置結果可放在校內網站的任何子目錄。
export default defineConfig({
  root: 'feasibility',
  base: './',
  build: { outDir: '../dist', emptyOutDir: true, target: 'es2022' },
  // 正式素材在專案根目錄的 assets/，位於 root 之外，開發伺服器需明確允許。
  server: { port: 5173, strictPort: true, fs: { allow: ['..'] } },
  // school.test 只在自動測試中對應到本機，用來模擬「非 HTTPS 的校內網站」。
  preview: { host: '127.0.0.1', port: 4173, strictPort: true, allowedHosts: ['school.test'] },
});
