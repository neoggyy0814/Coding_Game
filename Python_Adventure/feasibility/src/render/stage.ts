import { LIGHT_RANGE } from '../engine/skills.ts';
import { CHARGE, ENEMY_SPEEDS, FOG_SIGHT, type Cell, type EntityState, type Frame, type LevelData, type WorldEvent } from '../engine/world.ts';
import type { Moment } from './battle.ts';
import { drawBarrier, drawBoost, drawOwnTrap, drawCaption, drawCasting, drawChargeGlow, drawChest, drawIce, drawEffect, drawEvent, drawPopup, drawStars, drawVignette, drawWarning, swordSwing } from './battle-art.ts';
import type { Equipped, Mount, Sprite } from './sprite.ts';

/**
 * 畫面上的角色。
 * travelled：累計走了幾格（斜走一格也算 1），供腳步與位移同步。
 * 陰影畫在地面位置 (x, y)，身體才依離地高度往上移。
 */
export type StageEntity = EntityState & { travelled: number };

/** 地面的變化：失效的陷阱、找到的隱藏陷阱、勇者放的陷阱、打開的寶箱、照明的位置 */
export interface Ground { spent: Cell[]; revealed: Cell[]; placed: Cell[]; opened: Cell[]; lights: Cell[] }
const NO_CHANGE: Ground = { spent: [], revealed: [], placed: [], opened: [], lights: [] };

/** 將「只記變動」的紀錄還原成任一時刻的畫面狀態；兩刻之間以內插補足 */
export class Timeline {
  private readonly states: StageEntity[][] = [];
  /** 一次性陷阱失效的時間 */
  private readonly spent: { tick: number; cell: Cell }[] = [];

  /** 箭、技能與找到的陷阱 */
  readonly events: (WorldEvent & { tick: number })[] = [];

  /** endTick：最後的等待沒有任何變動，不會出現在紀錄裡，需另外指定結束時間 */
  constructor(frames: Frame[], endTick = 0) {
    const current = new Map<string, StageEntity>();
    let tick = 0;
    for (const frame of frames) {
      for (; tick < frame.tick; tick++) this.states.push([...current.values()]);
      if (frame.spent) this.spent.push({ tick: frame.tick, cell: frame.spent });
      for (const event of frame.events ?? []) this.events.push({ ...event, tick: frame.tick });
      for (const entity of frame.changed) {
        const before = current.get(entity.id);
        const step = before ? Math.max(Math.abs(entity.x - before.x), Math.abs(entity.y - before.y)) : 0;
        current.set(entity.id, { ...entity, travelled: (before?.travelled ?? 0) + step });
      }
    }
    for (; tick <= endTick || tick === frames.at(-1)!.tick; tick++) this.states.push([...current.values()]);
  }

  get lastTick(): number { return this.states.length - 1; }

  groundAt(time: number): Ground {
    const happened = (kind: WorldEvent['kind']) => this.events.filter((e) => e.kind === kind && e.tick <= time).map((e) => e.to);
    return { spent: this.spent.filter((s) => s.tick <= time).map((s) => s.cell), revealed: happened('reveal'), placed: this.placedAt(time), opened: happened('chest'), lights: happened('light') };
  }

  /** 勇者放了、敵人還沒踩到的陷阱 */
  private placedAt(time: number): Cell[] {
    const placed = new Map<string, Cell>();
    for (const { kind, tick, to } of this.events) {
      if (tick > time) break;
      if (kind === 'trap') placed.set(to.join(), to);
      else if (kind === 'sprung') placed.delete(to.join());
    }
    return [...placed.values()];
  }

  at(time: number): StageEntity[] {
    const tick = Math.max(0, Math.min(Math.floor(time), this.lastTick));
    const now = this.states[tick]!;
    const next = this.states[Math.min(tick + 1, this.lastTick)]!;
    const t = Math.min(1, Math.max(0, time - tick));
    return now.map((e, i) => ({
      ...e, x: e.x + (next[i]!.x - e.x) * t, y: e.y + (next[i]!.y - e.y) * t,
      height: e.height + (next[i]!.height - e.height) * t,
      travelled: e.travelled + (next[i]!.travelled - e.travelled) * t,
    }));
  }
}

