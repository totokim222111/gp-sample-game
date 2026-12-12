import { test,expect } from '@playwright/test'
import type {} from '../../src/main'

test('전장마다 실제 랜드마크와 부대를 교체하고 요새로 돌아와도 추가 다운로드가 이어지지 않는다',async({page})=>{
  test.setTimeout(160000)
  const errors:string[]=[],files=new Set<string>()
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  page.on('pageerror',e=>errors.push(e.message))
  page.on('response',r=>{
    const path=new URL(r.url()).pathname
    if(r.ok()&&path.includes('/assets/campaign/'))files.add(path.split('/').pop()!)
  })
  await page.goto('/?review=1&nolock=1&shader-check&seed=249')
  await page.waitForFunction(()=>window.effectReview?.inspect().warm,undefined,{timeout:85000})
  expect([...files].filter(f=>f.startsWith('highmark'))).toHaveLength(0)
  await page.evaluate(()=>{window.__game.start();window.__game.unlockAll()})
  let count=0
  for(const id of [2,3,4,1]){
    await page.evaluate(id=>{
      const a=window.__game
      a.restart()
      if(!a.selectStage(id,0)||!a.deploy())throw Error('출전 실패 '+id)
      a.setGod(true)
      window.stepReview(22,{})
    },id)
    await page.waitForFunction(id=>{
      const g=window.__game.getState().graphics
      return g.region===id&&g.regionReady&&g.faction===id
    },id,{timeout:24000})
    await expect(page.locator('#art-loading')).toBeHidden()
    const g=await page.evaluate(async()=>{
      await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame)
      return {info:window.effectReview.inspect(),graphics:window.__game.getState().graphics}
    })
    expect(g.graphics.mode).toBe('fortress')
    expect(g.info.triangles).toBeGreaterThan(100000)
    expect(files).toContain('horizon'+id+'.webp')
    expect(files).toContain('vest'+id+'.glb')
    await expect.poll(()=>files.has('ward'+id+'.glb')).toBe(true)
    if(id>1){
      expect(files).toContain('highmark'+id+'.glb')
      expect(files).toContain('floor'+id+'.webp')
      expect(files).toContain('grain'+id+'.webp')
      if(id===2)count=g.info.textures
      else expect(g.info.textures).toBeLessThan(count+8)
    }
    expect(errors).toEqual([])
  }
})
