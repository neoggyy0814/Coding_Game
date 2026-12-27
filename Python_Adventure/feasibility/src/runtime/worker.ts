/** 背景執行緒：同時容納 Python 與遊戲世界，因此指令可同步推進世界並取回最新狀態。 */
import type { PyodideAPI } from 'pyodide';
import runtimeSource from './student_runtime.py?raw';
import { CommandError, World, WorldEndedError, type Cell, type Direction, type Gear, type LevelData, type Spell } from '../engine/world.ts';
import type { FromWorker, RunResult, ToWorker } from './protocol.ts';

type RunFunction = (source: string, call: (name: string, args: string, line: number) => string, seed: number) => string;

const RUNTIME_URL = 'https://runtime.invalid/'; // 不存在的網址；所有讀取都由下方記憶體內容回應
const send = (message: FromWorker) => self.postMessage(message);
let runStudentCode: RunFunction;
let countLines: (source: string) => number | undefined;

async function init(assets: Extract<ToWorker, { type: 'init' }>['assets']): Promise<void> {
  const started = performance.now();
  const files: Record<string, [ArrayBuffer, string]> = {
    'pyodide.asm.wasm': [assets.wasm, 'application/wasm'],
    'python_stdlib.zip': [assets.stdlib, 'application/zip'],
  };
  self.fetch = async (input) => {
    const url = input instanceof Request ? input.url : String(input);
    const file = url.startsWith(RUNTIME_URL) ? files[url.slice(RUNTIME_URL.length)] : undefined;
    if (!file) throw new TypeError(`隔離環境不提供網路：${url}`);
    return new Response(file[0], { headers: { 'Content-Type': file[1] } });
  };
  const load = (source: string) =>
    import(/* @vite-ignore */ URL.createObjectURL(new Blob([source], { type: 'text/javascript' })));

  const { loadPyodide } = await load(assets.pyodide);
  const { default: createPyodideModule } = await load(assets.pyodideAsm);
  const pyodide: PyodideAPI = await loadPyodide({
    indexURL: RUNTIME_URL,
    packageBaseUrl: RUNTIME_URL,
    lockFileContents: assets.lock,
    createPyodideModule,
    jsglobals: { setTimeout, clearTimeout, setInterval, clearInterval, Object, Promise },
  });
  pyodide.FS.writeFile('/home/pyodide/student_runtime.py', runtimeSource);
  ({ run: runStudentCode, count_lines: countLines } = pyodide.pyimport('student_runtime'));
  send({
    type: 'ready',
    pythonVersion: pyodide.runPython('import sys; sys.version.split()[0]'),
    bootMs: performance.now() - started,
  });
}

function run(code: string, level: LevelData, gear: Partial<Gear>): RunResult {
  const started = performance.now();
  const world = new World(level, gear);
  const prints: RunResult['prints'] = [];

  const dispatch = (name: string, args: unknown[], line: number): unknown => {
    switch (name) {
      case 'move': return world.move(args[0] as Direction, line);
      case 'lookAt': return world.lookAt(args[0] as string, line);
      case 'attack': return world.attack(args[0] as string, line);
      case 'shootArrow': return world.shootArrow(args[0] as string, line);
      case 'castSkill': return world.castSkill(args[0] as string, args[1] as string | Cell | null, line, (args[2] as Spell | undefined) ?? null);
      case 'canCast': return world.canCast(args[0] as string, (args[1] as Spell | undefined) ?? null);
      case 'countDown': return world.countDown(args[0] as string);
      case 'findItem': return world.findItem();
      case 'openChest': return world.openChest(args[0] as string, line);
      case 'usePotion': return world.usePotion(args[0] as string, line);
      case 'useItem': return world.useItem(args[0] as string, line);
      case 'keys': return world.hero.keys;
      case 'findTraps': return world.findTraps();
      case 'jumpForward': return world.jumpForward(line);
      case 'jumpPosition': return world.jumpPosition(args[0] as number, args[1] as number, line);
      case 'jumpHere': return world.jumpHere(line);
      case 'shieldBlock': return world.shieldBlock(line);
      case 'wait': return world.wait(args[0] as number, line);
      case 'say': return world.say(args[0] as string, line);
      case 'enemyNames': return world.enemyNames;
      case 'findEnemy': return world.findEnemy();
      case 'entity': return world.entity(args[0] as string);
      case 'distance': return world.distance({ x: args[0] as number, y: args[1] as number });
      case 'print':
        if (prints.length < 1000) prints.push({ tick: world.tick, text: String(args[0]).slice(0, 500) });
        return null;
      default: throw new CommandError(`沒有「${name}」這個指令。`);
    }
  };
  const call = (name: string, args: string, line: number): string => {
    try {
      const value = dispatch(name, JSON.parse(args), line);
      return JSON.stringify({ tick: world.tick, value: value ?? null });
    } catch (e) {
      if (e instanceof WorldEndedError) return JSON.stringify({ tick: world.tick, ended: true });
      if (e instanceof CommandError) return JSON.stringify({ tick: world.tick, error: e.message });
      throw e;
    }
  };

  const summary = JSON.parse(runStudentCode(code, call, 1));
  return {
    ...summary, frames: world.frames, commands: world.commands, prints, opened: world.opened, drunk: world.drunk, picked: world.picked,
    outcome: world.outcome, totalTicks: world.tick, wallMs: performance.now() - started,
  };
}

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  try {
    if (data.type === 'init') await init(data.assets);
    else if (data.type === 'count') send({ type: 'count', id: data.id, lines: countLines(data.code) ?? null });
    else send({ type: 'result', id: data.id, result: run(data.code, data.level, data.gear) });
  } catch (e) {
    send({ type: 'fatal', message: e instanceof Error ? `${e.name}: ${e.message}` : String(e) });
  }
};
