import { expect, test, type Page } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { moves } from '../../src/data/moves'
import type {} from '../../src/main'
import type {} from './lancer.spec'
import type {} from './army.spec'

const previews = 'art/previews/g2'
const capturing = process.env.G2_PREVIEW === '1'
const capturingG2b = process.env.G2B_PREVIEW === '1'
const tracing = process.env.G2B_TRACE === '1'
const inspect = (page: Page) => page.evaluate(()=>window.propReview.inspect())
const frame = (page: Page) => page.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))))

function errorsOn(page: Page) {
  const errors: string[] = []
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if (m.type()==='error') errors.push(m.text())})
  return errors
}

async function deploy(page: Page, mode = 'fortress', quality = 'medium') {
  await page.addInitScript(quality=>localStorage.setItem('courtyard.graphics.v1',JSON.stringify({quality,auto:false})),quality)
  await page.goto('/?review=1&nolock=1&seed=817&profile=1'+(mode==='graybox'?'&gfx=graybox':''))
  await expect.poll(()=>page.evaluate(()=>window.__game?.getState().graphics.mode)).toBe(mode)
  await page.waitForFunction(()=>window.propReview?.inspect().physics)
  await page.evaluate(()=>{
    window.stepReview(0,{})
    const api = window.__game
    api.start();api.setLevel(20);api.setGod(true)
    api.setTuning('director.initial',0);api.setTuning('director.growth',0);api.setTuning('director.spawnRate',0);api.deploy()
  })
}

