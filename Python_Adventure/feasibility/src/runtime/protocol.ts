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
  /** [遊戲刻, 行號] */
  trace: [number, number][];
  frames: Frame[];
  commands: CommandRecord[];
  prints: { tick: number; text: string }[];
  /** 打開的寶箱；過關才算數 */
  opened: World['opened'];
  outcome: Outcome;
  totalTicks: number;
  wallMs: number;
}

export type ToWorker =
  | { type: 'init'; assets: Omit<RuntimeAssets, 'worker'> }
  | { type: 'run'; id: number; code: string; level: LevelData; gear: Partial<Gear> };

export type FromWorker =
  | { type: 'ready'; pythonVersion: string; bootMs: number }
  | { type: 'result'; id: number; result: RunResult }
  | { type: 'fatal'; message: string };
