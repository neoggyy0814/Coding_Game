import figures from '../../../assets/ending/ending_figures.json' with { type: 'json' };
/**
 * 結局：補上咒語的最後一行 → 大家變回原來的大小 → 草莓蛋糕派對與過關。內容在 map/ending.json。
 * 只負責畫面與順序；對話由外面播放，途中離開時 say 回傳 false，後面就不再繼續。
 */
import type { EndingAct } from '../engine/world.ts';
import { fairyImage, type FairyWho } from '../render/fairy.ts';

type Line = [string, string];
type Step = Line | { act: EndingAct };
export interface EndingData {
  speakers: Record<string, { name: string; face?: string }>;
  tower: { background: string; lines: Line[]; spell: string[]; blank: string; choices: string[]; answer: string; ask: string; wrong: string; right: string };
  gate: { background: string; lines: Line[]; troll: Line[] };
  party: { background: string; king: Line[]; goblin: Line[]; /** 一句話，或依序的幾句話與演出 */
  members: Record<string, string | (string | { act: EndingAct })[]>; sky: Line[]; goddess: Line[] };
}
export interface EndingEvents {
  /** act 演出穿插在中間的動作，演完自動接下一句 */
  say(lines: Step[], act: () => Promise<void>): Promise<boolean>;
  /** 勇者與已經加入的人，勇者在最前面；html 為正面的全身圖 */
  rescued(): boolean;
  party(): { job: string; name: string; figure: string; html: string }[];
  /** 敵人站著的動作圖 */
  idle(look: string): { url: string; frames: number };
  /** 打開寶箱的動作圖；point 為拿著東西的手在單格圖裡的位置（0～1） */
  opening(figure: string): { url: string; frames: number; points: { x: number; y: number }[] };
  sound(name: string): void;
  finish(): void;
}
/** x、foot 為腳底中間的位置，height 為圖的高度（像素） */
interface Figure { id: string; html: string; x: number; foot: number; height: number; label?: string }

// 依兩位勇者的側面輪廓與草莓不透明邊緣校準，第五次碰到頭部。
const BERRY = [500, 595, 690, 785, 880, 1050];
/** 全身圖是 512×512，人物高 390、腳底在 471 */
const BODY = { size: 512, height: 390, foot: 471 };
/** 僧侶走到國王旁邊、勇者拿出錢袋每一格的時間（毫秒）；是劇情動作，減少動態時也照演 */
const WALK_MS = 1400;
const OFFER_MS = 260;
const act = (ms: number) => new Promise((resolve) => { setTimeout(resolve, ms); });
/** 治療的光多久（毫秒） */
const HEAL_MS = 1400;
const wait = (ms: number) => new Promise((resolve) => { setTimeout(resolve, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms); });

export class EndingScreen {
  private readonly root: HTMLElement;
  private readonly data: EndingData;
  private readonly urls: Record<string, string>;
  private readonly events: EndingEvents;
  /** 每次進來加一；離開或重來以後，前一次就停下 */
  private visit = 0;

  constructor(root: HTMLElement, data: EndingData, urls: Record<string, string>, events: EndingEvents) {
    [this.root, this.data, this.urls, this.events] = [root, data, urls, events];
  }

  private part<T extends HTMLElement>(selector: string): T { return this.root.querySelector<T>(selector)!; }

