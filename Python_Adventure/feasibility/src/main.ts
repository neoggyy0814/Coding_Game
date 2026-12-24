import heroInfo from '../../assets/characters/hero/hero.json';
import slimeInfo from '../../assets/characters/slime/slime.json';
import equipmentInfo from '../../assets/equipment/equipment.json';
import { soundCues } from './audio/cues.ts';
import { AudioPlayer } from './audio/player.ts';
import worldMap from '../map/world-map.json';
import { runChecks, type CheckResult } from './checks.ts';
import { setAvailable } from './editor/completion.ts';
import { CodeEditor } from './editor/editor.ts';
import { TICKS_PER_SECOND, World, type Cell, type LevelData } from './engine/world.ts';
import { WorldRoute, levelTitle } from './map/route.ts';
import { BattleShow } from './render/battle.ts';
import { Sprite, loadEquipment, loadImage, type CharacterInfo, type Equipment, type EquipmentInfo } from './render/sprite.ts';
import { Stage, Timeline } from './render/stage.ts';
import type { RunResult } from './runtime/protocol.ts';
import { PythonRunner, RunStoppedError } from './runtime/runner.ts';
import { EquipScreen } from './ui/equip-screen.ts';
import { MapScreen } from './ui/map-screen.ts';
import { CHEST_GOLD, ITEMS, Loadout } from './ui/loadout.ts';
import { SavePanel } from './ui/save-panel.ts';
import { chestKey, loadSave, parseSave, serialize, settleChests, storeSave, type SaveData } from './ui/save.ts';
import { SidePanel } from './ui/side-panel.ts';
import { SoundPanel } from './ui/sound-panel.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const route = new WorldRoute(worldMap.nodes);
/** 所有關卡檔。地圖上的關卡排在前面，依編號稱為第幾關；測試場在後，用自己的名稱 */
const levels = Object.values(import.meta.glob<LevelData>('../levels/*.json', { eager: true, import: 'default' }))
  .map((data) => ({ data, order: route.ofLevel(data.id)?.order ?? Infinity }))
  .sort((a, b) => (a.order === b.order ? a.data.id.localeCompare(b.data.id) : a.order - b.order))
  .map(({ data, order }) => (order === Infinity ? data : { ...data, name: levelTitle(order) }));
const testLevel = levels.find((l) => l.id === 'test-01')!;
let level = levels[0]!;
const buttons = {
  run: $<HTMLButtonElement>('run'), stop: $<HTMLButtonElement>('stop'), pause: $<HTMLButtonElement>('pause'),
  replay: $<HTMLButtonElement>('replay'), reset: $<HTMLButtonElement>('reset'), check: $<HTMLButtonElement>('check'), save: $<HTMLButtonElement>('save'),
};
const seek = $<HTMLInputElement>('seek');

const OUTCOMES: Record<RunResult['outcome'], string> = {
  running: '程式執行完畢，還沒有完成目標。', won: '完成目標！', lost: '勇者倒下了。', timeUp: '時間到。',
};

function showMessage(text: string, good = false): void {
  $('message').textContent = text;
  $('message').classList.toggle('good', good);
  $('to-map').hidden = true;
}

const editor = new CodeEditor($('editor'), level.starterCode, () => autosave());
// 檔名在 assets/ 內不重複，直接以檔名對應網址
const imageUrls = Object.fromEntries(
  Object.entries(import.meta.glob<string>('../../assets/**/*.{png,webp}', { eager: true, query: '?url', import: 'default' }))
    .map(([path, url]) => [path.split('/').pop()!, url]),
);
const [sprite, slime] = await Promise.all([heroInfo, slimeInfo].map((info) => Sprite.load(info as CharacterInfo, imageUrls))) as [Sprite, Sprite];
const mapImages = Object.fromEntries(await Promise.all(
  Object.entries(import.meta.glob<string>('../../assets/worldmap/*', { eager: true, query: '?url', import: 'default' }))
    .map(async ([path, url]) => { const name = path.split('/').pop()!; return [name.split('.')[0]!, await loadImage(name, { [name]: url })] as const; }),
));
const stage = new Stage($<HTMLCanvasElement>('stage'), sprite, slime);
const runner = new PythonRunner();
const audio = new AudioPlayer();
const soundPanel = new SoundPanel(audio);
audio.music('world');

