import { chromium } from '@playwright/test'
import { build, preview } from 'vite'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// Serve an isolated production build without watching Blender or browser profile files.
const config = {build:{outDir:'art/out/preview-dist'},logLevel:'warn'}
const cameras=JSON.parse(readFileSync(new URL('./review-cameras.json',import.meta.url)))
const temp = resolve('art/out/temp')
Object.assign(process.env,{TEMP:temp,TMP:temp,TMPDIR:temp})
await build(config)
const server = await preview({...config,preview:{host:'127.0.0.1',port:0,strictPort:true,open:false}})
let browser
try {
  const url=server.resolvedUrls.local[0]
  const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe'
  browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? (existsSync(chrome)?chrome:undefined),
    args:['--disable-frame-rate-limit']})
  const page=await browser.newPage({viewport:{width:1920,height:1080},deviceScaleFactor:1})
  await page.addInitScript(() => {
    const quality = new URLSearchParams(location.search).get('reviewQuality')
    if (quality) localStorage.setItem('courtyard.graphics.v1',JSON.stringify({quality,auto:false}))
  })
  const errors=[]
  page.on('console',m=>{if(m.type()==='error') {errors.push(m.text());console.error(m.text())}})
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
  for (const [name,quality,key,distance,yaw,gray] of [
    ['gate-approach','high','w',27,0,false],['west-wall','high','a',25,.85,false],
    ['eastern-gallery','high','d',25.72,-1.1,false],['rear-court','high','s',19,.23,false],
    ['long-western-shadow','high','s',15,-1.49,false],
    ['low-courtyard','low','w',9,-.22,false],['graybox-comparison','high','w',27,0,true],
  ]) {
    await page.goto(url+'?review=1&nolock=1&seed=817&reviewQuality='+quality+(gray?'&gfx=graybox':''))
    await page.waitForFunction(()=>window.__game && window.__game.getState().graphics.mode!=='loading')
    const mode=await page.evaluate(()=>window.__game.getState().graphics.mode)
    if(mode !== (gray?'graybox':'fortress')) throw Error('Unexpected graphics mode '+mode)
    await page.getByRole('button',{name:'클릭해서 시작'}).click()
    await page.evaluate(()=>{
      const g=window.__game;g.setGod(true);g.setTuning('director.spawnRate',0);g.setTuning('director.initial',0);g.deploy()
    })
    await page.keyboard.down(key)
    await page.waitForFunction(d=>{const p=window.__game.getState().player.pos;return Math.hypot(p.x,p.z)>=d},distance)
    await page.keyboard.up(key)
    const pan = {button:name==='eastern-gallery' || name==='long-western-shadow' ? 'middle' : 'left'}
    await page.mouse.move(800,430);await page.mouse.down(pan)
    await page.mouse.move(800-yaw/.005,365,{steps:5});await page.mouse.up(pan)
    if(cameras[name]) await page.evaluate(pose=>window.setReviewCamera(pose),cameras[name])
    if(name==='long-western-shadow') {
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
      await page.screenshot({path:'art/previews/g1b/game-'+name+'.png'})
      continue
    }
    await page.evaluate(()=>{
      const g=window.__game
      for(const [kind,n] of [['grunt',9],['pike',3],['shield',3],['charger',3],['oil',2],['net',2],['drummer',1]]) g.spawn(kind,n)
      g.setTimeScale(2)
    })
    await page.waitForFunction(()=>{
      const v=window.inspectCombatView()
      if(v.visible<5 || !v.marks || !v.winding) return false
      window.__game.setTimeScale(.07)
      return true
    },undefined,{timeout:40000,polling:'raf'})
    if (name === 'eastern-gallery') {
      // Use a standing smash so the warm impact and Fury prompt stay in the
      // original close-up. The historical camera is just in front of a pillar.
      await page.evaluate(() => {
        window.__game.setTuning('player.crit',1)
        window.__game.setTimeScale(1)
      })
      let captured=false
      for(let attempt=0; attempt<5 && !captured; attempt++) {
        const delta=await page.waitForFunction(()=>{
          const g=window.__game, v=window.inspectCombatView(),s=g.getState()
          if (v.nearest>2.85 || s.player.state!=='idle' || !v.marks || !v.visible) return false
          g.setTimeScale(.05)
          const angle=v.heading-s.cameraYaw
          return {yaw:Math.atan2(Math.sin(angle),Math.cos(angle))}
        },undefined,{timeout:30000,polling:'raf'})
        const {yaw:turn}=await delta.jsonValue()
        await page.mouse.move(960,530);await page.mouse.down({button:'middle'})
        await page.mouse.move(960-turn/.005,530,{steps:3});await page.mouse.up({button:'middle'})
        await page.mouse.click(960,530,{button:'right'})
        await page.evaluate(()=>window.__game.setTimeScale(.75))
        captured=await page.waitForFunction(() => {
          const v=window.inspectCombatView()
          if (!window.__game.getState().player.furyWindowOpen || !document.querySelector('.damage.crit')
            || v.visible<3 || !v.marks) return false
          window.__game.setTimeScale(.05)
          return true
        },undefined,{timeout:2200,polling:'raf'}).then(()=>true,()=>false)
        if(!captured) await page.evaluate(()=>window.__game.setTimeScale(1))
      }
      if(!captured) throw Error('Unable to frame the critical hit at the eastern gallery')
    } else await page.mouse.click(800,365,{button:'right'})
    console.log(name,await page.evaluate(()=>{const s=window.__game.getState();return [s.player.pos,s.graphics]}))
    await page.screenshot({path:'art/previews/g1b/game-'+name+'.png'})
  }
  if(errors.length) throw Error(errors[0])
} finally {
  await browser?.close()
  await server.close()
}
