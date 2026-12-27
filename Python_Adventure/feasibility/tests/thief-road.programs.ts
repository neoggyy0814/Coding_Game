/** 盜賊之路的參考程式：引擎測試核對行數與路線，畫面測試實際執行。 */
export const ROAD_PROGRAMS: Record<number, string> = {
  1: `hero.moveRight()
for i in range(3):
    while not hero.canCast("disarm"):
        hero.waitMoment(0.5)
    hero.castSkill("disarm")
    hero.moveRight()
hero.moveRight(3)
hero.moveUp()
hero.moveDown(2)`,
  2: `for i in range(3):
    hero.moveRight()
    while not hero.canCast("disarm"):
        hero.waitMoment(0.5)
    hero.castSkill("disarm", hero.findItem())
    hero.moveRight()
    hero.moveDown()
hero.moveRight()`,
  3: `for i in range(2):
    hero.jumpForward()
    enemy = hero.findNearest()
    hero.attackEnemy(enemy)
    hero.attackEnemy(enemy)
    hero.moveRight()
hero.moveRight()
hero.moveUp()
hero.moveDown(2)`,
  4: `for i in range(2):
    hero.useItem("smoke")
    enemy = hero.findNearest()
    hero.attackEnemy(enemy)
hero.moveRight(2)
hero.lookAt("up")
hero.castSkill("disarm")
hero.moveDown()`,
  5: `hero.waitMoment(1.5)
for way in ["up", "right", "right"]:
    hero.lookAt(way)
    hero.jumpForward()
hero.waitMoment(2)
hero.jumpForward()
hero.waitMoment(0.5)
hero.lookAt("down")
hero.jumpForward()
hero.moveRight()
hero.castSkill("disarm", hero.findItem())
hero.waitMoment(1.5)
hero.moveLeft()
hero.lookAt("up")
hero.jumpForward()
hero.waitMoment(1)
for way in ["left", "down", "left", "left"]:
    hero.lookAt(way)
    hero.jumpForward()
hero.moveDown()`,
  6: `hero.jumpForward()
hero.useItem("smoke")
hero.moveDown()
hero.moveRight()
hero.jumpForward()
hero.jumpForward()
hero.moveUp()`,
};
/** 6/6 穿飛翔鞋 */
export const FLYING = `hero.moveRight()
hero.useItem("smoke")
hero.moveDown()
hero.moveRight(3)
hero.jumpPosition(8, 3)
hero.moveUp()`;