const loadout = new Loadout();
const cleared = new Set<string>();
/** 以前過關時打開過的寶箱 */
const openedChests = new Set<string>();
let result: RunResult | null = null;
/** 這次播放用的關卡：加上以前的執行留下的紀錄 */
let played: LevelData = level;
let timeline = new Timeline(new World(level, loadout.gear).frames);
let show = new BattleShow(timeline);
let cues = soundCues(timeline);
/** 下一個還沒播的音效 */
let nextCue = 0;
let position = 0; // 播放位置，單位為遊戲刻
let playing = false;
let previousTime = 0;

/** 畫面更新率由瀏覽器決定；遊戲進度只依經過時間換算，不受更新率影響 */
function render(now: number): void {
  if (playing) {
    position = Math.min(timeline.lastTick, position + ((now - previousTime) / 1000) * TICKS_PER_SECOND);
    playCues();
    if (position >= timeline.lastTick) finishPlayback();
  }
  previousTime = now;
  if (!$('level-screen').hidden) drawLevel(now);
  if (!$('map-screen').hidden) map.render(now);
  requestAnimationFrame(render);
}

/** 只在正常播放時出聲；離開分頁再回來時，中間錯過的音效不補播 */
const LATE_TICKS = 4;
function playCues(): void {
  for (; nextCue < cues.length && cues[nextCue]!.tick <= position; nextCue++) {
    if (position - cues[nextCue]!.tick <= LATE_TICKS) audio.play(cues[nextCue]!.sound);
  }
}

function drawLevel(now: number): void {
  const entities = timeline.at(position);
  stage.draw(played, entities, now / 1000, show.at(position), timeline.groundAt(position));
  panel.update(entities);
  const { health, maxHealth, mana = 0, maxMana = 0 } = entities.find((e) => e.id === 'hero')!;
  $('health-fill').style.width = `${(health / maxHealth) * 100}%`;
  $('health-value').textContent = String(health);
  $('mana-fill').style.width = `${maxMana ? (mana / maxMana) * 100 : 0}%`;
  $('mana-value').textContent = String(mana);
  seek.value = String(position);
  $('clock').textContent = `${(position / TICKS_PER_SECOND).toFixed(1)} 秒`;
  if (result) {
    let line = 0;
    for (const [tick, n] of result.trace) { if (tick > position) break; line = n; }
    editor.highlight(playing || position < timeline.lastTick ? line : 0);
    const text = result.prints.filter((p) => p.tick <= position).map((p) => p.text).join('\n');
    if ($('output').textContent !== text) {
      $('output').textContent = text;
      $('output').scrollTop = $('output').scrollHeight; // 輸出較多時，顯示最新的一行
    }
  }
}

// ── 世界地圖、裝備畫面與關卡畫面 ──

const codes = new Map(levels.map((l) => [l.id, l.starterCode]));
const backgrounds = new Map<string, ImageBitmap>();
for (const l of levels) if (l.background) backgrounds.set(l.id, await loadImage(l.background, imageUrls));
const levelSelect = $<HTMLSelectElement>('level');
levelSelect.append(...levels.map((l) => new Option(l.name, l.id)));

function openLevel(next: LevelData): void {
  codes.set(level.id, editor.code);
  level = next;
  restart();
  editor.code = codes.get(level.id)!;
  panel.open(level);
}

/** 各關踩過的隱藏陷阱；重新執行時先標示出來 */
const stepped = new Map<string, Cell[]>();
function rememberTraps({ frames }: RunResult): void {
  const known = stepped.get(level.id) ?? [];
  for (const { spent } of frames) {
    const isSame = ([x, y]: Cell) => x === spent![0] && y === spent![1];
    if (spent && level.hiddenTraps?.some(isSame) && !known.some(isSame)) known.push(spent);
  }
  stepped.set(level.id, known);
}

/** 標示踩過的陷阱與打開過的寶箱 */
function prepared(): LevelData {
  return { ...level, knownTraps: stepped.get(level.id), openedChests: level.chests?.map((c) => c.id).filter((id) => openedChests.has(chestKey(level.id, id))) };
}

/** 關卡回到一開始的狀態，不影響程式碼 */
function restart(): void {
  result = null;
  played = prepared();
  timeline = new Timeline(new World(played, loadout.gear).frames);
  show = new BattleShow(timeline);
  position = 0;
  playing = false;
  $('pause-label').textContent = '暫停';
  seek.max = '0';
  seek.disabled = buttons.replay.disabled = buttons.pause.disabled = true;
  stage.background = backgrounds.get(level.id) ?? null;
  editor.showError(null);
  editor.highlight(0);
  $('output').textContent = '';
  showMessage('');
}

