/** 得到道具的畫面：圖示彈出、說明用途與寫法，按「知道了」後完成。村莊與關卡開場共用。 */
export interface GiftInfo { title: string; icon: string; text: string; code?: string; note: string }

export function presentGift(box: HTMLElement, { title, icon, text, code, note }: GiftInfo): Promise<void> {
  box.innerHTML = `<div class="paper"><div class="shine"><img src="${icon}" alt=""></div><h2 class="title">${title}</h2><p>${text}</p>${code ? '<pre></pre>' : ''}<small>${note}</small><button class="go title">知道了</button></div>`;
  if (code) box.querySelector('pre')!.textContent = code;
  box.hidden = false;
  const button = box.querySelector('button')!;
  button.focus();
  return new Promise((resolve) => {
    const close = () => { box.hidden = true; box.onkeydown = null; resolve(); };
    button.onclick = close;
    box.onkeydown = (e) => {
      if (e.key === 'Escape') close();
      else if (e.key === 'Tab') e.preventDefault(); // 只有一個按鈕
      e.stopPropagation();
    };
  });
}
