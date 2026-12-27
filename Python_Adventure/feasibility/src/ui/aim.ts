/**
 * 滑鼠移上或鍵盤聚焦就選到圖示。滑鼠要停住才算：
 * 往旁邊的按鈕移動時，途中經過的其他圖示不會換掉原本選的那一件。
 */
const REST_MS = 90;
/** 手抖動幾像素以內仍算停住 */
const STILL = 5;

export function aimAt(root: HTMLElement, selector: string, aim: (button: HTMLElement) => void): void {
  let timer = 0;
  let from = { x: 0, y: 0 };
  let over: HTMLElement | null = null;
  const clear = () => { clearTimeout(timer); over = null; };
  root.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const button = (e.target as Element).closest<HTMLElement>(selector);
    if (!button) { clear(); return; }
    if (button === over && Math.hypot(e.clientX - from.x, e.clientY - from.y) <= STILL) return;
    clear();
    over = button;
    from = { x: e.clientX, y: e.clientY };
    timer = window.setTimeout(() => { if (button.isConnected) aim(button); }, REST_MS);
  });
  root.addEventListener('pointerleave', clear);
  root.addEventListener('pointerdown', clear);
  root.addEventListener('focusin', (e) => {
    const button = (e.target as Element).closest<HTMLElement>(selector);
    if (button) aim(button);
  });
}
