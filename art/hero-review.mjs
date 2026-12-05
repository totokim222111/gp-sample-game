import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from '@playwright/test'
import { createServer } from 'vite'
import { buildLegacyHero, standaloneBlender } from './hero-build.mjs'

const work = 'art/out/t1b'
mkdirSync(`${work}/game`, {recursive:true})
const temp = resolve('art/out/temp')
mkdirSync(temp,{recursive:true})
Object.assign(process.env,{TEMP:temp,TMP:temp,TMPDIR:temp})
const server = await createServer({server:{host:'127.0.0.1',port:0,strictPort:true,hmr:false,
  watch:{ignored:['**/art/out/**','**/art/previews/**','**/art/trellis/**']}},logLevel:'warn'})
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const buildOnly = process.argv.includes('--build-only')
let browser
async function review(moves) {
  await server.listen()
  const baseURL = server.resolvedUrls.local[0]
  browser = await chromium.launch({
    executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? (existsSync(chrome) ? chrome : undefined),
    args:['--disable-frame-rate-limit'],
  })
  const page = await browser.newPage({baseURL, viewport:{width:1920,height:1080}, deviceScaleFactor:1})
  await page.addInitScript(() => localStorage.setItem('courtyard.graphics.v1', JSON.stringify({quality:'medium',auto:false})))
  const errors = []
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  page.on('pageerror', error => errors.push(error.message))

  async function open(variant = '') {
    await page.goto('/?review=1&nolock=1&seed=817&profile=1' + variant)
    await page.waitForFunction(() => window.__game?.getState().graphics.hero === 'lancer')
    await page.getByRole('button',{name:'클릭해서 시작'}).click()
  }
  async function reset() {
    await page.evaluate(() => {
      const g=window.__game
      window.stepReview(0)
      g.restart(); g.unlockAll(); g.selectStage(1, 0); g.setLevel(20); g.setGod(true)
      g.setTuning('director.initial',0); g.setTuning('director.spawnRate',0); g.setTuning('player.crit',0)
      g.deploy()
      const game=window.propReview.world()
      game.enemies.length=0
      game.player.pos = game.player.prev = {x:0,z:7}
      game.player.yaw = game.player.prevYaw = 0
    })
    await step(9)
  }
  const step = (ticks, input={}) => page.evaluate(([n, command]) => window.stepReview(n,command), [ticks,input])
  const press = (button, ticks, held=false) => step(ticks,{pressed:[button],held})
  const lights = async count => {
    for (let i=1;i<=count;i++) await press('light',moves['light'+i].link+7)
  }
  const frame = (angle,distance=3.9,height=1.89,target=1.01) =>
    page.evaluate(([a,d,h,t]) => window.frameLancerReview(a,d,h,t), [angle,distance,height,target])
  async function paint() {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  }
  const captures = {}
  async function advanceTo(clip, tick, held=false) {
    for (let i=0;i<24;i++) {
      const motion=await page.evaluate(() => window.__game.getState().graphics)
      if (motion.motion === clip && motion.motionTick >= tick) return
      await step(1,{held})
    }
    throw Error(`Could not reach ${clip} tick ${tick}`)
  }
  async function shot(id, clip, angle, distance, height, target) {
    await frame(angle, distance, height, target)
    await paint()
    const state = await page.evaluate(() => window.__game.getState().graphics)
    if (state.motion !== clip) throw Error(`${id} requires ${clip}, observed ${state.motion} ${state.motionTick}`)
    captures[id] = {clip,tick:state.motionTick,draws:state.draws}
    await page.screenshot({path:`${work}/game/${id}.png`})
  }

  if (!process.argv.includes('--benchmark-only')) {
    await open('&hero=lancer')
    await reset(); await shot('idle','idle',-.38,3.40,1.80)
    await reset(); await lights(3); await press('light',13)
    await advanceTo('light4',12); await shot('light4','light4',.52,3.60,2.07)
    await reset(); await lights(2); await press('heavy',18,true)
    await advanceTo('heavy2',18,true); await shot('heavy2','heavy2',.37,4.1,2.0)
    await reset(); await lights(3); await press('heavy',50,true)
    await step(19,{pressed:['light','heavy'],held:true})
    await advanceTo('heavy3',20,true); await shot('heavy3','heavy3',.28,4.0,2.05)
    await reset(); await page.evaluate(() => {window.__game.setTuning('player.crit',1);window.reviewEncounter('target')})
    await press('heavy',moves.heavy1.wind+7,true); await press('heavy',17,true); await shot('fury','fury',-.47,4.35,1.93)
    await reset(); await press('roll',19); await shot('roll','roll',.35,3.75,1.73,.72)
    await reset()
    await page.evaluate(() => {
      const api=window.__game, game=window.propReview.world()
      for (const kind of ['grunt','shield','berserker','pike','charger','thrower']) api.spawn(kind,4)
      for (const [i,e] of game.enemies.entries()) {
        const angle=(i*.61803398875%1-.5)*3.78, radius=2.9+(i%8)*.54
        e.pos=e.prev={x:Math.sin(angle)*radius,z:7+Math.cos(angle)*radius}
        e.yaw=angle+Math.PI; e.cool=144; e.hp=e.maxHp=18000
      }
    })
    await press('awaken',43)
    await step(12)
    if (!await page.evaluate(() => window.propReview.world().player.awakened)) throw Error('Crowd shot requires Awakening')
    await shot('crowd','idle',-.28,4.35,2.48,1.17)
    writeFileSync(`${work}/captures.json`, JSON.stringify(captures,null,2) + '\n')
    execFileSync(process.env.PYTHON_BIN ?? 'python', ['art/blender/trellis_hero_sheets.py'], {stdio:'inherit'})
  }

  if (!process.argv.includes('--no-benchmark')) {
    const performance = []
    const gpu = () => {
      try {
        return execFileSync('nvidia-smi',['--query-gpu=name,utilization.gpu,memory.used','--format=csv,noheader'],{encoding:'utf8'}).trim()
      } catch { return null }
    }
    for (const variant of ['classic','medium','medium','classic']) {
      await open(variant === 'classic' ? '&hero=classic' : '&hero=lancer')
      await reset(); await frame(-.38,3.4,1.8); await paint()
      const before = gpu()
      const sample = await page.evaluate(async () => {
        const gl = document.querySelector('canvas').getContext('webgl2')
        const pixel = new Uint8Array(4)
        async function next() {
          await new Promise(requestAnimationFrame)
          gl.finish()
          gl.readPixels(gl.drawingBufferWidth>>1,gl.drawingBufferHeight>>1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
          return performance.now()
        }
        for (let i=0;i<70;i++) await next()
        window.__frameProfile.start()
        const frames=[]
        let previous=await next()
        for (let i=0;i<160;i++) {
          const now=await next()
          frames.push(now-previous)
          previous=now
        }
        frames.sort((a,b)=>a-b)
        return {p50:frames[79],p95:frames[151],...window.__frameProfile.finish()}
      })
      performance.push({variant,before,after:gpu(),...sample})
    }
    writeFileSync(`${work}/performance.json`, JSON.stringify(performance,null,2) + '\n')
    console.log(performance.map(({variant,p50,p95,calls,triangles,before,after}) => ({variant,p50,p95,calls,triangles,before,after})))
  }
  if (errors.length) throw Error(errors.join('\n'))
}
try {
  const {tuning} = await server.ssrLoadModule('/src/data/tuning.ts')
  if (!process.argv.includes('--capture-only')) {
    const {skillRules} = await server.ssrLoadModule('/src/data/skills.ts')
    await buildLegacyHero({...standaloneBlender(), preview:!buildOnly,
      timing:{moves:tuning.moves,player:tuning.player,props:tuning.props,skills:skillRules}})
  }
  if (!buildOnly) await review(tuning.moves)
} finally {
  await browser?.close()
  await server.close()
}
