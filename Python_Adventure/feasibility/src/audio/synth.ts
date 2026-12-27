/** 由程式合成的音效，沒有音檔，也沒有授權問題。每一種傳回單聲道的波形。 */
const RATE = 24000;
type Wave = (t: number) => number;

const render = (seconds: number, wave: Wave) => Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => wave(i / RATE));
/** 頭尾漸強漸弱，才不會有爆音 */
const fade = (t: number, length: number, edge = 0.02) => Math.min(1, t / edge, (length - t) / edge);
const tone = (t: number, frequency: number) => Math.sin(2 * Math.PI * frequency * t);
/** 柔和的鈴聲：加上兩個泛音 */
const bell = (t: number, frequency: number) => 0.7 * tone(t, frequency) + 0.2 * tone(t, frequency * 2) + 0.1 * tone(t, frequency * 3);

/** 高低兩個音輪流，每個音 0.5 秒 */
const siren = (seconds: number, volume: number) => render(seconds, (t) => {
  const part = t % 0.5;
  return volume * bell(t, Math.floor(t / 0.5) % 2 ? 587 : 784) * fade(part, 0.5, 0.04);
});

/** 連續變化的頻率：由 from 滑到 to，傳回相位 */
const sweep = (t: number, length: number, from: number, to: number) => 2 * Math.PI * (from * t + ((to - from) * t * t) / (2 * length));

export const SYNTH: Record<string, () => Float32Array> = {
  alarm: () => siren(2, 0.42),
  // 循環播放，頭尾接得起來
  alarm_loop: () => siren(2, 0.1),
  // 石台開始滑動：低沉、很短
  platform: () => render(0.32, (t) => 0.1 * fade(t, 0.32, 0.08) * (tone(t, 92) + 0.4 * tone(t, 139) + 0.25 * tone(t, 278) * tone(t, 23))),
  // 重擊砸地：低沉的一聲，往下滑後很快變小聲，加上一點碎石聲
  slam: () => {
    let seed = 7;
    const noise = () => { seed = (seed * 16807) % 2147483647; return seed / 1073741823.5 - 1; };
    let rumble = 0;
    return render(0.7, (t) => {
      rumble += (noise() - rumble) * 0.12;
      return fade(t, 0.7, 0.004) * (0.42 * Math.exp(-6 * t) * Math.sin(sweep(t, 0.7, 120, 36)) + 0.55 * Math.exp(-9 * t) * rumble);
    });
  },
  // 小魔像關機：音調往下滑，越來越小聲
  shutdown: () => render(0.8, (t) => 0.4 * fade(t, 0.8, 0.03) * (1 - t / 0.8) * (Math.sin(sweep(t, 0.8, 620, 70)) + 0.35 * Math.sin(2 * sweep(t, 0.8, 620, 70)))),
};
export const SYNTH_RATE = RATE;
