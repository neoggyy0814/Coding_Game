/** 村莊與城堡：點地點，勇者沿著路走過去，再對話、拿道具或進商店。內容與規則在 map/village.json、castle.json。 */
import type { Cell, Direction, Line } from '../engine/world.ts';
import { Walker, pick, followUp, type Done, type Place, type Point, type Rule, type VillageData } from '../map/village.ts';
import { presentGift } from './gift.ts';
import type { Equipped, Sprite } from '../render/sprite.ts';

const VIEW = { width: 1280, height: 768 };
/** 每秒走多少像素、每走一輪腳步前進多少像素、勇者的大小（數值暫定） */
const SPEED = 250;
const STRIDE = 118;
const HERO_TILE = 100;
const STEPS_PER_STRIDE = 2;
/** 用動作圖畫的人物：每秒走多少像素，以及可以點的大小 */
const ACTOR = { speed: 130, width: 90, height: 145 };

export interface VillageEvents {
  /** 播放對話；畫面已經離開村莊時回傳 false */
  say(lines: Line[]): Promise<boolean>;
  /** 對話後讓玩家選擇；畫面已經離開村莊時回傳 null */
  ask(lines: Line[], yes: string, no: string): Promise<boolean | null>;
  /** 給金幣，立刻記進錢包；show 在存檔後才呼叫，播完演出才完成 */
  pay(reward: NonNullable<Rule['gold']>): { show(): Promise<void> };
  /** 給道具，回傳給畫面顯示的說明；已經有的不重複給 */
  give(item: string): { name: string; icon: string; note: string };
  open(what: NonNullable<Rule['open']>, level?: string): void;
  /** 問要不要一起走；answered 在回答後呼叫，途中離開時回傳 null */
  invite(job: string, lines: Line[], onLine: (at: number) => void, answered: () => void): Promise<boolean | null>;
  /** 國王的碎碎念 */
  grumble(): Line[];
  /** 談國王的請託；說完或出發後完成 */
  quests(): Promise<void>;
  /** 廚娘教閃電 */
  lesson(): Promise<void>;
  /** 和已經加入的人談換人上場 */
  swap(job: string): Promise<void>;
  /** 說一句情報或閒聊，並記下次數 */
  chat(id: string, once?: boolean): Promise<boolean>;
  /** 事件有變動，立刻存檔 */
  changed(): void;
  sound(name: string, volume: number): void;
}

export class VillageScreen {
  private readonly root: HTMLElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly data: VillageData;
  /** 進來才載入；載入前不畫 */
  private images: Record<string, ImageBitmap> | null = null;
  /** 用動作圖畫的人物，載入後才畫 */
  readonly actors: Record<string, { sprite: Sprite; equipped: Equipped }> = {};
  /** 人物現在的位置，以及對話中要走去的地方 */
  private readonly spots = new Map<Place, Point>();
  private readonly heading = new Map<Place, Point>();
  /** 走動的人：現在上場的職業 */
  sprite: Sprite;
  /** 現在上場的職業；他自己在走動時，原地就不再畫一個 */
  member = 'hero';
  private readonly done: Done & { add(event: string): unknown };
  private readonly events: VillageEvents;
  private walker: Walker;
  private target: Place | null = null;
  private facing: Direction = 'right';
  private walked = 0;
  private previousTime = 0;
  /** 對話或拿道具時不能點別的地方 */
  private busy = false;
  equipped: Equipped = {};

  /** done：完成過的事件，和存檔共用 */
  constructor(root: HTMLElement, data: VillageData, urls: Record<string, string>, sprite: Sprite, done: Done & { add(event: string): unknown }, events: VillageEvents) {
    this.root = root;
    this.data = data;
    this.sprite = sprite;
    this.done = done;
    this.events = events;
    this.walker = new Walker(data);
    this.ctx = root.querySelector('canvas')!.getContext('2d')!;
    const places = root.querySelector('.places')!;
    for (const place of data.places) {
      const button = document.createElement('button');
      button.dataset.place = place.id;
      button.innerHTML = `<span class="title">${place.icon ? `<img src="${urls[place.icon] ?? ''}" alt="">` : ''}${place.name}</span>`;
      if (place.lift) button.querySelector('span')!.style.marginTop = `-${place.lift}px`;
      button.onclick = () => this.goTo(place);
      places.append(button);
    }
  }

  /** 圖載入好了，依圖的大小排好可以點的範圍 */
  furnish(images: Record<string, ImageBitmap>): void {
    if (this.images) return;
    this.images = images;
    // 走進來的那一格就會畫，不能等到 enter 才排好位置
    for (const place of this.data.places) this.spots.set(place, this.homeOf(place));
    const percent = (value: number, all: number) => `${(value / all) * 100}%`;
    for (const place of this.data.places) {
      const { width, height } = this.sizeOf(place);
      const [x, y, w, h] = place.hit ?? [place.at[0] - width / 2, place.at[1] - height, width, height];
      Object.assign(this.root.querySelector<HTMLElement>(`[data-place="${place.id}"]`)!.style, { left: percent(x, VIEW.width), top: percent(y, VIEW.height), width: percent(w, VIEW.width), height: percent(h, VIEW.height) });
    }
  }

