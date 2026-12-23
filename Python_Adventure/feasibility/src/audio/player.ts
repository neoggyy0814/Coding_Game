/**
 * 音樂與音效的播放。瀏覽器規定使用者操作過畫面才能出聲，因此第一次點擊或按鍵後才開始。
 * 尚未製作的音效沒有檔案，播放時直接略過。
 */
export type Music = 'equip' | 'level' | 'battle_light' | 'battle_heroic' | 'world';
export type Jingle = 'clear' | 'fail';
export interface SoundSettings { music: number; effects: number; muted: boolean }

/** 循環起點與終點（秒）；檔案前後各多留半秒，不能整檔循環 */
const LOOPS: Record<Music, [number, number]> = {
  equip: [0.5, 42.038458],
  level: [0.5, 65.954542],
  battle_light: [0.5, 38.394729],
  battle_heroic: [0.5, 46.214292],
  world: [0.5, 50.155167],
};
const FADE_SECONDS = 0.5;
const SETTINGS_KEY = 'python-adventure-sound';
const DEFAULTS: SoundSettings = { music: 0.5, effects: 0.8, muted: false };

export const audioUrls = Object.fromEntries(
  Object.entries(import.meta.glob<string>('../../../assets/audio/*.ogg', { eager: true, query: '?url', import: 'default' }))
    .map(([path, url]) => [path.split('/').pop()!.replace('.ogg', ''), url]),
);

/** 設定只存在這台電腦的瀏覽器；無法儲存時改用預設值 */
function loadSettings(): SoundSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<SoundSettings>;
    const volume = (value: unknown, fallback: number) => (typeof value === 'number' && value >= 0 && value <= 1 ? value : fallback);
    return { music: volume(saved.music, DEFAULTS.music), effects: volume(saved.effects, DEFAULTS.effects), muted: saved.muted === true };
  } catch { return { ...DEFAULTS }; }
}

export class AudioPlayer {
  readonly settings = loadSettings();
  private context: AudioContext | null = null;
  private musicVolume!: GainNode;
  private effectVolume!: GainNode;
  private readonly buffers = new Map<string, Promise<AudioBuffer>>();
  /** 目前想播的音樂；載入完成時若已改變就不播 */
  private wanted: Music | null = null;
  private current: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
  /** 正在說或等著說的台詞；同一時間只說一句 */
  private line: { source: AudioBufferSourceNode | null } | null = null;
  private ducked = false;
  private readonly lastVariant = new Map<string, string>();

  constructor() {
    const unlock = () => {
      document.removeEventListener('pointerdown', unlock, true);
      document.removeEventListener('keydown', unlock, true);
      this.start();
    };
    document.addEventListener('pointerdown', unlock, true);
    document.addEventListener('keydown', unlock, true);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void this.context?.suspend();
      else void this.context?.resume();
    });
  }

  private start(): void {
    this.context = new AudioContext();
    void this.context.resume();
    this.musicVolume = this.context.createGain();
    this.effectVolume = this.context.createGain();
    this.musicVolume.connect(this.context.destination);
    this.effectVolume.connect(this.context.destination);
    this.applyVolume();
    // 音效很小，先全部備妥，第一次觸發才不會延遲；音樂要播時才載入
    for (const name of Object.keys(audioUrls)) if (!name.startsWith('bgm_')) this.load(name).catch(() => {});
    if (this.wanted) void this.startMusic(this.wanted);
  }

  private load(name: string): Promise<AudioBuffer> {
    let buffer = this.buffers.get(name);
    if (!buffer) {
      buffer = fetch(audioUrls[name]!).then((r) => r.arrayBuffer()).then((data) => this.context!.decodeAudioData(data));
      this.buffers.set(name, buffer);
    }
    return buffer;
  }

  change(settings: Partial<SoundSettings>): void {
    Object.assign(this.settings, settings);
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings)); } catch { /* 無法儲存時，只在這次有效 */ }
    this.applyVolume();
  }

  private applyVolume(): void {
    if (!this.context) return;
    const { music, effects, muted } = this.settings;
    const now = this.context.currentTime;
    this.musicVolume.gain.setTargetAtTime(muted ? 0 : music * (this.ducked ? 0.4 : 1), now, 0.05);
    this.effectVolume.gain.setTargetAtTime(muted ? 0 : effects, now, 0.02);
  }

  /** 暫停播放時降低音樂 */
  duck(ducked: boolean): void {
    if (this.ducked === ducked) return;
    this.ducked = ducked;
    this.applyVolume();
  }

  /** 同名音效有多個版本時隨機播放，但不連續重複 */
  play(name: string): void {
    if (name.startsWith('voice_')) { this.speak(name); return; }
    if (!this.context || this.settings.muted) return;
    const all = Object.keys(audioUrls).filter((key) => key === name || (key.startsWith(`${name}_`) && /^\d+$/.test(key.slice(name.length + 1))));
    if (all.length === 0) return;
    const choices = all.length > 1 ? all.filter((key) => key !== this.lastVariant.get(name)) : all;
    const key = choices[Math.floor(Math.random() * choices.length)]!;
    this.lastVariant.set(name, key);
    this.load(key).then((buffer) => this.source(buffer, this.effectVolume).start(), () => {});
  }

  /** 勇者說一句台詞，會取代還沒說完的上一句；delay 為等待的秒數 */
  speak(name: string, delay = 0): void {
    this.hush();
    if (!this.context || this.settings.muted || !audioUrls[name]) return;
    const line: { source: AudioBufferSourceNode | null } = { source: null };
    this.line = line;
    const start = this.context.currentTime + delay;
    this.load(name).then((buffer) => {
      if (this.line !== line) return; // 載入期間已改說別句或停止
      line.source = this.source(buffer, this.effectVolume);
      line.source.start(start);
    }, () => {});
  }

  /** 立即停止說話 */
  hush(): void {
    this.line?.source?.stop();
    this.line = null;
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
