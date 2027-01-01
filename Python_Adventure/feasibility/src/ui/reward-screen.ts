/** 過關畫面：標題、獎勵卡與金幣總數依序彈出。開啟前獎勵已經結算並存檔，這裡只負責顯示。 */
import { SKILLS } from '../engine/skills.ts';
import { GRANTS, ITEMS, JOBS, KEEPSAKES, type Item, type Job } from './loadout.ts';
import type { GearLoot } from './save.ts';
import { BATCHES, COUNT, LAND, bump, countUp, planReward, pop, slam, type RewardPlan } from './reward-timeline.ts';

export interface RewardResult {
  levelName: string;
  objective: string;
  /** 過關獎勵；測試場沒有 */
  clear: { first: boolean; paid: boolean; gold: number; items: string[]; worn: string[]; gear?: GearLoot } | null;
  /** 現在上場的職業，用來說明能不能穿 */
  job?: Job;
  /** 這個職業的專用裝備 */
  treasure?: { item: string; first: boolean; worn: boolean } | null;
  /** 任務的金幣；first 為 false 時以前已經領過 */
  bounty?: { title: string; first: boolean; cards: { gold: number; note: string; icon: 'pile' | 'pouch' }[] };
  /** 沒有獎勵卡時，在中間說明接下來做什麼 */
  note?: string;
  /** 大標題，不填為「過關！」 */
  heading?: string;
  /** 不是關卡的獎勵：只有一個按鈕，按了就關掉 */
  close?: string;
  /** 生命全滿過關另外得到的金幣；沒拿到就完全不提 */
  perfectGold?: number;
  /** 剛學會的招式 */
  learned?: { name: string; icon: string; note: string };
  /** 得到的紀念品 */
  entries?: import('./gains.ts').Gain[];
  /** 這次從寶箱得到的金幣 */
  chestGold: number;
  /** 這次在路上撿到的金幣 */
  coinGold: number;
  /** 加上這次獎勵之後的金幣 */
  totalGold: number;
  /** 前往下一個地方的按鈕文字，例如「下一關」「前往村莊」；null 為沒有下一個地方 */
  next: string | null;
}
export type RewardAction = 'next' | 'map' | 'replay' | 'close';
/** 兩格飾品都滿了，不會自動換掉身上的；說明裡的簡稱 */
const PACKED_AS: Record<string, string> = { ring: '戒指', glasses: '眼鏡' };
interface Card { icon: string; title: string; note: string; gold: number; claimed: boolean; sound: string; volume: number }

