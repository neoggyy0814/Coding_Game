import { expect, test, type Page } from '@playwright/test';
import { enterLevel, typeCode, withSave } from './helpers.ts';

const code = (page: Page) => page.locator('.cm-content').evaluate((el) => [...el.querySelectorAll('.cm-line')].map((line) => line.textContent).join('\n'));
const blocks = (page: Page) => page.locator('.cm-content').evaluate((el) => [...el.querySelectorAll('.cm-line')].map((line) => line.querySelectorAll('.indent-block').length + (line.querySelector('.indent-part') ? 'x' : '')).join(','));
const keys = async (page: Page, ...list: string[]) => { for (const key of list) await page.keyboard.press(key); };

test('縮排色塊：Tab 多一塊、Backspace 與 Delete 刪一塊，不滿一塊的對齊；選取多行、復原、Esc 後離開', async ({ page }, info) => {
  await withSave(page);
  await enterLevel(page, 'v1-01');
  await typeCode(page, 'a = 1');
  await keys(page, 'Home', 'Tab', 'Tab');
  expect([await code(page), await blocks(page)]).toEqual(['        a = 1', '2']);
  await keys(page, 'Backspace');
  expect(await code(page)).toBe('    a = 1');
  await keys(page, 'End', 'Backspace');
  expect(await code(page), '行中間一次一個字').toBe('    a = ');
  await keys(page, 'Home', 'Home', 'Delete');
  expect(await code(page), 'Delete 在行首空白裡刪整塊').toBe('a = ');

  // 5 格、3 格
  await typeCode(page, '     a = 1');
  expect(await blocks(page)).toBe('1x');
  await page.screenshot({ path: info.outputPath('part.png') });
  await keys(page, 'Tab');
  expect(await code(page), '5 格按 Tab 對齊成兩塊').toBe('        a = 1');
  await typeCode(page, '     a = 1');
  await keys(page, 'Home', 'Backspace');
  expect(await code(page), '5 格按 Backspace 對齊成一塊').toBe('    a = 1');
  await typeCode(page, '\ta = 1');
  await keys(page, 'Tab');
  expect(await code(page), '定位字元換成空白').toBe('        a = 1');

  await typeCode(page, 'a = 1\n\n  b = 2');
  await keys(page, 'ControlOrMeta+a', 'Tab');
  expect(await code(page), '選取多行一次多一塊，空行不加').toBe('    a = 1\n\n    b = 2');
  await keys(page, 'Tab', 'Shift+Tab', 'Shift+Tab');
  expect(await code(page)).toBe('a = 1\n\nb = 2');
  await keys(page, 'ControlOrMeta+z');
  expect(await code(page)).not.toBe('a = 1\n\nb = 2');
  await keys(page, 'ControlOrMeta+y');
  expect(await code(page)).toBe('a = 1\n\nb = 2');

  await keys(page, 'End', 'Escape', 'Tab');
  await expect(page.locator('.cm-content'), '只用鍵盤也能離開編輯器').not.toBeFocused();
});

test('縮排色塊：沒戴護手，全程不按空白鍵縮排，手打迴圈與判斷就能執行', async ({ page }, info) => {
  await withSave(page);
  await enterLevel(page, 'v1-01');
  await page.locator('.cm-content').click();
  await keys(page, 'ControlOrMeta+a', 'Delete');
  // 只有單字之間的空白
  const type = async (text: string) => { await page.keyboard.type(text, { delay: 5 }); await page.keyboard.press('Escape'); await page.keyboard.press('Enter'); };
  await type('while True:');
  await type('enemy = hero.findNearest()');
  await type('if enemy:');
  await type('hero.attackEnemy(enemy)');
  await type('hero.attackEnemy(enemy)');
  await type('else:');
  await type('hero.moveRight(6)');
  await page.keyboard.type('hero.moveDown()', { delay: 5 });
  await keys(page, 'Escape');
  console.log(await code(page));
  await page.screenshot({ path: info.outputPath('loop.png') });
  expect(await code(page)).toBe('while True:\n    enemy = hero.findNearest()\n    if enemy:\n        hero.attackEnemy(enemy)\n        hero.attackEnemy(enemy)\n    else:\n        hero.moveRight(6)\n        hero.moveDown()');
  expect(await blocks(page)).toBe('0,1,1,2,2,1,2,2');

  // 空行按 Enter 維持層數
  await keys(page, 'Enter', 'Enter');
  await page.keyboard.type('x');
  expect((await code(page)).split('\n').at(-1)).toBe('        x');

  // 選單開著：打了字用 Tab 選指令，空行上用 Tab 縮排
  await keys(page, 'ControlOrMeta+a', 'Delete');
  await page.keyboard.type('hero.R', { delay: 40 });
  await expect(page.locator('.cm-tooltip-autocomplete li[aria-selected]')).toContainText('moveRight');
  await page.screenshot({ path: info.outputPath('capital-r.png') });
  await page.waitForTimeout(150);
  await keys(page, 'Tab');
  expect(await code(page), '大寫代表字選到往右走').toContain('hero.moveRight(');
});

