import { expect, test } from '@playwright/test';
import { enterLevel, typeCode, wear } from './helpers.ts';

test('裝備畫面：換上、卸下，並反映在關卡的技能與角色資料', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 756 });
  await page.goto('./');
  await page.click('#map-equip');
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('#destination')).toHaveText('第一關');
  await page.screenshot({ path: info.outputPath('equip.png') });

  await wear(page, '鐵劍');
  await expect(page.locator('[data-slot=main]')).toHaveAttribute('aria-label', '主手：鐵劍');
  await expect(page.locator('#bag').getByRole('button', { name: '木劍', exact: true })).toBeVisible();
  await page.locator('[data-slot=off]').click();
  await page.locator('#item-detail button').click(); // 卸下木盾
  await expect(page.locator('[data-slot=off]')).toHaveAttribute('aria-label', '副手：空');
  await expect(page.locator('.cell .fits')).toHaveCount(2);
  await wear(page, '升級鞋');
  await page.locator('[data-slot=head]').click();
  await expect(page.locator('#item-detail')).toContainText('這個欄位的道具還沒有製作');
  await expect(page.locator('#bag button')).toHaveCount(5);
  await page.screenshot({ path: info.outputPath('equip-changed.png') });

  await expect(page.locator('#status')).toContainText('已就緒', { timeout: 60_000 });
  await page.click('#depart');
  await page.waitForTimeout(200);
  await expect(page.locator('#skills'), '剛出發時不應自動展開').toBeHidden();
  await page.click('#to-hero');
  await expect(page.locator('#worn')).toHaveText('鐵劍升級鞋');
  await expect(page.locator('#commands')).toContainText('jumpPosition');
  await expect(page.locator('#commands')).not.toContainText(/shieldBlock|jumpForward|jumpHere/);
  await page.screenshot({ path: info.outputPath('hero-page.png') });
  await page.click('#page-hero .to-code');
  await page.hover('#skills-button');
  await expect(page.locator('#skill-list')).toContainText('hero.jumpPosition(x, y)');
  await expect(page.locator('#skill-list')).not.toContainText('shieldBlock');
});

test('關卡畫面：切換頁面、技能清單與回到裝備畫面都保留程式', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 756 });
  await enterLevel(page, 'level-01');
  await page.click('#tools summary');
  await typeCode(page, '# 讓勇者往右走\nhero.moveRight()\n');
  await page.keyboard.type('hero.r');
  await expect(page.locator('.cm-tooltip-autocomplete')).toContainText('moveRight');
  await page.waitForTimeout(200);
  await page.screenshot({ path: info.outputPath('level.png') });
  await page.keyboard.press('Enter');
  const code = await page.locator('.cm-content').innerText();

  const skills = page.locator('#skills');
  await page.hover('#skills-button');
  await expect(skills).toBeVisible();
  await expect(skills).toContainText('祝福');
  await page.screenshot({ path: info.outputPath('skills.png') });
  await page.hover('#skill-list'); // 移進清單仍保持展開
  await expect(skills).toBeVisible();
  await page.hover('#stage');
  await expect(skills).toBeHidden();
  await page.click('#skills-button');
  await page.hover('#stage');
  await expect(skills, '點一下會固定').toBeVisible();
  await page.keyboard.press('Escape');
  await expect(skills).toBeHidden();

  await page.click('#to-settings');
  await expect(page.locator('#panel-goal')).toContainText('往右走到發光的出口');
  await page.screenshot({ path: info.outputPath('goal.png') });
  await page.keyboard.press('Tab');
  await page.locator('#tab-goal').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#panel-goal')).toBeHidden();
  await expect(page.locator('#hints .open')).toHaveCount(0);
  await page.click('#next-hint');
  await page.click('#next-hint');
  await expect(page.locator('#hints .open')).toHaveCount(2);
  await page.screenshot({ path: info.outputPath('hints.png') });
  await page.click('#to-settings');
  expect(await page.locator('.cm-content').innerText()).toBe(code);

  await page.click('#back');
  await expect(page.locator('#map-name')).toHaveText('01 草原起點');
  await page.click('#map-equip');
  await page.click('#equip-back');
  await page.click('#map-depart');
  expect(await page.locator('.cm-content').innerText()).toBe(code);
  await page.click('#run');
  await expect(page.locator('#message')).toHaveText('完成目標！', { timeout: 20_000 });
  await page.screenshot({ path: info.outputPath('won.png') });

  // 錯誤訊息與輸出同時出現時，都要看得到
  await typeCode(page, 'for n in range(6):\n    print("第", n, "次")\nhero.moveRigth()');
  await page.click('#run');
  await expect(page.locator('#message')).toContainText('第 3 行');
  await expect(page.locator('#output')).toContainText('第 5 次');
  await page.screenshot({ path: info.outputPath('error.png') });
});

test('縮放：常見視窗大小都完整顯示，縮放後編輯器仍可準確點選', async ({ page }, info) => {
  await enterLevel(page, 'level-01');
  await page.click('#tools summary');
  await typeCode(page, 'aaaa\nbbbb\ncccc\n');
  for (const [width, height] of [[1366, 625], [1280, 595], [1920, 945]] as const) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(200);
    const box = (await page.locator('#game').boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.height).toBeLessThanOrEqual(height);
    // 點第 2 行最後面再輸入，文字應接在該行
    const line = (await page.locator('.cm-line').nth(1).boundingBox())!;
    await page.mouse.click(line.x + line.width - 4, line.y + line.height / 2);
    await page.keyboard.type('.');
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('hero.r');
    const popup = page.locator('.cm-tooltip-autocomplete');
    await expect(popup).toBeVisible();
    await page.waitForTimeout(200);
    const typed = (await page.locator('.cm-line').nth(2).boundingBox())!;
    const list = (await popup.boundingBox())!;
    expect(Math.abs(list.y - (typed.y + typed.height)), '候選清單緊接在輸入的那一行下方').toBeLessThan(12);
    await page.screenshot({ path: info.outputPath(`${width}x${height}.png`) });
    await typeCode(page, 'aaaa\nbbbb\ncccc\n');
  }
});

test('重設：播放中按一下，程式碼與關卡都回到最初，Ctrl+Z 可復原程式碼', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 756 });
  await enterLevel(page, 'level-02');
  await page.click('#tools summary');
  const code = page.locator('.cm-content');
  const starter = await code.innerText();
  await typeCode(page, 'hero.moveDown(2)\nhero.waitMoment(6)\n');
  const written = await code.innerText();
  await page.click('#run');
  await expect(page.locator('#health-value'), '播到勇者受傷').not.toHaveText('100', { timeout: 40_000 });
  await page.screenshot({ path: info.outputPath('reset-before.png') });

  await page.click('#reset');
  await expect(page.locator('#health-value')).toHaveText('100');
  await expect(page.locator('#clock')).toHaveText('0.0 秒');
  await expect(page.locator('#seek')).toBeDisabled();
  await expect(page.locator('#pause')).toBeDisabled();
  await expect(page.locator('#message')).toHaveText('');
  expect(await code.innerText()).toBe(starter);
  await page.waitForTimeout(500);
  await expect(page.locator('#clock'), '不會繼續播放').toHaveText('0.0 秒');
  await page.screenshot({ path: info.outputPath('reset-after.png') });

  await page.keyboard.press('ControlOrMeta+z');
  expect(await code.innerText()).toBe(written);
  await page.click('#run'); // 重設後照常執行
  await expect(page.locator('#pause')).toBeEnabled({ timeout: 30_000 });
});