const equipment = new Map<string, Equipment>();
for (const [id, info] of Object.entries(equipmentInfo.items)) equipment.set(id, await loadEquipment(info as EquipmentInfo, imageUrls));
// 暫用的手持圖，握持點與正式的劍相同
for (const { held } of Object.values(ITEMS)) {
  if (held?.startsWith('temp_')) equipment.set(held, await loadEquipment({ slot: 'sword', name: held, images: { right: `${held}_256.png` }, grip: { x: 128, y: 192 } }, imageUrls));
}

const map = new MapScreen(route, mapImages, sprite, levels, {
  arrive: (next) => setDestination(next),
  step: () => audio.play('step'),
});
const panel = new SidePanel(loadout, imageUrls);
const applyLoadout = () => {
  const [main, off] = [ITEMS[loadout.worn.main ?? ''], ITEMS[loadout.worn.off ?? '']];
  stage.equipped = map.equipped = { sword: equipment.get(main?.held ?? ''), shield: off?.part === '副手' ? equipment.get(off.held ?? '') : undefined };
  setAvailable((needs) => panel.isShown(needs), loadout.gear.skills);
  autosave();
};
const equipScreen = new EquipScreen($('equip-screen'), loadout, imageUrls, applyLoadout);

// ── 存檔 ──

let saveTimer = 0;
/** 有變動就自動記下來；連續打字時，停一下才記 */
function autosave(): void {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => storeSave(progress()), 500);
}
window.addEventListener('pagehide', () => storeSave(progress()));

function progress(): SaveData {
  codes.set(level.id, editor.code);
  const written = levels.filter((l) => codes.get(l.id) !== l.starterCode).map((l) => [l.id, codes.get(l.id)!]);
  const { job, worn, gold, keys } = loadout;
  return { cleared: [...cleared], codes: Object.fromEntries(written), job, worn, gold, keys, opened: [...openedChests] };
}

/** 換成另一份進度；沒有指定時回到最初 */
function applyProgress(save?: SaveData): void {
  cleared.clear();
  openedChests.clear();
  stepped.clear();
  for (const id of save?.cleared ?? []) cleared.add(id);
  for (const key of save?.opened ?? []) openedChests.add(key);
  for (const l of levels) codes.set(l.id, save?.codes[l.id] ?? l.starterCode);
  loadout.restore(save);
  restart();
  editor.code = codes.get(level.id)!;
  map.setCleared(cleared);
  panel.closeHints();
  equipScreen.refresh();
  applyLoadout();
}

const savePanel = new SavePanel({
  exportText: () => serialize(progress()),
  importText: (text) => {
    applyProgress(parseSave(text, levels));
    showMap();
  },
  restart: () => {
    applyProgress();
    showMap();
  },
});
applyProgress(loadSave(levels) ?? undefined);

/** 裝備只能在進入關卡前更換，因此進入關卡時才套用並清除上次的播放 */
let destination = level;
function setDestination(next: LevelData): void {
  destination = next;
  levelSelect.value = next.id;
  $('destination').textContent = next.name.replace(/（.*）$/, '');
  $('destination').classList.toggle('long', next.name.length > 7);
}
function showScreen(name: 'map' | 'equip' | 'level'): void {
  $('map-screen').hidden = name !== 'map';
  $('equip-screen').hidden = name !== 'equip';
  $('level-screen').hidden = name !== 'level';
  soundPanel.toggle(false);
  soundPanel.place(name === 'level');
  savePanel.toggle(false);
  savePanel.place(name === 'level');
  if (name === 'equip') equipScreen.render();
  audio.hush();
  audio.duck(false);
  audio.music(name === 'map' ? 'world' : name);
}
function showMap(): void {
  playing = false;
  map.returnFrom(destination.id);
  showScreen('map');
}
function enterLevel(): void {
  openLevel(destination);
  showScreen('level');
  audio.speak('voice_depart', 0.6);
}
$('depart').onclick = $('map-depart').onclick = enterLevel;
$('map-equip').onclick = () => showScreen('equip');
$('equip-back').onclick = $('back').onclick = $('to-map').onclick = showMap;
$<HTMLButtonElement>('depart').disabled = false; // 圖片載入完才能出發
levelSelect.onchange = () => {
  setDestination(levels.find((l) => l.id === levelSelect.value)!);
  playing = false;
  showScreen('equip');
};
setDestination(level);

