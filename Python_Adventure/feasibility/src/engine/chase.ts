/**
 * 限制行數的關卡：程式太長時，哥布林從起點沿勇者走過的路追來，到出口前一定追上。
 *
 * 是否追上只看行數，和遊戲時間無關；追逐由已算好的播放紀錄推得，相同的紀錄必得相同的結果。
 * 距離單位為地圖格，時間單位為遊戲刻。
 */
import type { Direction, EntityState, Frame, LevelData } from './world.ts';

export const CHASER = 'chaser';
/** 發現勇者後先愣一下才追 */
const ALERT_TICKS = 10;
/** 追上後敲一下，勇者喊一聲 */
const CAUGHT_TICKS = 30;
/** 勇者離開起點幾格後，哥布林才出現 */
const HEAD_START = 1;

/** 還沒寫完、Python 看不懂時暫用的行數：註解與空行不算。看得懂時由 Python 計算敘述數，見 student_runtime.py 的 count_lines */
export const roughLines = (code: string): number => code.split('\n').filter((line) => /^\s*[^\s#]/.test(line)).length;
export const isTooLong = ({ maxLines }: LevelData, lines: number): boolean => maxLines !== undefined && lines > maxLines;

const round = (n: number) => Math.round(n * 1000) / 1000;
const chaserAt = (x: number, y: number, facing: Direction, action: EntityState['action']): EntityState => ({
  id: CHASER, kind: 'enemy', name: '哥布林', x, y, height: 0, jumpPose: 0, facing, action,
  health: 1, maxHealth: 1, attack: 0, defense: 0, say: null, note: null,
});

/** 加上追兵，並在追上的時候停止；won 時追上的地方是出口前一格 */
export function chase(frames: Frame[], totalTicks: number, won: boolean): { frames: Frame[]; totalTicks: number } {
  // 每一刻勇者的樣子
  const track: EntityState[] = [];
  for (const { tick, changed } of frames) {
    const hero = changed.find((e) => e.kind === 'hero');
    while (track.length < tick) track.push(track.at(-1)!);
    track[tick] = hero ?? track.at(-1)!;
  }
  while (track.length <= totalTicks) track.push(track.at(-1)!);
  // 走進出口的最後一步還沒開始的時候
  let end = totalTicks;
  const goal = track[end]!;
  while (won && end > 0 && Math.abs(track[end]!.x - goal.x) + Math.abs(track[end]!.y - goal.y) < 1) end--;

  const far = [0];
  for (let t = 1; t <= end; t++) far.push(far[t - 1]! + Math.abs(track[t]!.x - track[t - 1]!.x) + Math.abs(track[t]!.y - track[t - 1]!.y));
  const appears = far.findIndex((d) => d >= HEAD_START);
  const kept = frames.filter(({ tick }) => tick <= end).map((f) => ({ ...f, changed: [...f.changed] }));
  const byTick = new Map(kept.map((f) => [f.tick, f]));
  const put = (tick: number, ...changed: EntityState[]) => {
    const frame = byTick.get(tick) ?? { tick, changed: [] };
    byTick.set(tick, frame);
    frame.changed.push(...changed);
  };
  const caught = { ...track[end]!, action: 'say' as const, say: '被追上了！' };
  if (appears >= 0) {
    const start = track[0]!;
    /** 沿著勇者走過的路，離起點 distance 格的位置 */
    const along = (distance: number) => {
      const i = Math.max(1, far.findIndex((d) => d >= distance - 1e-6));
      const step = far[i]! - far[i - 1]!;
      const t = step > 0 ? (distance - far[i - 1]!) / step : 1;
      const [a, b] = [track[i - 1]!, track[i]!];
      return { x: round(a.x + (b.x - a.x) * t), y: round(a.y + (b.y - a.y) * t) };
    };
    const leaves = Math.min(appears + ALERT_TICKS, end);
    put(appears, chaserAt(start.x, start.y, 'right', 'alert'));
    let [at, facing] = [{ x: start.x, y: start.y }, 'right' as Direction];
    const reach = far[end]! - 1; // 停在勇者前一格
    for (let t = leaves + 1; t <= end; t++) {
      const distance = Math.min(reach * ((t - leaves) / (end - leaves)), far[t]! - 1);
      const next = distance > 0 ? along(distance) : at;
      if (Math.abs(next.x - at.x) > 1e-6) facing = next.x > at.x ? 'right' : 'left';
      at = next;
      put(t, chaserAt(at.x, at.y, facing, 'walk'));
    }
    if (Math.abs(caught.x - at.x) > 0.01) facing = caught.x > at.x ? 'right' : 'left';
    put(end + 1, caught, chaserAt(at.x, at.y, facing, 'attack'));
    put(end + 11, chaserAt(at.x, at.y, facing, 'idle'));
  }
  return { frames: [...byTick.values()].sort((a, b) => a.tick - b.tick), totalTicks: end + (appears >= 0 ? CAUGHT_TICKS : 0) };
}
