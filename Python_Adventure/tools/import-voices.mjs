// 在 Python_Adventure 執行 node tools/import-voices.mjs <遊戲語音資料夾>
import { existsSync, readFileSync, readdirSync, writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { visitLines } from '../feasibility/src/ui/lightning.ts';

const read = file => readFileSync(file, 'utf8');
const json = file => JSON.parse(read(file));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const check = (ok, message) => { if (!ok) throw Error(message); };
const table = 'feasibility/src/audio/voice-lines.json';
const evidence = 'docs/證據/語音匯入結果.json';
const audio = name => join('assets/audio', name + '.ogg');
const key = (who, text) => JSON.stringify([who, text]);
const jobs = ['warrior', 'archer', 'mage', 'monk', 'thief'];

function gameLines() {
  const lines = new Set();
  function scan(value, level) {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value) && typeof value[0] === 'string' && typeof value[1] === 'string') {
      const [who, text] = value;
      lines.add(key(who, text));
      if (level && who === 'hero') for (const job of jobs) {
        const fixed = level.heroSpeaks;
        if (!(Array.isArray(fixed) ? fixed.includes(job) : fixed)) lines.add(key(job, text));
      }
    }
    for (const child of Object.values(value)) scan(child, level);
  }
  for (const dir of ['levels', 'map']) for (const file of readdirSync('feasibility/' + dir)) {
    if (!file.endsWith('.json')) continue;
    const data = json('feasibility/' + dir + '/' + file);
    if (file === 'lightning.json') {
      scan(data.cook);
      for (const kind of ['help', 'praise']) for (const events of [new Set(), new Set(['fairy-saved'])])
        scan(visitLines(data, kind, events));
    } else scan(data, dir === 'levels' ? data : null);
    if (file === 'v1-chief.json') for (const text of [data.win.far, data.win.wrong]) lines.add(key('son', text));
    if (file === 'ending.json') for (const [who, steps] of Object.entries(data.party.members))
      for (const text of [steps].flat()) if (typeof text === 'string') lines.add(key(who, text));
  }
  for (const person of json('feasibility/data/villagers.json').people) {
    scan(person.first);
    if (person.once) lines.add(key(person.id, person.once.say));
  }
  const alarm = read('feasibility/src/main.ts').match(/const ALARM_LINES[^=]*=([\s\S]*?);/)[1];
  for (const [, who, text] of alarm.matchAll(/\['([^']+)', '([^']+)'\]/g)) lines.add(key(who, text));
  const greeting = read('feasibility/src/ui/shop-screen.ts').match(/this\.say\(!stock .*?: '([^']+)'\)/)?.[1];
  for (const who of ['shop_village', 'shop_castle']) lines.add(key(who, greeting));
  return lines;
}

const lines = gameLines();
const broadcast = '警告！有人拿走存錢筒！';
check(lines.has(key('*', broadcast)) && existsSync(audio('voice_alarm_1')), '缺少系統廣播');
if (process.argv[2] === '--check') {
  for (const [who, own] of Object.entries(json(table))) for (const text of Object.keys(own))
    check(lines.has(key(who, text)), who + text);
  process.exit(0);
}
const dir = process.argv[2];
check(dir, '請指定遊戲語音資料夾');
const manifest = read(join(dir, '語音清單.json'));
const rows = JSON.parse(manifest).清單;
const files = new Set(readdirSync(dir).filter(f => /\.ogg$/i.test(f)));
check(rows.length === 282 && files.size === rows.length && !manifest.includes('待通過'), '清單、檔案數或評分異常');
const mapping = { '*': { [broadcast]: 'voice_alarm_1' } };
const seen = new Set();
const copies = new Map();
const result = { 清單筆數: rows.length, 接入: [], 跳過: [] };
let total = 0;
for (const row of rows) {
  const { 編號, 角色, 角色代號, 遊戲字幕, 檔名, 秒, 使用者評分 } = row;
  const who = row.遊戲代號 || (['shop_village', 'shop_castle'].includes(角色代號) && 角色代號);
  check(who && /^\w+$/.test(who) && !Object.hasOwn(Object.prototype, who) && typeof 遊戲字幕 === 'string', 編號 + ' 角色或字幕異常');
  check(!seen.has(key(who, 遊戲字幕)), 編號 + ' 重複對應');
  seen.add(key(who, 遊戲字幕));
  check(/^\d-\d{3}[abc]?_\w+\.ogg$/.test(檔名) && 檔名 === 編號 + '_' + 角色代號 + '.ogg' && files.delete(檔名), 檔名);
  const bytes = readFileSync(join(dir, 檔名));
  const SHA256 = hash(bytes);
  check(SHA256 === row.OGG_SHA256.toLowerCase() && Number.isFinite(秒) && 秒 > 0, 檔名 + ' 雜湊或秒數錯誤');
  total += bytes.length;
  const 語音名稱 = 'voice_' + 檔名.slice(0, -4);
  const info = { 編號, 角色, 遊戲代號: who, 語音名稱, SHA256, 位元組: bytes.length, 秒, 已聽過: 使用者評分 === '通過' };
  if (!lines.has(key(who, 遊戲字幕))) {
    result.跳過.push({ ...info, 遊戲字幕, 原因: '遊戲中找不到相同的說話者與字幕' });
    continue;
  }
  (mapping[who] ??= {})[遊戲字幕] = 語音名稱;
  result.接入.push(info);
  copies.set(語音名稱, bytes);
}
check(copies.size + result.跳過.length === rows.length, '筆數不符');
if (total !== 4933049) console.warn('來源容量已更動，雜湊均符合新清單', total);
// 全部核對完才寫入。只管理上次匯入且未被手動替換的檔案。
const old = new Map((existsSync(evidence) ? json(evidence).接入 : []).map(r => [r.語音名稱, r.SHA256]));
for (const name of new Set([...old.keys(), ...copies.keys()])) {
  check(/^voice_\d-\d{3}[abc]?_\w+$/.test(name), '無效名稱');
  if (existsSync(audio(name))) check(hash(readFileSync(audio(name))) === old.get(name), name + ' 非上次匯入的檔案');
}
for (const [name, bytes] of copies) writeFileSync(audio(name), bytes);
for (const name of old.keys()) if (!copies.has(name) && existsSync(audio(name))) unlinkSync(audio(name));
for (const [file, data] of [[table, mapping], [evidence, result]]) writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
console.log('清單', rows.length, '接入', copies.size, '跳過', result.跳過.length, '總位元組', result.接入.reduce((n, r) => n + r.位元組, 0));
