import { towerPlans, lit } from './tower.programs.ts';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { FLYING, ROAD_PROGRAMS } from './thief-road.programs.ts';
import { platformAt, type Platform } from '../src/engine/platforms.ts';
import { listCommands } from '../src/editor/commands.ts';
import { CHASER, chase, isTooLong, rollBehind, roughLines } from '../src/engine/chase.ts';
import { stepEnds } from '../src/engine/steps.ts';
import { defeatTip, lostTips } from '../src/engine/fail-tips.ts';
import { soundCues } from '../src/audio/cues.ts';
import { WorldRoute, levelTitle, type MapNodeData } from '../src/map/route.ts';
import { HUNT, nextRound, roundsDone, settleHunt } from '../src/map/hunt.ts';
import { GIFTED, Quests, type QuestData } from '../src/map/quests.ts';
import { Walker, pick, followUp, laterOnShelves, stockOnShelves, type VillageData } from '../src/map/village.ts';
import { chatWith, settle, type VillagerData } from '../src/map/villagers.ts';
import { BattleShow } from '../src/render/battle.ts';
import { availableProps, pickVariants } from '../src/render/props.ts';
import { Sprite, type CharacterInfo } from '../src/render/sprite.ts';
import { Timeline } from '../src/render/stage.ts';
import { CHEST_GOLD, CLEAR_GOLD, GRANTS, ITEMS, JOBS, Loadout, type Job } from '../src/ui/loadout.ts';
import { GOODS, SUPPLIES, buy, compare, stateOf } from '../src/ui/shop.ts';
import { canPlay, placesOf, saveAt, type JumpWorld } from '../src/ui/test-mode.ts';
import { cookCalls, praiseDue, TOLD, visitLines, type LightningData } from '../src/ui/lightning.ts';
import { COUNT, bump, countUp, planReward, pop, slam } from '../src/ui/reward-timeline.ts';
import { earnedItems, parseSave, serialize, settleChests, settleCoins, settleDrops, settleJobReward, settlePerfect, settlePotions, settleReward, type SaveData } from '../src/ui/save.ts';
import { CommandError, TICKS_PER_SECOND, World, WorldEndedError, replay, type Cell, type Direction, type EntityState, type Frame, type Gear, type LevelData, type Shoes } from '../src/engine/world.ts';
import { WORTH, moneyName, moneyOf, priced, type LevelFile } from '../src/engine/money.ts';

/** 由裝備畫面的狀態做出一份完整的存檔 */
function saveOf(loadout: Loadout, extra: Partial<SaveData> = {}): SaveData {
  const { members, ...kit } = loadout.saved;
  return { hero: 'hero', cleared: [], opened: [], picked: [], seen: [], events: [], gifts: [], perfect: [], talks: {}, ...kit, members: Object.fromEntries(Object.entries(members).map(([job, { worn }]) => [job, { worn, codes: {}, cleared: [] }])), ...extra };
}

const level: LevelData = JSON.parse(readFileSync(new URL('../levels/test-01.json', import.meta.url), 'utf8'));
const royal: QuestData = JSON.parse(readFileSync(new URL('../map/quests.json', import.meta.url), 'utf8'));

function play(world: World): void {
  try {
    while (true) {
      const enemy = world.findEnemy();
      if (enemy) {
        if (world.distance(enemy) <= 1) world.attack(enemy.id);
        else world.move(enemy.x > world.hero.x ? 'right' : 'left');
      } else if (world.hero.x < level.goal.x) world.move('right');
      else world.move('down');
    }
  } catch (e) {
    if (!(e instanceof WorldEndedError)) throw e;
  }
}

test('指令返回時位置已更新，敵人也在同一段時間內移動', () => {
  const world = new World(level);
  const before = world.findEnemy()!;
  assert.equal(world.move('right'), true);
  assert.equal(world.hero.x, 2);
  assert.equal(world.tick, 10);
  assert.notEqual(world.findEnemy()!.x, before.x);
});

test('撞牆會花時間但留在原地', () => {
  const world = new World(level);
  assert.equal(world.move('left'), false);
  assert.equal(world.hero.x, 1);
  assert.equal(world.tick, 10);
});

test('相同操作的完整紀錄逐刻相同，且可只憑指令重播', () => {
  const a = new World(level);
  const b = new World(level);
  play(a);
  play(b);
  assert.equal(a.outcome, 'won');
  assert.deepEqual(a.frames, b.frames);
  assert.deepEqual(replay(level, a.commands).frames, a.frames);
});

test('時間到會結束世界，之後的動作不再執行', () => {
  const world = new World({ ...level, enemies: [], timeLimitSeconds: 1 });
  assert.throws(() => { for (;;) world.move('left'); }, WorldEndedError);
  assert.equal(world.outcome, 'timeUp');
  assert.equal(world.tick, 20);
  assert.throws(() => world.say('太晚了'), WorldEndedError);
  assert.equal(world.tick, 20);
});

/** 勇者在 (3, 3)，一個站著不動的敵人 */
function duel(enemy: [number, number], walls: [number, number][] = []): World {
  const tiles = Array.from({ length: 9 }, (_, y) => Array.from({ length: 14 }, (_, x) =>
    (x === 0 || y === 0 || x === 13 || y === 8 || walls.some(([wx, wy]) => wx === x && wy === y) ? '#' : '.')).join(''));
  return new World({
    ...level, tiles, hero: { x: 3, y: 3, health: 100 }, goal: { x: 1, y: 1 },
    enemies: [{ id: 'e', name: '敵人', health: 20, patrol: [enemy] }],
  });
}

test('距離為水平格數加垂直格數；可視距離 6 格，不受面向影響', () => {
  assert.equal(duel([5, 4]).distance({ x: 5, y: 4 }), 3);
  assert.equal(duel([9, 3]).findEnemy()?.id, 'e');
  assert.equal(duel([7, 5]).findEnemy()?.id, 'e');
  assert.equal(duel([10, 3]).findEnemy(), null);
  assert.equal(duel([8, 5]).findEnemy(), null);
  assert.equal(duel([1, 3]).findEnemy()?.id, 'e');
});

test('牆會遮蔽視線；斜線穿過格角時，兩側都是牆才擋住', () => {
  assert.equal(duel([6, 3], [[5, 3]]).findEnemy(), null);
  assert.equal(duel([6, 3], [[5, 4]]).findEnemy()?.id, 'e');
  assert.equal(duel([4, 4], [[4, 3]]).findEnemy()?.id, 'e');
  assert.equal(duel([4, 4], [[4, 3], [3, 4]]).findEnemy(), null);
  // 互換位置，結果相同
  for (const [a, b, wall] of [[[3, 3], [6, 5], [4, 4]], [[3, 3], [5, 6], [4, 5]]] as [number, number][][]) {
    const from = duel(b!, [wall!]);
    const back = new World({ ...from.level, hero: { x: b![0], y: b![1], health: 100 }, enemies: [{ id: 'e', name: '敵人', health: 20, patrol: [a!] }] });
    assert.equal(from.canSee({ x: b![0], y: b![1] }), back.canSee({ x: a![0], y: a![1] }));
  }
});

test('近戰只能打上下左右相鄰的敵人，敵人也一樣', () => {
  for (const [at, facing] of [[[4, 3], 'right'], [[2, 3], 'left'], [[3, 2], 'up'], [[3, 4], 'down']] as [[number, number], string][]) {
    const world = duel(at);
    assert.equal(world.attack('e'), true);
    assert.equal(world.hero.facing, facing);
    world.say('等敵人出招');
    assert.ok(world.hero.health < 100);
  }
  const diagonal = duel([4, 4]);
  diagonal.say('等敵人出招');
  assert.equal(diagonal.hero.health, 100);
});

/** 勇者每次站定的格子，斜走時相鄰兩項的欄和列都會改變 */
function cellsOf(world: World, id = 'hero'): string[] {
  const cells = world.frames.flatMap((f) => f.changed).filter((e) => e.id === id && Number.isInteger(e.x) && Number.isInteger(e.y)).map((e) => `${e.x},${e.y}`);
  return cells.filter((c, i) => c !== cells[i - 1]);
}

test('攻擊會先走到敵人旁邊：平原上斜著走，停在格子正中央，最後左右相對', () => {
  const near = duel([6, 3]);
  assert.equal(near.attack('e'), true);
  assert.deepEqual(cellsOf(near), ['3,3', '4,3', '5,3']);
  assert.equal(near.tick, 10 * 2 + 10);

  const slant = duel([7, 5]);
  assert.equal(slant.attack('e'), true);
  assert.deepEqual(cellsOf(slant), ['3,3', '4,4', '5,5', '6,5']);
  assert.equal(slant.hero.facing, 'right');
  assert.equal(slant.tick, 20 * 2 + 10 + 10); // 斜走一格 20 刻，直走 10 刻
  assert.deepEqual(replay(slant.level, slant.commands).frames, slant.frames);

  // 沿牆角不斜切，改走直角
  assert.deepEqual(cellsOf((() => { const w = duel([5, 5], [[4, 3]]); w.attack('e'); return w; })()), ['3,3', '3,4', '4,5']);
});

test('走不過去就停下並說明原因，不會繞遠路；看不到的敵人不能攻擊；倒下的敵人原地揮空', () => {
  const field = (row: string, enemies: [string, number][]) => new World({
    ...level, tiles: ['##########', '#........#', row, '#........#', '##########'], hero: { x: 1, y: 2, health: 100 }, goal: { x: 0, y: 0 },
    enemies: enemies.map(([id, x]) => ({ id, name: id, health: 20, patrol: [[x, 2]] })),
  });
  for (const hole of ['o', '^', '*']) {
    const world = field(`#..${hole}.....#`, [['e', 6]]);
    assert.throws(() => world.attack('e'), /前面有障礙/);
    assert.deepEqual([world.hero.x, world.hero.action], [1, 'idle']);
    assert.deepEqual(replay(world.level, world.commands).frames, world.frames);
  }
  const queue = field('#........#', [['front', 4], ['back', 6]]);
  assert.throws(() => queue.attack('back'), /其他敵人擋住/);
  assert.equal(queue.hero.x, 1);

  const far = duel([10, 3]);
  assert.throws(() => far.attack('e'), /看不到/);
  assert.deepEqual([far.tick, far.commands.length], [0, 0]);

  const dead = duel([4, 3]);
  dead.attack('e');
  dead.attack('e');
  assert.equal(dead.attack('e'), false);
  assert.deepEqual([dead.hero.x, dead.tick], [3, 30]);
});

test('追擊的敵人也會斜走；隨機混戰中勇者不和敵人重疊、停下時對齊格子，重播結果相同', () => {
  const chaser = (id: string, at: [number, number], health = 20): LevelData['enemies'][number] => ({ id, name: id, health, patrol: [at], chase: true, damage: 1 });
  const slant = new World({ ...duel([9, 1]).level, enemies: [chaser('e', [7, 5])] });
  slant.wait(4);
  assert.deepEqual(cellsOf(slant, 'e'), ['7,5', '6,4', '5,3', '4,3']);

  let seed = 13;
  const random = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  const seen = new Set<string>();
  for (let round = 0; round < 1000; round++) {
    const tiles = Array.from({ length: 8 }, (_, y) => Array.from({ length: 10 }, (_, x) =>
      (x === 0 || y === 0 || x === 9 || y === 7 ? '#' : x === 1 && y === 1 ? '.' : '.......#o*'[random(10)])).join(''));
    const free = tiles.flatMap((r, y) => [...r].flatMap((c, x) => (c === '.' && x + y > 2 ? [[x, y] as [number, number]] : [])));
    const spots = [0, 1, 2].map(() => free.splice(random(free.length), 1)[0]!);
    const world = new World({
      ...level, tiles, hero: { x: 1, y: 1, health: 60 }, goal: { x: 0, y: 0 }, timeLimitSeconds: 40,
      enemies: [chaser('a', spots[0]!), chaser('b', spots[1]!, 60), { ...chaser('c', spots[2]!), chase: false, patrol: [spots[2]!, free[0]!] }],
    });
    try {
      for (let i = 0; i < 30; i++) {
        try {
          const enemy = world.findEnemy();
          if (enemy && random(4) > 0) world.attack(enemy.id);
          else world.move((['right', 'left', 'up', 'down'] as const)[random(4)]!);
        } catch (e) {
          if (!(e instanceof CommandError)) throw e;
          seen.add(e.message);
        }
        assert.ok(Number.isInteger(world.hero.x) && Number.isInteger(world.hero.y));
        assert.equal(world.tick % 10, 0, '每個動作都對齊半回合');
      }
    } catch (e) {
      if (!(e instanceof WorldEndedError)) throw e;
      seen.add(world.outcome);
    }
    const now = new Map<string, { x: number; y: number; health: number }>();
    for (const f of world.frames) {
      for (const e of f.changed) now.set(e.id, e);
      const hero = now.get('hero')!;
      for (const e of now.values()) assert.ok(e === hero || e.health <= 0 || Math.hypot(e.x - hero.x, e.y - hero.y) > 0.7, `第 ${round} 回合第 ${f.tick} 刻重疊`);
    }
    assert.deepEqual(replay(world.level, world.commands).frames, world.frames);
  }
  // 確認隨機情況涵蓋三種提示
  for (const reason of ['障礙', '其他敵人', '找不到']) assert.ok([...seen].some((m) => m.includes(reason)), reason);
});

test('原地轉向：方向或敵人；斜向取相差較多的一軸，相同時取左右', () => {
  const facing = (target: string, at: [number, number] = [9, 3]) => {
    const world = duel(at);
    world.lookAt(target);
    assert.deepEqual([world.hero.x, world.hero.y, world.tick], [3, 3, 0]); // 轉向不花時間
    assert.equal(world.frames.at(-1)!.changed[0]?.facing ?? 'right', world.hero.facing);
    assert.deepEqual(replay(world.level, world.commands).frames, world.frames);
    return world.hero.facing;
  };
  assert.equal(facing('up'), 'up');
  assert.equal(facing('left'), 'left');
  assert.equal(facing('e', [6, 4]), 'right');
  assert.equal(facing('e', [2, 6]), 'down');
  assert.equal(facing('e', [1, 1]), 'left');
  assert.throws(() => duel([9, 3]).lookAt('北'), /找不到/);
});

/** 跳躍測試：勇者在 (3, 3)，可指定地形、鞋子與敵人 */
function jumper(shoes: Shoes | null, tiles: Record<string, string> = {}, enemies: LevelData['enemies'] = [], health = 100): World {
  const rows = Array.from({ length: 9 }, (_, y) => Array.from({ length: 14 }, (_, x) =>
    (x === 0 || y === 0 || x === 13 || y === 8 ? '#' : tiles[`${x},${y}`] ?? '.')).join(''));
  return new World({ ...level, tiles: rows, hero: { x: 3, y: 3, health }, goal: { x: 1, y: 1 }, enemies }, { shoes, shield: false });
}
const spot = (w: World) => [w.hero.x, w.hero.y, w.hero.height, w.hero.action];

test('皮鞋依面向越過一格；可越過坑洞、陷阱、荊棘、水面，不能越過牆和敵人', () => {
  for (const cell of ['.', 'o', '^', '*', '~']) {
    const world = jumper('normal', { '4,3': cell });
    world.jumpForward();
    assert.deepEqual(spot(world), [5, 3, 0, 'idle']);
  }
  const up = jumper('normal');
  up.lookAt('up');
  up.jumpForward();
  assert.deepEqual(spot(up), [3, 1, 0, 'idle']);
  const fails = (world: World, message: RegExp) => {
    assert.throws(() => world.jumpForward(), message);
    assert.deepEqual([world.hero.x, world.hero.y, world.tick, world.hero.health, world.commands.length], [3, 3, 0, 100, 0]);
  };
  fails(jumper('normal', { '4,3': '#' }), /太高/);
  fails(jumper('normal', {}, [{ id: 'e', name: '敵人', health: 20, patrol: [[4, 3]] }]), /敵人/);
  fails(jumper('normal', { '5,3': '~' }), /不能站/);
  fails(jumper(null), /皮鞋/);
  fails(jumper('upgraded'), /皮鞋/);
  const special = jumper('special');
  special.jumpForward();
  assert.deepEqual(spot(special), [5, 3, 0, 'idle']);
});

const says = (w: World) => w.frames.flatMap((f) => f.changed).filter((e) => e.id === 'hero' && e.say).map((e) => e.say).filter((s, i, all) => s !== all[i - 1]);

test('荊棘每進一格扣 10；陷阱扣 20 後失效；水面與牆不能通過，提示原因不扣血', () => {
  const thorns = jumper(null, { '4,3': '*', '5,3': '*' });
  assert.equal(thorns.move('right') && thorns.move('right') && thorns.move('left'), true);
  assert.deepEqual([thorns.hero.x, thorns.hero.health], [4, 70]);
  thorns.wait(2);
  assert.equal(thorns.hero.health, 70, '停在荊棘裡不會一直扣');

  const trap = jumper(null, { '4,3': '^' });
  trap.move('right');
  assert.equal(trap.hero.health, 80);
  trap.move('left');
  trap.move('right');
  assert.equal(trap.hero.health, 80);
  const timeline = new Timeline(trap.frames);
  assert.deepEqual([timeline.groundAt(9).spent, timeline.groundAt(10).spent], [[], [[4, 3]]]);

  for (const [tile, hint] of [['~', '前面是水，過不去'], ['#', '前面被擋住了']] as const) {
    const world = jumper(null, { '4,3': tile });
    assert.equal(world.move('right'), false);
    assert.deepEqual([...spot(world), world.hero.health, world.tick, world.hero.say], [3, 3, 0, 'idle', 100, 10, null]);
    assert.deepEqual(says(world), [hint]);
  }
  for (const tile of ['*', '^']) {
    const hurt = jumper(null, { '4,3': tile }, [], 10);
    assert.throws(() => hurt.move('right'), WorldEndedError);
    assert.equal(hurt.outcome, 'lost');
  }
});

test('坑洞：掉進去扣一次 20，走不出來；往別格跳才能離開，原地跳不行', () => {
  const fallen = (shoes: Shoes | null) => {
    const world = jumper(shoes, { '4,3': 'o' });
    assert.equal(world.move('right'), true);
    assert.deepEqual([world.hero.x, world.hero.health, world.hero.height < 0], [4, 80, true]);
    return world;
  };
  const walker = fallen('normal');
  for (const direction of ['left', 'up', 'down', 'right'] as const) assert.equal(walker.move(direction), false);
  walker.wait(2);
  assert.deepEqual([walker.hero.x, walker.hero.y, walker.hero.health], [4, 3, 80]);
  assert.deepEqual(says(walker), ['掉進坑洞了，要跳躍才能離開']);
  walker.jumpForward();
  assert.deepEqual([...spot(walker), walker.hero.health], [6, 3, 0, 'idle', 80]);
  assert.equal(walker.move('right'), true);

  const pointed = fallen('upgraded');
  pointed.jumpPosition(4, 4);
  assert.deepEqual(spot(pointed), [4, 4, 0, 'idle']);

  const hopper = fallen('special');
  hopper.jumpHere();
  assert.deepEqual([hopper.hero.x, hopper.hero.health, hopper.hero.height < 0], [4, 80, true]);
  assert.match(says(hopper)[0]!, /原地跳離不開/);
  assert.equal(hopper.move('right'), false);
  assert.deepEqual(replay(hopper.level, hopper.commands, hopper.gear).frames, hopper.frames);
});

test('跳進障礙也照規則扣血；關卡檔可改寫障礙效果', () => {
  for (const [tile, health] of [['*', 90], ['^', 80], ['o', 80]] as const) {
    const world = jumper('normal', { '5,3': tile });
    world.jumpForward();
    assert.deepEqual([world.hero.x, world.hero.health, world.hero.height < 0], [5, health, tile === 'o']);
  }
  const custom = (tile: string, obstacles: LevelData['obstacles']) => {
    const base = jumper('normal', { '4,3': tile });
    return new World({ ...base.level, obstacles }, base.gear);
  };
  const soft = custom('*', { '*': { damage: 5 } });
  soft.move('right');
  assert.deepEqual([soft.hero.x, soft.hero.health], [4, 95]);
  // 不能通過，而且每撞一次扣血
  const hedge = custom('*', { '*': { enter: 'block', hint: '荊棘太密了，過不去' } });
  assert.equal(hedge.move('right') || hedge.move('right'), false);
  assert.deepEqual([hedge.hero.x, hedge.hero.health, says(hedge)[0]], [3, 80, '荊棘太密了，過不去']);
});

test('自動接近不會踩進障礙；在坑洞裡仍可等待、攻擊相鄰的敵人，但不會自動接近', () => {
  const enemy = (x: number, y = 3, extra = {}) => [{ id: 'e', name: '敵人', health: 20, patrol: [[x, y]] as [number, number][], ...extra }];
  for (const tile of ['*', '^', 'o', '~']) {
    const world = jumper(null, { '4,3': tile }, enemy(6));
    assert.throws(() => world.attack('e'), /障礙/);
    assert.deepEqual([world.hero.x, world.hero.health], [3, 100]);
  }
  const near = jumper(null, { '4,3': 'o' }, enemy(5));
  near.move('right');
  assert.equal(near.attack('e'), true);
  assert.equal(near.hero.x, 4);
  assert.equal(near.hero.height < 0, true);
  const far = jumper(null, { '4,3': 'o' }, enemy(8));
  far.move('right');
  assert.throws(() => far.attack('e'), /要跳躍才能離開/);
  assert.equal(far.hero.x, 4);

  // 追擊的敵人不踩障礙，但會打掉在坑洞裡的勇者
  const hunted = jumper(null, { '4,3': 'o', '6,3': '*' }, enemy(8, 3, { chase: true }));
  hunted.move('right');
  for (let i = 0; i < 8; i++) hunted.wait(1);
  assert.equal(hunted.frames.flatMap((f) => f.changed).some((e) => e.id === 'e' && Math.round(e.x) === 6 && Math.round(e.y) === 3), false);
});

test('飛翔鞋的範圍為水平加垂直 1～3 格；彈力鞋留在原地', () => {
  let reachable = 0;
  for (let x = 1; x <= 12; x++) for (let y = 1; y <= 7; y++) {
    const world = jumper('upgraded');
    const d = Math.abs(x - 3) + Math.abs(y - 3);
    if (d >= 1 && d <= 3) {
      world.jumpPosition(x, y);
      assert.deepEqual(spot(world), [x, y, 0, 'idle']);
      assert.equal(world.tick, 20);
      assert.deepEqual(replay(world.level, world.commands, world.gear).frames, world.frames);
      reachable++;
    } else assert.throws(() => world.jumpPosition(x, y), d === 0 ? /你站的位置/ : /最遠/);
  }
  assert.equal(reachable, 22); // 24 格中有 (3, 0) 與 (0, 3) 在邊界牆上
  const world = jumper('special');
  world.jumpHere();
  assert.deepEqual([...spot(world), world.tick], [3, 3, 0, 'idle', 30]);
});

/** 敵人開始預備後再等 delay 刻（半回合為 10 刻）才跳，回傳損失的生命。跳完後停在敵人旁的不同格子（飛翔鞋）或原地（彈力鞋） */
function dodge(shoes: 'upgraded' | 'special' | null, attack: 'instant' | 'lasting', delay: number): number {
  const world = jumper(shoes, {}, [{ id: 'e', name: '敵人', health: 20, patrol: [[4, 3]], attack }]);
  if (delay) world.wait(delay / 20);
  if (shoes === 'upgraded') world.jumpPosition(4, 4);
  if (shoes === 'special') world.jumpHere();
  world.wait(0.5);
  while (world.entity('e')!.action !== 'idle') world.wait(0.5);
  return 100 - world.hero.health;
}

test('閃避：瞬間攻擊兩種離地時間都能躲；持續攻擊留在旁邊時只有彈力鞋能躲', () => {
  const chances = (shoes: 'upgraded' | 'special', attack: 'instant' | 'lasting') =>
    [0, 10, 20].filter((delay) => dodge(shoes, attack, delay) === 0);
  assert.equal(dodge(null, 'instant', 0), 5);
  assert.equal(dodge(null, 'lasting', 0), 5); // 持續攻擊一次最多打中一次
  const windows = { 一般瞬間: chances('upgraded', 'instant'), 特殊瞬間: chances('special', 'instant'), 一般持續: chances('upgraded', 'lasting'), 特殊持續: chances('special', 'lasting') };
  // 彈力鞋的時機較寬：馬上跳或等半回合都來得及
  assert.deepEqual([windows.一般瞬間, windows.特殊瞬間], [[10], [0, 10]]);
  assert.deepEqual(windows.一般持續, []);
  assert.deepEqual(windows.特殊持續, [10]);
});

test('皮鞋跳離相鄰格可躲過持續攻擊，但要走回來才能反擊；彈力鞋可立刻反擊', () => {
  const enemies: LevelData['enemies'] = [{ id: 'e', name: '敵人', health: 20, patrol: [[4, 3]], attack: 'lasting' }];
  const normal = jumper('normal', {}, enemies);
  normal.lookAt('down');
  normal.wait(0.5);
  normal.jumpForward();
  assert.equal(normal.hero.health, 100);
  assert.equal(normal.distance(normal.entity('e')!), 3);
  assert.equal(normal.attack('e'), true);
  assert.notDeepEqual([normal.hero.x, normal.hero.y], [3, 5]);
  const special = jumper('special', {}, enemies);
  special.wait(0.5);
  special.jumpHere();
  assert.equal(special.hero.health, 100);
  assert.equal(special.attack('e'), true);
  assert.ok(special.frames.some((f) => f.changed.some((e) => e.note === 'MISS')));
});

test('敵人等勇者走到格子上站定才開始預備', () => {
  const world = jumper('special', {}, [{ id: 'e', name: '敵人', health: 20, patrol: [[6, 3]], attack: 'lasting' }]);
  world.move('right');
  world.move('right');
  const first = world.frames.find((f) => f.changed.some((e) => e.action === 'prepare'))!;
  assert.equal(first.tick, 20);
  world.wait(0.5);
  world.jumpHere();
  assert.equal(world.hero.health, 100);
});

const combat: LevelData = JSON.parse(readFileSync(new URL('../levels/test-03.json', import.meta.url), 'utf8'));
type Style = '拚血' | '格擋' | '閃避' | '走開';

/** 站在一隻敵人旁，用最簡單的寫法打到分出勝負：預備時防禦，否則攻擊 */
function fight(id: string, style: Style, attack: 'instant' | 'lasting' = 'instant') {
  const enemy = { ...combat.enemies.find((e) => e.id === id)!, attack };
  const [x, y] = enemy.patrol[0]!;
  const world = new World({ ...combat, hero: { x: x - 1, y, health: 100 }, goal: { x: 1, y: 1 }, enemies: [enemy] }, { shoes: 'special', shield: true });
  try {
    while (world.entity(id)!.health > 0) {
      if (world.entity(id)!.action !== 'prepare' || style === '拚血') world.attack(id);
      else if (style === '格擋') world.shieldBlock();
      else if (style === '閃避') world.jumpHere();
      else { world.move('left'); world.wait(0.5); world.move('right'); }
    }
  } catch (e) {
    if (!(e instanceof WorldEndedError)) throw e;
  }
  assert.deepEqual(replay(world.level, world.commands, world.gear).frames, world.frames);
  return { seconds: world.tick / 20, hero: world.hero.health, enemy: world.entity(id)!.health };
}

test('等待：依回合數推進時間並留在原地，站在地面仍會被打中', () => {
  const world = jumper(null, {}, [{ id: 'e', name: '敵人', health: 20, patrol: [[4, 3]] }]);
  const { x, y } = world.hero;
  world.wait(0.5);
  assert.equal(world.tick, 10);
  assert.equal(world.entity('e')!.action, 'prepare');
  world.wait(1);
  assert.deepEqual([world.tick, world.hero.x, world.hero.y, world.hero.action], [30, x, y, 'idle']);
  assert.ok(world.hero.health < 100);
  for (const wrong of [0, -1, 0.2, 0.75, NaN, Infinity]) assert.throws(() => world.wait(wrong), /0\.5 的倍數/);
  assert.equal(world.tick, 30);
  assert.deepEqual(replay(world.level, world.commands, world.gear).frames, world.frames);
});

test('破綻：被跳起閃過才會出現，停頓 1 秒且傷害加倍；走開而打空不算', () => {
  const world = jumper('special', {}, [{ id: 'e', name: '敵人', health: 100, patrol: [[4, 3]] }]);
  world.lookAt('right');
  world.jumpHere();
  assert.equal(world.entity('e')!.action, 'opening');
  world.attack('e');
  assert.equal(world.entity('e')!.health, 80);
  const ticks = world.frames.flatMap((f) => f.changed.filter((e) => e.id === 'e' && e.action === 'opening').map(() => f.tick));
  world.say('等破綻結束');
  const end = world.frames.find((f) => f.tick > ticks[0]! && f.changed.some((e) => e.id === 'e' && e.action === 'idle'))!.tick;
  assert.equal(end - ticks[0]!, 20);

  const walker = jumper(null, {}, [{ id: 'e', name: '敵人', health: 100, patrol: [[4, 3]] }]);
  walker.wait(0.5);
  walker.move('left');
  walker.wait(1);
  assert.ok(walker.frames.some((f) => f.changed.some((e) => e.action === 'attack')));
  assert.ok(!walker.frames.some((f) => f.changed.some((e) => e.action === 'opening')));
  assert.equal(walker.hero.health, 100);
});

test('格擋：需要盾；擋下不受傷並停頓 0.5 秒；沒有攻擊時舉盾後放下', () => {
  const enemies: LevelData['enemies'] = [{ id: 'e', name: '敵人', health: 100, patrol: [[4, 3]] }];
  assert.throws(() => jumper(null, {}, enemies).shieldBlock(), /盾/);
  for (const attack of ['instant', 'lasting'] as const) {
    const base = jumper(null, {}, [{ ...enemies[0]!, attack }]);
    const world = new World(base.level, { shoes: null, shield: true });
    world.lookAt('right');
    assert.equal(world.shieldBlock(), true);
    assert.equal(world.hero.health, 100);
    const stagger = world.frames.find((f) => f.changed.some((e) => e.action === 'stagger'))!.tick;
    const blocked = world.frames.find((f) => f.changed.some((e) => e.note === '擋下'))!.tick;
    assert.deepEqual([stagger - blocked, world.tick - blocked], [1, 10]);
    assert.equal(blocked, 20);
    assert.equal(world.entity('e')!.action === 'opening', false);
  }
  const alone = new World(jumper(null).level, { shoes: null, shield: true });
  assert.equal(alone.shieldBlock(), false);
  assert.deepEqual([alone.tick, alone.hero.action], [30, 'idle']);
});

/** 敵人每個動作開始的時間（刻） */
function phases(world: World): [string, number][] {
  const list: [string, number][] = [];
  for (const f of world.frames) for (const e of f.changed) if (e.id === 'e' && e.action !== list.at(-1)?.[0]) list.push([e.action, f.tick]);
  return list;
}

test('敵人四種攻擊速度：預備、出招、休息的時間', () => {
  for (const [speed, prepare, rest] of [['normal', 20, 20], ['strong', 20, 10], ['boss', 10, 10], ['extreme', 10, 0]] as const) {
    const world = jumper(null, {}, [{ id: 'e', name: '敵人', health: 100, patrol: [[4, 3]], speed, damage: 1 }]);
    world.wait(6);
    const list = phases(world).slice(2); // 第一次預備從開場就開始，紀錄在第 1 刻
    const cycle = prepare + 10 + rest;
    const expected = [0, 1].flatMap((n) => [['attack', n * cycle + prepare], ...(rest ? [['idle', n * cycle + prepare + 10]] : []), ['prepare', (n + 1) * cycle]]);
    assert.deepEqual(list.slice(0, expected.length), expected, speed);
  }
});

test('蓄力重擊：兩次快攻後蓄力 2 回合，扣 50，休息 1.5 回合；舉盾與跳躍都能化解', () => {
  const boss: LevelData['enemies'] = [{ id: 'e', name: '敵人', health: 200, patrol: [[4, 3]], speed: 'boss', damage: 20, charge: { after: 2, damage: 50 } }];
  const world = jumper(null, {}, boss, 300);
  world.wait(8);
  assert.deepEqual(phases(world).slice(2), [
    ['attack', 10], ['idle', 20], ['prepare', 30], ['attack', 40], ['idle', 50],
    ['charge', 60], ['attack', 100], ['idle', 110], ['prepare', 140], ['attack', 150], ['idle', 160],
  ]);
  assert.equal(world.hero.health, 300 - 20 - 20 - 50 - 20);

  // 照預備動作舉盾：蓄力較久，第一次舉盾撲空，再舉一次才擋下
  const guard = new World(jumper(null, {}, boss).level, { shoes: null, shield: true });
  guard.wait(3);
  assert.equal(guard.entity('e')!.action, 'charge');
  assert.equal(guard.shieldBlock(), false);
  assert.equal(guard.shieldBlock(), true);
  assert.equal(guard.hero.health, 60);

  const jumping = jumper('special', {}, boss);
  jumping.wait(4);
  jumping.jumpHere();
  assert.deepEqual([jumping.hero.health, jumping.entity('e')!.action], [60, 'opening']);
  assert.deepEqual(replay(jumping.level, jumping.commands, jumping.gear).frames, jumping.frames);
});