test('선풍, 내려치기와 던지기, 기둥 단계와 복구',async({page})=>{
  const errors = errorsOn(page)
  const capture = async (name: string) => {
    await frame(page)
    if (capturing && name!=='pillar-impact') await page.screenshot({path:previews+'/game-'+name+'.png'})
    if (capturingG2b && ['whirlwind','pillar-collapse','pillar-impact'].includes(name))
      await page.screenshot({path:'art/previews/g2b/'+name+'.png'})
  }
  await page.setViewportSize({width:1920,height:1080})
  await deploy(page)
  expect((await inspect(page)).models).toBe(true)
  const busted = await page.evaluate(()=>{
    const g = window.propReview.world(), pieces = [[0,-1.35,.9],[2,1.27,.9],[4,-1.88,-.58],[8,2.2,-.27]]
    window.armyReview.look([5.45,4.15,-5.9],[.15,.7,.3],48)
    for (const o of g.objects.items) if (o.kind==='crate' || o.kind==='jar') {
      const t=o.slot*2.399, radius=8+o.slot%3*3
      o.pos={x:Math.sin(t)*radius,z:Math.cos(t)*radius}
    }
    for (const ticks of [18,19,22,23]) window.stepReview(ticks,{pressed:['light']})
    window.stepReview(1,{pressed:['heavy'],held:true})
    for (let i=0;i<45 && g.player.state!=='heavy4';i++) window.stepReview(1,{held:true})
    g.player.pos=g.player.prev={x:0,z:0}
    for (const [slot,x,z] of pieces) g.objects.items.find(o=>o.slot===slot)!.pos={x,z}
    window.stepReview(1,{held:true})
    for (let i=0;i<55 && !pieces.every(([slot])=>!g.objects.items.find(o=>o.slot===slot)!.alive);i++)
      window.stepReview(1,{held:true})
    window.stepReview(12,{held:true})
    return {state:g.player.state,alive:pieces.map(([slot])=>g.objects.items.find(o=>o.slot===slot)!.alive)}
  })
  expect(busted).toEqual({state:'heavy4',alive:[false,false,false,false]})
  await capture('whirlwind')
  expect(await inspect(page)).toMatchObject({pieces:28,decals:4})

  const carry = await page.evaluate(()=>{
    const g = window.propReview.world()
    for (const o of g.objects.items)
      if (o.alive && (o.kind==='crate' || o.kind==='jar')) o.pos={x:-24-o.slot*.4,z:-20}
    window.stepReview(44,{})
    g.player.pos=g.player.prev={x:-1,z:-3}
    const changes: string[] = [], observe=g.objects.onVisual
    g.objects.onVisual=cue=>{
      if (cue.type==='break') changes.push(cue.skin)
      observe?.(cue)
    }
    const use = (slot: number, button: 'light' | 'heavy') => {
      const prop = g.objects.items.find(o=>o.slot===slot)!
      prop.pos={x:g.player.pos.x,z:g.player.pos.z+.7}
      window.stepReview(36,{pressed:['use']})
      const lifted = g.objects.carried?.kind
      window.stepReview(95,{pressed:[button]})
      return lifted
    }
    const result={lifted:[use(1,'heavy'),use(3,'light')],thrown:g.objects.thrown.length,changes}
    g.objects.onVisual=observe
    return result
  })
  expect(carry).toEqual({lifted:['barrel','rock'],thrown:0,changes:['barrel','rock']})
  await frame(page)
  expect((await inspect(page)).decals).toBe(6)

  await page.evaluate(()=>{
    const g=window.propReview.world(), c=g.columns[0]
    g.player.pos=g.player.prev={x:c.pos.x+1.7,z:c.pos.z-3.1}
    g.player.yaw=g.player.prevYaw=-.45
    window.armyReview.look([c.pos.x+9.1,4.9,c.pos.z-6.8],[c.pos.x+.8,1.9,c.pos.z+1.5],45)
    g.objects.column(0,204,.47)
    window.stepReview(1,{})
  })
  await frame(page)
  expect((await inspect(page)).columns[0]).toMatchObject({phase:1,stump:false})
  await page.evaluate(()=>{
    window.propReview.world().objects.column(0,198,.47);window.stepReview(1,{})
  })
  await frame(page)
  expect((await inspect(page)).columns[0]).toMatchObject({phase:2,stump:false})
  expect((await inspect(page)).cracks).toBe(2)
  await page.evaluate(()=>{
    const g=window.propReview.world()
    g.objects.column(0,198,.47)
    window.stepReview(24,{})
  })
  await capture('pillar-collapse')
  expect((await inspect(page)).columns[0]).toMatchObject({phase:3,stump:true})
  const fragments = await page.evaluate(()=> {
    const g=window.propReview.world(), pos=g.columns[0].pos
    return g.objects.items.filter(o=>o.kind==='fragment'&&o.alive).map(o=>[o.pos.x-pos.x,o.pos.z-pos.z])
  })
  expect(fragments).toHaveLength(2)
  for (const [i,[x,z]] of fragments.entries()) {
    expect(x).toBeCloseTo((i*2-1)*Math.cos(.47)*1.25)
    expect(z).toBeCloseTo((1-i*2)*Math.sin(.47)*1.25)
  }
  await page.evaluate(()=>{
    for (let i=0;i<100 && !window.propReview.inspect().majorLandings;i++) window.stepReview(1,{})
    window.stepReview(16,{})
    const c=window.propReview.world().columns[0].pos
    window.armyReview.look([c.x+9.2,5.0,c.z-6.8],[c.x+1.5,1.45,c.z+2.65],43)
  })
  expect((await inspect(page)).majorLandings).toBe(1)
  await capture('pillar-impact')
  await page.evaluate(()=>{
    window.stepReview(209,{})
    const c=window.propReview.world().columns[0].pos
    window.armyReview.look([c.x+4.4,7.3,c.z-7.6],[c.x,.6,c.z+1.1],48)
  })
  await capture('rubble')
  expect((await inspect(page)).landings).toBe(4)
  const fragment = await page.evaluate(()=>{
    const g=window.propReview.world(), f=g.objects.items.find(o=>o.kind==='fragment')!
    g.player.pos=g.player.prev={x:f.pos.x,z:f.pos.z-.75}
    window.stepReview(36,{pressed:['use']})
    const lifted = g.objects.carried?.kind
    window.stepReview(20,{pressed:['light']})
    const flight = g.objects.thrown[0]?.kind
    window.stepReview(85,{})
    return {lifted,flight,remaining:g.objects.items.filter(o=>o.kind==='fragment'&&o.alive).length}
  })
  expect(fragment).toEqual({lifted:'fragment',flight:'fragment',remaining:1})

  await page.evaluate(()=>{
    const api=window.__game,g=window.propReview.world()
    api.spawnBoss('breaker')
    const boss=g.boss as import('../../src/entities/boss/breaker').Breaker
    boss.intro=boss.roar=boss.poise.groggy=0
    boss.second=true;boss.mode='pillar';boss.tell(g)
    window.stepReview(48,{})
  })
  await frame(page)
  expect((await inspect(page)).flights).toBe(1)
  await page.evaluate(()=>window.stepReview(13,{}))
  expect(await page.evaluate(()=>window.propReview.world().objects.items.filter(o=>o.kind==='fragment'&&o.alive).length)).toBe(3)
  await frame(page)
  const brokenDecals = (await inspect(page)).decals
  await page.evaluate(()=>{
    const g=window.propReview.world()
    g.kill(g.boss!)
  })
  await frame(page)
  const restored = await inspect(page)
  expect(restored.columns[0]).toMatchObject({phase:0,stump:false})
  expect(restored.columns[0].y).toBeLessThan(0)
  expect(restored.dust).toBeGreaterThan(0)
  await page.evaluate(()=>window.stepReview(23,{}))
  await frame(page)
  expect((await inspect(page)).columns[0].y).toBe(0)
  expect((await inspect(page)).decals).toBe(brokenDecals-7)
  const pickups = await page.evaluate(()=>{
    const g=window.propReview.world(), p=g.player, origin={x:-4,z:-5}
    const before=p.potions[1], loot=g.loot.length
    p.pos=p.prev=origin
    g.objects.drops.push({id:g.nextId++,pos:origin,kind:1})
    g.dropLoot(origin,1,2)
    window.stepReview(1,{})
    return [p.potions[1]-before,g.loot.length-loot]
  })
  expect(pickups).toEqual([1,1])
  expect(errors).toEqual([])
})

