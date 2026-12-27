/** 用滑鼠或手指縮放、拖曳關卡地圖。只換看的位置，不影響遊戲進度與重播。 */
import { ZOOM } from '../render/battle.ts';

/** 畫面的縮放與位移，單位為畫布像素；放大後不會露出地圖以外的地方 */
export interface View { zoom: number; x: number; y: number }

/** 滑鼠滾一格約放大這麼多；觸控板兩指縮放時瀏覽器會附上 Ctrl，一次的量小得多 */
const WHEEL = 0.0014;
const PINCH = 0.01;
const LINE = 33;
/** 按住移動超過這麼多才算拖曳，單位為螢幕像素 */
const DRAG_START = 5;
const EASE_MS = 450;

const FULL: View = { zoom: 1, x: 0, y: 0 };
const mix = (a: View, b: View, t: number): View => ({ zoom: a.zoom + (b.zoom - a.zoom) * t, x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

export class MapHand {
  private readonly canvas: HTMLCanvasElement;
  private readonly allowed: () => boolean;
  private view: View | null = null;
  /** 手動的視角佔幾成；鬆開時漸漸變成 0，回到自動的視角 */
  private weight = 0;
  private leaving = false;
  /** 目前畫在畫面上的視角，下一次縮放由這裡接著 */
  private shown: View = FULL;
  /** 這次執行中玩家動過視角，之後不再自動拉近 */
  touched = false;

  /** area 為關卡畫面的外框；allowed：現在能不能縮放（開場演出時不行） */
  constructor(area: HTMLElement, canvas: HTMLCanvasElement, allowed: () => boolean) {
    this.canvas = canvas;
    this.allowed = allowed;
    const onMap = (e: Event) => allowed() && (e.target === canvas || (e.target as Element).classList.contains('foe'));

    area.addEventListener('wheel', (e) => {
      if (!onMap(e) || !e.deltaY) return;
      // 已經看到整張地圖，再往外滾就讓頁面捲動
      if (!e.ctrlKey && e.deltaY > 0 && this.shown.zoom <= 1.001) return;
      e.preventDefault();
      const amount = e.deltaY * (e.deltaMode ? LINE : 1);
      this.zoomAt(e.clientX, e.clientY, Math.exp(-amount * (e.ctrlKey && Math.abs(amount) < 50 ? PINCH : WHEEL)));
    }, { passive: false });

    let drag: { id: number; x: number; y: number; moving: boolean } | null = null;
    area.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch' && e.button === 0 && onMap(e) && this.shown.zoom > 1.001) drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moving: false };
    });
    window.addEventListener('pointermove', (e) => {
      if (drag?.id !== e.pointerId) return;
      if (!drag.moving && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < DRAG_START) return;
      drag.moving = true;
      this.pan(e.clientX - drag.x, e.clientY - drag.y);
      [drag.x, drag.y] = [e.clientX, e.clientY];
      canvas.classList.add('dragging');
    });
    const drop = () => {
      // 拖曳放開時不算點到敵人
      if (drag?.moving) {
        const swallow = (e: Event) => { e.stopPropagation(); e.preventDefault(); };
        window.addEventListener('click', swallow, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
      }
      drag = null;
      canvas.classList.remove('dragging');
    };
    window.addEventListener('pointerup', drop);
    window.addEventListener('pointercancel', drop);

    // 觸控：兩指縮放；放大後一指拖曳。沒放大時一指仍是捲動頁面
    let last: { x: number; y: number; spread: number; count: number } | null = null;
    const read = ({ touches }: TouchEvent) => {
      const [a, b] = [touches[0]!, touches[1] ?? touches[0]!];
      return { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2, spread: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), count: Math.min(2, touches.length) };
    };
    area.addEventListener('touchstart', (e) => { last = onMap(e) ? read(e) : null; }, { passive: true });
    area.addEventListener('touchmove', (e) => {
      if (!last || !allowed() || (e.touches.length < 2 && this.shown.zoom <= 1.001)) return;
      e.preventDefault();
      const now = read(e);
      if (now.count === last.count) {
        this.pan(now.x - last.x, now.y - last.y);
        if (now.count === 2 && last.spread > 0) this.zoomAt(now.x, now.y, now.spread / last.spread);
      }
      last = now;
    }, { passive: false });
    area.addEventListener('touchend', (e) => { last = e.touches.length ? read(e) : null; }, { passive: true });
    area.addEventListener('touchcancel', () => { last = null; }, { passive: true });
  }

  /** 停下來：漸漸回到整張地圖 */
  release(): void { this.leaving = true; }

  /** 重新執行：交還給自動的視角 */
  restart(): void {
    this.touched = false;
    this.release();
  }

  /** 換關 */
  clear(): void {
    this.view = null;
    this.touched = this.leaving = false;
    this.weight = 0;
  }

  /** 手動的視角與它佔的比例；沒有動過時為 null */
  update(elapsed: number): { view: View; weight: number } | null {
    if (this.leaving && this.view) {
      this.weight -= matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : elapsed / EASE_MS;
      if (this.weight <= 0) this.view = null;
    }
    if (!this.view) this.leaving = false;
    this.canvas.classList.toggle('zoomed', this.shown.zoom > 1.001 && this.allowed());
    return this.view && { view: this.view, weight: this.weight };
  }

  /** auto 為自動的視角；回傳這一刻要用的 */
  blend(auto: View, hand: { view: View; weight: number } | null): View {
    this.shown = hand ? mix(auto, hand.view, hand.weight) : auto;
    return this.shown;
  }

  private set(zoom: number, x: number, y: number): void {
    const { width, height } = this.canvas;
    const inside = (at: number, size: number) => Math.min(0, Math.max(size - size * zoom, at));
    this.shown = this.view = { zoom, x: inside(x, width), y: inside(y, height) };
    this.weight = 1;
    this.leaving = false;
    this.touched = true;
  }

  private zoomAt(clientX: number, clientY: number, ratio: number): void {
    const rect = this.canvas.getBoundingClientRect();
    const [mx, my] = [((clientX - rect.left) / rect.width) * this.canvas.width, ((clientY - rect.top) / rect.height) * this.canvas.height];
    const { zoom, x, y } = this.shown;
    const next = Math.min(ZOOM, Math.max(1, zoom * ratio));
    this.set(next, mx - ((mx - x) / zoom) * next, my - ((my - y) / zoom) * next);
  }

  private pan(dx: number, dy: number): void {
    const scale = this.canvas.width / this.canvas.getBoundingClientRect().width;
    const { zoom, x, y } = this.shown;
    this.set(zoom, x + dx * scale, y + dy * scale);
  }
}
