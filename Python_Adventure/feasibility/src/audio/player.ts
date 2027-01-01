/**
 * 音樂與音效的播放。歡迎頁會先試著自動播放；瀏覽器不准時，第一次點擊或按鍵就開始。
 * 尚未製作的音效沒有檔案，播放時直接略過。
 */
import { SYNTH, SYNTH_RATE } from './synth.ts';
import { voiceOf, type Spoken } from './voices.ts';
export { voiceOf, type Spoken };
import { VoiceBuffers } from './voices.ts';

export type Music = 'equip' | 'level' | 'battle_light' | 'battle_heroic' | 'world';
export type Jingle = 'clear' | 'fail';
export interface SoundSettings { music: number; effects: number; muted: boolean; heroVoice: boolean }

/** 循環起點與終點（秒）；檔案前後各多留半秒，不能整檔循環 */
const LOOPS: Record<Music, [number, number]> = {
  equip: [0.5, 42.038458],
  level: [0.5, 65.954542],
  battle_light: [0.5, 38.394729],
  battle_heroic: [0.5, 46.214292],
  world: [0.5, 50.155167],
};
const FADE_SECONDS = 0.5;
/** 有人說話時，警報聲剩下幾成 */
const DUCKED = 0.2;
/** 警報先響一下，廣播才說話（秒） */
const BROADCAST_DELAY = 0.5;
const SETTINGS_KEY = 'python-adventure-sound';
const DEFAULTS: SoundSettings = { music: 0.5, effects: 0.8, muted: false, heroVoice: false };

export const audioUrls = Object.fromEntries(
  Object.entries(import.meta.glob<string>('../../../assets/audio/*.ogg', { eager: true, query: '?url', import: 'default' }))
    .map(([path, url]) => [path.split('/').pop()!.replace('.ogg', ''), url]),
);

/** 設定只存在這台電腦的瀏覽器；無法儲存時改用預設值 */
function loadSettings(): SoundSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<SoundSettings>;
    const volume = (value: unknown, fallback: number) => (typeof value === 'number' && value >= 0 && value <= 1 ? value : fallback);
    return { music: volume(saved.music, DEFAULTS.music), effects: volume(saved.effects, DEFAULTS.effects), muted: saved.muted === true, heroVoice: saved.heroVoice === true };
  } catch { return { ...DEFAULTS }; }
}

export class AudioPlayer {
  readonly settings = loadSettings();
  private context: AudioContext | null = null;
  /** 歡迎頁先準備、還沒獲准出聲的 */
  private waiting: AudioContext | null = null;
  private musicVolume!: GainNode;
  private effectVolume!: GainNode;
  /** 警報聲另外接一段，有人說話時才能壓低 */
  private sirenVolume!: GainNode;
  private readonly buffers = new VoiceBuffers();
  /** 目前想播的音樂；載入完成時若已改變就不播 */
  private wanted: Music | null = null;
  private current: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
  /** 正在說或等著說的台詞；同一時間只說一句 */
  private afterPassword: (()=>void) | null = null;
  private line: { name: string; source: AudioBufferSourceNode | null } | null = null;
  private ambience: { name: string; source: AudioBufferSourceNode } | null = null;
  /** 正在說的是不是劇情對話 */
  private telling = false;
  private pending: Spoken | null = null;
  /** 這一關會說的話 */
  private soon: Spoken[] = [];
  private readonly lastVariant = new Map<string, string>();

  private readonly hero: () => 'hero' | 'heroine' | null;

  resolve(line: Spoken): string | undefined {
    return voiceOf(line, this.settings.heroVoice ? this.hero() ?? undefined : undefined);
  }

  constructor(hero: () => 'hero' | 'heroine' | null = () => null) {
    this.hero = hero;
    // 觸控要放開手指才算操作過，所以真的出聲之前每次操作都再試一次
    const gestures = ['pointerdown', 'pointerup', 'click', 'keydown'];
    const unlock = () => {
      this.start();
      void this.context!.resume().then(() => { for (const kind of gestures) document.removeEventListener(kind, unlock, true); }, () => {});
    };
    for (const kind of gestures) document.addEventListener(kind, unlock, true);
    document.addEventListener('visibilitychange', () => {
      const context = this.context ?? this.waiting;
      if (document.hidden) void context?.suspend();
      else void context?.resume();
    });
  }

