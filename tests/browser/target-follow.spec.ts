import { expect, test } from '@playwright/test'
import type {} from '../../src/main'

test('시점 고정은 이동하는 중보와 방향을 맞추고 재입력과 처치로 해제한다',async({page})=>{
  await page.goto('/?nolock=1&review=1&seed=817&gfx=graybox')
  await page.waitForFunction(()=>window.effectReview?.inspect().warm)
  await page.evaluate(()=>{
    const a=window.__game
    a.start();a.deploy();a.setGod(true);a.spawn('gunner')
    const g=window.propReview.world()
    const e=g.enemies.find(e=>e.kind==='gunner')!
    e.prev=e.pos={x:4,z:9}
    g.progress.miniSpawned(e,false,g.tick)
    window.stepReview(3,{})
  })
  const mark=page.locator('#focus-ring')
  await page.keyboard.press('q')
  const first=await page.evaluate(()=>{
    window.stepReview(13,{})
    return window.__game.getState()
  })
  expect(first.lockId).not.toBeNull()
  await expect(mark).toBeVisible()
  const next=await page.evaluate(()=>{
    const g=window.propReview.world(),target=g.progress.mini!
    target.prev=target.pos={x:-7,z:6}
    window.stepReview(36,{})
    return {state:window.__game.getState(),heading:Math.atan2(target.pos.x-g.player.pos.x,target.pos.z-g.player.pos.z)}
  })
  expect(next.state.cameraYaw).toBeCloseTo(next.heading,2)
  await page.keyboard.press('q')
  await page.evaluate(()=>window.stepReview(2,{}))
  await expect(mark).toBeHidden()
  await page.keyboard.press('q')
  await page.evaluate(()=>{
    window.stepReview(14,{})
    const g=window.propReview.world()
    g.kill(g.progress.mini!)
    window.stepReview(2,{})
  })
  await expect(mark).toBeHidden()
  expect(await page.evaluate(()=>window.__game.getState().lockId)).toBeNull()
})
test('터치 보스 체력 막대는 전투 중 반복 탭으로 조준과 해제를 전환한다',async({browser,baseURL})=>{
  const c=await browser.newContext({baseURL,hasTouch:true,isMobile:true,viewport:{width:844,height:390}})
  try{
    const page=await c.newPage()
    await page.goto('/?nolock=1&review=1&seed=117&gfx=graybox')
    await page.waitForFunction(()=>window.effectReview?.inspect().warm)
    await page.evaluate(()=>{
      const a=window.__game
      a.start();a.deploy();a.setGod(true)
      const g=window.propReview.world()
      g.spawnBoss('breaker')
      g.boss!.intro=0
      window.stepReview(3,{})
    })
    const button=page.locator('#bossbar .focus-plate').first()
    await button.tap()
    await page.evaluate(()=>window.stepReview(15,{}))
    await expect(button).toHaveAttribute('aria-pressed','true')
    await button.tap()
    await page.evaluate(()=>window.stepReview(1,{}))
    await expect(button).toHaveAttribute('aria-pressed','false')
  } finally {await c.close()}
})
