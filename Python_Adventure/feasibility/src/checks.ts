/** 自動檢測：在目前這台電腦、這個瀏覽器實際執行，不以文件推定。 */
import { TICKS_PER_SECOND, replay, type Gear, type LevelData } from './engine/world.ts';
import { audioUrls } from './audio/player.ts';
import { ENEMY_PROPERTIES, HERO_COMMANDS, HERO_PROPERTIES } from './editor/commands.ts';
import type { CodeEditor } from './editor/editor.ts';
import type { Sprite } from './render/sprite.ts';
import { Stage } from './render/stage.ts';
import { RunStoppedError, type PythonRunner } from './runtime/runner.ts';

export interface CheckResult { id: string; title: string; passed: boolean; detail: string }

class CheckFailed extends Error {}
function expect(condition: unknown, message: string): asserts condition {
  if (!condition) throw new CheckFailed(message);
}

export async function runChecks(
  { runner, level, sprite, editor, bootMs, onResult }: {
    runner: PythonRunner; level: LevelData; sprite: Sprite; editor: CodeEditor; bootMs: number;
    onResult: (result: CheckResult) => void;
  },
): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  const check = async (id: string, title: string, body: () => Promise<string> | string) => {
    let result: CheckResult;
    try {
      result = { id, title, passed: true, detail: await body() };
    } catch (e) {
      result = { id, title, passed: false, detail: e instanceof Error ? e.message : String(e) };
    }
    results.push(result);
    onResult(result);
  };
  const run = (code: string) => runner.run(code, level);
  const printed = async (code: string) => (await run(code)).prints.map((p) => p.text).join('|');

  await check('python', '載入 Python 執行環境', async () => {
    const { pythonVersion } = await runner.ready;
    return `Python ${pythonVersion}，啟動 ${Math.round(bootMs)} 毫秒`;
  });

  await check('syntax', '基本語法、變數、迴圈與條件判斷', async () => {
    const out = await printed(
      'total = 0\nfor n in range(1, 11):\n    if n % 2 == 0:\n        total += n\nprint(total)\n' +
      'def twice(v):\n    return v * 2\nprint(f"{twice(21)}", [i * i for i in range(4)])\n',
    );
    expect(out === '30|42 [0, 1, 4, 9]', `輸出不符：${out}`);
    return out;
  });

  await check('command', '呼叫自訂角色指令', async () => {
    const r = await run('hero.moveRight(2)\nhero.sayWords("Hello")\n');
    expect(r.commands.map((c) => c.name).join() === 'move,move,say', '指令紀錄不符');
    expect(r.totalTicks === 40, `遊戲時間不符：${r.totalTicks}`);
    return `3 個動作，共 ${r.totalTicks / TICKS_PER_SECOND} 秒遊戲時間`;
  });

  await check('sensing', '動作後立即取得新狀態，供後續條件判斷', async () => {
    const out = await printed(
      'enemy = hero.findNearest()\nbefore = (hero.x, enemy.x)\nhero.moveRight()\nafter = (hero.x, enemy.x)\n' +
      'if hero.x == before[0] + 1 and enemy.x != before[1]:\n    print("新狀態", before, after)\nelse:\n    print("舊狀態", before, after)\n',
    );
    expect(out.startsWith('新狀態'), out);
    const r = await run(level.starterCode);
    expect(r.outcome === 'won', `範例程式未過關：${r.outcome}`);
    return `${out}；範例程式依敵人位置與生命值判斷後過關`;
  });

  await check('hero-values', '勇者的數值可以讀取、不能直接改，寫錯時提示', async () => {
    const field = { ...level, enemies: [], goal: { x: 0, y: 0 } };
    const gear = { attack: 10, defense: 3, mana: 50, skills: ['warcry' as const] };
    const { prints, error } = await runner.run('print(hero.health, hero.mana, hero.attack, hero.defense, hero.x, hero.y)\nhero.castSkill("warcry")\nprint(hero.attack)\nhero.waitMoment(10)\nprint(hero.attack)\n', field, gear);
    const out = error?.message ?? prints.map((p) => p.text).join('|');
    const { x, y, health } = field.hero;
    expect(out === `${health} 50 10 3 ${x} ${y}|15|10`, `讀到的數值不符：${out}`);
    for (const name of HERO_PROPERTIES.map(([n]) => n)) {
      const wrong = await runner.run(`print(hero.${name})\ntry:\n    hero.${name} = 999\nexcept Exception:\n    pass\nprint(hero.${name})\nhero.${name} += 1\n`, field, gear);
      expect(wrong.prints[0]?.text === wrong.prints[1]?.text, `hero.${name} 被改掉了`);
      expect(wrong.error?.line === 7 && wrong.error.message.includes('不能自己改'), `hero.${name} 的提示不符：${wrong.error?.message}`);
    }
    const called = (await runner.run('hero.attack()\n', field, gear)).error;
    expect(called?.message.includes('attackEnemy'), `提示不符：${called?.message}`);
    return `${out}；戰吼時攻擊跟著變；直接修改或加上括號時，會用中文提示`;
  });

  await check('look-at', '原地轉向，以及看不到敵人時傳回 None', async () => {
    const replayed = replay(level, (await run('enemy = hero.findNearest()\nhero.lookAt("up")\nhero.lookAt(enemy)\n')).commands);
    expect(replayed.commands.map((c) => c.args[0]).join() === 'up,slime-1', '轉向紀錄不符');
    expect(replayed.hero.facing === 'right' && replayed.hero.x === level.hero.x, `轉向後面向 ${replayed.hero.facing}`);
    const walled = { ...level, tiles: ['#####', '#.#.#', '#####'], hero: { x: 1, y: 1, health: 100 }, goal: { x: 0, y: 0 },
      enemies: [{ id: 'e', name: '敵人', health: 20, patrol: [[3, 1]] as [number, number][] }] };
    const seen = (await runner.run('print(hero.findNearest())\n', walled)).prints[0]?.text;
    expect(seen === 'None', `隔牆應看不到敵人，實際為 ${seen}`);
    const { error } = await run('hero.lookAt("north")\n');
    expect(error?.message.includes('"right"'), `提示不符：${error?.message}`);
    return '可面向指定方向或敵人且留在原地；隔牆的敵人看不到；方向打錯時會提示正確寫法';
  });

  await check('wait', '等待指定的回合數，寫錯時提示', async () => {
    for (const [code, ticks] of [['hero.waitMoment()', 20], ['hero.waitMoment(2)', 40], ['hero.waitMoment(0.5)', 10]] as const) {
      const { totalTicks } = await run(`${code}\n`);
      expect(totalTicks === ticks, `${code} 花了 ${totalTicks} 刻，預期 ${ticks} 刻`);
    }
    for (const wrong of ['0', '-1', '"2"', 'True', 'float("nan")', 'float("inf")', '0.2']) {
      const { error, totalTicks } = await run(`hero.waitMoment(${wrong})\n`);
      expect(/大於 0 的數字|0\.5 的倍數/.test(error?.message ?? '') && totalTicks === 0, `填 ${wrong} 時的結果不符：${error?.message}`);
    }
    return '不填為 1 回合（1 秒），可填 0.5 的倍數；填 0、負數、文字或 0.2 時提示正確寫法';
  });

  await check('jump', '三種跳躍、格擋、裝備限制，以及依敵人預備動作閃避', async () => {
    const field = { ...level, tiles: ['#######', '#.o...#', '#.....#', '#######'], hero: { x: 1, y: 1, health: 100 }, goal: { x: 0, y: 0 },
      enemies: [{ id: 'e', name: '敵人', health: 20, patrol: [[5, 2]] as [number, number][], attack: 'lasting' as const }] };
    const where = async (code: string, shoes: Gear['shoes']) => (await runner.run(`${code}\nprint(hero.x, hero.y)\n`, field, { shoes, shield: false })).prints[0]?.text;
    expect((await where('hero.jumpForward()', 'normal')) === '3 1', '皮鞋落點不符');
    expect((await where('hero.jumpPosition(2, 2)', 'upgraded')) === '2 2', '飛翔鞋落點不符');
    const fight = await runner.run(
      'hero.moveDown()\nhero.moveRight(3)\nenemy = hero.findNearest()\nfor n in range(3):\n    while not enemy.preparing:\n        hero.waitMoment(0.5)\n    hero.waitMoment(0.5)\n    hero.jumpHere()\nprint(hero.health)\n', field, { shoes: 'special', shield: false });
    expect(fight.prints[0]?.text === '100', `閃避後的生命不符：${fight.prints[0]?.text ?? fight.error?.message}`);
    const wrong = (await runner.run('hero.moveDown()\nhero.jumpPosition(2, 2)\n', field, { shoes: 'special', shield: false })).error;
    expect(wrong?.line === 2 && wrong.message.includes('飛翔鞋'), `提示不符：${wrong?.message}`);
    const block = 'hero.moveDown()\nhero.moveRight(3)\nenemy = hero.findNearest()\nwhile not enemy.preparing:\n    hero.waitMoment(0.5)\nprint(hero.shieldBlock(), hero.health)\n';
    expect((await runner.run(block, field, { shoes: null, shield: true })).prints[0]?.text === 'True 100', '格擋結果不符');
    expect((await runner.run(block, field)).error?.message.includes('要拿著盾'), '沒有盾時應提示錯誤');
    return '落點正確；連續三次躲過持續攻擊，生命未減少；格擋不受傷；裝備不對時提示錯誤行號';
  });

  await check('skills', '射擊、卷軸、冷卻與找陷阱', async () => {
    const field = { ...level, tiles: ['########', '#......#', '#......#', '########'], hiddenTraps: [[2, 2]] as [number, number][], hero: { x: 1, y: 1, health: 100 }, goal: { x: 0, y: 0 },
      enemies: [{ id: 'e', name: '敵人', health: 100, defense: 2, patrol: [[6, 1]] as [number, number][] }] };
    const print = async (code: string, gear: Partial<Gear>) => { const r = await runner.run(code, field, gear); return r.error?.message ?? r.prints.map((p) => p.text).join('|'); };
    expect((await print('enemy = hero.findNearest()\nhero.shootArrow(enemy)\nprint(enemy.health)\n', { arrow: { damage: 10, range: 6 } })) === '92', '射擊結果不符');
    const cast = await print('enemy = hero.findNearest()\nprint(hero.castSkill("freeze", enemy), enemy.health, hero.mana)\nprint(hero.canCast("freeze"), hero.countDown("freeze"))\nprint(hero.castSkill("freeze", enemy))\n', { skills: ['freeze'], mana: 60 });
    expect(cast === 'True 90 40|False 2.0|False' || cast === 'True 90 40|False 2|False', `冰凍結果不符：${cast}`);
    expect((await print('for trap in hero.search():\n    print(trap.x, trap.y, hero.distanceTo(trap))\n', {})) === '2 2 2', '找陷阱結果不符');
    expect((await print('hero.castSkill("light")\n', {})).includes('照明術'), '沒有卷軸時應提示');
    return '射擊扣除防禦；冰凍扣魔力並開始冷卻，冷卻中不能再用；找得到隱藏的陷阱';
  });

  await check('several', '用 while 迴圈逐一打倒兩三個敵人，全倒後繼續往下執行', async () => {
    const places: [number, number][] = [[4, 1], [6, 3], [3, 4]];
    const code = 'enemy = hero.findNearest()\ncount = 0\nwhile enemy:\n    hero.attackEnemy(enemy)\n    count += 1\n    enemy = hero.findNearest()\nprint(count, enemy)\nhero.moveRight()\nprint("繼續")\n';
    for (const chase of [false, true]) for (const count of [2, 3]) {
      const field = { ...level, tiles: ['########', ...Array<string>(4).fill('#......#'), '########'], hero: { x: 1, y: 2, health: 100 }, goal: { x: 0, y: 0 }, timeLimitSeconds: 120,
        enemies: places.slice(0, count).map((at, i) => ({ id: `e${i}`, name: '敵人', health: 20, chase, patrol: [at] })) };
      const r = await runner.run(code, field);
      const out = r.error?.message ?? r.prints.map((p) => p.text).join('|');
      expect(out === `${count * 2} None|繼續`, `${count} 個${chase ? '會追擊的' : '不動的'}敵人，結果不符：${out}`);
    }
    return '不動與會追擊的敵人，2 個與 3 個都全部打倒，迴圈結束後繼續執行';
  });

  await check('deterministic', '相同程式結果一致，且可只憑指令紀錄重播', async () => {
    const code = 'import random\nfor _ in range(6):\n    random.choice([hero.moveRight, hero.moveLeft])()\n';
    const [a, b] = [await run(code), await run(code)];
    const same = JSON.stringify(a.frames) === JSON.stringify(b.frames);
    expect(same, '兩次執行結果不同');
    expect(JSON.stringify(replay(level, a.commands).frames) === JSON.stringify(a.frames), '重播結果不同');
    return `${a.frames.length} 筆畫面紀錄完全相同`;
  });

  await check('errors', '取得錯誤行號並轉成中文', async () => {
    const cases: [string, string, number][] = [
      ['x = 1\nif x == 1\n    hero.moveRight()\n', 'SyntaxError', 2],
      ['hero.moveRight()\nhero.sayWords（"嗨"）\n', 'SyntaxError', 2],
      ['if True:\nhero.moveRight()\n', 'IndentationError', 2],
      ['hero.moveRight()\nhero.moveRigth()\n', 'AttributeError', 2],
      ['a = 1\nb = 2\nprint(c)\n', 'NameError', 3],
    ];
    const lines: string[] = [];
    for (const [code, type, line] of cases) {
      const { error } = await run(code);
      expect(error?.type === type && error.line === line, `預期 ${type} 第 ${line} 行，得到 ${error?.type} 第 ${error?.line} 行`);
      lines.push(`第 ${line} 行：${error.message}`);
    }
    return lines.join('　');
  });

  await check('step-limit', '沒有動作的無窮迴圈可自行偵測並指出行號', async () => {
    const times: number[] = [];
    for (const code of ['hero.moveRight()\nwhile True:\n    pass\n', 'while True: pass\n', 'while True:\n    try:\n        x = 1\n    except:\n        pass\n']) {
      const r = await run(code);
      expect(r.status === 'stepLimit', `狀態為 ${r.status}`);
      times.push(Math.round(r.wallMs));
    }
    return `三種寫法都已停止，耗時 ${times.join('、')} 毫秒`;
  });

  await check('hard-stop', '無法自行偵測的卡死可強制終止，期間介面仍可操作', async () => {
    let beats = 0;
    const heart = setInterval(() => beats++, 50);
    const original = runner.timeoutMs;
    runner.timeoutMs = 1500;
    const started = performance.now();
    try {
      await run('sum(iter(int, 1))\n'); // 在直譯器內部卡住，不會產生逐行事件
      expect(false, '程式竟然結束了');
    } catch (e) {
      expect(e instanceof RunStoppedError && e.reason === 'timeout', String(e));
    } finally {
      clearInterval(heart);
      runner.timeoutMs = original;
    }
    const elapsed = performance.now() - started;
    expect(beats > elapsed / 50 / 2, `介面只回應了 ${beats} 次`);
    return `${Math.round(elapsed)} 毫秒後終止，期間介面計時器回應 ${beats} 次`;
  });

  await check('recover', '強制終止後可重新執行正常程式', async () => {
    const started = performance.now();
    await runner.ready;
    const restart = Math.round(performance.now() - started);
    const out = await printed('hero.moveRight()\nprint(hero.x)\n');
    expect(out === '2', `輸出不符：${out}`);
    return `重建執行環境 ${restart} 毫秒，執行結果正確`;
  });

  await check('sandbox', '學生程式無法連網或讀取本站資料', async () => {
    const attempts = [
      'from pyodide.code import run_js\nrun_js("1 + 1")\n',
      'import ctypes\nctypes.CDLL(None).emscripten_run_script(b"self.escaped = 1")\nfrom pyodide.code import run_js\nrun_js("self.escaped")\n',
      'import js\njs.fetch("/")\n',
    ];
    for (const code of attempts) {
      // 被擋下時，Python 可能得到例外，也可能整個停擺並自動重建；兩者都不會讓後續程式執行
      const status = await run(code).then((r) => r.status, (e) => (e instanceof RunStoppedError ? e.reason : String(e)));
      expect(status === 'error' || status === 'crash', `未被擋下（${status}）：${code.split('\n')[0]}`);
    }
    expect((await printed('print("正常")\n')) === '正常', '之後無法恢復執行');
    return '三種常見的取用 JavaScript 手法都失敗，之後仍可正常執行';
  });

  await check('completion-names', '自動完成的指令表與 Python 實際指令一致', async () => {
    const out = await printed('for thing in (hero, hero.findNearest()):\n    print(",".join(n for n in dir(thing) if not n.startswith("_")))\n');
    const names = (list: string[]) => list.toSorted().join();
    const expected = [names([...HERO_COMMANDS.map((c) => c.name), ...HERO_PROPERTIES.map(([n]) => n)]), names(ENEMY_PROPERTIES.map(([n]) => n))].join('|');
    expect(out === expected, `Python：${out}；指令表：${expected}`);
    expect(HERO_COMMANDS.every((c) => c.name === 'search' || /^[a-z]+[A-Z][a-z]+$/.test(c.name)), '有指令缺少代表字母，或大寫字母超過一個');
    // 射擊與轉向共用 A（使用者 2026-12-23 同意）、開寶箱與確認共用 C、search 與施放共用 S、countDown 與往下走共用 D、喝藥水與跳到座標共用 P，其餘不重複
    const keys = HERO_COMMANDS.filter((c) => !['shootArrow', 'openChest', 'search', 'countDown', 'usePotion', 'useItem'].includes(c.name)).map((c) => c.name.replace(/[^A-Z]/g, ''));
    expect(new Set(keys).size === keys.length, `代表字母重複：${keys.join('')}`);
    const { error } = await run('hero.moveright()\n');
    expect(error?.message.includes('大小寫') && error.message.includes('moveRight'), `大小寫提示不符：${error?.message}`);
    for (const [old, now] of [['searchGround()', 'search'], ['cooldownOf("freeze")', 'countDown']]) {
      const { error: renamed } = await run(`hero.${old}\n`);
      expect(renamed?.message.includes(`請改成「${now}」`), `舊名稱的提示不符：${renamed?.message}`);
    }
    return `${HERO_COMMANDS.length} 個指令一致，代表字母 ${keys.join('、')} 不重複；大小寫打錯時會提示正確寫法`;
  });

  await check('audio', '音樂與音效都能載入並解碼', async () => {
    const context = new OfflineAudioContext(1, 1, 48_000);
    const names = Object.keys(audioUrls);
    let seconds = 0;
    for (const name of names) {
      try {
        const buffer = await context.decodeAudioData(await (await fetch(audioUrls[name]!)).arrayBuffer());
        expect(buffer.duration > 0.01, `${name} 沒有聲音內容`);
        seconds += buffer.duration;
      } catch (e) { throw new CheckFailed(`${name} 無法解碼：${(e as Error).message}`); }
    }
    return `${names.length} 個檔案，共 ${Math.round(seconds)} 秒`;
  });

  await check('sprite', '透明 PNG 與圖集切格', () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 200;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const pictures = Array.from({ length: 8 }, (_, frame) => {
      ctx.fillStyle = 'rgb(10, 200, 30)';
      ctx.fillRect(0, 0, 200, 200);
      sprite.draw(ctx, sprite.clip('walk', 'right'), frame, 100, 180, 100, 'right');
      return ctx.getImageData(0, 0, 200, 200).data;
    });
    const pixel = (data: Uint8ClampedArray, x: number, y: number) => [...data.slice((y * 200 + x) * 4, (y * 200 + x) * 4 + 3)].join();
    expect(pictures.every((p) => pixel(p, 30, 60) === '10,200,30'), '透明區域沒有露出背景');
    expect(pictures.every((p) => pixel(p, 100, 80) !== '10,200,30'), '角色沒有畫出來');
    expect(new Set(pictures.map((p) => p.join())).size === 8, '八格畫面沒有各自不同');
    return '透明區域露出背景，8 格畫面各不相同';
  });

  await check('equipment', '劍、盾圖層依掛載點顯示，並隨角色鏡像', async () => {
    const block = async (color: string) => {
      const c = new OffscreenCanvas(20, 20);
      const g = c.getContext('2d')!;
      g.fillStyle = color;
      g.fillRect(0, 0, 20, 20);
      return { slot: 'sword' as const, images: { right: await createImageBitmap(c) }, grip: { x: 10, y: 10 } };
    };
    const clip = {
      ...sprite.clip('idle', 'right'),
      mounts: { sword: [{ x: 200, y: 128, angle: 90, behind: false }], shield: [{ x: 128, y: 150, angle: 0, behind: true }] },
    };
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const equipped = { sword: await block('rgb(255, 0, 0)'), shield: { ...await block('rgb(0, 0, 255)'), slot: 'shield' as const } };
    const draw = (facing: 'right' | 'left', items: typeof equipped | undefined) => {
      ctx.clearRect(0, 0, 256, 256);
      sprite.draw(ctx, clip, 0, 128, 256 * 0.92, 256 / sprite.info.heightInTiles, facing, items);
      return (x: number, y: number) => [...ctx.getImageData(x, y, 1, 1).data].join();
    };
    const right = draw('right', equipped);
    expect(right(200, 128) === '255,0,0,255', '劍沒有畫在掛載點');
    expect(right(128, 150) !== '0,0,255,255', '盾沒有被身體遮住');
    expect(draw('left', equipped)(56, 128) === '255,0,0,255', '劍沒有隨角色鏡像');
    expect(draw('right', undefined)(200, 128) === '0,0,0,0', '未裝備時仍出現劍');
    return '前後層次、位置與鏡像正確（以色塊檢查，正式劍盾另由截圖確認）';
  });

  await check('shadow', '腳下陰影；身體離地時陰影留在地面', () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 768;
    const stage = new Stage(canvas, sprite, { slime: sprite, slime_blue: sprite, goblin: sprite, goblin_strong: sprite, goblin_big: sprite, goblin_big_pants: sprite, goblin_archer: sprite, troll: sprite, thief: sprite, golem_mini: sprite, golem: sprite }); // 只畫勇者，不會用到敵人圖
    const ctx = canvas.getContext('2d')!;
    const state = {
      id: 'hero', kind: 'hero' as const, name: '勇者', x: 4, y: 4, attack: 0, defense: 0, facing: 'right' as const,
      height: 0, jumpPose: 0, note: null, action: 'idle' as const, health: 100, maxHealth: 100, say: null, travelled: 0,
    };
    // 陰影中心與身體中段的顏色，分別和沒有角色時比較
    const sample = (entities: Parameters<Stage['draw']>[1]) => {
      stage.draw(level, entities, 0);
      const at = (x: number, y: number) => [...ctx.getImageData(x, y, 1, 1).data].join();
      return { ground: at(576, 620), body: at(576, 560) };
    };
    const [empty, standing, jumping] = [sample([]), sample([state]), sample([{ ...state, height: 1 }])];
    expect(standing.body !== empty.body, '站立時沒有畫出身體');
    expect(jumping.body === empty.body, '離地後身體沒有往上移');
    expect(jumping.ground !== empty.ground, '離地後地面沒有陰影');
    return '身體上移 1 格，陰影仍在原本的地面位置';
  });

  await check('editor', '編輯器可輸入 Python 並標示錯誤', async () => {
    const original = editor.code;
    editor.code = 'hero.moveRight(';
    const { error } = await run(editor.code);
    editor.showError(error);
    await new Promise((r) => requestAnimationFrame(r));
    const marked = editor.view.dom.querySelector('.cm-lintRange-error') !== null;
    editor.code = original;
    editor.showError(null);
    expect(marked, '沒有顯示錯誤標記');
    return `已標示：${error!.message}`;
  });

  await check('drawing-speed', '畫面流暢度（200 個角色同時播放 3 秒）', async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 768;
    canvas.style.cssText = 'position:fixed;inset:0;margin:auto;z-index:9;box-shadow:0 0 0 100vmax #0008';
    document.body.append(canvas);
    const ctx = canvas.getContext('2d')!;
    const walk = sprite.clip('walk', 'right');
    const gaps: number[] = [];
    const costs: number[] = [];
    let last = 0;
    const start = performance.now();
    await new Promise<void>((resolve) => {
      const step = (now: number) => {
        if (last) gaps.push(now - last);
        last = now;
        const t0 = performance.now();
        ctx.fillStyle = '#c4e0ad';
        ctx.fillRect(0, 0, 1280, 768);
        for (let i = 0; i < 200; i++) {
          const x = (i * 97 + now * 0.05) % 1280;
          sprite.draw(ctx, walk, (Math.floor(now / 90) + i) % walk.frames, x, 100 + (i % 10) * 70, 80, i % 2 ? 'left' : 'right');
        }
        costs.push(performance.now() - t0);
        if (now - start < 3000) requestAnimationFrame(step);
        else resolve();
      };
      requestAnimationFrame(step);
    });
    canvas.remove();
    const sorted = gaps.toSorted((a, b) => a - b);
    const fps = 1000 / (gaps.reduce((a, b) => a + b, 0) / gaps.length);
    const p95 = sorted[Math.floor(sorted.length * 0.95)]!;
    const cost = costs.reduce((a, b) => a + b, 0) / costs.length;
    const detail = `平均每秒 ${fps.toFixed(1)} 格，95% 的間隔在 ${p95.toFixed(1)} 毫秒內，每格繪圖指令 ${cost.toFixed(1)} 毫秒`;
    expect(fps >= 30, detail);
    return detail;
  });

  await check('offline', '沒有使用外部網站的資源', () => {
    const outside = performance.getEntriesByType('resource').map((e) => e.name)
      .filter((url) => /^(https?|wss?):/.test(url) && new URL(url).origin !== location.origin);
    expect(outside.length === 0, `外部資源：${outside.join('、')}`);
    const bytes = performance.getEntriesByType('resource').reduce((sum, e) => sum + (e as PerformanceResourceTiming).decodedBodySize, 0);
    return `全部來自本站，共 ${(bytes / 1024 / 1024).toFixed(1)} MB（未壓縮）`;
  });

  return results;
}