for (const [id, name] of [['face', 'hero_face.png'], ['health-icon', 'icon_health.png'], ['magic-icon', 'icon_magic.png']] as const) {
  $<HTMLImageElement>(id).src = imageUrls[name]!;
}

/** 依視窗等比縮放，下方留一列給測試工具 */
function fit(): void {
  const scale = Math.min(document.documentElement.clientWidth / 1440, (window.innerHeight - 36) / 720);
  document.documentElement.style.setProperty('--scale', String(Math.max(0.5, scale)));
}
window.addEventListener('resize', fit);
fit();

function finishPlayback(): void {
  playing = false;
  buttons.pause.disabled = true;
  if (!result) return;
  editor.showError(result.error);
  if (result.error) showMessage(`第 ${result.error.line} 行：${result.error.message}`);
  else showMessage(OUTCOMES[result.outcome], result.outcome === 'won');
  if (!result.error && result.outcome === 'won') {
    cleared.add(level.id);
    map.setCleared(cleared);
    const gold = settleChests(level, result.opened, loadout, openedChests, CHEST_GOLD);
    if (gold > 0) showMessage(`${OUTCOMES.won}得到 ${gold} 金幣。`, true);
    autosave();
    $('to-map').hidden = false;
  }
  if (result.error) {
    audio.play('error');
    audio.speak('voice_error', 0.4);
  }
  if (result.error || result.outcome === 'running') audio.music('level');
  else {
    void audio.jingle(result.outcome === 'won' ? 'clear' : 'fail', 'level');
    audio.speak(result.outcome === 'won' ? 'voice_clear' : 'voice_retry', 1.5);
  }
}

/** 開始、暫停或繼續播放；音效從目前位置接續，暫停時降低音樂 */
function setPlaying(on: boolean): void {
  playing = on;
  audio.duck(!on);
  if (!on) return;
  nextCue = cues.findIndex((c) => c.tick >= position);
  if (nextCue < 0) nextCue = cues.length;
  audio.music(level.enemies.length > 0 ? level.music ?? 'battle_light' : 'level');
}

function play(from: number): void {
  audio.hush();
  position = from;
  setPlaying(true);
  buttons.pause.disabled = false;
  $('pause-label').textContent = '暫停';
  showMessage('');
}

function setBusy(busy: boolean): void {
  savePanel.setBusy(busy);
  buttons.run.disabled = buttons.reset.disabled = buttons.check.disabled = levelSelect.disabled = $<HTMLButtonElement>('back').disabled = busy;
  // 停止與執行共用同一個位置
  buttons.run.hidden = busy;
  buttons.stop.hidden = !busy;
  buttons.stop.disabled = !busy;
}

buttons.run.onclick = async () => {
  setBusy(true);
  playing = false;
  audio.hush();
  editor.showError(null);
  editor.highlight(0);
  showMessage('');
  try {
    const setup = prepared();
    result = await runner.run(editor.code, setup, loadout.gear);
    played = setup;
    rememberTraps(result);
    timeline = new Timeline(result.frames, result.totalTicks);
    show = new BattleShow(timeline);
    cues = soundCues(timeline);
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
buttons.stop.onclick = () => { audio.hush(); runner.stop('user'); };
/** 程式碼與關卡都回到最初的樣子，不再詢問；接著按 Ctrl+Z 可以找回程式碼 */
buttons.reset.onclick = () => {
  audio.hush();
  audio.duck(false);
  audio.music('level');
  restart();
  editor.code = level.starterCode;
  editor.view.focus();
};
buttons.replay.onclick = () => play(0);
buttons.pause.onclick = () => {
  setPlaying(!playing);
  $('pause-label').textContent = playing ? '暫停' : '繼續';
};
seek.oninput = () => {
  audio.hush();
  playing = false;
  buttons.pause.disabled = false;
  $('pause-label').textContent = '繼續';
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
  if ($('level-screen').hidden) enterLevel(); // 編輯器要在畫面上才能檢測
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
  const results = await runChecks({ runner, level: testLevel, sprite, editor, bootMs, onResult: addRow });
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
  $('run-label').textContent = '執行';
  setBusy(false);
} catch (e) {
  $('status').textContent = `Python 載入失敗：${(e as Error).message}`;
}
