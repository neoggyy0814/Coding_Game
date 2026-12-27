/**
 * 來回移動的石台：位置只由經過的刻數決定，引擎與畫面用同一份算法。
 * 停 stay 回合、走 move 回合，等速直線；start 為第幾回合起停在 a，更早的位置照週期往回推。
 */
type Cell = [number, number];
const TURN = 20;

export interface Rhythm { a: Cell; b: Cell; start: number; stay: number; move: number }
export interface Platform extends Rhythm { id: string; /** 警報響了以後的走法：先用 1 回合走到新的 a，start 從那時算起 */ after?: Omit<Rhythm, 'start'> }
export interface PlatformState {
  x: number; y: number;
  /** 停著時站得住的格子；停留的頭尾兩刻都算。移動中為 null */
  rest: Cell | null;
  /** 停著時還要幾刻離開；移動中為 0 */
  left: number;
  /** 正要去或下一次要去的地方 */
  next: Cell;
}

const between = (from: Cell, to: Cell, t: number) => ({ x: from[0] + (to[0] - from[0]) * t, y: from[1] + (to[1] - from[1]) * t });

function follow({ a, b, start, stay, move }: Rhythm, tick: number): PlatformState {
  const [stops, moves] = [stay * TURN, move * TURN];
  const half = stops + moves;
  const since = tick - start * TURN;
  const phase = ((since % (half * 2)) + half * 2) % (half * 2);
  const [from, to, at]: [Cell, Cell, number] = phase < half ? [a, b, phase] : [b, a, phase - half];
  if (at <= stops) return { x: from[0], y: from[1], rest: from, left: stops - at, next: to };
  return { ...between(from, to, (at - stops) / moves), rest: null, left: 0, next: to };
}

/** 在 0～last 刻之間，石台停靠與離開的時刻 */
export function stopsOf(platform: Platform, last: number, alarm: number | null = null): { tick: number; kind: 'arrive' | 'leave'; cell: Cell }[] {
  const stops: { tick: number; kind: 'arrive' | 'leave'; cell: Cell }[] = [];
  let before = platformAt(platform, 0, alarm).rest;
  for (let tick = 1; tick <= last; tick++) {
    const { rest } = platformAt(platform, tick, alarm);
    if (rest && !before) stops.push({ tick, kind: 'arrive', cell: rest });
    if (!rest && before) stops.push({ tick: tick - 1, kind: 'leave', cell: before });
    before = rest;
  }
  return stops;
}

/** alarm 為警報在第幾刻響起，沒響為 null */
export function platformAt(platform: Platform, tick: number, alarm: number | null = null): PlatformState {
  const { after } = platform;
  if (alarm === null || !after || tick < alarm) return follow(platform, tick);
  const home = alarm + TURN;
  if (tick >= home) return follow({ ...after, start: home / TURN }, tick);
  const here = follow(platform, alarm);
  return { ...between([here.x, here.y], after.a, (tick - alarm) / TURN), rest: tick === alarm ? here.rest : null, left: 0, next: after.a };
}
