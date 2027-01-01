import { MAX_SAVE_SIZE, SaveError, freshStartNoticed, needsFreshStartNotice, type SaveData } from './save.ts';

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById('welcome-' + id) as T;
const cover = document.getElementById('welcome') as HTMLDialogElement;

export function mapProgress(total: number): () => void {
  const bar = el<HTMLProgressElement>('progress');
  bar.max = total;
  let count = 0;
  const update = () => {
    window.dispatchEvent(new Event('map-progress'));
    bar.value = count;
    el('count').textContent = count === total ? `地圖已載入　${count} / ${total}` : `載入冒險地圖　${count} / ${total}`;
  };
  update();
  return () => { count++; update(); };
}

export function welcome(parse: (text: string) => SaveData, enter: (save?: SaveData) => void, hasSave: boolean): void {
  if (!el('retry').hidden) return;
  const panel = el<HTMLDialogElement>('panel');
  const file = el<HTMLInputElement>('file');
  const confirm = el<HTMLButtonElement>('confirm');
  const start = el<HTMLButtonElement>('start');
  let candidate: SaveData | undefined;
  const launch = (save?: SaveData) => {
    if (panel.open) panel.close();
    cover.close();
    enter(save);
  };
  const show = (sound: boolean) => {
    el('heading').textContent = sound ? '遊戲設置' : '載入存檔';
    el('import').hidden = sound;
    if (sound) el('audio').append(document.getElementById('sound-controls')!);
    el('update').hidden = true;
    panel.showModal();
  };
  panel.onclose = () => {
    if (el('audio').firstElementChild) document.getElementById('sound-panel')!.append(el('audio').firstElementChild!);
    file.value = '';
    candidate = undefined;
    confirm.disabled = true;
    el('notice').textContent = '';
  };
  el('close').onclick = () => panel.close();
  el('settings').onclick = () => show(true);
  el('save').onclick = () => show(false);
  file.onchange = async () => {
    const chosen = file.files?.[0];
    confirm.disabled = true;
    candidate = undefined;
    el('notice').textContent = '';
    if (!chosen) return;
    try {
      if (chosen.size > MAX_SAVE_SIZE) throw new SaveError('檔案太大，請選擇由遊戲匯出的存檔。');
      const text = await chosen.text();
      if (chosen !== file.files?.[0]) return;
      candidate = parse(text);
      el('notice').textContent = `已通過 ${candidate.cleared.length} 關，持有 ${candidate.gold} 金幣。`;
      confirm.disabled = false;
    } catch (e) {
      el('notice').textContent = e instanceof SaveError ? e.message : '讀不到檔案，請重新選擇。';
    }
  };
  confirm.onclick = () => { if (candidate) launch(candidate); };
  start.onclick = () => launch();
  if (hasSave) start.title = '接續這台電腦的遊戲進度';
  el('load').hidden = true;
  start.hidden = el('options').hidden = false;
  if (hasSave || !needsFreshStartNotice()) return;
  el('heading').textContent = '遊戲更新了';
  el('import').hidden = true;
  el('update').hidden = false;
  panel.addEventListener('close', freshStartNoticed, { once: true });
  panel.showModal();
}