  async play(): Promise<void> {
    const visit = ++this.visit;
    const { tower, gate, party } = this.data;
    const going = () => visit === this.visit && !this.root.hidden;
    const say = async (lines: Step[]) => await this.events.say(lines, () => this.heal()) && going();
    this.part('.spell').hidden = true;

    this.scene('tower', tower.background);
    this.swell(0);
    if (!await say(tower.lines)) return;
    for (let wrong = 0; ; wrong++) {
      const right = await this.choose(wrong > 0);
      if (!going()) return;
      if (right) break;
      this.events.sound('warn');
      this.swell(wrong + 1);
      if (wrong + 1 === BERRY.length - 1) {
        this.part('.choices').replaceChildren();
        await wait(500);
        if (!going()) return;
        this.part('.spell p').textContent = '草莓碰到勇者了！';
        const retry = document.createElement('button');
        retry.textContent = '再試一次';
        this.part('.choices').append(retry);
        retry.focus();
        await new Promise<void>(resolve => { retry.onclick = () => resolve(); });
        if (!going()) return;
        wrong = -1;
        this.swell(0);
      }
    }
    this.events.sound('hint');
    this.part('.berry').classList.add('fading');
    await wait(1600);
    if (!going()) return;
    this.part('.spell').hidden = true;

    this.scene('gate', gate.background);
    const crowd = [
      this.enemy('slime','slime',240,525,125),
      this.mini('hobgoblin1','a',300,398,122),
      this.mini('hobgoblin2','b',372,574,146),
      this.mini('hobgoblin3','b',1000,392,120,true),
      this.mini('hobgoblin4','a',1142,428,126,true),
      this.mini('hobgoblin5','a',1082,580,142,true),
      ...[142,488,985,1192].map((x,i) => this.enemy('guest'+i, 'goblin', x, 525 + (i%2)*44, 145)),
      ...['village_elder','villager_granny','villager_kid'].map((name,i) => this.picture('visitor'+i, name+'.webp', 579+i*117, 490-i*33, 140-i*15)),
      ...['spring', ...(this.events.rescued() ? ['fairy'] : [])].map((id,i) => ({
        id, x:i ? 415 : 910, foot:i ? 209 : 151, height:100, html: `<i class="flutter" style="background-image:url(${this.urls[fairyImage(id as FairyWho, 'fairy_hover_sheet_256.webp')]})"></i>`,
      })),
    ];
    this.cast(crowd);
    if (!await say(gate.lines)) return;
    this.cast([...crowd, this.picture('troll', 'troll_mini.webp', 863, 555, 164)]);
    if (!await say(gate.troll)) return;

    this.scene('party', party.background);
    const members = this.events.party();
    const back = [[348,461], [504,477], [930,458], [1085,475]] as const;
    const others = members.filter(({job}) => job !== 'hero' && job !== 'monk');
    const monk = members.find(({job}) => job === 'monk');
    this.cast([
      this.picture('guard','villager_guard.webp',70,425,153),
      this.picture('cook','villager_cook.webp',1345,468,156),
      this.picture('merchant','castle_merchant.webp',1196,430,134),
      this.picture('troll','troll_mini.webp',1230,564,146),
      this.picture('mini1',figures.minis.a.party,258,452,132),
      this.picture('mini2',figures.minis.b.party,1350,578,146),
      ...back.map(([x,y],i) => others[i] ? this.side(others[i],x,y,157,i%2===1)
        : this.picture('fill'+i,['village_elder','villager_granny','villager_kid','villager_uncle'][i]+'.webp',x,y,126)),
      this.picture('king', 'king.webp', 155, 566, 207),
      monk ? this.side(monk,450,570,190,true) : this.enemy('slime','slime',425,568,116),
      this.side(members[0]!,620,570,190,false),
      this.enemy('goblin','goblin',770,576,175),
    ]);
    const speeches = (monk: boolean) => members.filter(({job}) => (job === 'monk') === monk).flatMap(({ job }) => [party.members[job] ?? []].flat().map((step): Step => typeof step === 'string' ? [job, step] : step));
    this.pace(true);
    if (!await say(party.king) || !await say(speeches(true))) return;
    this.pace(false);
    await wait(650);
    if (!going()) return;
    const putAway = await this.offer(members[0]!.figure, going);
    if (!going() || !await say(party.goblin)) return;
    putAway();
    this.pace(true);
    if (!await say(speeches(false))) return;
    this.pace(false, true);
    for (const member of members) {
      const actor = this.part('[data-id='+member.job+']');
      actor.innerHTML = this.front(member.html, Number(actor.dataset.height)*.82);
    }
    if (!await say([...party.sky,...party.goddess])) return;

    await wait(1000);
    if (going()) this.events.finish();
  }

