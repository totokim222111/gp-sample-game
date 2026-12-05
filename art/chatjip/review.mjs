import { chromium } from '@playwright/test'
import { createServer } from 'vite'
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import sharp from 'sharp'

const out = 'art/previews/h2'
const work = 'art/out/h2'
mkdirSync(out,{recursive:true})
const folder = process.env.CHATJIP_SOURCE??'../ai_sheet_3d_fable'
const source = folder+'/dist/chatjip/chatjip_pbr.glb'
const manifest = JSON.parse(readFileSync(folder+'/dist/chatjip/manifest.json','utf8'))
const hidden = Object.entries(manifest.mask_pieces).filter(([,part])=>part.hidden_by_any
  .some(id=>manifest.parts.some(p=>p.id===id&&p.default_worn))).map(([name])=>name)
const require = createRequire(import.meta.url)
const qa = '../tools/visual-qa-loop'
if(process.platform==='win32') require('../tools/isolate-chromium.cjs')
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const server = await createServer({server:{host:'127.0.0.1',port:0,strictPort:true,hmr:false,
  watch:{ignored:['**/art/out/**','**/art/previews/**','**/art/trellis/**']}},logLevel:'warn',
  plugins:[{name:'chatjip-turnaround',configureServer(vite) {
    vite.middlewares.use('/__h2_original.glb',(_request,response)=>{
      response.setHeader('Content-Type','model/gltf-binary')
      createReadStream(source).pipe(response)
    })
    vite.middlewares.use('/__h2_hidden.json',(_request,response)=>{
      response.setHeader('Content-Type','application/json')
      response.end(JSON.stringify(hidden))
    })
  }}]})
