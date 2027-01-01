/** 商店畫面：左側商品，右側說明與購買。購買規則在 shop.ts。 */
import { ITEMS, JOBS, SLOTS, type Item, type Loadout } from './loadout.ts';
import { aimAt } from './aim.ts';
import { changesText, itemText } from './equip-screen.ts';
import { COUNT, bump, countUp } from './reward-timeline.ts';
import { GOODS, buy, stateOf, stockOf, type Category, type Good, type GoodState } from './shop.ts';

const CATEGORIES: Category[] = ['主手', '副手', '頭部', '身體', '護手', '飾品', '消耗品'];
const COLUMNS = 6;
/** 正式圖還沒放進來時的消耗品 */
const DRAWN: Record<string, string> = {
  key: `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><g transform="rotate(45 64 64)" stroke="#2a1409" stroke-width="5" stroke-linejoin="round" fill="#f0b93c"><path d="M57 56h14v56H57z"/><path d="M71 82h16v11H71zM71 98h20v11H71z"/><path fill-rule="evenodd" d="M64 8a27 27 0 1 1 0 54a27 27 0 0 1 0-54zM64 23a12 12 0 1 0 0 24a12 12 0 0 0 0-24z"/></g><path d="M80 24q12 3 15 14" fill="none" stroke="#fff3c0" stroke-width="5" stroke-linecap="round"/></svg>')}`,
  potion_health: `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><g stroke="#2a1409" stroke-width="5" stroke-linejoin="round"><path fill="#dff1fb" d="M52 34v20a34 34 0 1 0 24 0V34z"/><path fill="#e0384a" d="M33 78a31 31 0 1 0 62 0q-16-9-31 0t-31 0z"/><path fill="#f0b93c" d="M47 26h34v11H47z"/><path fill="#8a5426" d="M53 11h22v15H53z"/></g><circle cx="52" cy="92" r="5" fill="#ffb3ba"/><circle cx="68" cy="99" r="4" fill="#ffb3ba"/></svg>')}`,
  potion_mana: `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><g stroke="#2a1409" stroke-width="5" stroke-linejoin="round"><path fill="#dff1fb" d="M52 34v20a34 34 0 1 0 24 0V34z"/><path fill="#3f7fe8" d="M33 78a31 31 0 1 0 62 0q-16-9-31 0t-31 0z"/><path fill="#f0b93c" d="M47 26h34v11H47z"/><path fill="#8a5426" d="M53 11h22v15H53z"/></g><circle cx="52" cy="92" r="5" fill="#bcd6ff"/><circle cx="68" cy="99" r="4" fill="#bcd6ff"/></svg>')}`,
};

export interface ShopEvents {
  /** 金錢或裝備有變動：立刻存檔 */
  changed(): void;
  sound(name: string, volume: number): void;
}

export class ShopScreen {
  private readonly root: HTMLElement;
  private readonly loadout: Loadout;
  private readonly urls: Record<string, string>;
  private readonly events: ShopEvents;
  private category: Category | null = null;
  /** 上架的商品 */
  private goods: Good[] = GOODS;
  /** 還有商品沒進貨時，貨架最下面的說明 */
  private later: string | undefined;
  private selected: Good = GOODS[0]!;
  /** 正在確認要不要買 */
  private confirming = false;
  /** 金幣數字正在跑動 */
  private counting: { from: number; start: number | null } | null = null;

