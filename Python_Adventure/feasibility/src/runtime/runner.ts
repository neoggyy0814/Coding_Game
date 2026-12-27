/**
 * 主頁面端的 Python 執行管理。
 *
 * 隔離結構：主頁面 → 沙箱框架（sandbox="allow-scripts"，獨立的不透明來源）→ 背景執行緒。
 * 框架的內容安全政策禁止一切連網，因此即使學生程式取得 JavaScript 能力，
 * 仍讀不到本站儲存資料、主頁面內容，也送不出資料。
 * 框架回傳的內容一律視為不可信資料：只能當文字顯示，不可當成 HTML。
 */
import type { Gear, LevelData } from '../engine/world.ts';
import type { FromWorker, RunResult, RuntimeAssets, ToWorker } from './protocol.ts';

const CSP = "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; worker-src data:";

/**
 * Chrome 在不透明來源的框架內無法以 blob: 載入模組型背景執行緒，而 Pyodide 只支援模組型。
 * 因此先用 data: 載入這段極短的啟動碼，再由它匯入真正的程式。
 */
const BOOTSTRAP = `
onmessage = async ({ data }) => {
  onmessage = null;
  await import(URL.createObjectURL(new Blob([data.source], { type: 'text/javascript' })));
  onmessage({ data: data.init });
};`;

/** 在沙箱框架內執行：保管執行資源、建立與終止背景執行緒、轉送訊息 */
const HOST_SCRIPT = `
let assets, worker;
function spawn() {
  worker?.terminate();
  const { worker: source, ...rest } = assets;
  const current = worker = new Worker(${JSON.stringify('data:text/javascript,' + encodeURIComponent(BOOTSTRAP))}, { type: 'module' });
  current.onmessage = (e) => { if (current === worker) parent.postMessage(e.data, '*'); };
  current.onerror = (e) => parent.postMessage({ type: 'fatal', message: e.message || '背景執行緒載入失敗' }, '*');
  current.postMessage({ source, init: { type: 'init', assets: rest } });
}
addEventListener('message', (e) => {
  if (e.source !== parent) return;
  if (e.data.type === 'assets') { assets = e.data.assets; spawn(); }
  else if (e.data.type === 'restart') spawn();
  else worker.postMessage(e.data);
});
parent.postMessage({ type: 'host-ready' }, '*');
`;

type StopReason = 'timeout' | 'user' | 'crash';
const STOP_MESSAGES: Record<StopReason, string> = {
  timeout: '程式執行太久，已自動停止。',
  user: '已停止執行。',
  crash: '這段程式讓 Python 停擺，已中止。',
};

/** 執行被中止；此時執行環境已開始自動重建，可等待 runner.ready */
export class RunStoppedError extends Error {
  readonly reason: StopReason;
  constructor(reason: StopReason) {
    super(STOP_MESSAGES[reason]);
    this.reason = reason;
  }
}

interface Boot { pythonVersion: string; bootMs: number }

export class PythonRunner {
  /** 背景執行的實際時間上限（毫秒）；與遊戲時間無關 */
  timeoutMs = 10_000;
  ready!: Promise<Boot>;
  private frame!: HTMLIFrameElement;
  private nextId = 1;
  private bootResolve!: (info: Boot) => void;
  private bootReject!: (error: Error) => void;
  private counting: { id: number; resolve: (lines: number | null) => void } | null = null;
  private pending: { id: number; timer: number; resolve: (r: RunResult) => void; reject: (e: Error) => void } | null = null;

  async start(baseUrl: string): Promise<Boot> {
    this.expectBoot();
    const get = async (name: string) => {
      const response = await fetch(new URL(name, baseUrl));
      if (!response.ok) throw new Error(`無法載入 ${name}（HTTP ${response.status}）`);
      return response;
    };
    const text = (name: string) => get(name).then((r) => r.text());
    const bytes = (name: string) => get(name).then((r) => r.arrayBuffer());
    const [worker, pyodide, pyodideAsm, lock, wasm, stdlib] = await Promise.all([
      text('worker.js'), text('pyodide.js'), text('pyodide.asm.js'), text('pyodide-lock.json'),
      bytes('pyodide.asm.wasm'), bytes('python_stdlib.zip'),
    ]);
    const assets: RuntimeAssets = { worker, pyodide, pyodideAsm, lock, wasm, stdlib };

    addEventListener('message', (event) => {
      if (event.source !== this.frame.contentWindow) return;
      if (event.data?.type === 'host-ready') {
        this.post({ type: 'assets', assets }, [wasm, stdlib]);
      } else {
        this.receive(event.data as FromWorker);
      }
    });
    this.frame = document.createElement('iframe');
    this.frame.sandbox.add('allow-scripts');
    this.frame.hidden = true;
    this.frame.title = 'Python 執行環境';
    this.frame.srcdoc =
      `<!doctype html><meta http-equiv="Content-Security-Policy" content="${CSP}"><script>${HOST_SCRIPT}</script>`;
    document.body.append(this.frame);
    return this.ready;
  }

  async run(code: string, level: LevelData, gear: Partial<Gear> = {}): Promise<RunResult> {
    await this.ready;
    if (this.pending) throw new Error('上一個程式還在執行。');
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => this.stop('timeout'), this.timeoutMs);
      this.pending = { id, timer, resolve, reject };
      this.post({ type: 'run', id, code, level, gear });
    });
  }

  /** 程式行數（敘述數），與執行時的判定用同一套規則；語法看不懂、或已有更新的一次計算時為 null */
  async count(code: string): Promise<number | null> {
    await this.ready;
    this.counting?.resolve(null);
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.counting = { id, resolve };
      this.post({ type: 'count', id, code });
    });
  }

  /** 強制終止背景執行緒並重新建立乾淨的 Python 環境 */
  stop(reason: StopReason = 'user'): void {
    if (!this.pending) return;
    const { reject, timer } = this.pending;
    clearTimeout(timer);
    this.pending = null;
    this.counting?.resolve(null);
    this.counting = null;
    this.expectBoot();
    this.post({ type: 'restart' });
    reject(new RunStoppedError(reason));
  }

  private expectBoot(): void {
    this.ready = new Promise((resolve, reject) => { this.bootResolve = resolve; this.bootReject = reject; });
    this.ready.catch(() => {}); // 由 await ready 的呼叫端處理
  }

  private post(message: ToWorker | { type: 'assets'; assets: RuntimeAssets } | { type: 'restart' }, transfer: Transferable[] = []): void {
    this.frame.contentWindow!.postMessage(message, '*', transfer);
  }

  private receive(message: FromWorker): void {
    if (message.type === 'ready') {
      this.bootResolve(message);
    } else if (message.type === 'result' && message.id === this.pending?.id) {
      clearTimeout(this.pending.timer);
      this.pending.resolve(message.result);
      this.pending = null;
    } else if (message.type === 'count' && message.id === this.counting?.id) {
      this.counting.resolve(message.lines);
      this.counting = null;
    } else if (message.type === 'fatal') {
      console.warn('Python 執行環境：', message.message);
      if (this.pending) this.stop('crash'); // 直譯器毀損後不可再用，必須重建
      else this.bootReject(new Error(message.message));
    }
  }
}