  /** 不等操作就試著播放；瀏覽器不准時先備好音樂，等第一次操作 */
  autoplay(name: Music): void {
    if (!this.context && !this.waiting) {
      const context = this.waiting = new AudioContext();
      const begin = () => {
        if (context.state !== 'running' || this.context) return;
        if (document.hidden) void context.suspend();
        else this.start();
      };
      context.addEventListener('statechange', begin);
      begin();
      if (!this.context) this.load(`bgm_${name}`).catch(() => {});
    }
    this.music(name);
  }

  private start(): void {
    if (this.context) return;
    this.context = this.waiting ?? new AudioContext();
    this.waiting = null;
    this.musicVolume = this.context.createGain();
    this.effectVolume = this.context.createGain();
    this.musicVolume.connect(this.context.destination);
    this.effectVolume.connect(this.context.destination);
    this.sirenVolume = this.context.createGain();
    this.sirenVolume.connect(this.effectVolume);
    this.applyVolume();
    // 音效很小，先全部備妥，第一次觸發才不會延遲；音樂與語音要播時才載入
    for (const name of Object.keys(audioUrls)) if (!/^(bgm|voice)_/.test(name)) this.load(name).catch(() => {});
    if (this.pending) this.tell(this.pending);
    this.prepare(this.soon);
    if (this.wanted) void this.startMusic(this.wanted);
  }

  private load(name: string): Promise<AudioBuffer> {
    let buffer = this.buffers.get(name);
    if (!buffer) {
      buffer = SYNTH[name] ? Promise.resolve(this.synthesize(name)) : fetch(audioUrls[name]!).then((r) => r.arrayBuffer()).then((data) => (this.context ?? this.waiting)!.decodeAudioData(data));
      this.buffers.set(name, buffer);
    }
    this.buffers.touch(name, this.line?.name);
    return buffer;
  }

  private synthesize(name: string): AudioBuffer {
    const wave = SYNTH[name]!();
    const buffer = this.context!.createBuffer(1, wave.length, SYNTH_RATE);
    buffer.getChannelData(0).set(wave);
    return buffer;
  }

  /** 循環的背景音效，例如警報；跟著音效的音量與靜音。null 為停止 */
  ambient(name: string | null): void {
    if (this.ambience?.name === name || (!name && !this.ambience) || !this.context) return;
    this.ambience?.source.stop();
    this.ambience = null;
    if (!name) return;
    const source = this.source(this.synthesize(name), this.sirenVolume);
    source.loop = true;
    source.start();
    this.ambience = { name, source };
  }