test('三種打法各有用處：小怪適合拚血，強敵適合閃避，格擋慢但安全', () => {
  const styles: Style[] = ['拚血', '格擋', '閃避', '走開'];
  const small = Object.fromEntries(styles.map((s) => [s, fight('small', s)]));
  const strong = Object.fromEntries(styles.map((s) => [s, fight('strong', s)]));
  const lasting = Object.fromEntries(styles.map((s) => [s, fight('strong', s, 'lasting')]));
  assert.ok(small.拚血!.seconds < Math.min(small.格擋!.seconds, small.閃避!.seconds));
  assert.equal(strong.拚血!.hero, 0);
  assert.deepEqual([strong.格擋!.hero, strong.閃避!.hero, strong.格擋!.enemy, strong.閃避!.enemy], [100, 100, 0, 0]);
  assert.ok(strong.閃避!.seconds < strong.格擋!.seconds);
  assert.ok(strong.格擋!.seconds < strong.走開!.seconds);
  // 預備至少和攻擊一次一樣長，因此「預備就格擋，否則攻擊」一定來得及
  assert.deepEqual([lasting.格擋!.hero, lasting.格擋!.enemy], [100, 0]);
});

test('戰鬥演出：交手前鏡頭已開始拉近，結束後拉回；任一時刻的演出固定，也不影響模擬結果', () => {
  const world = new World(combat, { shoes: null, shield: true });
  world.move('right');
  world.move('right');
  while (world.entity('small')!.health > 0) world.attack('small');
  for (let i = 0; i < 4; i++) world.move('left');
  world.wait(1);
  const frames = JSON.stringify(world.frames);
  const timeline = new Timeline(world.frames, world.tick);
  assert.equal(timeline.lastTick, world.tick);
  const show = new BattleShow(timeline);
  const moments = Array.from({ length: timeline.lastTick + 1 }, (_, tick) => show.at(tick));
  const met = world.frames.find((f) => f.changed.some((e) => e.action === 'prepare'))!.tick;
  assert.equal(moments[0]!.camera.zoom, 1);
  assert.ok(moments[met]!.closeness > 0 && moments[met]!.closeness < 0.8);
  assert.ok(Math.max(...moments.map((m) => m.closeness)) > 0.95);
  assert.ok(moments.at(-1)!.closeness < 0.05);
  // 鏡頭平順，不會突然跳動
  for (let i = 1; i < moments.length; i++) assert.ok(Math.abs(moments[i]!.closeness - moments[i - 1]!.closeness) < 0.12);
  const kinds = new Set(moments.flatMap((m) => m.effects.map((e) => e.kind)));
  for (const kind of ['slash', 'hit'] as const) assert.ok(kinds.has(kind), kind);
  const again = new BattleShow(timeline);
  for (const time of [met + 3.4, met + 12.7]) assert.deepEqual(again.at(time), show.at(time));
  assert.equal(JSON.stringify(world.frames), frames);
});

test('音效時機：腳步、起跳落地、揮砍、破綻、格擋與倒下', () => {
  const list = (world: World) => soundCues(new Timeline(world.frames, world.tick));
  const names = (world: World) => list(world).map((c) => c.sound);
  const enemy: LevelData['enemies'][number] = { id: 'e', name: '敵人', health: 30, patrol: [[4, 3]] };

  const walker = jumper('normal');
  walker.move('left');
  walker.move('up');
  assert.deepEqual(names(walker), ['step', 'step', 'step', 'step']);

  const dodger = jumper('special', {}, [enemy]);
  dodger.lookAt('right');
  dodger.jumpHere();
  dodger.attack('e');
  dodger.attack('e');
  const heard = names(dodger);
  assert.deepEqual(['jump', 'land', 'warn', 'enemy_attack', 'miss', 'opening', 'defeat'].map((n) => heard.filter((h) => h === n).length), [1, 1, 1, 1, 1, 1, 1]);
  assert.equal(heard.filter((h) => h === 'swing').length, 2);
  // 第一劍打中破綻，第二劍時破綻已結束
  assert.deepEqual(heard.filter((h) => h.startsWith('slash')), ['slash_crit', 'slash_hit']);
  assert.ok(!heard.includes('hurt'));
  // 揮劍聲在打中之前
  assert.ok(heard.indexOf('swing') < heard.indexOf('slash_crit'));

  const blocker = new World(jumper(null, {}, [enemy]).level, { shoes: null, shield: true });
  blocker.shieldBlock();
  blocker.wait(0.5);
  blocker.attack('e');
  assert.deepEqual(names(blocker).filter((n) => ['shield_raise', 'block', 'stagger', 'voice_block'].includes(n)), ['shield_raise', 'block', 'stagger', 'voice_block']);
  assert.deepEqual(names(ambush(2, 3)).filter((n) => ['alert', 'warn', 'defeat'].includes(n)).at(0), 'alert');
  const standing = jumper(null, {}, [enemy]);
  standing.wait(1);
  assert.ok(names(standing).includes('hurt'));
});

const second: LevelData = JSON.parse(readFileSync(new URL('../levels/level-02.json', import.meta.url), 'utf8'));

/** 往下走兩格到轉角、等待、攻擊、往右走到出口 */
function ambush(turns: number, attacks: number): World {
  const world = new World(second);
  try {
    world.move('down');
    world.move('down');
    const enemy = world.findEnemy()!;
    if (turns > 0) world.wait(turns);
    for (let i = 0; i < attacks; i++) world.attack(enemy.id);
    for (let i = 0; i < 5; i++) world.move('right');
  } catch (e) {
    if (!(e instanceof WorldEndedError)) throw e;
  }
  assert.deepEqual(replay(second, world.commands).frames, world.frames);
  return world;
}

test('第二關：走到轉角攻擊一次就打倒史萊姆，沒有受傷，多寫的步數不影響過關', () => {
  const summary = (world: World) => [world.outcome, world.hero.health, world.entity('slime-1')!.health];
  const world = ambush(0, 1);
  assert.deepEqual(summary(world), ['won', 100, 0]);
  assert.deepEqual(cellsOf(world).slice(2, 5), ['2,3', '3,3', '4,3']); // 往前迎擊，停在格子正中央
  for (const n of [2, 3]) assert.deepEqual(summary(ambush(0, n)), ['won', 100, 0]);
  // 站著等太久會先被打中
  assert.deepEqual([ambush(2, 1), ambush(3, 1), ambush(6, 1)].map((w) => w.hero.health), [100, 90, 80]);
  // 不攻擊會被史萊姆擋住，走不到出口
  const rush = ambush(0, 0);
  assert.equal(rush.outcome, 'running');
  assert.ok(rush.hero.x < rush.entity('slime-1')!.x);
});

test('敵人的視線會被牆遮住；發現勇者後先愣住再追，追丟後回到原位', () => {
  const world = new World(second);
  world.move('down');
  world.wait(3);
  assert.equal(world.entity('slime-1')!.action, 'idle');
  assert.deepEqual([world.entity('slime-1')!.x, world.findEnemy()], [6, null]);

  world.move('down');
  assert.equal(world.entity('slime-1')!.action, 'alert');
  // 躲回轉角後面：史萊姆走到最後看見勇者的位置附近，看到勇者會繼續追
  world.move('up');
  world.move('up');
  world.wait(3);
  assert.equal(world.distance(world.entity('slime-1')!), 1);

  // 兩條路被牆隔開：勇者離開視線後，史萊姆找過一次就回原位
  const open: LevelData = {
    ...second, tiles: ['#########', '#.......#', '#.#####.#', '#.......#', '#########'], hero: { x: 1, y: 3, health: 100 },
    enemies: [{ ...second.enemies[0]!, patrol: [[6, 3]] }], goal: { x: 0, y: 0 },
  };
  const lost = new World(open);
  lost.wait(0.5);
  assert.ok(lost.frames.some((f) => f.changed.some((e) => e.action === 'alert')));
  for (const d of ['up', 'up', 'right', 'right', 'right'] as const) lost.move(d);
  lost.wait(8);
  const cells = lost.frames.flatMap((f) => f.changed).filter((e) => e.id === 'slime-1').map((e) => e.x);
  assert.ok(Math.min(...cells) <= 2, '有追出去');
  assert.deepEqual([lost.entity('slime-1')!.x, lost.entity('slime-1')!.y, lost.entity('slime-1')!.action], [6, 3, 'idle']);
});

test('撞到敵人或牆：花半回合、彈回原地並提示，程式繼續', () => {
  const world = new World({ ...second, enemies: [{ ...second.enemies[0]!, chase: false, patrol: [[2, 2]] }] });
  assert.equal(world.move('down'), false);
  assert.deepEqual([world.hero.x, world.hero.y, world.tick, says(world)], [2, 1, 10, ['前面有敵人']]);
  const show = new BattleShow(new Timeline(world.frames, world.tick));
  assert.ok(show.at(5).offsets.get('hero')!.y > 0.3);
  assert.equal(show.at(10).offsets.get('hero'), undefined);
  assert.ok(soundCues(new Timeline(world.frames, world.tick)).some((c) => c.sound === 'land'));
  world.attack('slime-1');
  assert.equal(world.move('down'), true);
});

test('帶刺的牆：每撞一次扣 10，可改寫；擋住視線、不能跳過，自動接近時會避開', () => {
  const tiles = ['#######', '#.!...#', '#.....#', '#######'];
  const make = (change: Partial<LevelData> = {}) => new World({ ...level, tiles, hero: { x: 1, y: 1, health: 100 }, goal: { x: 0, y: 0 }, enemies: [{ id: 'e', name: '敵人', health: 10, patrol: [[5, 1]] }], ...change }, { shoes: 'normal' });
  const world = make();
  assert.equal(world.findEnemy(), null);
  assert.equal(world.move('right'), false);
  world.move('right');
  assert.deepEqual([world.hero.x, world.hero.health, world.tick], [1, 80, 20]);
  assert.equal(says(world)[0], '好痛！牆上有刺');
  assert.throws(() => world.jumpForward(), /太高/);
  world.move('down');
  world.attack('e');
  assert.equal(world.hero.health, 80);
  const strong = make({ obstacles: { '!': { damage: 25 } } });
  strong.move('right');
  assert.equal(strong.hero.health, 75);
  assert.deepEqual(replay(strong.level, strong.commands, strong.gear).frames, strong.frames);
});

/** 長廊：敵人只能從右邊來，都擠到勇者右邊那一格 */
const crowd = (count: number, gear: Partial<Gear> = {}, foe: Partial<Foe> = {}) => new World({
  ...level, tiles: ['########', '#......#', '########'], hero: { x: 1, y: 1, health: 100 }, goal: { x: 0, y: 0 }, timeLimitSeconds: 200,
  enemies: Array.from({ length: count }, (_, i) => ({ id: `e${i}`, name: '敵人', health: 20, damage: 5, chase: true, patrol: [[3 + (i % 4), 1]] as Cell[], ...foe })),
}, { health: 1000, mana: 100, ...gear });
const inCell = (w: World, count: number) => Array.from({ length: count }, (_, i) => w.entity(`e${i}`)!).filter((e) => e.health > 0).map((e) => e.x).toSorted();

test('舉盾演出：被打中前已經抬好；連續舉盾不放下，最後在時間內放下', () => {
  const show = (world: World) => { const s = new BattleShow(new Timeline(world.frames, world.tick)); return Array.from({ length: world.tick + 1 }, (_, t) => s.at(t).guard); };
  const shield = { shoes: null, shield: true } as const;
  const alone = new World(jumper(null).level, shield);
  alone.shieldBlock();
  alone.shieldBlock();
  const guard = show(alone);
  assert.deepEqual(guard.slice(0, 7), [undefined, 0, 1, 1, 2, 2, 3]);
  assert.ok(guard.slice(6, 55).every((frame) => frame! >= 3), '兩次之間不放下');
  assert.deepEqual([alone.tick, ...guard.slice(-4)], [60, 2, 2, 1, 1]);
  // 不管敵人多早打到，那一刻都已經抬好
  for (let wait = 0; wait < 5; wait++) {
    const base = jumper(null, {}, [{ id: 'e', name: '敵人', health: 100, patrol: [[4, 3]], speed: 'boss' }]);
    const world = new World(base.level, shield);
    world.lookAt('right');
    if (wait) world.wait(wait * 0.5);
    world.shieldBlock();
    world.shieldBlock();
    const frames = show(world);
    for (const { tick, changed } of world.frames) if (changed.some((e) => e.kind === 'hero' && e.note === '擋下') && world.frames.find((f) => f.changed.some((e) => e.note === '擋下'))!.tick === tick) assert.ok(frames[tick]! >= 3, `等 ${wait * 0.5} 回合`);
  }
});

test('一格最多站 4 個敵人，第 5 個等在後面；同格時畫面錯開站位', () => {
  const world = crowd(6);
  world.wait(6);
  const cells = inCell(world, 6);
  assert.deepEqual(cells.slice(0, 4), [2, 2, 2, 2]);
  assert.ok(cells[4]! > 2);
  const moment = new BattleShow(new Timeline(world.frames, world.tick)).at(world.tick);
  assert.equal(new Set(world.level.enemies.map(({ id }) => { const e = world.entity(id)!, o = moment.offsets.get(id)!; return `${Math.round((e.x + o.x) * 10)},${Math.round((e.y + o.y) * 10)}`; })).size, 6);
  assert.ok(moment.sizes.get('e0')! < 0.8);
  // 逐一打倒，補位的也打得到
  for (let e = world.findEnemy(); e; e = world.findEnemy()) world.attack(e.id);
  assert.deepEqual(inCell(world, 6), []);
  assert.deepEqual(replay(world.level, world.commands, world.gear).frames, world.frames);
});

test('舉盾擋下同方向、同時來的攻擊；不同方向的只擋一邊', () => {
  const foes = (places: Cell[]) => arena({ shield: true, health: 100 }, {}, { hero: { x: 3, y: 2, health: 100 }, enemies: places.map((at, i) => ({ id: `e${i}`, name: '敵人', health: 20, damage: 10, patrol: [at] })) });
  const same = foes([[4, 2], [4, 2], [4, 2]]);
  assert.equal(same.shieldBlock(), true);
  assert.equal(same.hero.health, 100);
  const around = foes([[4, 2], [2, 2]]);
  around.shieldBlock();
  assert.equal(around.hero.health, 90);
});

test('指定座標的魔法打中整格的敵人，指定敵人只打那一個', () => {
  const hit = (skill: 'fireball' | 'freeze' | 'lightning', aim: string | Cell) => {
    const world = arena({ skills: [skill], mana: 100 }, {}, { enemies: [0, 1, 2, 3].map((i) => ({ id: `e${i}`, name: '敵人', health: 100, patrol: [[i === 3 ? 5 : 4, 2]] as Cell[] })) });
    world.castSkill(skill, aim);
    return [0, 1, 2, 3].map((i) => 100 - world.entity(`e${i}`)!.health);
  };
  assert.deepEqual(hit('fireball', [4, 2]), [20, 20, 20, 0]);
  assert.deepEqual(hit('fireball', [6, 2]), [20, 20, 20, 0], '路上先碰到有敵人的格子就爆開');
  assert.deepEqual(hit('fireball', 'e1'), [0, 20, 0, 0]);
  assert.deepEqual(hit('freeze', [4, 2]), [10, 10, 10, 0]);
  assert.deepEqual(hit('freeze', 'e2'), [0, 0, 10, 0]);
  assert.deepEqual(hit('lightning', [5, 2]), [0, 0, 0, 80]);
});

const mapNodes: MapNodeData[] = JSON.parse(readFileSync(new URL('../map/world-map.json', import.meta.url), 'utf8')).nodes;

test('第三關：硬闖剩 50 點生命過關；全部用跳的不受傷；沒有跳躍鞋過不去', () => {
  const third: LevelData = JSON.parse(readFileSync(new URL('../levels/level-03.json', import.meta.url), 'utf8'));
  const finish = (shoes: Shoes | null, program: (w: World) => void) => {
    const world = new World(third, { shoes, shield: false });
    try { program(world); } catch (e) { if (!(e instanceof WorldEndedError)) throw e; }
    return [world.outcome, world.hero.health];
  };
  const walk = (w: World, direction: 'right' | 'left' | 'down', steps: number) => { for (let i = 0; i < steps; i++) w.move(direction); };
  assert.deepEqual(finish('normal', (w) => {
    walk(w, 'right', 6); walk(w, 'down', 1); w.lookAt('right'); w.jumpForward();
    walk(w, 'down', 2); walk(w, 'left', 5); w.jumpForward(); walk(w, 'left', 1);
  }), ['won', 50]);
  assert.deepEqual(finish('normal', (w) => {
    walk(w, 'right', 1); w.jumpForward(); w.jumpForward(); w.jumpForward();
    walk(w, 'down', 2); walk(w, 'left', 3); w.jumpForward(); walk(w, 'left', 2);
  }), ['won', 100]);
  assert.deepEqual(finish('upgraded', (w) => {
    walk(w, 'right', 1); w.jumpPosition(4, 2); w.jumpPosition(6, 2); w.jumpPosition(8, 2);
    walk(w, 'down', 2); walk(w, 'left', 3); w.jumpPosition(3, 4); walk(w, 'left', 2);
  }), ['won', 100]);
  assert.deepEqual(finish(null, (w) => { walk(w, 'right', 20); walk(w, 'down', 3); }), ['running', 70]);
});

test('世界地圖資料：道路都連得到，levelId 都有關卡檔', () => {
  const ids = readdirSync(new URL('../levels', import.meta.url))
    .map((f) => (JSON.parse(readFileSync(new URL(`../levels/${f}`, import.meta.url), 'utf8')) as LevelData).id);
  const route = new WorldRoute(mapNodes);
  for (const n of route.nodes) if (n.levelId) assert.ok(ids.includes(n.levelId), `${n.name} 找不到關卡 ${n.levelId}`);
  const fork = new WorldRoute([{ id: 'a', name: '甲', x: 0, next: ['b', 'c'] }, { id: 'b', name: '乙', x: 0, next: [] }, { id: 'c', name: '丙', x: 0, next: [] }]);
  assert.deepEqual(fork.find(fork.node('b'), fork.node('c')).map((n) => n.id), ['b', 'a', 'c']);
  for (let i = 2; i <= 8; i++) {
    const node = route.ofLevel(`v1-0${i}`)!;
    assert.equal(node.opensAfter, route.previous(node)!.levelId);
  }
  const place = route.node('village');
  assert.deepEqual([place.order, route.previous(place)!.levelId, place.opensAfter], [0, 'v1-08', 'v1-08'], '村莊不編號，過第 8 關才開放');
  const camp = route.node('camp');
  assert.deepEqual([route.previous(camp)!.levelId, route.titleOf(camp), route.titleOf(route.node('castle-gate'))], ['v1-11a', '第十一關 C', '第十二關 A'], '11C 是支線，後面的編號照舊');
  assert.throws(() => new WorldRoute([{ id: 'a', name: '甲', x: 0, next: ['b'] }]), /不存在的節點/);
  assert.throws(() => new WorldRoute([{ id: 'a', name: '甲', x: 0, next: ['b'] }, { id: 'b', name: '乙', x: 0, next: ['a'] }]), /繞成圈/);
});

test('在兩關之間插入關卡：只改資料，後面的位置與編號自動順延，關卡代號不變', () => {
  const before = new WorldRoute(mapNodes);
  const inserted = new WorldRoute([
    ...mapNodes.map((n) => (n.id === 'meadow' ? { ...n, next: ['practice-a'] } : n)),
    { id: 'practice-a', name: '練習一', x: 200, next: ['practice-b'], levelId: 'practice-a' },
    { id: 'practice-b', name: '練習二', x: -100, next: ['crossroad'], levelId: 'practice-b' },
  ]);
  assert.deepEqual(inserted.nodes.slice(0, 5).map((n) => [n.order, n.id, n.row]), [
    [1, 'meadow', 0], [2, 'practice-a', 1], [3, 'practice-b', 2], [4, 'crossroad', 3], [5, 'thorn-wall', 4],
  ]);
  assert.equal(before.ofLevel('v1-02')!.id, inserted.ofLevel('v1-02')!.id);
  assert.deepEqual([1, 4, 10, 12, 20, 25].map(levelTitle), ['第一關', '第四關', '第十關', '第十二關', '第二十關', '第二十五關']);
});

// ── 裝備 ──

type Foe = LevelData['enemies'][number];
const arena = (gear: Partial<Gear>, foe: Partial<Foe> = {}, change: Partial<LevelData> = {}) => new World({
  ...level, tiles: ['############', '#..........#', '#..........#', '#..........#', '############'], hero: { x: 1, y: 2, health: 100 }, goal: { x: 0, y: 0 }, timeLimitSeconds: 200,
  enemies: [{ id: 'foe', name: '敵人', health: 100, patrol: [[5, 2]], ...foe }], ...change,
}, gear);
const foeOf = (w: World) => w.entity('foe')!;

test('傷害＝攻擊減防禦，最少 1；重擊為固定傷害，不扣防禦', () => {
  for (const [attack, defense, damage] of [[10, 0, 10], [10, 4, 6], [5, 9, 1]] as const) {
    const world = arena({ attack }, { defense });
    world.attack('foe');
    assert.equal(100 - foeOf(world).health, damage);
  }
  const wounded = (gear: Partial<Gear>, foe: Partial<Foe>, turns: number) => { const w = arena(gear, { patrol: [[2, 2]], damage: 20, ...foe }); w.wait(turns); return 100 - w.hero.health; };
  assert.equal(wounded({ defense: 6 }, {}, 1.5), 14);
  assert.equal(wounded({ defense: 30 }, {}, 1.5), 1);
  assert.equal(wounded({ defense: 30 }, { charge: { after: 0, damage: 50 } }, 2.5), 50);
});

test('射箭：花 1 回合，站在原地，箭飛到才扣血；太遠或沒有弓箭時提示', () => {
  const world = arena({ arrow: { damage: 12, range: 6 } }, { defense: 2 });
  assert.equal(world.shootArrow('foe'), true);
  assert.deepEqual([world.tick, world.hero.x, foeOf(world).health], [20, 1, 90]);
  const hitTick = world.frames.find((f) => f.changed.some((e) => e.id === 'foe' && e.health < 100))!.tick;
  assert.equal(hitTick, 12); // 第 10 刻放箭，4 格飛 2 刻
  assert.throws(() => arena({}).shootArrow('foe'), /弓和箭/);
  const far = { patrol: [[9, 2]] as [number, number][] };
  assert.throws(() => arena({ arrow: { damage: 12, range: 6 } }, far).shootArrow('foe'), /看不到/);
  assert.throws(() => arena({ arrow: { damage: 12, range: 6 }, sight: 12 }, far).shootArrow('foe'), /太遠/);
  assert.equal(arena({ arrow: { damage: 12, range: 9 } }, far).shootArrow('foe'), true, '長弓看得到也射得到 9 格');
});

test('冰凍：扣 10 並停住 2 回合，冷卻 2 回合；冷卻中或魔力不夠時花半回合', () => {
  const world = arena({ skills: ['freeze'], mana: 50 }, { chase: true, patrol: [[6, 2]], damage: 20 });
  assert.equal(world.castSkill('freeze', 'foe'), true);
  assert.deepEqual([world.tick, world.hero.mana, foeOf(world).health, foeOf(world).action, world.countDown('freeze'), world.canCast('freeze')], [20, 30, 90, 'frozen', 2, false]);
  const { x } = foeOf(world);
  assert.equal(world.castSkill('freeze', 'foe'), false);
  assert.deepEqual([world.tick, world.hero.mana], [30, 30]);
  world.wait(1.5);
  assert.equal(world.canCast('freeze'), true);
  assert.equal(foeOf(world).x, x, '凍住時不移動');
  world.wait(1);
  assert.ok(foeOf(world).x < x, '解凍後繼續追');
  assert.throws(() => world.castSkill('lightning', 'foe'), /閃電卷軸/);
  assert.throws(() => world.castSkill('fly'), /沒有「fly」/);
  assert.throws(() => world.castSkill('freeze'), /一個敵人/);
  const poor = arena({ skills: ['freeze'], mana: 19 });
  assert.equal(poor.castSkill('freeze', 'foe'), false);
  assert.deepEqual([poor.tick, poor.hero.mana, foeOf(poor).health], [10, 19, 100]);
  assert.deepEqual(replay(world.level, world.commands, world.gear).frames, world.frames);
});

test('冰凍能打斷預備中的攻擊；施法中受傷則中斷，不扣魔力', () => {
  const beside = { patrol: [[2, 2]] as [number, number][], damage: 20 };
  const quick = arena({ skills: ['freeze'] }, beside);
  // 敵人預備 1 回合，與施法同時完成，仍以敵人被凍住為準
  assert.equal(quick.castSkill('freeze', 'foe'), true);
  quick.wait(2);
  assert.equal(quick.hero.health, 100);
  const slow = arena({ skills: ['lightning'], mana: 60 }, beside);
  assert.equal(slow.castSkill('lightning', 'foe'), false);
  assert.deepEqual([slow.hero.health, slow.hero.mana, foeOf(slow).health, slow.tick % 10, slow.canCast('lightning')], [80, 60, 100, 0, true]);
});

test('閃電可指定座標；護盾等於格擋；傳送不能超過 5 格或到不能站的地方', () => {
  const bolt = arena({ skills: ['lightning'], mana: 60 });
  assert.equal(bolt.castSkill('lightning', [5, 2]), true);
  assert.deepEqual([foeOf(bolt).health, bolt.tick], [20, 30]);
  const barrier = arena({ skills: ['shield'] }, { patrol: [[2, 2]], damage: 20 });
  assert.equal(barrier.castSkill('shield'), true);
  assert.deepEqual([barrier.hero.health, barrier.hero.mana, barrier.countDown('shield')], [100, 15, 1]);
  const mage = arena({ skills: ['teleport'], mana: 50 });
  for (const cell of [[7, 2], [5, 2], [1, 2], [1, 0]] as Cell[]) assert.throws(() => mage.castSkill('teleport', cell), CommandError);
  assert.equal(mage.tick, 0);
  assert.equal(mage.castSkill('teleport', [4, 1]), true);
  assert.deepEqual([mage.hero.x, mage.hero.y, mage.hero.mana, mage.tick, mage.countDown('teleport')], [4, 1, 0, 60, 5]);
});

test('飛翔鞋每跳一次消耗 5 點魔力，不夠時留在原地', () => {
  const world = arena({ shoes: 'upgraded', mana: 7 }, { patrol: [[9, 3]] });
  world.jumpPosition(2, 1);
  world.jumpPosition(3, 1);
  assert.deepEqual([world.hero.x, world.hero.mana, world.tick], [2, 2, 30]);
});

test('隱藏的陷阱：找到前不避開；眼鏡範圍內與探知都找得到；踩到也會現形', () => {
  const change = { hiddenTraps: [[3, 2], [10, 1]] as Cell[] };
  const reveals = (w: World) => w.frames.flatMap((f) => f.events ?? []).filter((e) => e.kind === 'reveal').map((e) => e.to);
  const near = arena({}, {}, change);
  assert.deepEqual(near.findTraps(), [[3, 2]]);
  assert.equal(near.tick, 0);
  assert.deepEqual(arena({ sight: 12 }, {}, change).findTraps(), [[3, 2], [10, 1]]);
  const detect = arena({ skills: ['detect'] }, {}, change);
  detect.castSkill('detect');
  assert.deepEqual(reveals(detect), [[3, 2], [10, 1]]);
  const blind = arena({}, {}, change);
  blind.attack('foe'); // 自動接近時踩到還沒找到的陷阱
  assert.deepEqual([blind.hero.health, reveals(blind)], [80, [[3, 2]]]);
  const timeline = new Timeline(blind.frames);
  assert.deepEqual([timeline.groundAt(0).revealed, timeline.groundAt(blind.tick).revealed], [[], [[3, 2]]]);
});

test('迷霧：只看得到 2 格，照明後看得到照亮的地方；敵人不受影響', () => {
  const foggy = { fog: true };
  const world = arena({ skills: ['light'] }, {}, foggy);
  assert.equal(world.findEnemy(), null);
  world.castSkill('light');
  assert.equal(world.findEnemy()!.id, 'foe');
  const hunted = arena({}, { chase: true }, foggy);
  hunted.wait(1);
  assert.equal(foeOf(hunted).action, 'walk');
});

test('職業與裝備：加總數值、換職業時卸下不能用的裝備、盜賊可拿兩把匕首', () => {
  const loadout = Loadout.trial();
  assert.deepEqual([...JOBS.map((j) => j.defense), new Loadout().gear.health, new Loadout().gear.defense], [0, 0, 0, 0, 0, 0, 100, 0], '沒有基本防禦；只穿布衣時生命 100');
  assert.deepEqual(loadout.gear, { health: 100, mana: 20, attack: 10, defense: 1, arrow: null, sight: 6, shoes: 'normal', shield: true, skills: [], trapSense: false, keys: 3, potions: { health: 2, mana: 2 }, bomber: false, spellbook: false });
  assert.ok(!loadout.usable.includes('staff_wood'));
  loadout.setJob('archer');
  assert.deepEqual([loadout.worn.main, loadout.worn.off, loadout.worn.body], [undefined, undefined, 'body_cloth']);
  loadout.wear('bow_long');
  assert.equal(loadout.gear.arrow, null, '只有弓不能射擊');
  loadout.wear('arrow_iron');
  loadout.wear('ring_power');
  loadout.wear('glasses_polarized');
  assert.deepEqual([loadout.gear.arrow, loadout.gear.attack, loadout.gear.sight], [{ damage: 18, range: 9 }, 13, 12]);
  loadout.setJob('thief');
  assert.equal(loadout.wear('dagger'), 'main');
  assert.equal(loadout.wear('dagger_silver'), 'off');
  assert.equal(loadout.gear.attack, 5 + 6 + 11 + 3);
  loadout.setJob('mage');
  assert.deepEqual([loadout.worn.main, loadout.worn.off], ['dagger', undefined], '只有盜賊能拿兩把');
  loadout.wear('staff_wood', 'main');
  loadout.wear('scroll_freeze');
  assert.deepEqual([loadout.gear.skills, loadout.gear.mana], [['freeze', 'fireball'], 85]);
  assert.ok(loadout.has('compare'));
  loadout.wear('staff_silver', 'main');
  assert.ok(loadout.has('compare') && loadout.gear.mana === 100);
  const count = Object.values(loadout.worn).length;
  loadout.setJob('hero');
  assert.equal(new Set(Object.values(loadout.worn)).size, Object.values(loadout.worn).length);
  assert.ok(count > 0);
});

test('常用指令的分配：首飾、戒指各自對應，帽子不教指令，只影響要不要列出', () => {
  const six = ['findNearest', 'lookAt', 'sayWords', 'findItem', 'countKeys', 'distanceTo'] as const;
  const teaches = (part: (name: string, slot: string) => boolean) => Object.values(ITEMS).filter((i) => part(i.id, i.part)).map((i) => six.filter((g) => i.grants?.includes(g)).join());
  assert.deepEqual(teaches((id) => id.startsWith('amulet_')), Array(5).fill('findNearest,lookAt,sayWords'));
  assert.deepEqual(teaches((id) => id.startsWith('ring_')), Array(4).fill('findItem,countKeys'));
  assert.deepEqual(teaches((_, part) => part === '頭部'), Array(7).fill(''));
  assert.ok(teaches((id, part) => part !== '頭部' && !/^(amulet|ring)_/.test(id)).every((list) => list === ''));
  assert.ok(Object.values(ITEMS).every((i) => !i.grants?.includes('distanceTo')), '測距沒有關卡用到，不再由裝備列出');
  assert.ok(six.every((g) => !GRANTS[g].limited && !Loadout.trial().has(g)), '起始裝備不變，都還沒有列出');
});

test('裝備資料：圖檔都存在，每個職業都有武器', () => {
  const files = new Set(readdirSync(new URL('../../assets', import.meta.url), { recursive: true }).map((f) => String(f).split(/[\\/]/).pop()));
  for (const { icon, held, name } of Object.values(ITEMS)) {
    assert.ok(files.has(icon), `${name}：${icon}`);
    const drawn = held && (JSON.parse(readFileSync(new URL('../../assets/equipment/equipment.json', import.meta.url), 'utf8')) as { items: Record<string, { images: Record<string, string> }> }).items[held];
    assert.ok(held === undefined || (drawn && Object.values(drawn.images).every((image) => files.has(image))), `${name} 的手持圖`);
  }
  for (const { id } of JOBS) assert.ok(Object.values(ITEMS).some((i) => i.part === '主手' && i.jobs.includes(id)), id);
});

