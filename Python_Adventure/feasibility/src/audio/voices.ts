import VOICE_LINES from './voice-lines.json' with { type: 'json' };

/** 誰說了哪一句 */
export type Spoken = [who: string, text: string];
/** 同一句話由不同的人說，語音不一樣；沒有語音時為 undefined */
export const voiceOf = ([who, text]: Spoken): string | undefined => (VOICE_LINES as Record<string, Record<string, string>>)[who]?.[text];

const story = new Set<string>(Object.values(VOICE_LINES).flatMap(own => Object.values(own)));
/** 只限制劇情語音，Set 依最近使用時間排列。 */
export class VoiceBuffers extends Map<string, Promise<AudioBuffer>> {
  private readonly recent = new Set<string>();

  touch(name: string, playing?: string): void {
    if (!story.has(name)) return;
    this.recent.delete(name);
    this.recent.add(name);
    if (this.recent.size <= 30) return;
    for (const oldest of this.recent) {
      if (oldest === playing) continue;
      this.recent.delete(oldest);
      this.delete(oldest);
      break;
    }
  }
}
