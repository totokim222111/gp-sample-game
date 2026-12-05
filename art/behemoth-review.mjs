import { createHash } from 'node:crypto'
import { execFile, execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from '@playwright/test'
import { createServer } from 'vite'

const work = 'art/out/t4c'
mkdirSync(work + '/game', { recursive: true })
const server = await createServer({
  server: { host: '127.0.0.1', port: 0, strictPort: true, hmr: false,
    watch: { ignored: ['**/art/out/**', '**/art/previews/**', '**/art/trellis/**'] } },
  logLevel: 'warn',
})
const paint = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))

async function start(page, query) {
  await page.goto('/?review=1&seed=817&nolock=1&profile=1' + query, { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: '클릭해서 시작' }).click()
  await page.waitForFunction(gray => {
    const { graphics } = window.__game.getState()
    return gray ? graphics.mode === 'graybox' : graphics.mode === 'fortress' && graphics.hero === 'lancer' &&
      window.bossReview.pose().every(b => b.model === 'armored')
  }, query.includes('graybox'))
}

async function ready(page, distance = 6.2) {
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
    api.spawnBoss('behemoth')
    const world = window.propReview.world()
    world.enemies.length = 0
    const p = world.player, b = world.boss
    p.pos = p.prev = { x: 0, z: -8 }
    p.yaw = p.prevYaw = 0
    b.pos = b.prev = { x: 0, z: -8 + distance }
    b.yaw = b.prevYaw = Math.PI
    b.intro = 0
    b.set('chase')
    b.age = 12
    window.armyReview.look([-9.3, 3.55, -7.5], [0, 1.61, -8 + distance * .64], 46)
  }, distance)
  await paint(page)
}

async function capture(page, label) {
  await paint(page)
  await page.screenshot({ path: work + '/game/' + label + '.png', animations: 'disabled' })
}

const displayed = page => page.evaluate(() => {
  const b = window.bossReview.pose().find(s => s.type === 'behemoth')
  return { clip: b.clip, time: b.time,
    landmarks: ['muzzle', 'hornl', 'hornr', 'pelvis'].map(n => window.bossReview.landmark('behemoth', n)) }
})

async function attack(page, pattern, ticks) {
  const state = await page.evaluate(([pattern, ticks]) => {
    const { boss, tick } = window.propReview.world()
    boss.mode = pattern
    window.bossReview.tell(0)
    window.stepReview(ticks, {})
    const now = window.propReview.world().tick
    return { mode: boss.mode, state: boss.state, age: boss.age, elapsed: now - tick,
      armor: boss.hasArmor(now), rim: boss.armorRim(now) }
  }, [pattern, ticks])
  await paint(page)
  return { ...state, ...(await displayed(page)) }
}

async function collision(page, pictures) {
  const result = await page.evaluate(() => {
    const g = window.propReview.world(), r = window.bossReview, b = g.boss
    const column = r.columns().find(c => c.hp > 0)
    const { x, z } = column.pos
    b.pos = b.prev = { x, z: z - 8.4 }
    r.placePlayer(x, z + 1.8)
    b.mode = 'rush'
    r.tell(0)
    let sound = false
    const rows = []
    for (let i = 0; i < 120 && column.hp > 0; i++) {
      window.stepReview(1, {})
      sound ||= g.events.some(e => e.kind === 'sound' && e.name === 'beastCrash')
      rows.push([g.tick, b.pos, b.yaw, b.state, b.travelled, b.poise.groggy, column.hp, g.events])
    }
    const atImpact = b.poise.groggy
    window.stepReview(19, {})
    window.armyReview.look([x - 9.4, 3.45, z - 6.4], [x, 1.45, z - 2.45], 48)
    return { atImpact, remaining: b.poise.groggy, column: column.hp, sound, rows }
  })
  if (pictures) await capture(page, 'crash')
  await paint(page)
  return { ...result, ...(await displayed(page)) }
}