// ── 職業技能 ──

test('戰吼：5 回合內近戰攻擊加一半，小數捨去；施法不會被打斷', () => {
  const world = arena({ skills: ['warcry'], attack: 15, mana: 10 }, { patrol: [[2, 2]] });
  assert.equal(world.castSkill('warcry'), true);
  assert.deepEqual([world.tick, world.hero.mana, world.hero.boosted], [10, 5, true]);
  world.attack('foe');
  assert.equal(foeOf(world).health, 78);
  world.wait(4.5);
  assert.equal(world.hero.boosted, false);
  world.attack('foe');
  assert.equal(foeOf(world).health, 63);
  const hit = arena({ skills: ['warcry'] }, { patrol: [[2, 2]] });
  hit.wait(0.5); // 敵人在第 20 刻出招，正好落在施法時
  assert.equal(hit.castSkill('warcry'), true);
  assert.equal(hit.hero.boosted, true);
});

test('火球：打中路上第一個敵人，牆會擋住，可指定座標；打的是丟出時的位置', () => {
  const mage = { skills: ['fireball'] as Gear['skills'], mana: 100 };
  const world = arena(mage);
  assert.equal(world.castSkill('fireball', 'foe'), true);
  assert.deepEqual([world.tick, world.hero.mana, foeOf(world).health, world.countDown('fireball')], [20, 90, 80, 1]);
  const far = { id: 'far', name: '後面的敵人', health: 100, patrol: [[6, 2]] as Cell[] };
  const near = { id: 'foe', name: '前面的敵人', health: 100, patrol: [[4, 2]] as Cell[] };
  const blocked = arena(mage, {}, { enemies: [far, near] });
  blocked.castSkill('fireball', 'far');
  assert.deepEqual([foeOf(blocked).health, blocked.entity('far')!.health], [80, 100]);
  const empty = arena(mage);
  assert.equal(empty.castSkill('fireball', [3, 1]), true);
  assert.deepEqual([foeOf(empty).health, empty.hero.mana], [100, 90]);
  const walled = arena(mage, {}, { tiles: ['############', '#..........#', '#..#.......#', '#..........#', '############'] });
  walled.castSkill('fireball', [5, 2]);
  assert.equal(foeOf(walled).health, 100);
  assert.throws(() => arena({}).castSkill('fireball', 'foe'), /只有魔法師/);
  assert.throws(() => arena({}).castSkill('bless'), /不用施放/);
  // 追過來的敵人在火球飛行時仍在移動，還是打得中
  const chased = arena(mage, { chase: true, patrol: [[7, 2]] });
  chased.castSkill('fireball', 'foe');
  assert.equal(foeOf(chased).health, 80);
  assert.deepEqual(replay(chased.level, chased.commands, chased.gear).frames, chased.frames);
});

test('設置：陷阱放在腳下，勇者自己踩沒事，敵人踩到扣 20 一次', () => {
  const own = arena({ skills: ['trap'] });
  assert.equal(own.castSkill('trap'), true);
  own.move('right'); own.move('left');
  assert.equal(own.hero.health, 100);
  const chased = (health: number) => {
    const world = arena({ skills: ['trap'] }, { chase: true, patrol: [[9, 2]], health }, { hero: { x: 3, y: 2, health: 100 } });
    world.castSkill('trap');
    world.move('left'); world.move('left');
    world.wait(4);
    return world;
  };
  const world = chased(30);
  assert.equal(foeOf(world).health, 10);
  const timeline = new Timeline(world.frames, world.tick);
  assert.deepEqual([timeline.groundAt(45).placed, timeline.groundAt(world.tick).placed], [[[3, 2]], []]);
  const weak = foeOf(chased(20));
  assert.deepEqual([weak.health, weak.action, weak.x], [0, 'dead', 3]);
});

test('解除：盜賊一開始就看得見隱藏的陷阱，解除面前的一格；面前沒有陷阱時提示', () => {
  const change = { hiddenTraps: [[2, 2]] as Cell[] };
  const thief = arena({ skills: ['disarm'], trapSense: true }, {}, change);
  assert.deepEqual(new Timeline(thief.frames).groundAt(0).revealed, [[2, 2]]);
  assert.equal(thief.castSkill('disarm'), true);
  assert.deepEqual([thief.tick, thief.hero.mana], [40, 10]);
  thief.move('right');
  assert.equal(thief.hero.health, 100);
  assert.equal(thief.castSkill('disarm'), false);
  assert.equal(thief.hero.mana, 10);
  const again = arena({}, {}, { ...change, knownTraps: [[2, 2]] });
  assert.deepEqual(new Timeline(again.frames).groundAt(0).revealed, [[2, 2]], '踩過的陷阱重新執行時會標示');
});

test('恢復：加 50，不超過上限', () => {
  const monk = arena({ skills: ['heal'], health: 90, mana: 50 }, {}, { hiddenTraps: [[2, 2]], obstacles: { '^': { damage: 70 } } });
  monk.move('right');
  assert.equal(monk.hero.health, 20);
  monk.castSkill('heal');
  assert.equal(monk.hero.health, 70);
  monk.wait(3);
  monk.castSkill('heal');
  assert.deepEqual([monk.hero.health, monk.hero.mana], [90, 30]);
});

test('觀察：戴眼鏡才能用，花半回合、不耗魔力，之後列出敵人的資料', () => {
  const world = arena({ skills: ['inspect'], sight: 12 }, { patrol: [[9, 2]], damage: 20, defense: 3 });
  assert.equal(foeOf(world).inspected, undefined);
  assert.equal(world.castSkill('inspect', 'foe'), true);
  const { inspected, attack, defense } = foeOf(world);
  assert.deepEqual([world.tick, world.hero.mana, inspected, attack, defense], [10, 20, true, 20, 3]);
  assert.throws(() => arena({}).castSkill('inspect', 'foe'), /眼鏡/);
});

test('戰吼期間，角色資料的攻擊跟著變', () => {
  const world = arena({ skills: ['warcry'], attack: 15 });
  world.castSkill('warcry');
  assert.equal(world.hero.attack, 22);
  world.wait(6);
  assert.equal(world.hero.attack, 15);
});

// ── 寶箱與存檔 ──

const chests = [{ id: 'a', x: 4, y: 1 }, { id: 'b', x: 8, y: 3, gold: 30 }];

test('寶箱：找最近的，在旁邊才能用一把鑰匙打開；沒有鑰匙或已經打開時提示', () => {
  const world = arena({ keys: 1, sight: 12 }, { patrol: [[10, 1]] }, { chests });
  assert.equal(world.findItem()!.id, 'a');
  assert.throws(() => world.openChest('a'), /離寶箱還有 4 格.*chest\.x/);
  world.move('right');
  world.move('right');
  assert.throws(() => world.openChest('a'), /離寶箱還有 2 格/, '斜角不算旁邊');
  assert.deepEqual([world.hero.keys, world.tick, world.commands.length], [1, 20, 2], '太遠時不扣鑰匙、不花時間');
  world.move('up');
  assert.equal(world.openChest('a'), true);
  assert.equal(world.tick, 50, '打開花 1 回合');
  assert.deepEqual([world.hero.keys, world.hero.facing, world.opened], [0, 'right', [{ id: 'a', usedKey: true }]]);
  const { tick } = world;
  assert.equal(world.openChest('a'), false);
  assert.equal(world.findItem()!.id, 'b');
  assert.equal(world.openChest('b'), false);
  assert.equal(world.tick, tick + 20);
  assert.equal(world.move('up'), false, '打開的寶箱仍然擋路');
  const again = new Timeline(world.frames, world.tick).groundAt(world.tick);
  assert.deepEqual(again.opened, [[4, 1]]);
  assert.deepEqual(replay(world.level, world.commands, world.gear).frames, world.frames);
  assert.equal(arena({ keys: 1 }, {}, { chests, openedChests: ['a'] }).openChest('a'), false);
});

test('盜賊解除：不用鑰匙打開寶箱，可以指定寶箱或面向寶箱；其他職業不會', () => {
  const thief = { skills: ['disarm' as const], mana: 30 };
  const world = arena(thief, { patrol: [[10, 1]] }, { chests });
  assert.throws(() => world.castSkill('disarm', 'a'), /離寶箱還有 4 格/);
  assert.deepEqual([world.tick, world.hero.mana, world.commands.length], [0, 30, 0], '太遠時不耗魔力、不花時間');
  for (const way of ['right', 'right', 'up'] as const) world.move(way);
  assert.equal(world.castSkill('disarm', 'a'), true);
  assert.equal(world.hero.facing, 'right', '自動面向寶箱');
  assert.deepEqual([world.opened, world.hero.mana], [[{ id: 'a', usedKey: false }], 20]);
  const facing = arena(thief, { patrol: [[10, 1]] }, { chests: [{ id: 'c', x: 2, y: 2 }] });
  assert.equal(facing.castSkill('disarm'), true);
  assert.equal(facing.opened[0]!.id, 'c');
  assert.throws(() => arena({}, {}, { chests }).castSkill('disarm', 'a'), /只有盜賊/);
});

test('寶箱結算：重看或重玩不會重複得到；鑰匙過關才扣', () => {
  const loadout = Loadout.trial();
  const opened = new Set<string>();
  const data = { ...level, chests };
  const results = [{ id: 'a', usedKey: true }, { id: 'b', usedKey: false }];
  assert.equal(settleChests(data, results, loadout, opened, 100), 130);
  assert.equal(settleChests(data, results, loadout, opened, 100), 0);
  assert.deepEqual([loadout.gold, loadout.keys, [...opened]], [130, 2, [`${level.id}/a`, `${level.id}/b`]]);
});

test('參數總表：職業、價格與新裝備；帽子的射程只加在弓箭上，視野另外加', () => {
  const loadout = Loadout.trial();
  loadout.setJob('archer');
  assert.deepEqual([loadout.jobInfo.mana, loadout.jobInfo.defense, loadout.jobInfo.stage], [25, 0, '初期']);
  assert.ok(JOBS.every((j) => j.stage && j.text));
  assert.equal(ITEMS.body_magic!.price, 750);
  for (const [hat, bonus, price] of [['head_flat', 1, 150], ['head_feather', 2, 300]] as const) {
    assert.deepEqual([ITEMS[hat]!.price, ITEMS[hat]!.jobs], [price, ['archer', 'thief']]);
    const shooter = Loadout.trial();
    shooter.setJob('archer');
    shooter.wear(hat);
    assert.deepEqual([shooter.gear.arrow, shooter.gear.sight, shooter.gear.health], [null, 6 + bonus, 90], '沒拿弓就沒有射程');
    shooter.wear('bow_short');
    assert.equal(shooter.gear.arrow, null);
    shooter.wear('arrow_wood');
    assert.deepEqual([shooter.gear.arrow, shooter.has('distanceTo')], [{ damage: 10, range: 6 + bonus }, false]);
    const at = (x: number) => arena(shooter.gear, { patrol: [[x, 2]] });
    assert.equal(at(1 + 6 + bonus).shootArrow('foe'), true);
    assert.throws(() => at(2 + 6 + bonus).shootArrow('foe'), /看不到/);
  }
  loadout.wear('body_feather');
  assert.deepEqual([loadout.gear.health, loadout.gear.mana, loadout.gear.defense], [90, 35, 1]);
  const adventurer = Loadout.trial();
  const before = adventurer.gear;
  adventurer.wear('amulet_adventurer');
  assert.deepEqual(adventurer.gear, before, '沒有數值加成');
  assert.ok(adventurer.has('findNearest') && adventurer.has('lookAt') && adventurer.has('sayWords'));
});

test('拒絕舊存檔（第 1 版）的裝備與金幣', () => {
  const text = JSON.stringify({ game: 'python-adventure', version: 1, cleared: [], codes: {}, job: 'archer', worn: { main: 'sword_iron', off: 'shield_iron', head: 'nothing', shoes: 'shoes_special', gloves: 'gloves_timer' }, gold: 50, keys: 3, opened: [] });
  assert.throws(()=>parseSave(text,[level]),/舊版遊戲/);
});

test('擁有制：從布衣開始，過關才得到裝備；第一次過關才給，重新開始就收回', () => {
  const first = { ...level, id: 'one', reward: { items: ['amulet_adventurer', 'sword_wood'] } };
  const second = { ...level, id: 'two', reward: { gold: 35, items: ['shoes_normal'] } };
  const loadout = new Loadout();
  assert.deepEqual([loadout.worn, loadout.usable, loadout.gold, loadout.keys], [{ body: 'body_cloth' }, [], 0, 0]);
  const cleared = new Set<string>();
  assert.deepEqual(settleReward(first, cleared, loadout, 20), { first: true, paid: true, gold: 20, items: ['amulet_adventurer', 'sword_wood'], worn: ['amulet_adventurer', 'sword_wood'] });
  assert.equal(settleReward(first, cleared, loadout, 20).first, false);
  assert.deepEqual([loadout.gold, loadout.usable, loadout.worn.main], [20, [], 'sword_wood'], '欄位空著，直接裝備上');
  loadout.gain('shoes_special');
  loadout.wear('shoes_special');
  assert.deepEqual(settleReward(second, cleared, loadout, 20).worn, [], '欄位有裝備時只放進背包');
  assert.deepEqual([loadout.gold, loadout.usable], [55, ['shoes_normal']]);

  const levels = [first, second];
  const other = new Loadout();
  const load = (cleared: string[]) => other.restore(parseSave(serialize(saveOf(loadout, { cleared })), levels), earnedItems(levels, cleared));
  load([...cleared]);
  assert.deepEqual([other.saved, other.usable], [loadout.saved, ['shoes_normal']]);
  load(['two']);
  assert.deepEqual([other.worn, other.usable], [{ body: 'body_cloth', shoes: 'shoes_special' }, ['shoes_normal']], '沒過第一關，身上的木劍要移除');
  other.restore();
  assert.deepEqual([other.worn, other.usable, other.gold], [{ body: 'body_cloth' }, [], 0]);
});

test('測試場的試用配置有全部道具，和玩家自己的互不影響', () => {
  const loadout = new Loadout();
  loadout.trial = true;
  assert.equal(new Set([...loadout.usable, ...Object.values(loadout.worn)]).size, Object.values(ITEMS).filter((i) => i.jobs.includes('hero')).length);
  assert.ok(loadout.opensChests);
  loadout.keys = 0;
  assert.ok(!loadout.opensChests, '沒有鑰匙時不列出開寶箱');
  loadout.setJob('thief');
  assert.ok(loadout.opensChests, '盜賊不用鑰匙，照樣列出');
  loadout.keys = 3;
  loadout.setJob('mage');
  loadout.wear('staff_wood');
  settleChests({ ...level, chests }, [{ id: 'a', usedKey: true }], loadout, new Set(), 100);
  assert.deepEqual([loadout.gold, loadout.keys], [100, 2]);
  loadout.trial = false;
  assert.deepEqual([loadout.job, loadout.worn, loadout.gold, loadout.keys], ['hero', { body: 'body_cloth' }, 0, 0]);
  assert.deepEqual(loadout.saved, { ...new Loadout().saved });
});

// ── 正式課程：驗收數字見 docs/關卡規格_第1至8關.md ──

const course = (id: string): LevelData => priced(JSON.parse(readFileSync(new URL(`../levels/${id}.json`, import.meta.url), 'utf8')) as LevelFile);
type Way = 'left' | 'right' | 'up' | 'down';
/** 依序走「方向＋格數」；過關後停下 */
function walkThrough(data: LevelData, gear: Partial<Gear>, ...steps: [Way, number][]): World {
  const world = new World(data, gear);
  try { for (const [way, count] of steps) for (let n = 0; n < count; n++) world.move(way); } catch (e) { if (!(e instanceof WorldEndedError)) throw e; }
  return world;
}

test('第 1～5 關：從新存檔依序過關，拿到規格寫的金幣與木劍', () => {
  const loadout = new Loadout();
  const cleared = new Set<string>();
  const picked = new Set<string>();
  const go = (id: string, coins: number, ...steps: [Way, number][]) => {
    const data = course(id);
    const world = walkThrough(data, loadout.gear, ...steps);
    assert.equal(world.outcome, 'won', id);
    settleReward(data, cleared, loadout, CLEAR_GOLD);
    assert.equal(settleCoins(data, world.picked, loadout, picked), coins, `${id} 撿到的金幣`);
    return world;
  };
  go('v1-01', 20, ['right', 2]);
  go('v1-02', 20, ['right', 2], ['up', 2], ['right', 1]);
  assert.equal(go('v1-02', 40, ['right', 3], ['left', 1], ['down', 2], ['right', 1], ['left', 1], ['up', 4], ['right', 1]).commands.length, 13);
  assert.equal(go('v1-03', 48, ['left', 2], ['down', 2], ['right', 2], ['down', 1], ['up', 1], ['right', 2], ['up', 2], ['right', 1]).hero.health, 100);
  assert.equal(go('v1-03', 0, ['right', 1], ['left', 2], ['down', 2], ['right', 4], ['up', 2], ['right', 1]).hero.health, 90, '撞刺牆一次；撿過的金幣不再給');
  // 三行就能全部撿到
  go('v1-04', 52, ['right', 7], ['down', 2], ['left', 6]);
  assert.equal(loadout.owns('sword_wood'), false);
  go('v1-05', 214, ['down', 4], ['right', 4], ['left', 4], ['up', 4], ['right', 2], ['down', 2], ['right', 2], ['up', 2], ['right', 3], ['down', 2], ['left', 1]);
  assert.deepEqual([loadout.gold, loadout.usable], [20 * 5 + 20 + 60 + 48 + 52 + 214, []]);
  assert.equal(loadout.worn.main, 'sword_wood', '主手空著，直接裝備上');
  const rest = ['v1-06', 'v1-07', 'v1-08'].map(course);
  assert.deepEqual(rest.map((l) => l.coins ?? []), [[{ x: 8, y: 3, gold: 20 }], [{ x: 3, y: 3, gold: 20 }], []], '第 6、7 關的出口有錢堆');
  for (const l of rest) {
    settleReward(l, cleared, loadout, CLEAR_GOLD);
    settleCoins(l, l.coins ?? [], loadout, picked);
    assert.equal(settleDrops(l, loadout, picked), l.id === 'v1-08' ? 200 : 0, '第 8 關大哥布林掉錢袋');
  }
  assert.equal(loadout.gold, 794, '第 1～8 關全部撿完');
  assert.equal(loadout.gold + settlePerfect(course('v1-08'), true, new Loadout(), new Set()), 824, '第 8 關滿血');
  for (const id of cleared) {
    settleReward(course(id), cleared, loadout, CLEAR_GOLD);
    settleCoins(course(id), course(id).coins ?? [], loadout, picked);
    settleDrops(course(id), loadout, picked);
  }
  assert.equal(loadout.gold, 794, '重玩不重複給');
  // 重玩時撿過的金幣不再出現
  const again = walkThrough({ ...course('v1-04'), takenCoins: [[3, 1], [5, 1], [7, 1]] }, loadout.gear, ['right', 7]);
  assert.deepEqual(again.picked, []);
});

test('第 1～8 關走最短路線：共 532 金幣；舊存檔撿過的位置不重複給，新增的位置可以補拿', () => {
  const loadout = new Loadout();
  const cleared = new Set<string>();
  const shortest: [string, ...[Way, number][]][] = [
    ['v1-01', ['right', 2]],
    ['v1-02', ['right', 2], ['up', 2], ['right', 1]],
    ['v1-03', ['left', 2], ['down', 2], ['right', 4], ['up', 2], ['right', 1]],
    ['v1-04', ['right', 7], ['down', 2], ['left', 6]],
    ['v1-05', ['right', 2], ['down', 2], ['right', 2], ['up', 2], ['right', 3], ['down', 2], ['left', 1]],
  ];
  for (const [id, ...steps] of shortest) {
    const world = walkThrough(course(id), {}, ...steps);
    assert.equal(world.outcome, 'won', id);
    settleReward(course(id), cleared, loadout, CLEAR_GOLD);
    settleCoins(course(id), world.picked, loadout, new Set());
  }
  for (const id of ['v1-06', 'v1-07', 'v1-08']) { // 錢堆在出口、錢袋在大哥布林倒下的地方，一定拿得到
    settleReward(course(id), cleared, loadout, CLEAR_GOLD);
    settleCoins(course(id), course(id).coins!, loadout, new Set());
    settleDrops(course(id), loadout, new Set());
  }
  assert.equal(loadout.gold, 532);
  // 改版前在第 4 關撿過 (3,1)、第 5 關撿過 (5,5)
  const old = new Set(['v1-04/3,1', 'v1-05/5,5']);
  assert.equal(settleCoins(course('v1-04'), course('v1-04').coins!, new Loadout(), old), 50);
  assert.equal(settleCoins(course('v1-05'), course('v1-05').coins!, new Loadout(), old), 14);
});

test('存檔第 1～12 版一律拒絕，訊息說明要從頭開始', () => {
  for(let version=1;version<=12;version++) assert.throws(()=>parseSave(JSON.stringify({game:'python-adventure',version}),[course('v1-01')]),/舊版遊戲的存檔，V1\.4 要從頭開始，不能匯入/);
  for (const version of [0, 14, '11', undefined]) assert.throws(() => parseSave(JSON.stringify({ game: 'python-adventure', version }), [course('v1-01')]), /版本和現在的遊戲不同/);
});

test('行數上限：註解與空行不算；超過時在出口前一格被追上，結果可以重現', () => {
  const fourth = course('v1-04');
  assert.equal(roughLines('# 說明\n\n  \nhero.moveRight(7)\n  # 縮排的註解\nhero.moveDown(2)  # 後面的註解\n'), 2);
  assert.deepEqual([6, 7].map((n) => isTooLong(fourth, n)), [false, true]);
  assert.equal(isTooLong(course('v1-05'), 30), false, '沒有限制的關卡');
  const world = walkThrough(fourth, {}, ['right', 7], ['down', 2], ['left', 6]);
  const run = () => chase(world.frames, world.tick, true);
  const caught = run();
  assert.deepEqual(run(), caught);
  assert.deepEqual(chase(replay(fourth, world.commands).frames, world.tick, true), caught);
  const last = (id: string) => caught.frames.flatMap((f) => f.changed).findLast((e) => e.id === id)!;
  assert.deepEqual([last('hero').x, last('hero').y, last('hero').say], [3, 3, '被追上了！']);
  assert.deepEqual([last(CHASER).x, last(CHASER).y], [4, 3]);
  // 追的途中一直在勇者後面，不會瞬間移動
  const places = caught.frames.flatMap((f) => f.changed.filter((e) => e.id === CHASER));
  for (const [i, e] of places.slice(1).entries()) assert.ok(Math.abs(e.x - places[i]!.x) + Math.abs(e.y - places[i]!.y) < 0.4);
  // 沒有動作、只撞牆、走到一半，都不會出錯
  for (const steps of [[], [['up', 3]], [['right', 1]], [['right', 4]]] as [Way, number][][]) {
    const short = walkThrough(fourth, {}, ...steps);
    const result = chase(short.frames, short.tick, false);
    assert.ok(result.frames.every((f, i) => i === 0 || f.tick > result.frames[i - 1]!.tick));
    assert.ok(result.totalTicks >= short.tick);
  }
});

test('舊存檔：拒絕第 3 版的測試關紀錄', () => {
  const levels = ['level-01', 'level-02', 'level-03', 'v1-01', 'v1-02'].map(course);
  assert.throws(()=>parseSave(JSON.stringify({ game: 'python-adventure', version: 3, cleared: ['level-01', 'level-03'], codes: {}, job: 'hero', worn: { body: 'body_cloth', main: 'sword_wood' }, gold: 40, keys: 1, owned: ['head_leather'], opened: [], potions: {} }), levels),/舊版遊戲/);
});

/** 依序執行；過關或倒下後停止。其他錯誤照樣丟出 */
function act(data: LevelData, gear: Partial<Gear>, ...steps: [Way | 'hit', number | string, number?][]): World {
  const world = new World(data, gear);
  try {
    for (const [way, what, times = 1] of steps) {
      if (way === 'hit') for (let n = 0; n < times; n++) world.attack(what as string);
      else for (let n = 0; n < (what as number); n++) world.move(way);
    }
  } catch (e) { if (!(e instanceof WorldEndedError)) throw e; }
  return world;
}
/** 只有布衣與木劍的勇者：生命 100、攻擊 10、防禦 0 */
function withSword(): Partial<Gear> {
  const loadout = new Loadout();
  loadout.restore({ job: 'hero', members: { hero: { worn: { body: 'body_cloth', main: 'sword_wood' } } }, gold: 0, keys: 0, potions: { health: 0, mana: 0 }, owned: ['sword_wood'] });
  return loadout.gear;
}

test('第 6 關：名字攻擊打兩下過關、不受傷；只打一下會被擋住', () => {
  const sixth = course('v1-06');
  const won = act(sixth, withSword(), ['hit', 'Gobu', 2], ['right', 4]);
  assert.deepEqual([won.outcome, won.hero.health], ['won', 100]);
  const once = act(sixth, withSword(), ['hit', 'Gobu'], ['right', 4]);
  assert.deepEqual([once.outcome, once.hero.health], ['running', 88]);
  const world = new World(sixth, withSword());
  assert.deepEqual([world.entity('Gobu')?.name, world.enemyNames], ['Gobu', ['Gobu']]);
  assert.throws(() => world.attack('gobu'), /大小寫和空白要完全相同，請寫 "Gobu"/);
  assert.throws(() => world.attack('Kiki'), /找不到叫「Kiki」的敵人。這一關的敵人有："Gobu"/);
  assert.throws(() => new World({ ...sixth, named: false }, withSword()).attack('gobu'), (e: Error) => !e.message.includes('Gobu'), '沒有公開名字的關卡不透露');
});

test('第 7 關：先打 Dodo 再轉角打 Kiki，過關不受傷；還看不到 Kiki 就打會提示', () => {
  const seventh = course('v1-07');
  const world = act(seventh, withSword(), ['hit', 'Dodo', 2], ['right', 3], ['down', 2], ['hit', 'Kiki', 2], ['left', 3]);
  assert.deepEqual([world.outcome, world.hero.health], ['won', 100]);
  assert.throws(() => act(seventh, withSword(), ['hit', 'Kiki']), /看不到/);
});

test('第 8 關：先清小隻再打 Bruno 剩 46，先打前面的剩 22；先打 Bruno 或輪流打會倒下，提示不同', () => {
  const eighth = course('v1-08');
  const back = act(eighth, withSword(), ['hit', 'Taro', 2], ['hit', 'Momo', 2], ['hit', 'Bruno', 8], ['up', 1], ['right', 7]);
  assert.deepEqual([back.outcome, back.hero.health], ['won', 46]);
  const front = act(eighth, withSword(), ['hit', 'Momo', 2], ['hit', 'Bruno', 8], ['hit', 'Taro', 2], ['down', 1], ['right', 5]);
  assert.deepEqual([front.outcome, front.hero.health], ['won', 22]);
  const big = act(eighth, withSword(), ['hit', 'Bruno', 8], ['hit', 'Taro', 2], ['hit', 'Momo', 2]);
  assert.deepEqual([big.outcome, defeatTip(eighth, big.frames)], ['lost', eighth.failTips!.bigFirst]);
  const turns = Array.from({ length: 10 }, () => ['Taro', 'Momo', 'Bruno'].map((id): ['hit', string] => ['hit', id])).flat();
  const spread = act(eighth, withSword(), ...turns);
  assert.deepEqual([spread.outcome, defeatTip(eighth, spread.frames)], ['lost', eighth.failTips!.spread]);
  assert.equal(defeatTip(course('v1-07'), []), undefined, '沒有這種提示的關卡');
  const world = new World(eighth, withSword());
  assert.deepEqual([world.entity('Bruno')?.name, world.entity('Bruno')?.maxHealth, world.entity('Momo')?.name], ['大哥布林 Bruno', 80, 'Momo']);
  assert.throws(() => world.attack('大哥布林'), /這一關的敵人有：.*"Bruno"/);
});

test('第 8 關開場演出：角色都在關卡裡，走完剛好站在關卡檔的起始位置', () => {
  const eighth = course('v1-08');
  const places = new Map(Object.entries(eighth.introStart!));
  for (const step of eighth.intro!) if (!Array.isArray(step) && 'move' in step) for (const [id, cell] of Object.entries(step.move)) places.set(id, cell);
  const starts = [['hero', [eighth.hero.x, eighth.hero.y]], ...eighth.enemies.map((e) => [e.id, e.patrol[0]])];
  assert.deepEqual(Object.fromEntries(places), Object.fromEntries(starts));
});

test('還沒教的指令不列出；第 4 關起才提可填格數', () => {
  const names = (id: string) => listCommands(course(id).hidden).map((c) => c.name);
  for (const id of ['v1-01', 'v1-05']) assert.ok(!names(id).some((n) => ['attackEnemy', 'findNearest'].includes(n)), id);
  assert.ok(names('v1-06').includes('attackEnemy') && !names('v1-06').includes('findNearest'));
  assert.equal(listCommands(course('v1-06').hidden, true).find((c) => c.name === 'attackEnemy')!.call, '("|")');
  const detail = (id: string) => listCommands(course(id).hidden)[0]!.detail;
  assert.deepEqual([detail('v1-03'), detail('v1-04')], ['往右走', '往右走，可填格數']);
});

test('存檔：匯出再匯入完全相同；別的檔案與不合理的內容不會採用', () => {
  const levels = [{ ...level, chests, coins: [{ x: 2, y: 3, gold: 2 }] }];
  const loadout = new Loadout();
  loadout.restore({ job: 'hero', members: { hero: { worn: { main: 'sword_iron' } } }, gold: 130, keys: 2, potions: { health: 1, mana: 0 }, owned: ['sword_iron', 'head_iron'] });
  loadout.join('archer', { body: 'body_cloth', main: 'bow_short', off: 'arrow_wood' });
  const data = saveOf(loadout, { hero: 'heroine', cleared: [level.id], opened: [`${level.id}/a`], picked: [`${level.id}/2,3`], seen: [level.id], events: ['elder'] });
  Object.assign(data.members.archer!, { codes: { [level.id]: 'hero.moveRight()' }, passed: { [level.id]: 'hero.moveRight(2)' }, cleared: [level.id] });
  data.members.hero!.passed = {};
  const saved = parseSave(serialize(data), levels);
  assert.deepEqual(saved, data);
  const other = new Loadout();
  other.restore(saved);
  assert.deepEqual([other.saved, other.gear], [loadout.saved, loadout.gear]);
  assert.deepEqual(other.usable, ['body_cloth', 'head_iron']);

  for (const text of ['', 'null', '[]', '{"game":"other"}']) assert.throws(() => parseSave(text, levels), /不是這個遊戲/);
  assert.throws(() => parseSave('{"game":"python-adventure","version":99}', levels), /版本/);
  const fourth = parseSave(JSON.stringify({ game: 'python-adventure', version: 13, cleared: [level.id], gold: 7 }), levels);
  assert.deepEqual([fourth.hero, fourth.cleared, fourth.gold, fourth.seen, fourth.events], ['hero', [level.id], 7, [], []], '本版沒有的欄位視為空的');
  assert.deepEqual(['', 'king', undefined].map((hero) => parseSave(JSON.stringify({ game: 'python-adventure', version: 13, hero }), levels).hero), ['', 'hero', 'hero'], '還沒選的記得還沒選，缺欄位時是男勇者');
  const odd = parseSave(JSON.stringify({ game: 'python-adventure', version: 13, cleared: ['x', 3], members:{hero:{codes: { __proto__: 'x', no: 'x', [level.id]: 5 }, worn: { main: 'nothing', off: 'sword_iron', toString: 'x', head: 'head_iron' }}}, job:'king', gold: -5, keys: '9', opened: ['x/y'], seen: ['x'], events: [3, '<b>'], owned: ['nothing', 7, 'toString'] }), levels);
  assert.deepEqual([odd.cleared, odd.members.hero!.codes, odd.gold, odd.keys, odd.opened, odd.seen, odd.events], [[], {}, 0, 0, [], [], []]);
  other.restore(odd);
  assert.deepEqual([other.job, other.worn, other.usable, other.saved.owned], ['hero', {}, ['body_cloth'], []]);
  other.restore();
  assert.deepEqual(other.gear, new Loadout().gear);
});

// ── 地圖物件的款式 ──

