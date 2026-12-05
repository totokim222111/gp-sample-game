import { test,expect } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import type { BossId } from '../../src/data/bosses'
import type {} from '../../src/main'

const pairs:BossId[][]=[['breaker'],['stalker'],['behemoth'],['breaker','stalker'],['stalker','behemoth'],['behemoth','breaker']]
for(const roster of pairs)test('보스 1080p · '+roster.join(' + ')+' · 일반몹 140',async({playwright},info)=>{
  const browser=await playwright.chromium.launch({...info.project.use.launchOptions,args:['--disable-frame-rate-limit']})
  try{
    const page=await browser.newPage({viewport:{width:1920,height:1080},baseURL:info.project.use.baseURL})
    const errors:string[]=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
    await page.addInitScript(()=>localStorage.setItem('courtyard.graphics.v1',JSON.stringify({quality:'medium',auto:false})))
    await page.goto('/?review=1&seed=44&nolock=1')
    await page.getByRole('button',{name:'클릭해서 시작'}).click()
    await page.waitForFunction(()=>window.bossReview.pose().every(b=>b.model==='armored')&&window.__game.getState().graphics.army==='levy')
    await page.evaluate(roster=>{
      const g=window.__game
      g.unlockAll();g.selectStage(1,roster.length===2?15:0);g.setGod(true)
      g.setTuning('director.initial',0);g.setTuning('director.spawnRate',0);g.deploy()
      for(const id of roster)g.spawnBoss(id)
      // Remove the optional elite escort to isolate the specified ordinary population.
      const crowd=window.armyReview.actors();crowd.splice(0)
      for(const k of ['grunt','shield','charger','berserker','pike','drummer','net','oil','thrower'] as const){
        g.setTuning('enemies.'+k+'.stats.hp',30000)
        g.spawn(k,k==='drummer'?2:['net','oil','thrower'].includes(k)?1:16)
      }
      g.spawn('grunt',140-crowd.length)
      crowd.forEach((e,i)=>{
        const a=(i*.618034%1-.5)*1.5,d=5+(i%17)*.66
        e.pos={x:Math.sin(a)*d,z:Math.cos(a)*d};e.prev={...e.pos};e.yaw=a+Math.PI;e.formation=undefined
      })
      window.armyReview.look([0,10,-17],[0,1,4],61)
    },roster)
    await page.waitForFunction(()=>window.__game.getState().timeSec>=4)
    const sample=await page.evaluate(async count=>{
      const canvas=document.querySelector('canvas')!,gl=canvas.getContext('webgl2')!
      const pixel=new Uint8Array(4),durations:number[]=[]
      let visible=0,draws=0
      let last=performance.now(),begin=last
      do{
        await new Promise(requestAnimationFrame)
        gl.finish();gl.readPixels(canvas.width>>1,canvas.height>>1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
        const now=performance.now();durations.push(now-last);last=now
        const s=window.__game.getState()
        if(s.bosses.length!==count || s.enemies.total!==140 || s.graphics.quality!=='medium')throw Error('Benchmark population or quality changed')
        visible=Math.max(visible,s.graphics.armyVisible);draws=Math.max(draws,s.graphics.draws)
      }while(last-begin<10000)
      durations.sort((a,b)=>a-b)
      const ext=gl.getExtension('WEBGL_debug_renderer_info')
      return {p95:durations[Math.ceil(.95*durations.length)-1],frames:durations.length,peakCrowdVisible:visible,peakDraws:draws,
        viewport:[canvas.width,canvas.height],quality:'medium',ordinary:140,renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)}
    },roster.length)
    writeFileSync('art/previews/g5a/perf-'+roster.join('-')+'.json',JSON.stringify({...sample,roster,ascension:roster.length===2?15:0,chrome:browser.version()},null,2))
    expect(sample.viewport).toEqual([1920,1080]);expect(sample.peakCrowdVisible).toBeGreaterThan(0)
    expect(sample.p95).toBeLessThanOrEqual(8);expect(errors).toEqual([])
  }finally{await browser.close()}
})
