import { test,expect } from '@playwright/test'
import type {} from '../../src/main'

test('장식은 수문장의 동작과 쓰러지는 몸체를 따라가고, 퇴장 후 함께 사라진다',async({page})=>{
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error'||m.text().includes('장식 로딩 실패'))errors.push(m.text())})
  await page.goto('/?review=1&nolock=1&shader-check&seed=257')
  await page.waitForFunction(()=>window.effectReview?.inspect().warm,undefined,{timeout:85000})
  expect(await page.evaluate(()=>window.__game.getState().graphics.regalia)).toBe(0)
  await page.evaluate(()=>{
    window.__game.start()
    window.__game.unlockAll()
    window.stepReview(0,{})
  })
  await page.waitForFunction(()=>window.bossReview.pose().every(s=>s.model==='armored'))
  const count=()=>page.evaluate(()=>window.__game.getState().graphics.fittings)
  for(const id of [1,2,1]){
    await page.evaluate(id=>{
      const a=window.__game
      a.restart()
      if(!a.selectStage(id,0)||!a.deploy())throw Error('출전 실패 '+id)
      a.setGod(true)
      window.stepReview(2,{})
    },id)
    await page.waitForFunction(id=>window.__game.getState().graphics.regionReady &&
      window.__game.getState().graphics.region===id,id)
    await expect.poll(count).toBe(0)
    if(id!==1)continue
    await page.waitForFunction(id=>window.__game.getState().graphics.regalia===id,id)
    await page.evaluate(()=>{
      window.__game.spawnBoss('breaker')
      const actor=window.propReview.world().boss!
      actor.intro=0
      actor.prev=actor.pos={x:0,z:8}
      window.stepReview(2,{})
    })
    await expect.poll(count).toBe(3)
    await page.evaluate(()=>{window.bossReview.kill();window.stepReview(16,{})})
    await expect.poll(count).toBe(3)
    await page.evaluate(()=>window.stepReview(62,{}))
    await expect.poll(count).toBe(0)
  }
  expect(errors).toEqual([])
})