test('寶箱與石牆的款式：同一關每次相同，相鄰的不同款，圖還沒放進來時略過', () => {
  const block: Cell[] = [0, 1, 2, 3].flatMap((y) => [0, 1, 2, 3, 4].map((x): Cell => [x, y]));
  for (const count of [2, 3, 4]) {
    for (const id of ['test-09', 'test-11', 'level-02', 'level-05']) {
      const picked = pickVariants(id, block, count);
      assert.deepEqual(pickVariants(id, block, count), picked, '重算結果相同');
      assert.deepEqual(pickVariants(id, [...block].reverse(), count).reverse(), picked, '與列出的順序無關');
      assert.equal(new Set(picked).size, count, '每一款都用得到');
      block.forEach(([x, y], i) => {
        const near = (nx: number, ny: number) => picked[block.findIndex(([bx, by]) => bx === nx && by === ny)];
        assert.notEqual(near(x - 1, y), picked[i], `${id} (${x}, ${y}) 和左邊同款`);
        if (count > 2) assert.notEqual(near(x, y - 1), picked[i], `${id} (${x}, ${y}) 和上面同款`);
      });
    }
  }
  assert.equal(new Set(pickVariants('level-02', [[0, 0], [5, 0], [0, 5], [5, 5]], 4)).size, 4, '不相鄰也先用不同款');
  assert.deepEqual(pickVariants('test-11', block, 1), block.map(() => 0));
  // 第 1、4 款看起來相近，也要錯開
  const looks = ['plain', undefined, undefined, 'plain'];
  const mixed = pickVariants('test-11', block, 4, looks);
  block.forEach(([x, y], i) => block.forEach(([ox, oy], j) => {
    if (Math.abs(x - ox) + Math.abs(y - oy) === 1) assert.ok(mixed[i] !== mixed[j] && !(looks[mixed[i]!] && looks[mixed[j]!]), `(${x}, ${y}) 和 (${ox}, ${oy}) 太像`);
  }));
  const apart: Cell[] = Array.from({ length: 40 }, (_, i) => [i * 2, 1]);
  assert.notDeepEqual(pickVariants('level-02', apart, 4), pickVariants('level-05', apart, 4), '不同關不一樣');

  const list = ['chest_01.webp', 'chest_02.webp', 'chest_03.webp'].map((image) => ({ image, width: 1 }));
  assert.deepEqual(availableProps(list, { 'chest_01.webp': 'a', 'chest_03.webp': 'c' }).map((p) => p.image), ['chest_01.webp', 'chest_03.webp']);
  assert.throws(() => availableProps(list, {}), /找不到圖片/);
});

// ── 過關畫面的時間表 ──

test('過關畫面：依序出現，約 3～4 秒結束；彈出會超過再落定，數字停在正確的值', () => {
  for (const cards of [1, 2, 3, 4, 6]) {
    const plan = planReward(cards, true);
    const order = [plan.title, ...plan.cards, plan.total!, plan.buttons, plan.end];
    assert.deepEqual([...order].sort((a, b) => a - b), order);
    assert.ok(plan.end > 2.4 && plan.end < 4.8, `${cards} 張卡片：${plan.end} 秒`);
  }
  assert.equal(planReward(2, false).total, null, '沒有得到金幣，總數不跑動');
  const sizes = Array.from({ length: 100 }, (_, i) => pop(i / 50));
  assert.equal(sizes[0], 0);
  assert.ok(Math.max(...sizes) > 1.15 && Math.min(...sizes.slice(12)) < 0.99, '放大超過再回彈');
  for (const curve of [pop, slam, bump]) assert.ok(Math.abs(curve(10) - 1) < 1e-6, '最後停在原來大小');
  assert.deepEqual([countUp(-1, 20, 140), countUp(COUNT, 20, 140), countUp(99, 20, 140)], [20, 140, 140]);
  const counts = Array.from({ length: 30 }, (_, i) => countUp((i / 29) * COUNT, 0, 100));
  assert.deepEqual([...counts].sort((a, b) => a - b), counts, '只增不減');
});

test('依步幅走路：換格由實際走過的距離與畫面大小決定，斜走用實際距離', () => {
  const info = JSON.parse(readFileSync(new URL('../../assets/characters/goblin/goblin.json', import.meta.url), 'utf8')) as CharacterInfo;
  const sprite = Object.assign(Object.create(Sprite.prototype) as Sprite, { info });
  const exact = sprite.clip('walk', 'right');
  // 一輪 102／256 格寬，單格高 1.6 個地圖格
  assert.ok(Math.abs(sprite.cycleLength(exact) - 0.6375) < 0.001);
  assert.ok(Math.abs(sprite.cycleLength(exact, 2) - 1.275) < 0.001, '放大一倍，步幅也大一倍');
  assert.deepEqual([0, 0.105, 0.107, 0.63, 0.64].map((d) => sprite.frameAt(exact, 0, d)), [0, 0, 1, 5, 0]);
  const at = (x: number, y: number) => ({ id: 'a', x, y }) as Frame['changed'][number];
  const walked = new Timeline([{ tick: 0, changed: [at(0, 0)] }, { tick: 1, changed: [at(1, 1)] }]).at(1)[0]!;
  assert.deepEqual([walked.travelled, Number(walked.walked!.toFixed(3))], [1, 1.414]);
});

// ── 哥布林弓手 ──

const FIELD = ['##########', '#........#', '#........#', '#........#', '#........#', '##########'];
const WIDE = ['################', ...Array.from({ length: 10 }, () => '#..............#'), '################'];
/** 勇者與弓手各站一格；弓手的數值取自測試場 */
function archery(tiles: string[], hero: Cell, foe: Cell, gear: Partial<Gear> = {}, change: Partial<LevelData['enemies'][number]> = {}): { world: World; level: LevelData } {
  const range = JSON.parse(readFileSync(new URL('../levels/test-12.json', import.meta.url), 'utf8')) as LevelData;
  const level = { ...range, tiles, hero: { x: hero[0], y: hero[1], health: 95 }, enemies: [{ ...range.enemies[0]!, patrol: [foe], ...change }] };
  return { world: new World(level, { health: 95, ...gear }), level };
}
const archer = (world: World) => world.entity('archer')!;
const shotsOf = (world: World) => world.frames.flatMap((f) => (f.events ?? []).filter((e) => e.by === 'archer').map((e) => ({ ...e, tick: f.tick })));
const until = (world: World, action: string) => { for (let n = 0; archer(world).action !== action; n++) { assert.ok(n < 40, `等不到 ${action}`); world.wait(0.5); } };

test('弓手：預備 1 回合站著不動才射，箭命中後扣血，休息時退一格', () => {
  const { world, level } = archery(FIELD, [2, 2], [6, 2]);
  until(world, 'prepare');
  const start = world.tick;
  world.wait(2);
  const [shot] = shotsOf(world);
  assert.deepEqual([shot!.tick - start, shot!.from, shot!.to, shot!.ticks], [20, [6, 2], [2, 2], 2]);
  const hurt = world.frames.find((f) => f.changed.some((e) => e.id === 'hero' && e.health === 83))!;
  assert.equal(hurt.tick, shot!.tick + shot!.ticks!, '箭飛到的那一刻才扣血');
  assert.deepEqual([archer(world).x, archer(world).y], [7, 2]);
  assert.deepEqual(replay(level, world.commands).frames, world.frames);
  assert.equal(soundCues(new Timeline(world.frames)).filter((c) => c.sound === 'enemy_attack').length, 0, '射箭只響放箭的聲音');
});

test('弓手：一直追就打得到，開闊地與背後有牆都只被射中一次', () => {
  for (const [tiles, hero, foe, turns] of [[WIDE, [2, 5], [7, 5], 4], [FIELD, [2, 2], [7, 2], 4]] as [string[], Cell, Cell, number][]) {
    const { world } = archery(tiles, hero, foe);
    while (archer(world).health > 0) world.attack('archer');
    assert.ok(world.tick <= turns * 20 && world.hero.health === 83, `${world.tick} 刻，剩 ${world.hero.health}`);
  }
});

test('弓手：牆擋住時射不到；看不到時不出手，看得到但沒有射擊線時會走去找位置', () => {
  const walled = ['##########', '#...#....#', '#...#....#', '#...#....#', '#...#....#', '##########'];
  const { world } = archery(walled, [2, 2], [6, 2]);
  world.wait(8);
  assert.deepEqual([shotsOf(world).length, world.hero.health], [0, 95]);
  const open = archery(FIELD, [2, 1], [4, 3]);
  until(open.world, 'prepare');
  const { x, y } = archer(open.world);
  assert.ok(x === 2 || y === 1, '走到同排或同列');
  // 箭射到一半遇到牆就停
  const { world: aside } = archery(['##########', '#..#.....#', '#........#', '##########'], [4, 1], [8, 1]);
  until(aside, 'prepare');
  aside.move('down');
  aside.wait(1);
  assert.deepEqual([shotsOf(aside)[0]!.to, aside.hero.health], [[4, 1], 95], '走開就射空，箭停在牆前');
});

test('弓手：盾朝向箭來的方向才擋得住；跳起閃過會露出破綻', () => {
  const guard = (facing: string) => {
    const { world } = archery(FIELD, [2, 2], [6, 2], { shield: true });
    until(world, 'prepare');
    world.lookAt(facing);
    return [world.shieldBlock(), world.hero.health];
  };
  assert.deepEqual(guard('archer'), [true, 95]);
  assert.deepEqual(guard('left'), [false, 83]);
  const { world } = archery(FIELD, [2, 2], [6, 2], { shoes: 'special' });
  until(world, 'prepare');
  world.wait(0.5);
  world.jumpHere();
  assert.deepEqual([world.hero.health, archer(world).action], [95, 'opening']);
});

test('弓手：拿弓的勇者可以對射', () => {
  const { world, level } = archery(WIDE, [2, 5], [7, 5], { arrow: { damage: 10, range: 6 } });
  while (archer(world).health > 0) world.shootArrow('archer');
  assert.deepEqual([world.tick, world.hero.health], [40, 83]);
  assert.deepEqual(replay(level, world.commands, { health: 95, arrow: { damage: 10, range: 6 } }).frames, world.frames);
});

// ── 商店 ──

const good = (id: string) => GOODS.find((g) => g.id === id)!;
const jobsOf = (id: string) => ITEMS[id]?.jobs ?? SUPPLIES.find((s) => s.id === id)?.jobs;

test('商店：只賣取得方式為商店的裝備和消耗品，價格與裝備資料一致', () => {
  assert.deepEqual(GOODS.filter((g) => g.item).map((g) => g.id).sort(), Object.values(ITEMS).filter((i) => i.source === '商店').map((i) => i.id).sort());
  assert.ok(GOODS.every((g) => g.price > 0 && (!g.item || g.price === g.item.price)));
  assert.ok(GOODS.every((g) => g.category !== '鞋子'), '鞋子只能從關卡獲得');
});

const village = JSON.parse(readFileSync(new URL('../map/village.json', import.meta.url), 'utf8')) as VillageData;
const castle = JSON.parse(readFileSync(new URL('../map/castle.json', import.meta.url), 'utf8')) as VillageData;
const shown = (data: VillageData, members = ['hero'], cleared: string[] = ['goblin-hunt-5', 'quests-cleared']) => stockOnShelves(data, new Set(cleared), members, jobsOf);

test('村莊商店：保留初期四樣，全部中期商品按入隊職業開放', () => {
  const stock = shown(village);
  const goods = GOODS.filter(g => stock.has(g.id));
  assert.deepEqual(goods.map(g => [g.name, g.price]), [['木盾',50],['皮帽',40],['小魔力戒指',80],['小力量戒指',100],['鑰匙',10],['生命藥水',30],['鐵劍',350],['匕首',100],['鐵盾',400],['鐵頭盔',150],['皮甲',150],['鎖子甲',450],['守護護符',400],['偏光眼鏡',350],['近視眼鏡',250],['探知術',500]]);
  const middle = GOODS.filter(g => g.item && g.stage === '中期');
  assert.equal(middle.length, 16);
  for (const { id } of JOBS) {
    const members = ['hero', id];
    const visible = shown(village, members);
    for (const g of middle) assert.equal(visible.has(g.id), g.item!.jobs.some(j => members.includes(j)), id + ' ' + g.name);
  }
  // 既有五件中期裝備的定價與購買力不變，新增的低價品另計。
  const prices = ['sword_iron','glasses_polarized','shield_iron','amulet_guard','body_chain'].map(id => good(id).price);
  assert.ok(Math.max(...prices) <= 532 && prices[0]! + prices[1]! > 532 && prices[0]! + prices[1]! <= 794 && prices[0]! + prices[1]! + prices[2]! > 824);
  for (const { goods } of village.shelves) for (const id of goods) assert.ok(good(id), `沒有商品 ${id}`);
  const more = { ...village, shelves: [...village.shelves, { after: 'x', goods: ['sword_knight'] }] };
  assert.deepEqual([stock.has('arrow_iron'), shown(village, ['hero', 'warrior']).size, shown(village, ['hero', 'archer']).has('arrow_iron'), good('arrow_iron')!.price], [false, stock.size, true, 350], '弓箭手加入後才賣鐵箭');
  assert.deepEqual([shown(more).has('sword_knight'), shown(more, ['hero'], ['x']).has('sword_knight')], [false, true]);
  // 還沒開放的職業專用的，上架了也看不到；共用的一直看得到
  const all = { ...village, shelves: [{ goods: Object.keys(ITEMS) }] };
  const party = shown(all, ['hero', 'warrior', 'archer']);
  assert.deepEqual([party.has('staff_wood'), party.has('scroll_shield'), party.has('bow_long'), party.has('gloves_timer'), shown(all).has('bow_long'), shown(all).has('gloves_timer')], [false, false, true, true, false, true]);
});

test('分批上架：村莊 200 元以上等討伐五次，城堡後期裝備等四個請託；還沒上架時有說明', () => {
  const everyone = JOBS.map((j) => j.id);
  const early = shown(village, everyone, ['goblin-hunt-4']);
  const late = [...shown(village, everyone, ['goblin-hunt-5'])].filter((id) => !early.has(id));
  assert.ok([...early].every((id) => good(id).price <= 150), '一開始只有 150 元以下');
  assert.ok(late.length === 10 && late.every((id) => id === 'head_iron' || good(id).price >= 200));
  const before = shown(castle, everyone, ['goblin-hunt-5']);
  const held = [...shown(castle, everyone)].filter((id) => !before.has(id));
  assert.ok([...before].every((id) => good(id).stage !== '後期'));
  assert.ok(held.length === 15 && held.every((id) => good(id).stage === '後期'));
  assert.match(laterOnShelves(village, new Set())!, /村莊附近沒有哥布林/);
  assert.equal(laterOnShelves(village, new Set(['goblin-hunt-5'])), undefined);
  assert.match(laterOnShelves(castle, new Set())!, /國王的請託都解決/);
  assert.equal(laterOnShelves(castle, new Set(['quests-cleared'])), undefined);
});

test('村莊與城堡的資料：地點都走得到，道具與說話者都存在；規則依事件挑選', () => {
  for (const [folder, town] of [['village', village], ['castle', castle]] as const) for (const place of town.places) {
    const images = readdirSync(new URL(`../../assets/${folder}`, import.meta.url));
    assert.ok(images.includes(town.background));
    if (place.image) assert.ok(images.includes(place.image), place.image);
    const walker = new Walker(town);
    walker.goTo(place.point);
    walker.step(Infinity);
    assert.deepEqual([walker.at, walker.walking], [town.points[place.point], false], place.name);
    for (const rule of place.rules) {
      if (rule.gift) assert.ok(ITEMS[rule.gift.item]);
      for (const [who, text] of [...rule.say ?? [], ...rule.after ?? []]) assert.ok(text && (['hero', '*', 'monk'].includes(who) || town.speakers[who]), who);
    }
  }
  const elder = village.places.find((p) => p.id === 'elder')!;
  assert.equal(pick(elder.rules, new Set())!.gift!.item, 'amulet_adventurer');
  assert.equal(pick(elder.rules, new Set(['village-elder']))!.gift, undefined);
});

test('僧侶加入：打一下就躲，9B、10B、12B 都剩 75，盜賊剩 95；兩人都不能只硬打', () => {
  const gearOf = (job: 'thief' | 'monk') => {
    const loadout = new Loadout();
    loadout.join(job, { body: 'body_cloth', main: job === 'thief' ? 'dagger' : 'staff_wood', shoes: 'shoes_normal' });
    loadout.setJob(job);
    return loadout.gear;
  };
  const monk = gearOf('monk');
  assert.deepEqual([monk.health, monk.mana, monk.attack, monk.skills], [75, 55, 5, ['heal']]);
  const plays: ['thief' | 'monk', string, string][] = [
    ['monk', 'v1-09b', 'RJNDNNDNNDNNNRJNDNNDNNDNNDNNDNNDNNDNNNJ'], ['thief', 'v1-09b', 'RJNDNNNRJNDNNDNNDNNNJ'],
    ['monk', 'v1-10b', 'DDRNLNNLNNLNNNUURRNUNNUNNUNNNDDDRRNDNNDNNDNNNUUUR'], ['thief', 'v1-10b', 'DDRNLNNNUURRNUNNNDDDRRNDNNNUUUR'],
  ];
  for (const [job, id, script] of plays) assert.equal(follow(course(id), gearOf(job), script), `won ${job === 'monk' ? 75 : 95}`, `${job} ${id}`);
  assert.equal(follow(course('v1-09b'), monk, 'RJKRJK'), 'lost 0');
  assert.equal(follow(course('v1-12b'), monk, 'K'), 'lost 0');
  assert.equal(follow(course('v1-09b'), gearOf('thief'), 'RJKRJK'), 'lost 0');
});

test('城堡商店：共用與勇者的 13 樣，同伴加入後多出他們的；價格照道具表', () => {
  for (const { goods } of castle.shelves) for (const id of goods) assert.ok(good(id), id);
  const count = (...party: string[]) => shown(castle, ['hero', ...party]).size;
  assert.deepEqual([count(), count('warrior'), count('archer'), count('thief'), count('monk'), count('warrior', 'archer', 'thief', 'monk')], [13, 13, 18, 17, 19, 25]);
  assert.equal(castle.shelves.flatMap((s) => s.goods).length, 25, '同一件只列一次');
});

test('村莊走路：中途改去別的地方，也一直走在路上', () => {
  const walker = new Walker(village);
  const onRoad = () => village.paths.some(([a, b]) => {
    const [p, q] = [village.points[a]!, village.points[b]!];
    const gap = Math.hypot(p[0] - walker.at[0], p[1] - walker.at[1]) + Math.hypot(q[0] - walker.at[0], q[1] - walker.at[1]) - Math.hypot(p[0] - q[0], p[1] - q[1]);
    return gap < 0.01;
  });
  walker.goTo('castle-sign');
  for (let n = 0; n < 95; n++) { walker.step(10); assert.ok(onRoad()); }
  walker.goTo('home-door');
  for (let n = 0; walker.walking; n++) { assert.ok(n < 300); walker.step(10); assert.ok(onRoad()); }
  assert.deepEqual(walker.at, village.points['home-door']);
});

test('購買：扣款一次、放進背包並存檔；錢不夠、已擁有或已滿時買不了', () => {
  const loadout = new Loadout();
  loadout.gold = 95;
  assert.equal(buy(good('head_leather'), loadout), true);
  assert.equal(buy(good('head_leather'), loadout), false, '連點不會重複扣款');
  assert.deepEqual([loadout.gold, loadout.usable, loadout.saved.owned], [55, ['head_leather'], ['head_leather']]);
  assert.equal(buy(good('key'), loadout), true);
  assert.deepEqual(stateOf(good('shield_wood'), loadout), { kind: 'short', missing: 5 });
  assert.equal(buy(good('shield_wood'), loadout), false);
  assert.deepEqual([loadout.gold, loadout.keys], [45, 1]);
  loadout.wear('head_leather');
  assert.equal(stateOf(good('head_leather'), loadout).kind, 'owned', '穿在身上也算擁有');

  const other = new Loadout();
  other.restore(parseSave(serialize(saveOf(loadout)), [level]));
  assert.deepEqual(other.saved, loadout.saved);
  loadout.gold = 9999;
  for (let n = 0; n < 9; n++) buy(good('key'), loadout);
  assert.deepEqual([loadout.keys, stateOf(good('key'), loadout).kind], [5, 'full']);
});

test('商店試用：全部開放、有試用金幣，不影響玩家與測試場', () => {
  const loadout = new Loadout();
  loadout.startShopTrial();
  assert.deepEqual([loadout.gold, loadout.usable], [5000, []]);
  assert.equal(buy(good('sword_knight'), loadout), true);
  assert.equal(loadout.gold, 4250);
  loadout.endShopTrial();
  assert.ok(loadout.usable.length > 20, '測試場回到全部道具');
  loadout.trial = false;
  assert.deepEqual(loadout.saved, new Loadout().saved);
});

test('比較：和身上同部位的裝備比，列出增減', () => {
  assert.deepEqual(compare(ITEMS.head_iron!, ITEMS.head_leather), [['生命', 5]]);
  assert.deepEqual(compare(ITEMS.shield_wood!, undefined), [['防禦', 1]]);
  assert.deepEqual(compare(ITEMS.sword_wood!, ITEMS.sword_iron), [['近戰攻擊', -5]]);
  assert.deepEqual(compare(ITEMS.head_leather!, ITEMS.head_leather), []);
});

// ── 藥水 ──

test('藥水：喝一回合恢復，不超過上限；滿的不用喝，沒有時提示而且不花時間', () => {
  const world = arena({ health: 100, potions: { health: 2, mana: 0 } }, { patrol: [[10, 1]] });
  assert.equal(world.usePotion('health'), false, '生命是滿的');
  assert.equal(world.hero.potions!.health, 2);
  world.hero.health = 70;
  const start = world.tick;
  assert.equal(world.usePotion('health'), true);
  assert.deepEqual([world.tick - start, world.hero.health, world.hero.potions, world.drunk], [20, 100, { health: 1, mana: 0 }, ['health']]);
  world.hero.health = 20;
  world.usePotion('health');
  assert.equal(world.hero.health, 70);
  const [tick, count] = [world.tick, world.commands.length];
  assert.throws(() => world.usePotion('health'), /身上沒有生命藥水了/);
  assert.throws(() => world.usePotion('mana'), /身上沒有魔力藥水了/);
  assert.throws(() => world.usePotion('coffee'), /沒有「coffee」這種藥水/);
  assert.deepEqual([world.tick, world.commands.length], [tick, count]);
});

test('藥水：喝到一半被打中就中斷，藥水還在', () => {
  const world = arena({ health: 100, potions: { health: 1, mana: 1 } }, { patrol: [[2, 2]], damage: 20 });
  world.hero.health = 60;
  let result: boolean | null = null;
  // 守在敵人旁邊等它出招，喝的途中會被打中
  try {
    for (let n = 0; n < 20 && result !== false; n++) {
      if (world.findEnemy()!.action === 'prepare') result = world.usePotion('health');
      else world.wait(0.5);
    }
  } catch (e) { if (!(e instanceof WorldEndedError)) throw e; }
  assert.equal(result, false);
  assert.ok(world.hero.health < 60);
  assert.deepEqual([world.hero.potions, world.drunk], [{ health: 1, mana: 1 }, []]);
});

test('藥水：重播要用開場時的瓶數，結果相同', () => {
  const gear = { health: 100, mana: 20, shoes: 'upgraded' as Shoes, potions: { health: 0, mana: 1 } };
  const world = new World(level, gear);
  world.hero.mana = 20;
  world.jumpPosition(2, level.hero.y);
  assert.equal(world.usePotion('mana'), true);
  assert.deepEqual([world.hero.mana, world.hero.potions], [20, { health: 0, mana: 0 }]);
  assert.deepEqual(replay(level, world.commands, gear).frames, world.frames);
});

test('藥水的庫存：過關才扣，測試場不扣；商店最多買 2 瓶，並記進存檔', () => {
  const loadout = new Loadout();
  loadout.gold = 200;
  for (let n = 0; n < 4; n++) buy(good('potion_health'), loadout);
  assert.deepEqual([loadout.potions, loadout.gold, loadout.carried], [{ health: 2, mana: 0 }, 140, ['health']]);
  assert.equal(stateOf(good('potion_health'), loadout).kind, 'full');
  const gear = loadout.gear;
  settlePotions(['health'], loadout);
  assert.deepEqual([loadout.potions.health, gear.potions.health], [1, 2]);
  const text = serialize(saveOf(loadout));
  const other = new Loadout();
  other.restore(parseSave(text, [level]));
  assert.deepEqual(other.potions, { health: 1, mana: 0 });
  const older = JSON.parse(text);
  delete older.potions;
  assert.throws(()=>parseSave(JSON.stringify({ ...older, version: 2 }), [level]),/舊版遊戲/);
  const trial = Loadout.trial();
  settlePotions(['health'], trial);
  assert.equal(trial.potions.health, 2);
});

test('逐格播放的停點：走一格、等一次、撞一次、走近後揮一劍各停一次', () => {
  const steps = (world: World) => stepEnds(world.frames, world.commands, world.tick, world.tick);
  const walk = new World(course('v1-02'));
  walk.move('left'); // 撞牆彈回，花半回合
  walk.move('right');
  walk.move('right');
  walk.wait(3);
  walk.move('right');
  assert.deepEqual(steps(walk), [10, 20, 30, 90, 100]);

  const fight = arena(withSword());
  fight.attack('foe');
  const cells = new Set(fight.frames.flatMap((f) => f.changed).filter((e) => e.id === 'hero' && Number.isInteger(e.x) && Number.isInteger(e.y)).map((e) => `${e.x},${e.y}`)).size - 1;
  assert.equal(steps(fight).length, cells + 1, '走幾格停幾次，揮劍再停一次');
});

// ── 第 9C 關「討伐哥布林」 ──

const huntGear = (worn: Record<string, string>, health = 0, job: Job = 'hero'): Partial<Gear> => {
  const loadout = new Loadout();
  loadout.restore({ job, members: { [job]: { worn: { body: 'body_cloth', main: 'sword_wood', ...worn } } }, gold: 0, keys: 0, potions: { health, mana: 0 }, owned: ['sword_wood', ...Object.values(worn)] });
  return loadout.gear;
};
/** 重複找最近的敵人打到倒，全倒後先左右再上下走到出口。rhythm：強壯的敵人打一下就舉盾或離開一格；drinkAfter：打倒幾隻後喝生命藥水 */
function huntDown(data: LevelData, gear: Partial<Gear>, rhythm: 'none' | 'shield' | 'step' | 'shoot' = 'none', drinkAfter = 0): string {
  const world = new World(data, gear);
  let down = 0;
  try {
    while (true) {
      const { hero } = world;
      const enemy = world.findEnemy();
      if (!enemy) {
        if (hero.x !== data.goal.x) world.move(hero.x < data.goal.x ? 'right' : 'left');
        else world.move(hero.y < data.goal.y ? 'down' : 'up');
        continue;
      }
      if (rhythm === 'shoot') { // 站在原地射，不躲也不追
        world.shootArrow(enemy.id);
        continue;
      }
      const { speed, health } = data.enemies.find((e) => e.id === enemy.id)!;
      const hits = rhythm === 'none' || speed !== 'strong' ? [99] : health === 40 ? [1, 3] : [1, 2, 2, 3];
      hits.forEach((times, i) => {
        if (i && rhythm === 'shield') { world.lookAt(enemy.id); world.shieldBlock(); }
        if (i && rhythm === 'step') {
          const at = world.entity(enemy.id)!;
          world.move(hero.x > at.x ? 'right' : hero.x < at.x ? 'left' : hero.y > at.y ? 'down' : 'up');
        }
        for (let n = 0; n < times && world.entity(enemy.id)!.health > 0; n++) world.attack(enemy.id);
      });
      if (++down === drinkAfter) world.usePotion('health');
    }
  } catch (e) { if (!(e instanceof WorldEndedError)) throw e; }
  return `${world.outcome} ${world.hero.health}`;
}

test('第 9C 關：五次討伐的難度', () => {
  const [none, dressed] = [huntGear({}), huntGear({ head: 'head_leather', off: 'shield_wood' })];
  const round = (n: number) => course(`v1-09c-${n}`);
  assert.deepEqual([1, 2, 3, 4, 5].map((n) => huntDown(round(n), none)), ['won 88', 'won 88', 'won 30', 'lost 0', 'lost 0']);
  assert.deepEqual([4, 5].map((n) => huntDown(round(n), dressed)), ['won 3', 'lost 0']);
  const potion = huntGear({}, 1);
  assert.deepEqual([[4, 2], [4, 3], [5, 4]].map(([n, k]) => huntDown(round(n!), potion, 'none', k)), ['won 30', 'won 45', 'won 21']);
  assert.equal(huntDown(round(5), huntGear({ off: 'shield_wood' }), 'shield'), 'won 78');
  assert.equal(huntDown(round(5), none, 'step'), 'won 76');
});

test('第 9C 關：戰士與弓箭手硬打的結果', () => {
  const rounds = [1, 2, 3, 4, 5].map((n) => course(`v1-09c-${n}`));
  const warrior = huntGear({}, 0, 'warrior');
  const archer = huntGear({ main: 'bow_short', off: 'arrow_wood' }, 0, 'archer');
  assert.deepEqual([warrior.health, warrior.attack, archer.health, archer.attack, archer.arrow], [125, 15, 85, 10, { damage: 10, range: 6 }]);
  assert.deepEqual(rounds.map((data) => huntDown(data, warrior)), ['won 113', 'won 113', 'won 55', 'won 20', 'won 31']);
  assert.deepEqual(rounds.map((data) => huntDown(data, archer)), ['won 73', 'won 73', 'won 15', 'lost 0', 'lost 0']);
  assert.deepEqual(rounds.map((data) => huntDown(data, archer, 'shoot')), ['won 85', 'won 49', 'won 73', 'won 85', 'won 49']);
});

test('第 9C 關：依打倒數量給金幣，每次只給一回；五次後停用', () => {
  const [events, purse] = [new Set<string>(), { gold: 0 }];
  const play = (n: number) => settleHunt(course(`v1-09c-${n}`), events, purse);
  assert.deepEqual([nextRound(events), play(1), purse.gold], [null, null, 0], '還沒承接');
  events.add(HUNT.taken);
  assert.equal(play(3), null, '還沒輪到這一次');
  const paid = [1, 2, 3, 4, 5].map((n) => { const before = purse.gold; assert.equal(nextRound(events), `v1-09c-${n}`); play(n); return purse.gold - before; });
  assert.deepEqual([paid, roundsDone(events), nextRound(events)], [[30, 30, 40, 40, 240], 5, null]);
  assert.deepEqual([play(5)?.first, purse.gold], [false, 380]);
  const drops = act(course('v1-09c-5'), { attack: 100, health: 999 }, ['hit', 'g1'], ['hit', 'g3'], ['hit', 'g4'], ['hit', 'g5']).frames.flatMap((f) => f.events ?? []).filter((e) => e.kind === 'drop');
  assert.deepEqual(drops.map((e) => [e.to, e.gold]), [[[8, 2], 200]]);
});

// ── 換職業的存檔（第 7 版） ──

test('拒絕第 6 版，本版保留勇者進度及裝備', () => {
  const levels = [level];
  const old = { game: 'python-adventure', version: 6, hero: 'heroine', cleared: [level.id], codes: { [level.id]: 'hero.moveUp()' }, job: 'hero', worn: { body: 'body_cloth', main: 'sword_wood', off: 'shield_wood' }, gold: 77, keys: 2, potions: { health: 1, mana: 3 }, owned: ['sword_wood', 'shield_wood', 'key'], opened: [], picked: [], seen: [level.id], events: ['village-elder', 'goblin-hunt', 'goblin-hunt-1'] };
  assert.throws(()=>parseSave(JSON.stringify(old),levels),/舊版遊戲/);
  const save = parseSave(JSON.stringify({...old,version: 13,members:{hero:old}}), levels);
  assert.deepEqual(save.members, { hero: { worn: old.worn, codes: old.codes, passed: old.codes, cleared: [level.id] } });
  assert.deepEqual([save.hero, save.job, save.cleared, save.gold, save.keys, save.potions, save.seen, save.events], ['heroine', 'hero', [level.id], 77, 2, old.potions, [level.id], old.events]);
  assert.deepEqual(parseSave(serialize(save), levels), save);
  // 沒有加入的職業不能上場；不在隊伍裡的職業不收
  const odd = parseSave(JSON.stringify({ ...JSON.parse(serialize(save)), job: 'warrior', members: { wizard: {}, archer: 5 } }), levels);
  assert.deepEqual([odd.job, Object.keys(odd.members)], ['hero', ['hero', 'archer']]);
});