const TURN = Math.PI * 2;
/** 每次都相同的亂數，讓粒子位置只由編號決定 */
const scatter = (i: number) => { const v = Math.sin(i * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
/** 錯過太久的音效不補播，例如離開分頁再回來 */
const LATE = 0.25;
/** 開頭準備畫面的秒數，短於標題出現前的停頓 */
const WARM = 0.3;
/** 兩聲靠太近時只響一聲，避免疊在一起刺耳 */
const CUE_GAP = 0.08;
/** 粒子數量上限；跑不動時依比例減少 */
const CONFETTI = 56;
const STARS = 8;
const COINS = 12;
const COIN_FLIGHT = 0.5;
/** 平均一格超過幾毫秒就減少粒子（約每秒 36 格） */
const SLOW_FRAME = 28;
/** 完成後每隔幾秒閃一顆星 */
const TWINKLE = 2.6;
/** 跳到完成後，短時間內不接受按鈕，避免連點誤按 */
const GUARD_MS = 350;

const coin = (x: number, y: number, r: number) => `<g transform="translate(${x} ${y}) scale(${r / 40})"><circle r="40" fill="#8a5410"/><circle r="36" fill="url(#g)"/><circle r="26" fill="none" stroke="#a86a16" stroke-width="4"/><path d="M0 -17L5 -5L17 0L5 5L0 17L-5 5L-17 0L-5 -5Z" fill="#a86a16"/><path d="M-26 -14A30 30 0 0 1 -6 -29" fill="none" stroke="#fff7cf" stroke-width="6" stroke-linecap="round"/></g>`;
const svg = (body: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe88f"/><stop offset="1" stop-color="#e09a22"/></linearGradient></defs>${body}</svg>`)}`;
/** 正式圖還沒放進 assets/reward 時，用程式畫的金幣 */
const DRAWN = { coin: svg(coin(64, 64, 50)), pile: svg(coin(40, 82, 32) + coin(88, 84, 32) + coin(64, 46, 34)) };
type Point = [number, number];
interface Box { x: number; y: number; w: number; h: number }
const middle = ({ x, y, w, h }: Box): Point => [x + w / 2, y + h / 2];

/** 近戰與遠程攻擊各加多少，兩種都寫 */
const powerOf = ({ attack, ranged }: Item): string => [attack && `近戰攻擊 +${attack}`, ranged && `遠程攻擊 +${ranged}`].filter(Boolean).join('、');

export class RewardScreen {
  private readonly root: HTMLElement;
  private readonly urls: Record<string, string>;
  private readonly act: (action: RewardAction) => void;
  private readonly playSound: (name: string, volume: number) => void;
  private readonly sparks: CanvasRenderingContext2D;
  private cards: Card[] = [];
  private plan: RewardPlan = planReward(0, false);
  private result: RewardResult | null = null;
  private gained = 0;
  private started: number | null = null;
  private elapsed = 0;
  private finished = false;
  private finishedAt = 0;
  private restedAt: number | null = null;
  private cues: { time: number; name: string; volume: number }[] = [];
  /** 開啟時量好的位置，不受彈跳影響；動畫途中不再量，才不會拖慢 */
  private at = { cards: [] as Box[], pictures: [] as Box[], cleared: { x: 0, y: 0, w: 0, h: 0 }, title: [720, 96] as Point, sum: [0, 0] as Point, sumBox: { x: 0, y: 0, w: 0, h: 0 } };
  private elements = { cards: [] as HTMLElement[], pictures: [] as HTMLElement[], shines: [] as HTMLElement[], heads: [] as HTMLElement[] };
  private readonly coinImage = new Image();
  /** 留著已解碼的圖 */
  private readonly ready: HTMLImageElement[] = [];
  /** 粒子的比例，1 為全部 */
  private quality = 1;
  private pace = { last: 0, average: 16, frames: 0 };

  constructor(root: HTMLElement, urls: Record<string, string>, playSound: (name: string, volume: number) => void, act: (action: RewardAction) => void) {
    this.root = root;
    this.urls = urls;
    this.playSound = playSound;
    this.act = act;
    root.innerHTML = `<div class="shade"></div><div class="rays"></div>
      <div class="show" aria-hidden="true">
        <div class="headline ${urls['victory_emblem.webp'] ? 'emblem' : 'ribbon'}"><strong class="title">過關！</strong></div>
        <p class="cleared"></p><div class="groups"></div>
        <div class="navy sum"><img alt=""><span>隊伍金幣總數</span><b></b></div>
      </div>
      <canvas width="1440" height="720" aria-hidden="true"></canvas>
      <p class="summary" role="status"></p>
      <div class="choices"><button class="go title" data-act="next">下一關</button><button class="blue" data-act="map">回到地圖</button><button class="blue" data-act="replay">再看一次</button><button class="go title" data-act="close">知道了</button></div>
      <p class="skip" aria-hidden="true">點一下跳過</p>`;
    if (urls['victory_emblem.webp']) this.part('.headline').style.backgroundImage = `url(${urls['victory_emblem.webp']})`;
    if (urls['victory_rays.webp']) this.part('.rays').style.background = `url(${urls['victory_rays.webp']}) 50% 50%/contain no-repeat`;
    this.sparks = this.part<HTMLCanvasElement>('canvas').getContext('2d')!;
    root.addEventListener('click', (event) => {
      if (!this.finished) { this.finish(true); return; }
      const action = (event.target as Element).closest<HTMLElement>('[data-act]')?.dataset.act;
      if (action && performance.now() - this.finishedAt > GUARD_MS) this.act(action as RewardAction);
    });
    root.addEventListener('keydown', (event) => this.key(event));
  }

  /** 先下載並解碼，畫面打開時才不會頓一下；進關卡後才需要 */
  prepare(): void {
    if (this.coinImage.src) return;
    const { urls } = this;
    this.coinImage.src = this.part<HTMLImageElement>('.sum img').src = urls['reward_coin.webp'] ?? DRAWN.coin;
    for (const name of ['victory_emblem.webp', 'reward_frame.webp', 'reward_coin.webp', 'reward_coin_chest.webp', 'reward_coin_pile.webp']) {
      if (!urls[name]) continue;
      const image = new Image();
      image.src = urls[name];
      image.decode().then(() => this.ready.push(image), () => {});
    }
  }

  get isOpen(): boolean { return this.result !== null; }

  private part<T extends HTMLElement>(selector: string): T { return this.root.querySelector<T>(selector)!; }

  private key(event: KeyboardEvent): void {
    if (event.key === 'Tab') {
      const buttons = this.finished ? [...this.root.querySelectorAll<HTMLElement>('.choices button:not([hidden])')] : [];
      const at = buttons.indexOf(document.activeElement as HTMLElement);
      event.preventDefault();
      buttons.at((at + (event.shiftKey ? -1 : 1)) % buttons.length)?.focus();
    } else if (!this.finished && ['Enter', ' ', 'Escape'].includes(event.key)) {
      event.preventDefault();
      if (!event.repeat) this.finish(true);
    } else if (event.key === 'Escape') this.act('close');
    // 跳過動畫時按住不放，不會接著按下按鈕
    else if (event.repeat || performance.now() - this.finishedAt < GUARD_MS) event.preventDefault();
    event.stopPropagation();
  }

  open(result: RewardResult): void {
    this.prepare();
    this.result = result;
    const { clear, treasure, entries = [], learned, bounty, close } = result;
    const claimed = clear?.first === false || bounty?.first === false;
    const goldCard = (gold: number, icon: string, note: string): Card => ({ icon: `<img src="${icon}" alt="">`, title: `+${gold}`, note, gold, claimed: false, sound: 'land', volume: 0.7 });
    const groups: [string, Card[]][] = [];
    if (clear && (clear.gold || clear.items.length)) groups.push(['過關獎勵', [
      ...(clear.gold ? [{ ...goldCard(clear.gold, this.urls['reward_coin.webp'] ?? DRAWN.coin, '金幣'), claimed: !clear.paid }] : []),
      ...clear.items.map((id): Card => {
        const item = ITEMS[id]!;
        const skills = (item.grants ?? []).flatMap((g) => GRANTS[g].name || []);
        const bonus = powerOf(item) || item.part;
        return { icon: `<img src="${this.urls[item.icon]}" alt="">`, title: item.name, note: `${skills.length ? `技能：${skills.join('、')}` : bonus}${clear.worn.includes(id) ? '　已裝備' : ''}`, gold: 0, claimed, sound: 'equip', volume: 0.8 };
      }),
    ]]);
    if (clear?.gear) groups.push(['裝備寶箱', [
      ...KEEPSAKES.filter(k=>k.id===clear.gear?.keepsake).map((k):Card=>({icon:'<img src="'+this.urls[k.icon]+'" alt="">',title:k.name,note:k.text,gold:0,claimed,sound:'equip',volume:.8})),
      ...clear.gear.items.map(({ id, worn, gold }): Card => {
        const item = ITEMS[id]!;
        if (gold) return goldCard(gold, this.urls['reward_coin_pile.webp'] ?? DRAWN.pile, `已經有${item.name}了，換成金幣`);
        const skill = item.skill ? SKILLS[item.skill].name : (item.grants ?? []).map((g) => GRANTS[g].name).filter(Boolean).at(-1);
        const use = item.health ? `生命 +${item.health}` : powerOf(item) ? powerOf(item) : item.defense && item.part === '飾品' ? `防禦 +${item.defense}` : item.mana ? `魔力 +${item.mana}` : skill ? `技能：${skill}` : item.part;
        const usable = !result.job || item.jobs.includes(result.job);
        const state = claimed ? '' : worn ? '　已裝備' : usable && item.part === '飾品' ? `<br>${PACKED_AS[id.split('_')[0]!] ?? item.name}放進背包了，想戴就到裝備畫面換上` : usable ? '　放進背包' : `　${JOBS.find((j) => j.id === result.job)!.name}不能用`;
        return { icon: `<img src="${this.urls[item.icon]}" alt="">`, title: item.name, note: use + state, gold: 0, claimed, sound: 'equip', volume: 0.8 };
      }),
      ...(clear.gear.keys ? [{ icon: `<img src="${this.urls['icon_key.webp']}" alt="">`, title: `鑰匙 ×${clear.gear.keys}`, note: '用來打開金幣寶箱', gold: 0, claimed, sound: 'equip', volume: 0.8 }] : []),
    ]]);
    if (treasure) {
      const { name, icon, skill, grants = [] } = ITEMS[treasure.item]!;
      const use = skill ? SKILLS[skill].name : grants.map((g) => GRANTS[g].name).find(Boolean); // 魔法書給的不是招式
      groups.push(['泉水的禮物', [{ icon: `<img src="${this.urls[icon]}" alt="">`, title: name, note: use ? `裝備後會${use}` : '', gold: 0, claimed: !treasure.first, sound: 'equip', volume: 0.8 }]]);
    }
    if (bounty) groups.push([bounty.title, bounty.cards.map(({ gold, note, icon }) => ({ ...goldCard(gold, this.urls[icon === 'pouch' ? 'reward_coin_pouch.webp' : 'reward_coin_pile.webp'] ?? DRAWN.pile, note), claimed }))]);
    for (const {source, name, icon, gold, note, claimed} of entries) {
      if (['裝備寶箱','過關獎勵','泉水的禮物'].includes(source)) continue;
      const url = this.urls[icon] ?? DRAWN.pile;
      const card: Card = name
        ? {icon: '<img src="'+url+'" alt="">', title:name, note, gold, claimed, sound:'equip', volume:0.8}
        : {...goldCard(gold,url,note), claimed};
      groups.push([source,[card]]);
    }
    if (learned) groups.push(['習得', [{ icon: `<img src="${learned.icon}" alt="">`, title: learned.name, note: learned.note, gold: 0, claimed: false, sound: 'equip', volume: 0.9 }]]);
    this.root.classList.toggle('compact', groups.length >= 5);
    this.cards = groups.flatMap(([, cards]) => cards);
    this.gained = this.cards.reduce((sum, card) => sum + (card.claimed ? 0 : card.gold), 0);
    this.plan = planReward(this.cards.length, this.gained > 0);
    this.part('.cleared').textContent = `${result.levelName}　${result.objective}`;
    const frame = this.urls['reward_frame.webp'] ?? this.urls['slot_normal.webp']!;
    this.part('.groups').innerHTML = (result.note ? `<p class="paper note">${result.note}</p>` : '') + groups.map(([name, cards]) => `<section><h3>${name === '裝備寶箱' ? `<img src="${this.urls['chest_gear_open.webp']}" alt="">` : ''}${name}${cards.every((card) => card.claimed) ? '<em>已領過</em>' : ''}</h3><div>${cards.map((card) => `<div class="card${card.claimed ? ' claimed' : ''}">
      <div class="picture" style="--frame: url(${frame})">${card.icon}<i class="shine"></i></div><strong class="paper title${card.gold ? ' amount' : ''}">${card.claimed && card.gold ? card.gold : card.title}</strong><p>${card.note}</p></div>`).join('')}</div></section>`).join('');
    this.part('.summary').textContent = '';
    this.part('.headline strong').textContent = result.heading ?? '過關！';
    this.part('[data-act=next]').hidden = !result.next;
    this.part('[data-act=next]').textContent = result.next;
    this.part('[data-act=map]').hidden = this.part('[data-act=replay]').hidden = close !== undefined;
    this.part('[data-act=close]').hidden = close === undefined;
    this.part('[data-act=close]').textContent = close ?? '';
    this.root.setAttribute('aria-label', result.heading ?? '過關');
    const { cards, total } = this.plan;
    const wanted = [
      { time: this.plan.title + LAND, name: 'land', volume: 0.5 },
      ...this.cards.flatMap((card, i) => (card.claimed ? [] : [{ time: cards[i]! + LAND, name: card.sound, volume: card.volume }])),
      // 一批金幣到達敲一下，最後一批較重
      ...(total === null ? [] : [...BATCHES.map((at) => ({ time: total + at, name: 'click', volume: 0.25 })), { time: total + COUNT, name: 'land', volume: 0.55 }]),
    ].sort((a, b) => a.time - b.time);
    this.cues = wanted.filter((cue, i) => i === 0 || cue.time - wanted[i - 1]!.time >= CUE_GAP);
    this.started = null;
    this.elapsed = 0;
    this.restedAt = null;
    this.finished = false;
    this.root.hidden = false;
    this.pace = { last: 0, average: 16, frames: 0 };
    this.quality = 1;
    this.measure();
    this.root.focus();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) this.finish();
    else this.draw();
  }

  close(): void {
    this.result = null;
    this.cues = [];
    this.root.hidden = true;
    this.root.style.opacity = '';
    this.sparks.clearRect(0, 0, 1440, 720);
  }

  /** 由畫面的主迴圈呼叫；now 為毫秒 */
  update(now: number): void {
    if (!this.result) return;
    this.started ??= now;
    const seconds = (now - this.started) / 1000;
    if (this.finished) {
      this.rest(seconds, now);
      return;
    }
    this.keepPace(now);
    this.elapsed = seconds;
    while (this.cues.length && this.cues[0]!.time <= seconds) {
      const cue = this.cues.shift()!;
      if (seconds - cue.time < LATE) this.playSound(cue.name, cue.volume);
    }
    if (seconds >= this.plan.end) this.finish();
    else this.draw();
  }

  /** 直接顯示結果；skipped 為玩家自己跳過，此時要防止連點誤按 */
  private finish(skipped = false): void {
    const { result, gained } = this;
    if (!result || this.finished) return;
    this.finished = true;
    this.finishedAt = skipped ? performance.now() : -Infinity;
    this.cues = [];
    this.elapsed = this.plan.end + 10;
    this.draw();
    const { clear, chestGold, coinGold, perfectGold, entries = [], bounty, heading } = result;
    const items = clear?.first ? clear.items.map((id) => ITEMS[id]!.name) : [];
    this.part('.summary').textContent = `${heading ?? '過關！'}${result.levelName}。${[
      ...(clear?.paid === false || bounty?.first === false || entries.some(e=>e.source === '討伐獎金' && e.claimed) ? ['過關獎勵已經領過'] : []),
      ...(gained ? [`得到 ${gained} 金幣${chestGold ? `，其中 ${chestGold} 來自寶箱` : ''}${coinGold ? `，其中 ${coinGold} 在路上撿到` : ''}${perfectGold ? `，其中 ${perfectGold} 是滿血過關獎勵` : ''}`] : []),
      ...entries.filter(e=>e.source==='獲得' && !e.claimed).map(e=>'獲得：'+e.name),
      ...(items.length ? [`得到裝備：${items.join('、')}${clear?.worn.length ? '，已經裝備上' : ''}`] : []),
      `隊伍金幣總數 ${result.totalGold}`,
    ].join('。')}。`;
    this.root.querySelector<HTMLElement>('.choices button:not([hidden])')!.focus();
  }

  /** 跑不動的電腦自動減少粒子 */
  private keepPace(now: number): void {
    const { pace } = this;
    const took = now - pace.last;
    pace.last = now;
    if (took <= 0 || took > 250) return; // 第一格，或剛切回分頁
    pace.average += (took - pace.average) * 0.15;
    if (++pace.frames < 10 || pace.average < SLOW_FRAME || this.quality < 0.4) return;
    this.quality *= 0.6;
    pace.frames = 0;
  }

  /** 完成後的待機：光芒慢轉、偶爾閃一顆星，主要按鈕輕輕呼吸一次 */
  private rest(seconds: number, now: number): void {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    this.turnRays(seconds);
    this.restedAt ??= now;
    const rested = (now - this.restedAt) / 1000;
    const breath = (rested - 0.4) / 1.2;
    this.part('.choices button:not([hidden])').style.scale = breath > 0 && breath < 1 ? String(1 + 0.045 * Math.sin(breath * Math.PI) ** 2) : '';
    const { sparks: ctx } = this;
    ctx.clearRect(0, 0, 1440, 720);
    const waited = rested - TWINKLE / 2; // 完成後先靜一下
    const [turn, life] = [Math.floor(waited / TWINKLE), (waited % TWINKLE) / 0.9];
    if (waited < 0 || life >= 1) return;
    const side = turn % 2 ? 1 : -1;
    ctx.globalAlpha = Math.sin(life * Math.PI) * 0.9;
    this.star(720 + side * (230 + scatter(turn + 40) * 190), 40 + scatter(turn + 60) * 110, 13);
    ctx.globalAlpha = 1;
  }

  private turnRays(seconds: number): void { this.part('.rays').style.rotate = `${(seconds * 5) % 360}deg`; }

  /** 量各元素在 1440×720 裡的位置；用版面位置，不受縮放影響 */
  private measure(): void {
    const box = (el: HTMLElement): Box => {
      let [x, y] = [0, 0];
      for (let at: HTMLElement | null = el; at && at !== this.root; at = at.offsetParent as HTMLElement | null) { x += at.offsetLeft; y += at.offsetTop; }
      return { x, y, w: el.offsetWidth, h: el.offsetHeight };
    };
    const all = (selector: string) => [...this.root.querySelectorAll<HTMLElement>(selector)];
    this.elements = { cards: all('.card'), pictures: all('.picture'), shines: all('.shine'), heads: all('.groups h3') };
    this.at = {
      cards: this.elements.cards.map(box), pictures: this.elements.pictures.map(box), cleared: box(this.part('.cleared')),
      title: middle(box(this.part('.headline'))), sum: middle(box(this.part('.sum img'))), sumBox: box(this.part('.sum')),
    };
  }

  private draw(): void {
    const { plan, cards, result } = this;
    // 開頭先把完成的畫面幾乎透明地畫一次，圖片與字型備妥後，彈出時才不會頓住
    const warming = !this.finished && this.elapsed < WARM;
    this.root.style.opacity = warming ? '0.01' : '';
    const t = warming ? plan.end : this.elapsed;
    const since = (start: number) => t - start;
    const fade = (start: number, length = 0.25) => String(Math.min(1, Math.max(0, since(start) / length)));
    this.part('.shade').style.opacity = fade(plan.title - 0.35, 0.35);
    const rays = this.part('.rays');
    rays.style.opacity = fade(plan.title + LAND, 0.4);
    rays.style.scale = String(0.6 + 0.4 * Math.min(1, Math.max(0, since(plan.title + LAND) / 0.4)));
    if (!this.finished) this.turnRays(t);
    const headline = this.part('.headline');
    headline.style.scale = String(slam(since(plan.title)));
    headline.style.opacity = fade(plan.title, 0.1);
    this.part('.cleared').style.opacity = fade(plan.title + LAND);

    const { elements } = this;
    /** 落地後越來越小的震動 */
    const jolt = (landed: number, size: number) => (landed > 0 && landed < 0.25 ? (1 - landed / 0.25) * size : 0);
    let shake = this.finished ? 0 : jolt(since(plan.title + LAND), 8);
    elements.cards.forEach((el, i) => {
      const [card, age] = [cards[i]!, since(plan.cards[i]!)];
      el.style.scale = String(card.claimed ? (age > 0 ? Math.min(1, 0.9 + age) : 0) : pop(age));
      const landed = age - LAND;
      if (!card.claimed) {
        shake = Math.max(shake, jolt(landed, 4));
        // 裝備卡：一道斜光掃過外框，外框柔光亮一次
        const glow = landed > 0 && landed < 0.8 ? Math.sin((landed / 0.8) * Math.PI) : 0;
        elements.pictures[i]!.style.boxShadow = glow > 0.02 ? `0 0 ${Math.round(26 * glow)}px ${Math.round(6 * glow)}px rgba(255, 217, 130, ${(0.75 * glow).toFixed(2)})` : '';
        const sweep = card.gold ? -1 : (landed - 0.08) / 0.5;
        elements.shines[i]!.style.backgroundPosition = sweep > 0 && sweep < 1 ? `${100 - sweep * 100}% 0` : '100% 0';
      }
      if (card.gold && !card.claimed) {
        const number = el.querySelector<HTMLElement>('strong')!;
        number.textContent = `+${countUp(landed, 0, card.gold)}`;
        number.style.scale = String(bump(landed - COUNT));
      }
    });
    elements.heads.forEach((el) => { el.style.opacity = fade(plan.title + 0.35); });
    this.part('.show').style.translate = shake ? `${Math.sin(t * 90) * shake * 0.5}px ${Math.cos(t * 75) * shake}px` : '';

    const total = this.part('.sum b');
    const counting = plan.total === null ? 0 : since(plan.total);
    total.textContent = String(plan.total === null ? result!.totalGold : countUp(counting, result!.totalGold - this.gained, result!.totalGold));
    total.style.scale = String(plan.total === null ? 1 : counting >= COUNT ? bump(counting - COUNT, 0.4) : Math.max(...BATCHES.map((at) => bump((counting - at) * 2.2, 0.14))));
    this.part('.sum').style.opacity = fade((plan.cards[0] ?? plan.title) + LAND);
    const choices = this.part('.choices');
    choices.style.opacity = fade(plan.buttons);
    choices.inert = !this.finished;
    choices.style.translate = `0 ${(1 - Number(fade(plan.buttons))) * 14}px`;
    this.part('.skip').hidden = this.finished;
    this.drawSparks(t);
  }

  /** 四角的星光 */
  private star(x: number, y: number, size: number): void {
    const { sparks: ctx } = this;
    ctx.fillStyle = '#ffe9a8';
    ctx.beginPath();
    for (let k = 0; k < 8; k++) {
      const [angle, far] = [(k * TURN) / 8, k % 2 ? size * 0.3 : size * 1.5];
      ctx.lineTo(x + Math.sin(angle) * far, y - Math.cos(angle) * far);
    }
    ctx.fill();
  }

  /** 往外擴散的金色光圈與一圈亮點 */
  private ring([x, y]: Point, life: number, from: number, to: number, dots: number, flat = 1): void {
    if (life <= 0 || life >= 1) return;
    const { sparks: ctx } = this;
    const radius = from + (to - from) * (1 - (1 - life) ** 3);
    ctx.globalAlpha = (1 - life) * 0.85;
    ctx.strokeStyle = '#ffd97a';
    ctx.lineWidth = 2 + 12 * (1 - life);
    ctx.beginPath(); ctx.ellipse(x, y, radius, radius * flat, 0, 0, TURN); ctx.stroke();
    for (let k = 0; k < dots; k++) this.star(x + Math.cos((k / dots) * TURN) * radius * 1.08, y + Math.sin((k / dots) * TURN) * radius * flat * 1.08, 9 * (1 - life) + 2);
    ctx.globalAlpha = 1;
  }

  /** 全部由時間算出位置，跳過時不會殘留 */
  private drawSparks(t: number): void {
    const { sparks: ctx, plan, cards, at, quality } = this;
    ctx.clearRect(0, 0, 1440, 720);
    if (this.finished) return;
    const landed = t - plan.title - LAND;
    this.ring(at.title, landed / 0.55, 110, 420, 0, 0.55);
    this.drawConfetti(landed / 1.8, landed);

    cards.forEach((card, i) => {
      const age = t - plan.cards[i]! - LAND;
      if (card.claimed || age < 0 || age > 0.7) return;
      // 由外框底部往上噴，再落下
      const { x, y, w, h } = at.pictures[i]!;
      const count = Math.round(STARS * quality);
      ctx.globalAlpha = Math.min(1, (0.7 - age) / 0.3);
      for (let k = 0; k < count; k++) {
        const side = (k + 0.5) / count - 0.5;
        const speed = 190 + scatter(k + i * 20) * 130;
        this.star(x + w / 2 + side * (w + age * 260), y + h - 10 - speed * age + 420 * age * age, 5 + scatter(k + i) * 5);
      }
      ctx.globalAlpha = 1;
    });

    if (plan.total === null) return;
    const sources = at.pictures.filter((_, i) => cards[i]!.gold && !cards[i]!.claimed).map(middle);
    const count = Math.max(4, Math.round(COINS * quality));
    for (let i = 0; i < count; i++) {
      // 最後一枚剛好在數字跑完時到達
      const arrive = plan.total + COUNT * (0.2 + (0.8 * i) / (count - 1));
      const life = (t - arrive + COIN_FLIGHT) / COIN_FLIGHT;
      if (life <= 0 || life >= 1) continue;
      const [x, y] = sources[i % sources.length]!;
      const ease = life * life * (3 - 2 * life);
      const bow = Math.sin(life * Math.PI);
      const size = 34 - 8 * life;
      ctx.save();
      ctx.translate(x + (at.sum[0] - x) * ease + bow * (scatter(i) - 0.5) * 260, y + (at.sum[1] - y) * ease - bow * (50 + scatter(i + 30) * 60));
      ctx.rotate((scatter(i + 9) - 0.5) * 5 * life);
      ctx.scale(0.25 + 0.75 * Math.abs(Math.cos(life * 7 + i)), 1); // 翻面
      ctx.drawImage(this.coinImage, -size / 2, -size / 2, size, size);
      ctx.restore();
    }
    this.ring(middle(at.sumBox), (t - plan.total - COUNT) / 0.45, 150, 235, Math.round(12 * quality), 0.32);
  }

  /** 彩帶由標題兩側噴出，畫在卡片與文字後方 */
  private drawConfetti(life: number, age: number): void {
    if (life <= 0 || life >= 1) return;
    const { sparks: ctx, at, plan, elapsed } = this;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, 1440, 720);
    for (const { x, y, w, h } of [at.cleared, ...at.cards.filter((_, i) => elapsed > plan.cards[i]!)]) ctx.rect(x, y, w, h);
    ctx.clip('evenodd');
    const count = Math.round(CONFETTI * this.quality);
    for (let i = 0; i < count; i++) {
      const side = i % 2 ? 1 : -1;
      const angle = -Math.PI / 2 + side * (0.3 + scatter(i) * 1.1);
      const speed = 380 + scatter(i + 90) * 560;
      const drag = (1 - Math.exp(-age * 2.2)) / 2.2;
      ctx.save();
      ctx.translate(at.title[0] + side * 190 + Math.cos(angle) * speed * drag, at.title[1] + Math.sin(angle) * speed * drag + 210 * age * age);
      ctx.rotate(age * (4 + scatter(i + 7) * 8) * side);
      ctx.scale(1, Math.cos(age * (6 + scatter(i + 3) * 9)));
      ctx.globalAlpha = Math.min(1, (1 - life) * 3);
      ctx.fillStyle = ['#f7d98a', '#d39a3a', '#c23b4a', '#4f7fd0', '#fff3d0'][i % 5]!;
      ctx.fillRect(-7, -4, 14, 8);
      ctx.restore();
    }
    ctx.restore();
  }
}
