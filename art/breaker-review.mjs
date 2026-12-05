import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from '@playwright/test'
import { createServer } from 'vite'

const work = 'art/out/t4a'
mkdirSync(work + '/game', { recursive: true })
const server = await createServer({ server: { host: '127.0.0.1', port: 0, strictPort: true, hmr: false,
  watch: { ignored: ['**/art/out/**', '**/art/previews/**', '**/art/trellis/**'] } }, logLevel: 'warn' })
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
let browser
const options = {
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? (existsSync(chrome) ? chrome : undefined),
  args: ['--disable-frame-rate-limit'],
}
const gpu = () => {
  try {
    return execFileSync('nvidia-smi', ['--query-gpu=name,utilization.gpu,memory.used', '--format=csv,noheader'],
      { encoding: 'utf8' }).trim()
  } catch {
    return null
  }
}

async function pick(page, query) {
  await page.goto('/?review=1&seed=817&nolock=1&profile=1' + query)
  await page.getByRole('button', { name: '클릭해서 시작' }).click()
  const gray = query.includes('graybox')
  await page.waitForFunction(gray => {
    const { graphics } = window.__game.getState()
    return gray ? graphics.mode === 'graybox' : graphics.mode === 'fortress' && graphics.hero === 'lancer' &&
      window.bossReview.pose().every(b => b.model === 'armored')
  }, gray)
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
    api.deploy()
    api.spawnBoss('breaker')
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
    window.armyReview.look([-8.8, 3.86, -11.75], [0, 2.79, -8 + distance * .58], 43)
  }, distance)
  await paint(page)
}

const paint = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
const capture = async (page, label) => {
  await paint(page)
  await page.screenshot({ path: `${work}/game/${label}.png`, animations: 'disabled' })
}

async function combat(page, pictures) {
  await ready(page, 3.9)
  if (pictures) await capture(page, 'idle')
  const sweep = await page.evaluate(() => {
    const b = window.propReview.world().boss
    b.mode = 'sweep'
    window.bossReview.tell(0)
    window.stepReview(b.wind + 3, {})
    return { state: b.state, age: b.age }
  })
  if (sweep.state !== 'active') throw Error('Sweep did not enter its active window: ' + JSON.stringify(sweep))
  if (pictures) {
    await capture(page, 'sweep')
    const clip = await page.evaluate(() => window.bossReview.pose()[0].clip)
    if (clip !== 'sweep') throw Error('Wrong visual animation at sweep: ' + clip)
  }
  await ready(page, 2.6)
  const result = await page.evaluate(() => {
    const g = window.propReview.world(), p = g.player, boss = g.boss
    window.__game.setTuning('feel.blurFury', 0)
    window.__game.setTuning('feel.blurHit', 0)
    p.attributes.crit = 1
    p.chain = 2
    p.chainUntil = Infinity
    boss.mode = 'sweep'
    window.bossReview.tell(0)
    boss.wind = 120
    const rows = []
    function tick(command = {}) {
      window.stepReview(1, command)
      rows.push([g.tick, p.pos, p.hp, p.state, p.age, p.stop, boss.pos, boss.hp, boss.mode, boss.state,
        boss.age, boss.stop, boss.flash, boss.recoil, boss.poise.value, boss.poise.groggy, boss.armorRim(g.tick),
        g.events.map(e => e.kind)])
    }
    function hit() {
      const hp = boss.hp
      tick({ pressed: ['heavy'] })
      for (let i = 0; i < 100 && boss.hp >= hp; i++) tick()
      if (boss.hp >= hp) throw Error('Heavy attack missed')
    }
    hit()
    const before = boss.hasArmor(g.tick)
    hit()
    const broken = g.events.some(e => e.kind === 'armorBreak')
    const after = boss.hasArmor(g.tick)
    const action = p.state
    for (let i = 0; i < 18; i++) tick()
    window.armyReview.look([-8.35, 3.63, -10.85], [0, 2.67, -6.85], 44)
    return { before, after, broken, action, rows }
  })
  if (!result.before || result.after || !result.broken || result.action !== 'fury') throw Error('Fury did not break armor')
  if (pictures) await capture(page, 'fury')
  return createHash('sha256').update(JSON.stringify(result.rows)).digest('hex')
}

async function benchmark(page) {
  await ready(page, 3.9)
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

try {
  await server.listen()
  browser = await chromium.launch(options)
  const page = await browser.newPage({ baseURL: server.resolvedUrls.local[0],
    viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })
  await page.addInitScript(() => localStorage.setItem('courtyard.graphics.v1', JSON.stringify({ quality: 'medium', auto: false })))
  const errors = []
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  page.on('pageerror', error => errors.push(error.message))
  const hashes = {}
  for (const [variant, query] of Object.entries({
    trellis: '', classic: '&boss=classic', graybox: '&gfx=graybox', classicHero: '&hero=classic',
  })) {
    await pick(page, query)
    hashes[variant] = await combat(page, variant === 'trellis')
  }
  if (new Set(Object.values(hashes)).size !== 1) throw Error('Rendering switch changed the combat hash: ' + JSON.stringify(hashes))
  const performance = []
  if (!process.argv.includes('--no-benchmark')) {
    for (const variant of ['classic', 'trellis', 'trellis', 'classic']) {
      await pick(page, variant === 'classic' ? '&boss=classic' : '')
      performance.push({ variant, ...await benchmark(page) })
    }
  }
  if (errors.length) throw Error(errors.join('\n'))
  writeFileSync(work + '/browser.json', JSON.stringify({ hashes, errors, performance }, null, 2) + '\n')
  console.log({ hashes, errors, performance: performance.map(({ variant, p50, p95, calls, triangles, before, after }) =>
    ({ variant, p50, p95, calls, triangles, before, after })) })
  execFileSync(process.env.PYTHON_BIN ?? 'python', ['-B', 'art/blender/trellis_breaker_sheets.py'], { stdio: 'inherit' })
} finally {
  await browser?.close()
  await server.close()
}