test('換職業：各穿各的，金幣、藥水與裝備共用', () => {
  const loadout = new Loadout();
  loadout.restore({ job: 'hero', members: { hero: { worn: { body: 'body_cloth', main: 'sword_wood' } } }, gold: 10, keys: 0, potions: { health: 0, mana: 0 }, owned: ['sword_wood', 'shield_iron'] });
  loadout.setJob('warrior');
  assert.equal(loadout.job, 'hero', '還沒加入，不能換');
  loadout.join('warrior', { body: 'body_cloth', main: 'sword_wood' });
  loadout.join('archer', { body: 'body_cloth', main: 'bow_short', off: 'arrow_wood' });
  assert.deepEqual([loadout.joined, loadout.job], [['hero', 'warrior', 'archer'], 'hero']);
  loadout.setJob('warrior');
  assert.deepEqual([loadout.worn, loadout.gear.health, loadout.gear.attack, loadout.gear.skills], [{ body: 'body_cloth', main: 'sword_wood' }, 125, 15, ['warcry']]);
  loadout.wear('shield_iron');
  loadout.gold = 3;
  loadout.setJob('archer');
  assert.deepEqual([loadout.worn, loadout.gold, loadout.gear.arrow], [{ body: 'body_cloth', main: 'bow_short', off: 'arrow_wood' }, 3, { damage: 10, range: 6 }]);
  const again = new Loadout();
  again.restore(parseSave(serialize(saveOf(loadout)), [level]));
  assert.deepEqual([again.saved, again.job], [loadout.saved, 'archer']);
  again.setJob('hero');
  assert.deepEqual([again.worn, again.owns('shield_iron')], [{ body: 'body_cloth', main: 'sword_wood' }, true]);
  again.trial = true;
  again.setJob('mage');
  assert.deepEqual([again.job, again.member], ['mage', 'hero'], '測試場的職業和自己的進度分開');
});

// ── 第 9A～12B 關 ──

/**
 * 照一串代號操作：K 找最近的打到倒、N 找最近的打幾下、RLUD 移動幾步、J 往前跳、P 喝生命藥水、B 面向最近的敵人並舉盾、W 等待。
 * 回傳結果與剩下的生命。
 */
function follow(data: LevelData, gear: Partial<Gear>, script: string): string {
  const world = new World(data, gear);
  const WAYS = { R: 'right', L: 'left', U: 'up', D: 'down' } as const;
  try {
    for (const [, code, count] of script.matchAll(/([A-Z])(\d*)/g)) {
      const times = Number(count || 1);
      const enemy = 'KNB'.includes(code!) ? world.findEnemy()! : null;
      if (code === 'K') while (world.entity(enemy!.id)!.health > 0) world.attack(enemy!.id);
      else if (code === 'N') for (let n = 0; n < times; n++) world.attack(enemy!.id);
      else if (code === 'B') { world.lookAt(enemy!.id); world.shieldBlock(); }
      else if (code === 'J') world.jumpForward();
      else if (code === 'P') world.usePotion('health');
      else if (code === 'S') world.useItem('smoke');
      else if (code === 'W') world.wait(times);
      else for (let n = 0; n < times; n++) world.move(WAYS[code as keyof typeof WAYS]);
    }
  } catch (e) { if (!(e instanceof WorldEndedError)) throw e; }
  return `${world.outcome} ${world.hero.health}`;
}
const DRESSED = { head: 'head_leather', off: 'shield_wood' };

test('第 9～12 關 A 線：硬打會倒下，躲開、舉盾、喝藥水或買裝備才過得去', () => {
  const nine = (gear: Partial<Gear>, script: string) => follow(course('v1-09a'), gear, script);
  assert.deepEqual([nine(huntGear({}), 'K K K K R9'), nine(huntGear(DRESSED), 'K K K K R9'), nine(huntGear({}, 1), 'K K K K P R9'), nine(huntGear({}), 'K K N L1 N3 N L1 N3 R9')], ['won 30', 'won 37', 'won 80', 'won 100']);
  const seen = new World(course('v1-09a'), { ...huntGear({}), skills: ['inspect'] });
  assert.equal(seen.castSkill('inspect', seen.findEnemy()!.id), true);
  assert.equal(seen.hero.health, 100, '第一隻夠遠，看完還沒被打');
  const stairs = (gear: Partial<Gear>, step: string) => follow(course('v1-10a'), gear, 'D1 ' + `${step} R1 D1 `.repeat(3));
  assert.deepEqual([stairs(huntGear({}), 'N4'), stairs(huntGear(DRESSED), 'N4'), stairs(huntGear({ off: 'shield_wood' }), 'N1 B N3'), stairs(huntGear({}), 'N1 L1 N3')], ['lost 0', 'won 3', 'won 100', 'won 100']);
  assert.equal(follow(course('v1-10a'), huntGear({}, 1), 'D1 N4 R1 D1 P N4 R1 D1 N4 R1 D1'), 'won 30');
  const gloves = { gloves: 'gloves_leather' };
  const eleven = (gear: Partial<Gear>, script: string) => follow(course('v1-11a'), gear, script);
  assert.deepEqual([eleven(huntGear(gloves), 'K K K K R9'), eleven(huntGear({ ...gloves, ...DRESSED }), 'K K K K R9'), eleven(huntGear(gloves, 1), 'K K K P K R9'), eleven(huntGear(gloves), 'N L1 N3 K N L1 N3 N L1 N3 R9')], ['won 13', 'won 21', 'won 63', 'won 100']);
});

test('第 9～12 關 B 線：硬打會倒下，躲開、喝藥水或買裝備才過得去', () => {
  const shoes = { shoes: 'shoes_normal' };
  const nine = (gear: Partial<Gear>, script: string) => follow(course('v1-09b'), gear, script);
  assert.deepEqual([nine(huntGear(shoes), 'R1 J K R1 J K R9'), nine(huntGear({ ...shoes, ...DRESSED }), 'R1 J K R1 J K R9'), nine(huntGear(shoes, 1), 'R1 J K R1 J N4 P K R9'), nine(huntGear(shoes), 'R1 J N D1 N3 R1 J N D1 N2 D1 N2 D1 N3 R9')], ['lost 0', 'won 3', 'won 45', 'won 100']);
  const ten = (gear: Partial<Gear>, script: string) => follow(course('v1-10b'), gear, script);
  const hard = 'D2 R1 K U2 R2 D1 K D3 R2 U1 K U3 R1';
  assert.deepEqual([ten(huntGear({}), hard), ten(huntGear(DRESSED), hard), ten(huntGear({}, 1), 'D2 R1 K U2 R2 D1 K P D3 R2 U1 K U3 R1'), ten(huntGear({}), 'D2 R1 N L1 N3 U2 R2 D1 N U1 N3 D3 R2 U1 N D1 N3 U3 R1')], ['lost 0', 'won 3', 'won 45', 'won 100']);
  const maze = new World(course('v1-10b'), { ...huntGear({}), keys: 1 });
  for (const way of ['down', 'down', 'down', 'down', 'right'] as const) maze.move(way);
  assert.equal(maze.openChest(maze.findItem()!.id), true);
  const eleven = (gear: Partial<Gear>, script: string) => follow(course('v1-11b'), gear, script);
  assert.deepEqual([eleven(huntGear({ off: 'shield_wood' }), 'U1 R3 B R2 B K D3 R2'), eleven(huntGear({}), 'U1 R6 K D3 R2'), eleven(huntGear({}), 'D2 R6 U3 K D3 R2')], ['won 100', 'won 88', 'won 100'], '上路舉盾、上路直衝、下路繞過去');
  const twelve = (gear: Partial<Gear>, script: string) => follow(course('v1-12b'), gear, script);
  assert.deepEqual([twelve(huntGear({}), 'K D1 R3 K R1 U3 K D3 R2'), twelve(huntGear(DRESSED), 'K D1 R3 K R1 U3 K D3 R2'), twelve(huntGear({}, 1), 'K P D1 R3 K R1 U3 K D3 R2')], ['won 18', 'won 26', 'won 68']);
});

test('裝備寶箱：前一關出口給下一關要用的；整份存檔一次，已經有的改給金幣，拒絕舊存檔補發', () => {
  const ids = readdirSync(new URL('../levels/', import.meta.url)).filter((f) => f.startsWith('v1-')).map((f) => f.replace('.json', ''));
  const levels = ids.map(course);
  const chests = Object.fromEntries(levels.filter((l) => l.gearChest).map((l) => [l.id, l.gearChest!]));
  assert.deepEqual(Object.values(chests).flatMap((c) => c.was ?? []), ['head_leather', 'shield_wood']);
  assert.deepEqual(Object.fromEntries(Object.entries(chests).map(([id, { was, ...now }]) => [id, now])), {
    'v1-05': { items: ['sword_wood'] }, 'v1-08': { items: ['shoes_normal'] }, 'v1-09a': { items: ['amulet_health_small'] }, 'v1-10a': { keys: 3 },
    'v1-11a': { items: ['gloves_leather'] }, 'v1-camp': { keepsake:'crown' }, 'v1-09b': { items: ['ring_mana'], keys: 1 }, 'v1-10b': { items: ['amulet_guard_small'] },
    'v1-13a': { items: ['scroll_light'] }, 'v1-14a': { items: ['ring_power'] },
  });
  // 每一關要用的，都在某個寶箱裡（木盾要自己到村莊買）；出口沒有金幣堆
  for (const l of levels) for (const item of l.uses?.items ?? []) if (item !== 'shield_wood') assert.ok(levels.some((from) => [...from.gearChest?.items ?? [], ...from.reward?.items ?? []].includes(item)), item);
  for (const l of levels) if (l.gearChest) assert.ok(!l.coins?.some((c) => c.x === l.goal.x && c.y === l.goal.y), l.id);
  // 第 9 關起，一枚金幣都改成錢堆
  assert.deepEqual(['v1-09a', 'v1-10a', 'v1-11a', 'v1-09b', 'v1-10b', 'v1-11b', 'v1-12a', 'v1-12b'].map(course).map((l) => l.reward!.gold! + (l.coins ?? []).filter((c) => !c.hidden).reduce((sum, c) => sum + c.gold, 0)), [70, 30, 70, 70, 30, 260, 50, 90]);

  // 過關才打開；findItem 不會找到它
  const run = (data: LevelData) => { const world = walkThrough({ ...data, enemies: [] }, {}, ['right', 9]); return world.frames.at(-1)!.events?.filter((e) => e.kind === 'gear').length ?? 0; };
  assert.deepEqual([run(course('v1-09a')), run({ ...course('v1-09a'), gearOpened: true }), new World(course('v1-09a')).findItem()], [1, 0, null]);
  assert.equal(walkThrough(course('v1-09a'), {}, ['right', 1]).frames.some((f) => f.events?.some((e) => e.kind === 'gear')), false);

  // 護手直接換上新的；已經有的改給金幣；重玩不再給
  const loadout = new Loadout();
  const cleared = new Set<string>();
  assert.deepEqual(settleReward(course('v1-09a'), cleared, loadout, 20).gear, { keys: 0, items: [{ id: 'amulet_health_small', worn: true, gold: 0 }] });
  assert.deepEqual([settleReward(course('v1-10a'), cleared, loadout, 20).gear, loadout.worn.gloves, loadout.usable], [{keys:3,items:[]}, undefined, []]);
  loadout.gain('amulet_guard_small');
  const before = loadout.gold;
  assert.deepEqual([settleReward(course('v1-10b'), cleared, loadout, 20).gear!.items, loadout.gold - before], [[{ id: 'amulet_guard_small', worn: false, gold: 50 }], 80]);
  settleReward(course('v1-10b'), cleared, loadout, 20);
  settleReward(course('v1-09b'), cleared, loadout, 20);
  settleReward(course('v1-09b'), cleared, loadout, 20);
  assert.deepEqual([loadout.gold - before, loadout.keys], [110, 4]);

  // 第 7 版以前：還沒進去拿過的才補，讀過一次就不再補
  const old = { ...saveOf(new Loadout()), game: 'python-adventure', version: 7, cleared: ['v1-05', 'v1-08', 'v1-09a', 'v1-09b', 'v1-10b'], gifts: ['v1-09a', 'v1-09b'], owned: ['glasses_near', 'shoes_normal', 'shield_wood'], gold: 10 };
  for(const version of [7,8,9]) assert.throws(()=>parseSave(JSON.stringify({...old,version}),levels),/舊版遊戲/);
  const rest=parseSave(JSON.stringify({...old,version: 13,owned:[...old.owned,'gloves_cloth','ring_mana']}),levels);
  const packed=new Loadout();
  packed.restore(rest,earnedItems(levels,rest.cleared));
  assert.ok(packed.owns('ring_mana'));
  // 改版以前過 9A、10B 的存檔：皮帽、木盾都留著；改版後才過的只有小飾品
  const gearOf = (events: string[]) => earnedItems(levels, ['v1-09a', 'v1-10b'], [], new Set(events));
  assert.deepEqual(gearOf([]), ['amulet_health_small', 'head_leather', 'amulet_guard_small', 'shield_wood']);
  assert.deepEqual(gearOf(['new-gear-v1-09a', 'new-gear-v1-10b']), ['amulet_health_small', 'amulet_guard_small']);
  // 兩格飾品都滿了就放背包，不換掉身上的
  const fullUp = new Loadout();
  for (const id of ['amulet_adventurer', 'glasses_near']) { fullUp.gain(id); fullUp.fillSlot(id); }
  assert.deepEqual([settleReward(course('v1-09b'), new Set(), fullUp, 20).gear!.items, fullUp.worn.accessory1, fullUp.worn.accessory2, fullUp.keys], [[{ id: 'ring_mana', worn: false, gold: 0 }], 'amulet_adventurer', 'glasses_near', 1]);
  assert.equal(parseSave(serialize(rest),levels).gold,10);
  const again = new Loadout();
  again.restore(rest, earnedItems(levels, rest.cleared));
  assert.deepEqual(['sword_wood', 'glasses_near', 'shoes_normal', 'gloves_cloth', 'shield_wood'].map((id) => again.owns(id)), Array(5).fill(true));
});

test('滿血獎勵：每關一次 30 金幣，重玩可以補領，存檔保留；哪些關卡有', () => {
  const levels = readdirSync(new URL('../levels/', import.meta.url)).map((f) => course(f.replace('.json', '')));
  assert.deepEqual(levels.filter((l) => l.fullHealthBonus).map((l) => [l.id, l.fullHealthBonus]), ['v1-08', 'v1-09a', 'v1-09b', 'v1-09c-1', 'v1-09c-2', 'v1-09c-3', 'v1-09c-4', 'v1-09c-5', 'v1-10a', 'v1-10b', 'v1-11a', 'v1-11b', 'v1-12b', 'v1-13a', 'v1-14a', 'v1-camp', ...[1, 2, 3, 4, 5, 6].map((n) => `v1-thief-${n}`)].map((id) => [id, 30]));
  const [loadout, perfect] = [new Loadout(), new Set<string>()];
  const nine = course('v1-09a');
  assert.deepEqual([settlePerfect(nine, false, loadout, perfect), settlePerfect(nine, true, loadout, perfect), settlePerfect(nine, true, loadout, perfect), settlePerfect(course('v1-05'), true, loadout, perfect)], [0, 30, 0, 0]);
  assert.equal(loadout.gold, 30);
  const save = parseSave(serialize(saveOf(loadout, { perfect: [...perfect, 'unknown'], talks: { granny: 21, 'No!': 3 } })), levels);
  assert.deepEqual([save.perfect, save.talks, save.gold], [['v1-09a'], { granny: 21 }, 30]);
});

test('近視眼鏡改在村長家拿：V1.0 過了第 8 關的留著，沒過的到村長家拿一次；都不重複給', () => {
  const levels = readdirSync(new URL('../levels/', import.meta.url)).map((f) => course(f.replace('.json', '')));
  const old = (cleared: string[], extra = {}) => parseSave(JSON.stringify({ ...saveOf(new Loadout()), game: 'python-adventure', version: 13, cleared, ...extra }), levels);
  const [passed, fresh] = [old(['v1-08'], { owned:['glasses_near'], events: ['village-elder', 'goblin-hunt', 'goblin-hunt-1', 'goblin-hunt-2'], gold: 80 }), old(['v1-07'])];
  assert.deepEqual([passed.owned.filter((id) => id === 'glasses_near'), passed.gold, roundsDone(new Set(passed.events)), fresh.owned], [['glasses_near'], 80, 2, []]);
  const again = parseSave(serialize(passed), levels);
  assert.deepEqual([again.owned, again.gold], [passed.owned, 80]);
  const loadout = new Loadout();
  const cleared = new Set<string>();
  const chief = course('v1-chief');
  assert.deepEqual([settleReward(chief, cleared, loadout, CLEAR_GOLD).first, settleReward(chief, cleared, loadout, CLEAR_GOLD).first, loadout.gold, loadout.owns('glasses_near')], [true, false, 0, true]);
  assert.ok(earnedItems(levels, cleared).includes('glasses_near'));
});

test('村長家：走到旁邊說對密語才過關；太遠或說錯時有人回答，程式照常繼續', () => {
  const chief = course('v1-chief');
  const run = (script: (world: World) => void, data = chief) => {
    const world = new World(data);
    try { script(world); } catch (e) { if (!(e instanceof WorldEndedError)) throw e; }
    const said = world.frames.flatMap((f) => f.events ?? []);
    const spoken = soundCues(new Timeline(world.frames), { password:'眼睛亮晶晶', speaker:'mage' }).filter(c=>c.words);
    assert.deepEqual(spoken.map(c=>c.words), [['mage','眼睛亮晶晶']]);
    return [world.outcome, said.filter((e) => e.kind === 'reply').map((e) => e.text), said.filter((e) => e.kind === 'gear').length];
  };
  const near = (world: World) => { for (let i = 0; i < 6; i++) world.move('right'); };
  assert.deepEqual(run((w) => { near(w); w.say('  眼睛亮晶晶 '); }), ['won', [], 1]);
  assert.deepEqual(run((w) => { w.say('眼睛亮晶晶'); near(w); w.say('眼睛亮晶'); w.move('right'); }), ['running', ['你說什麼？站太遠了，我聽不到！', '不對不對，密語不是這樣說的！'], 0]);
  assert.deepEqual(run((w) => { near(w); w.say('眼睛亮晶晶'); }, { ...chief, gearOpened: true }), ['won', [], 0]);
});

test('村民說話：依句數輪流，第 20 次玩笑、第 21 次彩蛋，之後彩蛋排最後；村長與國王只輪流', () => {
  const data = JSON.parse(readFileSync(new URL('../data/villagers.json', import.meta.url), 'utf8')) as VillagerData;
  assert.deepEqual(data.people.map((p) => [p.id, p.lines.length]), [['granny', 7], ['kid', 8], ['uncle', 7], ['guard', 7], ['cook', 8]]);
  for (const { id, lines, tease, egg } of data.people) {
    const said = Array.from({ length: 60 }, (_, i) => chatWith(data, id, i + 1).slice(1));
    assert.deepEqual(said.slice(0, 19), Array.from({ length: 19 }, (_, i) => lines[i % lines.length]), id);
    assert.deepEqual(said.slice(19, 21), [[tease], id === 'guard' ? egg.slice(0, 1) : egg]);
    const round = [...lines, id === 'guard' ? egg.slice(0, 1) : egg]; // 衛兵的例子要有招式可以寫
    assert.deepEqual(said.slice(21), Array.from({ length: 39 }, (_, i) => round[i % round.length]));
  }
  assert.deepEqual(['holyslash', 'warcry'].map((skill) => chatWith(data, 'guard', 21, skill)[2]), ['hero.canCast("holyslash")', 'hero.canCast("warcry")']);
  for (const id of ['elder', 'king']) assert.deepEqual([1, 2, 3, 4, 20, 21].map((n) => chatWith(data, id, n)[1]), [0, 1, 2, 0, 1, 2].map((i) => data.idle[id]![i]![0]));
  // 每個人都走得到，而且只住在一個地方
  for (const [place, town] of [['village', village], ['castle', castle]] as const) {
    const lived = settle(town, place, data.people);
    assert.equal(lived.places.length, town.places.length + data.people.filter((p) => p.place === place).length);
    for (const { point } of lived.places) { const walker = new Walker(lived); walker.goTo(point); walker.step(Infinity); assert.deepEqual(walker.at, lived.points[point]); }
  }
  assert.deepEqual(pick(village.places.find((p) => p.id === 'elder')!.rules, new Set(['village-elder', 'goblin-hunt', 'goblin-hunt-5', 'goblin-hunt-paid'])), { when: 'goblin-hunt-paid', chat: 'elder', then:'v1-chief' });
});

test('掉落物：第 8 關的錢袋、討伐第五次的褲子跟著錢袋，都是走過去或過關時撿起', () => {
  const world = act(course('v1-09c-5'), { attack: 100, health: 999 }, ['hit', 'g1'], ['hit', 'g3'], ['hit', 'g4'], ['hit', 'g5']);
  const drops = world.frames.flatMap((f) => f.events ?? []).filter((e) => e.kind === 'drop');
  assert.deepEqual(drops.map(({ gold, item }) => [gold, item]), [[200, 'elder_pants']]);
  const end = new Timeline(world.frames, world.tick, { won: true });
  assert.equal(end.groundAt(end.lastTick).held?.kind, 'item', '最後高舉著褲子');
});

test('錢的名稱：每一關的掉落、撿取與台詞，都和圖、面額相符', () => {
  const names = { coin: '金幣', pile: '錢堆', pouch: '錢袋' };
  assert.deepEqual([WORTH, [2, 20, 200].map(moneyOf), [2, 20, 200].map(moneyName)], [{ coin: 2, pile: 20, pouch: 200, chest: 500 }, ['coin', 'pile', 'pouch'], Object.values(names)]);
  const dropped: string[] = [];
  for (const file of readdirSync(new URL('../levels/', import.meta.url))) {
    const text = readFileSync(new URL(`../levels/${file}`, import.meta.url), 'utf8');
    const raw = JSON.parse(text) as LevelFile;
    const data = priced(raw);
    raw.coins?.forEach(({ kind }, i) => assert.equal(moneyName(data.coins![i]!.gold), names[kind], file));
    raw.enemies.forEach(({ drop }, i) => {
      if (!drop) return;
      // 把這個敵人搬到勇者旁邊打倒，看頭上跳出什麼字
      const foe = { ...data.enemies[i]!, patrol: [[2, 1]] as Cell[] };
      const world = new World({ ...data, tiles: ['#####', '#...#', '#####'], hero: { x: 1, y: 1, health: 100 }, goal: { x: 3, y: 1 }, coins: [], chests: [], enemies: [foe] }, { attack: 9999 });
      world.attack(foe.id);
      world.wait(1);
      const show = new BattleShow(new Timeline(world.frames, world.tick));
      const words = new Set(Array.from({ length: world.tick + 1 }, (_, t) => show.at(t).popups.map((p) => p.text)).flat());
      assert.deepEqual([...words].filter((w) => w.startsWith('掉了')), [`掉了${names[drop]}！`], file);
      const replay = new World({ ...data, takenDrops: [foe.id], tiles: ['#####', '#...#', '#####'], hero: { x: 1, y: 1, health: 100 }, goal: { x: 3, y: 1 }, coins: [], chests: [], enemies: [foe] }, { attack: 9999 });
      replay.attack(foe.id);
      replay.wait(1);
      assert.deepEqual(replay.frames.map(f=>({...f,events:f.events??[]})),
        world.frames.map(f=>({...f,events:(f.events??[]).filter(e=>e.kind!=='drop')})),file);
      dropped.push(`${raw.id} ${names[drop]}`);
    });
    // 台詞、目標與提示提到的，這一關真的有；盜賊關說的是勇者自己的錢袋
    const kinds = new Set([...raw.coins ?? [], ...raw.enemies.map(({ drop }) => ({ kind: drop }))].map(({ kind }) => kind));
    for (const kind of ['pile', 'pouch'] as const) if (text.includes(names[kind]) && raw.id !== 'v1-camp') assert.ok(kinds.has(kind), `${file} 提到${names[kind]}`);
  }
  assert.deepEqual(dropped, ['v1-08 錢袋', 'v1-09c-5 錢袋', 'v1-12b 錢袋']);
});

/** 看得到就照節奏打，看不到就往右走；teaches 為盜賊關要教的寫法 */
function camp(gear: Partial<Gear>, rhythm: 'hard' | 'step' | 'block' | 'shoot' | 'rush', change: Partial<Foe> = {}): World {
  const data = course('v1-camp');
  const world = new World({ ...data, enemies: [{ ...data.enemies[0]!, ...change }] }, gear);
  try {
    while (true) {
      const { hero } = world;
      const enemy = world.findEnemy();
      if (rhythm === 'rush' && world.commands.some(c=>c.name==='attack')) world.move('right');
      else if (!enemy) {
        if (hero.potions!.health && hero.health <= hero.maxHealth - 50) world.usePotion('health');
        else if (hero.x < 8) world.move('right');
        else world.wait(0.5);
      } else if (rhythm === 'shoot') world.shootArrow(enemy.id);
      else {
        if (rhythm === 'block') { world.shieldBlock(); world.shieldBlock(); }
        world.attack(enemy.id);
        if (rhythm === 'step') world.move('left');
      }
    }
  } catch (e) { if (!(e instanceof WorldEndedError)) throw e; }
  return world;
}

test('盜賊關：比較硬打、躲開、舉盾、喝藥水、買裝備和換職業', () => {
  const gloves = { gloves: 'gloves_leather' };
  const bow = { ...gloves, main: 'bow_short', off: 'arrow_wood' };
  const end = (...args: Parameters<typeof camp>) => { const { outcome, hero } = camp(...args); return outcome === 'won' ? hero.health : outcome; };
  assert.deepEqual([
    end(huntGear(gloves), 'hard'), end(huntGear(gloves), 'step'), end(huntGear({ ...gloves, ...DRESSED }), 'hard'), end(huntGear({ ...gloves, ...DRESSED }), 'block'), end(huntGear(gloves, 1), 'hard'), end(huntGear({ ...gloves, main: 'sword_iron' }), 'hard'),
    end(huntGear(gloves, 0, 'warrior'), 'hard'), end(huntGear(gloves, 0, 'warrior'), 'step'), end(huntGear(bow, 0, 'archer'), 'hard'), end(huntGear(bow, 0, 'archer'), 'shoot'), end(huntGear(bow, 0, 'archer'), 'step'),
    end(huntGear({ ...bow, head: 'head_leather' }, 1, 'archer'), 'hard'), end(huntGear({ ...bow, head: 'head_leather' }, 1, 'archer'), 'shoot'),
  ], ['lost', 100, 'lost', 105, 'lost', 'lost', 22, 125, 'lost', 'lost', 85, 'lost', 'lost']);
});

test('盜賊的煙霧：躲起來時找不到也打不到，跨過兩個門檻只丟一次，不和勇者同格；生命見底是認輸', () => {
  const data = course('v1-camp');
  const near = (change: Partial<Foe> = {}) => new World({ ...data, enemies: [{ ...data.enemies[0]!, patrol: [[2, 3]], damage: 0, ...change }] }, { ...huntGear({}), attack: 45 });
  const world = near();
  const thief = (w: World) => w.entity('thief')!;
  world.attack('thief');
  assert.equal(thief(world).action,'prepare');
  while (!thief(world).unseen) world.wait(0.5);
  assert.deepEqual([thief(world).health, world.findEnemy()], [75,null]);
  const from = world.tick;
  world.attack('thief'); // 揮空，不報錯
  assert.deepEqual([world.tick - from, thief(world).health], [10, 75]);
  while (!world.findEnemy()) world.wait(0.5);
  assert.deepEqual([[thief(world).x, thief(world).y], thief(world).health], [[2, 3], 75], '走回相鄰格');
  // 勇者站在要出現的那一格，改到別格
  const blocked = near();
  blocked.attack('thief');
  while (!thief(blocked).unseen) blocked.wait(.5);
  blocked.hero.x = 5;
  while (!blocked.findEnemy()) blocked.wait(0.5);
  assert.notEqual(blocked.entity('thief')!.x, 5);
  // 一次跨過 80 和 40
  const big = near({ health: 80 + 1 });
  big.attack('thief');
  while (!thief(big).unseen) big.wait(.5);
  assert.equal(big.frames.flatMap((f) => f.events ?? []).filter((e) => e.kind === 'smoke').length, 1);
  while (!big.findEnemy()) big.wait(0.5);
  assert.equal(thief(big).health, 36);
  big.move('right');
  while (big.outcome === 'running' && thief(big).health > 0) big.attack('thief');
  assert.deepEqual([thief(big).action, big.outcome], ['surrender', 'running'], '認輸後還要走到寶箱');
});

test('盜賊加入：從 12A 接續；硬打倒下，舊打法失敗，先打一再打三退一可贏', () => {
  const tavern = JSON.parse(readFileSync(new URL('../map/tavern.json', import.meta.url), 'utf8')) as { people: { job: Job; wear: Record<string, string>; after?: string }[] };
  const { wear, after } = tavern.people.find((p) => p.job === 'thief')!;
  assert.deepEqual([after, course('v1-camp').joins!.job], ['v1-camp', 'thief']);
  const loadout = new Loadout();
  loadout.join('thief', wear);
  loadout.setJob('thief');
  assert.deepEqual([loadout.job, loadout.gear.health, loadout.gear.attack], ['thief', 95, 11]);
  assert.deepEqual(['K', 'N9 L1 K'].map((script) => follow(course('v1-12a'), loadout.gear, script)), ['lost 0', 'lost 0']);
  assert.equal(follow(course('v1-12a'),loadout.gear,'N1 '+'N3 L1 '.repeat(7)),'won 5');
  loadout.potions.health = 1;
  assert.equal(follow(course('v1-12a'), loadout.gear, 'N3 L1 P N3 L1 N3 L1 N1 L1 N3'), 'running 95');
});

const thiefGear = (smoke: number, health = 0): Gear => {
  const loadout = new Loadout();
  loadout.join('thief', { body: 'body_cloth', main: 'dagger' });
  loadout.setJob('thief');
  Object.assign(loadout.potions, { health, smoke });
  return loadout.gear;
};
test('煙霧彈：驗算巨魔與強敵（躲著打頭目為兩倍）', () => {
  const troll = course('v1-12a');
  assert.deepEqual(['K', 'N9 S K', 'N3 S N5 S K', 'N9 S P K'].map((script) => follow(troll, thiefGear(2, 1), script)), ['lost 0', 'lost 0', 'won 5', 'won 25']);
  const strong = { ...troll, enemies: [{ ...troll.enemies[0]!, health: 80, damage: 35 }] };
  assert.deepEqual(['K', 'N3 S K', 'W2 R1 S N2 S K', 'N3 S P K'].map((script) => follow(strong, thiefGear(2, 1), script)), ['won 25', 'won 60', 'won 95', 'won 95']);
});

test('煙霧彈：2 回合內敵人找不到；自己出手就現身，走路不會；只有盜賊會丟，用完會提醒', () => {
  const gear = { ...thiefGear(2), attack: 1, health: 100 };
  const open = (extra: Partial<Gear> = {}, foe: Partial<Foe> = {}) => new World({ ...clearing(gear, [['a', 6, 3]]).level, enemies: [{ id: 'a', name: 'a', health: 100, damage: 10, defense: 0, patrol: [[6, 3]] as Cell[], chase: true, attack: 'instant', ...foe }] }, { ...gear, ...extra });
  const world = open();
  assert.equal(world.useItem('smoke'), true);
  assert.deepEqual([world.tick, world.hero.unseen, world.hero.potions!.smoke, world.hero.mana, [...world.drunk]], [10, true, 1, thiefGear(0).mana, ['smoke']]);
  world.wait(2);
  assert.deepEqual([world.tick, world.hero.unseen, world.hero.health], [50, undefined, 100], '2 回合後才看得到，這段時間沒受傷');
  world.wait(3);
  assert.ok(world.hero.health < 100, '之後又會找過來');

  const walking = open({}, { damage: 0 });
  walking.useItem('smoke');
  walking.move('left');
  assert.equal(walking.hero.unseen, true);
  walking.useItem('smoke');
  assert.deepEqual([walking.hero.potions!.smoke, walking.hero.unseen], [0, true]);
  assert.throws(() => walking.useItem('smoke'), /身上沒有煙霧彈了。可以到商店買。/);
  walking.attack('a');
  assert.equal(walking.hero.unseen, undefined);

  // 丟到一半被打中：中斷，煙霧彈還在
  const stopped = Array.from({ length: 12 }, (_, delay) => {
    const hit = open({}, { patrol: [[5, 3]] });
    for (let i = 0; i < delay * 3; i++) hit['advance'](); // 敵人都在半回合的整數倍打到，錯開才會打在途中
    return [hit.useItem('smoke'), hit.hero.potions!.smoke, hit.hero.unseen];
  });
  assert.ok(stopped.some(([thrown]) => !thrown));
  for (const [thrown, left, unseen] of stopped) assert.deepEqual([left, unseen], thrown ? [1, true] : [2, undefined]);

  assert.throws(() => open({ bomber: false }).useItem('smoke'), /煙霧彈只有盜賊會用。/);
  assert.throws(() => open().useItem('bomb'), /沒有「bomb」這種道具/);
  const again = open();
  again.useItem('smoke');
  again.move('left');
  assert.deepEqual(replay(again.level, again.commands, gear).frames, again.frames);
});