  constructor(root: HTMLElement, loadout: Loadout, urls: Record<string, string>, events: ShopEvents) {
    this.root = root;
    this.loadout = loadout;
    this.urls = urls;
    this.events = events;
    const background = urls['shop_background.webp'] ?? urls['shop_background.webp'];
    if (background) root.style.background = `url(${background}) 50% 50%/cover`;
    root.addEventListener('click', (event) => {
      const button = (event.target as Element).closest<HTMLButtonElement>('[data-good], [data-category], [data-act]');
      // 連點的第二下可能落在剛換上的按鈕，不算數
      if (button && !button.disabled && !(button.dataset.act && event.detail > 1)) this.click(button.dataset);
    });
    // 移上就看說明；正在確認購買時不換
    aimAt(root, '[data-good]', (button) => {
      if (this.confirming || button.dataset.good === this.selected.id) return;
      this.selected = this.goods.find((g) => g.id === button.dataset.good)!;
      this.mark();
    });
    root.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.confirming) this.click({ act: 'cancel' });
    });
  }

  /** stock：上架的商品；null 為商店試用，全部都有。keeper 為店員的頭像 */
  open(stock: ReadonlySet<string> | null, keeper = 'shop_keeper.webp', later?: string): void {
    this.later = later;
    this.root.querySelector('.keeper')!.innerHTML = this.urls[keeper] ? `<img src="${this.urls[keeper]}" alt="">` : '';
    this.goods = stock ? GOODS.filter((good) => stock.has(good.id)) : GOODS;
    this.category = null;
    this.selected = this.goods[0]!;
    this.confirming = false;
    this.counting = null;
    this.say(!stock ? '商店試用：全部開放，不會寫進存檔。' : '歡迎光臨！慢慢看。');
    this.render();
  }

  private say(text: string): void { this.root.querySelector('.words')!.textContent = text; }

  private click({ good, category, act }: DOMStringMap): void {
    const { loadout, selected } = this;
    let focus = '[data-act]:not(:disabled)';
    if (category !== undefined) {
      this.category = (category || null) as Category | null;
      this.selected = this.goods.find((g) => !this.category || g.category === this.category)!;
      this.confirming = false;
      focus = `[data-category="${category}"]`;
    } else if (good) {
      this.selected = this.goods.find((g) => g.id === good)!;
      this.confirming = false;
      focus = `[data-good="${good}"]`;
    } else if (act === 'buy') this.confirming = true;
    else if (act === 'cancel') this.confirming = false;
    else if (act === 'confirm') {
      const from = loadout.gold;
      if (!this.confirming || !buy(selected, loadout)) return;
      this.confirming = false;
      this.events.changed(); // 先存檔，再播動畫
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) this.counting = { from, start: null };
      this.events.sound('land', 0.8);
      this.say(`買到${selected.name}了，剩下 ${loadout.gold} 金幣。`);
      if (!this.root.querySelector('[data-act]')) focus = `[data-good="${selected.id}"]`;
    } else if (act === 'wear') {
      loadout.wear(selected.id);
      this.events.changed();
      this.events.sound('equip', 1);
      this.say(`穿上${selected.name}了。`);
      focus = `[data-good="${selected.id}"]`;
    }
    this.render();
    (this.root.querySelector<HTMLElement>(focus) ?? this.root.querySelector<HTMLElement>(`[data-good="${this.selected.id}"]`))?.focus({ preventScroll: true });
  }

  private image(good: Good): string {
    const { item, supply } = good;
    const src = item ? this.urls[item.icon] : this.urls[supply!.icon] ?? DRAWN[supply!.id];
    return `<img src="${src}" alt="">`;
  }

  private cell(good: Good | undefined): string {
    if (!good) return '<div class="cell"></div>';
    const state = stateOf(good, this.loadout);
    const label = { owned: '已擁有', full: '已滿', short: `${good.price} 金幣，金幣不夠`, ready: `${good.price} 金幣` }[state.kind];
    const mark = { owned: '已擁有', full: '已滿', short: String(good.price), ready: String(good.price) }[state.kind];
    return `<div class="cell ${state.kind}"><button data-good="${good.id}" aria-label="${good.name}，${label}">${this.image(good)}<span>${mark}</span></button></div>`;
  }

  private comparison(item: Item): string {
    const { loadout } = this;
    if (!item.jobs.includes(loadout.job)) return `<p class="cannot">${loadout.jobInfo.name}不能用這件裝備。</p>`;
    if (Object.values(loadout.worn).includes(item.id)) return '';
    const slot = loadout.slotFor(item.id);
    const worn = ITEMS[loadout.worn[slot] ?? ''];
    return `<p class="compare">${worn ? `換下${worn.name}` : `${SLOTS[slot].part}還沒有裝備，穿上後`}：${changesText(item, worn)}</p>`;
  }

  private action(good: Good, state: GoodState): string {
    const { loadout } = this;
    if (this.confirming && state.kind === 'ready') return `<p>用 ${good.price} 金幣買${good.name}？買後剩 <b>${loadout.gold - good.price}</b> 金幣。</p><div><button class="go title" data-act="confirm">確定購買</button><button class="blue" data-act="cancel">先不要</button></div>`;
    if (state.kind === 'owned') {
      if (Object.values(loadout.worn).includes(good.id)) return '<p>已經擁有，正穿在身上。</p>';
      return good.item!.jobs.includes(loadout.job) ? '<p>已經擁有。</p><div><button class="go title" data-act="wear">穿上</button></div>' : '<p>已經擁有。</p>';
    }
    const [text, button] = {
      full: [`最多帶 ${good.supply?.max} 個`, '已經滿了'],
      short: [state.kind === 'short' ? `還差 ${state.missing} 金幣` : '', '購買'], ready: ['', '購買'],
    }[state.kind] as [string, string];
    return `<p>${text}</p><div><button class="go title" data-act="buy"${state.kind === 'ready' ? '' : ' disabled'}>${button}</button></div>`;
  }

  private detail(good: Good): string {
    const { item, supply } = good;
    const everyone = item?.jobs.length === JOBS.length;
    const about = item ? itemText(item) : `<p>${supply!.text}</p><p class="ability"><code>${supply!.usage}</code></p><p>現在有 ${stockOf(supply!, this.loadout)} 個，最多 ${supply!.max} 個。</p>`;
    return `<div class="about">${this.image(good)}<div><strong class="title">${good.name}</strong><small>${good.category}　${good.stage}</small><p class="price">${good.price} 金幣</p></div></div>
      ${about}
      ${item ? `<p>可以用的職業：${everyone ? '全部' : item.jobs.map((id) => JOBS.find((j) => j.id === id)!.name).join('、')}</p>${this.comparison(item)}` : ''}`;
  }

  /** 標出選到的商品並更新說明；不重畫圖示，滑鼠與焦點都留在原處 */
  private mark(): void {
    for (const button of this.root.querySelectorAll<HTMLElement>('[data-good]')) {
      const picked = button.dataset.good === this.selected.id;
      button.classList.toggle('picked', picked);
      button.setAttribute('aria-pressed', String(picked));
    }
    this.root.querySelector('.detail')!.innerHTML = this.detail(this.selected);
    this.root.querySelector('.deal')!.innerHTML = this.action(this.selected, stateOf(this.selected, this.loadout));
  }

  private render(): void {
    const shown = this.goods.filter((good) => !this.category || good.category === this.category);
    const show = (selector: string, html: string) => { this.root.querySelector(selector)!.innerHTML = html; };
    show('.tabs', [null, ...CATEGORIES.filter((c) => this.goods.some((good) => good.category === c))].map((c) => `<button data-category="${c ?? ''}" aria-pressed="${c === this.category}">${c ?? '全部'}</button>`).join(''));
    const list = this.root.querySelector('.goods')!;
    const { scrollTop } = list;
    // 依階段分區，每區補滿整排
    const stages = [...new Set(shown.map((good) => good.stage))];
    list.innerHTML = stages.map((stage) => {
      const goods = shown.filter((good) => good.stage === stage);
      const cells = Array.from({ length: Math.ceil(goods.length / COLUMNS) * COLUMNS }, (_, i) => this.cell(goods[i]));
      return `<h3 class="title">${stage}</h3>${cells.join('')}`;
    }).join('') + (this.later ? `<h3 class="title">還沒進貨</h3><p class="later">${this.later}</p>` : '');
    list.scrollTop = scrollTop;
    this.mark();
    if (!this.counting) this.root.querySelector('.gold')!.textContent = String(this.loadout.gold);
    this.root.querySelector('.keys')!.textContent = String(this.loadout.keys);
  }

  /** 由畫面的主迴圈呼叫 */
  update(now: number): void {
    if (!this.counting) return;
    this.counting.start ??= now;
    const seconds = (now - this.counting.start) / 1000;
    const gold = this.root.querySelector<HTMLElement>('.gold')!;
    gold.textContent = String(countUp(seconds, this.counting.from, this.loadout.gold));
    gold.style.scale = String(bump(seconds - COUNT, 0.3));
    if (seconds > COUNT + 0.4) this.counting = null;
  }
}
