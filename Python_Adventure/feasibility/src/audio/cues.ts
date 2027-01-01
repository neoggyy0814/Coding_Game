/** 由播放紀錄推得每個音效該在哪一刻響起；只供播放使用，不影響模擬結果。 */
import { voiceOf } from './voices.ts';
import { PREPARING } from '../render/battle.ts';
import { BUMP_TICK, type Cell } from '../engine/world.ts';
import type { Secret } from '../render/treasure.ts';
import type { StageEntity, Timeline } from '../render/stage.ts';

export interface Cue { tick: number; sound: string; reply?: boolean; words?: [string,string]; found?: { kind: Secret; cell: Cell } }

/** 每走半格一聲腳步 */
const STEP_LENGTH = 0.5;
/** 停頓聲比擋住的聲音稍晚，兩聲才聽得清楚 */
const STAGGER_DELAY_TICKS = 3;
/** 擋住後先聽到盾聲，勇者才說話 */
const BLOCK_VOICE_TICKS = 10;
const OPENING_VOICE_TICKS = 6;
const CHARGE_WARN_TICKS = 20;
/** 找到隱藏的東西：勝利短音效先響，報幕才喊 */
const FOUND_VOICE_TICKS = 5;
export const FOUND_WORDS: Record<Secret, [string, string]> = { pouch: ['herald', '找到隱藏錢袋！'], chest: ['herald', '找到隱藏寶箱！'] };

/** machines：關機而不是倒下的敵人；slammers：重擊會砸地的敵人；platforms：石台開始移動的時刻 */
export function soundCues(timeline: Timeline, { password, speaker, machines = new Set(), slammers = new Set(), platforms = [] }: { password?: string; speaker?: string; machines?: ReadonlySet<string>; slammers?: ReadonlySet<string>; platforms?: number[] } = {}): Cue[] {
  const cues: Cue[] = [];
  const shots = new Set(timeline.events.filter((e) => e.by).map((e) => `${e.tick} ${e.by}`));
  let before = new Map<string, StageEntity>();
  for (let tick = 0; tick <= timeline.lastTick; tick++) {
    const now = new Map(timeline.at(tick).map((e) => [e.id, e]));
    const add = (sound: string, delay = 0) => cues.push({ tick: tick + delay, sound });
    for (const e of now.values()) {
      const old = before.get(e.id);
      if (!old) continue;
      const began = (action: string) => e.action === action && old.action !== action;
      if (e.kind === 'hero') {
        const steps = (distance: number) => Math.floor(distance / STEP_LENGTH + 1e-6);
        if ((e.action === 'walk' || old.action === 'walk') && steps(e.travelled) > steps(old.travelled)) add('step');
        if (e.height > 0 && old.height <= 0) add('jump');
        if (e.height <= 0 && old.height > 0) add('land');
        if (began('attack')) add('swing');
        if (began('block')) add('shield_raise');
        if (began('stagger')) add('stagger', STAGGER_DELAY_TICKS);
        if (began('say')) {
          if (speaker && password && e.say?.trim() === password) cues.push({tick,sound:'say',words:[speaker,password]});
          else add('say');
        }
        if (e.health < old.health) add('hurt');
        if (e.note !== old.note) {
          if (e.note === '擋下') {
            add('block');
            add('voice_block', BLOCK_VOICE_TICKS);
          }
          else if (e.note === 'MISS') add('miss');
        }
      } else {
        // 箭與魔法還沒有自己的聲音，暫用揮劍命中的聲音
        if (e.health < old.health) add(old.action === 'opening' ? 'slash_crit' : 'slash_hit');
        if (e.health <= 0 && old.health > 0) add(machines.has(e.id) ? 'shutdown' : 'defeat');
        if (began('alert')) add('alert');
        if (began('prepare') || began('charge')) add('warn');
        if (began('charge')) add('warn', CHARGE_WARN_TICKS); // 蓄力另做聲音前，先多響一次
        if (PREPARING.includes(old.action) && !PREPARING.includes(e.action) && e.action !== 'hidden' && e.health > 0 && !shots.has(`${tick} ${e.id}`)) add(old.action === 'charge' && slammers.has(e.id) ? 'slam' : 'enemy_attack'); // 射箭的聲音在下面
        if (began('opening')) {
          add('opening');
          add('voice_opening', OPENING_VOICE_TICKS);
        }
      }
    }
    before = now;
  }
  for (const { kind, tick, text, item, to } of timeline.events) {
    if (kind === 'found') {
      const secret = item as Secret;
      cues.push({ tick, sound: 'treasure', found: { kind: secret, cell: to } }, { tick: tick + FOUND_VOICE_TICKS, sound: 'treasure_words', words: FOUND_WORDS[secret] });
    }
    if (kind === 'reply' && text) {
      const sound = voiceOf(['son', text]);
      if (sound) cues.push({ tick, sound, reply: true });
    }
    if (kind === 'taunt' && text && voiceOf(['thief', text])) cues.push({ tick, sound: 'say', words: ['thief', text] }); // 營地的盜賊邊打邊說
    if (kind === 'arrow' || kind === 'lightwave' || kind === 'whirlwind') cues.push({ tick, sound: 'swing' });
    else if (kind === 'bump') cues.push({ tick: tick + BUMP_TICK - 1, sound: 'land' }); // 撞擊另做聲音前暫用
    else if (kind === 'chest' || kind === 'gear' || kind === 'drinkHealth' || kind === 'drinkMana') cues.push({ tick, sound: 'equip' }); // 開寶箱與喝藥水另做聲音前暫用
    else if (kind === 'coin') cues.push({ tick, sound: 'click' }); // 撿金幣另做聲音前暫用
    else if (kind === 'drop') cues.push({ tick: tick + 9, sound: 'land' });
    else if (kind === 'smoke') cues.push({ tick, sound: 'miss' }); // 煙霧另做聲音前暫用
    else if (kind === 'reveal') cues.push({ tick, sound: 'alert' });
  }
  for (const { taken } of timeline.drops) if (taken < Infinity) cues.push({ tick: taken, sound: 'equip' }); // 撿錢袋另做聲音前暫用
  for (const tick of new Set(platforms)) cues.push({ tick, sound: 'platform' });
  return cues.sort((a, b) => a.tick - b.tick);
}
