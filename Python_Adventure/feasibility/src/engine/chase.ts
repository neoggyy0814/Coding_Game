/**
 * 限制行數的關卡：程式太長時，哥布林沿足跡追趕，直線走道也可指定巨石。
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

/** 巨石開始時在勇者後面幾格，以及平常最靠近到幾格 */
const ROCK = { start: 1.9, gap: 1.3 };
/** 每做一個動作，巨石往前滾剩下距離的幾成，用幾刻滾完 */
const ROLL = { part: 0.3, ticks: 10 };
/** 敵人都倒下後，留在原地超過幾刻，巨石就滾過來（3 回合） */
const STALL_TICKS = 60;
const rockAt = (x: number, y: number): EntityState => ({ ...chaserAt(round(x), y, 'right', 'walk'), name: '巨石', health: 0 });
const put = (frames: Map<number, Frame>, tick: number, ...changed: EntityState[]) => {
  const frame = frames.get(tick) ?? { tick, changed: [] };
  frames.set(tick, frame);
  frame.changed.push(...changed);
};
/** 每一刻勇者的樣子 */
function trackOf(frames: Frame[], totalTicks: number): EntityState[] {
  const track: EntityState[] = [];
  for (const { tick, changed } of frames) {
    const hero = changed.find((e) => e.kind === 'hero');
    while (track.length < tick) track.push(track.at(-1)!);
    track[tick] = hero ?? track.at(-1)!;
  }
  while (track.length <= totalTicks) track.push(track.at(-1)!);
  return track;
}

/**
 * 有巨石的關卡：巨石一開始就在左邊，每做一個動作就往前滾一點，只嚇人、不會碰到勇者。
 * 敵人都倒下了還留在原地（stalled），才會滾過來壓扁。ended 為程式已經停在迴圈裡，不會再動。
 */
export function rollBehind(frames: Frame[], commands: { tick: number }[], totalTicks: number, won: boolean, ended = false): { frames: Frame[]; totalTicks: number; stalled: boolean } {
  const track = trackOf(frames, totalTicks);
  const foes = new Map<string, number>();
  let clear = Infinity;
  for (const { tick, changed } of frames) {
    for (const e of changed) if (e.kind === 'enemy') foes.set(e.id, e.health);
    if (clear === Infinity && [...foes.values()].every((health) => health <= 0)) clear = tick;
  }
  let [since, end, stalled] = [clear, totalTicks, false];
  if (!won && track.at(-1)!.health > 0) for (let t = clear + 1; t <= totalTicks && !stalled; t++) {
    if (track[t]!.x !== track[t - 1]!.x || track[t]!.y !== track[t - 1]!.y) since = t;
    else if (t - since >= STALL_TICKS) [end, stalled] = [t, true];
  }
  stalled ||= ended && clear <= totalTicks;
  const byTick = new Map(frames.filter(({ tick }) => tick <= end).map((f) => [f.tick, { ...f, changed: [...f.changed] }]));
  // 之後會退到多左邊，先留好位置，巨石才不用倒著滾
  const room = track.slice(0, end + 1).map(({ x }) => x);
  for (let t = end - 1; t >= 0; t--) room[t] = Math.min(room[t]!, room[t + 1]!);
  const { y } = track[0]!;
  const starts = new Set(commands.map(({ tick }) => tick));
  let [x, from, to, began] = [track[0]!.x - ROCK.start, 0, 0, -Infinity];
  put(byTick, 0, rockAt(x, y));
  for (let t = 1; t <= end; t++) {
    if (starts.has(t - 1)) [from, to, began] = [x, x + Math.max(0, room[t]! - ROCK.gap - x) * ROLL.part, t - 1];
    if (t - began > ROLL.ticks) continue;
    x = from + (to - from) * (t - began) / ROLL.ticks;
    put(byTick, t, rockAt(x, y));
  }
  if (!stalled) return { frames: inOrder(byTick), totalTicks, stalled };
  const hero = track[end]!;
  const rolling = Math.max(12, Math.round((hero.x - x) * 8));
  for (let t = 1; t <= rolling; t++) put(byTick, end + t, rockAt(x + (hero.x - x) * (t / rolling) ** 2, y));
  put(byTick, end + 1, { ...hero, action: 'idle', say: null });
  put(byTick, end + rolling, { ...hero, action: 'idle', health: 0, say: null });
  return { frames: inOrder(byTick), totalTicks: end + rolling + CAUGHT_TICKS, stalled };
}
const inOrder = (frames: Map<number, Frame>): Frame[] => [...frames.values()].sort((a, b) => a.tick - b.tick);

/** 加上追兵，並在追上的時候停止；won 時追上的地方是出口前一格 */
export function chase(frames: Frame[], totalTicks: number, won: boolean, mode?: LevelData['chaser']): { frames: Frame[]; totalTicks: number } {
  const track = trackOf(frames, totalTicks);
  // 走進出口的最後一步還沒開始的時候
  let end = totalTicks;
  const goal = track[end]!;
  while (won && end > 0 && Math.abs(track[end]!.x - goal.x) + Math.abs(track[end]!.y - goal.y) < 1) end--;

  const far = [0];
  for (let t = 1; t <= end; t++) far.push(far[t - 1]! + Math.abs(track[t]!.x - track[t - 1]!.x) + Math.abs(track[t]!.y - track[t - 1]!.y));
  const appears = far.findIndex((d) => d >= HEAD_START);
  const kept = frames.filter(({ tick }) => tick <= end).map((f) => ({ ...f, changed: [...f.changed] }));
  const byTick = new Map(kept.map((f) => [f.tick, f]));
  if (mode === 'boulder') {
    // 由左邊滾入，留一格反應距離。即使勇者原地不動也會被追上。
    const first = track[0]!;
    const stop = track[end]!;
    const origin = first.x - ROCK.start;
    const duration = Math.max(end, 18);
    for (let t = 0; t <= duration + 10; t++) {
      const target = track[Math.min(t, end)]!;
      const x = t <= duration ? Math.min(target.x - 1, origin + (stop.x - 1 - origin) * t / duration)
        : stop.x - 1 + (t - duration) / 10;
      put(byTick, t, rockAt(x, stop.y));
    }
    put(byTick, duration + 10, { ...stop, action: 'idle', health: 0, say: null });
    return { frames: inOrder(byTick), totalTicks: duration + CAUGHT_TICKS };
  }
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
    put(byTick, appears, chaserAt(start.x, start.y, 'right', 'alert'));
    let [at, facing] = [{ x: start.x, y: start.y }, 'right' as Direction];
    const reach = far[end]! - 1; // 停在勇者前一格
    for (let t = leaves + 1; t <= end; t++) {
      const distance = Math.min(reach * ((t - leaves) / (end - leaves)), far[t]! - 1);
      const next = distance > 0 ? along(distance) : at;
      if (Math.abs(next.x - at.x) > 1e-6) facing = next.x > at.x ? 'right' : 'left';
      at = next;
      put(byTick, t, chaserAt(at.x, at.y, facing, 'walk'));
    }
    if (Math.abs(caught.x - at.x) > 0.01) facing = caught.x > at.x ? 'right' : 'left';
    put(byTick, end + 1, caught, chaserAt(at.x, at.y, facing, 'attack'));
    put(byTick, end + 11, chaserAt(at.x, at.y, facing, 'idle'));
  }
  return { frames: inOrder(byTick), totalTicks: end + (appears >= 0 ? CAUGHT_TICKS : 0) };
}
