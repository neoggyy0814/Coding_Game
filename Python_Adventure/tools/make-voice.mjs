// 把劇情語音的 WAV 轉成 Ogg Opus，放進 assets/audio。檔名和 feasibility/src/audio/voice-lines.json 的語音名稱相同，例如 voice_alarm_1.wav。
// 用法：node tools/make-voice.mjs <WAV 資料夾>（使用電腦上的 Chrome 壓縮，不需要另外安裝程式；不會改動原檔）
import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const BITRATE = 40_000;
const lines = JSON.parse(await readFile(join(root, 'feasibility/src/audio/voice-lines.json'), 'utf8'));
const folder = process.argv[2];
const wavs = (await readdir(folder)).filter((name) => name.endsWith('.wav')).sort();
const names = wavs.map((name) => name.slice(0, -4));
const known = new Set(Object.values(lines).flatMap((own) => Object.values(own)));
const strange = names.filter((name) => !known.has(name));
if (strange.length || !names.length) throw new Error(`台詞表沒有這些名稱：${strange.join('、') || '（資料夾裡沒有 WAV）'}`);

/** Ogg 每一頁的檢查碼 */
const CRC = Uint32Array.from({ length: 256 }, (_, i) => {
  let r = i << 24;
  for (let n = 0; n < 8; n++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
  return r >>> 0;
});
function pageOf(packets, { serial, sequence, granule, flags }) {
  const lacing = packets.flatMap(({ length }) => [...Array(Math.floor(length / 255)).fill(255), length % 255]);
  const head = Buffer.alloc(27 + lacing.length);
  head.write('OggS');
  head[5] = flags;
  head.writeBigUInt64LE(BigInt(granule), 6);
  head.writeUInt32LE(serial, 14);
  head.writeUInt32LE(sequence, 18);
  head[26] = lacing.length;
  head.set(lacing, 27);
  const page = Buffer.concat([head, ...packets]);
  let crc = 0;
  for (const byte of page) crc = ((crc << 8) ^ CRC[((crc >>> 24) ^ byte) & 255]) >>> 0;
  page.writeUInt32LE(crc, 22);
  return page;
}
function oggOf(header, packets, samples) {
  const skip = header.readUInt16LE(10);
  const vendor = Buffer.from('Chrome WebCodecs');
  const tags = Buffer.concat([Buffer.from('OpusTags'), Buffer.from([vendor.length, 0, 0, 0]), vendor, Buffer.alloc(4)]);
  const pages = [pageOf([header], { serial: 1, sequence: 0, granule: 0, flags: 2 }), pageOf([tags], { serial: 1, sequence: 1, granule: 0, flags: 0 })];
  for (let at = 0, done = 0; at < packets.length; at += 50) { // 一頁 1 秒
    const part = packets.slice(at, at + 50);
    done += part.length * 960;
    const last = at + 50 >= packets.length;
    pages.push(pageOf(part, { serial: 1, sequence: pages.length, granule: last ? Math.min(done, samples + skip) : done, flags: last ? 4 : 0 }));
  }
  return Buffer.concat(pages);
}

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
await page.route('http://localhost/', (route) => route.fulfill({ contentType: 'text/html', body: '' })); // 壓縮功能只有安全的網址能用
await page.goto('http://localhost/');
for (const [i, wav] of wavs.entries()) {
  const source = (await readFile(join(folder, wav))).toString('base64');
  const { header, packets, samples } = await page.evaluate(async ({ source, bitrate }) => {
    const bytes = (await (await fetch(`data:audio/wav;base64,${source}`)).arrayBuffer());
    const sound = await new OfflineAudioContext(1, 48000, 48000).decodeAudioData(bytes);
    const wave = sound.getChannelData(0);
    const text = (view) => btoa(String.fromCharCode(...new Uint8Array(view)));
    const packets = [];
    let header;
    const encoder = new AudioEncoder({
      output: (chunk, info) => {
        if (info?.decoderConfig?.description) header = text(info.decoderConfig.description);
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        packets.push(text(data));
      },
      error: (e) => { throw e; },
    });
    encoder.configure({ codec: 'opus', sampleRate: 48000, numberOfChannels: 1, bitrate, opus: { application: 'voip', frameDuration: 20000 } });
    const padded = new Float32Array(Math.ceil(wave.length / 960 + 1) * 960); // 補滿最後一段，才不會少尾音
    padded.set(wave);
    encoder.encode(new AudioData({ format: 'f32', sampleRate: 48000, numberOfFrames: padded.length, numberOfChannels: 1, timestamp: 0, data: padded }));
    await encoder.flush();
    return { header, packets, samples: wave.length };
  }, { source, bitrate: BITRATE });
  const ogg = oggOf(Buffer.from(header, 'base64'), packets.map((p) => Buffer.from(p, 'base64')), samples);
  // 壓好後解開，和原檔比長度與最大音量
  const check = await page.evaluate(async (ogg) => {
    const sound = await new OfflineAudioContext(1, 48000, 48000).decodeAudioData(await (await fetch(`data:audio/ogg;base64,${ogg}`)).arrayBuffer());
    return { seconds: sound.duration, peak: sound.getChannelData(0).reduce((most, v) => Math.max(most, Math.abs(v)), 0) };
  }, ogg.toString('base64'));
  if (Math.abs(check.seconds - samples / 48000) > 0.03 || check.peak > 1) throw new Error(`${wav} 壓縮後不對：${JSON.stringify(check)}`);
  await writeFile(join(root, 'assets/audio', `${names[i]}.ogg`), ogg);
  console.log(`${wav} → ${names[i]}.ogg　${check.seconds.toFixed(2)} 秒　最大 ${check.peak.toFixed(2)}　${((await stat(join(folder, wav))).size / 1024).toFixed(0)} KB → ${(ogg.length / 1024).toFixed(1)} KB`);
}
await browser.close();
