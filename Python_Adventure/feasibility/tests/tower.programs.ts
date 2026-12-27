/** 每個字母一個動作。照明後橫移閃箭，或看見弓手瞄準就轉向格擋。 */
export const shield = 'rdddrruTBATBAurrdATBAdrruATBAu';
export const lit = 'rdddrLrlWrAAurrlWrAAdrLrlWrAAu';
export const towerPlans = {
  hero: shield, warrior: shield, archer: lit, thief: lit,
  monk: 'rdddrLrlWrAAAHAurrlWrAAAHAdrLrlWrAAAHAu',
  mage: 'rdddrLrlWrFuuurrlWrFdddrLrlWrFuuu',
};
const commands: Record<string, string> = {
  r: 'moveRight()', l: 'moveLeft()', d: 'moveDown()', u: 'moveUp()',
  A: 'attackEnemy(hero.findNearest())', W: 'waitMoment(0.5)', L: 'castSkill("light")',
  H: 'castSkill("heal")', F: 'castSkill("fireball", hero.findNearest())',
  T: 'lookAt(hero.findNearest())', B: 'shieldBlock()',
};
export const towerCode = (plan: string) => [...plan].map(c => 'hero.' + commands[c]).join('\n');
