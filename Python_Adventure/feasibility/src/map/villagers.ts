/** 村民與城堡僕人的情報：第幾次點說哪一句，以及把人物放進村莊與城堡。內容全部來自 data/villagers.json。 */
import type { Line } from '../engine/world.ts';
import type { Point, Rule, VillageData } from './village.ts';

/** 說的話，以及附的範例程式 */
export type Tip = [text: string, code?: string];
export interface Villager {
  id: string; place: string;
  /** name 寫在對話框，short 寫在名牌 */
  name: string; short: string;
  image: string; face: string;
  /** 腳底的位置與寬度；hit 為可以點的範圍 */
  at: Point; width: number; hit: [number, number, number, number];
  /** 勇者走過去站的地方，以及從哪些路點走過去 */
  stand: Point; from: string[];
  lines: Tip[]; tease: string; egg: Tip;
  /** 發生 when 以後，第一次點只說這一句，記下 event，不算次數 */
  once?: { when: string; event: string; say: string };
  /** 比閒聊與 once 先說的劇情 */
  first?: Rule[];
}
export interface VillagerData {
  /** 沒有劇情與任務時的閒聊，依序輪流 */
  idle: Record<string, Tip[]>;
  people: Villager[];
}

/** 第幾次說開場的玩笑，下一次說彩蛋 */
const TEASE_AT = 20;

/** 第 times 次（從 1 算）說的話：依序輪流；第 20 次、第 21 次特別，之後彩蛋排在輪流的最後 */
export function tipAt({ lines, tease, egg }: Pick<Villager, 'lines' | 'tease' | 'egg'>, times: number): Tip {
  if (times === TEASE_AT) return [tease];
  if (times === TEASE_AT + 1) return egg;
  const [list, turn] = times < TEASE_AT ? [lines, times] : [[...lines, egg], times - TEASE_AT - 1];
  return list[(turn - 1) % list.length]!;
}

/** 點了 id 這個人，說的話；times 為累計第幾次，skill 為上場的人會的招式 */
export function chatWith({ idle, people }: VillagerData, id: string, times: number, skill: string | null = null): Line {
  const who = people.find((p) => p.id === id);
  const [text, written] = who ? tipAt(who, times) : idle[id]![(times - 1) % idle[id]!.length]!;
  // 例子裡的招式換成上場的人會的；都不會就只說話
  const code = written?.includes('{招式}') ? (skill ? written.replace('{招式}', skill) : undefined) : written;
  return code === undefined ? [id, text] : [id, text, code];
}

/** 把住在這裡的人放進地點、路與說話的人 */
export function settle(town: VillageData, place: string, people: Villager[]): VillageData {
  const here = people.filter((p) => p.place === place);
  const onceOf = ({ id, once }: Villager): Rule[] => (once ? [{ when: once.when, unless: once.event, say: [[id, once.say]], event: once.event }] : []);
  const sideOf = (id: string) => `${id}-side`;
  return {
    ...town,
    speakers: { ...town.speakers, ...Object.fromEntries(here.map(({ id, name, face }) => [id, { name, face }])) },
    points: { ...town.points, ...Object.fromEntries(here.map(({ id, stand }) => [sideOf(id), stand])) },
    paths: [...town.paths, ...here.flatMap(({ id, from }) => from.map((point): [string, string] => [point, sideOf(id)]))],
    places: [...town.places, ...here.map((person) => { const { id, short, image, at, width, hit } = person; return { id, name: short, image, at, width, hit, point: sideOf(id), rules: [...person.first ?? [], ...onceOf(person), { chat: id }] }; })],
  };
}
