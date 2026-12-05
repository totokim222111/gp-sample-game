import { chromium } from '@playwright/test'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import sharp from 'sharp'

const revision = process.argv.includes('--g6b') ? 'g6b' : 'g6'
const polish = revision === 'g6b'
const combinedTrails = polish && !process.argv.includes('--separate-trails')
const out = 'art/out/' + revision, preview = 'art/previews/' + revision
for (const path of [out, preview, 'art/out/temp']) mkdirSync(path, { recursive: true })
const temp = resolve('art/out/temp')
Object.assign(process.env,{ TEMP:temp, TMP:temp, TMPDIR:temp })
const env = { ...process.env }
let baseURL = process.env.G6_URL ?? 'http://127.0.0.1:5175/'
let server
if (process.argv.includes('--serve') && !process.env.G6_URL) {
  const { build, preview: serve } = await import('vite')
  const config = { build: { outDir: out + '-preview-dist' }, logLevel:'warn' }
  await build(config)
  server = await serve({ ...config, preview: { host:'127.0.0.1', port:0, strictPort:true } })
  baseURL = server.resolvedUrls.local[0]
}
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const benchmark = process.argv.includes('--benchmark')
const backgroundBefore = benchmark ? gpu() : null
let browser, page
const errors = []
const waitFrame = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
const shot = async (name, target = preview) => {
  await waitFrame()
  await page.screenshot({ path: target + '/' + name + '.png' })
}
async function reset() {
  await page.evaluate(() => {
    const a = window.__game
    window.stepReview(0)
    a.restart(); a.unlockAll(); a.selectStage(1, 10); a.setLevel(20); a.setGod(true)
    a.setTuning('director.initial', 0); a.setTuning('director.spawnRate', 0); a.setTuning('player.crit', 0)
    a.deploy()
    const g = window.propReview.world()
    g.player.pos = { x: 0, z: 7 }; g.player.prev = { ...g.player.pos }
    g.player.stamina = g.player.maxStamina
    g.enemies.length = 0
  })
}
const step = (n, input = {}) => page.evaluate(([n, input]) => window.stepReview(n, input), [n, input])
const look = (eye, aim, fov) => page.evaluate(([eye, aim, fov]) => window.armyReview.look(eye, aim, fov), [eye, aim, fov])
async function crowd(count, radius, kinds = ['grunt', 'shield', 'berserker'], arc = 6.283) {
  await page.evaluate(({ count, radius, kinds, arc }) => {
    const a = window.__game, g = window.propReview.world()
    for (let i = 0; i < count; i++) a.spawn(kinds[i % kinds.length], 1)
    g.enemies.length = Math.min(g.enemies.length,count)
    g.enemies.forEach((e, i) => {
      const angle = (i * .618033989 % 1 - .5) * arc, reach = radius + i % 11 * (count > 30 ? .77 : .23)
      e.pos = { x: Math.sin(angle)*reach, z: 7 + Math.cos(angle)*reach }; e.prev = { ...e.pos }
      e.yaw = angle + Math.PI; e.cool = 600; e.hp = e.maxHp = 14000
    })
  }, { count, radius, kinds, arc })
}
const combo = n => page.evaluate(n => {
  const p = window.propReview.world().player
  p.chain = n; p.chainUntil = p.tick + 120
}, n)
async function pillarFrame() {
  await reset()
  await page.evaluate(() => {
    const g=window.propReview.world(), c=g.columns[0], p=g.player
    p.pos=p.prev={x:c.pos.x+1.7,z:c.pos.z-3.1}
    p.yaw=p.prevYaw=-.45
    window.armyReview.look([c.pos.x+9.1,4.9,c.pos.z-6.8],[c.pos.x+.8,1.9,c.pos.z+1.5],45)
    for (const [damage,ticks] of [[204,1],[198,1],[198,24]]) {
      g.objects.column(0,damage,.47)
      window.stepReview(ticks,{})
    }
  })
  await shot('pillar-game-after',out)
  const cells = [
    [out+'/pillar-before.png',0,0,554], [out+'/pillar-after.png',960,0,554],
    ['art/previews/g2b/pillar-collapse.png',0,554,526], [out+'/pillar-game-after.png',960,554,526],
  ]
  const panels = await Promise.all(cells.map(async ([path,left,top,height])=>({
    input:await sharp(path).resize(960,height).png().toBuffer(),top,left,
  })))
  await sharp({create:{width:1920,height:1080,channels:3,background:'#181c20'}})
    .composite(panels).png().toFile(preview+'/00-pillar-before-after.png')
}
async function frames() {
  await reset()
  await crowd(22, 2.43)
  await look([3.0, 6.1, -1.8], [0, .78, 8.0], 47)
  await combo(4); await step(36,{ pressed:['heavy'], held:true }); await step(3, { held:true })
  await shot('01-whirlwind', combinedTrails ? out : preview)

  await reset()
  await look([3.3, 2.72, 3.4], [.1, 1.05, 8.45], 38)
  await page.evaluate(() => {
    const a=window.__game, g=window.propReview.world()
    a.setTuning('player.crit',1)
    a.spawn('shield',1)
    const e=g.enemies[0]; e.pos=e.prev={x:.08,z:8.97}; e.yaw=Math.PI; e.cool=200; e.hp=9000
  })
  await step(20,{pressed:['heavy'],held:true})
  await shot('02-critical')

  await page.evaluate(() => {
    const a=window.__game, g=window.propReview.world()
    a.setTuning('visuals.blur', 30)
    a.spawn('grunt',5)
    g.enemies.slice(1).forEach((e,i)=>{e.pos=e.prev={x:(i%2-.5)*1.4,z:9.7+i*.88};e.hp=700;e.cool=200})
  })
  await look([6.7, 4.3, 2.8], [0, .9, 10.4], 43)
  await step(17,{pressed:['heavy'],held:true})
  await shot('03-fury', polish ? out : preview)

  await reset()
  await crowd(14,3.08)
  await look([4.2,4.5,0.9],[0,.82,7.4],45)
  await step(7,{pressed:['awaken']}); await shot('awaken-start',out)
  await step(54); await combo(2); await step(15,{pressed:['heavy'],held:true}); await shot('awaken-sustain',out)
  await split('awaken-start','awaken-sustain','04-awaken')

  await reset()
  await look([4.1, 6, -2.4], [0, .7, 11], 52)
  await page.evaluate(() => {
    const g = window.propReview.world()
    const zone={type:'fire',radius:3,duration:360,damage:60,friendly:40}
    g.enemyCombat.addZone(zone,{x:-3,z:9}); g.enemyCombat.addZone(zone,{x:3.3,z:13.2})
  })
  await step(25)
  // Stagger the two blasts so the fireball and rising smoke are visible together.
  await page.evaluate(() => window.effectReview.burst({ x:4.8,z:8.9 },3.1))
  await step(17)
  await page.evaluate(() => window.effectReview.burst({ x:-.6,z:11.5 },3.5))
  await step(6)
  await shot('05-explosions-and-oil')

  await reset()
  await look([7.4,5.6,2.5],[.25,.9,10],49)
  const wind = await page.evaluate(() => {
    const a=window.__game, g=window.propReview.world()
    a.spawnBoss('breaker'); g.enemies.length=0
    const b=g.bosses[0]; b.pos={x:0,z:13}; b.prev={...b.pos}; b.mode='slam'; b.intro=0; b.tell(g)
    return b.wind
  })
  await step(wind-2); await shot('slam-warning',out)
  await step(4); await shot('slam-impact',out)
  await split('slam-warning','slam-impact','06-boss-slam')

  const trails = []
  for (const n of [2, 3, 4]) {
    await reset()
    const eye = n === 3 ? [0, 6.3, 0] : [0, 10, 4.65]
    await look(eye,[0, .92, 7],42)
    await combo(n)
    await step(n === 2 ? 28 : n === 3 ? 40 : 51, {pressed:['heavy'],held:true})
    const name='trail-' + n
    await shot(name,out)
    trails.push(await page.evaluate(() => window.effectReview.trail()))
  }
  const panels = await Promise.all([2,3,4].map(async (n,i) => ({
    input: await sharp(out+'/trail-'+n+'.png').extract({left:370,top:110,width:1180,height:860}).resize(640,640,{fit:'cover'}).toBuffer(),
    top: 0, left: i*640,
  })))
  // The vertical eight is compared in the vertical plane through the spear, as well as in a raised game view.
  const insets = trails.map((frames,i) => {
    const points = frames.map(pair => pair[0]).filter((_,j) => i===0 || j>=Math.max(0,frames.length-(i===1?69:125)))
    const coords=points.map(([x,y,z])=>[320+x*82, i===1 ? 205-(y-1.15)*86 : 205+(z-7)*72])
    const path=coords.map(([x,y],j)=> (j===0?'M':'L')+x.toFixed(1)+' '+y.toFixed(1)).join(' ')
    return { input: Buffer.from(`<svg width="640" height="440" xmlns="http://www.w3.org/2000/svg"><rect width="640" height="440" fill="#181c20"/><path d="M95 205H545 M320 28V382" stroke="#526065" stroke-opacity=".55"/><path d="${path}" fill="none" stroke="#eea36e" stroke-width="4" stroke-linejoin="round"/><text x="36" y="404" font-family="sans-serif" font-size="24" fill="#f2e9df">${['강2 · 상면','강3 · 정면','강4 · 상면'][i]}</text></svg>`),
      top:640,left:i*640 }
  })
  await sharp({create:{width:1920,height:1080,channels:3,background:'#181c20'}})
    .composite([...panels,...insets]).png().toFile((combinedTrails ? out : preview)+'/07-trails.png')
  if (combinedTrails) {
    await sharp({create:{width:1920,height:2160,channels:3,background:'#181c20'}})
      .composite([
        {input:out+'/01-whirlwind.png',left:0,top:0},
        {input:out+'/07-trails.png',left:0,top:1080},
      ]).png().toFile(preview+'/01-whirlwind-and-07-trails.png')
  }
}
async function split(a,b,name) {
  const parts = await Promise.all([a,b].map(async (id,i)=>({
    input: await sharp(out+'/'+id+'.png').extract({top:0,left:480,width:960,height:1080}).toBuffer(),
    top:0,left:i*960,
  })))
  await sharp({create:{width:1920,height:1080,channels:3,background:'#161a20'}}).composite(parts).png().toFile(preview+'/'+name+'.png')
}

