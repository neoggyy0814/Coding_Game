// 準備瀏覽器端 Python 執行資源：複製鎖定版本的 Pyodide 核心，並打包背景執行緒程式。
// 副檔名 .mjs 改為 .js，避免部分網站伺服器不認得 .mjs 而拒絕提供。
import { copyFile, mkdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, 'node_modules', 'pyodide');
const target = join(root, 'feasibility', 'public', 'runtime');

await rm(target, { recursive: true, force: true });
await mkdir(target, { recursive: true });
for (const [from, to] of [
  ['pyodide.mjs', 'pyodide.js'],
  ['pyodide.asm.mjs', 'pyodide.asm.js'],
  ['pyodide.asm.wasm', 'pyodide.asm.wasm'],
  ['python_stdlib.zip', 'python_stdlib.zip'],
  ['pyodide-lock.json', 'pyodide-lock.json'],
]) await copyFile(join(source, from), join(target, to));

await build({
  configFile: false,
  root: join(root, 'feasibility'),
  publicDir: false,
  logLevel: 'warn',
  build: {
    outDir: target,
    emptyOutDir: false,
    target: 'es2022',
    lib: { entry: 'src/runtime/worker.ts', formats: ['es'], fileName: () => 'worker.js' },
  },
});
console.log(`執行資源已備妥：${target}`);
