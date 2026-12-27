// 哥布林暫用圖：原創的簡單向量造型，由程式畫成各動作的圖集（每格 256×256，透明底）。
// 用法：node tools/make-draft-goblin.mjs（使用電腦上的 Chrome）。小哥布林已換上正式圖；這組暫用圖目前給大哥布林 Bruno 用，見 assets/characters/enemies.json。
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const targets = [join(root, '..', 'Art_Assets', 'delivery', 'goblin_draft_v01'), join(root, 'assets', 'characters', 'goblin_draft')];
for (const target of targets) await mkdir(target, { recursive: true });

const [SKIN, SHADE, CLOTH, LINE] = ['#9cc455', '#86ad47', '#8a5a35', '#2b1f12'];
/** 腳底在單格中的高度，與 goblin_draft.json 的 anchor 相同 */
const FEET = 235;
/** 留出耳朵與棍子揮動的空間 */
const SIZE = 0.86;
/**
 * 一格的樣子。x、y 位移；tilt 繞腳底傾斜；wide、tall 壓扁拉長；step 兩腿前後擺；arm 拿棍的手臂角度；
 * eyes：open、shut、wide；mouth：smile、shout、sad；red 發紅；fade 淡出；front 棍子揮到身體前面。
 */
function goblin({ x = 0, y = 0, tilt = 0, wide = 1, tall = 1, step = 0, arm = 0, eyes = 'open', mouth = 'smile', red = 0, fade = 1, front = false } = {}) {
  const line = `stroke="${LINE}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"`;
  const ear = (side) => `<g transform="translate(128 0) scale(${side} 1)"><path d="M44 98C70 92 92 74 108 50C108 84 88 118 50 126Z" fill="${SKIN}" ${line}/><path d="M56 104C72 98 86 86 96 70C92 92 78 110 58 116Z" fill="${SHADE}"/></g>`;
  const eye = (side) => {
    const brow = `<path d="M8 80L42 70" fill="none" stroke="${LINE}" stroke-width="7" stroke-linecap="round" transform="rotate(${eyes === 'wide' ? -8 : 0} 25 75) translate(0 ${eyes === 'wide' ? -8 : 0})"/>`;
    const ball = eyes === 'shut'
      ? `<path d="M12 98Q25 106 38 96" fill="none" stroke="${LINE}" stroke-width="5" stroke-linecap="round"/>`
      : `<path d="M8 98Q22 78 42 86Q40 106 22 108Q12 107 8 98Z" fill="#fbeb9a" stroke="${LINE}" stroke-width="4"/><circle cx="${eyes === 'wide' ? 24 : 23}" cy="96" r="${eyes === 'wide' ? 4 : 5.5}" fill="${LINE}"/>`;
    return `<g transform="translate(128 0) scale(${side} 1)">${ball}${brow}</g>`;
  };
  const lips = {
    smile: `<path d="M102 126Q128 146 154 126" fill="none" ${line}/><path d="M109 131l5 11 6-7zM147 131l-5 11-6-7z" fill="#fffbe8" stroke="${LINE}" stroke-width="2.500" stroke-linejoin="round"/>`,
    shout: `<path d="M106 124Q128 118 150 124Q148 150 128 150Q108 150 106 124Z" fill="#5a1f1a" ${line}/><path d="M112 123l5 11 6-12zM144 123l-5 11-6-12z" fill="#fffbe8"/>`,
    sad: `<path d="M108 138Q128 124 148 138" fill="none" ${line}/><path d="M113 135l4 9 6-10zM143 135l-4 9-6-10z" fill="#fffbe8" stroke="${LINE}" stroke-width="2.500" stroke-linejoin="round"/>`,
  }[mouth];
  const leg = (side, lift) => `<path d="M${128 + side * 17} 204V${226 - lift}" stroke="${LINE}" stroke-width="21" stroke-linecap="round"/><path d="M${128 + side * 17} 204V${226 - lift}" stroke="${SHADE}" stroke-width="12" stroke-linecap="round"/><ellipse cx="${128 + side * 20}" cy="${228 - lift}" rx="16" ry="8" fill="${SKIN}" ${line}/>`;
  const limb = (d) => `<path d="${d}" fill="none" stroke="${LINE}" stroke-width="18" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${SKIN}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>`;
  const club = `<g transform="rotate(${arm} 104 166)">
      <path d="M70 212L52 128Q50 112 62 110Q76 110 76 126L80 208Z" fill="#a9713f" ${line}/><path d="M60 128l9 5M63 148l9 3" stroke="${LINE}" stroke-width="3" stroke-linecap="round"/>
      ${limb('M104 166L82 182L75 192')}<circle cx="75" cy="192" r="10" fill="${SKIN}" ${line}/>
    </g>`;
  return `<g opacity="${fade}" transform="translate(${128 + x} ${FEET + y}) rotate(${tilt}) scale(${wide * SIZE} ${tall * SIZE}) translate(-128 -${FEET})">
    ${leg(-1, Math.max(0, step) * 10)}${leg(1, Math.max(0, -step) * 10)}
    ${limb('M152 168L176 184L172 202')}
    <path d="M100 156Q128 146 156 156L166 210Q128 222 90 210Z" fill="${CLOTH}" ${line}/>
    <path d="M94 190Q128 200 162 190L164 201Q128 211 92 201Z" fill="#4e2f1a" ${line}/><rect x="119" y="191" width="18" height="16" rx="3" fill="#d9b25a" stroke="${LINE}" stroke-width="4"/>
    ${front ? '' : club}
    ${ear(-1)}${ear(1)}
    <path d="M128 44C172 44 188 74 184 108C180 142 156 160 128 160C100 160 76 142 72 108C68 74 84 44 128 44Z" fill="${SKIN}" ${line}/>
    <path d="M181 96C182 134 158 156 128 157C108 157 92 149 82 134C104 148 160 150 181 96Z" fill="${SHADE}"/>
    <path d="M120 48Q124 34 134 30M130 47Q136 38 146 38" fill="none" ${line}/>
    ${eye(-1)}${eye(1)}
    <path d="M122 104Q116 118 124 119Q128 122 133 119Q140 117 134 104" fill="${SHADE}" stroke="${LINE}" stroke-width="4" stroke-linecap="round"/>
    ${lips}
    ${red ? `<path d="M128 44C172 44 188 74 184 108C180 142 156 160 128 160C100 160 76 142 72 108C68 74 84 44 128 44Z" fill="#e23b2a" opacity="${red}"/>` : ''}
    ${front ? club : ''}
  </g>`;
}

