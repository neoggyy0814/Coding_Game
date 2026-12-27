// 量大小：儲存庫、建置後的網頁、第一次開啟到可玩第 1 關的下載量，以及之後每一關多下載多少。
// 用法：先 npm run build（可用 PAGE_DIR 指定資料夾），再執行 PAGE_DIR=dist node tools/measure-size.mjs。使用電腦上的 Chrome，自己開一個臨時網站，量完就關。
// 下載量為各檔案的內容大小（沒有壓縮傳輸）；同一個檔案只算一次，內嵌在程式裡的小圖算在程式。
import { execFileSync } from 'node:child_process';
import { readFile, readdir, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const site = join(root, process.env.PAGE_DIR ?? 'dist-v1.2');
const port = Number(process.env.PORT ?? 4183);
const MB = (bytes) => `${(bytes / 1048576).toFixed(2)} MB`;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ogg': 'audio/ogg', '.woff2': 'font/woff2' };
/** 檔案屬於哪一類 */
const kindOf = (path) => {
  const name = path.split(/[\\/]/).pop();
  if (/[\\/]runtime[\\/]|^runtime[\\/]/.test(path)) return 'Python 執行環境';
  if (/\.(png|webp|svg|jpg)$/.test(name)) return '圖片';
  if (/\.(ogg|mp3|wav)$/.test(name)) return /^voice/.test(name) ? '語音' : /^(music|bgm)/.test(name) ? '音樂' : '音效';
  return /\.woff2?$/.test(name) ? '字型' : '程式與其他';
};
const report = (sizes) => Object.entries(sizes).sort((a, b) => b[1] - a[1]).map(([kind, bytes]) => `  ${kind}：${MB(bytes)}`).join('\n');
const sum = (sizes) => Object.values(sizes).reduce((a, b) => a + b, 0);

// ── 儲存庫 ──
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
const counts = Object.fromEntries(git('count-objects', '-v').trim().split('\n').map((line) => line.split(': ')));
console.log(`儲存庫歷史：${MB((Number(counts['size-pack']) + Number(counts.size)) * 1024)}（已打包 ${MB(counts['size-pack'] * 1024)}、零散 ${MB(counts.size * 1024)}）`);
const top = git('rev-parse', '--show-toplevel').trim();
const tracked = git('ls-files', '-z', '--full-name', top).split('\0').filter(Boolean);
const folders = {};
for (const file of tracked) folders[file.split('/')[0]] = (folders[file.split('/')[0]] ?? 0) + await stat(join(top, file)).then((s) => s.size, () => 0);
console.log(`追蹤中的檔案：${tracked.length} 個，${MB(sum(folders))}\n${report(folders)}`);

// ── 建置後的網頁 ──
const built = {};
for (const entry of await readdir(site, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const path = join(entry.parentPath, entry.name);
  const kind = kindOf(relative(site, path));
  built[kind] = (built[kind] ?? 0) + (await stat(path)).size;
}
console.log(`建置後的網頁：${MB(sum(built))}\n${report(built)}`);

// ── 實際下載 ──
const server = createServer(async (request, response) => {
  const path = join(site, decodeURIComponent(new URL(request.url, 'http://x').pathname));
  const file = path.endsWith(sep) ? join(path, 'index.html') : path;
  const body = file.startsWith(site) ? await readFile(file).catch(() => null) : null;
  response.writeHead(body ? 200 : 404, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
  response.end(body);
}).listen(port, '127.0.0.1');
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
const seen = new Set();
let step = {};
const pending = [];
page.context().on('response', (response) => {
  const url = response.url();
  if (!url.startsWith('http') || seen.has(url)) return;
  seen.add(url);
  const into = step;
  pending.push((async () => {
    const file = decodeURIComponent(new URL(url).pathname).slice(1) || 'index.html';
    const size = await stat(join(site, file)).then((s) => s.size, () => 0);
    into[kindOf(file)] = (into[kindOf(file)] ?? 0) + size;
  })());
});
const settle = async () => {
  for (let last = -1; last !== seen.size;) { last = seen.size; await page.waitForTimeout(1500); }
  await Promise.all(pending);
};
const start = async () => {
  await page.locator('#status').filter({ hasText: '已就緒' }).waitFor({ timeout: 90_000 });
};
await page.goto(`http://127.0.0.1:${port}/`);
await start();
await page.locator('#choose-screen').getByRole('button', { name: '男勇者' }).click();
await page.locator('#map-depart').click();
await page.locator('#level-screen').waitFor();
await settle();
console.log(`第一次開啟到可玩第 1 關：${MB(sum(step))}，${seen.size} 個檔案\n${report(step)}`);

// 用測試模式依序跳到每一處（和按「跳過去」相同），只算新下載的
const options = await page.locator('#jump-to option').evaluateAll((all) => all.map((option) => [option.textContent, option.value]));
const added = [];
for (const [name, to] of options.slice(1)) {
  step = {};
  await page.evaluate((jump) => sessionStorage.setItem('python-adventure-test-mode', JSON.stringify(jump)), { to, job: 'hero', everyone: false, hero: 'hero' });
  await page.reload();
  await start();
  await settle();
  added.push([name, sum(step)]);
}
console.log(`之後每一處多下載（共 ${added.length} 處，平均 ${MB(added.reduce((a, [, n]) => a + n, 0) / added.length)}）\n${added.map(([name, bytes]) => `  ${name}：${MB(bytes)}`).join('\n')}`);
await browser.close();
server.close();