  private pace(walk: boolean, freeze = false): void {
    const goblin = this.part('[data-id=goblin]');
    const sheet = this.part('[data-id=goblin] i');
    const frames = figures.sprites;
    const moving = walk && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    const sprite = moving ? frames.goblin_walk : frames.goblin_idle;
    const x = parseFloat(getComputedStyle(goblin).left);
    if (freeze) goblin.style.transition = 'none';
    goblin.classList.remove('pace');
    goblin.style.left = x + 'px';
    sheet.style.backgroundImage = 'url(' + this.urls[sprite.image] + ')';
    sheet.style.backgroundSize = sprite.frames * 100 + '% 100%';
    sheet.style.transform = 'scaleX(-1)';
    if (moving) goblin.classList.add('pace');
    else if (!walk && !freeze) {
      void goblin.offsetWidth;
      goblin.style.left = '770px';
      if (x > 780) {
        sheet.style.backgroundImage = 'url(' + this.urls[frames.goblin_walk.image] + ')';
        sheet.style.backgroundSize = '600% 100%';
        sheet.animate([{backgroundPositionX:'0%'},{backgroundPositionX:'100%'}], {duration:500, easing:'steps(6,jump-none)'}).onfinish = () => {
          sheet.style.backgroundImage = 'url(' + this.urls[sprite.image] + ')';
          sheet.style.backgroundSize = '400% 100%';
        };
      }
    }
  }

  /** 勇者像打開寶箱那樣蹲下再舉起雙手，錢袋一直在手上；回傳收起來的方法 */
  private async offer(figure: string, going: () => boolean): Promise<() => void> {
    const hero = this.part('[data-id=hero]');
    const body = this.part('[data-id=hero] i');
    const idle = body.style.background;
    const { url, frames, points } = this.events.opening(figure);
    const height = Number(hero.dataset.height);
    const pouch = document.createElement('img');
    pouch.src = this.urls['reward_coin_pouch.webp']!;
    pouch.className = 'pouch';
    body.style.backgroundImage = `url(${url})`;
    body.style.backgroundSize = `${frames * 100}% 100%`;
    for (let frame = 0; frame < frames && going(); frame++) {
      body.style.backgroundPositionX = `${(frame / (frames - 1)) * 100}%`;
      const { x, y } = points[frame]!;
      Object.assign(pouch.style, { left: `${(x - 0.5) * height}px`, bottom: `${(1 - y - 0.07) * height}px` });
      if (frame === 1) hero.append(pouch);
      await act(OFFER_MS);
    }
    return () => { pouch.remove(); body.style.background = idle; };
  }

  /** 治療的光：國王腳下的光圈與身後的柔光；減少動態時只淡入淡出 */
  private async heal(): Promise<void> {
    const visit = this.visit;
    const monk = this.part('[data-id=monk]');
    const body = this.part('[data-id=monk] i');
    const idle = body.style.background;
    body.style.backgroundImage = 'url(' + this.urls['monk_walk_right_sheet_256.webp'] + ')';
    body.style.backgroundSize = '800% 100%';
    body.classList.add('walking');
    monk.classList.add('strolling');
    monk.style.left = '306px';
    await act(WALK_MS);
    if (visit !== this.visit || this.root.hidden) return;
    monk.classList.remove('strolling');
    body.classList.remove('walking');
    body.style.background = idle;
    const light = document.createElement('div');
    light.className = 'heal';
    light.style.setProperty('--time', `${HEAL_MS}ms`);
    light.innerHTML = '<b></b><u></u><s></s><s></s><s></s><s></s>';
    this.part('.cast [data-id=king]').prepend(light);
    this.events.sound('hint');
    await new Promise((resolve) => { setTimeout(resolve, HEAL_MS); });
    light.remove();
  }

  private scene(name: string, background: string): void {
    this.root.dataset.scene = name;
    this.part<HTMLImageElement>('.view').src = this.urls[background]!;
    this.part('.cast').replaceChildren();
    this.part('.berry').hidden = name !== 'tower';
    this.part('.berry').classList.remove('fading');
  }

  /** 草莓變大，兩邊的人往牆邊擠 */
  private swell(size: number): void {
    const height = BERRY[size]!;
    const berry = this.part<HTMLImageElement>('.berry');
    berry.src = this.urls['giant_strawberry.webp']!;
    berry.style.height = `${height}px`;
    const members = this.events.party();
    const spots = [454 - size * 20, 1040 + size * 22, 288 - size * 14, 1180 + size * 13, 130 - size * 10, 1320 + size * 9];
    this.cast(members.map((member, i) => this.side(member, spots[i]!, 465, i === 0 ? 210 : 181, i % 2 === 1)));
  }

