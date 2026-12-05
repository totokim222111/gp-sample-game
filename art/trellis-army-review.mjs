import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from '@playwright/test'
import { createServer } from 'vite'

const work='art/out/t2a', preview='art/previews/t2a'
mkdirSync(work+'/views',{recursive:true})
mkdirSync(preview,{recursive:true})
const temp=resolve(work,'temp')
mkdirSync(temp,{recursive:true})
Object.assign(process.env,{TEMP:temp,TMP:temp,TMPDIR:temp})
const server=await createServer({server:{host:'127.0.0.1',port:0,strictPort:true,hmr:false,
  watch:{ignored:['**/art/out/**','**/art/previews/**','**/art/trellis/**']}},logLevel:'warn'})
const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe'
const atlas=JSON.parse(readFileSync(work+'/atlas.json'))
const classic=JSON.parse(readFileSync('art/previews/g4b/model.json'))
const only=process.argv[2]
let browser
try {
  await server.listen()
  browser=await chromium.launch({
    executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? (existsSync(chrome)?chrome:undefined),
    args:['--disable-frame-rate-limit'],
  })
  const page=await browser.newPage({baseURL:server.resolvedUrls.local[0],viewport:{width:1920,height:1080},deviceScaleFactor:1})
  await page.addInitScript(()=>localStorage.setItem('courtyard.graphics.v1',JSON.stringify({quality:'medium',auto:false})))
  let candidateRequests=0
  page.on('request',request=>{if(request.url().endsWith('/assets/army-trellis.glb'))candidateRequests++})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  const paint=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
  const look=(eye,target,fov)=>page.evaluate(([e,t,f])=>window.armyReview.look(e,t,f),[eye,target,fov])
  async function open(trellis,gray=false){
    const before=candidateRequests
    await page.goto('/?review=1&nolock=1&seed=817'+(trellis?'&army=trellis':'')+(gray?'&gfx=graybox':''))
    await page.getByRole('button',{name:'클릭해서 시작'}).click()
    if(!gray)await page.waitForFunction(expected=>window.__game.getState().graphics.minis==='field' &&
      window.armyReview.trellis()===expected,trellis)
    await page.evaluate(()=>{
      window.stepReview(0,{})
      const g=window.__game
      g.unlockAll();g.selectStage(1,5)
      g.setTuning('director.initial',0);g.setTuning('director.spawnRate',0)
      g.setGod(true)
      if(!g.deploy())throw Error('Could not deploy the review encounter')
      window.bossReview.placePlayer(0,7)
      window.armyReview.actors().splice(0)
    })
    await paint()
    if(candidateRequests-before!==(trellis&&!gray?1:0))
      throw Error('Army flag loaded an unexpected asset')
  }
  async function crowd(replay=false){
    await page.evaluate(replay=>{
      const g=window.__game, r=window.armyReview, actors=r.actors()
      if(replay){
        // Fix the simulation's camera-dependent predicates for all four replay runs.
        const game=window.propReview.world()
        game.visible=game.rangedVisible=()=>true
      }
      actors.splice(0)
      for(const kind of ['thrower','charger','powder','net','drummer','berserker','oil','pike'])g.spawn(kind)
      g.spawn('shield',32)
      g.spawn('grunt',140-actors.length)
      // Six staggered ranks keep the hero in the opening and the full crowd in frame.
      const rings=[12,18,22,26,29,33]
      for(const [i,e] of actors.entries()){
        let start=0
        let index=0
        for(;i>=start+rings[index];index++)start+=rings[index]
        const angle=(i-start+.42+(index%2)*.31)/rings[index]*Math.PI*2
        const radius=2.0+index*1.34+.17*Math.sin(i*2.76)
        e.pos={x:Math.sin(angle)*radius,z:7+Math.cos(angle)*radius}
        e.prev={...e.pos};e.yaw=angle+Math.PI;e.formation=undefined
        e.cool=250;e.hp=e.maxHp=12000
      }
      r.look([.8,11.8,-6.0],[0,.8,6.6],55)
    },replay)
    await paint()
    return page.evaluate(()=>{
      window.stepReview(14,{})
      return window.__game.getState().enemies
    })
  }
  async function bench(trellis){
    await open(trellis)
    const population=await crowd()
    await paint()
    const before=await page.evaluate(()=>window.__game.getState().graphics)
    if(population.total!==140 || before.armyVisible!==140 || before.quality!=='medium')
      throw Error('Incomplete crowd fixture: '+JSON.stringify({population,before}))
    const gpu=spawn('nvidia-smi',['--query-gpu=name,utilization.gpu,memory.used','--format=csv,noheader,nounits','-lms','300'])
    let output=''
    gpu.stdout.setEncoding('utf8')
    gpu.stdout.on('data',chunk=>{output+=chunk})
    gpu.on('error',error=>errors.push(error.message))
    let sample
    try {
      sample=await page.evaluate(async()=>{
        const canvas=document.querySelector('canvas')
        const gl=canvas.getContext('webgl2')
        const pixel=new Uint8Array(4)
        async function next(){
          await new Promise(requestAnimationFrame)
          gl.finish()
          gl.readPixels(gl.drawingBufferWidth>>1,gl.drawingBufferHeight>>1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
          return performance.now()
        }
        for(let i=0;i<75;i++)await next()
        const frames=[]
        let last=await next()
        const end=last+5300
        while(last<end){
          const now=await next()
          frames.push(now-last)
          last=now
        }
        frames.sort((a,b)=>a-b)
        const {draws,triangles,armyDraws,armyVisible}=window.__game.getState().graphics
        const ext=gl.getExtension('WEBGL_debug_renderer_info')
        return {p50:frames[Math.ceil(frames.length*.5)-1],p95:frames[Math.ceil(frames.length*.95)-1],
          frames:frames.length,draws,triangles,armyDraws,armyVisible,resolution:[canvas.width,canvas.height],
          bc1:!!gl.getExtension('WEBGL_compressed_texture_s3tc'),
          renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)}
      })
    } finally {
      gpu.kill()
    }
    const gpuSamples=output.trim().split(/\r?\n/).map(row=>row.split(',').map(col=>col.trim()))
      .filter(row=>row.length===3).map(([name,util,memory])=>({name,util:+util,memory:+memory}))
      .filter(row=>Number.isFinite(row.util)&&Number.isFinite(row.memory))
    if(!gpuSamples.length)throw Error('No nvidia-smi samples')
    const gpuUtilization=gpuSamples.reduce((sum,g)=>sum+g.util,0)/gpuSamples.length
    if(sample.resolution.join('x')!=='1920x1080'||!sample.bc1)throw Error('Wrong benchmark settings')
    return {variant:trellis?'trellis':'classic',population,...sample,gpuUtilization,gpuSamples,
      armyTextureBytes:classic.residentBytes+(trellis?atlas.residentBytes:0)}
  }

  if(only!=='--bench-only' && only!=='--check-only'){
    for(const trellis of [false,true]){
      await open(trellis)
      for(const kind of ['grunt','shield']){
        await page.evaluate(kind=>{
          const {__game:g,armyReview:r}=window
          const actors=r.actors()
          actors.splice(0)
          window.bossReview.placePlayer(10,7)
          g.spawn(kind)
          const e=actors[0]
          e.pos={x:0,z:2.2};e.prev={...e.pos};e.yaw=0;e.cool=200
          window.stepReview(1,{})
        },kind)
        for(const [view,eye] of [['front',[2.18,1.29,5.08]],['quarter',[-.42,1.48,5.72]],['rear',[-2.13,1.29,-.62]]]){
          await look(eye,[0,1.0,2.2],42)
          await paint()
          await page.screenshot({path:work+'/views/'+kind+'-'+(trellis?'trellis':'classic')+'-'+view+'.png',
            clip:{x:692,y:47,width:536,height:980}})
        }
      }
    }
    await open(true)
    const population=await crowd()
    await paint()
    if(population.total!==140 || await page.evaluate(()=>window.__game.getState().graphics.armyVisible)!==140)
      throw Error('The crowd proof requires 140 visible soldiers')
    await page.screenshot({path:preview+'/game-army.png'})
    execFileSync(process.env.PYTHON_BIN??'python',['-B','art/trellis/army/sheets.py'],{stdio:'inherit'})
  }

  if(only!=='--capture-only' && only!=='--bench-only'){
    const hashes=[]
    const references=new Map()
    for(const [trellis,gray] of [[false,false],[true,false],[false,true],[true,true]]){
      await open(trellis,gray)
      const population=await crowd(true)
      const states=await page.evaluate(()=>{
        const game=window.propReview.world(), trace=[]
        for(let i=0;i<220;i++){
          window.stepReview(1,i===5?{pressed:['light']} : i===44?{pressed:['heavy']} : i===125?{pressed:['roll']}:{})
          const p=game.player
          trace.push(JSON.stringify([game.tick,p.pos,p.age,p.state,p.hp,p.stamina,game.kills,
            game.enemies.map(e=>[e.id,e.kind,e.hp,e.pos,e.state,e.age,e.guardUntil]),game.events]))
        }
        return trace
      })
      const hash=createHash('sha256').update(states.join('\n')).digest('hex')
      const graphics=await page.evaluate(()=>window.__game.getState().graphics)
      if(gray && (graphics.mode!=='graybox' || graphics.army!=='mannequin'))throw Error('Graybox army was replaced')
      hashes.push({trellis,gray,hash,population})
      if(!trellis)references.set(gray,hash)
      if(trellis && hash!==references.get(gray)){
        throw Error('Combat trace changed in '+graphics.mode+': '+references.get(gray)+' → '+hash)
      }
    }
    writeFileSync(work+'/combat-hashes.json',JSON.stringify(hashes,null,2)+'\n')
  }

  if(only!=='--capture-only' && only!=='--check-only'){
    const performance=[]
    for(const trellis of [false,true,false,true])performance.push(await bench(trellis))
    writeFileSync(work+'/performance.json',JSON.stringify({chrome:browser.version(),performance},null,2)+'\n')
    console.log(performance.map(({variant,p95,draws,armyDraws,triangles,armyTextureBytes,gpuUtilization})=>
      ({variant,p95,draws,armyDraws,triangles,armyTextureBytes,gpuUtilization})))
  }
  if(errors.length)throw Error(errors.join('\n'))
} finally {
  await browser?.close()
  await server.close()
}