async function reaction(page, attack) {
  await ready(page, 3.55)
  const record = await page.evaluate(attack => {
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
    function strike(key) {
      const hp = boss.hp
      tick({ pressed: [key] })
      for (let i = 0; i < 100 && boss.hp >= hp; i++) tick()
      if (boss.hp >= hp) throw Error(key + ' missed during ' + attack)
      return g.events.some(e => e.kind === 'hit' && e.crit && e.id === boss.id)
    }
    if (attack === 'horn') {
      p.attributes.crit = 0
      strike('light')
      const recoil = boss.recoil
      boss.poise.value = boss.stats.poise - 1
      p.chain = 2
      p.chainUntil = Infinity
      p.attributes.crit = 1
      const critical = strike('heavy')
      for (let i = 0; i < 18; i++) tick()
      return { recoil, critical, groggy: boss.poise.groggy, rows }
    }
    p.attributes.crit = 1
    p.chain = 2
    p.chainUntil = Infinity
    strike('heavy')
    const before = boss.hasArmor(g.tick)
    strike('heavy')
    const broken = g.events.some(e => e.kind === 'armorBreak')
    const after = boss.hasArmor(g.tick), action = p.state
    for (let i = 0; i < 18; i++) tick()
    return { before, after, broken, action, rows }
  }, attack)
  await paint(page)
  return { ...record, ...(await displayed(page)) }
}

async function exercise(page, pictures, gray) {
  await ready(page)
  if (pictures) await capture(page, 'idle')
  const coverage = {}
  const rows = []
  for (const [mode, clip] of [['rush', 'rush'], ['stomp', 'stomp0'], ['bellow', 'bellow']]) {
    await ready(page)
    const pose = await attack(page, mode, 5)
    if (!(pose.armor && pose.rim > 0 && pose.state === 'wind' && (gray || pose.clip === clip)))
      throw Error('Missing armor wind-up for ' + mode + ' ' + JSON.stringify(pose))
    coverage[mode] = pose
    if (mode === 'rush' && pictures) {
      await page.evaluate(() => window.stepReview(37, {}))
      await capture(page, 'wind')
    }
    if (mode === 'bellow') {
      const rocks = await page.evaluate(() => {
        const g = window.propReview.world()
        const b = g.boss
        for (let i = 0; i <= b.wind + 8 && b.state === 'wind'; i++) window.stepReview(1, {})
        window.stepReview(1, {})
        const marks = b.marks.filter(m => m.kind === 'rock')
        let blasts = 0
        for (let i = 0; i < 64; i++) {
          window.stepReview(1, {})
          blasts += g.events.filter(e => e.kind === 'blast' && e.radius === 2.5).length
        }
        return { marks, blasts, remaining: b.marks.filter(m => m.kind === 'rock').length }
      })
      if (rocks.marks.length !== 6 || rocks.blasts !== 6 || rocks.remaining)
        throw Error('Bellow rock sequence incomplete ' + JSON.stringify(rocks))
      coverage.rocks = rocks.marks.length
      rows.push(rocks)
    }
  }
  await ready(page)
  const crash = await collision(page, pictures)
  if (!(crash.atImpact === 150 && crash.column === 0 && crash.sound && (gray || crash.clip === 'crash')))
    throw Error('Column impact or crash clip missing: ' + JSON.stringify({ ...crash, rows: undefined }))
  const { rows: crashRows, ...crashState } = crash
  rows.push(crashRows)
  coverage.crash = crashState

  for (const pattern of ['rush', 'stomp', 'bellow', 'horn']) {
    const { rows: reactionRows, ...state } = await reaction(page, pattern)
    rows.push(reactionRows)
    coverage[pattern + 'Reaction'] = state
    if (pattern === 'horn') {
      if (!(state.recoil > 0 && state.critical && state.groggy > 0 && (gray || state.clip === 'groggy')))
        throw Error('Missing recoil, critical or groggy during horn: ' + JSON.stringify(state))
    } else if (!state.before || state.after || !state.broken || state.action !== 'fury') {
      throw Error('Fury did not break ' + pattern + ' armor: ' + JSON.stringify(state))
    }
  }
  return { hash: createHash('sha256').update(JSON.stringify(rows)).digest('hex'), coverage }
}

