import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from '@playwright/test'
import { createServer } from 'vite'

const work = 'art/out/t4b'
mkdirSync(work + '/game', { recursive: true })
const server = await createServer({ server: { host: '127.0.0.1', port: 0, strictPort: true, hmr: false,
  watch: { ignored: ['**/art/out/**', '**/art/previews/**', '**/art/trellis/**'] } }, logLevel: 'warn' })
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe'

const gpu = () => {
  try {
    return execFileSync('nvidia-smi', ['--query-gpu=name,utilization.gpu,memory.used', '--format=csv,noheader'],
      { encoding: 'utf8' }).trim()
  } catch {
    return null
  }
}

async function start(page, query) {
  await page.goto('/?review=1&seed=817&nolock=1&profile=1' + query)
  await page.getByRole('button', { name: '클릭해서 시작' }).click()
  await page.waitForFunction(gray => {
    const { graphics } = window.__game.getState()
    return gray ? graphics.mode === 'graybox' : graphics.mode === 'fortress' && graphics.hero === 'lancer' &&
      window.bossReview.pose().every(b => b.model === 'armored')
  }, query.includes('graybox'))
}

async function ready(page, distance) {
  await page.evaluate(distance => {
    const api = window.__game
    window.stepReview(0)
    api.restart()
    api.unlockAll()
    api.selectStage(1, 0)
    api.setGod(true)
    api.setTuning('director.initial', 0)
    api.setTuning('director.spawnRate', 0)
    api.setTuning('feel.blurFury', 0)
    api.setTuning('feel.blurHit', 0)
    api.deploy()
    api.spawnBoss('stalker')
    const world = window.propReview.world()
    world.enemies.length = 0
    world.objects.items = world.objects.items.filter(o => o.kind === 'rock').slice(0, 1)
    const p = world.player, b = world.boss
    p.pos = p.prev = { x: 0, z: -8 }
    p.yaw = p.prevYaw = 0
    b.pos = b.prev = { x: 0, z: -8 + distance }
    b.yaw = b.prevYaw = Math.PI
    b.intro = 0
    b.set('chase')
    b.age = 12
    window.armyReview.look([4.9, 2.82, -9.1], [0, 1.38, -8 + distance * .63], 42)
  }, distance)
  await paint(page)
}

const paint = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
const capture = async (page, label) => {
  await paint(page)
  await page.screenshot({ path: work + '/game/' + label + '.png', animations: 'disabled' })
}

async function mode(page, name, timing) {
  await page.evaluate(([name, timing]) => {
    const b = window.propReview.world().boss
    b.mode = name
    window.bossReview.tell(0)
    if (timing === 'contact') {
      for (let i = 0; i <= b.wind && b.state === 'wind'; i++) window.stepReview(1, {})
    } else {
      window.stepReview(timing, {})
    }
  }, [name, timing])
  await paint(page)
  return await page.evaluate(() => {
    const { boss, tick } = window.propReview.world()
    const rendered = window.bossReview.pose().find(s => s.type === 'stalker')
    return { state: boss.state, rim: boss.armorRim(tick), guard: boss.guarding, clip: rendered.clip,
      tips: ['tipr', 'tipl'].map(name => window.bossReview.landmark('stalker', name)) }
  })
}

async function exercise(page, pictures, gray) {
  await ready(page, 3.2)
  if (pictures) await capture(page, 'idle')
  const cuts = await mode(page, 'cuts', 'contact')
  if (cuts.state !== 'active' || (!gray && cuts.clip !== 'cuts0')) throw Error('Three-cut opener did not strike')
  if (pictures) await capture(page, 'cuts')

  await ready(page, 3.2)
  const pass = await mode(page, 'pass', 5)
  if (!(pass.rim > 0) || (!gray && pass.clip !== 'pass')) throw Error('Missing pass armor rim')
  if (pictures) await capture(page, 'pass')
  await ready(page, 9.8)
  const leap = await mode(page, 'leap', 5)
  if (!(leap.rim > 0) || (!gray && leap.clip !== 'leap')) throw Error('Missing leap armor rim')
  await ready(page, 2.8)
  const parry = await mode(page, 'parry', 6)
  if (!parry.guard || (!gray && parry.clip !== 'parry')) throw Error('Missing parry stance')

  const rows = []
  const coverage = {}
  for (const attack of ['cuts', 'pass', 'leap']) {
    await ready(page, 2.6)
    const sequence = await page.evaluate(attack => {
      const g = window.propReview.world(), p = g.player, boss = g.boss
      boss.mode = attack
      window.bossReview.tell(0)
      boss.wind = 160
      const rows = []
      function tick(command = {}) {
        window.stepReview(1, command)
        rows.push([g.tick, p.pos, p.hp, p.state, p.age, p.stop, boss.pos, boss.hp, boss.mode, boss.state,
          boss.age, boss.stop, boss.flash, boss.recoil, boss.poise.value, boss.poise.groggy,
          boss.armorRim(g.tick), g.events.map(e => e.kind)])
      }
      function hit(key) {
        const hp = boss.hp
        tick({ pressed: [key] })
        for (let i = 0; i < 100 && boss.hp >= hp; i++) tick()
        if (boss.hp >= hp) throw Error(key + ' attack missed ' + attack)
        return g.events.some(e => e.kind === 'hit' && e.crit && e.id === boss.id)
      }
      if (attack === 'cuts') {
        p.attributes.crit = 0
        hit('light')
        const recoil = boss.recoil
        boss.poise.value = boss.stats.poise - 1
        p.chain = 2
        p.chainUntil = Infinity
        p.attributes.crit = 1
        const critical = hit('heavy')
        for (let i = 0; i < 18; i++) tick()
        return { recoil, critical, groggy: boss.poise.groggy, rows }
      }
      p.attributes.crit = 1
      p.chain = 2
      p.chainUntil = Infinity
      hit('heavy')
      const before = boss.hasArmor(g.tick)
      hit('heavy')
      const broke = g.events.some(e => e.kind === 'armorBreak')
      const after = boss.hasArmor(g.tick), action = p.state
      for (let i = 0; i < 18; i++) tick()
      return { before, after, broke, action, rows }
    }, attack)
    const { rows: ticks, ...state } = sequence
    if (attack === 'cuts' && !gray) {
      await paint(page)
      state.clip = await page.evaluate(() => window.bossReview.pose().find(s => s.type === 'stalker').clip)
    }
    coverage[attack] = state
    rows.push(ticks)
  }
  if (!(coverage.cuts.recoil > 0 && coverage.cuts.critical && coverage.cuts.groggy > 0 &&
      (gray || coverage.cuts.clip === 'groggy')))
    throw Error('Hit reaction, critical and groggy sequence failed: ' + JSON.stringify(coverage.cuts))
  for (const pattern of ['pass', 'leap']) {
    const state = coverage[pattern]
    if (!state.before || state.after || !state.broke || state.action !== 'fury')
      throw Error('Fury did not break ' + pattern + ' armor: ' + JSON.stringify(state))
  }
  return { hash: createHash('sha256').update(JSON.stringify(rows)).digest('hex'), coverage, cuts, pass, leap, parry }
}