/** 臨時舉盾姿勢：待機圖加上移到身前的盾，正式動作圖完成後移除 */
const BLOCK_SHIELD: Record<'right' | 'up' | 'down', Mount> = {
  right: { x: 178, y: 150, angle: 0, behind: false },
  down: { x: 128, y: 165, angle: 0, behind: false },
  up: { x: 128, y: 140, angle: 0, behind: true },
};
const VIEW_HEIGHT = 6;
/** 腳底落在地圖格由上往下的比例 */
const GROUND_LINE = 0.85;
/** 血條與對話距離腳底的高度（地圖格） */
const topOf = (e: EntityState) => (e.kind === 'hero' ? 1.45 : 1.05);
/** 敵人移動時每格彈跳一次的高度（地圖格），以及動作圖中離地的起訖比例 */
const HOP = { height: 0.25, from: 1 / 6, to: 5 / 6 };
/** 受傷的圖顯示幾刻 */
const HURT_TICKS = 5;
/** 撲出去的圖顯示幾刻，之後退回原位 */
const LUNGE_TICKS = 5;
/** 預備動作到這個比例時停住不動，表示即將出招 */
const PREPARED = 0.6;
/** 蓄力到最滿時放大幾倍，以及左右抖動的幅度（地圖格） */
const CHARGED = { scale: 1.45, shake: 0.05 };
/** 倒下的敵人停留幾刻後消失，最後幾刻逐漸變淡 */
const DEFEAT = { stay: 20, fade: 7 };

function hopHeight(e: StageEntity): number {
  if (e.kind !== 'enemy' || e.action !== 'walk') return 0;
  const t = ((e.travelled % 1) - HOP.from) / (HOP.to - HOP.from);
  return t > 0 && t < 1 ? HOP.height * 4 * t * (1 - t) : 0;
}

export class Stage {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly sprite: Sprite;
  /** 目前所有敵人共用史萊姆的圖 */
  private readonly enemySprite: Sprite;
  /** 勇者目前穿戴的劍、盾 */
  equipped: Equipped = {};
  /** 目前關卡的背景圖；沒有時畫格子 */
  background: ImageBitmap | null = null;

  private fog: OffscreenCanvas | null = null;

