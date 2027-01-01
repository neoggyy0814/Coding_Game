/** 金幣的面額。關卡檔只寫種類，讀入時換成數量；數量都在 data/money.json。 */
import data from '../../data/money.json' with { type: 'json' };
import type { LevelData } from './world.ts';

export const WORTH = data.worth;
export type Money = Exclude<keyof typeof WORTH, 'chest'>;
/** 這個金額畫成哪一種；圖與文字都用這裡，才不會對不上 */
export const moneyOf = (gold: number): Money => (gold >= WORTH.pouch ? 'pouch' : gold >= WORTH.pile ? 'pile' : 'coin');
export const moneyName = (gold: number): string => data.names[moneyOf(gold)];

/** 關卡檔裡的樣子：地上的金幣與敵人掉落的錢只寫種類 */
export type LevelFile = Omit<LevelData, 'coins' | 'enemies'> & {
  coins?: { x: number; y: number; kind: Money; hidden?: true }[];
  enemies: (Omit<LevelData['enemies'][number], 'drop'> & { drop?: Money })[];
};

export const priced = ({ coins, enemies, ...level }: LevelFile): LevelData => ({
  ...level,
  ...(coins && { coins: coins.map(({ kind, ...coin }) => ({ ...coin, gold: WORTH[kind] })) }),
  enemies: enemies.map(({ drop, ...enemy }) => ({ ...enemy, ...(drop && { drop: WORTH[drop] }) })),
});
