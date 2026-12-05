import { expect, test } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import type {} from '../../src/main'

// Measure the tight 720p budgets before the uncapped 1080p stress runs.
for (const scenario of ['mini', 'breaker', 'stalker', 'behemoth', 'normal', '1080p', '300'] as const) test(
  scenario === '1080p' ? '1920×1080 실사 안뜰 보통 품질 140마리 p95 8ms 이하'
  : scenario === '300' ? '1920×1080 보통 품질 일반몹 10종 300마리 측정'
  : scenario !== 'normal' && scenario !== 'mini' ? scenario + ' 보스와 일반몹 140마리의 GPU 완료 프레임 p95 3ms 미만'
    : scenario === 'mini' ? '중간보스 3체가 섞인 140마리의 GPU 완료 프레임 p95 3ms 미만'
    : '1280×720에서 일반몹 10종 140마리의 GPU 완료 프레임 p95 8.35ms 미만', async ({
  playwright,
}, info) => {
  // Headless Chromium's vsync on a remote desktop can be slower than 55 Hz.
  // Uncap this browser only, and wait for the actual GPU work on every sample.
  const fullHD = scenario === '1080p' || scenario === '300'
  const fullView=fullHD && process.env.G4_FULL_VIEW==='1'
  const population=scenario==='300'?300:140
  const scene = fullHD ? 'normal' : scenario
  const viewport = fullHD ? {width:1920,height:1080} : {width:1280,height:720}
  const browser = await playwright.chromium.launch({
    ...info.project.use.launchOptions,
    args: ['--disable-frame-rate-limit'],
  })
  try {
    const page = await browser.newPage({
      baseURL: info.project.use.baseURL,
      viewport,
    })
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text())
    })
    if (fullHD) await page.addInitScript(() => localStorage.setItem('courtyard.graphics.v1',JSON.stringify({quality:'medium',auto:false})))
    await page.goto('/?nolock=1&seed=44'+(fullView?'&review=1':''))
    await page.getByRole('button', { name: '클릭해서 시작' }).click()
    if (scenario === '1080p') {
      await page.evaluate(() => {
        const g = window.__game
        g.setTuning('director.initial',0)
        g.setTuning('director.spawnRate',0)
        g.deploy()
      })
      const noCrowd = await page.evaluate(async () => {
        let calls = 0
        for (let frame = 0; frame < 60; frame++) {
          await new Promise(requestAnimationFrame)
          const s = window.__game.getState()
          if (s.enemies.total) throw Error('Draw-call measurement requires an empty courtyard')
          calls = Math.max(calls,s.graphics.draws)
        }
        window.__game.restart()
        return calls
      })
      console.log('1080p courtyard, player and intact props, peak draw calls:',noCrowd)
      expect(noCrowd).toBeLessThanOrEqual(250)
    }
    await page.evaluate(({scene,population,fullView}) => {
      const mixed = scene === 'mini'
      const g = window.__game
      g.setGod(true)
      g.setTuning('director.spawnRate', 0)
      g.setTuning('director.initial', 0)
      // Keep the population exact during sampling. The stationary player's pack still attacks.
      const kinds = [
        'grunt',
        'thrower',
        'shield',
        'charger',
        'powder',
        'net',
        'drummer',
        'berserker',
        'oil',
        'pike',
      ] as const
      for (const kind of kinds) g.setTuning('enemies.' + kind + '.stats.hp', 20000)
      g.setTuning('enemies.powder.stats.speed', 0.4)
      g.deploy()
      if (scene !== 'mini' && scene !== 'normal') g.spawnBoss(scene)
      if (mixed) {
        for (const kind of ['houndmaster', 'tower', 'gunner', 'hound', 'mortar'] as const) {
          g.setTuning('enemies.' + kind + '.stats.hp', 20000)
        }
        for (const kind of ['houndmaster', 'tower', 'gunner'] as const) g.spawn(kind)
      }
      g.spawn('drummer', 2)
      g.spawn('pike', 4)
      for (const kind of ['thrower', 'shield', 'charger', 'powder', 'net', 'berserker', 'oil'] as const) {
        // Powder troops can die from friendly ignition even with benchmark HP.
        if (scene === 'normal' || kind !== 'powder')
          g.spawn(kind, kind === 'thrower' || kind === 'net' || kind === 'oil' ? 1 : population===300?30:11)
      }
      g.spawn('grunt', population - g.getState().enemies.total - Number(mixed))
      if(fullView){
        // A second, fixed inspection camera keeps the entire charging wave inside the viewport.
        // The baseline run above uses the normal combat camera and normal spawn positions.
        const actors=window.armyReview.actors()
        actors.forEach((e,i)=>{
          const angle=((i*.618033989)%1-.5)*1.54
          const radius=e.kind==='powder'?21:6+(i%17)*.85
          e.pos={x:Math.sin(angle)*radius,z:Math.cos(angle)*radius}
          e.prev={...e.pos};e.yaw=angle+Math.PI;e.formation=undefined
        })
        window.armyReview.look([0,9.2,-16],[0,.8,4.2],66)
      }
    }, {scene,population,fullView})
    // Wait for the crowd to reach the player and start attacking in view.
    await page.waitForFunction(() => window.__game.getState().timeSec >= 9)
    const sample = await page.evaluate(async ({scene,readback}) => {
      const mixed = scene === 'mini'
      const canvas = document.querySelector('canvas')!
      const gl = canvas.getContext('webgl2')!
      const pixel = new Uint8Array(4)
      let visiblePixels = 0
      let peakArmyDraws=0,peakArmyVisible=0,minArmyVisible=Infinity
      const begin = await new Promise<number>((resolve) => requestAnimationFrame(resolve))
      const durations: number[] = []
      const g = window.__game
      const kinds = [
        'grunt',
        'thrower',
        'shield',
        'charger',
        'powder',
        'net',
        'drummer',
        'berserker',
        'oil',
        'pike',
      ] as const
      const measuredKinds = kinds.filter((kind) => scene === 'normal' || kind !== 'powder')
      let frames = 0,
        end = begin,
        min = Infinity,
        max = 0,
        measuredTick = -1,
        minTypes = measuredKinds.length,
        minMinis = 3,
        previous = performance.now()
      while (end - begin < 10000) {
        end = await new Promise<number>((resolve) => requestAnimationFrame(resolve))
        gl.finish()
        if (readback) {
          // Require the final, graded framebuffer to be available across Chrome's GPU process.
          gl.readPixels(canvas.width>>1,canvas.height>>1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
          if (pixel[0] || pixel[1] || pixel[2]) visiblePixels++
        }
        const now = performance.now()
        durations.push(now - previous)
        previous = now
        const frame = g.frameStats()
        peakArmyDraws=Math.max(peakArmyDraws,frame.armyDraws)
        peakArmyVisible=Math.max(peakArmyVisible,frame.armyVisible)
        minArmyVisible=Math.min(minArmyVisible,frame.armyVisible)
        frames++
        // Combat state only changes at a simulation tick. Keep full snapshots
        // and equipment cloning out of repeated samples of the same tick.
        if (measuredTick === frame.tick) continue
        measuredTick = frame.tick
        const state = g.getState()
        if (scene !== 'normal' && scene !== 'mini' && state.boss?.type !== scene) throw new Error('측정 중 보스 이탈')
        const counts = state.enemies
        if (mixed) minMinis = Math.min(minMinis, counts.houndmaster + counts.tower + counts.gunner)
        const count = counts.total
        minTypes = Math.min(minTypes, measuredKinds.filter((k) => counts[k] > 0).length)
        min = Math.min(count, min)
        max = Math.max(count, max)
      }
      const ext=gl.getExtension('WEBGL_debug_renderer_info')
      return {peakArmyDraws,peakArmyVisible,minArmyVisible,renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),
        min,
        max,
        minTypes,
        minMinis,
        p95: durations.sort((a, b) => a - b)[Math.floor(durations.length * 0.95)],
        frames,
        visiblePixels,
        fps: (frames * 1000) / (performance.now() - begin),
        width: canvas.width,
        height: canvas.height,
      }
    }, {scene,readback:fullHD})
    const graphics = await page.evaluate(() => window.__game.getState().graphics)
    console.log(JSON.stringify({ scenario, ...sample, graphics }))
    expect([sample.min, sample.max, sample.minTypes, sample.width, sample.height]).toEqual([
      population, population, scene === 'normal' ? 10 : 9, viewport.width, viewport.height,
    ])
    if (scene === 'mini') expect(sample.minMinis).toBe(3)
    if (fullHD) {
      expect(sample.visiblePixels).toBe(sample.frames)
      expect(graphics.mode).toBe('fortress')
      expect(graphics.quality).toBe('medium')
      expect(graphics.army).toBe('levy')
      expect(sample.peakArmyDraws).toBeLessThanOrEqual(20)
      expect(sample.peakArmyVisible).toBeGreaterThan(0)
      if(fullView)expect(sample.minArmyVisible).toBe(population)
      writeFileSync('art/previews/g4b/performance-'+population+(fullView?'-full-view':'')+'.json',JSON.stringify({population,quality:graphics.quality,chrome:browser.version(),...sample},null,2)+'\n')
      if(scenario==='1080p')expect(sample.p95).toBeLessThanOrEqual(8)
    } else expect(sample.p95).toBeLessThan(scene === 'normal' ? 8.35 : 3)
    expect(errors).toEqual([])
  } finally {
    await browser.close()
  }
})
