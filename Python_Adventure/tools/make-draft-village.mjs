// 村莊的暫用圖：兩棟半木造房屋、村長、告示牌與兩個路牌，由程式畫成透明圖；背景由 make-draft-scenes.mjs 合成。沒有外來圖。
// 用法：node tools/make-draft-village.mjs（使用電腦上的 Chrome）。正式圖完成後以同名檔案替換，位置與寬度在 feasibility/map/village.json。
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const targets = [join(root, '..', 'Art_Assets', 'delivery', 'village_draft_v01'), join(root, 'assets', 'village')];
const LINE = 'stroke="#3a2213" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"';
const THIN = 'stroke="#3a2213" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"';
const wood = (d, width = 9) => `<path d="${d}" fill="none" stroke="#3a2213" stroke-width="${width + 4}" stroke-linecap="square"/><path d="${d}" fill="none" stroke="#8a5530" stroke-width="${width}" stroke-linecap="square"/>`;
const window_ = (x, y) => `<rect x="${x}" y="${y}" width="36" height="38" rx="3" fill="url(#glass)" ${LINE}/><path d="M${x + 18} ${y}v38M${x} ${y + 19}h36" stroke="#8a5530" stroke-width="4"/><path d="M${x - 5} ${y + 41}h46v8h-46z" fill="#8a5530" ${THIN}/>
  ${[6, 18, 30].map((dx, i) => `<circle cx="${x + dx}" cy="${y + 40}" r="5" fill="${['#e85d75', '#ffd75a', '#e85d75'][i]}" ${THIN}/>`).join('')}`;

/** 250×250，底部為地面 */
const house = ([light, dark], extra, chimney) => `<defs>
    <linearGradient id="roof" x2="0" y2="1"><stop stop-color="${light}"/><stop offset="1" stop-color="${dark}"/></linearGradient>
    <linearGradient id="wall" x2="1"><stop stop-color="#fff3d6"/><stop offset="1" stop-color="#e2c894"/></linearGradient>
    <linearGradient id="glass" x2="1" y2="1"><stop stop-color="#fff2a8"/><stop offset="1" stop-color="#f0b544"/></linearGradient>
    <pattern id="tiles" width="24" height="24" patternUnits="userSpaceOnUse"><path d="M0 0q6 14 12 0q6 14 12 0M-12 12q6 14 12 0q6 14 12 0q6 14 12 0" fill="none" stroke="#000" stroke-opacity=".28" stroke-width="2.500"/></pattern></defs>
  ${chimney ? `<path d="M176 26h28v62h-28z" fill="#a9a29a" ${LINE}/><path d="M171 18h38v12h-38z" fill="#c4bdb4" ${LINE}/>` : ''}
  <path d="M26 118H224V240H26Z" fill="url(#wall)" ${LINE}/>
  <path d="M26 224H224V242H26Z" fill="#a9a29a" ${LINE}/><path d="M60 225v16M98 225v16M170 225v16M200 225v16" ${THIN}/>
  ${wood('M31 122V222M219 122V222')}${wood('M31 168H100M150 168H219', 7)}${wood('M36 216L60 174M214 216L190 174', 6)}
  <path d="M100 242V160q25 -26 50 0V242Z" fill="#75431f" ${LINE}/><path d="M117 150V240M133 150V240" stroke="#3a2213" stroke-width="2" opacity=".7"/><circle cx="141" cy="200" r="4" fill="#ffd75a" ${THIN}/><path d="M92 240h66v8H92z" fill="#c4bdb4" ${THIN}/>
  ${window_(50, 178)}${window_(164, 178)}
  <path d="M125 8L238 124H12Z" fill="url(#roof)" ${LINE}/><path d="M125 8L238 124H12Z" fill="url(#tiles)"/>
  <path d="M125 58L186 122H64Z" fill="url(#wall)" ${LINE}/>${wood('M125 72V118M92 104H158', 6)}<path d="M125 2L246 126M125 2L4 126" stroke="#3a2213" stroke-width="13" stroke-linecap="round"/><path d="M125 2L246 126M125 2L4 126" stroke="#8a5530" stroke-width="8" stroke-linecap="round"/>
  ${extra}`;