  private side(member: ReturnType<EndingEvents['party']>[number], x: number, foot: number, height: number, left: boolean): Figure {
    const url = this.urls[member.figure + '_idle_right_sheet_256.webp'];
    return { id: member.job, label: member.name, x, foot, height, html: `<i class="ending-side" style="width:${height}px;height:${height}px;left:${-height/2}px;bottom:${height * -0.07}px;transform:scaleX(${left ? -1 : 1});background:url(${url}) 0 0/400% 100%"></i>` };
  }

  private front(html: string, height: number): string {
    const scale = height / BODY.height;
    return `<i class="portrait" style="left:${-BODY.size / 2}px; top:${-BODY.foot}px; transform: scale(${scale}); transform-origin: 50% ${BODY.foot}px">${html}</i>`;
  }
  private picture(id: string, image: string, x: number, foot: number, height: number): Figure {
    return { id, x, foot, height, html: `<img src="${this.urls[image]}" alt="" style="height:${height}px; bottom:0; transform: translateX(-50%)">` };
  }
  private enemy(id: string, look: string, x: number, foot: number, height: number): Figure {
    const sprite = look === 'goblin' ? figures.sprites.goblin_idle : null;
    const { url, frames } = sprite ? { url: this.urls[sprite.image]!, frames: sprite.frames } : this.events.idle(look);
    return { id, x, foot, height, html: `<i style="width:${height}px; height:${height}px; left:${-height / 2}px; bottom:0; background: url(${url}) 0 0 / ${frames * 100}% 100%"></i>` };
  }

  /** 大哥布林縮小：原本的樣子縮下去，換成 Q 版與掉在腳邊的衣服；flip 左右相反 */
  private mini(id: string, kind: keyof typeof figures.minis, x: number, foot: number, height: number, flip = false): Figure {
    const { image, body } = figures.minis[kind];
    const { image: big, frames } = figures.sprites.hobgoblin_idle;
    const size = height * 1.7;
    return { id, x, foot, height, html: `<i class="big" style="width:${size}px; height:${size}px; left:${-size / 2}px; bottom:${size * -0.08}px; background: url(${this.urls[big]}) 0 0 / ${frames * 100}% 100%"></i>`
      + `<img class="mini" src="${this.urls[image]}" alt="" style="height:${height}px; bottom:0; transform-origin:0 100%; transform: scaleX(${flip ? -1 : 1}) translateX(${-body * 100}%)">` };
  }

  /** 已經在場的人移過去，新的人直接出現；留在場上的不重新放進來，動畫才不會重播 */
  private cast(figures: Figure[]): void {
    const box = this.part('.cast');
    const old = new Map([...box.children].map((el) => [(el as HTMLElement).dataset.id, el as HTMLElement]));
    for (const [id, el] of old) if (!figures.some((f) => f.id === id)) el.remove();
    for (const { id, html, x, foot, height, label } of figures) {
      const who = old.get(id) ?? document.createElement('div');
      if (!old.has(id)) {
        who.dataset.id = id;
        who.innerHTML = html;
      }
      who.dataset.height = String(height);
      who.style.zIndex = String(foot);
      who.setAttribute('aria-label', label ?? '');
      Object.assign(who.style, { left: `${x}px`, top: `${foot}px` });
      if (!old.has(id)) box.append(who);
    }
  }

  /** 選一行補在咒語最後；回傳選對了沒 */
  private choose(again: boolean): Promise<boolean> {
    const { spell, blank, choices, answer, ask, wrong, right } = this.data.tower;
    const [panel, code, status] = [this.part('.spell'), this.part('.spell pre'), this.part('.spell p')];
    panel.hidden = false;
    code.textContent = [...spell, blank].join('\n');
    status.textContent = again ? wrong : ask;
    return new Promise((resolve) => {
      this.part('.choices').replaceChildren(...choices.map((choice) => {
        const button = document.createElement('button');
        button.textContent = choice;
        button.onclick = () => {
          for (const other of this.part('.choices').children) (other as HTMLButtonElement).disabled = true;
          code.textContent = [...spell, `        ${choice}`].join('\n');
          if (choice === answer) status.textContent = right;
          this.events.sound('page');
          resolve(choice === answer);
        };
        return button;
      }));
    });
  }
}