async function benchmark(page) {
  await ready(page)
  const gpuLoad = []
  const sample = () => execFile('nvidia-smi',
    ['--query-gpu=utilization.gpu,memory.used', '--format=csv,noheader,nounits'], (error, data) => {
      if (!error) gpuLoad.push(data.trim().split(',').map(Number))
    })
  sample()
  const interval = setInterval(sample, 250)
  try {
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
    return { ...timing, gpuLoad }
  } finally {
    clearInterval(interval)
  }
}

let browser
try {
  await server.listen()
  const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? (existsSync(chrome) ? chrome : undefined),
    args: ['--disable-frame-rate-limit'],
  })
  const page = await browser.newPage({ baseURL: server.resolvedUrls.local[0],
    viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })
  page.setDefaultTimeout(60_000)
  await page.addInitScript(() => localStorage.setItem('courtyard.graphics.v1', JSON.stringify({ quality: 'medium', auto: false })))
  const errors = []
  const assets = new Set()
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', e => errors.push(e.message))
  page.on('response', res => {
    if (res.ok() && /\/assets\/(behemoth(?:-classic)?|hero(?:-classic)?)\.glb$/.test(res.url()))
      assets.add(res.url().split('/').at(-1))
  })
  const variants = {}
  for (const [variant, query] of Object.entries({
    trellis: '', classic: '&boss=classic', graybox: '&gfx=graybox', classicHero: '&hero=classic',
  })) {
    assets.clear()
    await start(page, query)
    variants[variant] = { ...await exercise(page, variant === 'trellis', variant === 'graybox'), assets: [...assets] }
    const expected = variant === 'graybox' ? [] : [
      variant === 'classic' ? 'behemoth-classic.glb' : 'behemoth.glb',
      variant === 'classicHero' ? 'hero-classic.glb' : 'hero.glb',
    ]
    if (JSON.stringify([...assets].sort()) !== JSON.stringify(expected.sort()))
      throw Error('Wrong game asset for ' + variant + ' ' + JSON.stringify([...assets]))
  }
  if (new Set(Object.values(variants).map(v => v.hash)).size !== 1) throw Error('Model selection changed combat')
  for (const mode of ['rush', 'stomp', 'bellow', 'crash', 'hornReaction']) {
    const original = variants.classic.coverage[mode].landmarks.flat()
    const next = variants.trellis.coverage[mode].landmarks.flat()
    if (next.length !== 12 || original.some((v, i) => Math.abs(v - next[i]) > 1e-5))
      throw Error('Behemoth landmarks changed for ' + mode)
  }
  const performance = []
  if (!process.argv.includes('--no-benchmark')) {
    for (const variant of ['classic', 'trellis', 'trellis', 'classic']) {
      await start(page, variant === 'classic' ? '&boss=classic' : '')
      performance.push({ variant, ...await benchmark(page) })
    }
  }
  writeFileSync(work + '/browser.json', JSON.stringify({ variants, errors, performance }, null, 2) + '\n')
  if (errors.length) throw Error(errors.join('\n'))
  console.log({ hash: variants.trellis.hash, errors, performance:
    performance.map(({ variant, p50, p95, calls, triangles, gpuLoad }) => ({ variant, p50, p95, calls, triangles, gpuLoad })) })
  if (existsSync(work + '/studio/front.png'))
    execFileSync(process.env.PYTHON_BIN ?? 'python', ['-B', 'art/blender/trellis_behemoth_sheets.py'], { stdio: 'inherit' })
} finally {
  await browser?.close()
  await server.close()
}