  change(settings: Partial<SoundSettings>): void {
    Object.assign(this.settings, settings);
    if (settings.muted || (settings.heroVoice === false && this.line?.name.startsWith('voice_pc_'))) this.hush();
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings)); } catch { /* 無法儲存時，只在這次有效 */ }
    this.applyVolume();
  }

  private applyVolume(): void {
    if (!this.context) return;
    const { music, effects, muted } = this.settings;
    const now = this.context.currentTime;
    this.musicVolume.gain.setTargetAtTime(muted ? 0 : music, now, 0.05);
    this.effectVolume.gain.setTargetAtTime(muted ? 0 : effects, now, 0.02);
  }

  /** 同名音效有多個版本時隨機播放，但不連續重複；volume 為相對音量 */
  play(name: string, volume = 1): void {
    if (name.startsWith('voice_')) { this.speak(name); return; }
    if (!this.context || this.settings.muted) return;
    const all = [...Object.keys(SYNTH), ...Object.keys(audioUrls)].filter((key) => key === name || (key.startsWith(`${name}_`) && /^\d+$/.test(key.slice(name.length + 1))));
    if (all.length === 0) return;
    const choices = all.length > 1 ? all.filter((key) => key !== this.lastVariant.get(name)) : all;
    const key = choices[Math.floor(Math.random() * choices.length)]!;
    this.lastVariant.set(name, key);
    this.load(key).then((buffer) => {
      let target: AudioNode = name === 'alarm' ? this.sirenVolume : this.effectVolume;
      if (volume !== 1) {
        const gain = this.context!.createGain();
        gain.gain.value = volume;
        gain.connect(this.effectVolume);
        target = gain;
      }
      this.source(buffer, target).start();
    }, () => {});
  }

  /** 勇者說一句台詞，會取代還沒說完的上一句；delay 為等待的秒數 */
  speak(name: string, delay = 0): void {
    // 密語可能比一回合長，等說完再接村民回話或過關語音。
    if (this.line?.name.includes('_pass_') && !name.includes('_pass_')) {
      this.afterPassword = () => this.speak(name, delay);
      return;
    }
    this.hush();
    if (!this.context || this.settings.muted || !audioUrls[name]) return;
    const line = this.line = { name, source: null as AudioBufferSourceNode | null };

    const start = this.context.currentTime + delay;
    this.load(name).then((buffer) => {
      if (this.line !== line) return; // 載入期間已改說別句或停止
      line.source = this.source(buffer, this.effectVolume);
      line.source.start(start);
      this.duck(Math.max(start, this.context!.currentTime));
      line.source.onended = () => this.finishLine(line);
    }, () => this.finishLine(line));
  }

  private finishLine(line: object): void {
    if (this.line !== line) return;
    const next = this.afterPassword;
    this.hush();
    next?.();
  }

  /** 立即停止說話 */
  hush(): void {
    this.afterPassword = null;
    this.pending = null;
    if (!this.line) return;
    this.line.source?.stop();
    this.line = null;
    this.duck(null);
  }

  /** 從 start 開始壓低警報聲；null 為恢復 */
  private duck(start: number | null): void {
    const { gain } = this.sirenVolume;
    const now = this.context!.currentTime;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(start === null ? 1 : DUCKED, start ?? now, 0.05);
  }

  /** 對話換到這一句：停掉上一句，有語音就說；沒有語音的只有字幕。null 為對話結束 */
  tell(line: Spoken | null): void {
    if (!this.context) { this.pending = line; return; }
    const name = line ? this.resolve(line) : undefined;
    if (name) this.speak(name, name === 'voice_alarm_1' ? BROADCAST_DELAY : 0);
    else if (this.telling) this.hush();
    this.telling = name !== undefined;
  }
  /** 先載入這幾句的語音，說的時候才不會慢 */
  prepare(lines: Spoken[]): void {
    this.soon = lines;
    if (!this.context) return; // 還不能出聲，第一次點擊後再載入
    for (const line of lines) {
      const name = this.resolve(line);
      if (name) this.load(name).catch(() => {});
    }
  }

  private source(buffer: AudioBuffer, target: AudioNode): AudioBufferSourceNode {
    const source = this.context!.createBufferSource();
    source.buffer = buffer;
    source.connect(target);
    return source;
  }

  music(name: Music): void {
    if (this.wanted === name) return;
    this.wanted = name;
    if (this.context) void this.startMusic(name);
  }

  private async startMusic(name: Music): Promise<void> {
    this.fadeOut();
    const buffer = await this.load(`bgm_${name}`).catch(() => null);
    if (!buffer || this.wanted !== name || this.current) return;
    const gain = this.context!.createGain();
    gain.connect(this.musicVolume);
    const now = this.context!.currentTime;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(1, now + FADE_SECONDS);
    const source = this.source(buffer, gain);
    const [start, end] = LOOPS[name];
    source.loop = true;
    source.loopStart = start;
    source.loopEnd = end;
    source.start(0, start);
    this.current = { source, gain };
  }

  /** 淡出目前音樂，播一次過關或失敗的短曲，再接 next；中途換了別的音樂就不接 */
  async jingle(name: Jingle, next: Music): Promise<void> {
    this.wanted = null;
    if (!this.context) { this.wanted = next; return; }
    this.fadeOut();
    const buffer = await this.load(`bgm_${name}`).catch(() => null);
    if (this.wanted !== null) return;
    if (!buffer) { this.music(next); return; }
    const gain = this.context.createGain();
    gain.connect(this.musicVolume);
    const source = this.source(buffer, gain);
    this.current = { source, gain };
    source.onended = () => {
      if (this.wanted !== null || this.current?.source !== source) return;
      this.current = null;
      this.music(next);
    };
    source.start();
  }

  private fadeOut(): void {
    if (!this.current) return;
    const { source, gain } = this.current;
    this.current = null;
    const now = this.context!.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.linearRampToValueAtTime(0, now + FADE_SECONDS);
    source.stop(now + FADE_SECONDS);
  }
}