test('煙霧彈：盜賊加入後才上架，40 金幣、最多 2 個；只有盜賊上場時列出；過關才扣，存檔保留', () => {
  const stock = (...members: string[]) => stockOnShelves(village, new Set(), members, jobsOf).has('smoke_bomb');
  assert.deepEqual([stock('hero', 'warrior'), stock('hero', 'thief')], [false, true]);
  const loadout = new Loadout();
  loadout.gold = 100;
  loadout.join('thief', { main: 'dagger' });
  assert.equal(loadout.potions.smoke,2);
  settlePotions(['smoke','smoke'],loadout);
  loadout.join('thief',{main:'dagger'});
  assert.equal(loadout.bombs,0);
  const bomb = good('smoke_bomb')!;
  buy(bomb, loadout);
  buy(bomb, loadout);
  assert.deepEqual([loadout.gold, loadout.potions.smoke, stateOf(bomb, loadout).kind, loadout.bombs], [20, 2, 'full', 0]);
  loadout.setJob('thief');
  assert.deepEqual([loadout.bombs, loadout.gear.bomber], [2, true]);
  settlePotions(['smoke'], loadout);
  assert.equal(parseSave(serialize(saveOf(loadout)), []).potions.smoke, 1);
});


/** 空地上的幾隻不會動的敵人；勇者在 (4, 3) */
const clearing = (gear: Partial<Gear>, foes: [string, number, number, number?][], tiles = ['##########', '#........#', '#........#', '#........#', '#........#', '##########']) => new World({
  ...level, tiles, coins: [], obstacles: undefined, hero: { x: 4, y: 3, health: 100 }, goal: { x: 8, y: 4 },
  enemies: foes.map(([id, x, y, defense = 0]) => ({ id, name: id, health: 100, damage: 0, defense, patrol: [[x, y]] as Cell[] })),
}, gear);
const healthOf = (world: World) => Object.fromEntries(world.level.enemies.map(({ id }) => [id, world.entity(id)!.health]));

test('聖光波：面前 2 格內全部打中，不扣防禦；牆後打不到；不在直線 2 格內就提示，不花時間', () => {
  const gear = { attack: 17, mana: 50, skills: ['lightwave' as const] };
  const world = clearing(gear, [['a', 5, 3, 9], ['b', 6, 3], ['c', 7, 3], ['d', 5, 2]]);
  assert.equal(world.castSkill('lightwave', 'b'), true);
  assert.deepEqual([healthOf(world), world.hero.mana, world.hero.facing, world.tick], [{ a: 73, b: 73, c: 100, d: 100 }, 45, 'right', 10]);
  for (const far of ['c', 'd']) assert.throws(() => world.castSkill('lightwave', far), /直線 2 格內/);
  assert.deepEqual([world.hero.mana, world.tick, world.countDown('lightwave')], [45, 10, 3]);
  const walled = clearing(gear, [['a', 4, 2], ['b', 4, 1]], ['##########', '#........#', '#...#....#', '#........#', '#........#', '##########']);
  assert.throws(() => walled.castSkill('lightwave', 'b'), /看不到/);
  assert.throws(() => clearing({}, [['a', 5, 3]]).castSkill('lightwave', 'a'), /要裝備聖劍/);
});

test('迴旋斬：打中身邊 8 格，扣防禦、吃戰吼加成；夾在兩面牆後的斜角打不到；身邊沒人照樣揮', () => {
  const gear = { attack: 24, mana: 50, skills: ['whirlwind' as const, 'warcry' as const] };
  const around: [string, number, number, number?][] = [['a', 3, 2], ['b', 5, 3, 4], ['c', 4, 4], ['far', 6, 3]];
  const world = clearing(gear, around);
  assert.equal(world.castSkill('whirlwind'), true);
  assert.deepEqual([healthOf(world), world.hero.mana], [{ a: 66, b: 70, c: 66, far: 100 }, 45]);
  const roaring = clearing(gear, around);
  roaring.castSkill('warcry');
  roaring.castSkill('whirlwind');
  assert.deepEqual(healthOf(roaring), { a: 54, b: 58, c: 54, far: 100 });
  const corner = clearing(gear, [['a', 3, 2], ['b', 5, 2]], ['##########', '#........#', '#...#....#', '#..#.....#', '#........#', '##########']);
  corner.castSkill('whirlwind');
  assert.deepEqual(healthOf(corner), { a: 100, b: 66 });
  const alone = clearing(gear, [['a', 8, 1]]);
  assert.deepEqual([alone.castSkill('whirlwind'), alone.hero.mana, healthOf(alone)], [true, 45, { a: 100 }]);
});

test('近戰招式跟著武器變：聖光斬加 20、聖光波加 10、迴旋斬加 10，戰吼只放大近戰攻擊；魔法固定', () => {
  const hit = (job: Job, main: string, skill: 'holyslash' | 'lightwave' | 'whirlwind' | 'fireball' | 'lightning' | 'freeze', { ring = false, roar = false } = {}) => {
    const loadout = new Loadout();
    if (job !== 'hero') { loadout.join(job, {}); loadout.setJob(job); }
    loadout.worn.main = main;
    const gear = { ...loadout.gear, attack: loadout.gear.attack + (ring ? ITEMS.ring_power!.attack! : 0), mana: 200, skills: [skill, 'warcry' as const] };
    const world = clearing(gear, [['a', job === 'mage' ? 8 : 5, 3]]); // 魔法離遠一點放，才不會被打斷
    world.hero.facing = 'right';
    if (roar) world.castSkill('warcry');
    if (skill === 'whirlwind') world.castSkill(skill); else world.castSkill(skill, 'a');
    world.wait(1);
    return 100 - world.entity('a')!.health;
  };
  assert.deepEqual(['sword_wood', 'sword_iron', 'sword_holy', 'sword_knight'].map((main) => hit('hero', main, 'holyslash')), [30, 35, 37, 40]);
  assert.equal(hit('hero', 'sword_holy', 'lightwave'), 27);
  assert.deepEqual([{}, { roar: true }, { roar: true, ring: true }].map((more) => hit('warrior', 'axe_quake', 'whirlwind', more)), [35, 47, 52]);
  assert.deepEqual((['fireball', 'lightning', 'freeze'] as const).map((skill) => hit('mage', 'staff_wood', skill, { ring: true })), [20, 80, 10]);
});

test('忍足：5 回合內不被發現、走過陷阱不觸發；出手就現身，荊棘照樣會痛', () => {
  const gear = { health: 100, mana: 50, attack: 10, skills: ['stealth' as const] };
  const rows = ['##########', '#........#', '#.^^*....#', '#........#', '#........#', '##########'];
  const world = new World({ ...level, tiles: rows, coins: [], obstacles: undefined, hero: { x: 1, y: 2, health: 100 }, goal: { x: 8, y: 4 }, hiddenTraps: [[1, 3]] as Cell[], enemies: [{ id: 'a', name: 'a', patrol: [[7, 2]] as Cell[], chase: true, health: 100, damage: 35 }] }, gear);
  assert.equal(world.castSkill('stealth'), true);
  assert.deepEqual([world.hero.unseen, world.hero.mana, world.countDown('stealth')], [true, 40, 8]);
  world.move('down');
  world.move('up');
  world.move('right');
  world.move('right');
  assert.equal(world.hero.health, 100, '看得到與看不到的陷阱都不觸發');
  world.move('right');
  const hurt = 100 - world.hero.health;
  assert.ok(hurt > 0, '荊棘照樣有效');
  world.wait(3);
  assert.equal(world.hero.unseen, undefined, '5 回合到了');
  world.move('left');
  assert.equal(world.hero.health, 100 - hurt - 20, '現身後陷阱還在');

  // 貼在敵人旁邊也不會被打；攻擊就現身
  const beside = clearing({ ...gear, health: 100 }, [['a', 6, 3]]);
  beside.castSkill('stealth');
  beside.wait(4);
  assert.deepEqual([beside.hero.unseen, beside.hero.health], [true, 100]);
  beside.attack('a');
  assert.equal(beside.hero.unseen, undefined);
  assert.throws(() => clearing({}, [['a', 5, 3]]).castSkill('stealth'), /要裝備影牙匕首/);
});

test('增強：5 回合內攻擊 +10、防禦 +3，重放只重新計時不疊加', () => {
  const world = clearing({ attack: 5, defense: 1, mana: 50, skills: ['empower' as const] }, [['a', 8, 1]]);
  const now = () => [world.hero.attack, world.hero.defense, world.hero.boosted];
  assert.equal(world.castSkill('empower'), true);
  assert.deepEqual([...now(), world.hero.mana, world.countDown('empower')], [15, 4, true, 40, 5]);
  world.wait(5);
  assert.deepEqual(now(), [5, 1, false]);
  world.castSkill('empower');
  world.wait(4.5);
  assert.deepEqual(now(), [15, 4, true]);
  world.wait(0.5);
  world.castSkill('empower');
  assert.deepEqual(now(), [15, 4, true], '不疊加');
});

test('連射：指定的敵人加另一個射得到的敵人，重跑結果相同；沒有別人就只射一箭；沒有箭不能用', () => {
  const gear = { mana: 50, sight: 6, arrow: { damage: 15, range: 4 }, skills: ['multishot' as const] };
  const foes: [string, number, number, number?][] = [['a', 6, 3, 5], ['b', 4, 1], ['c', 2, 3], ['d', 5, 4], ['far', 8, 1]];
  const shoot = () => { const world = clearing(gear, foes); assert.equal(world.castSkill('multishot', 'a'), true); return world; };
  const [one, two] = [shoot(), shoot()];
  assert.deepEqual(healthOf(one), healthOf(two));
  assert.deepEqual([Object.values(healthOf(one)).filter((health) => health < 100).length, healthOf(one).a, healthOf(one).far, one.hero.mana, one.tick, one.countDown('multishot')], [2, 90, 100, 45, 20, 1]);
  const single = clearing(gear, [['a', 6, 3]]);
  single.castSkill('multishot', 'a');
  assert.deepEqual(healthOf(single), { a: 85 });
  assert.throws(() => clearing(gear, foes).castSkill('multishot', 'far'), /箭最遠飛 4 格/);
  assert.throws(() => clearing({ ...gear, arrow: null }, foes).castSkill('multishot', 'a'), /要裝備箭/);
});

test('第 12B 關專用武器：每個職業第一次用自己過關各得一件，不重複；以前過關的讀檔時補上，不在商店賣', () => {
  const twelve = course('v1-12b');
  const loadout = new Loadout();
  loadout.join('warrior', {});
  assert.deepEqual(settleJobReward(twelve, new Set(), loadout), { item: 'sword_holy', first: true, worn: true });
  assert.deepEqual(loadout.gear.skills, ['lightwave']);
  assert.equal(settleJobReward(twelve, new Set(['v1-12b']), loadout)!.first, false);
  loadout.setJob('warrior');
  assert.equal(settleJobReward(twelve, new Set(), loadout)!.item, 'axe_quake');
  assert.deepEqual(earnedItems([twelve], ['v1-12b'], [['hero', new Set()], ['archer', new Set(['v1-12b'])]]), ['bow_gale']);
  assert.deepEqual(earnedItems([twelve], ['v1-12b'], [['thief', new Set(['v1-12b'])], ['monk', new Set(['v1-12b'])]]), ['dagger_shadow', 'scroll_holy']);
  for (const id of ['sword_holy', 'axe_quake', 'bow_gale', 'dagger_shadow', 'scroll_holy']) assert.ok(!GOODS.some((good) => good.id === id));
});

test('施法圖：舉起法杖後停住，技能發出那一刻才揮出去；魔法師與僧侶三個方向都有', () => {
  for (const job of ['mage', 'monk']) {
    const info: CharacterInfo = JSON.parse(readFileSync(new URL(`../../assets/characters/${job}/${job}.json`, import.meta.url), 'utf8'));
    for (const side of ['right', 'down', 'up'] as const) {
      const clip = info.animations.cast![side]!;
      const at = (raised: number, thrown?: number) => Sprite.prototype.castFrame(clip, raised, thrown);
      assert.deepEqual([at(0), at(8), at(39), at(40, 0), at(40, 8)], [0, clip.point! - 1, clip.point! - 1, clip.point, Math.min(clip.frames - 1, clip.point! + 2)]);
    }
  }
});

test('測試模式：跳到每個地方，進度都和正常玩到那裡一樣，讀回來不用再補東西', () => {
  const all = readdirSync(new URL('../levels', import.meta.url)).map((f) => JSON.parse(readFileSync(new URL(`../levels/${f}`, import.meta.url), 'utf8')) as LevelFile).map(priced);
  const road = new WorldRoute(mapNodes);
  const companions = ['tavern', 'castle', 'tower'].flatMap((town) => (JSON.parse(readFileSync(new URL(`../map/${town}.json`, import.meta.url), 'utf8')) as { people: JumpWorld['companions'] }).people);
  const isWalked = (id: string, job: Job) => {
    const [node, last] = [road.ofLevel(id), road.ofLevel(companions.find((c) => c.job === job)?.after ?? '')];
    return job !== 'hero' && !!node && (node.row < road.node('village').row || (!!last && (node===last || (node.line===(last.beside?road.node(last.beside):last).line && node.row <= last.row))));
  };
  const isBarred = (id: string, job: Job) => { const only = all.find((l) => l.id === id)?.only; return only !== undefined ? only !== job : job !== 'hero' && (road.ofLevel(id)?.row ?? Infinity) < road.node('village').row; };
  const world: JumpWorld = { route: road, levels: all, companions, isWalked, isBarred, village: { events: ['village-arrival', 'village-elder'], gifts: ['amulet_adventurer'], bounty: 500 }, quests: royal };
  const places = placesOf(world);
  assert.equal(places.length, road.nodes.filter((n) => n.place !== 'quest').length + 10 + 8 - 2 + 5 + 1); // 結局接在 15A 後面，另外算一個；盜賊之路有六關； 討伐有五次、村莊多酒館與村長家、城堡有四個請託，另外八種情況；門口的魔法師與路口的衛兵不算一個地方
  const at = (id: string, job: Job = 'hero', everyone = false) => {
    const place = places.find((p) => p.id === id || p.level?.id === id)!;
    const save = saveAt(world, place, { job, everyone, hero: 'hero' });
    const read = parseSave(serialize(save), all);
    assert.deepEqual(parseSave(serialize(read), all), read, `${id} ${job} 讀回來有變`);
    return read;
  };
  for (const place of places) for (const { id: job } of JOBS) if (canPlay(world, place, job)) for (const everyone of [false, true]) {
    const save = at(place.id, job, everyone);
    assert.equal(save.job, job, place.id);
    if (place.level) assert.equal(save.cleared.includes(place.level.id), isWalked(place.level.id, job), place.id);
    if (place.level) assert.ok(!save.members[job]!.cleared.includes(place.level.id), place.id);
  }
  assert.deepEqual([at('v1-01').gold, at('v1-01').cleared], [0, []]);
  assert.equal(at('village').gold, 794); // 第 1～8 關全部撿完
  assert.deepEqual(at('village').events, []);
  assert.deepEqual(at('v1-12a').cleared.slice(-4), ['v1-09a', 'v1-10a', 'v1-11a', 'v1-chief']);
  assert.deepEqual([at('v1-09a').owned.includes('glasses_near'), at('v1-09a').cleared.includes('v1-chief'), at('v1-12b').cleared.includes('v1-chief')], [false, true, false], '走 A 線以前先說過密語');
  assert.ok(!at('v1-12b').cleared.some((id) => id.endsWith('a')));
  assert.deepEqual([at('v1-10a').members.hero!.worn.gloves, at('v1-12a').members.hero!.worn.gloves], [undefined, 'gloves_leather']);
  for(const id of ['v1-13a','v1-13c']) assert.equal(at(id).members.hero!.worn.gloves,'gloves_leather',id);
  assert.deepEqual(Object.keys(at('v1-09a', 'archer').members), ['hero', 'archer']);
  assert.deepEqual(Object.keys(at('v1-12a', 'hero', true).members).sort(), ['archer', 'hero', 'thief', 'warrior']);
  assert.deepEqual([at('v1-13a').events.includes('tower-story'), at('v1-13a').events.includes('castle-king'), at('castle').events.includes('tower-story')], [true, true, false], '第 13A 關在聽完國王的話以後');
  assert.equal(roundsDone(new Set(at('v1-09c-4').events)), 3);
  const book = new Quests(royal, new Set(at('v1-13d').events));
  assert.deepEqual(royal.quests.map((q) => book.stateOf(q.level)), ['paid', 'paid', 'open', 'open']);
  assert.equal(at('v1-13d').gold, at('v1-13b').gold + 100);
  // 同一個地方的不同情況
  const worn = (id: string) => Object.values(at(id).members.hero!.worn).includes('glasses_near');
  assert.deepEqual(['v1-09a', 'packed-glasses', 'no-glasses'].map((id) => [worn(id), at(id).cleared.includes('v1-chief')] /* 過了那一關，讀檔時就在背包 */), [[true, true], [false, true], [false, false]]);
  assert.deepEqual([at('door-shut').events.includes('village-left'), at('door-open').events.includes('village-left'), at('door-open').cleared.includes('v1-chief')], [false, true, false]);
  assert.deepEqual([at('v1-09c-5').keys, at('hunt-key').keys, at('hunt-key').gold - at('v1-09c-5').gold], [0, 1, -10]);
  assert.deepEqual([roundsDone(new Set(at('hunt-won').events)), at('hunt-won').events.includes('goblin-hunt-paid'), at('hunt-paid').gold - at('hunt-won').gold], [5, false, 500]);
  const done = at('quests-paid');
  assert.ok(royal.quests.every((q) => new Quests(royal, new Set(done.events)).stateOf(q.level) === 'paid') && done.events.includes('quests-done') && 'monk' in done.members);
});

// ── 國王的請託 ──

const PARTY: Job[] = ['hero', 'warrior', 'archer', 'thief', 'monk'];
/** 剛加入時的裝備 */
function plainGear(job: Job, more: string[] = []): Gear {
  const loadout = new Loadout();
  const people = ['tavern', 'castle', 'tower'].flatMap((name) => (JSON.parse(readFileSync(new URL(`../map/${name}.json`, import.meta.url), 'utf8')) as { people: { job: Job; wear: Record<string, string> }[] }).people);
  const wear = people.find((p) => p.job === job)?.wear;
  if (wear) { loadout.join(job, wear); loadout.setJob(job); } else { loadout.gain('sword_wood'); loadout.wear('sword_wood'); }
  for (const id of more) { loadout.gain(id); loadout.fillSlot(id); }
  return loadout.gear;
}
/** 每個職業照同一個打法，剩下的生命；X 為倒下 */
const rest = (id: string, how: (world: World) => void, party = PARTY, more: string[] = []) => party.map((job) => {
  const gear = plainGear(job, more);
  const world = new World(course(id), job === 'hero' ? { ...gear, skills: ['holyslash'] } : gear);
  try { how(world); } catch (e) { if (!(e instanceof WorldEndedError)) throw e; }
  return world.outcome === 'won' ? world.hero.health : world.outcome === 'lost' ? 'X' : world.outcome;
}).join('/');
const smash = (world: World, id: string) => { while (world.entity(id)!.health > 0) world.attack(id); };
const hitAndRun = (world: World, id: string) => {
  while (world.entity(id)!.health > 0) {
    world.attack(id);
    if (world.entity(id)!.health > 0) { world.move('left'); world.attack(id); }
  }
};
/** 看得到就照 fight 打，看不到就往右走 */
const onward = (fight: (world: World, id: string) => void) => (world: World) => {
  while (true) {
    const enemy = world.findEnemy();
    if (enemy) fight(world, enemy.id); else world.move('right');
  }
};

test('第 12A 關：不用招式，數好次數就打得贏；一直揮劍會倒下', () => {
  /** a 打、b 退、w 等 0.5 回合、s 舉盾、p 喝藥水、r 往前；intro 只做一次，之後重複 loop */
  const beat = (loop: string, intro = '') => (world: World) => {
    const act = (step: string) => {
      const enemy = world.findEnemy()!;
      if (step === 'a') world.attack(enemy.id);
      else if (step === 'b') world.move('left');
      else if (step === 'w') world.wait(0.5);
      else if (step === 's') world.shieldBlock();
      else if (step === 'r') world.move('right');
    };
    for (const step of intro) act(step);
    while (true) for (const step of loop) act(step);
  };
  const troll = course('v1-12a');
  const hero = (how: (world: World) => void, worn: Record<string, string> = {}, potions = 0) => {
    const world = new World(troll, { ...huntGear(worn), potions: { health: potions, mana: 0 } });
    try { how(world); } catch (e) { if (!(e instanceof WorldEndedError)) throw e; }
    return [world.outcome, world.outcome === 'won' ? world.hero.health : world.entity('troll1')!.health];
  };
  const drinking = (world: World) => { while (true) { if (world.hero.health <= 50 && world.hero.potions!.health > 0) world.usePotion('health'); world.attack(world.findEnemy()!.id); } };
  assert.deepEqual([hero(beat('a')), hero(beat('aaaba')), hero(beat('wbaa', 'rr'))], [['lost', 110], ['lost', 50], ['lost', 50]]);
  assert.deepEqual([hero(drinking, {}, 1), hero(drinking, {}, 2)], [['lost', 130], ['lost', 130]]);
  assert.deepEqual([hero(beat('aas'), DRESSED), hero(beat('a'), { main: 'sword_iron' }), hero(beat('aaaba'), { main: 'sword_iron' })], [['lost', 10], ['lost', 60], ['won', 10]]);
  assert.deepEqual([rest('v1-12a', beat('a')), rest('v1-12a', beat('aaaba'))], ['X/X/X/X/X', 'X/35/X/X/X']);
  assert.throws(() => new World(troll, huntGear({})).castSkill('holyslash', 'troll1'), /還沒學會聖光斬。/);
});

test('第 13B 關：挑對門，留著兩隻守衛走到出口就過關；走錯門會倒下', () => {
  const through = (doors: [string, string], fight: typeof smash) => (world: World) => {
    world.move('up'); world.move('up');
    fight(world, doors[0]);
    while (world.hero.x < 5) world.move('right');
    if (doors[1] === 'guard4') for (let i = 0; i < 3; i++) world.move('down');
    fight(world, doors[1]);
    while (world.hero.x < 8) world.move('right');
    for (let i = 0; i < 2; i++) world.move(doors[1] === 'guard4' ? 'up' : 'down');
  };
  assert.equal(rest('v1-13b', through(['guard1', 'guard2'], smash)), 'X/X/X/X/X');
  assert.equal(rest('v1-13b', through(['guard1', 'guard4'], smash)), '30/55/15/25/X');
  assert.equal(rest('v1-13b', through(['guard1', 'guard4'], hitAndRun)), '100/125/85/95/75');
});

test('第 13C 關：硬打會倒下，循環「打、退、打」不受傷', () => {
  assert.equal(rest('v1-13c', onward(smash)), 'X/20/X/X/X');
  assert.equal(rest('v1-13c', onward(hitAndRun)), '100/125/85/95/75');
});

test('第 13D 關：附兩瓶藥水，生命低於 40 才喝就過得去；附的先喝，不扣自己的', () => {
  const walk = (drink: boolean, heal = false) => (world: World) => {
    while (true) {
      if (heal && world.hero.health < 40 && world.canCast('heal')) { world.castSkill('heal'); continue; }
      if (drink && world.hero.health < 40 && world.hero.potions!.health > 0) world.usePotion('health');
      const enemy = world.findEnemy();
      if (enemy) world.attack(enemy.id); else world.move('right');
    }
  };
  assert.equal(rest('v1-13d', walk(false)), 'X/X/X/X/X');
  assert.equal(rest('v1-13d', walk(true)), '60/85/45/55/X');
  assert.equal(rest('v1-13d', walk(true, true), ['monk']), '40');
  const world = new World({ ...course('v1-13d'), enemies: [] , hero: { x: 1, y: 2, health: 100 }, win: 'reach' }, { potions: { health: 1, mana: 0 } });
  assert.equal(world.hero.potions!.health, 3);
  for (let i = 0; i < 3; i++) { world.hero.health = 10; world.usePotion('health'); }
  assert.deepEqual([world.drunk, world.hero.potions!.health], [['health'], 0]);
  assert.throws(() => world.usePotion('health'), /關卡附的也喝完了/);
});

test('第 13E 關：招式好了才靠近，沒好就等，不會受傷；硬打會倒下', () => {
  const skilled = (wait: boolean) => (world: World) => {
    const skill = world.gear.skills[0]!;
    while (true) {
      const enemy = world.findEnemy();
      if (!enemy) { world.move('right'); continue; }
      if (!world.canCast(skill)) { if (wait) world.wait(1); else world.attack(enemy.id); continue; }
      if (skill === 'holyslash') { world.castSkill(skill, enemy.id); if (wait) world.attack(enemy.id); continue; }
      world.castSkill(skill);
      smash(world, enemy.id);
      const next = wait && world.findEnemy(); // 一次戰吼夠打兩隻
      if (next) smash(world, next.id);
    }
  };
  assert.equal(rest('v1-13e', onward(smash)), 'X/X/X/X/X');
  assert.equal(rest('v1-13e', skilled(false), ['hero', 'warrior']), 'X/75');
  assert.equal(rest('v1-13e', skilled(true), ['hero', 'warrior']), '100/125');
  assert.deepEqual([false, true].map((wait) => rest('v1-13e', skilled(wait), ['hero', 'warrior'], ['ring_mana'])), ['X/25', '100/125'], '魔力多了，戰士一直戰吼反而多挨打');
  assert.equal(rest('v1-13e', onward(hitAndRun)), '100/125/85/95/75');
});

// ── 魔法師篇 ──

test('第 13A 關：原來的程式都超時；兩個錯都改對，剩下的生命照試算', () => {
  const everyone: Job[] = [...PARTY, 'mage'];
  const original = (world: World) => {
    while (true) {
      const enemy = world.findEnemy();
      if (world.hero.health > 40) world.usePotion('health'); else if (enemy) world.move('right'); else return;
    }
  };
  assert.equal(rest('v1-13a', original, everyone), Array(6).fill('timeUp').join('/'));
  const half = (drink: boolean, order: boolean) => (world: World) => { // 只改對其中一個錯
    while (true) {
      const enemy = world.findEnemy();
      if (drink ? world.hero.health < 40 : world.hero.health > 40) world.usePotion('health');
      else if (Boolean(enemy) === order) { if (enemy) world.attack(enemy.id); else return; }
      else world.move('right');
    }
  };
  for (const job of everyone) {
    for (const script of [half(true, false), half(false, true)]) {
      let left: string;
      try { left = rest('v1-13a', script, [job]); } catch (e) { left = (e as Error).message; }
      assert.match(left, /^(timeUp|X|身上沒有生命藥水了.*)$/, job); // 過不了關
    }
  }
  const fixed = (world: World) => {
    while (true) {
      const enemy = world.findEnemy();
      if (world.hero.health < 40) world.usePotion('health');
      else if (enemy) world.attack(enemy.id);
      else world.move('right');
    }
  };
  assert.equal(rest('v1-13a', fixed, everyone), '75/50/60/70/75/65');
  const GEAR: [Job, string[], string[]][] = [
    ['hero', ['body_chain', 'head_iron'], ['body_knight', 'head_knight', 'sword_knight']], ['warrior', ['body_chain', 'head_iron'], ['body_knight', 'head_knight', 'sword_knight']],
    ['archer', ['body_leather', 'head_flat', 'bow_short'], ['body_feather', 'head_feather', 'bow_long']], ['thief', ['body_leather', 'head_flat', 'dagger'], ['body_feather', 'head_feather', 'dagger_silver']],
    ['monk', ['body_robe', 'head_triangle'], ['body_magic', 'head_magic', 'staff_silver']], ['mage', ['body_robe', 'head_triangle'], ['body_magic', 'head_magic', 'staff_silver']],
  ];
  const BASE: Partial<Record<Job, string>> = { hero: 'sword_wood', warrior: 'sword_wood', archer: 'bow_short', thief: 'dagger', monk: 'staff_wood', mage: 'staff_wood' };
  for (const [job, ...sets] of GEAR) for (const items of sets) {
    const gear = new Loadout();
    gear.join(job, { main: BASE[job]! }); gear.setJob(job);
    for (const id of items) { gear.gain(id); gear.wear(id); }
    const world = new World(course('v1-13a'), gear.gear);
    try { fixed(world); } catch (e) { if (!(e instanceof WorldEndedError)) throw e; }
    assert.equal(world.outcome, 'won', `${job} ${items}`);
  }
  // 上鎖的寶箱：不開也能過關；用鑰匙或解除都能開
  for (const job of ['hero', 'thief'] as Job[]) {
    const world = new World(course('v1-13a'), { ...plainGear(job), keys: job === 'thief' ? 0 : 1 });
    const chest = world.findItem()!;
    assert.ok(job === 'thief' ? world.castSkill('disarm', chest.id) : world.openChest(chest.id));
    assert.deepEqual([chest.x, chest.y, world.opened.length], [1, 1, 1]);
  }
});

test('魔法師加入：能力、技能，從第 14A 關接續；第 12B 關的寶箱是魔法書', () => {
  const gear = plainGear('mage');
  assert.deepEqual([gear.health, gear.mana, gear.attack, gear.skills, gear.spellbook], [65, 85, 5, ['fireball'], false]);
  const loadout = new Loadout();
  loadout.join('mage', { body: 'body_cloth', main: 'staff_wood' });
  loadout.setJob('mage');
  settleJobReward(course('v1-12b'), new Set(), loadout);
  assert.ok(loadout.owns('book_magic'));
  if (loadout.worn.off !== 'book_magic') loadout.wear('book_magic');
  assert.equal(loadout.gear.spellbook, true);
  assert.deepEqual([ITEMS.book_magic!.price, ITEMS.book_magic!.jobs], [0, ['mage']]);
  assert.match(course('v1-13e').byJob!.mage!.hints!.join(), /fireball/);
});

test('魔法書：書裡的技能魔力打八折、小數捨去，時間不變；超過 4 行沒有加成；重播一樣', () => {
  const data: LevelData = { ...course('v1-13a'), chests: [], enemies: [{ id: 'a', name: '甲', health: 200, patrol: [[4, 2]] }] };
  const cast = (spellbook: boolean, lines: number | null, mana = 85) => {
    const world = new World(data, { mana, skills: ['fireball'], spellbook });
    const done = world.castSkill('fireball', 'a', 1, lines === null ? null : { name: 'fireStep', lines });
    return { world, used: mana - world.hero.mana!, done, says: new Set(world.frames.flatMap((f) => f.changed.filter((e) => e.id === 'hero').map((e) => e.say))) };
  };
  assert.deepEqual([cast(true, 4).used, cast(true, 5).used, cast(true, null).used, cast(false, 3).used], [8, 10, 10, 10]);
  assert.equal(new Set([cast(true, 4), cast(true, 5), cast(true, null)].map((c) => c.world.tick)).size, 1);
  assert.deepEqual([cast(true, 4).says.has('fireStep'), cast(true, 5).says.has('魔法書只寫得下 4 行'), cast(false, 3).says.has('fireStep')], [true, true, false]);
  assert.deepEqual([cast(true, 4, 8).done, cast(true, 5, 8).done], [true, false], '剛好夠打折後的魔力');
  const low = new World(data, { mana: 8, skills: ['fireball'], spellbook: true });
  assert.deepEqual([low.canCast('fireball', { name: 'f', lines: 1 }), low.canCast('fireball')], [true, false]);
  const { world } = cast(true, 4);
  assert.deepEqual(replay(data, world.commands, world.gear).frames, world.frames);
});

