/** 播放速度：按一下換下一種。只影響播放，不影響模擬結果；設定記在這台電腦的瀏覽器，換關保留。 */
const STORAGE_KEY = 'python-adventure-speed';
/** rate 為正常速度的幾倍；step 為每按一次「逐格」直接前進到下一個動作停點 */
const SPEEDS = [
  { id: 'step', label: '逐格', rate: 1, step: true },
  { id: '0.5', label: '0.5 倍速', rate: 0.5, step: false },
  { id: '1', label: '1 倍速', rate: 1, step: false },
  { id: '2', label: '2 倍速', rate: 2, step: false },
  { id: '4', label: '4 倍速', rate: 4, step: false },
];

export class SpeedButton {
  private index: number;
  private readonly button: HTMLButtonElement;
  private readonly hint: HTMLElement;

  constructor(button: HTMLButtonElement, hint: HTMLElement, onChange: () => void) {
    [this.button, this.hint] = [button, hint];
    let saved: string | null = null;
    try { saved = localStorage.getItem(STORAGE_KEY); } catch { /* 無法讀取時用預設值 */ }
    this.index = SPEEDS.findIndex((s) => s.id === saved);
    if (this.index < 0) this.index = SPEEDS.findIndex((s) => s.id === '1');
    button.onclick = () => {
      this.index = (this.index + 1) % SPEEDS.length;
      try { localStorage.setItem(STORAGE_KEY, SPEEDS[this.index]!.id); } catch { /* 無法儲存時，只在這次有效 */ }
      this.render();
      onChange();
    };
    this.render();
  }

  get rate(): number { return SPEEDS[this.index]!.rate; }
  get isStep(): boolean { return SPEEDS[this.index]!.step; }

  private render(): void {
    const { label } = SPEEDS[this.index]!;
    this.button.querySelector('span')!.textContent = label;
    this.button.setAttribute('aria-label', `播放速度：${label}，按一下換下一種`);
    this.hint.textContent = this.isStep ? '按一次走一步' : '';
  }
}