async function benchmark(page) {
  await ready(page, 3.2)
  const before = gpu()
  const timing = await page.evaluate(async () => {
    const canvas = document.querySelector('canvas'), gl = canvas.getContext('webgl2')
    const pixel = new Uint8Array(4)
    async function frame() {
      await new Promise(requestAnimationFrame)
      gl.finish()
      gl.readPixels(canvas.width >> 1, canvas.height >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
      return performance.now()
    }
    for (let i = 0; i < 70; i++) await frame()
    window.__frameProfile.start()
    const times = []
    let last = await frame()
    for (let i = 0; i < 160; i++) {
      const now = await frame()
      times.push(now - last)
      last = now
    }
    times.sort((a, b) => a - b)
    return { p50: times[79], p95: times[151], ...window.__frameProfile.finish() }
  })
  return { before, after: gpu(), ...timing }
}

let browser
try {
  await server.listen()
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? (existsSync(chrome) ? chrome : undefined),
    args: ['--disable-frame-rate-limit'],
  })
  const page = await browser.newPage({ baseURL: server.resolvedUrls.local[0],
    viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })
  await page.addInitScript(() => localStorage.setItem('courtyard.graphics.v1', JSON.stringify({ quality: 'medium', auto: false })))
  const errors = []
  const assets = new Set()
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', res => {
    if (res.ok() && /\/assets\/stalker(?:-classic)?\.glb$/.test(res.url())) assets.add(res.url().split('/').at(-1))
  })
  const variants = {}
  for (const [variant, query] of Object.entries({
    trellis: '', classic: '&boss=classic', graybox: '&gfx=graybox', classicHero: '&hero=classic',
  })) {
    assets.clear()
    await start(page, query)
    variants[variant] = { ...await exercise(page, variant === 'trellis', variant === 'graybox'), assets: [...assets] }
    const expected = variant === 'graybox' ? [] : [variant === 'classic' ? 'stalker-classic.glb' : 'stalker.glb']
    if (JSON.stringify([...assets]) !== JSON.stringify(expected)) throw Error('Wrong Stalker asset for ' + variant)
  }
  if (new Set(Object.values(variants).map(e => e.hash)).size !== 1)
    throw Error('Boss asset changed combat: ' + JSON.stringify(variants))
  const landmarks = ['cuts', 'pass', 'leap', 'parry']
  for (const mode of landmarks) {
    const original = variants.classic[mode].tips.flat()
    const next = variants.trellis[mode].tips.flat()
    if (original.length !== 6 || next.length !== 6 || original.some((v, i) => Math.abs(v - next[i]) > 1e-5))
      throw Error('Blade landmarks changed during ' + mode)
  }
  const performance = []
  if (!process.argv.includes('--no-benchmark')) {
    for (const variant of ['classic', 'trellis', 'trellis', 'classic']) {
      await start(page, variant === 'classic' ? '&boss=classic' : '')
      performance.push({ variant, ...await benchmark(page) })
    }
  }
  if (errors.length) throw Error(errors.join('\n'))
  writeFileSync(work + '/browser.json', JSON.stringify({ variants, errors, performance }, null, 2) + '\n')
  console.log({ hash: variants.trellis.hash, coverage: variants.trellis.coverage, errors, performance:
    performance.map(({ variant, p50, p95, calls, triangles, before, after }) =>
      ({ variant, p50, p95, calls, triangles, before, after })) })
  if (existsSync(work + '/studio/front.png'))
    execFileSync(process.env.PYTHON_BIN ?? 'python', ['-B', 'art/blender/trellis_stalker_sheets.py'], { stdio: 'inherit' })
} finally {
  await browser?.close()
  await server.close()
}
