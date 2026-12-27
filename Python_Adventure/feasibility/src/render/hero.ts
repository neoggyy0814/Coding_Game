/** 上場人物的外觀：男女勇者只換圖片；其他職業有自己的圖集時用自己的，沒有就用勇者的。都不傳給遊戲引擎。 */
import heroInfo from '../../../assets/characters/hero/hero.json';
import { Sprite, type CharacterInfo } from './sprite.ts';
import type { Job } from '../ui/loadout.ts';
import type { HeroId } from '../ui/save.ts';

/** 選擇畫面由左到右的順序；沒有預設選哪一位 */
export const HEROES: Record<HeroId, string> = { hero: '男勇者', heroine: '女勇者' };

/** 一組人物圖：勇者的兩種外觀，或職業代號 */
export type Figure = HeroId | Exclude<Job, 'hero'>;

/** 某一組人物圖的檔名；女勇者的檔名只把開頭的 hero 換成 heroine */
export const heroFile = (id: Figure, name: string) => `${id}_${name}`;

const info = heroInfo as CharacterInfo;
/** 有自己圖集的女勇者與職業：放進 assets/characters/<職業代號>/ 就會使用，不必改程式 */
const own = Object.fromEntries(Object.entries(import.meta.glob<CharacterInfo>('../../../assets/characters/{heroine,warrior,mage,archer,thief,monk}/*.json', { eager: true, import: 'default' }))
  .map(([path, info]) => [path.split('/').at(-2)!, info]));

/** 這個職業上場時看起來是誰 */
export const figureOf = (job: Job, hero: HeroId): Figure => (job !== 'hero' && own[job] ? job : hero);

/** 格數、掛載點與蓋住劍柄的手 */
export const infoOf = (id: Figure): CharacterInfo => own[id] ?? info;

const loaded = new Map<Figure, Promise<Sprite>>();
/** 用到哪一位才載入哪一位；還沒選時不載入，這時不會畫出勇者 */
export function loadHero(id: Figure | null, urls: Record<string, string>): Promise<Sprite> {
  if (!id) return Sprite.load({ ...info, animations: {} as CharacterInfo['animations'] }, urls);
  let sprite = loaded.get(id);
  if (!sprite) {
    sprite = Sprite.load(infoOf(id), urls);
    loaded.set(id, sprite);
    sprite.catch(() => loaded.delete(id)); // 載入失敗可以再試
  }
  return sprite;
}