const awning = `<path d="M36 150H214L228 176H22Z" fill="#fff7ea" ${LINE}/>${[0, 2, 4, 6].map((i) => { const [a, b, c, d] = [36 + i * 25.4, 36 + (i + 1) * 25.4, 22 + (i + 1) * 29.4, 22 + i * 29.4]; return `<path d="M${a} 150H${b}L${c} 176q-14.700 12 -29.400 0Z" fill="#d9404a" ${THIN}/>`; }).join('')}${[1, 3, 5].map((i) => `<path d="M${22 + i * 29.4} 176q14.700 12 29.400 0" fill="#fff7ea" ${THIN}/>`).join('')}
  <path d="M206 96h30v6h-30z" fill="#3a2213"/><path d="M228 102v10" ${LINE}/><circle cx="228" cy="130" r="19" fill="#f6bf3f" ${LINE}/><circle cx="228" cy="130" r="13" fill="#ffdc75" ${THIN}/><path d="M228 121l3 6 6 1-4.500 4.500 1 6.500-5.500-3-5.500 3 1-6.500-4.500-4.500 6-1z" fill="#c98a1e"/>`;
const crest = `<path d="M108 82q17 -10 34 0v14q0 14 -17 20q-17 -6 -17 -20z" fill="#b63a3a" ${LINE}/><path d="M125 86l4 8 9 1-6.500 6 2 9-8.500-4.500-8.500 4.500 2-9-6.500-6 9-1z" fill="#ffd75a" ${THIN}/>`;

/** 120×190 的 Q 版老人 */
const elder = `<defs><linearGradient id="robe" x2="1"><stop stop-color="#9a6bd0"/><stop offset="1" stop-color="#5f3a97"/></linearGradient><radialGradient id="gem"><stop stop-color="#d8fff0"/><stop offset="1" stop-color="#35b28a"/></radialGradient></defs>
  <path d="M98 188V74" stroke="#3a2213" stroke-width="10" stroke-linecap="round"/><path d="M98 188V74" stroke="#9a6234" stroke-width="5.500" stroke-linecap="round"/>
  <path d="M98 78q-14 -8 -8 -22q10 -12 20 0q4 10 -4 16" fill="none" stroke="#3a2213" stroke-width="10" stroke-linecap="round"/><path d="M98 78q-14 -8 -8 -22q10 -12 20 0q4 10 -4 16" fill="none" stroke="#9a6234" stroke-width="5.500" stroke-linecap="round"/><circle cx="100" cy="61" r="6" fill="url(#gem)" ${THIN}/>
  <path d="M34 180h20v8H30zM62 180h20l4 8H62z" fill="#5a3320" ${LINE}/>
  <path d="M36 96Q58 86 80 96L92 182Q58 190 24 182Z" fill="url(#robe)" ${LINE}/><path d="M24 173Q58 182 91 173L92 182Q58 190 24 182Z" fill="#f0c04c" ${THIN}/>
  <path d="M36 142Q58 150 82 142" fill="none" stroke="#3a2213" stroke-width="9"/><path d="M36 142Q58 150 82 142" fill="none" stroke="#f0c04c" stroke-width="5"/>
  <path d="M38 98Q20 112 22 138L36 142Q42 128 46 114Z" fill="#8658bf" ${LINE}/><circle cx="29" cy="144" r="8" fill="#f2c49b" ${LINE}/>
  <path d="M78 98Q92 104 100 122L92 134Q80 126 72 114Z" fill="#6c44a5" ${LINE}/><circle cx="98" cy="129" r="8" fill="#f2c49b" ${LINE}/>
  <circle cx="24" cy="60" r="8" fill="#f2c49b" ${LINE}/><circle cx="92" cy="60" r="8" fill="#e6b288" ${LINE}/>
  <path d="M26 54Q26 18 58 16Q90 18 90 54Q90 88 58 90Q26 88 26 54Z" fill="#f7cfa8" ${LINE}/>
  <path d="M22 58Q10 34 28 20Q34 4 56 8Q82 0 90 20Q106 34 94 58Q90 44 82 36Q60 28 36 36Q26 44 22 58Z" fill="#fafafa" ${LINE}/>
  <path d="M30 66Q34 74 46 71Q58 66 70 71Q82 74 86 66Q92 104 58 132Q24 104 30 66Z" fill="#fff" ${LINE}/><path d="M46 90Q48 106 56 118M70 90Q68 104 62 114M58 86V104" fill="none" stroke="#c9cdd8" stroke-width="2.500" stroke-linecap="round"/>
  <path d="M34 48q8 -7 16 -1M66 47q8 -6 16 1" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round"/><path d="M34 45q8 -7 16 -1M66 44q8 -6 16 1" fill="none" stroke="#b9bdca" stroke-width="2" stroke-linecap="round"/>
  <path d="M37 58q6 -6 12 0M67 58q6 -6 12 0" fill="none" stroke="#3a2213" stroke-width="3.500" stroke-linecap="round"/><ellipse cx="58" cy="64" rx="6" ry="5" fill="#eeb083" ${THIN}/><path d="M50 78q8 7 16 0" fill="#a8483e" ${THIN}/>
  <circle cx="38" cy="66" r="4.500" fill="#f29a8a" opacity=".6"/><circle cx="78" cy="66" r="4.500" fill="#f29a8a" opacity=".6"/>`;

