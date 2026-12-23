// 產生「臨時測試圖集」：8 欄 × 1 列、單格 256×256、透明背景 PNG。
// 只用來驗證透明度、切格與播放，不是遊戲美術；正式素材由外部交付。
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

const FRAME = 256;
const COUNT = 8;
const width = FRAME * COUNT;
const pixels = Buffer.alloc(width * FRAME * 4); // 預設全透明

function rect(frame, x, y, w, h, [r, g, b]) {
  for (let py = Math.max(0, Math.round(y)); py < Math.min(FRAME, y + h); py++) {
    for (let px = Math.max(0, Math.round(x)); px < Math.min(FRAME, x + w); px++) {
      pixels.set([r, g, b, 255], (py * width + frame * FRAME + px) * 4);
    }
  }
}

for (let f = 0; f < COUNT; f++) {
  const swing = Math.sin((f / COUNT) * Math.PI * 2);
  const bob = Math.abs(swing) * 6;
  rect(f, 98 + swing * 26, 186, 26, 50, [70, 60, 90]); // 後腳
  rect(f, 132 - swing * 26, 186, 26, 50, [95, 82, 120]); // 前腳
  rect(f, 60 - swing * 6, 116 - bob, 30, 84, [200, 60, 60]); // 後方色塊
  rect(f, 84, 108 - bob, 88, 84, [60, 110, 200]); // 身體
  rect(f, 72, 24 - bob, 112, 92, [240, 205, 170]); // 頭
  rect(f, 150, 62 - bob, 14, 20, [40, 40, 50]); // 眼睛，標示面向右方
  for (let i = 0; i <= f; i++) rect(f, 90 + i * 10, 130 - bob, 6, 16, [255, 255, 255]); // 格號標記
}

const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
};
const header = Buffer.alloc(13);
header.writeUInt32BE(width, 0);
header.writeUInt32BE(FRAME, 4);
header.set([8, 6, 0, 0, 0], 8); // 8 位元 RGBA
const rows = Buffer.alloc((width * 4 + 1) * FRAME);
for (let y = 0; y < FRAME; y++) pixels.copy(rows, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'feasibility', 'assets', 'test-walk.png');
await writeFile(out, Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0)),
]));
console.log(`已產生 ${out}`);
