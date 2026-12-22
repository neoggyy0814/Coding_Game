/** 自動檢測：在目前這台電腦、這個瀏覽器實際執行，不以文件推定。 */
import { TICKS_PER_SECOND, replay, type LevelData } from './engine/world.ts';
import type { CodeEditor } from './editor/editor.ts';
import type { Sprite } from './render/sprite.ts';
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
    const r = await run('hero.right(2)\nhero.say("Hello")\n');
    expect(r.commands.map((c) => c.name).join() === 'move,move,say', '指令紀錄不符');
    expect(r.totalTicks === 36, `遊戲時間不符：${r.totalTicks}`);
    return `3 個動作，共 ${r.totalTicks / TICKS_PER_SECOND} 秒遊戲時間`;
  });

  await check('sensing', '動作後立即取得新狀態，供後續條件判斷', async () => {
    const out = await printed(
      'enemy = hero.find_enemy()\nbefore = (hero.x, enemy.x)\nhero.right()\nafter = (hero.x, enemy.x)\n' +
      'if hero.x == before[0] + 1 and enemy.x != before[1]:\n    print("新狀態", before, after)\nelse:\n    print("舊狀態", before, after)\n',
    );
    expect(out.startsWith('新狀態'), out);
    const r = await run(level.starterCode);
    expect(r.outcome === 'won', `範例程式未過關：${r.outcome}`);
    return `${out}；範例程式依敵人位置與生命值判斷後過關`;
  });

  await check('deterministic', '相同程式結果一致，且可只憑指令紀錄重播', async () => {
    const code = 'import random\nfor _ in range(6):\n    random.choice([hero.right, hero.left])()\n';
    const [a, b] = [await run(code), await run(code)];
    const same = JSON.stringify(a.frames) === JSON.stringify(b.frames);
    expect(same, '兩次執行結果不同');
    expect(JSON.stringify(replay(level, a.commands).frames) === JSON.stringify(a.frames), '重播結果不同');
    return `${a.frames.length} 筆畫面紀錄完全相同`;
  });

  await check('errors', '取得錯誤行號並轉成中文', async () => {
    const cases: [string, string, number][] = [
      ['x = 1\nif x == 1\n    hero.right()\n', 'SyntaxError', 2],
      ['hero.right()\nhero.say（"嗨"）\n', 'SyntaxError', 2],
      ['if True:\nhero.right()\n', 'IndentationError', 2],
      ['hero.right()\nhero.rigth()\n', 'AttributeError', 2],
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
    for (const code of ['hero.right()\nwhile True:\n    pass\n', 'while True: pass\n', 'while True:\n    try:\n        x = 1\n    except:\n        pass\n']) {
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
    const out = await printed('hero.right()\nprint(hero.x)\n');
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

  await check('sprite', '透明 PNG 與圖集切格', () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 200;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const pictures = Array.from({ length: 8 }, (_, frame) => {
      ctx.fillStyle = 'rgb(10, 200, 30)';
      ctx.fillRect(0, 0, 200, 200);
      sprite.draw(ctx, 'walk', frame, 100, 180, 100, 'right');
      return ctx.getImageData(0, 0, 200, 200).data;
    });
    const pixel = (data: Uint8ClampedArray, x: number, y: number) => [...data.slice((y * 200 + x) * 4, (y * 200 + x) * 4 + 3)].join();
    expect(pictures.every((p) => pixel(p, 30, 60) === '10,200,30'), '透明區域沒有露出背景');
    expect(pictures.every((p) => pixel(p, 100, 80) !== '10,200,30'), '角色沒有畫出來');
    expect(new Set(pictures.map((p) => p.join())).size === 8, '八格畫面沒有各自不同');
    return '透明區域露出背景，8 格畫面各不相同';
  });

  await check('editor', '編輯器可輸入 Python 並標示錯誤', async () => {
    const original = editor.code;
    editor.code = 'hero.right(';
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
          sprite.draw(ctx, 'walk', (sprite.frameAt('walk', now / 1000) + i) % 8, x, 100 + (i % 10) * 70, 80, i % 2 ? 'left' : 'right');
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
