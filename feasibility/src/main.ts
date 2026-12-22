import atlasInfo from '../assets/test-walk.json';
import atlasUrl from '../assets/test-walk.png';
import levelData from '../levels/test-01.json';
import { runChecks, type CheckResult } from './checks.ts';
import { CodeEditor } from './editor/editor.ts';
import { TICKS_PER_SECOND, World, type LevelData } from './engine/world.ts';
import { Sprite, type AtlasInfo } from './render/sprite.ts';
import { Stage, Timeline } from './render/stage.ts';
import type { RunResult } from './runtime/protocol.ts';
import { PythonRunner, RunStoppedError } from './runtime/runner.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const level = levelData as unknown as LevelData;
const buttons = {
  run: $<HTMLButtonElement>('run'), stop: $<HTMLButtonElement>('stop'), pause: $<HTMLButtonElement>('pause'),
  replay: $<HTMLButtonElement>('replay'), check: $<HTMLButtonElement>('check'), save: $<HTMLButtonElement>('save'),
};
const seek = $<HTMLInputElement>('seek');

const OUTCOMES: Record<RunResult['outcome'], string> = {
  running: '程式執行完畢，還沒有完成目標。', won: '完成目標！', lost: '勇者倒下了。', timeUp: '時間到。',
};

function showMessage(text: string, good = false): void {
  $('message').textContent = text;
  $('message').classList.toggle('good', good);
}

const editor = new CodeEditor($('editor'), level.starterCode);
const sprite = await Sprite.load(atlasUrl, atlasInfo as AtlasInfo);
const stage = new Stage($<HTMLCanvasElement>('stage'), sprite);
const runner = new PythonRunner();

let result: RunResult | null = null;
let timeline = new Timeline(new World(level).frames);
let position = 0; // 播放位置，單位為遊戲刻
let playing = false;
let previousTime = 0;

/** 畫面更新率由瀏覽器決定；遊戲進度只依經過時間換算，不受更新率影響 */
function render(now: number): void {
  if (playing) {
    position = Math.min(timeline.lastTick, position + ((now - previousTime) / 1000) * TICKS_PER_SECOND);
    if (position >= timeline.lastTick) finishPlayback();
  }
  previousTime = now;
  stage.draw(level, timeline.at(position), position);
  seek.value = String(position);
  $('clock').textContent = `${(position / TICKS_PER_SECOND).toFixed(1)} 秒`;
  if (result) {
    let line = 0;
    for (const [tick, n] of result.trace) { if (tick > position) break; line = n; }
    editor.highlight(playing || position < timeline.lastTick ? line : 0);
    $('output').textContent = result.prints.filter((p) => p.tick <= position).map((p) => p.text).join('\n');
  }
  requestAnimationFrame(render);
}

function finishPlayback(): void {
  playing = false;
  buttons.pause.disabled = true;
  if (!result) return;
  editor.showError(result.error);
  if (result.error) showMessage(`第 ${result.error.line} 行：${result.error.message}`);
  else showMessage(OUTCOMES[result.outcome], result.outcome === 'won');
}

function play(from: number): void {
  position = from;
  playing = true;
  buttons.pause.disabled = false;
  buttons.pause.textContent = '暫停';
  showMessage('');
}

function setBusy(busy: boolean): void {
  buttons.run.disabled = buttons.check.disabled = busy;
  buttons.stop.disabled = !busy;
}

buttons.run.onclick = async () => {
  setBusy(true);
  playing = false;
  editor.showError(null);
  editor.highlight(0);
  showMessage('');
  try {
    result = await runner.run(editor.code, level);
    timeline = new Timeline(result.frames);
    seek.max = String(timeline.lastTick);
    seek.disabled = buttons.replay.disabled = false;
    play(0);
  } catch (e) {
    showMessage(e instanceof RunStoppedError ? `${e.message}正在重新準備 Python…` : `執行環境發生問題：${(e as Error).message}`);
    await runner.ready;
    if (e instanceof RunStoppedError) showMessage(`${e.message}可以修改後再執行。`);
  } finally {
    setBusy(false);
  }
};
buttons.stop.onclick = () => runner.stop('user');
buttons.replay.onclick = () => play(0);
buttons.pause.onclick = () => {
  playing = !playing;
  buttons.pause.textContent = playing ? '暫停' : '繼續';
};
seek.oninput = () => {
  playing = false;
  buttons.pause.disabled = false;
  buttons.pause.textContent = '繼續';
  position = Number(seek.value);
};

let bootMs = 0;
let loadMs = 0;
let report = '';

function environment(): Record<string, unknown> {
  const gl = document.createElement('canvas').getContext('webgl2');
  const info = gl?.getExtension('WEBGL_debug_renderer_info');
  return {
    瀏覽器: navigator.userAgent, 網址: location.origin, 安全內容環境: isSecureContext, 跨來源隔離: crossOriginIsolated,
    處理器執行緒: navigator.hardwareConcurrency, 螢幕: `${screen.width}×${screen.height}，像素比 ${devicePixelRatio}`,
    WebGL2: gl && info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : Boolean(gl),
    首次可執行毫秒: Math.round(loadMs), Python啟動毫秒: Math.round(bootMs),
  };
}

buttons.check.onclick = async () => {
  setBusy(true);
  buttons.stop.disabled = true;
  playing = false;
  $('results').replaceChildren();
  $('summary').textContent = '檢測中…';
  const addRow = (r: CheckResult) => {
    const row = $<HTMLTableSectionElement>('results').insertRow();
    row.dataset.check = r.id;
    row.className = r.passed ? 'passed' : 'failed';
    for (const text of [r.passed ? '通過' : '未通過', r.title, r.detail]) row.insertCell().textContent = text;
  };
  const results = await runChecks({ runner, level, sprite, editor, bootMs, onResult: addRow });
  const passed = results.filter((r) => r.passed).length;
  $('summary').textContent = `${results.length} 項中通過 ${passed} 項`;
  report = JSON.stringify({ 時間: new Date().toISOString(), 環境: environment(), 結果: results }, null, 2);
  $('results').dataset.report = report;
  buttons.save.disabled = false;
  setBusy(false);
};
buttons.save.onclick = () => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([report], { type: 'application/json' }));
  link.download = 'Python冒險_本機檢測結果.json';
  link.click();
  URL.revokeObjectURL(link.href);
};

requestAnimationFrame(render);
try {
  const boot = await runner.start(new URL('runtime/', document.baseURI).href);
  bootMs = boot.bootMs;
  loadMs = performance.now();
  $('status').textContent = `Python ${boot.pythonVersion} 已就緒`;
  setBusy(false);
} catch (e) {
  $('status').textContent = `Python 載入失敗：${(e as Error).message}`;
}