test('國王的請託：每一關有一個上鎖的寶箱，用鑰匙或盜賊解除都能開，開了再打，剩下的生命不變', () => {
  const [gold, kept] = [new Loadout(), new Set<string>()];
  // 第 13D 關的盜賊站在敵人旁邊解除會被打斷，先打倒第一隻才打得開
  for (const id of ['b', 'c', 'd', 'e']) for (const job of ['hero', 'thief'] as Job[]) {
    const level = course(`v1-13${id}`);
    const world = new World({ ...level, ...(id === 'b' && { enemies: [] }) }, { ...plainGear(job), keys: job === 'thief' ? 0 : 1 });
    if (job === 'thief' && !world.gear.skills.includes('disarm')) assert.fail('盜賊會解除');
    if (id === 'b') { world.move('up'); world.move('up'); }
    if (id === 'd' && job === 'thief') { assert.equal(world.castSkill('disarm', 'chest1'), false, '被打斷'); smash(world, 'strong1'); }
    const chest = world.findItem()!;
    assert.equal(job === 'thief' ? world.castSkill('disarm', chest.id) : world.openChest(chest.id), true, `${level.id} ${job}`);
    assert.deepEqual(world.opened, [{ id: 'chest1', usedKey: job !== 'thief' }]);
    if (job === 'hero') gold.keys++;
    assert.equal(settleChests(level, world.opened, gold, kept, WORTH.chest), job === 'hero' ? 500 : 0, '整份存檔只給一次');
    assert.equal(gold.keys, 0);
  }
  // 開完再照原本的打法：剩下的生命一樣
  const first = (how: (world: World) => void) => (world: World) => { world.openChest(world.findItem()!.id); how(world); };
  const key = (id: string, how: (world: World) => void) => PARTY.map((job) => {
    const world = new World(course(id), { ...plainGear(job), keys: 1 });
    try { how(world); } catch (e) { if (!(e instanceof WorldEndedError)) throw e; }
    return world.outcome === 'won' ? world.hero.health : 'X';
  }).join('/');
  assert.deepEqual([key('v1-13c', first(onward(hitAndRun))), key('v1-13e', first(onward(hitAndRun)))], ['100/125/85/95/75', '100/125/85/95/75']);
  // 第 13D 關旁邊就有敵人：先打倒第一隻再開，剩下的生命和不開一樣；一開始就開會先挨一下
  const drinking = (before: number) => (world: World) => {
    let opened = false;
    while (true) {
      if (!opened && ['strong1', 'goblin1', 'strong2', 'strong3', 'strong4'].filter((id) => world.entity(id)!.health > 0).length <= before) { opened = true; while (world.hero.x > 1) world.move('left'); if (world.gear.skills.includes('disarm')) world.castSkill('disarm', 'chest1'); else world.openChest('chest1'); }
      if (world.hero.health < 40 && world.hero.potions!.health > 0) world.usePotion('health');
      const enemy = world.findEnemy();
      if (enemy) world.attack(enemy.id); else world.move('right');
    }
  };
  assert.deepEqual([key('v1-13d', drinking(4)), key('v1-13d', drinking(5))], ['60/85/45/55/X', '60/85/45/20/X']);
  // 沒有鑰匙：說明，不算開過
  const shut = new World(course('v1-13c'), { ...plainGear('hero'), keys: 0 });
  assert.throws(() => { if (!shut.openChest('chest1')) throw new Error('沒有打開'); });
  assert.deepEqual(shut.opened, []);
});

test('國王的請託：舊存檔進行中的改為可以挑戰，不再演請託；做完的不重給', () => {
  const quests = new Quests(royal, new Set(['quest-v1-13b', 'quest-v1-13b-won', 'quest-v1-13b-paid', 'quest-v1-13c', 'quest-v1-13c-won', 'quest-v1-13d']));
  const purse = { gold: 0 };
  assert.deepEqual(royal.quests.map((q) => quests.stateOf(q.level)), ['paid', 'won', 'open', 'open']);
  assert.deepEqual([quests.hear('v1-13d'), quests.win('v1-13d'), quests.collect(purse), purse.gold], [[], true, ['v1-13c', 'v1-13d'], 100]);
  assert.deepEqual(quests.hear('v1-13e'), royal.quests[3]!.say);
});

test('世界地圖：國王的請託在城堡右前方，見過國王才出現，不算進主線的編號與長度', () => {
  const road = new WorldRoute(mapNodes);
  const castle = road.node('castle');
  const nodes = road.nodes.filter((n) => n.place === 'quest');
  assert.deepEqual(nodes.map((n) => n.levelId).sort(), royal.quests.map((q) => q.level));
  for (const n of nodes) assert.deepEqual([n.appears, n.order, road.previous(n), n.row > castle.row, n.x > castle.x + 400, road.roads.some((r) => r.to === n || r.from === n)], ['castle-king', 0, castle, true, true, false]);
  assert.equal(road.lastRow, Math.max(...road.nodes.filter((n) => !n.ahead).map((n) => n.row)));
});

test('國王的請託：順序不拘，謝禮一關 50 金幣、可以累積一次領，墜飾只給一次；請託台詞各聽一次，寶箱那句只在最先進去的那關說', () => {
  const events = new Set<string>();
  const quests = new Quests(royal, events);
  const purse = { gold: 0 };
  const states = () => royal.quests.map((q) => quests.stateOf(q.level));
  assert.deepEqual(states(), ['open', 'open', 'open', 'open']);
  assert.equal(quests.win('v1-13b'), false, '沒聽過請託不算');
  const say = (id: string) => royal.quests.find((q) => q.level === id)!.say;
  assert.deepEqual(quests.hear('v1-13e'), [...say('v1-13e'), ...royal.key]);
  assert.deepEqual([quests.hear('v1-13e'), quests.hear('v1-13c')], [[], say('v1-13c')]);
  assert.deepEqual([quests.collect(purse), quests.win('v1-13e'), quests.win('v1-13c'), quests.knows('quests-won')], [[], true, true, true]);
  assert.deepEqual([quests.collect(purse), purse.gold, quests.collect(purse), quests.win('v1-13e'), quests.knows('quests-won')], [['v1-13c', 'v1-13e'], 100, [], false, false]);
  assert.deepEqual([states(), quests.deservesGift, quests.knows('quests-open')], [['open', 'paid', 'open', 'paid'], false, true]);
  for (const id of ['v1-13d', 'v1-13b']) { assert.ok(course(id)); assert.deepEqual(quests.hear(id), say(id)); quests.win(id); quests.collect(purse); }
  assert.deepEqual([states(), purse.gold, quests.deservesGift], [['paid', 'paid', 'paid', 'paid'], 200, true]);
  events.add(GIFTED);
  assert.equal(quests.deservesGift, false);
  assert.ok(ITEMS[royal.gift]);
  const read = parseSave(serialize(saveOf(new Loadout(), { events: [...events] })), [level]);
  assert.deepEqual(read.events, [...events]);
});

test('國王的碎碎念：依還沒解決的請託換一段，過關沒領謝禮也算解決', () => {
  const events = new Set<string>();
  const quests = new Quests(royal, events);
  const text = () => quests.grumble().map(([, words]) => words).join('／');
  assert.match(text(), /反正我的廚房被占了.*我沒事。／喔……聽起來很有事。/);
  events.add('quest-v1-13c-won');
  assert.match(text(), /雖然城堡的事還沒解決。/);
  events.add('quest-v1-13b-won');
  assert.match(text(), /雖然城堡的事還沒解決。/);
  events.add('quest-v1-13d-won');
  assert.match(text(), /一點都不在意。.*國王偷偷看了你三次。/);
  events.add('quest-v1-13e-won');
  assert.match(text(), /沒有東西可以抱怨了/);
});

/** WebP 檔頭裡的寬與高；三種格式存的位置不同 */
function webpSize(bytes: Buffer): number[] {
  const kind = bytes.toString('latin1', 12, 16);
  if (kind === 'VP8X') return [bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1];
  if (kind === 'VP8L') { const bits = bytes.readUInt32LE(21); return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1]; }
  return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
}
test('酒館坐姿：每個人都有坐著與起身的圖，格數和時間對得上，可以點的範圍不重疊、包住頭到腳', () => {
  interface Sheet { image: string; frames: number; frameMs: number[]; headTop: number[][]; order?: number[] }
  const { people, poses, stool } = JSON.parse(readFileSync(new URL('../map/tavern.json', import.meta.url), 'utf8')) as { stool: string; people: { job: string; at: [number, number] }[]; poses: Record<string, { hit: number[]; stand: number[]; sit: Sheet; rise: Sheet }> };
  const size = (name: string) => { const bytes = readFileSync(new URL(`../../assets/tavern/${name}`, import.meta.url)); return webpSize(bytes); };
  assert.deepEqual(size(stool), [512, 512]);
  const areas = people.map(({ job, at }) => {
    const { hit, stand, sit, rise } = poses[job]!;
    for (const sheet of [sit, rise]) {
      assert.deepEqual(size(sheet.image), [512 * sheet.frames, 512], sheet.image);
      assert.equal(sheet.headTop.length, sheet.frames);
    }
    assert.equal(rise.frameMs.length, rise.frames);
    assert.equal(sit.frameMs.length, sit.order!.length);
    assert.ok(sit.order!.every((frame) => frame >= 0 && frame < sit.frames));
    assert.ok(stand[1]! < sit.headTop[0]![1]!, '站起來比較高');
    assert.ok(hit[1]! <= sit.headTop[0]![1]! + 2 && hit[1]! + hit[3]! >= 0, job);
    return [at[0] + hit[0]!, at[0] + hit[0]! + hit[2]!];
  }).sort((a, b) => a[0]! - b[0]!);
  for (let i = 1; i < areas.length; i++) assert.ok(areas[i]![0]! >= areas[i - 1]![1]!, '點得到每個人');
});

test('存檔：過關的程式另外留下，太長的截短；缺少過關欄位時只帶入過了的關卡', () => {
  const all = readdirSync(new URL('../levels', import.meta.url)).map((f) => priced(JSON.parse(readFileSync(new URL(`../levels/${f}`, import.meta.url), 'utf8')) as LevelFile));
  const codes = { 'v1-01': 'a', 'v1-02': 'b', 'v1-09c-1': 'c', 'v1-09c-2': 'd', 'v1-13b': 'e' };
  const old = parseSave(JSON.stringify({ game: 'python-adventure', version: 13, cleared: ['v1-01'], events: ['goblin-hunt', 'goblin-hunt-1', 'quest-v1-13b'], members: { hero: { worn: {}, cleared: ['v1-01'], codes } } }), all);
  assert.deepEqual(old.members.hero!.passed, { 'v1-01': 'a', 'v1-09c-1': 'c', 'v1-13b': 'e' });
  const now = parseSave(JSON.stringify({ game: 'python-adventure', version: 13, cleared: ['v1-01'], members: { hero: { worn: {}, cleared: ['v1-01'], codes, passed: { 'v1-01': 'x'.repeat(30_000), nowhere: 'y', 'v1-02': 3 } } } }), all);
  assert.deepEqual(Object.entries(now.members.hero!.passed!).map(([id, code]) => [id, code.length]), [['v1-01', 20_000]]);
});

// ── 盜賊之路 ──

const road = (stage: number): LevelData => course(`v1-thief-${stage}`);
const roadGear = (smoke = 0, extra: Partial<Gear> = {}): Gear => ({ ...thiefGear(smoke), shoes: 'normal', ...extra });
/** 照參考程式走；回傳剩餘生命，沒過關時為結果 */
function onRoad(stage: number, act: (world: World) => void, gear = roadGear()): World {
  const world = new World(road(stage), gear);
  try { act(world); } catch (e) { if (!(e instanceof WorldEndedError)) throw e; }
  return world;
}
const times = (n: number, act: () => void) => { for (let i = 0; i < n; i++) act(); };
const ready = (world: World) => { while (!world.canCast('disarm')) world.wait(0.5); };
const lootOf = (world: World) => world.picked.reduce((sum, c) => sum + c.gold, 0) + world.opened.length * WORTH.chest;
const saidBy = (world: World) => world.frames.flatMap((f) => f.changed.flatMap((e) => (e.kind === 'hero' && e.say ? [e.say] : [])));
const jump = (world: World, ...ways: Direction[]) => { for (const way of ways) { world.lookAt(way); world.jumpForward(); } };
const ACROSS = (w: World) => {
  w.wait(1.5); jump(w, 'up', 'right', 'right'); w.wait(2); w.jumpForward(); w.wait(0.5); jump(w, 'down'); w.move('right');
};
const BACK = (w: World) => { w.wait(1.5); w.move('left'); jump(w, 'up'); w.wait(1); jump(w, 'left', 'down', 'left', 'left'); w.move('down'); };

test('盜賊之路：六關的參考解、剩餘生命與金幣；行數都在上限以內', () => {
  const results = [
    onRoad(1, (w) => { w.move('right'); times(3, () => { ready(w); w.castSkill('disarm'); w.move('right'); }); times(3, () => w.move('right')); w.move('up'); times(2, () => w.move('down')); }),
    onRoad(2, (w) => { times(3, () => { w.move('right'); ready(w); w.castSkill('disarm', w.findItem()!.id); w.move('right'); w.move('down'); }); w.move('right'); }),
    onRoad(3, (w) => { times(2, () => { w.jumpForward(); const { id } = w.findEnemy()!; times(2, () => w.attack(id)); w.move('right'); }); w.move('right'); w.move('up'); times(2, () => w.move('down')); }),
    onRoad(4, (w) => { times(2, () => { w.useItem('smoke'); w.attack(w.findEnemy()!.id); }); times(2, () => w.move('right')); w.lookAt('up'); w.castSkill('disarm'); w.move('down'); }),
    onRoad(5, (w) => { ACROSS(w); w.castSkill('disarm', w.findItem()!.id); BACK(w); }),
    onRoad(6, (w) => { w.jumpForward(); w.useItem('smoke'); w.move('down'); w.move('right'); times(2, () => w.jumpForward()); w.move('up'); }, roadGear(1)),
    onRoad(6, (w) => { w.move('right'); w.useItem('smoke'); w.move('down'); times(3, () => w.move('right')); w.jumpPosition(8, 3); w.move('up'); }, roadGear(1, { shoes: 'upgraded' })),
  ];
  assert.deepEqual(results.map((w) => [w.outcome, w.hero.health, lootOf(w)]), [
    ['won', 95, 240], ['won', 95, 1500], ['won', 95, 200], ['won', 95, 500], ['won', 95, 700], ['won', 45, 600], ['won', 95, 600],
  ]);
  assert.equal(results.slice(0, 6).reduce((sum, w) => sum + lootOf(w), 0), 3740);
  assert.deepEqual(results[3]!.drunk, [], '借的煙霧彈不算自己的');
  assert.deepEqual(results[5]!.drunk, ['smoke']);
  const lines = Object.values(ROAD_PROGRAMS).map(roughLines);
  assert.deepEqual(lines, [9, 8, 9, 8, 20, 7]);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((n) => road(n).maxLines), [11, 10, 11, 10, 24, 9]);
  assert.ok(roughLines(FLYING) <= 9);
});

test('盜賊之路：直接衝、多走一步、硬打、不躲都有代價', () => {
  const end = (w: World) => (w.outcome === 'won' ? w.hero.health : w.outcome);
  assert.equal(end(onRoad(1, (w) => times(7, () => w.move('right')))), 'lost');
  assert.equal(end(onRoad(1, (w) => times(4, () => w.jumpForward()))), 'lost');
  assert.equal(end(onRoad(2, (w) => { times(3, () => { w.move('right'); ready(w); w.castSkill('disarm', w.findItem()!.id); times(2, () => w.move('right')); w.move('down'); }); w.move('right'); })), 65);
  assert.equal(end(onRoad(4, (w) => { for (;;) w.attack(w.findEnemy()!.id); })), 'lost');
  assert.equal(end(onRoad(6, (w) => { w.move('down'); times(7, () => w.move('right')); w.move('up'); })), 'lost');
  // 忍足也能暗殺
  const quiet = onRoad(4, (w) => { times(2, () => { while (!w.canCast('stealth')) w.wait(0.5); w.castSkill('stealth'); w.attack(w.findEnemy()!.id); }); times(2, () => w.move('right')); w.move('down'); }, roadGear(0, { skills: ['disarm', 'stealth'] }));
  assert.deepEqual([quiet.outcome, quiet.hero.health], ['won', 95]);
});

test('魔法鎖：鑰匙打不開，只能解除', () => {
  const world = new World(road(2), roadGear(0, { keys: 3 }));
  world.move('right');
  assert.equal(world.openChest('chest1'), false);
  assert.deepEqual([saidBy(world).at(-1), world.hero.keys, world.opened.length], ['這是魔法鎖，鑰匙打不開', 3, 0]);
  world.castSkill('disarm', 'chest1');
  assert.deepEqual(world.opened.map((o) => [o.id, o.usedKey]), [['chest1', false]]);
});

test('石台：位置照週期算，起跑以前往回推；停留的頭尾兩刻都站得住；警報後用 1 回合回到新起點', () => {
  const [p1, p2] = road(5).platforms!;
  const at = (p: Platform, turn: number, alarm: number | null = null) => { const { x, y, rest, left } = platformAt(p, turn * TICKS_PER_SECOND, alarm); return [x, y, rest !== null, left]; };
  assert.deepEqual([0, 2, 2.5, 3, 5, 6].map((t) => at(p1!, t)), [[3, 3, true, 40], [3, 3, true, 0], [4, 3, false, 0], [5, 3, true, 40], [5, 3, true, 0], [3, 3, true, 40]]);
  assert.deepEqual([0, 1.5, 3.5, 6].map((t) => at(p2!, t)), [[5, 1, true, 10], [3, 1, true, 40], [3, 1, true, 0], [5, 1, true, 10]], '第 0 回合和一個週期後相同');
  const alarm = 11.5 * TICKS_PER_SECOND;
  assert.deepEqual([12.5, 13.5, 14.5, 16.5].map((t) => at(p1!, t, alarm).slice(0, 3)), [[5, 3, true], [5, 3, true], [3, 3, true], [5, 3, true]]);
  assert.equal(at(p1!, 12, alarm)[2], false);
});

test('石台：站在上面跟著走，停下時座標才更新；不等就掉下去，記得是第幾回合', () => {
  const riding = new World(road(5), roadGear());
  riding.jumpForward();
  assert.deepEqual([riding.hero.x, riding.hero.y, riding.tick], [3, 3, 20]);
  riding.wait(1.5);
  assert.deepEqual([riding.hero.x, riding.hero.ride], [3, [1, 0]], '移動中');
  riding.wait(0.5);
  assert.deepEqual([riding.hero.x, riding.hero.ride], [5, undefined]);
  const early = onRoad(5, (w) => { times(5, () => w.jumpForward()); });
  assert.deepEqual([early.outcome, early.fellAt! / TICKS_PER_SECOND, early.hero.health], ['fell', 2, 95], '跳到沒有石台的地方');
  const walking = onRoad(5, (w) => w.move('right'));
  assert.deepEqual([walking.outcome, walking.fellAt! / TICKS_PER_SECOND], ['fell', 0.5]);
  const leaving = onRoad(5, (w) => { w.jumpForward(); w.wait(1.5); w.jumpForward(); });
  assert.deepEqual([leaving.outcome, leaving.fellAt! / TICKS_PER_SECOND], ['fell', 2.5], '石台移動時不能起跳');
});

test('存錢筒：沒打開以前門是關的；打開就響警報，去程 9.5、開箱 2、回程 8.5 回合；重玩仍會響、不重複給', () => {
  const shut = onRoad(5, (w) => w.move('down'));
  assert.deepEqual([shut.outcome, shut.hero.y, saidBy(shut).at(-1)], ['running', 3, '門鎖著，要先打開對岸的大寶箱']);
  for (const openedChests of [undefined, ['piggy']]) {
    const world = new World({ ...road(5), openedChests }, roadGear());
    ACROSS(world);
    assert.equal(world.tick / TICKS_PER_SECOND, 9.5);
    world.castSkill('disarm', world.findItem()!.id);
    assert.deepEqual([world.tick, world.alarmAt].map((t) => t! / TICKS_PER_SECOND), [11.5, 11.5]);
    assert.throws(() => BACK(world), WorldEndedError);
    assert.deepEqual([world.outcome, world.tick / TICKS_PER_SECOND], ['won', 20]);
    const loadout = new Loadout();
    const opened = new Set(openedChests ? ['v1-thief-5/piggy'] : []);
    assert.deepEqual([settleChests(road(5), world.opened, loadout, opened, CHEST_GOLD), loadout.owns('shoes_upgraded')], openedChests ? [0, false] : [500, true]);
  }
});

test('暗殺：躲著打中一般敵人一下就倒，頭目與 13C 的大哥布林只受兩倍；打完就現身', () => {
  const arena = (foe: Partial<Foe>) => {
    const world = new World({ ...course('v1-thief-4'), chests: [], enemies: [{ ...course('v1-thief-4').enemies[0]!, health: 200, ...foe }] }, roadGear(1));
    world.useItem('smoke');
    world.attack('golem1');
    return [world.entity('golem1')!.health, world.hero.unseen];
  };
  assert.deepEqual(arena({}), [0, undefined]);
  assert.deepEqual(arena({ sneak: 'double' }), [178, undefined]);
  const boss = course('v1-12a').enemies.find((e) => e.charge)!;
  assert.deepEqual(arena({ charge: boss.charge }), [178, undefined]);
  assert.ok(course('v1-13c').enemies.filter((e) => e.look === 'goblin_big').every((e) => e.sneak === 'double'));
});

test('第 14A 關：暗箭、盾牌與照明，六個職業及地圖接續', () => {
  const level = course('v1-14a');
  const order: Job[] = ['hero', 'warrior', 'archer', 'thief', 'monk', 'mage'];
  const mains = ['sword_wood', 'sword_wood', 'bow_short', 'dagger', 'staff_wood', 'staff_wood'];
  assert.deepEqual(level.enemies.map(e => [e.look, e.bow?.range, !!e.chase]), Array(3).fill(['goblin_archer', 5, false]));
  const run = (job: Job, plan: string, off: string) => {
    const w = new World(level, huntGear({ main: mains[order.indexOf(job)]!, ...(off && { off }) }, 0, job));
    assert.equal(w.findEnemy(), null);
    const directions: Record<string, Direction> = { r:'right', l:'left', d:'down', u:'up' };
    try {
      for (const c of plan) {
        if (directions[c]) w.move(directions[c]!);
        else if (c === 'A') w.attack(w.findEnemy()!.id);
        else if (c === 'L') w.castSkill('light');
        else if (c === 'F') w.castSkill('fireball', w.findEnemy()!.id);
        else if (c === 'H') w.castSkill('heal');
        else if (c === 'T') { assert.equal(w.findEnemy()!.action, 'prepare'); w.lookAt(w.findEnemy()!.id); }
        else if (c === 'B') w.shieldBlock();
        else if (c === 'W') w.wait(0.5);
        else assert.fail(c);
      }
    } catch (e) { if (!(e instanceof WorldEndedError)) throw e; }
    return w.outcome === 'won' ? w.hero.health : w.outcome;
  };
  assert.deepEqual(order.map(job => run(job, ['monk','mage'].includes(job) ? 'rdddrruuAAAAurrddAAAAdrruuAAAAu' : 'rdddrruuAAurrddAAdrruuAAu', '')), ['lost',20,'lost','lost','lost','lost']);
  assert.deepEqual(order.map(job => run(job, towerPlans[job], towerPlans[job].includes('B') ? 'shield_wood' : 'scroll_light')), [100,125,85,95,75,65]);
  assert.equal(run('hero', lit, 'scroll_light'), 100);
  const map = new WorldRoute(mapNodes);
  const node = map.ofLevel('v1-14a')!;
  assert.deepEqual([map.titleOf(node), node.needs, node.next.map((id) => map.node(id).name)], ['第十四關 A', 'joined-mage', ['停不下來的魔像']]);
});

test('第 15A 關：一直打會倒下，看到要出招就退才打得贏；魔法師離遠一點再放火球，或用閃電', () => {
  const level = course('v1-15a');
  assert.deepEqual([level.enemies[0]!.health, level.enemies[0]!.damage, level.enemies[0]!.charge], [200, 30, { after: 1, damage: 150 }]);
  const start: Record<Job, string> = { hero: 'sword_wood', warrior: 'sword_wood', archer: 'bow_short', thief: 'dagger', monk: 'staff_wood', mage: 'staff_wood' };
  type Act = (world: World, enemy: EntityState) => void;
  const run = (job: Job, act: Act, worn: Record<string, string> = {}, before?: (world: World) => void) => {
    const world = new World(level, huntGear({ main: start[job], ...worn }, 0, job));
    try {
      before?.(world);
      while (true) act(world, world.findEnemy()!);
    } catch (e) { if (!(e instanceof WorldEndedError)) throw e; }
    return world.outcome === 'won' ? world.hero.health : world.outcome;
  };
  const smash: Act = (world, enemy) => world.attack(enemy.id);
  /** 看到要出招就退一步，其他時候照 act */
  const wary = (act: Act): Act => (world, enemy) => (enemy.action === 'prepare' || enemy.action === 'charge' ? world.move('left') : act(world, enemy));
  const [five, all]: Job[][] = [PARTY, [...PARTY, 'mage']];
  assert.deepEqual(all!.map((job) => run(job, smash)), all!.map(() => 'lost'));
  assert.deepEqual(all!.map((job) => run(job, wary(smash))), [70, 95, 55, 65, 45, 35]);
  const heal: Act = (world, enemy) => (world.hero.health <= 70 && world.canCast('heal') ? void world.castSkill('heal') : smash(world, enemy));
  assert.equal(run('monk', wary(heal)), 75, '僧侶補一次血');
  // 後期的裝備
  const knight = { main: 'sword_knight', off: 'shield_knight', head: 'head_knight', body: 'body_knight', gloves: 'gloves_iron' };
  const light = { head: 'head_feather', body: 'body_feather' };
  const late: Record<string, Record<string, string>> = { hero: knight, warrior: knight, archer: { ...light, main: 'bow_long', off: 'arrow_steel' }, thief: { ...light, main: 'dagger_silver' }, monk: { main: 'staff_silver', head: 'head_magic', body: 'body_magic' } };
  const full = (job: Job) => ({ ...late[job], accessory1: 'amulet_health', accessory2: 'ring_power' });
  assert.deepEqual(five!.map((job) => run(job, wary(smash), full(job))), [131, 156, 86, 96, 75]);
  assert.deepEqual([run('hero', smash, full('hero')), run('warrior', smash, full('warrior'))], ['lost', 6]);
  // 弓箭手：先設一個陷阱，再看到要出招就退
  assert.equal(run('archer', wary(smash), {}, (world) => world.castSkill('trap')), 85);
  assert.equal(run('archer', (world, enemy) => (world.distance(enemy) > 1 ? void world.shootArrow(enemy.id) : smash(world, enemy)), {}, (world) => world.castSkill('trap')), 'lost');
  // 魔法師
  const fire = (far: number): Act => (world, enemy) => (world.canCast('fireball') && world.distance(enemy) >= far ? void world.castSkill('fireball', enemy.id) : smash(world, enemy));
  assert.deepEqual([run('mage', fire(0)), run('mage', wary(fire(0))), run('mage', wary(fire(3)))], ['lost', 'lost', 35]);
  const bolt: Act = (world, enemy) => (world.canCast('lightning') ? void world.castSkill('lightning', enemy.id) : fire(0)(world, enemy));
  assert.deepEqual([run('mage', bolt, { off: 'scroll_lightning' }), run('mage', wary(bolt), { off: 'scroll_lightning' })], ['lost', 35]);
});

test('閃電卷軸：小妖精來過、還沒拿到時才去找廚娘；沒救過她時來的是露露；商店買不到', () => {
  const story = JSON.parse(readFileSync(new URL('../map/lightning.json', import.meta.url), 'utf8')) as LightningData;
  const on = (...events: string[]) => new Set(events);
  assert.deepEqual([on(), on(TOLD.due), on(TOLD.help), on(TOLD.praise)].map((events) => cookCalls(events, false)), [false, false, true, true]);
  assert.equal(cookCalls(on(TOLD.help), true), false);
  assert.deepEqual([on(), on(TOLD.due), on(TOLD.help, TOLD.due), on(TOLD.due, TOLD.praise)].map((events) => praiseDue(events, false)), [false, true, true, false]);
  const names = (kind: 'help' | 'praise', ...events: string[]) => [...new Set(visitLines(story, kind, on(...events)).flatMap((step) => (Array.isArray(step) ? [step[0]] : [])))];
  assert.deepEqual([names('help'), names('help', 'fairy-saved'), names('praise')], [['spring', 'hero', 'mage'], ['fairy', 'hero', 'mage'], ['spring', 'mage']]);
  assert.deepEqual(visitLines(story, 'help', on())[3], ['spring', '我是小妖精露露！陽陽去找真正的勇者，到現在還沒回家。你們有看到嗎？']);
  for (const kind of ['help', 'praise'] as const) for (const step of visitLines(story, kind, on()).slice(1)) assert.ok(Array.isArray(step) && !step[1].includes('他'), JSON.stringify(step));
  for (const town of ['village', 'castle']) assert.ok(!readFileSync(new URL(`../map/${town}.json`, import.meta.url), 'utf8').includes('scroll_lightning'));
  // 不論魔法師有沒有上場都裝得上；副手有東西時要先答應
  for (const job of ['hero', 'mage'] as Job[]) {
    const loadout = new Loadout();
    loadout.join('mage', { body: 'body_cloth', main: 'staff_wood' });
    loadout.setJob(job);
    loadout.gain('scroll_lightning');
    assert.equal(loadout.equipFor('mage', 'scroll_lightning', 'off'), true);
    loadout.gain('scroll_light');
    loadout.setJob('mage');
    assert.deepEqual([loadout.worn.off, loadout.gear.skills.includes('lightning'), loadout.usable.includes('scroll_lightning')], ['scroll_lightning', true, false]);
    loadout.wear('scroll_light');
    loadout.setJob(job);
    assert.equal(loadout.equipFor('mage', 'scroll_lightning', 'off'), false);
    assert.equal(loadout.equipFor('mage', 'scroll_lightning', 'off', true), true);
    loadout.setJob('mage');
    assert.deepEqual([loadout.worn.off, loadout.usable.filter((id) => id.startsWith('scroll_'))], ['scroll_lightning', ['scroll_light']]);
  }
});

test('倒下時的提示：共用的一句加上場職業的一句，有好幾句就輪流；勇者提示木盾', () => {
  const say = (id: string, job: string, times: number, ...items: string[]) => lostTips(course(id), job, times, (item) => items.includes(item));
  const troll = course('v1-12a').byJob!;
  assert.deepEqual(Object.keys(troll).sort(), ['archer', 'hero', 'mage', 'monk', 'thief', 'warrior']);
  for (const job of Object.keys(troll)) for (const times of [1, 2, 5]) assert.deepEqual(say('v1-12a', job, times), troll[job]!.moreHints);
  assert.match(say('v1-12a', 'hero', 1)[0]!, /50 金幣買木盾/);
  assert.deepEqual([say('v1-14a', 'archer', 1).length, say('v1-14a', 'warrior', 1).length], [2, 1]);
  for (const id of ['v1-09c-1', 'v1-09c-2', 'v1-09c-3', 'v1-09c-4', 'v1-09c-5', 'v1-11b', 'v1-12b', 'v1-13a', 'v1-13b', 'v1-13c', 'v1-13d', 'v1-13e', 'v1-14a']) for (const job of Object.keys(troll)) assert.ok(say(id, job, 1).length, `${id} ${job} 倒下沒有提示`);
  const golem = course('v1-15a');
  const { archer, mage } = golem.byJob!;
  for (const [at, times] of [[0, 1], [1, 2], [0, 3]] as const) {
    assert.deepEqual(say('v1-15a', 'archer', times), [golem.defeatHint, archer!.moreHints![at]]);
    assert.deepEqual(say('v1-15a', 'mage', times), [golem.defeatHint, mage!.moreHints![0]]);
    assert.deepEqual(say('v1-15a', 'mage', times, 'scroll_lightning'), [golem.defeatHint, mage!.having!.moreHints[at]]);
    for (const job of ['hero', 'warrior', 'thief', 'monk']) assert.deepEqual(say('v1-15a', job, times), [golem.defeatHint]);
  }
});

import { settleGains } from '../src/ui/gains.ts';
import { PARTY as allJobs } from '../src/ui/loadout.ts';
test('所有正式關卡 × 六職業，首領與重玩逐筆核帳', () => {
  for (const file of readdirSync(new URL('../levels', import.meta.url)).filter(f => /^v1-.*json$/.test(f))) for (const job of allJobs) {
    const level = course(file.slice(0,-5));
    const kit = new Loadout();
    kit.restore({...kit.saved, job, keys: 20});
    const events = new Set([HUNT.taken, ...Array.from({length: Number(level.id.match(/09c-(.)/)?.[1] ?? 1)-1}, (_,i)=>'goblin-hunt-'+(i+1))]);
    const state = {events, cleared:new Set<string>(), own:new Set<string>(), picked:new Set<string>(), opened:new Set<string>(), perfect:new Set<string>()};
    for (const replay of [false,true]) {
      const before = kit.gold;
      const receipt = settleGains(level, kit, state, {picked:level.coins ?? [], opened:(level.chests ?? []).map(c=>({id:c.id,usedKey:true}))}, true, /^v1-13[b-e]$/.test(level.id), true, true);
      const key = file + job;
      assert.equal(receipt.gold, receipt.expectedGold,key);
      assert.equal(receipt.gold, kit.gold-before,key);
      if (replay) {
        assert.equal(kit.gold,before,key);
        assert.ok(receipt.entries.every(e=>e.claimed),key);
      }
    }
  }
});

