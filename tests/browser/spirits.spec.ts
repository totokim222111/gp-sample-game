import { expect, test } from '@playwright/test'
import type {} from '../../src/main'

test('전장을 바꿀 때 정령의 모습과 판정이 같이 바뀐다. 풍뎅이는 추적을 지원한다', async ({page},info)=>{
  test.setTimeout(100000)
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.goto('/?review=1&nolock=1&seed=257&shader-check')
  await page.waitForFunction(()=>window.effectReview?.inspect().warm)
  await page.evaluate(()=>{window.__game.start();window.__game.unlockAll();window.stepReview(0,{})})
  await page.locator('[data-act="panel/guide"]').click()
  await page.locator('[data-act="page/beasts"]').click()
  await expect(page.locator('#pane-guide li')).toHaveCount(4)
  await page.screenshot({path:info.outputPath('도감.png')})
  for(const id of [2,3,4,1]){
    await page.evaluate(id=>{
      const a=window.__game
      a.restart()
      if(!a.selectStage(id,0)||!a.deploy())throw Error('지역 전환')
      a.setGod(true)
    },id)
    await page.waitForFunction(id=>{const f=window.__game.getState().graphics;return f.regionReady&&f.spirit===id},id)
    const spirit=await page.evaluate(id=>{
      const g=window.propReview.world()
      if(id===1){g.spawnBoss();g.kill(g.boss!)}
      window.stepReview(14,{})
      const e=g.enemies.find(e=>e.spirit===id)!
      if(id!==1){
        g.enemies=[e]
        e.pos=e.prev={x:0,z:id===4?2.1:5.8}
        e.attackNotBefore=0
        e.cool=0
        g.player.pos={x:0,z:0}
        window.stepReview(id===3?40:29,{})
      }
      return e.state
    },id)
    await page.waitForFunction(()=>window.__game.getState().graphics.beasts>0)
    if(id===1){
      await expect(page.locator('#objective')).toContainText('금빛 풍뎅이')
      await page.locator('#objective').click()
      await page.evaluate(()=>window.stepReview(12,{}))
      await expect(page.locator('#objective')).toHaveAttribute('aria-pressed','true')
    }else{
      expect(spirit).toBe('wind')
      await page.waitForFunction(()=>!!window.effectReview.inspect().warnings)
    }
    await page.screenshot({path:info.outputPath('정령'+id+'.png')})
  }
  expect(errors).toEqual([])
})
