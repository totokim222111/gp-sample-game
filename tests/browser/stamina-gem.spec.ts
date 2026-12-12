import { test,expect } from '@playwright/test'
import type {} from '../../src/main'

test('대검은 스태미나를 우선 사용하고 고갈된 동안만 주황색 체력 비용을 표시한다',async({page})=>{
  await page.goto('/?gfx=graybox&review=1&seed=817&nolock=1')
  await page.waitForFunction(()=>window.effectReview?.inspect().warm)
  await page.locator('[data-act="outfit/gem"]').click()
  await page.locator('[data-act="start"]').click()
  await page.locator('[data-act="deploy"]').click()
  await page.evaluate(()=>{
    const g=window.propReview.world(),p=g.player
    g.enemies.length=0
    p.stamina=8
    p.lastSpend=p.tick
    window.stepReview(2,{pressed:['roll']})
  })
  await expect(page.locator('#resource-name')).toHaveText('스태미나')
  await expect(page.locator('#stText')).toHaveText('0 / 100')
  await expect(page.locator('#oath-feedback')).toHaveText('체력 −10')
  await expect(page.locator('#hpText')).toHaveText('990 / 1000')
  await page.evaluate(()=>{
    window.stepReview(12,{pressed:['heavy']})
    window.reviewEncounter('target')
    window.stepReview(26,{})
  })
  // The rising cut lands once, returning 28 HP before the 15 HP second smash.
  expect(await page.evaluate(()=>window.__game.getState().player)).toMatchObject({hp:978,reclaimable:22,stamina:0,state:'heavy2'})
  await expect(page.locator('#stText')).toHaveText('0 / 100')
  await expect(page.locator('#fury-time')).toBeHidden()
  await page.evaluate(()=>window.stepReview(150,{}))
  expect(await page.evaluate(()=>window.__game.getState().player.stamina)).toBeGreaterThan(0)
})