function gpu() {
  try {
    const [utilization, temperature, memory] = execFileSync('nvidia-smi', [
      '--query-gpu=utilization.gpu,temperature.gpu,memory.used','--format=csv,noheader,nounits',
    ], {env,encoding:'utf8'}).trim().split(/,\s*/).map(Number)
    return {utilization,temperature,memory}
  } catch { return null }
}
async function performanceRun() {
  const idleBefore = gpu()
  await reset()
  await crowd(140, 4.4,['grunt','thrower','shield','charger','powder','net','drummer','berserker','oil','pike'],Math.PI*1.05)
  await look([1.2,7.5,-5.8],[0,1,13.4],60)
  const scene = await page.evaluate(() => {
    const a=window.__game, g=window.propReview.world()
    a.spawn('mace',1); a.spawn('gunner',1)
    const minis=g.enemies.filter(e=>e.kind==='mace'||e.kind==='gunner'); const gunner=minis.find(e=>e.kind==='gunner')
    minis.forEach((e,i)=>{e.pos=e.prev={x:4.2-i*9.4,z:14}; e.cool=600})
    const z={type:'fire',radius:3,duration:360,damage:0,friendly:0}
    g.enemyCombat.addZone(z,{x:-4,z:12}); g.enemyCombat.addZone(z,{x:4,z:13})
    return {mob:g.enemies.filter(e=>e.definition?.role==='normal').length,mini:minis.length,fire:g.enemyCombat.zones.length}
  })
  await step(11,{pressed:['awaken']}); await combo(4); await step(22,{pressed:['heavy'],held:true})
  await page.evaluate(() => {
    const g=window.propReview.world(), p=g.player
    p.furyUntil=p.tick+38; p.stop=0
  })
  await step(9,{pressed:['heavy'],held:true})
  await page.evaluate(() => {
    for (const [x,z] of [[-4.0,9.6],[3.7,11.7],[.1,14.4]]) window.effectReview.burst({x,z},3.5)
    for (const [i,e] of window.propReview.world().enemies.entries()) if (i%11===0 && e.attack) {
      e.set('wind'); e.age=14; e.wind=e.attack.wind
      if(e.attack.zone)e.target={x:e.pos.x*.8,z:e.pos.z-.5}
    }
  })
  await step(4,{held:true})
  Object.assign(scene, await page.evaluate(() => {
    const g=window.propReview.world(), p=g.player, gunner=g.enemies.find(e=>e.kind==='gunner')
    g.minis.salvos.set(gunner,{start:g.tick-50,fired:3,cancelled:false,
      marks:[{origin:gunner.pos,pos:{x:.95,z:13.4},landsAt:g.tick+29}]})
    return { shell:1, blasts:3, awake:p.awakened, rushing:p.furyRushing, trailSamples:window.effectReview.trail().length }
  }))
  if (scene.mob!==140 || scene.mini!==2 || scene.fire!==2 || !scene.awake || !scene.rushing || scene.trailSamples<16)
    throw Error('Incomplete stress scene: '+JSON.stringify(scene))
  await waitFrame()
  const result = []
  for (const modern of [false,true,true,false,false,true,true,false]) {
    await page.evaluate(v=>window.effectReview.enable(v),modern)
    await waitFrame()
    const before = gpu()
    const during = []
    const monitor = setInterval(() => { const data = gpu(); if (data) during.push(data) }, 260)
    const sample = await page.evaluate(async () => {
      const canvas=document.querySelector('canvas'), gl=canvas.getContext('webgl2'), pixel=new Uint8Array(4)
      const timings=[]
      window.__frameProfile.start()
      await new Promise(requestAnimationFrame)
      let start=performance.now(), last=start
      while (performance.now()-start<790) {
        await new Promise(requestAnimationFrame)
        gl.readPixels(canvas.width>>1, canvas.height>>1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
        const now=performance.now(); timings.push(now-last); last=now
      }
      timings.sort((a,b)=>a-b)
      return { frameP95:timings[Math.ceil(timings.length*.95)-1], samples:timings.length,
        profile:window.__frameProfile.finish(), render:window.effectReview.inspect(),
        skill:window.__game.getState().player.state, quality:window.__game.getState().graphics.quality }
    }).finally(() => clearInterval(monitor))
    result.push({modern,before,during,after:gpu(),...sample})
  }
  const last = gpu()
  const report={scene,backgroundBefore,idleBefore,idleAfter:last,highExternalLoad:(backgroundBefore?.utilization??0)>=80,
    methodology:'1920×1080, medium fixed, uncapped Chrome, identical fixed-tick scene, alternating '+revision+'/legacy, GPU completed via readPixels. Heavy4 into fury with lingering trail.',result,errors}
  console.log(JSON.stringify({scene,idleBefore,last,samples:result.map(r=>({modern:r.modern,p95:r.frameP95,cpu:r.profile.cpu?.p95,
    draws:r.render.draws,triangles:r.render.triangles,particles:r.render.particles,skill:r.skill}))},null,2))
  return report
}

let report
try {
  if (!benchmark && !polish && (process.argv.includes('--serve') || !existsSync(out+'/pillar-before.png') || !existsSync(out+'/pillar-after.png'))) {
    const run=spawnSync(process.execPath,['art/g2-build.mjs','--g6-pillar-preview'],{stdio:'inherit',env:{...env,G2_PREVIEW_CPU:'1'}})
    if (run.status !== 0) throw run.error ?? Error('G2 comparison bake failed')
  }
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? (existsSync(chrome) ? chrome : undefined),
    args: benchmark ? ['--disable-frame-rate-limit'] : [], env,
  })
  page = await browser.newPage({ baseURL, viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  await page.addInitScript(() => localStorage.setItem('courtyard.graphics.v1', JSON.stringify({quality:'medium',auto:false})))
  await page.goto('/?review=1&nolock=1&seed=817&profile=1')
  await page.waitForFunction(() => {
    const state=window.__game?.getState()
    return state?.graphics.minis==='field' && state.graphics.army==='levy' && window.effectReview.inspect().mode==='textured'
  },undefined,{timeout:90000})
  if (benchmark) report = await performanceRun()
  else {
    if (!polish) await pillarFrame()
    await frames()
  }
  if (errors.length) throw Error(errors.join('\n'))
} finally {
  await browser?.close()
  if (server) await new Promise((resolve, reject) => server.httpServer.close(error => error ? reject(error) : resolve()))
}
if (report) {
  report.backgroundAfter = gpu()
  report.highExternalLoad ||= (report.backgroundAfter?.utilization ?? 0) >= 80
  writeFileSync(preview+'/performance.json',JSON.stringify(report,null,2)+'\n')
}