const SHEETS = {
  idle: [{}, { tall: 1.015, arm: 1 }, { tall: 1.025, arm: 2 }, { tall: 1.012, arm: 1 }],
  alert: [{ y: -10, eyes: 'wide', mouth: 'shout', tall: 1.05, arm: 12 }, { eyes: 'wide', mouth: 'shout', arm: 8 }],
  walk: [{ step: 1, tilt: -4, y: -2 }, { step: 0.6, tilt: -2, y: -6 }, { step: 0, y: -2 }, { step: -1, tilt: 4, y: -2 }, { step: -0.6, tilt: 2, y: -6 }, { step: 0, y: -2 }].map((f) => ({ arm: 10 + f.step * 6, ...f })),
  prepare: [{ tilt: -4, arm: -12, tall: 0.98 }, { tilt: -8, arm: -26, tall: 0.96, x: 4 }, { tilt: -10, arm: -38, tall: 0.95, x: 6, mouth: 'shout' }],
  attack: [{ tilt: 11, arm: 88, x: 4, mouth: 'shout', front: true }, { tilt: 8, arm: 70, x: 2, mouth: 'shout', front: true }, { tilt: 3, arm: 8 }],
  hurt: [{ tilt: -12, x: -8, eyes: 'shut', mouth: 'sad', red: 0.4 }, { tilt: -6, x: -4, eyes: 'shut', mouth: 'sad', red: 0.18 }],
  defeat: [{ tilt: -14, eyes: 'shut', mouth: 'sad', red: 0.3 }, { tilt: -40, eyes: 'shut', mouth: 'sad', x: 20 }, { tilt: -66, eyes: 'shut', mouth: 'sad', x: 44, tall: 0.92, y: -12 }, { tilt: -80, eyes: 'shut', mouth: 'sad', x: 58, tall: 0.88, y: -26 }, { tilt: -80, eyes: 'shut', mouth: 'sad', x: 58, tall: 0.86, y: -26 }],
};

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
async function save(name, width, height, body) {
  await page.setViewportSize({ width, height });
  await page.setContent(`<body style="margin:0;background:transparent"><svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" style="display:block">${body}</svg>`);
  const bytes = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width, height } });
  // 交付資料夾沿用原檔名；遊戲素材的檔名不能重複，改以 goblin_draft_ 開頭
  for (const [i, target] of targets.entries()) await writeFile(join(target, i ? name.replace('goblin_', 'goblin_draft_') : name), bytes);
  console.log(`${name}：${Math.round(bytes.length / 1024)} KB`);
}
for (const [name, frames] of Object.entries(SHEETS)) {
  await save(`goblin_${name}_right_sheet_256.png`, frames.length * 256, 256, frames.map((f, i) => `<svg x="${i * 256}" width="256" height="256">${goblin(f)}</svg>`).join(''));
}
// 對話框的頭像
await save('goblin_face.png', 192, 192, `<svg width="192" height="192" viewBox="40 50 176 176" preserveAspectRatio="xMidYMin slice">${goblin()}</svg>`);
await browser.close();
