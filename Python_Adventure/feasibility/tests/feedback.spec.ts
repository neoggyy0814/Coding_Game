import { test, expect, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { lit,towerCode,towerPlans } from './tower.programs.ts';
import { openGame, skipTalk, typeCode, enterLevel, withSave, pressEnter } from './helpers.ts';

export const shot = (page: Page, name: string) => page.screenshot({ path:resolve(process.env.SHOTS ?? 'test-results/驗收',name+'.png') });
const saved = (page: Page) => page.evaluate(()=>JSON.parse(localStorage.getItem('python-adventure-save-1.3')!));

export async function party(page: Page, name: string, count: number, rescued: boolean, claimed=false) {
  const screen = page.locator('#ending-screen');
  const line = page.locator('#dialogue p');
  await expect(line).toContainText('比房間還大',{timeout:20000});
  await pressEnter(page);
  if (!claimed) {
    for(let i=1;i<=5;i++){
      await screen.getByText('print("好吃")',{exact:true}).click();
      await page.waitForTimeout(630);
      await shot(page,name+'草莓'+i);
    }
    await screen.getByText('再試一次').click();
  }
  await screen.getByText('break',{exact:true}).click();
  await expect(line).toContainText('變回小史萊姆');
  await expect(screen.locator('.big')).toHaveCount(5);
  await expect(screen.locator('.mini')).toHaveCount(5);
  if(!claimed) await shot(page,name+'縮小前');
  await expect(screen.locator('.flutter')).toHaveCount(rescued?2:1);
  for(let i=0;i<20;i++){
    await expect(line).toBeVisible();
    const text = await line.innerText();
    await page.waitForTimeout(i===0?1100:360);
    if(!claimed) await shot(page,name+'劇情'+String(i).padStart(2,'0')+text.slice(0,5));
    if(text.includes('擦鞋')) for(const mini of await screen.locator('.mini').all()) await expect(mini).toHaveCSS('opacity','1');
    if(text.includes('擦鞋')) for(const big of await screen.locator('.big').all()) await expect(big).toHaveCSS('opacity','0');
    if(text.includes('天空突然')) await expect(screen.locator('.portrait')).toHaveCount(count);
    await pressEnter(page);
    if(text.includes('一步一步')) break;
    await expect(line).not.toHaveText(text,{timeout:10000});
    await expect(page.locator('#dialogue')).not.toHaveClass(/acting/);
    await expect(line).toBeVisible();
  }
  const box=page.locator('#reward-screen');
  await expect(box).toContainText('神秘眼鏡');
  await expect(box).toContainText('魔法手套');
  await expect(box.locator('.card.claimed')).toHaveCount(claimed?2:0);
  await expect(box.locator('.skip')).toBeHidden({timeout:10000});
  await shot(page,name+'過關');
}
test.describe.configure({mode:'parallel'});
for(const hero of ['hero','heroine']) for(const [label,jobs] of Object.entries({
  單人:[] as string[],有僧侶:['monk','mage'],無僧侶:['warrior','archer','thief'],全員:['warrior','archer','thief','monk','mage']
})){
  const name=(hero==='hero'?'男':'女')+label;
  test(name+'結局',async({page},info)=>{
    const cleared=['v1-15a'];
    const rescued=jobs.includes('monk');
    const members=Object.fromEntries(['hero',...jobs].map(job=>[job,{worn:{body:'body_cloth',...(job==='hero'?{main:'sword_wood'}:{})},cleared,codes:{}}]));
    await withSave(page,{hero,version: 12,members,owned:['sword_wood'],gold:321,cleared,events:rescued?['fairy-saved']:[]});
    await openGame(page);
    await party(page,name,jobs.length+1,rescued);
    const before=await saved(page);
    expect(before.gold).toBe(321);
    expect(before.members.hero.worn.main).toBe('sword_wood');
    expect(before.events).toContain('ending-gift');
    expect(before.events).not.toContain('ending-seen');
    for(const id of ['gloves_magic','glasses_mystic']) expect(before.owned.filter((s:string)=>s===id)).toHaveLength(1);
    if(label==='單人'){
      await page.reload();
      await party(page,name+'重看',1,false,true);
      expect(await saved(page)).toEqual(before);
    }
    await page.locator('#reward-screen').getByRole('button',{name:'回到地圖',exact:true}).click();
    await expect(page.locator('#map-screen')).toBeVisible();
    const finished=await saved(page);
    expect(finished.events).toContain('ending-seen');
    if(label==='全員'){
      await openGame(page);
      await page.click('#map-save');
      const [file]=await Promise.all([page.waitForEvent('download'),page.click('#export-save')]);
      await file.saveAs(info.outputPath('party.json'));
      await page.locator('#save-file').setInputFiles(info.outputPath('party.json'));
      await expect(page.locator('#save-status')).toContainText('匯入完成');
      const restored=await saved(page);
      for(const field of ['cleared','owned','gold','events','members']) expect(restored[field]).toEqual(finished[field]);
    }
  });
}

const DONE = ['v1-01', 'v1-02', 'v1-03', 'v1-04', 'v1-05', 'v1-06', 'v1-07', 'v1-08', 'v1-09a', 'v1-10a', 'v1-11a', 'v1-camp', 'v1-12a', 'v1-13a'];
const talk = (page: Page) => page.locator('#dialogue');

test('從暗塔一路到過關後地圖',async({page})=>{
  test.setTimeout(180000);
  const worn = { body: 'body_knight', main: 'sword_wood', off: 'scroll_light', gloves: 'gloves_leather' };
  await withSave(page, {
    version: 12, perfect: [], gifts: [], talks: {}, cleared: DONE, seen: DONE, gold: 100, owned: ['sword_wood', 'sword_knight', 'body_knight', 'staff_wood', 'gloves_leather', 'glasses_near', 'scroll_light', 'amulet_adventurer', 'shoes_normal'],
    events: ['village-arrived', 'village-elder', 'castle-king', 'tower-story'],
    members: { hero: { worn, codes: {}, cleared: DONE }, mage: { worn: { body: 'body_cloth', main: 'staff_wood' }, codes: {}, cleared: [] } },
  });
  await openGame(page);
  await page.waitForTimeout(500);
    await expect(page.locator('.map-node', { hasText: '停不下來的魔像' })).toBeHidden();
  await page.locator('.map-node', { hasText: '停電的魔法塔' }).evaluate((el: HTMLElement) => el.click());
  await expect(page.locator('#level-screen')).toBeVisible({ timeout: 20_000 });
  await expect(talk(page)).toContainText('魔力都被草莓吸走了', { timeout: 20_000 });
  await page.waitForTimeout(500);
    await skipTalk(page);
  await shot(page,'暗塔開場');
  const samples=await page.locator('#stage').evaluate((canvas:HTMLCanvasElement)=>{
    const ctx=canvas.getContext('2d')!;
    return [[4,1],[6,4],[8,1],[8,4]].map(([x,y])=>Array.from(ctx.getImageData(x!*128+64,y!*128+64,1,1).data));
  });
  for(const pixel of samples) expect(pixel).toEqual([0,0,0,255]);
  await expect(page.locator('#run')).toBeEnabled({ timeout: 60_000 });
  await typeCode(page, towerCode(lit));
  await page.click('#run');
  await page.waitForTimeout(3900);
  await shot(page,'暗塔照明');
    await expect(talk(page)).toContainText('一枚力量戒指', { timeout: 60_000 });
  await skipTalk(page);
  await expect(page.locator('#reward-screen')).toContainText('力量戒指');
  await expect(page.locator('#reward-screen').getByRole('button', { name: '下一關' })).toBeVisible();

  await page.locator('#reward-screen').getByRole('button',{name:'下一關'}).click();
  await skipTalk(page);
  await expect(page.locator('#run')).toBeEnabled();
  await typeCode(page,'while True:\n    enemy = hero.findNearest()\n    if enemy.preparing:\n        hero.moveLeft()\n    else:\n        hero.attackEnemy(enemy)');
  await page.click('#run');
  await expect(talk(page)).toContainText('不要、讓',{timeout:40000});
  await skipTalk(page);
  await page.locator('#reward-screen').getByRole('button',{name:'前往塔頂'}).click();
  await party(page,'連續',2,false);
  await page.locator('#reward-screen').getByRole('button',{name:'回到地圖'}).click();
  await expect(page.locator('#map-screen')).toBeVisible();
  await shot(page,'連續回地圖');
});

for(const [id,label] of Object.entries({'v1-13a':'13A 寫錯的咒語','v1-10b':'10B 荊棘迷宮','v1-thief-5':'盜賊之路 5/6 會走路的石台','v1-14a':'14A 停電的魔法塔'})) test('驗收 '+id,async({page})=>{
  await openGame(page);
  await page.click('#tools summary');
  await page.selectOption('#jump-to',{label});
  await page.click('#jump-go');
  await expect(page.locator('#level-screen')).toBeVisible({timeout:20000});
  await page.waitForTimeout(800);
  if(await talk(page).isVisible()) await skipTalk(page);
  await expect(page.locator('#run')).toBeEnabled({timeout:45000});
  const tip=page.locator('.chest-tip');
  if(id==='v1-13a'||id==='v1-10b'){
    await tip.first().hover();
    await expect(tip.first()).toHaveAccessibleName('要用鑰匙打開，不開也能過關');
    await shot(page,id+'寶箱');
    await tip.first().focus();
    await expect(tip.first()).toBeFocused();
  }else await expect(tip).toHaveCount(0);
  if(id==='v1-14a'){
    await typeCode(page,'hero.moveRight()\nhero.moveDown(3)\nhero.moveRight(2)\nhero.waitMoment(5)');
    await page.click('#run');
    await expect(page.locator('#seek')).toBeEnabled();
    for(let i=0;i<30;i++){
      await page.waitForTimeout(100);
      await shot(page,'暗塔飛箭'+String(i).padStart(2,'0'));
    }
  }
});
test('測試場迷霧',async({page})=>{
  await enterLevel(page,'test-07');
  await shot(page,'測試場迷霧');
});

const mains = {hero:'sword_wood',warrior:'sword_wood',archer:'bow_short',thief:'dagger',monk:'staff_wood',mage:'staff_wood'};
for (const [job,plan] of Object.entries(towerPlans)) test('暗塔實跑 '+job,async({page})=>{
  const main=mains[job as keyof typeof mains];
  const off=plan.includes('B')?'shield_wood':'scroll_light';
  const worn={main,body:'body_cloth',off,gloves:'gloves_leather'};
  await withSave(page,{version: 12,job,cleared:DONE,seen:DONE,owned:[main,off,'gloves_leather','sword_wood','staff_wood','glasses_near','amulet_adventurer'],
    events:['village-arrived','village-elder','castle-king','tower-story'],
    members:{hero:{worn:{main:'sword_wood'},cleared:DONE},mage:{worn:{main:'staff_wood'},cleared:[]},[job]:{worn,cleared:DONE}}});
  await openGame(page);
  await page.locator('.map-node',{hasText:'停電的魔法塔'}).evaluate((e:HTMLElement)=>e.click());
  await skipTalk(page);
  await expect(page.locator('#run')).toBeEnabled({timeout:30000});
  await typeCode(page,towerCode(plan));
  await page.click('#run');
  await expect(talk(page)).toContainText('力量戒指',{timeout:40000});
  await expect(page.locator('#health-value')).toHaveText(String(({hero:100,warrior:125,archer:85,thief:95,monk:75,mage:65})[job as keyof typeof mains]));
  await shot(page,'暗塔過關'+job);
});
