import { expect,test } from '@playwright/test'
import type {} from '../../src/main'
import {bossName,surge} from '../../src/data/realms'

test('각 지역 보스의 이름과 시전 예고, 분출, 차단 안내를 표시한다',async({page},info)=>{
  test.setTimeout(210000)
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.goto('/?review=1&shader-check&nolock=1&seed=29')
  await page.waitForFunction(()=>window.effectReview?.inspect().warm)
  await page.evaluate(()=>{window.__game.start();window.__game.unlockAll();window.stepReview(0,{})})
  for(const id of [2,3,4] as const){
    await page.evaluate(id=>{
      const a=window.__game
      a.restart()
      if(!a.selectStage(id,0)||!a.deploy())throw Error('전장 전환 실패')
      a.setGod(true)
    },id)
    await page.waitForFunction(()=>window.__game.getState().graphics.regionReady)
    const wait=await page.evaluate(()=>{
      const g=window.propReview.world()
      g.player.pos={x:0,z:0}
      g.spawnBoss('breaker')
      const b=g.boss!
      b.pos=b.prev={x:0,z:7}
      b.intro=0
      if(!g.regions.cast(b))throw Error('시전 실패')
      window.stepReview(47,{})
      return Math.ceil(g.regions.marks[0].due-g.tick)+8
    })
    await expect(page.locator('#bossName')).toHaveText(bossName(id,'breaker'))
    await expect(page.locator('#bossState')).toContainText(surge[id].warning)
    await page.waitForFunction(()=>!!window.effectReview.inspect().warnings)
    await page.screenshot({path:info.outputPath('예고'+id+'.png')})
    expect(await page.evaluate(n=>{
      window.stepReview(n,{})
      return window.propReview.world().regions.after.length
    },wait)).toBeGreaterThan(0)
    await page.screenshot({path:info.outputPath('분출'+id+'.png')})
    await page.evaluate(()=>{
      const g=window.propReview.world()
      g.regions.hit(g.boss!,80)
      window.stepReview(1,{})
    })
    await expect(page.locator('#combat-tally')).toContainText('시전 차단')
    expect(await page.evaluate(()=>window.propReview.world().regions.marks)).toHaveLength(0)
  }
  expect(errors).toEqual([])
})
