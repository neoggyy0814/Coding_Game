import type { Figure } from '../render/hero.ts';

// 只供更換裝備和角色資料使用。座標依 512 正面圖握點，與動作圖的掛載點分開。
const grips: Record<Figure, [number, number, number]> = {
  hero: [184, 334, -50], heroine: [183, 329, -50], warrior: [168, 332, -40],
  archer: [322, 320, 0], thief: [178, 328, -50], mage: [173, 311, -20], monk: [183, 324, -25],
};

export function loadoutPortrait(figure: Figure, main: string | undefined, off: string | undefined, urls: Record<string, string>): string {
  const image = (file: string, style = '') => `<img alt="" src="${urls[file]}" style="${style}">`;
  const weapon = (id: string, x: number, y: number, angle: number) =>
    image(`${id}_front_512.png`, `left:${x - 256}px;top:${y - 384}px;transform-origin:256px 384px;transform:rotate(${angle}deg)`);
  let layers = image(`${figure}_front_512.png`);
  if (off?.startsWith('held_dagger')) {
    // 副匕首在手掌後方，讓原本的手指遮住握柄。
    layers = weapon(off, 323, 346, 53) + layers;
  } else if (off === 'held_book_magic') {
    layers = image('held_book_magic_512.webp', 'left:98px;top:146px;transform-origin:256px 229px;transform:scale(.85)') + layers;
  } else if (off) {
    const y = figure === 'warrior' ? 344 : figure === 'heroine' ? 332 : 336;
    const shield = off === 'held_shield_knight' ? 'held_shield_knight_down' : off + '_front';
    layers += image(shield + '_512.webp', `left:79px;top:${y - 256}px`);
  }
  if (!main) return layers;
  // 三把弓已在人物畫布上垂直定位，手掌在底圖，最上層只含手指。
  layers += main.startsWith('held_bow_')
    ? image(`archer_${main}_overlay_512.png`)
    : weapon(main, ...grips[figure]);
  return layers + image(`${figure}_front_hand_512.png`);
}

// 裝備格之間只有 90px。依正面圖與武器的水平邊界，整組等比縮放，避免刀尖被格子蓋住。
export function sidePortraitFit(figure: Figure, main = '', off = ''): string {
  const left = figure === 'archer' ? 165 : main.includes('axe') ? 21 : main.includes('sword') ? 31
    : main.includes('staff') ? 82 : main.includes('dagger') ? 71 : 130;
  const right = off.includes('dagger') ? 455 : off || figure === 'mage' ? 400 : 360;
  const scale = Math.min(.36, 86 / (right - left));
  const dx = 256 - (left + right) / 2;
  return `top:${111 - 256 * scale}px;transform:translateX(-50%) scale(${scale}) translateX(${dx}px)`;
}