test('그레이박스와 G2 파일 손상 시 기본 도형 및 정적 GLB 복구', async({page})=>{
  const errors = errorsOn(page)
  let loads = 0
  const asset = '**/assets/destruction.glb.gz'
  await page.route(asset,route=>{
    loads++
    return route.fulfill({status:200,body:'invalid g2 asset'})
  })
  for (const mode of ['graybox','fortress']) {
    await deploy(page,mode,'low')
    expect((await inspect(page)).models).toBe(false)
    await page.evaluate(ticks=>{
      const g=window.propReview.world(), o=g.objects.items[0]
      g.player.pos=g.player.prev={x:o.pos.x,z:o.pos.z-1.7}
      window.stepReview(ticks,{pressed:['heavy'],held:true})
      g.objects.drops.push({id:g.nextId++,pos:{x:0,z:0},kind:1})
    },moves.heavy1.wind+9)
    await frame(page)
    expect((await inspect(page)).pieces).toBeGreaterThan(0)
  }
  expect(loads).toBe(1)
  await page.unroute(asset)
  const model = page.waitForResponse(asset)
  await deploy(page)
  const response = await model
  expect(response.ok()).toBe(true)
  const data = await response.body()
  if (response.headers()['content-encoding'] === 'gzip') expect(data.subarray(0,4).toString()).toBe('glTF')
  else expect(data.subarray(0,2)).toEqual(Buffer.from([0x1f,0x8b]))
  expect((await inspect(page)).models).toBe(true)
  const body = readFileSync('public/assets/destruction.glb.gz')
  const encoded = createServer((request,res)=>{
    const gzip = request.url === '/encoded.glb.gz'
    res.writeHead(200,{'Content-Type':gzip?'model/gltf-binary':'application/gzip',
      ...(gzip?{'Content-Encoding':'gzip'}:{}),'Content-Length':body.byteLength,'Access-Control-Allow-Origin':'*'})
    res.end(body)
  })
  await new Promise<void>(resolve=>encoded.listen(0,'127.0.0.1',resolve))
  try {
    for (const gzip of [false,true]) {
      const url = 'http://127.0.0.1:'+(encoded.address() as AddressInfo).port+(gzip?'/encoded':'/raw')+'.glb.gz'
      await page.route(asset,route=>route.fulfill({status:302,headers:{location:url}}))
      const delivered = page.waitForResponse(url)
      await deploy(page)
      const compressed = await delivered
      expect(compressed.headers()['content-encoding']).toBe(gzip?'gzip':undefined)
      expect((await compressed.body()).subarray(0,4)).toEqual(gzip?Buffer.from('glTF'):body.subarray(0,4))
      expect((await inspect(page)).models).toBe(true)
      await page.unroute(asset)
    }
  } finally { await new Promise<void>((resolve,reject)=>encoded.close(error=>error?reject(error):resolve())) }
  expect(errors).toEqual([])
})