test('縮排色塊：平常不顯示；滑鼠指著或插入點在縮排旁時全部出現，不滿一塊的錯誤色一直在；文字不動', async ({ page }, info) => {
  await withSave(page);
  await enterLevel(page, 'v1-01');
  await typeCode(page, 'while True:\n    a = 1\n    if a:\n        b = 2\n     c = 3');
  const color = (name: string) => page.locator(`.cm-content .${name}`).evaluateAll((all) => [...new Set(all.map((el) => getComputedStyle(el).backgroundImage))].join('／'));
  const places = () => page.locator('.cm-line').evaluateAll((lines) => lines.map((line) => { const range = document.createRange(); range.selectNodeContents(line); const { x, y, width, height } = range.getBoundingClientRect(); return [x, y, width, height]; }));
  const hidden = 'linear-gradient(rgba(0, 0, 0, 0), rgba(0, 0, 0, 0))';
  const shown = 'linear-gradient(rgba(92, 176, 242, 0.5), rgba(92, 176, 242, 0.5))';
  const state = (value: string) => expect.poll(() => color('indent-block')).toBe(value);
  await page.mouse.move(5, 5);
  await state(hidden); // 插入點在最後一行的行尾
  expect(await color('indent-part')).toContain('repeating-linear-gradient');
  const before = await places();
  await page.screenshot({ path: info.outputPath('hidden.png') });

  await page.locator('.cm-line').nth(3).locator('.indent-block').first().hover();
  await state(shown);
  expect(await places()).toEqual(before);
  expect(await color('indent-part')).toContain('repeating-linear-gradient');
  await page.screenshot({ path: info.outputPath('shown.png') });
  await page.locator('.cm-line').first().hover();
  await state(hidden);
  await page.locator('.cm-line').nth(1).locator('.indent-block').hover();
  await state(shown);
  await page.mouse.move(5, 5);
  await state(hidden);

  // 插入點：緊貼第一個字前、在空白裡會出現；字的後面、沒有縮排的行不會
  await keys(page, 'ArrowUp', 'Home');
  await state(shown);
  await keys(page, 'ArrowRight');
  await state(hidden);
  await keys(page, 'ArrowLeft', 'ArrowLeft');
  await state(shown);
  expect(await places()).toEqual(before);
  await page.locator('.cm-content').blur();
  await state(hidden);
  await page.locator('.cm-content').focus();
  await state(shown);
  await keys(page, 'ControlOrMeta+Home');
  await state(hidden);
});

test('我的程式：縮排色塊只在滑鼠指著縮排時出現，複製的文字不變', async ({ page }) => {
  const program = 'while True:\n    if True:\n        hero.moveRight(2)\n   x = 1\n';
  await withSave(page, { version: 10, cleared: ['v1-01'], members: { hero: { worn: {}, codes: {}, cleared: ['v1-01'], passed: { 'v1-01': program } } } });
  await enterLevel(page, 'v1-02');
  await page.click('#to-settings');
  await page.click('#tab-programs');
  await page.locator('#program-list button').first().click();
  const box = page.locator('#program-code');
  expect(await box.evaluate((el) => el.textContent)).toBe(program);
  await expect(box).not.toHaveClass(/show-indent/);
  await box.locator('.indent-block').first().hover();
  await expect(box).toHaveClass(/show-indent/);
  await page.locator('#copy-program').hover();
  await expect(box).not.toHaveClass(/show-indent/);
  await expect(box.locator('.indent-part')).toHaveCount(1);
});