  private sizeOf({ image, width }: Pick<Place, 'image' | 'width'>): { width: number; height: number } {
    if (!image) return ACTOR;
    const { width: w, height: h } = this.images![image]!;
    return { width, height: (width * h) / w };
  }

  /** 從世界地圖進村；from 為 null 時是從商店出來，留在原地 */
  enter(fromMap: boolean): void {
    this.previousTime = 0;
    this.busy = false;
    this.target = null;
    this.heading.clear();
    for (const place of this.data.places) this.spots.set(place, this.homeOf(place));
    if (fromMap) {
      this.walker = new Walker(this.data);
      this.facing = this.data.facing ?? 'right';
    }
    this.refresh();
    const { arrival } = this.data;
    if (arrival && !this.done.has(arrival.event)) void this.run(arrival);
  }

  private goTo(place: Place): void {
    if (this.busy) return;
    this.target = place;
    this.walker.goTo(place.point);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) this.walker.step(Infinity);
    this.refresh();
  }

  private arrive(place: Place): void {
    this.target = null;
    const [dx, dy] = [place.at[0] - this.walker.at[0], place.at[1] - this.walker.at[1]];
    this.facing = Math.abs(dx) < 60 ? (dy > 0 ? 'down' : 'up') : dx > 0 ? 'right' : 'left';
    this.refresh();
    const rule = pick(place.rules, this.done);
    if (rule) void this.run(rule, this.root.querySelector<HTMLElement>(`[data-place="${place.id}"]`)!);
  }

  /** 對話 → 記下事件並給道具 → 說明 → 後續的話。中途離開就不記，下次重新開始 */
  private async run({ then, extraLine, say, ask, event, gift, gold, after, open, level, moves = {}, invite, person, grumble, quests, lesson, chat }: Rule, focus?: HTMLElement): Promise<void> {
    if (open) { this.events.open(open, level); return; }
    this.busy = true;
    if(say && extraLine && this.done.has(extraLine.when)) say=[...say,extraLine.line];
    const next = followUp({then},this.done);
    if ((quests && !say) || lesson || chat) {
      await (lesson ? this.events.lesson() : chat ? this.events.chat(chat,!!next) : this.events.quests());
      if (this.root.hidden) return;
      this.refresh();
      this.busy = false;
      if (next) return this.events.open('level',next);
      focus?.focus();
      return;
    }
    if (person || (say && invite)) {
      // 按 Esc 會直接跳到最後一句：前面該走的位都要走到
      const onLine = (at: number) => { for (const [line, move] of Object.entries(moves)) if (Number(line) <= at) this.heading.set(this.data.places.find((p) => p.id === move.place)!, move.at); };
      const joined = invite ? await this.events.invite(invite.job, say!, onLine, () => {
        if (event) this.done.add(event);
        this.events.changed();
        this.refresh();
      }) : await this.events.swap(person!);
      if (joined === null || this.root.hidden) return;
      if (joined === false && !await this.events.say(invite!.refused)) return;
      this.refresh();
      this.busy = false;
      focus?.focus();
      return;
    }
    if (say && ask) {
      const accepted = await this.events.ask(say, ask.yes, ask.no);
      if (accepted === null || (!accepted && !await this.events.say(ask.refused))) return;
      if (!accepted) {
        this.busy = false;
        focus?.focus();
        return;
      }
    } else if (say && !await this.events.say(grumble ? [...say, ...this.events.grumble()] : say)) return;
    if (event) this.done.add(event);
    const given = gift && this.events.give(gift.item);
    const paid = gold && this.events.pay(gold);
    this.events.changed();
    this.refresh();
    if (gift && given) {
      this.events.sound('equip', 0.9);
      await presentGift(this.root.querySelector<HTMLElement>('.gift')!, { title: given.name, icon: given.icon, text: gift.text, code: gift.code, note: given.note });
    }
    if (paid) await paid.show();
    if (after && !await this.events.say(after)) return;
    if (quests) {
      await this.events.quests();
      if (this.root.hidden) return;
      this.refresh();
    }
    this.busy = false;
    if (next && !this.root.hidden) return this.events.open('level',next);
    focus?.focus();
  }

  /** 沒有在對話中走動時，站在哪裡 */
  private homeOf(place: Place): Point { return place.before && !this.done.has(place.needs!) ? place.before : place.at; }

  private isHere(place: Place): boolean { return place.actor !== this.member && (!place.appears || this.done.has(place.appears)); }

  private get goal(): VillageData['goals'][number] | undefined { return pick(this.data.goals, this.done); }

  refresh(): void {
    const goal = this.goal;
    const box = this.root.querySelector('.goal')!;
    box.textContent = goal?.text ?? '';
    if (goal?.reminder) {
      const note = document.createElement('strong');
      note.textContent = goal.reminder;
      box.append(note);
    }
    for (const place of this.data.places) {
      const button = this.root.querySelector<HTMLElement>(`[data-place="${place.id}"]`)!;
      const closed = Boolean(place.needs && !this.done.has(place.needs));
      button.hidden = !this.isHere(place) || (closed && place.before !== undefined);
      button.classList.toggle('closed', closed);
      button.classList.toggle('next', this.goal?.place === place.id);
      button.classList.toggle('target', this.target === place);
      button.setAttribute('aria-label', closed ? `${place.name}，還沒開放` : place.name);
    }
  }

  /** 每個畫面呼叫一次 */
  render(now: number): void {
    const { images } = this;
    if (!images) return;
    const elapsed = this.previousTime ? Math.min(0.1, (now - this.previousTime) / 1000) : 0;
    this.previousTime = now;
    const heading = this.walker.step(SPEED * elapsed);
    if (heading) {
      const [dx, dy] = heading;
      this.facing = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
      const before = Math.floor((this.walked / STRIDE) * STEPS_PER_STRIDE);
      this.walked += SPEED * elapsed;
      if (Math.floor((this.walked / STRIDE) * STEPS_PER_STRIDE) > before) this.events.sound('step', 0.5);
    }
    if (this.target && !this.walker.walking) this.arrive(this.target);
    for (const [place, [x, y]] of this.spots) {
      const [tx, ty] = this.heading.get(place) ?? this.homeOf(place);
      const left = Math.hypot(tx - x, ty - y);
      const step = Math.min(1, (ACTOR.speed * elapsed) / (left || 1));
      this.spots.set(place, [x + (tx - x) * step, y + (ty - y) * step]);
    }
    this.draw(images, now / 1000, heading !== null && this.walker.walking);
  }

  private draw(images: Record<string, ImageBitmap>, seconds: number, walking: boolean): void {
    const { ctx, sprite } = this;
    ctx.drawImage(images[this.data.background]!, 0, 0, VIEW.width, VIEW.height);
    const [hx, hy] = this.walker.at;
    const figure = (who: Sprite, equipped: Equipped, [x, y]: Point | Cell, moving: boolean, facing: Direction, walked: number) => {
      ctx.fillStyle = 'rgba(25, 40, 15, .35)';
      ctx.beginPath();
      ctx.ellipse(x, y, 34, 10, 0, 0, Math.PI * 2);
      ctx.fill();
      const clip = who.clip(moving ? 'walk' : 'idle', facing);
      who.draw(ctx, clip, who.frameAt(clip, seconds, (walked / STRIDE) * (clip.tilesPerCycle ?? 1)), x, y, HERO_TILE, facing, equipped);
    };
    const hero = () => figure(sprite, this.equipped, [hx, hy], walking, this.facing, this.walked);
    const next = this.goal?.place;
    const things = [{ y: hy, paint: hero }, ...this.data.places.filter((place) => this.isHere(place)).map((place) => ({ y: this.spots.get(place)![1], paint: () => {
      const [x, y] = this.spots.get(place)!;
      if (place.actor) {
        const actor = this.actors[place.actor];
        const [tx, ty] = this.heading.get(place) ?? this.homeOf(place);
        const left = Math.hypot(tx - x, ty - y);
        if (actor) figure(actor.sprite, actor.equipped, [x, y], left > 1, x > hx ? 'left' : 'right', Math.max(0, 1000 - left));
        return;
      }
      if (!place.image) return;
      const { width, height } = this.sizeOf(place);
      ctx.save();
      if (place.id === next) {
        const glow = 0.5 + 0.5 * Math.sin(seconds * 3.5);
        ctx.shadowColor = '#ffe680';
        ctx.shadowBlur = 14 + 20 * glow;
      }
      if (place.needs && !this.done.has(place.needs)) ctx.filter = 'grayscale(1) brightness(.85)';
      ctx.drawImage(images[place.image]!, x - width / 2, y - height, width, height);
      ctx.restore();
    } })), ...(this.data.overlays ?? []).map((thing) => ({ y: thing.at[1], paint: () => {
      const { width, height } = this.sizeOf(thing);
      ctx.drawImage(images[thing.image]!, thing.at[0] - width / 2, thing.at[1] - height, width, height);
    } }))];
    for (const thing of things.sort((a, b) => a.y - b.y)) thing.paint();
  }
}
