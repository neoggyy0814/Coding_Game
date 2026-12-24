/** 存檔：自動記在這台電腦的瀏覽器，也可以匯出成檔案，換電腦再匯入。內容不含姓名、學校等個人資料。 */
import type { LevelData } from '../engine/world.ts';
import type { Loadout } from './loadout.ts';

const GAME = 'python-adventure';
/** 改動內容格式時加 1，並在 parseSave 處理舊版 */
const VERSION = 1;
const STORAGE_KEY = 'python-adventure-save';
export const MAX_SAVE_SIZE = 1_000_000;
const MAX_CODE_LENGTH = 20_000;
const MAX_COUNT = 999_999;

export interface SaveData {
  /** 通關的關卡代號 */
  cleared: string[];
  /** 每一關寫的程式；沒有改過的不記 */
  codes: Record<string, string>;
  job: string;
  /** 欄位 → 道具代號 */
  worn: Record<string, string>;
  gold: number;
  keys: number;
  /** 打開過的寶箱，見 chestKey */
  opened: string[];
}

/** 內容不能用；訊息直接給學生看 */
export class SaveError extends Error {}

export const chestKey = (level: string, chest: string) => `${level}/${chest}`;

export function serialize(data: SaveData): string {
  return JSON.stringify({ game: GAME, version: VERSION, ...data }, null, 2);
}

/** 檔案可能被改過或來自別的程式：逐項檢查，不認得的關卡、寶箱與道具略過 */
export function parseSave(text: string, levels: LevelData[]): SaveData {
  let raw: Record<string, unknown> | null = null;
  try { raw = JSON.parse(text); } catch { /* 下面一併處理 */ }
  if (typeof raw !== 'object' || raw?.game !== GAME) throw new SaveError('這不是這個遊戲的存檔，請選別的檔案。');
  if (raw.version !== VERSION) throw new SaveError('這個存檔的版本和現在的遊戲不同，不能使用。');

  const strings = (value: unknown) => new Set(Array.isArray(value) ? value.filter((v) => typeof v === 'string') : []);
  const record = (value: unknown) => new Map(Object.entries(typeof value === 'object' && value ? value : {}).filter((e): e is [string, string] => typeof e[1] === 'string'));
  const count = (value: unknown) => (Number.isInteger(value) ? Math.min(MAX_COUNT, Math.max(0, value as number)) : 0);
  const [cleared, opened, codes] = [strings(raw.cleared), strings(raw.opened), record(raw.codes)];
  return {
    cleared: levels.map((l) => l.id).filter((id) => cleared.has(id)),
    codes: Object.fromEntries(levels.flatMap(({ id }) => (codes.has(id) ? [[id, codes.get(id)!.slice(0, MAX_CODE_LENGTH)]] : []))),
    job: String(raw.job),
    worn: Object.fromEntries(record(raw.worn)),
    gold: count(raw.gold), keys: count(raw.keys),
    opened: levels.flatMap((l) => (l.chests ?? []).map((c) => chestKey(l.id, c.id))).filter((key) => opened.has(key)),
  };
}

/** 瀏覽器不讓網頁存資料時，只在這次有效，仍可匯出檔案 */
export function storeSave(data: SaveData): void {
  try { localStorage.setItem(STORAGE_KEY, serialize(data)); } catch { /* 見上 */ }
}
export function loadSave(levels: LevelData[]): SaveData | null {
  try {
    const text = localStorage.getItem(STORAGE_KEY);
    return text === null ? null : parseSave(text, levels);
  } catch { return null; }
}

/** 過關後才結算寶箱：每個寶箱只給一次，鑰匙也在這時扣掉。回傳得到的金幣 */
export function settleChests(level: LevelData, results: { id: string; usedKey: boolean }[], loadout: Loadout, opened: Set<string>, usualGold: number): number {
  let gold = 0;
  for (const { id, usedKey } of results) {
    const key = chestKey(level.id, id);
    const chest = level.chests?.find((c) => c.id === id);
    if (!chest || opened.has(key)) continue;
    opened.add(key);
    gold += chest.gold ?? usualGold;
    if (usedKey) loadout.keys--;
  }
  loadout.gold += gold;
  return gold;
}
