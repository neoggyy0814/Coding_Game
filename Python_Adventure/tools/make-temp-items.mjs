// 產生裝備的「暫用圖」：背包圖示 256×256，以及手持圖 256×256、512×512（握持點在下方四分之三處，與正式的劍相同）。
// 正式美術完成後，把 feasibility/data/items.json 的 icon、held 改成正式圖，並刪除 assets/equipment/temp。
// 執行：node tools/make-temp-items.mjs（使用電腦上的 Chrome）
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'equipment', 'temp');
const LINE = 'stroke="#2a1409" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"';
const METAL = { silver: ['#f4f8fc', '#8e9db0'], iron: ['#d5dbe2', '#6f7a86'], wood: ['#c98f52', '#7c4a22'], gold: ['#ffe08a', '#b97f1c'], steel: ['#bfe3ff', '#4a7fb5'], shadow: ['#a98ae0', '#2c1d4d'] };
const ramp = (id, [light, dark]) => `<linearGradient id="${id}" x1="0" x2="1"><stop offset="0" stop-color="${light}"/><stop offset="1" stop-color="${dark}"/></linearGradient>`;

/** 直立擺放的武器，原點為握持點 */
const weapons = {
  staff: (metal, gem) => `<defs>${ramp('m', METAL[metal])}${ramp('g', gem)}</defs>
    <path d="M-5 58L-4 -72h8L5 58Z" fill="url(#m)" ${LINE}/><path d="M-4 -70C-26 -80 -26 -112 0 -122C26 -112 26 -80 4 -70" fill="none" stroke="#2a1409" stroke-width="13"/>
    <path d="M-4 -70C-26 -80 -26 -112 0 -122C26 -112 26 -80 4 -70" fill="none" stroke="url(#m)" stroke-width="8"/><circle cy="-94" r="14" fill="url(#g)" ${LINE}/><circle cx="-4" cy="-99" r="4" fill="#fff" opacity=".8"/>
    <path d="M-7 -8h14v16h-14z" fill="#8c2b2b" ${LINE}/>`,
  bow: (metal, size) => `<defs>${ramp('m', METAL[metal])}</defs><g transform="scale(${size})">
    <path d="M-14 -72L-14 72" stroke="#fff8e0" stroke-width="2.500"/><path d="M-14 -74C24 -52 24 52 -14 74" fill="none" stroke="#2a1409" stroke-width="14" stroke-linecap="round"/>
    <path d="M-14 -74C24 -52 24 52 -14 74" fill="none" stroke="url(#m)" stroke-width="8" stroke-linecap="round"/><path d="M8 -13h13v26H8z" fill="#8c2b2b" ${LINE}/></g>`,
  dagger: (metal) => `<defs>${ramp('m', METAL[metal])}</defs>
    <path d="M-8 -10L-8 -44L0 -64L8 -44L8 -10Z" fill="url(#m)" ${LINE}/><path d="M0 -14V-52" stroke="#fff" stroke-width="2" opacity=".8"/>
    <path d="M-20 -12h40v8h-40z" fill="#e0b04a" ${LINE}/><path d="M-6 -4h12v24H-6z" fill="#5a3320" ${LINE}/><circle cy="23" r="6" fill="#e0b04a" ${LINE}/>`,
};
const arrow = (metal, x) => `<g transform="translate(${x} 0)"><path d="M0 70V-60" stroke="#2a1409" stroke-width="10"/><path d="M0 70V-60" stroke="#c98f52" stroke-width="5"/>
  <path d="M-13 -56L0 -92L13 -56L0 -64Z" fill="url(#m)" ${LINE}/><path d="M0 38L-15 56V88L0 72L15 88V56Z" fill="#c23b3b" ${LINE}/></g>`;
const scroll = (ink, mark) => `<g transform="rotate(8)"><path d="M-62 -66H62V66H-62Z" fill="#f6e6bd" ${LINE}/><path d="M-62 -66H62V-50H-62ZM-62 50H62V66H-62Z" fill="#d9bd84"/>
  <rect x="-78" y="-82" width="156" height="24" rx="12" fill="#a9632d" ${LINE}/><rect x="-78" y="58" width="156" height="24" rx="12" fill="#a9632d" ${LINE}/>
  <g fill="none" stroke="${ink}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round">${mark}</g></g>`;
const glasses = (lens, frame) => `<defs>${ramp('l', lens)}</defs><g stroke="#2a1409" stroke-width="17" fill="none"><circle cx="-46" cy="6" r="36"/><circle cx="46" cy="6" r="36"/><path d="M-12 0Q0 -12 12 0M-82 -4L-98 -30M82 -4L98 -30" stroke-linecap="round"/></g>
  <g stroke="${frame}" stroke-width="10" fill="url(#l)" fill-opacity=".85"><circle cx="-46" cy="6" r="36"/><circle cx="46" cy="6" r="36"/><path d="M-12 0Q0 -12 12 0M-82 -4L-98 -30M82 -4L98 -30" fill="none" stroke-linecap="round"/></g>
  <path d="M-64 -8L-46 -20M28 -8L46 -20" stroke="#fff" stroke-width="7" stroke-linecap="round" opacity=".9"/>`;
