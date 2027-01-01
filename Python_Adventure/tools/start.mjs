// 供「啟動測試頁.cmd」使用：備妥檔案、開啟伺服器並打開瀏覽器。失敗時以中文說明原因。
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = 'dist-v1.4';
const PORT = 4200;
const HOME = `http://127.0.0.1:${PORT}/`;
process.env.PAGE_DIR = DIR; // vite.config.ts 依它決定開哪個資料夾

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
  if (!existsSync(join(root, DIR, 'index.html'))) npm('run build', '建置測試頁');
  if (await isRunning()) {
    console.log(`測試頁已經開著，直接為您打開：${HOME}`);
    if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', HOME], { detached: true, stdio: 'ignore' }).unref();
    await new Promise((resolve) => setTimeout(resolve, 3000));
  } else {
    const { preview } = await import('vite');
    // 連接埠被其他程式占用時，自動改用下一個可用的埠
    const server = await preview({ root: join(root, 'feasibility'), configFile: join(root, 'vite.config.ts'), preview: { open: true, port: PORT, strictPort: false } });
    console.log(`\n測試頁已啟動：${server.resolvedUrls?.local[0]}`);
    console.log('瀏覽器沒有自動打開時，請把上面的網址貼到 Chrome 或 Edge。');
    console.log('試玩時請不要關閉這個視窗；關閉後測試頁就會停止。');
  }
} catch (error) {
  console.error(`\n測試頁無法啟動：${error.message}`);
  process.exitCode = 1;
}
