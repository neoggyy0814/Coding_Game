// 供「啟動測試頁.cmd」與「啟動測試頁_V1.2.cmd」使用：備妥檔案、開啟伺服器並打開瀏覽器。失敗時以中文說明原因。
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
/** 每一版的測試頁放在自己的資料夾、用自己的連接埠；瀏覽器依網址分開存檔，兩版互不影響。沒有指定時開 V1.1 */
const PAGES = {
  'V1.1': { dir: 'dist', port: 4173, fixed: true }, // 等待驗收，內容固定（標籤 v1.1），不由現在的原始碼建置
  'V1.2': { dir: 'dist-v1.2', port: 4175, fixed: true },
  'V1.3': { dir: 'dist-v1.3', port: 4176 },
};
const version = process.argv[2] ?? 'V1.1';
const page = PAGES[version];
const HOME = `http://127.0.0.1:${page.port}/`;
process.env.PAGE_DIR = page.dir; // vite.config.ts 依它決定開哪個資料夾

function npm(args, doing) {
  console.log(`${doing}，請稍候…`);
  if (spawnSync(`npm ${args}`, { cwd: root, stdio: 'inherit', shell: true }).status !== 0) throw new Error(`${doing}時失敗，原因請看上方訊息。`);
}

/** 測試頁是否已經開著；其他程式占用時為 false */
async function isRunning() {
  try {
    const response = await fetch(HOME, { signal: AbortSignal.timeout(3000) });
    return (await response.text()).includes('Python 程式冒險遊戲');
  } catch { return false; }
}

try {
  if (!existsSync(join(root, 'node_modules', 'vite'))) npm('ci --ignore-scripts', '安裝需要的套件');
  if (!existsSync(join(root, page.dir, 'index.html'))) {
    if (page.fixed) throw new Error(`找不到 ${version} 的檔案（${page.dir} 資料夾）。`);
    npm('run build', '建置測試頁');
  }
  if (await isRunning()) {
    console.log(`測試頁 ${version} 已經開著，直接為您打開：${HOME}`);
    if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', HOME], { detached: true, stdio: 'ignore' }).unref();
    await new Promise((resolve) => setTimeout(resolve, 3000));
  } else {
    const { preview } = await import('vite');
    // 連接埠被其他程式占用時，自動改用下一個可用的埠
    const server = await preview({ root: join(root, 'feasibility'), configFile: join(root, 'vite.config.ts'), preview: { open: true, port: page.port, strictPort: false } });
    console.log(`\n測試頁 ${version} 已啟動：${server.resolvedUrls?.local[0]}`);
    console.log('瀏覽器沒有自動打開時，請把上面的網址貼到 Chrome 或 Edge。');
    console.log('試玩時請不要關閉這個視窗；關閉後測試頁就會停止。');
  }
} catch (error) {
  console.error(`\n測試頁無法啟動：${error.message}`);
  console.error('請把這個視窗的內容截圖或複製給 Claude。');
  process.exitCode = 1;
}