const hat = (cloth, band) => `<defs>${ramp('h', cloth)}</defs><path d="M-54 48C-40 -20 -20 -70 34 -96C26 -72 34 -60 26 -50C40 -20 48 10 54 48Z" fill="url(#h)" ${LINE}/>
  <ellipse cy="54" rx="98" ry="26" fill="url(#h)" ${LINE}/><path d="M-54 46Q0 70 54 46L49 24Q0 46 -49 24Z" fill="${band}" ${LINE}/><path d="M0 36l5 10 11 1-8 8 2 11-10-5-10 5 2-11-8-8 11-1z" fill="#ffe08a" ${LINE} transform="translate(0 -8) scale(.9)"/>`;

const icons = {
  staff_wood: ['tilt', weapons.staff('wood', ['#9ff0c0', '#1e8a58'])], staff_silver: ['tilt', weapons.staff('silver', ['#bfe0ff', '#2f63c9'])],
  bow_short: ['tilt', weapons.bow('wood', 1.05)], bow_long: ['tilt', weapons.bow('gold', 1.3)],
  dagger: ['tilt-large', weapons.dagger('iron')], dagger_silver: ['tilt-large', weapons.dagger('silver')],
  dagger_shadow: ['tilt-large', weapons.dagger('shadow')],
  arrow_wood: ['quiver', ['wood']], arrow_iron: ['quiver', ['iron']], arrow_steel: ['quiver', ['steel']],
  scroll_freeze: ['plain', scroll('#2f8fd0', '<path d="M0 -36V36M-31 -18L31 18M-31 18L31 -18"/>')],
  scroll_lightning: ['plain', scroll('#d99a00', '<path d="M12 -38L-16 4H12L-10 38"/>')],
  scroll_shield: ['plain', scroll('#2f8a55', '<path d="M0 -36L28 -24V4Q26 26 0 38Q-26 26 -28 4V-24Z"/>')],
  scroll_teleport: ['plain', scroll('#8a45c4', '<path d="M4 0a6 6 0 1 1-10 6a17 17 0 1 1 28 4a30 30 0 1 1-50-22"/>')],
  scroll_holy: ['plain', scroll('#d99a00', '<path d="M0 -36V36M-22 -12H22"/>')],
  scroll_light: ['plain', scroll('#e08a1a', '<circle r="14"/><path d="M0 -38V-28M0 28V38M-38 0H-28M28 0H38M-27 -27L-20 -20M20 20L27 27M-27 27L-20 20M20 -20L27 -27"/>')],
  scroll_detect: ['plain', scroll('#4a5fc0', '<circle cx="-6" cy="-6" r="22"/><path d="M10 10L32 32"/>')],
  glasses_polarized: ['plain', glasses(['#7a5cc0', '#2b2350'], '#3a3f4d')], glasses_near: ['plain', glasses(['#e8f8ff', '#a9d8ee'], '#c9862c')], glasses_mystic: ['plain', glasses(['#ffb0e0', '#5ac8d8'], '#ffd75a')],
  hat_triangle: ['plain', hat(['#8f6cc4', '#4b3180'], '#c94f4f')], hat_magic: ['plain', hat(['#4f7fe0', '#1c2f80'], '#e0b04a')],
};
const held = {
  staff_wood: weapons.staff('wood', ['#9ff0c0', '#1e8a58']), staff_silver: weapons.staff('silver', ['#bfe0ff', '#2f63c9']),
  bow_short: weapons.bow('wood', 0.9), bow_long: weapons.bow('gold', 1.1), dagger: weapons.dagger('iron'), dagger_silver: weapons.dagger('silver'), dagger_shadow: weapons.dagger('shadow'),
};
const PLACE = { plain: 'translate(128 128)', tilt: 'translate(106 150) rotate(45) scale(1.15)', 'tilt-large': 'translate(92 164) rotate(45) scale(1.7)' };
const iconSvg = ([place, shape]) => (place === 'quiver'
  ? `<defs>${ramp('m', METAL[shape[0]])}</defs><g transform="translate(128 132) rotate(35)">${arrow(shape[0], -34)}${arrow(shape[0], 34)}${arrow(shape[0], 0)}</g>`
  : `<g transform="${PLACE[place]}">${shape}</g>`);

await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
async function save(name, body, size) {
  await page.setContent(`<style>body{margin:0;background:transparent}svg{display:block}</style><svg width="${size}" height="${size}" viewBox="0 0 256 256">${body}</svg>`);
  await page.screenshot({ path: join(out, name), omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
}
for (const [name, icon] of Object.entries(icons)) await save(`temp_icon_${name}.png`, iconSvg(icon), 256);
for (const [name, shape] of Object.entries(held)) {
  const body = `<g transform="translate(128 192) scale(.62)">${shape}</g>`;
  await save(`temp_${name}_256.png`, body, 256);
  await save(`temp_${name}_512.png`, body, 512);
}
await browser.close();
console.log(`已產生 ${Object.keys(icons).length} 張圖示、${Object.keys(held).length * 2} 張手持圖`);