let browser
const errors = []
const screen = {width:1920,height:1080}
const args = process.argv.slice(2)
const url = path=>new URL(path,server.resolvedUrls.local[0]).href
const heading = async(figures)=>{
  const w=1920,h=1080,bar=44
  const data=[]
  for(const [i,id] of figures.entries()){
    const left=(i%2)*w,top=Math.floor(i/2)*(h+bar)
    data.push({input:`${work}/${id[0]}.png`,left,top:top+bar})
    data.push({input:Buffer.from(`<svg width="${w}" height="${bar}"><rect width="100%" height="100%" fill="#131a20"/><text x="22" y="30" fill="#f3f5f4" font-family="Segoe UI, Malgun Gothic, sans-serif" font-size="23">${id[1]}</text></svg>`),left,top})
  }
  await sharp({create:{width:2*w,height:4*(h+bar),channels:3,background:'#131a20'}})
    .composite(data).png().toFile(out+'/actions.png')
}
try {
  await server.listen()
  if(!args.includes('--game-only')) {
    const proc=spawn(process.execPath,[qa+'/capture.mjs','--url',url('/art/chatjip/turnaround.html'),
      '--out',out+'/turnaround.png','--width','2304','--height','624','--dpr','1','--settle','100',
      '--wait-for','window.turnaroundReady === true'],{stdio:'inherit'})
    const code=await new Promise((resolve,reject)=>{proc.once('exit',resolve);proc.once('error',reject)})
    if(code!==0) throw Error('Turnaround capture exited '+code)
  }
  if(!args.includes('--turnaround-only')){
    browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE??
      (existsSync(chrome)?chrome:undefined)})
    const moves = (await server.ssrLoadModule('/src/data/tuning.ts')).tuning.moves
    const context = await browser.newContext({viewport:screen, deviceScaleFactor:1})
    await context.addInitScript(()=>localStorage.setItem('courtyard.graphics.v1',JSON.stringify({quality:'medium',auto:false})))
    const page=await context.newPage()
    const captureErrors=page=>{
      page.on('console',m=>{if(m.type()==='error') errors.push(m.text())})
      page.on('pageerror',e=>errors.push(e.message))
    }
    captureErrors(page)
    const open=async(page,mobile=false)=>{
      await page.goto(url('/?review=1&nolock=1&seed=817'))
      await page.waitForFunction(()=>window.__game?.getState().graphics.hero==='lancer')
      const start=page.locator('button[data-act="start"]')
      if(mobile) await start.tap()
      else await start.click()
    }
    const step=(ticks,input={})=>page.evaluate(([n,cmd])=>window.stepReview(n,cmd),[ticks,input])
    const press=(button,ticks,held=false)=>step(ticks,{pressed:[button],held})
    const lights=async n=>{for(let i=1;i<=n;i++) await press('light',moves['light'+i].link+3)}
    const poseNames={}
    const figures=[]
    const paint=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
    const reset=target=>target.evaluate(()=>{
      const api=window.__game
      window.stepReview(0)
      api.restart();api.unlockAll();api.selectStage(1,0);api.setLevel(20);api.setGod(true)
      api.setTuning('director.initial',0);api.setTuning('director.spawnRate',0);api.setTuning('player.crit',0);api.setTuning('visuals.blur',0)
      api.deploy()
      const game=window.propReview.world()
      game.enemies.length=0
      game.player.pos=game.player.prev={x:-5,z:1};game.player.yaw=game.player.prevYaw=0
      window.stepReview(9,{})
    })
    const shoot=async(id,label,clip,angle,distance=3.8,height=1.8,target=1)=>{
      await page.evaluate(([a,d,h,t])=>window.frameLancerReview(a,d,h,t),[angle,distance,height,target])
      await paint(page)
      const state=await page.evaluate(()=>window.__game.getState().graphics)
      if(state.motion!==clip) throw Error(`${id} requires ${clip}, observed ${state.motion} at ${state.motionTick}`)
      const stamp = `${clip} ${state.motionTick.toFixed(0)}t`
      console.log(id,stamp)
      poseNames[id]=stamp
      await page.screenshot({path:`${work}/${id}.png`})
      figures.push([id,`${label} · ${stamp}`])
    }
    await open(page)
    await reset(page);await shoot('idle','대기','idle',-.17,3.5,1.73)
    await reset(page);await lights(1);await press('light',18)
    await shoot('light2','평타 2타','light2',.66)
    await reset(page);await lights(3);await press('light',19)
    await shoot('light4','평타 4타','light4',-.56)
    await reset(page);await lights(2);await press('heavy',27,true)
    await shoot('heavy2','강 2 회전','heavy2',.58,4.1)
    await reset(page);await lights(3);await press('light',23);await press('heavy',32,true)
    await shoot('heavy4','강 4 선풍','heavy4',-.52,4.1)
    await reset(page);await page.evaluate(()=>{window.__game.setTuning('player.crit',1);window.reviewEncounter('target')})
    await press('heavy',moves.heavy1.wind+7,true);await press('heavy',17,true)
    await shoot('fury','퓨리','fury',1.18,4.15)
    await reset(page);await press('roll',19)
    await shoot('roll','구르기','roll',.53,3.65,1.70,.64)
    await reset(page);await page.evaluate(()=>window.reviewEncounter('strong'));await step(19)
    await shoot('down','넘어짐','down',1.62,3.45,1.57,.62)
    await heading(figures)
    await context.close()
    const mobile=await browser.newContext({viewport:{width:844,height:390},deviceScaleFactor:1,isMobile:true,hasTouch:true})
    const view=await mobile.newPage()
    captureErrors(view)
    await open(view,true)
    await reset(view)
    await view.locator('#touch-controls').waitFor({state:'visible'})
    await paint(view)
    await view.screenshot({path:out+'/mobile.png'})
    await mobile.close()
    writeFileSync(work+'/captures.json',JSON.stringify({poses:poseNames,mobile:'844x390 mobile viewport',errors},null,2))
    if(errors.length) throw Error(errors.join('\n'))
  }
} finally {
  await browser?.close()
  await server.close()
}
