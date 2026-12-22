import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { World, WorldEndedError, replay, type LevelData } from '../src/engine/world.ts';

const level: LevelData = JSON.parse(readFileSync(new URL('../levels/test-01.json', import.meta.url), 'utf8'));

function play(world: World): void {
  try {
    while (true) {
      const enemy = world.findEnemy();
      if (enemy) {
        if (world.distance(enemy) <= 1.5) world.attack(enemy.id);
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
  assert.equal(world.tick, 8);
  assert.notEqual(world.findEnemy()!.x, before.x);
});

test('撞牆會花時間但留在原地', () => {
  const world = new World(level);
  assert.equal(world.move('left'), false);
  assert.equal(world.hero.x, 1);
  assert.equal(world.tick, 8);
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