test('村長加油及領賞後閒聊接密語，領賞、承接與已拿眼鏡不接',()=>{
  const rules=village.places.find(p=>p.id==='elder')!.rules;
  for(const stage of ['goblin-hunt', ...[1,2,3,4,5].map(i=>'goblin-hunt-'+i),'goblin-hunt-paid','']) {
    const flags=new Set(['village-elder',stage]);
    const rule=pick(rules,flags)!;
    assert.equal(followUp(rule,flags),undefined);
    flags.add('village-left');
    assert.equal(followUp(rule,flags),stage && stage!=='goblin-hunt-5'?'v1-chief':undefined);
    for(const key of ['owns-glasses_near','won-v1-chief']) assert.equal(followUp(rule,new Set([...flags,key])),undefined);
  }
});

test('12B 兩條路通到泉水前，水面格不能走',()=>{
  const level=course('v1-12b');
  assert.deepEqual(level.goal,{x:8,y:4});
  assert.deepEqual(level.spring,{x:9.46,y:4.46,front:[8,4]});
  assert.equal(level.tiles[4]![9],'#');
  assert.match(follow(level,huntGear({},1),'K P U2 R5 K D1 K D2 R1'),/^won /,'上路');
  assert.equal(follow(level,huntGear({}),'K D1 R3 K R1 U3 K D3 R1'),'won 18','下路');
  for(const y of [1,4]) {
    const path:Cell[]=[[1,2],...[1,2,3,4,5,6,7].map((x):Cell=>[x,y]),[7,2],[7,3],[7,4],[8,4]];
    assert.ok(path.every(([x,row])=>level.tiles[row]![x]==='.'));
  }
});

test('拒絕舊護手資料，本版保留加入時的裝備及鑰匙數量',()=>{
  const ids=['v1-09a','v1-10a','v1-camp'];
  const items=['gloves_cloth','gloves_leather','gloves_timer'];
  const levels=ids.map(course);
  for(const version of [7,10]) for(const n of [0,1,2,3]){
    const cleared=ids.slice(0,n);
    const worn=n?{gloves:items[n-1]}:{};
    const raw={game:'python-adventure',version,cleared,keys:2,members:{hero:{worn},archer:{worn:n===3?worn:{}}}};
    assert.throws(()=>parseSave(JSON.stringify(raw),levels),/舊版遊戲/);
    const data=parseSave(JSON.stringify({...raw,version: 13,owned:items.slice(0,Math.max(1,n)),members:{hero:{worn},archer:{worn:n===3?worn:{gloves:'gloves_cloth'}}}}),levels);
    assert.equal(data.keys,2);
    assert.equal(data.members.archer!.worn.gloves,n===3?'gloves_timer':'gloves_cloth');
    const kit=new Loadout();
    kit.restore(data,earnedItems(levels,cleared));
    assert.equal(kit.worn.gloves,items[n-1]);
    for(const item of items.slice(0,Math.max(1,n))) assert.ok(kit.owns(item),item);
    if(n>0) assert.ok(kit.owns('amulet_health_small'));
    if(n===3) assert.ok(kit.owns('gloves_leather'));
    assert.deepEqual(parseSave(serialize(data),levels),data);
  }
  for(const [i,id] of ids.entries()) {
    assert.throws(()=>parseSave(JSON.stringify({game:'python-adventure',version:10,cleared:[id]}),levels),/舊版遊戲/);
    assert.deepEqual(parseSave(JSON.stringify({game:'python-adventure',version: 13,owned:[items[i]]}),levels).owned,[items[i]]);
  }
  const kit=new Loadout();
  kit.gain('amulet_health_small');
  assert.equal(settleReward(levels[0]!,new Set(),kit,20).gear!.items[0]!.gold,50);
});

test('王座前留出名牌和腳下的對話框間距', () => {
  assert.deepEqual(castle.points.cross, [640, 560]);
  assert.deepEqual(castle.points.throne, [640, 540]);
  assert.ok(castle.paths.some(([a, b]) => a === 'cross' && b === 'throne'));
});

import { around } from '../src/ui/cutscene.ts';
test('城門前的寶箱與讓路，任兩個不同起點都不穿過另一人', () => {
  const chest = course('v1-12a').questChest!;
  assert.deepEqual([chest.x, chest.y, chest.front], [8.9, 1, [8, 1]]);
  const cells: [number, number][] = Array.from({ length: 32 }, (_, i) => [1 + i % 8, 1 + Math.floor(i / 8)]);
  for (const from of cells) for (const block of cells) for (const to of [[5, 3], chest.front] as const) {
    if (from === block || block[0] === to[0] && block[1] === to[1]) continue;
    let [x,y] = from;
    for (const [a,b] of around(from, [...to], block)) {
      assert.ok(x === a || y === b);
      while (x !== a || y !== b) {
        x += Math.sign(a - x); y += Math.sign(b - y);
        assert.ok(x !== block[0] || y !== block[1]);
        assert.ok(x >= 1 && x <= 8 && y >= 1 && y <= 4);
      }
    }
    assert.deepEqual([x,y], to);
  }
});

test('V1.4 階梯的石柱擋住起點，往下走後才看得到第一隻', () => {
  const world = new World(course('v1-10a'), { sight: 20 });
  assert.deepEqual([world.hero.x, world.hero.y, world.findEnemy()], [1, 0, null]);
  world.move('down');
  assert.equal(world.findEnemy()?.id, 'slime1');
  const archer = new World(course('v1-10a'), huntGear({ main: 'bow_short', off: 'arrow_wood' }, 0, 'archer'));
  assert.equal(archer.findEnemy(), null);
  archer.move('down');
  assert.throws(() => {
    for (let i=0; i<3; i++) {
      const enemy = archer.findEnemy()!;
      assert.equal(enemy.id, 'slime' + (i+1));
      for (let j=0; j<4; j++) archer.shootArrow(enemy.id);
      archer.move('right');
      archer.move('right');
      archer.move('down');
    }
  }, WorldEndedError);
  assert.equal(archer.outcome,'won');
});

test('V1.4 逐格撞刺牆，原地扣十點，外圍普通牆不扣血', () => {
  for (const id of ['v1-05','v1-10b']) {
    const data = course(id);
    if (id === 'v1-05') assert.equal(data.tiles[3]![6], '.');
    const targets = id === 'v1-05' ? [[4,1],[9,1],[3,4],[8,4]] :
      [[2,1],[2,2],[4,2],[4,3],[4,4],[2,4],[3,4],[6,2],[6,4],[6,1],[6,3],[4,5]];
    for (const [x,y] of targets as Cell[]) {
      assert.equal(data.tiles[y]![x], '!');
      const [way,dx,dy] = ([['right',1,0],['left',-1,0],['up',0,-1],['down',0,1]] as [Way,number,number][])
        .find(([,a,b]) => data.tiles[y-b]?.[x-a] === '.')!;
      const hero = { ...data.hero, x:x-dx, y:y-dy };
      const w = walkThrough({...data, hero, enemies:[]}, {}, [way,1]);
      assert.deepEqual([w.hero.x,w.hero.y,w.hero.health], [hero.x,hero.y,90]);
    }
    assert.equal(walkThrough(data, {}, ['left',1]).hero.health,100);
  }
});

test('V1.4 泉水守衛掉錢袋，出口左邊的弓手固定站崗，重玩不重複領', () => {
  const data = course('v1-12b');
  const guard = data.enemies.find(e => e.id === 'goblin_archer2')!;
  assert.deepEqual([guard.patrol,guard.bow?.range,!!guard.chase], [[[7,4]],5,false]);
  const w = act(data, huntGear({}), ['hit','goblin_big1',8]);
  assert.deepEqual(w.frames.flatMap(f=>f.events??[]).filter(e=>e.kind==='drop').map(e=>e.gold),[200]);
  const picked = new Set<string>(), bag = new Loadout();
  assert.deepEqual([settleDrops(data,bag,picked),settleDrops(data,bag,picked)],[200,0]);
});

test('11A 六行走到出口，七行巨石追上且回放一致', () => {
  const level = course('v1-11a');
  assert.equal(isTooLong(level, 6), false);
  assert.equal(isTooLong(level, 7), true);
  assert.equal(level.chaser, 'boulder');
  const world = new World(level, huntGear({gloves:'gloves_leather'}));
  assert.throws(() => onward(smash)(world), WorldEndedError);
  assert.equal(world.outcome, 'won');
  const roll = chase(world.frames,world.tick,true,level.chaser);
  assert.deepEqual(roll,chase(replay(level,world.commands,huntGear({gloves:'gloves_leather'})).frames,world.tick,true,level.chaser));
  const last = roll.frames.flatMap(f=>f.changed).findLast(e=>e.id===CHASER)!;
  assert.equal(last.name,'巨石');
  assert.equal(last.x,7);
});

test('11A 巨石每做一個動作往前滾一點，不碰到勇者；打倒敵人後留在原地才會被壓扁', () => {
  const level = course('v1-11a');
  const clear = (w: World) => { while (level.enemies.some(({ id }) => w.entity(id)!.health > 0)) { const enemy = w.findEnemy(); if (enemy) w.attack(enemy.id); else w.move('right'); } };
  const track = (world: World, won: boolean, ended = false) => {
    const rolled = rollBehind(world.frames, world.commands, world.tick, won, ended);
    const [hero, rock] = [[] as EntityState[], [] as EntityState[]];
    for (const { tick, changed } of rolled.frames) for (const e of changed) if (e.kind === 'hero') hero[tick] = e; else if (e.id === CHASER) rock[tick] = e;
    for (const list of [hero, rock]) for (let t = 1; t <= rolled.totalTicks; t++) list[t] ??= list[t - 1]!;
    return { ...rolled, hero, rock };
  };
  // 打兩下走一下、看到就打看不到才走：都過關，巨石只進不退，也不碰到勇者
  const twice = (w: World) => { while (true) { const enemy = w.findEnemy(); if (enemy) { w.attack(enemy.id); w.attack(enemy.id); } w.move('right'); } };
  for (const program of [twice, onward(smash)]) {
    const world = new World(level, huntGear({ gloves: 'gloves_leather' }));
    assert.throws(() => program(world), WorldEndedError);
    assert.equal(world.outcome, 'won');
    const { hero, rock, stalled, totalTicks } = track(world, true);
    assert.deepEqual([stalled, totalTicks, rock[0]!.x < 0], [false, world.tick, true]);
    for (let t = 1; t <= totalTicks; t++) assert.ok(rock[t]!.x >= rock[t - 1]!.x - 1e-6 && hero[t]!.x - rock[t]!.x >= 1.2, `第 ${t} 刻`);
    assert.ok(rock[totalTicks]!.x > rock[0]!.x + 1);
  }
  // 敵人都倒下後一直說話
  const talker = new World(level, huntGear({ gloves: 'gloves_leather' }));
  clear(talker);
  for (let i = 0; i < 20; i++) talker.say('沒有敵人');
  const crushed = track(talker, false);
  assert.equal(crushed.stalled, true);
  assert.ok(crushed.totalTicks < talker.tick && crushed.hero[crushed.totalTicks]!.health === 0 && Math.abs(crushed.rock[crushed.totalTicks]!.x - crushed.hero[crushed.totalTicks]!.x) < 1e-6);
  // 空轉的迴圈也算；說一句話再走不算
  const idle = new World(level, huntGear({ gloves: 'gloves_leather' }));
  clear(idle);
  idle.say('打完了');
  assert.deepEqual([track(idle, false).stalled, track(idle, false, true).stalled], [false, true]);
});

test('11A 六職業依武器使用六行循環', () => {
  for (const job of [...PARTY, 'mage'] as Job[]) {
    const later = job === 'mage' || job === 'monk';
    const kit = later ? {main:'dagger_silver',gloves:'gloves_leather',accessory1:'ring_power',accessory2:'amulet_health',body:'body_leather',head:'head_triangle'} : {};
    const gear = later ? huntGear(kit as Record<string,string>,0,job) : plainGear(job,['gloves_leather']);
    const world = new World(course('v1-11a'),gear);
    assert.throws(()=>onward((w,id)=>{ if(job==='archer') w.shootArrow(id); else w.attack(id); })(world), WorldEndedError);
    assert.equal(world.outcome,'won',job);
  }
});

test('12A 中期兩格飾品，四職硬打與兩瓶藥水，低價木盾可過', () => {
  const level = course('v1-12a');
  const gearFor = (job: Job) => {
    const tank = job==='hero'||job==='warrior';
    const worn = {main:tank?'sword_iron':job==='archer'?'bow_short':'dagger',...(tank?{off:'shield_iron'}:job==='archer'?{off:'arrow_iron'}:{}),head:tank?'head_iron':'head_flat',body:tank?'body_chain':'body_leather',gloves:'gloves_leather',accessory1:'amulet_health',accessory2:'amulet_guard'};
    return huntGear(worn,2,job);
  };
  for (const [job,health,expected] of [['hero',140,47],['warrior',165,95],['archer',115,0],['thief',125,0]] as const) {
    const gear=gearFor(job);
    assert.equal(gear.health,health);
    for(const drink of [false,true]){
      const w=new World(level,gear);
      assert.throws(()=>{while(true){
        if(drink && w.hero.health<=health-45 && w.hero.potions!.health) w.usePotion('health');
        else if(job==='archer') w.shootArrow('troll1');
        else w.attack('troll1');
      }},WorldEndedError);
      assert.equal(w.outcome,drink && expected?'won':'lost',job);
      assert.equal(w.hero.health,drink?expected:0,job);
    }
  }
  assert.equal(follow(level,huntGear({off:'shield_wood'}),'N3 B N1 '.repeat(6)),'won 13');
  assert.equal(follow(level,huntGear(DRESSED),'N3 B N1 '.repeat(6)),'won 18');
});

test('致命陷阱：敵方、中立、我方，重試、移動與時間軸',()=>{
  const cell:Cell=[2,2];
  const field=(side:'enemy'|'neutral')=>({fatalTraps:[{cell,side}]});
  for(const side of ['enemy','neutral'] as const){
    const w=arena({}, {},field(side));
    assert.equal(w.isSafe(...cell),false);
    assert.throws(()=>w.move('right'),WorldEndedError);
    assert.deepEqual([w.outcome,w.hero.health,w.hero.action,w.hero.height],['lost',0,'fall',-3]);
    const t=new Timeline(w.frames);
    assert.deepEqual(t.groundAt(0).revealed,side==='neutral'?[cell]:[]);
    assert.deepEqual(t.groundAt(w.tick).revealed,[cell]);
    assert.ok(w.frames.some(f=>f.spent?.join()===cell.join()));
    assert.deepEqual(replay(w.level,w.commands).frames,w.frames);
    const again=arena({}, {},{...field(side),knownTraps:[cell]});
    assert.deepEqual(new Timeline(again.frames).groundAt(0).revealed,[cell]);
    again.attack('foe');
    assert.equal(again.hero.health,100);
    assert.equal(foeOf(again).health,90);
    const hunter=arena({}, {chase:true},field(side));
    hunter.wait(3);
    assert.ok(!hunter.frames.some(f=>f.changed.some(e=>e.kind==='enemy' && e.x===2 && e.y===2)));
    const leap=arena({shoes:'normal'}, {}, field(side));
    leap.jumpForward();
    assert.equal(leap.hero.x,3);
    const sneak=arena({skills:['stealth']}, {},field(side));
    sneak.castSkill('stealth');
    sneak.move('right');
    assert.equal(sneak.hero.health,100);
  }
  const blind=arena({}, {},field('enemy'));
  assert.throws(()=>blind.attack('foe'),WorldEndedError);
  const thief=arena({skills:['disarm'],trapSense:true}, {},field('enemy'));
  assert.deepEqual(new Timeline(thief.frames).groundAt(0).revealed,[cell]);
  assert.ok(thief.castSkill('disarm'));
  thief.move('right');
  assert.equal(thief.hero.health,100);
  const detect=arena({skills:['detect']}, {},field('enemy'));
  detect.castSkill('detect');
  assert.deepEqual(new Timeline(detect.frames).groundAt(detect.tick).revealed,[cell]);
  const search=arena({}, {},field('enemy'));
  assert.deepEqual(search.findTraps(),[cell]);
  search.attack('foe');
  assert.equal(search.hero.health,100);
  const own=arena({skills:['trap']});
  own.castSkill('trap');
  own.move('right');own.move('left');
  assert.equal(own.hero.health,100);
  assert.deepEqual(new Timeline(own.frames).groundAt(own.tick).placed,[[1,2]]);
});

test('第 5 關捷徑陷阱與第 7 關轉角',()=>{
 const five=course('v1-05');
 const shortcut=new World(five);
 assert.throws(()=>{for(const way of ['right','right','down','down','right','right','right'] as const) shortcut.move(way)},WorldEndedError);
 assert.deepEqual([shortcut.hero.x,shortcut.hero.y,shortcut.hero.health,shortcut.outcome],[6,3,0,'lost']);
 assert.deepEqual(new Timeline(shortcut.frames).groundAt(0).revealed,[]);
 assert.deepEqual(new Timeline(shortcut.frames).groundAt(shortcut.tick).revealed,[[6,3]]);
 const seven=new World(course('v1-07'));
 assert.deepEqual(new Timeline(seven.frames).groundAt(0).revealed,[[7,1]]);
 assert.throws(()=>{seven.attack('Dodo');seven.attack('Dodo');for(let n=0;n<4;n++)seven.move('right')},WorldEndedError);
 assert.deepEqual([seven.hero.x,seven.hero.y,seven.hero.health,seven.outcome],[7,1,0,'lost']);
});

test('9A 起每場的名字：觀察前隱藏、觀察後可指定，舊代號仍能用',()=>{
  const files=readdirSync(new URL('../levels/',import.meta.url)).filter(f=>/^v1-/.test(f)&&f.endsWith('.json'));
  let checked=0;
  for(const file of files){
    const data=course(file.slice(0,-5));
    if(!data.enemies.length || data.named || ['v1-06','v1-07','v1-08'].includes(data.id)) continue;
    const names=data.enemies.map(e=>e.alias);
    assert.equal(new Set(names).size,names.length,data.id);
    for(const name of names) assert.match(name??'',/^(?:[A-Z][a-z]{2,5}|巨魔|盜賊|魔像)$/,data.id);
    const first=data.enemies[0]!, alias=first.alias!;
    // 保留全關地形、敵人及機制，從第一隻敵人旁的空地測指定目標。
    const [x,y]=first.patrol[0]!;
    const spot=([[x-1,y],[x+1,y],[x,y-1],[x,y+1],[x-2,y],[x+2,y]] as Cell[]).find(([a,b])=>data.tiles[b]?.[a]==='.'&&!data.enemies.some(e=>e.patrol[0]!.join()===[a,b].join()));
    assert.ok(spot,data.id);
    const field={...data,hero:{...data.hero,x:spot[0],y:spot[1],health:999}};
    const live=new World(field,{skills:['inspect'],arrow:{damage:12,range:6}});
    for(const action of [()=>live.attack(alias),()=>live.shootArrow(alias),()=>live.lookAt(alias),()=>live.castSkill('inspect',alias),()=>live.entity(alias)])
      assert.throws(action,/還不知道牠的名字，先用觀察看清楚。/);
    assert.equal(live.castSkill('inspect',first.id),true,data.id);
    assert.equal(live.entity(alias)?.id,first.id);
    live.lookAt(alias);
    live.shootArrow(alias);
    assert.equal(live.commands.at(-1)?.args[0],first.id);
    const retry=new World({...data,knownEnemyIds:[first.id]});
    retry.lookAt(alias);
    assert.deepEqual(retry.enemyNames,[alias]);
    const w=arena({skills:['inspect']},{id:first.id,alias,patrol:[[2,2]],health:200});
    assert.deepEqual(w.enemyNames,[]);
    assert.throws(()=>w.attack(alias),/還不知道牠的名字，先用觀察看清楚。/);
    assert.throws(()=>w.attack('Zzzzz'),/找不到叫/);
    assert.equal(w.castSkill('inspect',first.id),true);
    assert.deepEqual(w.enemyNames,[alias]);
    assert.equal(w.entity(first.id)?.name,alias);
    w.lookAt(alias);
    assert.equal(w.attack(alias),true);
    assert.equal(w.attack(first.id),true);
    assert.equal(w.commands.at(-2)?.args[0],first.id);
    checked++;
  }
  assert.equal(checked,24);
});

test('盜賊之路首尾兩關沿用每格 50 傷害，並非致命陷阱',()=>{
  for(const id of ['v1-thief-1','v1-thief-6']){
    const data=course(id);
    const w=new World({...data,hero:{...data.hero,x:data.tiles[2]!.indexOf('^')-1,y:2},enemies:[]});
    const hp=w.hero.health;
    w.move('right');
    assert.equal(hp-w.hero.health,50);
    assert.equal(w.outcome,'running');
  }
});

test('11C 試算七種裝備與四種打法',()=>{
  const gloves={gloves:'gloves_cloth'};
  const rows:[Job,Record<string,string>][]=[['hero',gloves],['hero',{...gloves,off:'shield_wood',head:'head_leather'}],['hero',{...gloves,main:'sword_iron'}],['warrior',gloves],['archer',{main:'bow_short',off:'arrow_wood'}],['mage',{main:'staff_wood'}],['monk',{main:'staff_wood'}]];
  const results=rows.map(([job,worn])=>['hard','step','block','rush'].map(r=>{
    if(r==='block'&&!worn.off?.startsWith('shield'))return '-';
    const w=camp(huntGear(worn,0,job),r as Parameters<typeof camp>[1]);
    return w.outcome==='won'?w.hero.health:w.outcome;
  }));
  console.log('11C',JSON.stringify(results));
  assert.deepEqual(results,[
    ['lost',100,'-','lost'],['lost',105,105,'lost'],['lost',100,'-','lost'],
    [20,125,'-','lost'],['lost',85,'-','lost'],['lost',65,'-','lost'],['lost',75,'-','lost'],
  ]);
});

test('11C 煙霧、休息、現身、傷害及落鎖事件可回放',()=>{
  const data=course('v1-camp');
  const foe=data.enemies[0]!;
  const near=(x=2,attack=45)=>new World({...data,hero:{x:x-1,y:3,health:500},enemies:[{...foe,patrol:[[x,3]]}]},{attack,health:500,shield:true});
  const steps=camp(huntGear({gloves:'gloves_cloth'}),'step');
  const events=new Timeline(steps.frames).events;
  console.log('11C 動畫',events.map(e=>[e.kind,e.tick,e.text??'',e.from]));
  assert.equal(events.filter(e=>e.kind==='smoke').length,4);
  assert.equal(events.filter(e=>e.kind==='unlock').length,1);
  const e=(w:World)=>w.entity('thief')!;
  for(const defense of ['stay','block','dodge']){
    const w=near(3);
    w.hero.x=2;
    w.attack('thief');
    assert.equal(e(w).action,'prepare');
    while(!e(w).unseen) w.wait(.5);
    assert.equal(w.hero.health,465);
    assert.equal(w.tick,40);
    while(e(w).unseen)w.wait(.5);
    assert.equal(e(w).action,'prepare');
    if(defense==='block'){w.shieldBlock();w.shieldBlock();}
    else if(defense==='dodge')w.move('left');
    if(defense==='stay') w.wait(1.5);
    if(defense==='dodge') w.wait(1);
    assert.equal(w.hero.health,defense==='stay'?395:465);
  }
  const locked=near(8);
  locked.attack('thief');
  while(!e(locked).unseen) locked.wait(.5);
  locked.move('right');
  locked.wait(2);
  assert.equal(locked.hero.x,8);
  assert.notDeepEqual([e(locked).x,e(locked).y],[8,3]);
  assert.equal(locked.outcome,'running');
  assert.equal(new Timeline(locked.frames).events.filter(v=>v.text===data.guardedChest).length,1);
  const last=near(8,120);
  last.attack('thief');
  assert.throws(()=>last.move('right'),WorldEndedError);
  assert.equal(last.outcome,'won');
  assert.deepEqual(new Timeline(last.frames).events.map(e=>e.kind),['unlock','gear']);
  const wall=near(8);
  wall.attack('thief');
  wall.wait(4);
  assert.equal(wall.hero.health,395);
});
test('11C 玩家盜賊用煙霧彈後左退一格，強壯與大哥布林 1～2 格一刀、3 格普通傷害',()=>{
  const hits:number[]=[];
  for(const chase of [true,false])for(const name of ['強壯哥布林','大哥布林'])for(const gap of [1,2,3]){
    const foe=course(name==='大哥布林'?'v1-12b':'v1-10b').enemies[0]!;
    const w=arena(thiefGear(2),{...foe,chase,speed:'strong',patrol:[[2+gap,2]]},{hero:{x:2,y:2,health:95}});
    const target=w.findEnemy()!;
    w.useItem('smoke');w.move('left');w.attack(target.id);
    hits.push(w.entity(target.id)!.health);
  }
  console.log('剩餘生命',JSON.stringify(hits));
  assert.deepEqual(hits,[0,0,29,0,0,69,0,0,29,0,0,69]);
});

test('11C 連續模擬 6000 組操作，寶箱無法繞過盜賊',()=>{
  const d=course('v1-camp');
  let seed=20270101;
  for(let n=0;n<6000;n++){
    const w=new World(d,{health:400,attack:10+(n%4)*15,shield:true});
    try{for(let i=0;i<14;i++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const k=seed%11;
      if(k<3 && w.findEnemy())w.attack('thief');
      else if(k<7)w.move('right');
      else if(k===7)w.move('left');
      else if(k===8)w.shieldBlock();
      else w.wait(.5);
    }}catch(e){if(!(e instanceof WorldEndedError))throw e;}
    if(w.outcome==='won')assert.equal(w.entity('thief')!.health,0);
    if(w.entity('thief')!.health>0)assert.ok(!w.frames.some(f=>f.events?.some(e=>e.kind==='gear')));
  }
});
test('11C 冰凍、陷阱、忍足與躲藏期限',()=>{
  const d=course('v1-camp');
  for(const skill of ['freeze','trap','stealth'] as const){
    const w=new World({...d,enemies:[{...d.enemies[0]!,patrol:[[2,3]]}]},{health:900,attack:45,mana:100,skills:[skill]});
    w.attack('thief');
    if(skill==='freeze') w.castSkill(skill,'thief');
    else w.castSkill(skill);
    w.wait(12);
    assert.ok(!w.entity('thief')!.unseen);
    const smoke=new Timeline(w.frames).events.filter(e=>e.kind==='smoke');
    assert.ok(smoke.length>=2 && smoke.length<=4);
    assert.ok(smoke[1]!.tick-smoke[0]!.tick<=40);
  }
});
test('11A 舊存檔與選修 11C 裝備只領一次，不補金幣',()=>{
  const levels=['v1-11a','v1-camp','v1-12a'].map(course);
  for(let n=1;n<=3;n++){
    const ids=new Set(levels.slice(0,n).map(l=>l.id));
    const kit=new Loadout();
    kit.gold=75;
    if(n>1)kit.gain('gloves_leather');
    const data=saveOf(kit);
    const old=parseSave(serialize({...data,cleared:[...ids]}),levels);
    kit.restore(old,earnedItems(levels,ids));
    assert.equal([...kit.usable,...Object.values(kit.worn)].filter(i=>i==='gloves_leather').length,1);
    for(const l of levels.slice(0,n))assert.equal(settleReward(l,ids,kit,20).first,false);
    assert.equal(kit.gold,75);
    assert.equal(kit.owns('crown'),false);
  }
});

test('隱藏錢袋與隱藏寶箱：七個位置都拿得到，各只給一次，共 2,000 金幣', () => {
  const peaceful = (id: string): LevelData => ({ ...course(id), enemies: [], win: 'reach' });
  const secrets = (id: string) => { const l = course(id); return [...(l.coins ?? []).filter((c) => c.hidden).map((c) => [c.x, c.y, c.gold]), ...(l.chests ?? []).filter((c) => c.hidden).map((c) => [c.x, c.y, CHEST_GOLD])]; };
  const places = readdirSync(new URL('../levels/', import.meta.url)).filter((f) => f.startsWith('v1-')).map((f) => f.replace('.json', '')).flatMap((id) => secrets(id).map((s) => [id, ...s]));
  assert.deepEqual(places, [['v1-09a', 5, 3, 200], ['v1-09b', 1, 3, 200], ['v1-10a', 0, 0, 200], ['v1-10b', 8, 5, 200], ['v1-11b', 8, 1, 200], ['v1-12b', 1, 4, 500], ['v1-14a', 3, 5, 500]]);

  const found = (world: World) => world.frames.flatMap((f) => f.events ?? []).filter((e) => e.kind === 'found').map((e) => [e.item, ...e.to]);
  const walk = (world: World, way: [Way, number][]) => { try { for (const [to, steps] of way) for (let n = 0; n < steps; n++) world.move(to); } catch (e) { if (!(e instanceof WorldEndedError)) throw e; } return world; };
  const DETECT = { skills: ['detect' as const], mana: 20 };
  const pouch = (id: string, ...way: [Way, number][]) => {
    const [[, x, y]] = places.filter((p) => p[0] === id) as [[string, number, number]];
    const blind = walk(new World(peaceful(id), {}), way);
    assert.deepEqual([found(blind), blind.picked.some((c) => c.hidden)], [[], false], `${id} 沒探知，踩過去也撿不到`);
    const world = new World(peaceful(id), DETECT);
    assert.equal(world.castSkill('detect'), true);
    assert.deepEqual([found(world), world.hero.mana], [[['pouch', x, y]], 10], `${id} 一次找出整張地圖，魔力 10`);
    walk(world, way);
    const [kit, picked] = [new Loadout(), new Set<string>()];
    const hidden = world.picked.filter((c) => c.hidden);
    assert.equal(settleCoins(course(id), hidden, kit, picked), 200);
    assert.equal(settleCoins(course(id), hidden, kit, picked), 0, '只給一次');
    const again = new World({ ...peaceful(id), takenCoins: [[x, y]] }, DETECT);
    again.castSkill('detect');
    walk(again, way);
    assert.deepEqual([found(again), again.picked.some((c) => c.hidden)], [[], false], '拿過就不再出現');
  };
  pouch('v1-09a', ['right', 4], ['down', 1], ['up', 1]);
  pouch('v1-09b', ['down', 1], ['up', 1]);
  pouch('v1-10a', ['left', 1], ['right', 1]);
  pouch('v1-10b', ['down', 2], ['right', 2], ['up', 2], ['right', 2], ['down', 4], ['right', 3], ['left', 1], ['up', 4]);
  pouch('v1-11b', ['up', 1], ['right', 7], ['down', 3]);

  // 寶箱：探知以前，走到旁邊也找不到、打不開
  for (const [id, way] of [['v1-12b', [['down', 1]]], ['v1-14a', [['right', 1], ['down', 3], ['right', 1], ['down', 1]]]] as [string, [Way, number][]][]) {
    const blind = walk(new World(peaceful(id), { keys: 1, skills: ['disarm'], mana: 100 }), way);
    assert.deepEqual([found(blind), blind.findItem()], [[], null], id);
    assert.throws(() => blind.openChest('hidden1'), /找不到這個寶箱/);
    assert.equal(blind.castSkill('disarm'), false, '盜賊也要先探知');
    const world = new World(peaceful(id), { ...DETECT, keys: 1 });
    world.castSkill('detect');
    assert.equal(found(world).length, 1, id);
    walk(world, way);
    assert.equal(world.openChest(world.findItem()!.id), true);
    assert.deepEqual(world.opened, [{ id: 'hidden1', usedKey: true }]);
    const [kit, opened] = [new Loadout(), new Set<string>()];
    kit.keys = 1;
    assert.deepEqual([settleChests(course(id), world.opened, kit, opened, CHEST_GOLD), kit.keys], [500, 0]);
    assert.equal(settleChests(course(id), world.opened, kit, opened, CHEST_GOLD), 0, '只給一次');
    const replay = new World({ ...peaceful(id), openedChests: ['hidden1'] }, DETECT);
    replay.castSkill('detect');
    walk(replay, way);
    assert.deepEqual([found(replay), replay.findItem()], [[], null], '拿過的不再現身');
  }
  // 沒有鑰匙打不開；盜賊探知後面向它解除，不用鑰匙
  const poor = new World(peaceful('v1-12b'), { ...DETECT, keys: 0 });
  poor.castSkill('detect');
  poor.move('down');
  assert.deepEqual([poor.openChest('hidden1'), poor.opened], [false, []]);
  const thief = new World(peaceful('v1-12b'), { keys: 0, skills: ['detect', 'disarm'], mana: 100 });
  thief.castSkill('detect');
  thief.move('down');
  assert.equal(thief.castSkill('disarm'), true);
  assert.deepEqual(thief.opened, [{ id: 'hidden1', usedKey: false }]);
});
