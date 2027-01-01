/** 國王的請託：進度記在事件裡，跟著存檔走，整份進度只領一次。內容在 map/quests.json。 */
import type { Line } from '../engine/world.ts';

export interface QuestData {
  gold: number; board: string[];
  /** 國王的碎碎念：四個都還沒解決、剩兩三個、剩一個、都解決了 */
  grumble: Record<'all' | 'some' | 'one' | 'none', Line[]>;
  key: Line[]; paid: Line[]; many: Line[]; thanks: Line[]; gift: string;
  /** 給完禮物後，說城堡商店的後期裝備上架了 */
  restock: Line[];
  quests: { level: string; number: string; say: Line[] }[];
}
/** 可以挑戰、過關了還沒領謝禮、領過謝禮 */
export type QuestState = 'open' | 'won' | 'paid';
export const GIFTED = 'quests-done';

type Events = Pick<ReadonlySet<string>, 'has'>;
type Book = Events & { add(event: string): unknown };

export class Quests {
  readonly data: QuestData;
  private readonly events: Book;
  constructor(data: QuestData, events: Book) {
    this.data = data;
    this.events = events;
  }

  /** 給提示用：quests-won 為有謝禮還沒領，quests-open 為還有沒做的 */
  knows(event: string): boolean {
    if (event === 'quests-won') return this.first('won') !== undefined || this.deservesGift;
    return event === 'quests-open' && this.first('open') !== undefined;
  }

  has(level: string): boolean { return this.data.quests.some((q) => q.level === level); }

  stateOf(level: string): QuestState {
    if (this.events.has(`quest-${level}-paid`)) return 'paid';
    return this.events.has(`quest-${level}-won`) ? 'won' : 'open';
  }

  /** 第一個是這種狀態的任務 */
  first(state: QuestState): QuestData['quests'][number] | undefined { return this.data.quests.find((q) => this.stateOf(q.level) === state); }

  /** 講完魔法塔以後的碎碎念；過關就算解決，沒領謝禮也算 */
  grumble(): Line[] {
    const left = this.data.quests.filter((q) => this.stateOf(q.level) === 'open').length;
    const { all, some, one, none } = this.data.grumble;
    return !left ? none : left === 1 ? one : left === this.data.quests.length ? all : some;
  }

  /** 聽過這一關的請託 */
  private heard(level: string): boolean { return this.events.has(`quest-${level}`); }

  /** 第一次進去時國王說的話，同時記下已經聽過；聽過就是空的 */
  hear(level: string): Line[] {
    if (this.heard(level)) return [];
    const { quests, key } = this.data;
    const first = !quests.some((q) => this.heard(q.level));
    this.events.add(`quest-${level}`);
    return [...quests.find((q) => q.level === level)!.say, ...(first ? key : [])];
  }

  /** 過關；沒聽過請託就不算（由測試工具直接進來）。回傳這次算不算數 */
  win(level: string): boolean {
    if (this.stateOf(level) !== 'open' || !this.heard(level)) return false;
    this.events.add(`quest-${level}-won`);
    return true;
  }

  /** 領走等著領的謝禮，每一關只給一次；回傳是哪幾關 */
  collect(purse: { gold: number }): string[] {
    const won = this.data.quests.map((q) => q.level).filter((level) => this.stateOf(level) === 'won');
    for (const level of won) this.events.add(`quest-${level}-paid`);
    purse.gold += this.data.gold * won.length;
    return won;
  }

  /** 四個的謝禮都領了，還沒拿禮物 */
  get deservesGift(): boolean { return !this.events.has(GIFTED) && this.data.quests.every((q) => this.stateOf(q.level) === 'paid'); }
}
