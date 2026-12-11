import { test, expect } from '@playwright/test'
import type {} from '../../src/main'

for (const mobile of [false, true]) test((mobile ? '터치' : 'Q') + '로 뒤에 있는 포격 기술자를 보고 사망하면 목표를 지운다', async ({browser,baseURL}) => {
  const context = await browser.newContext({ baseURL, isMobile: mobile, hasTouch: mobile,
    viewport: mobile ? {width:844,height:390} : {width:1440,height:900} })
  try {
    const page = await context.newPage()
    await page.goto('/?review=1&seed=257&nolock=1&gfx=graybox')
    await page.waitForFunction(() => window.effectReview?.inspect().warm)
    await page.evaluate(() => {
      const a = window.__game
      a.start()
      a.deploy()
      a.spawn('gunner')
      const g = window.propReview.world()
      const actor = g.enemies.find(e=>e.kind==='gunner')!
      actor.prev = actor.pos = { x:-8, z:-15 }
      g.progress.miniSpawned(actor, false, g.tick)
      window.stepReview(5,{})
    })
    const panel=page.locator('#objective')
    await expect(panel).toContainText('포격 기술자')
    await expect(panel).toContainText('17m')
    await expect(page.locator('#next-boss')).toContainText('전투 중')
    await expect(page.locator('#trail-mark.edge-guide')).toBeVisible()
    if (mobile) await panel.tap()
    else await page.keyboard.press('q')
    const yaw=await page.evaluate(()=>{
      window.stepReview(13,{})
      return window.__game.getState().cameraYaw
    })
    expect(yaw).toBeCloseTo(Math.atan2(-8,-15), 3)
    await expect(page.locator('#trail-mark.edge-guide')).toHaveCount(0)
    await page.evaluate(()=>{
      const g=window.propReview.world()
      g.kill(g.progress.mini!)
      window.stepReview(1,{})
    })
    await expect(panel).toBeHidden()
    await expect(page.locator('#combat-tally')).toContainText('격파')
  } finally { await context.close() }
})
