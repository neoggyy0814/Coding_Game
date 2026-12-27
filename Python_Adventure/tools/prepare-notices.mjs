// 產生網站附上的授權聲明：套件清單取自 package-lock.json，條文取自各套件的 LICENSE，因此升級套件後仍然一致。
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
/** 只在開發或型別檢查時使用，不會進入網站 */
const NOT_SHIPPED = ['ws', '@types/emscripten'];
/** 套件本身沒有附條文者，改用從官方儲存庫取得的檔案 */
const TEXTS = { pyodide: 'Pyodide.txt' };

const licenseOf = (name) => {
  if (TEXTS[name]) return readFileSync(join(root, 'tools', 'licenses', TEXTS[name]), 'utf8');
  const folder = join(root, 'node_modules', name);
  const file = readdirSync(folder).find((f) => /^licen[cs]e/i.test(f));
  if (!file) throw new Error(`套件「${name}」沒有授權檔，請從官方來源補到 tools/licenses/`);
  return readFileSync(join(folder, file), 'utf8');
};

const packages = Object.entries(lock.packages)
  .filter(([path, info]) => path.startsWith('node_modules/') && !info.dev && !info.optional)
  .map(([path, info]) => ({ name: path.slice('node_modules/'.length), ...info }))
  .filter(({ name }) => !NOT_SHIPPED.includes(name));

const line = '='.repeat(72);
const sections = [
  `Python 程式冒險遊戲：第三方元件與素材聲明

- 勇者與劇情角色的語音為 AI 合成（VoxCPM2，Apache-2.0，https://github.com/OpenBMB/VoxCPM）。
- 音樂為本專案原創，樂器聲使用 MuseScore_General 音色庫（MIT，S. Christian Collins 等人；取自 Frank Wen 的 FluidR3）。
- 部分揮劍音效以 sfx-skill（MIT，https://github.com/owoevan-dev/sfx-skill）的合成程式製作。
- 瀏覽器內的 Python 由 Pyodide 提供，使用未修改的官方版本，原始碼：https://github.com/pyodide/pyodide

以下為網站包含的元件及其授權條文。`,
  ...packages.map((p) => `${p.name} ${p.version}（${p.license}）\n\n${licenseOf(p.name).trim()}`),
  `Python 標準函式庫（PSF-2.0，隨 Pyodide 提供）\n\n${readFileSync(join(root, 'tools', 'licenses', 'Python.txt'), 'utf8').trim()}`,
];
// 開頭的 BOM 讓瀏覽器在伺服器沒有標明編碼時，仍以 UTF-8 顯示中文
writeFileSync(join(root, 'feasibility', 'public', 'runtime', 'licenses.txt'), `\uFEFF${sections.join(`\n\n${line}\n\n`)}\n`);
console.log(`授權聲明已產生：${packages.length} 個套件`);