  constructor(canvas: HTMLCanvasElement, sprite: Sprite, enemySprite: Sprite) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.sprite = sprite;
    this.enemySprite = enemySprite;
  }

  get tile(): number { return this.canvas.height / VIEW_HEIGHT; }

  private drawGrid(level: LevelData, spent: Cell[]): void {
    const { ctx, tile } = this;
    level.tiles.forEach((row, y) => [...row].forEach((cell, x) => {
      ctx.fillStyle = cell === '#' || cell === '!' ? '#5d6b63' : (x + y) % 2 ? '#b9d8a0' : '#c4e0ad';
      ctx.fillRect(x * tile, y * tile, tile + 1, tile + 1);
      const used = spent.some(([sx, sy]) => sx === x && sy === y);
      this.drawObstacle(cell, (x + 0.5) * tile, (y + 0.6) * tile, used);
    }));
    ctx.strokeStyle = '#2f7d4f';
    ctx.lineWidth = tile / 14;
    ctx.beginPath();
    ctx.ellipse((level.goal.x + 0.5) * tile, (level.goal.y + 0.7) * tile, tile * 0.36, tile * 0.18, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  /** 帶刺的牆、坑洞、陷阱、荊棘、水面的臨時圖；失效的陷阱變平、變淡 */
  private drawObstacle(cell: string, x: number, y: number, used: boolean): void {
    const { ctx, tile } = this;
    if (cell === '~') {
      ctx.fillStyle = '#5aa9d6';
      ctx.fillRect(x - tile / 2, y - tile * 0.6, tile + 1, tile + 1);
      ctx.strokeStyle = '#d6eefa';
      ctx.lineWidth = tile / 28;
      for (const [dx, dy] of [[-0.16, -0.3], [0.14, 0], [-0.12, 0.26]] as const) {
        ctx.beginPath();
        ctx.moveTo(x + (dx - 0.2) * tile, y + dy * tile);
        ctx.quadraticCurveTo(x + (dx - 0.1) * tile, y + (dy - 0.09) * tile, x + dx * tile, y + dy * tile);
        ctx.quadraticCurveTo(x + (dx + 0.1) * tile, y + (dy + 0.09) * tile, x + (dx + 0.2) * tile, y + dy * tile);
        ctx.stroke();
      }
      return;
    }
    if (cell === '!') {
      // 整面往四周伸出的尖刺，和一般的牆分得出來
      const [cx, cy] = [x, y - tile * 0.1];
      ctx.fillStyle = '#7d3b34';
      ctx.fillRect(cx - tile * 0.34, cy - tile * 0.34, tile * 0.68, tile * 0.68);
      ctx.fillStyle = '#e9edf2';
      ctx.strokeStyle = '#2a1409';
      ctx.lineWidth = tile * 0.02;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) for (const along of [-0.22, 0, 0.22]) {
        const [ax, ay] = [cx + (dx * 0.34 + dy * along) * tile, cy + (dy * 0.34 + dx * along) * tile];
        ctx.beginPath();
        ctx.moveTo(ax - dy * tile * 0.09, ay - dx * tile * 0.09);
        ctx.lineTo(ax + dx * tile * 0.17, ay + dy * tile * 0.17);
        ctx.lineTo(ax + dy * tile * 0.09, ay + dx * tile * 0.09);
        ctx.closePath(); ctx.fill(); ctx.stroke();
      }
      return;
    }
    if (cell === 'o') {
      ctx.fillStyle = '#2b2118';
      ctx.beginPath();
      ctx.ellipse(x, y, tile * 0.4, tile * 0.28, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (cell === '^' || cell === '*') {
      ctx.fillStyle = used ? '#a3b18a' : cell === '^' ? '#64748b' : '#3f6b2a';
      const height = used ? 0.05 : 0.2;
      for (const dx of [-0.26, 0, 0.26]) {
        ctx.beginPath();
        ctx.moveTo(x + (dx - 0.13) * tile, y + tile * 0.2);
        ctx.lineTo(x + dx * tile, y + tile * (0.2 - height * 2));
        ctx.lineTo(x + (dx + 0.13) * tile, y + tile * 0.2);
        ctx.fill();
      }
    }
  }

  /** 掉在坑洞裡時，坑洞前緣遮住腳 */
  private clipToPit(x: number, y: number): void {
    const { ctx, tile } = this;
    ctx.beginPath();
    ctx.rect(x - tile * 2, y - tile * 4, tile * 4, tile * 4);
    ctx.moveTo(x + tile * 0.4, y);
    ctx.ellipse(x, y, tile * 0.4, tile * 0.28, 0, 0, Math.PI);
    ctx.clip();
  }

  private drawHealth(e: StageEntity, x: number, y: number, size: number): void {
    const { ctx } = this;
    const tile = this.tile * size;
    const top = y - tile * topOf(e);
    ctx.fillStyle = '#1f2937';
    // 同格時留出間隔，才分得出是誰的生命條
    const width = tile * (size < 0.95 ? 0.56 : 0.7);
    ctx.fillRect(x - width / 2, top, width, tile * 0.08);
    ctx.fillStyle = '#22c55e';
    ctx.fillRect(x - width / 2, top, (width * e.health) / e.maxHealth, tile * 0.08);
  }

  /** 角色離地越高，陰影越小、越淡，但位置不變 */
  private drawShadow(e: StageEntity, remains: number, scale: number): void {
    if (e.height < 0) return; // 掉在坑洞裡
    const { ctx, tile } = this;
    const lift = Math.min(1, e.height / 2);
    const size = scale * (e.kind === 'hero' ? 1 : 1.2 - hopHeight(e)) * (1 - lift * 0.4);
    ctx.fillStyle = `rgba(20, 30, 25, ${0.35 * remains * (1 - lift * 0.4)})`;
    ctx.beginPath();
    ctx.ellipse((e.x + 0.5) * tile, (e.y + GROUND_LINE) * tile, tile * 0.32 * size, tile * 0.11 * size, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  /** 出招與受傷的圖依演出播放：瞬間攻擊被閃過時，敵人的狀態會立刻轉為破綻，仍要看得到撲擊 */
  private drawEnemy(level: LevelData, e: StageEntity, x: number, y: number, seconds: number, age: number, moment?: Moment): void {
    const { ctx, enemySprite: sprite } = this;
    let [action, elapsed]: [string, number] = [e.action, age];
    const scale = moment?.sizes.get(e.id) ?? 1;
    let size = scale;
    // 只有向右的圖；上下移動時面向右
    const facing = e.facing === 'left' ? 'left' : 'right';
    if (e.health > 0 && (action === 'prepare' || action === 'charge')) {
      const speed = ENEMY_SPEEDS[level.enemies.find((n) => n.id === e.id)?.speed ?? 'normal'];
      const progress = Math.min(1, age / (action === 'charge' ? CHARGE : speed).prepareTicks);
      // 攻擊越快，預備動作也播得越快
      elapsed = Math.min(1, progress / PREPARED) * (sprite.clip('prepare', facing).ticks ?? 0);
      if (action === 'charge') {
        action = 'prepare';
        size += scale * (CHARGED.scale - 1) * progress;
        x += Math.sin(age * 4) * CHARGED.shake * progress * this.tile;
        drawChargeGlow(ctx, x, y - this.tile * 0.5, this.tile, progress);
      }
    }
    for (const f of moment?.effects ?? []) {
      if (f.id !== e.id || e.health <= 0) continue;
      if (f.kind === 'strike') {
        if (f.strong) size = scale * (CHARGED.scale - (CHARGED.scale - 1) * f.progress);
        if (f.age < LUNGE_TICKS) { [action, elapsed] = ['attack', f.age]; break; }
      }
      if (f.kind === 'hit' && f.age < HURT_TICKS) [action, elapsed] = ['hurt', f.age];
    }
    const clip = sprite.clip(action, facing);
    sprite.draw(ctx, clip, sprite.frameAt(clip, seconds, e.travelled, elapsed), x, y, this.tile * size, facing);
  }

  /** 迷霧：勇者身邊與照明的範圍內看得清楚 */
  private drawFog(hero: StageEntity, lights: Cell[]): void {
    const { width, height } = this.canvas;
    const { tile } = this;
    this.fog ??= new OffscreenCanvas(width, height);
    const fog = this.fog.getContext('2d')!;
    fog.globalCompositeOperation = 'source-over';
    fog.clearRect(0, 0, width, height);
    fog.fillStyle = 'rgba(38, 46, 62, .94)';
    fog.fillRect(0, 0, width, height);
    fog.globalCompositeOperation = 'destination-out';
    for (const [x, y, range] of [[hero.x, hero.y, FOG_SIGHT], ...lights.map(([lx, ly]) => [lx, ly, LIGHT_RANGE] as const)] as const) {
      const [cx, cy, radius] = [(x + 0.5) * tile, (y + 0.5) * tile, (range + 0.6) * tile];
      const hole = fog.createRadialGradient(cx, cy, radius * 0.75, cx, cy, radius);
      hole.addColorStop(0, '#000');
      hole.addColorStop(1, 'rgba(0, 0, 0, 0)');
      fog.fillStyle = hole;
      fog.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
    }
    this.ctx.drawImage(this.fog, 0, 0);
  }

  /** 鏡頭拉近時不露出畫面以外的地方 */
  private aim({ camera: { zoom, x, y }, shake }: Moment): void {
    const { width, height } = this.canvas;
    const clamp = (center: number, size: number) => Math.min(0, Math.max(size - size * zoom, size / 2 - center * zoom));
    this.ctx.translate(
      clamp((x + 0.5 + shake.x) * this.tile, width),
      clamp((y + GROUND_LINE - 0.55 + shake.y) * this.tile, height),
    );
    this.ctx.scale(zoom, zoom);
  }

  /** seconds 只供待機等循環動作使用，與遊戲進度無關；moment 為戰鬥演出，沒有時畫平時的畫面 */
  draw(level: LevelData, states: StageEntity[], seconds: number, moment?: Moment, ground: Ground = NO_CHANGE): void {
    const { ctx, tile } = this;
    const entities = states.map((e) => {
      const offset = moment?.offsets.get(e.id);
      return offset ? { ...e, x: e.x + offset.x, y: e.y + offset.y } : e;
    });
    ctx.save();
    if (moment) this.aim(moment);
    if (this.background) ctx.drawImage(this.background, 0, 0, this.canvas.width, this.canvas.height);
    else this.drawGrid(level, ground.spent);
    for (const [x, y] of ground.revealed) {
      this.drawObstacle('^', (x + 0.5) * tile, (y + 0.6) * tile, ground.spent.some(([sx, sy]) => sx === x && sy === y));
    }

    for (const [x, y] of ground.placed) drawOwnTrap(ctx, (x + 0.5) * tile, (y + 0.7) * tile, tile);

    for (const { id, x, y } of level.chests ?? []) {
      const opened = level.openedChests?.includes(id) || ground.opened.some(([ox, oy]) => ox === x && oy === y);
      drawChest(ctx, (x + 0.5) * tile, (y + GROUND_LINE) * tile, tile, Boolean(opened));
    }

    // 倒下的敵人逐漸消失
    const ageOf = (e: StageEntity) => moment?.ages.get(e.id) ?? 0;
    const remains = (e: StageEntity) => (e.kind === 'enemy' && e.health <= 0 ? Math.min(1, Math.max(0, (DEFEAT.stay - ageOf(e)) / DEFEAT.fade)) : 1);
    // 陰影先畫，才不會蓋住其他角色
    const sizeOf = (e: StageEntity) => moment?.sizes.get(e.id) ?? 1;
    for (const e of entities) this.drawShadow(e, remains(e), sizeOf(e));

    // 依地面位置排序，較下方的角色蓋住較上方的角色
    for (const e of [...entities].sort((a, b) => a.y - b.y)) {
      const x = (e.x + 0.5) * tile;
      const y = (e.y + GROUND_LINE - e.height) * tile;
      if (e.kind === 'hero') {
        let clip = this.sprite.clip(e.action, e.facing);
        if (e.action === 'block') {
          const shield = BLOCK_SHIELD[e.facing === 'left' ? 'right' : e.facing];
          clip = { ...clip, mounts: { ...clip.mounts, shield: Array.from({ length: clip.frames }, () => shield) } };
        }
        // 向上、向下還沒有揮劍圖，暫以轉動劍代替
        const swing = e.action === 'attack' && !clip.ticks ? swordSwing(ageOf(e)) : 0;
        if (swing) clip = { ...clip, mounts: { ...clip.mounts, sword: clip.mounts?.sword?.map((m) => ({ ...m, angle: m.angle + swing })) } };
        ctx.save();
        if (e.height < 0) this.clipToPit((e.x + 0.5) * tile, (e.y + 0.6) * tile);
        if (e.boosted) drawBoost(ctx, x, y, tile, seconds);
        if (e.action === 'cast') drawCasting(ctx, x, y, tile, ageOf(e));
        this.sprite.draw(ctx, clip, e.action === 'jump' ? Math.floor(e.jumpPose) : this.sprite.frameAt(clip, seconds, e.travelled, ageOf(e)), x, y, tile, e.facing, this.equipped);
        if (e.action === 'block' && !this.equipped.shield) drawBarrier(ctx, x, y - tile * 0.6, tile);
        ctx.restore();
      } else {
        const age = ageOf(e);
        const size = tile * sizeOf(e);
        ctx.globalAlpha = remains(e);
        this.drawEnemy(level, e, x, y - hopHeight(e) * tile, seconds, age, moment);
        ctx.globalAlpha = 1;
        if (e.action === 'frozen' && e.health > 0) drawIce(ctx, x, y, size, age);
        if (moment && e.health > 0 && e.action === 'prepare') drawWarning(ctx, x + size * 0.42, y - size * 0.42, size, age);
        if (moment && e.health > 0 && e.action === 'charge') drawCaption(ctx, '蓄力！', x, y - size * 1.85, size, age);
        if (moment && e.action === 'alert') drawWarning(ctx, x, y - size * (topOf(e) + 0.08), size, age, '#fff');
        if (moment && e.health > 0 && e.action === 'opening') drawStars(ctx, x, y - size * 0.72, size, age);
      }
      if (level.enemies.length > 0 && (e.health > 0 || !moment)) this.drawHealth(e, x, y, sizeOf(e));
      const top = y - tile * sizeOf(e) * topOf(e);
      const note = (moment ? null : e.note) ?? (e.action === 'opening' ? '破綻' : null);
      if (note) {
        ctx.font = `bold ${tile * 0.26}px "Microsoft JhengHei", "Noto Sans TC", sans-serif`;
        ctx.textAlign = 'center';
        ctx.lineJoin = 'round';
        ctx.lineWidth = tile * 0.05;
        ctx.strokeStyle = '#fff';
        ctx.strokeText(note, x, top - tile * 0.08);
        ctx.fillStyle = note.startsWith('-') ? '#b91c1c' : '#1d4ed8';
        ctx.fillText(note, x, top - tile * 0.08);
        ctx.textAlign = 'start';
      }
      if (e.say) {
        ctx.font = `${tile * 0.24}px "Microsoft JhengHei", "Noto Sans TC", sans-serif`;
        const w = ctx.measureText(e.say).width + tile * 0.3;
        const left = Math.min(x + tile * 0.35, this.canvas.width - w - tile * 0.1); // 靠右邊時不超出畫面
        ctx.fillStyle = '#fff';
        ctx.fillRect(left, top - tile * 0.05, w, tile * 0.42);
        ctx.fillStyle = '#1f2937';
        ctx.fillText(e.say, left + tile * 0.15, top + tile * 0.25);
      }
    }
    if (level.fog) this.drawFog(entities.find((e) => e.kind === 'hero')!, ground.lights);
    if (moment) {
      for (const e of moment.events) drawEvent(ctx, e, tile, GROUND_LINE);
      for (const f of moment.effects) drawEffect(ctx, f, (f.x + 0.5) * tile, (f.y + GROUND_LINE) * tile, tile);
      for (const p of moment.popups) {
        const e = entities.find((n) => n.id === p.id)!;
        const above = e.action === 'opening' ? 0.42 : 0.1; // 讓開「破綻」兩字
        drawPopup(ctx, p, (e.x + 0.5) * tile, (e.y + GROUND_LINE - topOf(e) * sizeOf(e) - above) * tile, tile);
      }
    }
    ctx.restore();
    if (!moment) return;
    drawVignette(ctx, moment.closeness);
    const heavy = moment.effects.find((f) => f.kind === 'hurt' && f.strong);
    if (heavy) {
      ctx.fillStyle = `rgba(230, 30, 20, ${0.45 * (1 - heavy.progress)})`;
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }
}
