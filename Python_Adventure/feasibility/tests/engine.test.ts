import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { soundCues } from '../src/audio/cues.ts';
import { WorldRoute, levelTitle, type MapNodeData } from '../src/map/route.ts';
import { BattleShow } from '../src/render/battle.ts';
import { Timeline } from '../src/render/stage.ts';
import { ITEMS, JOBS, Loadout } from '../src/ui/loadout.ts';
import { parseSave, serialize, settleChests } from '../src/ui/save.ts';
import { CommandError, World, WorldEndedError, replay, type Cell, type Gear, type LevelData, type Shoes } from '../src/engine/world.ts';

const level: LevelData = JSON.parse(readFileSync(new URL('../levels/test-01.json', import.meta.url), 'utf8'));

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

test('飛翔鞋的範圍為水平加垂直 1～3 格；特殊鞋留在原地', () => {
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

/** 敵人開始預備後再等 delay 刻（半回合為 10 刻）才跳，回傳損失的生命。跳完後停在敵人旁的不同格子（飛翔鞋）或原地（特殊鞋） */
function dodge(shoes: 'upgraded' | 'special' | null, attack: 'instant' | 'lasting', delay: number): number {
  const world = jumper(shoes, {}, [{ id: 'e', name: '敵人', health: 20, patrol: [[4, 3]], attack }]);
  if (delay) world.wait(delay / 20);
  if (shoes === 'upgraded') world.jumpPosition(4, 4);
  if (shoes === 'special') world.jumpHere();
  world.wait(0.5);
  while (world.entity('e')!.action !== 'idle') world.wait(0.5);
  return 100 - world.hero.health;
}

test('閃避：瞬間攻擊兩種離地時間都能躲；持續攻擊留在旁邊時只有特殊鞋能躲', () => {
  const chances = (shoes: 'upgraded' | 'special', attack: 'instant' | 'lasting') =>
    [0, 10, 20].filter((delay) => dodge(shoes, attack, delay) === 0);
  assert.equal(dodge(null, 'instant', 0), 5);
  assert.equal(dodge(null, 'lasting', 0), 5); // 持續攻擊一次最多打中一次
  const windows = { 一般瞬間: chances('upgraded', 'instant'), 特殊瞬間: chances('special', 'instant'), 一般持續: chances('upgraded', 'lasting'), 特殊持續: chances('special', 'lasting') };
  // 特殊鞋的時機較寬：馬上跳或等半回合都來得及
  assert.deepEqual([windows.一般瞬間, windows.特殊瞬間], [[10], [0, 10]]);
  assert.deepEqual(windows.一般持續, []);
  assert.deepEqual(windows.特殊持續, [10]);
});

test('皮鞋跳離相鄰格可躲過持續攻擊，但要走回來才能反擊；特殊鞋可立刻反擊', () => {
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
  assert.deepEqual(hit('lightning', [5, 2]), [0, 0, 0, 50]);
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
  assert.deepEqual(route.find(route.node('castle'), route.node('spring')).map((n) => n.id), ['castle', 'forest', 'spring']);
  assert.throws(() => new WorldRoute([{ id: 'a', name: '甲', x: 0, next: ['b'] }]), /不存在的節點/);
  assert.throws(() => new WorldRoute([{ id: 'a', name: '甲', x: 0, next: ['b'] }, { id: 'b', name: '乙', x: 0, next: ['a'] }]), /繞成圈/);
});

test('在兩關之間插入關卡：只改資料，後面的位置與編號自動順延，關卡代號不變', () => {
  const before = new WorldRoute(mapNodes);
  const inserted = new WorldRoute([
    ...mapNodes.map((n) => (n.id === 'meadow' ? { ...n, next: ['practice-a'] } : n)),
    { id: 'practice-a', name: '練習一', x: 200, next: ['practice-b'], levelId: 'practice-a' },
    { id: 'practice-b', name: '練習二', x: -100, next: ['forest'], levelId: 'practice-b' },
  ]);
  assert.deepEqual(inserted.nodes.map((n) => [n.order, n.id, n.row]), [
    [1, 'meadow', 0], [2, 'practice-a', 1], [3, 'practice-b', 2], [4, 'forest', 3], [5, 'castle', 4], [6, 'spring', 4],
  ]);
  assert.equal(before.ofLevel('level-02')!.id, inserted.ofLevel('level-02')!.id);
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
  assert.deepEqual([world.tick, world.hero.mana, foeOf(world).health, foeOf(world).action, world.cooldownOf('freeze'), world.canCast('freeze')], [20, 30, 90, 'frozen', 2, false]);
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
  assert.deepEqual([foeOf(bolt).health, bolt.tick], [50, 30]);
  const barrier = arena({ skills: ['shield'] }, { patrol: [[2, 2]], damage: 20 });
  assert.equal(barrier.castSkill('shield'), true);
  assert.deepEqual([barrier.hero.health, barrier.hero.mana, barrier.cooldownOf('shield')], [100, 15, 1]);
  const mage = arena({ skills: ['teleport'], mana: 50 });
  for (const cell of [[7, 2], [5, 2], [1, 2], [1, 0]] as Cell[]) assert.throws(() => mage.castSkill('teleport', cell), CommandError);
  assert.equal(mage.tick, 0);
  assert.equal(mage.castSkill('teleport', [4, 1]), true);
  assert.deepEqual([mage.hero.x, mage.hero.y, mage.hero.mana, mage.tick, mage.cooldownOf('teleport')], [4, 1, 0, 60, 5]);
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
  const loadout = new Loadout();
  assert.deepEqual(loadout.gear, { health: 105, mana: 20, attack: 10, defense: 6, arrow: null, sight: 6, shoes: 'normal', shield: true, skills: [], trapSense: false, keys: 3 });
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

test('裝備資料：圖檔都存在，每個職業都有武器', () => {
  const files = new Set(readdirSync(new URL('../../assets', import.meta.url), { recursive: true }).map((f) => String(f).split(/[\\/]/).pop()));
  for (const { icon, held, name } of Object.values(ITEMS)) {
    assert.ok(files.has(icon), `${name}：${icon}`);
    if (held?.startsWith('temp_')) assert.ok(files.has(`${held}_256.png`) && files.has(`${held}_512.png`), name);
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
  assert.deepEqual([world.tick, world.hero.mana, foeOf(world).health, world.cooldownOf('fireball')], [20, 90, 80, 1]);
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

test('寶箱：找最近的，走到旁邊用一把鑰匙打開；沒有鑰匙或已經打開時提示', () => {
  const world = arena({ keys: 1, sight: 12 }, { patrol: [[10, 1]] }, { chests });
  assert.equal(world.findItem()!.id, 'a');
  assert.equal(world.openChest('a'), true);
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
  assert.equal(world.castSkill('disarm', 'a'), true);
  assert.deepEqual([world.opened, world.hero.mana], [[{ id: 'a', usedKey: false }], 20]);
  const facing = arena(thief, { patrol: [[10, 1]] }, { chests: [{ id: 'c', x: 2, y: 2 }] });
  assert.equal(facing.castSkill('disarm'), true);
  assert.equal(facing.opened[0]!.id, 'c');
  assert.throws(() => arena({}, {}, { chests }).castSkill('disarm', 'a'), /只有盜賊/);
});

test('寶箱結算：重看或重玩不會重複得到；鑰匙過關才扣', () => {
  const loadout = new Loadout();
  const opened = new Set<string>();
  const data = { ...level, chests };
  const results = [{ id: 'a', usedKey: true }, { id: 'b', usedKey: false }];
  assert.equal(settleChests(data, results, loadout, opened, 100), 130);
  assert.equal(settleChests(data, results, loadout, opened, 100), 0);
  assert.deepEqual([loadout.gold, loadout.keys, [...opened]], [130, 2, [`${level.id}/a`, `${level.id}/b`]]);
});

test('存檔：匯出再匯入完全相同；別的檔案與不合理的內容不會採用', () => {
  const levels = [{ ...level, chests }];
  const loadout = new Loadout();
  loadout.setJob('thief');
  loadout.wear('dagger');
  loadout.wear('dagger_silver');
  const data = { cleared: [level.id], codes: { [level.id]: 'hero.moveRight()' }, job: 'thief', worn: loadout.worn, gold: 130, keys: 2, opened: [`${level.id}/a`] };
  const saved = parseSave(serialize(data), levels);
  assert.deepEqual(saved, data);
  const other = new Loadout();
  other.restore(saved);
  assert.deepEqual([other.job, other.worn, other.gear], ['thief', loadout.worn, { ...loadout.gear, keys: 2 }]);
  assert.equal(other.usable.length, loadout.usable.length);

  for (const text of ['', 'null', '[]', '{"game":"other"}']) assert.throws(() => parseSave(text, levels), /不是這個遊戲/);
  assert.throws(() => parseSave('{"game":"python-adventure","version":99}', levels), /版本/);
  const odd = parseSave(JSON.stringify({ game: 'python-adventure', version: 1, cleared: ['x', 3], codes: { __proto__: 'x', no: 'x', [level.id]: 5 }, job: 'king', worn: { main: 'nothing', off: 'sword_iron', toString: 'x' }, gold: -5, keys: '9', opened: ['x/y'] }), levels);
  assert.deepEqual([odd.cleared, odd.codes, odd.gold, odd.keys, odd.opened], [[], {}, 0, 0, []]);
  other.restore(odd);
  assert.deepEqual([other.job, other.worn], ['hero', {}]);
  other.restore();
  assert.deepEqual(other.gear, new Loadout().gear);
});
