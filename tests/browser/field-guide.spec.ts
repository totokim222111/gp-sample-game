import { expect, test } from '@playwright/test'
import type {} from '../../src/main'

test('정예와 고유 효과 도감은 선택한 전장의 드롭 레벨과 조작법을 보여 준다', async ({ page }) => {
  await page.goto('/?seed=257&gfx=graybox&review=1&nolock=1')
  await page.waitForFunction(()=>window.effectReview?.inspect().warm)
  await page.evaluate(() => {
    const a=window.__game
    a.start()
    a.unlockAll()
    a.selectStage(1,7)
  })
  await page.locator('[data-act="panel/guide"]').click()
  const guide=page.locator('#pane-guide')
  await expect(guide.locator('li')).toHaveCount(5)
  await expect(guide).toContainText('포대부터')
  await guide.getByRole('button',{name:'정예 변이'}).click()
  await expect(guide.locator('li')).toHaveCount(6)
  await guide.getByRole('button',{name:'장비 효과'}).click()
  await expect(guide.locator('li')).toHaveCount(12)
  await expect(guide).toContainText('Lv.17')
  await expect(guide).toContainText('공격속도 +12.5%')
  await page.getByRole('button',{name:'출전',exact:true}).click()
  await expect(page.locator('#gate-track')).toBeVisible()
  await page.evaluate(() => {
    window.stepReview(1,{})
    const g=window.propReview.world()
    const e=g.enemies.find(e=>!e.elite && e.kind==='grunt')!
    e.pos=e.prev={x:0,z:4}
    g.mutations.add(e,'mend')
    window.stepReview(2,{})
  })
  await expect(page.locator('#elite-tags')).toContainText('재생')
})