const board = `${wood('M28 40V134M112 40V134', 10)}<path d="M12 34H128V102H12Z" fill="#c78a4e" ${LINE}/><path d="M12 56H128M12 80H128" stroke="#8a5530" stroke-width="2.500"/><path d="M2 34L70 6L138 34L130 42L70 18L10 42Z" fill="#8f3f32" ${LINE}/>
  <path d="M24 46h42v46H24z" fill="#fff3d6" ${THIN}/><path d="M30 56h30M30 65h30M30 74h22" stroke="#8a6b4a" stroke-width="3"/><path d="M76 50l40 -3 3 42 -40 3z" fill="#ffe9ad" ${THIN}/><path d="M84 78q8 -22 14 -8t14 -12" fill="none" stroke="#c0503c" stroke-width="3.500" stroke-dasharray="6 5"/><circle cx="45" cy="47" r="3.500" fill="#d9404a" ${THIN}/><circle cx="96" cy="49" r="3.500" fill="#4a7fd9" ${THIN}/>`;
const sign = (color, tilt, mark) => `${wood('M52 60V146', 12)}<path d="M30 148q22 -14 46 0z" fill="#6fae3c" ${LINE}/><g transform="rotate(${tilt} 70 46)"><path d="M10 20H118L146 46L118 72H10Z" fill="#c78a4e" ${LINE}/><path d="M18 28H114L133 46L114 64H18Z" fill="${color}" ${THIN}/>${mark}</g>`;
const castle = `<path d="M46 58V36h7v6h6v-6h8v6h6v-6h8v6h6v-6h7v22z" fill="#fff3d6" ${THIN}/><path d="M65 58v-8q5 -6 10 0v8z" fill="#3a2213"/>`;
const spring = `<path d="M70 28q17 19 0 32q-17 -13 0 -32z" fill="#dff8ff" ${THIN}/><path d="M42 56q7 -6 14 0M84 56q7 -6 14 0" fill="none" stroke="#dff8ff" stroke-width="4" stroke-linecap="round"/>`;

/** 檔名 → 寬、高、內容；輸出為兩倍大小 */
const images = {
  village_home: [250, 250, house(['#d9574a', '#8f2f2c'], crest, true)],
  village_shop: [250, 250, house(['#4f86c9', '#264d8a'], awning, false)],
  village_elder: [120, 192, elder],
  village_board: [140, 138, board],
  village_sign_castle: [150, 150, sign('#7d8fae', -8, castle)],
  village_sign_spring: [150, 150, sign('#3f9bb5', 8, spring)],
};
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ deviceScaleFactor: 2 });
async function save(name, width, height, body, box = `0 0 ${width} ${height}`) {
  await page.setViewportSize({ width, height });
  await page.setContent(`<body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${box}" style="display:block">${body}</svg>`);
  const bytes = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width, height } });
  for (const target of targets) { await mkdir(target, { recursive: true }); await writeFile(join(target, `${name}.png`), bytes); }
  console.log(`${name}.png：${Math.round(bytes.length / 1024)} KB`);
}
for (const [name, [width, height, body]] of Object.entries(images)) await save(name, width, height, body, name === 'village_home' || name === 'village_shop' ? '-4 -8 258 258' : undefined);
await save('village_elder_face', 96, 96, elder, '6 0 104 104');
await browser.close();