test('1080p 동시 파괴 측정',async({playwright},info)=>{
  const browser = await playwright.chromium.launch({...info.project.use.launchOptions,args:['--disable-frame-rate-limit']})
  try {
    const page = await browser.newPage({baseURL:info.project.use.baseURL,viewport:{width:1920,height:1080}})
    const errors = errorsOn(page)
    await deploy(page)
    await page.waitForFunction(()=>window.__game.getState().graphics.army==='levy')
    const trial = async (fracture: boolean, trace = false) => {
      await page.evaluate(()=>{
        const api=window.__game
        window.stepReview(0,{})
        api.restart();api.deploy()
        const g=window.propReview.world()
        const kinds = ['grunt','shield','charger','berserker','drummer','pike','thrower','net','oil','powder'] as const
        for (const kind of kinds) api.spawn(kind,kind==='pike'?4:13)
        api.spawn('grunt',140-g.enemies.length)
        g.enemies.splice(140)
        for (const [i,e] of g.enemies.entries()) {
          const x=6+((i*.61803398875)%1-.5)*19, z=4+(i%19)*.81
          e.pos=e.prev={x,z}
          e.stop=130
        }
        window.armyReview.look([6.5,8.8,-8.2],[6.3,.95,10.3],63)
        g.player.pos=g.player.prev={x:6.3,z:7}
        for (const [i,slot] of [0,2,4,8].entries())
          g.objects.items.find(o=>o.slot===slot)!.pos={x:3.6+i*1.8,z:9.1}
        window.stepReview(1,{})
      })
      await frame(page)
      const inView = await page.evaluate(()=>window.__game.getState().graphics.armyVisible)
      const report = await page.evaluate(async ({fracture,trace})=>{
        const canvas=document.querySelector('canvas')!,gl=canvas.getContext('webgl2')!
        const pixel=new Uint8Array(4)
        const durations:number[]=[]
        await new Promise(requestAnimationFrame)
        gl.finish()
        gl.readPixels(canvas.width>>1,canvas.height>>1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
        const glCalls: Record<string,number> = {}
        const restore: (()=>void)[] = []
        if (trace) for (const method of ['compileShader','linkProgram','bufferData','bufferSubData',
          'texImage2D','texStorage2D','texSubImage2D'] as const) {
          const original: (...args: unknown[])=>unknown = gl[method] as typeof original
          Object.defineProperty(gl,method,{configurable:true,value:(...args: unknown[])=>{
            glCalls[method]=(glCalls[method]??0)+1
            return original.apply(gl,args)
          }})
          restore.push(()=>Reflect.deleteProperty(gl,method))
        }
        window.__frameProfile!.start()
        const start=performance.now()
        let old=start
        const g=window.propReview.world()
        if (fracture) {
          const origin={x:6.3,z:9.1}, area={shape:'circle' as const,reach:3.9,width:0,angle:360}
          const sw = {id:930,attack:'heavy4' as const,origin,yaw:.75,area,hit:new Set<number>(),connected:false}
          for (const i of [0,2]) g.objects.column(i,g.columns[i].hp,.4)
          g.objects.hit(sw)
          for (const [i,slot] of [1,3].entries()) {
            const prop=g.objects.items.find(o=>o.slot===slot)!
            prop.alive=false
            g.objects.carried=prop
            g.objects.attack({...sw,id:931+i,attack:'slam',origin:{x:4.7+i*3.2,z:10.75}})
          }
        }
        window.stepReview(1,{})
        const triggerCpuMs = performance.now()-start
        const pieces=window.propReview.inspect().pieces
        const broken=g.objects.items.filter(o=>!o.alive).map(o=>o.slot)
        const collapse=g.columns.filter(c=>c.hp<=0).length
        window.propReview.resume()
        while (performance.now()-start<950) {
          await new Promise(requestAnimationFrame)
          gl.finish()
          gl.readPixels(canvas.width>>1,canvas.height>>1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
          const now=performance.now()
          if (!durations.length) for (const undo of restore) undo()
          durations.push(now-old);old=now
        }
        window.stepReview(0,{})
        const ext=gl.getExtension('WEBGL_debug_renderer_info')
        return {durations,pieces,broken,collapse,triggerCpuMs,glCalls,profile:window.__frameProfile!.finish(),canvas:[canvas.width,canvas.height],
          renderer:gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL??gl.RENDERER) as string}
      },{fracture,trace})
      return {...report,inView}
    }
    const expected=await trial(true,tracing)
    await trial(false)
    const baseline = await trial(false), runs=[await trial(true),await trial(true),await trial(true)]
    const p95=(times:number[])=>[...times].sort((a,b)=>a-b)[Math.ceil(times.length*.95)-1]
    const times = runs.flatMap(r=>r.durations)
    const report={p95:p95(times),baselineP95:p95(baseline.durations),frames:times.length,
      worstRunP95:Math.max(...runs.map(r=>p95(r.durations))),resolution:expected.canvas,
      ordinary:140,visible:runs.map(r=>r.inView),columns:2,props:6,quality:'medium',renderer:expected.renderer,
      physicalPieces:runs.map(r=>r.pieces),triggerFrameMs:runs.map(r=>r.durations[0]),coldTriggerMs:expected.durations[0],
      coldTriggerCpuMs:expected.triggerCpuMs,coldGlCalls:expected.glCalls,
      chrome:browser.version(),profile:runs.map(r=>r.profile),consoleErrors:errors}
    if (capturing) writeFileSync(previews+'/performance.json',JSON.stringify(report,null,2)+'\n')
    console.log('G2 1080p',JSON.stringify({p95:report.p95,worstRunP95:report.worstRunP95,
      baselineP95:report.baselineP95,firstMs:report.coldTriggerMs,firstCpuMs:report.coldTriggerCpuMs,
      firstGlCalls:report.coldGlCalls,repeatMs:report.triggerFrameMs,renderer:report.renderer,errors}))
    expect(expected.canvas).toEqual([1920,1080])
    expect(expected.broken).toEqual([0,1,2,3,4,8])
    expect(expected.collapse).toBe(2)
    expect(expected.pieces).toBe(50)
    expect(report.visible).toEqual([140,140,140])
    expect(await page.evaluate(()=>window.__game.getState().enemies.total)).toBe(140)
    expect(errors).toEqual([])
    expect(report.worstRunP95).toBeLessThanOrEqual(8)
    expect(report.coldTriggerMs).toBeLessThanOrEqual(30)
  } finally { await browser.close() }
})
