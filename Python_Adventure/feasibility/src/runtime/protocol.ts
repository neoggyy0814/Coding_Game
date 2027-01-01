import type { CommandRecord, Frame, Gear, LevelData, Outcome, World } from '../engine/world.ts';

export interface RuntimeAssets {
  /** 皆由父頁面從同一網站取得後傳入；隔離框架本身不能連網 */
  worker: string;
  pyodide: string;
  pyodideAsm: string;
  lock: string;
  wasm: ArrayBuffer;
  stdlib: ArrayBuffer;
}

export interface RunError { type: string; line: number; column: number; message: string; raw: string }

export interface RunResult {
  status: 'finished' | 'ended' | 'error' | 'stepLimit';
  error: RunError | null;
  /** 程式行數（敘述數）；語法看不懂時為 null */
  lines: number | null;
  /** [遊戲刻, 行號] */
  trace: [number, number][];
  frames: Frame[];
  commands: CommandRecord[];
  prints: { tick: number; text: string }[];
  /** 打開的寶箱；過關才算數 */
  opened: World['opened'];
  /** 撿到的金幣；過關才算數 */
  picked: World['picked'];
  /** 喝掉的藥水；過關才從庫存扣掉 */
  drunk: World['drunk'];
  /** caught：程式超過行數上限，被追上 */
  outcome: Outcome | 'caught';
  /** 敵人都倒下後留在原地，被巨石壓扁 */
  stalled?: boolean;
  totalTicks: number;
  wallMs: number;
}

export type ToWorker =
  | { type: 'init'; assets: Omit<RuntimeAssets, 'worker'> }
  | { type: 'count'; id: number; code: string }
  | { type: 'run'; id: number; code: string; level: LevelData; gear: Partial<Gear> };

export type FromWorker =
  | { type: 'ready'; pythonVersion: string; bootMs: number }
  | { type: 'count'; id: number; lines: number | null }
  | { type: 'result'; id: number; result: RunResult }
  | { type: 'fatal'; message: string };
