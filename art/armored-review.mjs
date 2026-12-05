import { createHash } from 'node:crypto'
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { promisify } from 'node:util'
import { chromium } from '@playwright/test'
import sharp from 'sharp'
import { createServer } from 'vite'

const work = 'art/out/t5a'
const previews = 'art/previews/t5a'
mkdirSync(previews, { recursive: true })
const server = await createServer({
  server: { host: '127.0.0.1', port: 0, strictPort: true, hmr: false,
    watch: { ignored: ['**/art/out/**', '**/art/previews/**', '**/art/trellis/**'] } },
  logLevel: 'warn',
})
const exec = promisify(execFile)
const errors = []
const launch = () => {
  const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
  return chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? (existsSync(chrome) ? chrome : undefined),
    args: ['--disable-frame-rate-limit'],
  })
}
const paint = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))

async function open(browser, query, verifyRims = true) {
  const page = await browser.newPage({ baseURL: server.resolvedUrls.local[0],
    viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })
  const assets = new Set()
  page.on('console', message => {
    if (message.type() === 'error' || /철갑병 모델 로딩 실패/.test(message.text())) errors.push(message.text())
  })
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', response => {
    if (response.ok() && response.url().endsWith('.glb')) assets.add(response.url().split('/').at(-1))
  })
  await page.addInitScript(() =>
    localStorage.setItem('courtyard.graphics.v1', JSON.stringify({ quality: 'medium', auto: false })))
  if (verifyRims) await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype, locations = new WeakMap()
    const locate = gl.getUniformLocation, setFloat = gl.uniform1f
    window.armoredRimPeak = { armorRim: 0, criticalRim: 0 }
    gl.getUniformLocation = function(program, name) {
      const location = locate.call(this, program, name)
      if (location && (name === 'armorRim' || name === 'criticalRim')) locations.set(location, name)
      return location
    }
    gl.uniform1f = function(location, value) {
      const name = locations.get(location)
      if (name) window.armoredRimPeak[name] = Math.max(window.armoredRimPeak[name], value)
      return setFloat.call(this, location, value)
    }
  })
  await page.goto('/?review=1&nolock=1&seed=817' + query, { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: '클릭해서 시작' }).click()
  const gray = query.includes('graybox')
  await page.waitForFunction(gray => {
    const s = window.__game.getState().graphics
    return gray ? s.mode === 'graybox' : s.mode === 'fortress' && s.minis === 'field' && s.hero === 'lancer' &&
      window.bossReview.pose().every(b => b.model === 'armored')
  }, gray)
  const expectsArmored = !gray && !query.includes('mini=classic')
  if (assets.has('armored.glb') !== expectsArmored)
    throw Error('Wrong Armored asset for ' + (query || 'default'))
  return { page, assets }
}

async function setScene(page, mode) {
  await page.evaluate(mode => {
    const api = window.__game, r = window.armyReview
    window.stepReview(0)
    api.restart()
    api.setTuning('director.initial', 0)
    api.setTuning('director.spawnRate', 0)
    api.setTuning('feel.blurFury', 0)
    api.setTuning('feel.blurHit', 0)
    api.setGod(true)
    api.deploy()
    const g = window.propReview.world()
    g.enemies.length = 0
    const put = (e, x, z, yaw) => {
      e.pos = { x, z }; e.prev = { ...e.pos }; e.yaw = yaw; e.formation = undefined
    }
    const p = g.player
    p.yaw = p.prevYaw = 0
    if (mode === 'bench') {
      window.bossReview.placePlayer(0, -9)
      api.spawn('armored', 2)
      for (const kind of ['shield', 'charger', 'pike', 'berserker', 'drummer', 'net', 'thrower', 'oil'])
        api.spawn(kind, kind === 'drummer' ? 2 : ['net', 'thrower', 'oil'].includes(kind) ? 1 : 15)
      api.spawn('grunt', 142 - g.enemies.length)
      g.enemies.forEach((e, i) => {
        const angle = ((i * .618034) % 1 - .5) * 1.75, radius = 5.6 + (i % 17) * .83
        if (i < 2) put(e, i ? 2.5 : -2.5, -3.5, Math.PI)
        else put(e, Math.sin(angle)*radius, -6 + Math.cos(angle)*radius, angle + Math.PI)
        e.hp = e.maxHp = 30000
      })
      r.look([0, 9.7, -19], [0, 1.07, 2.8], 61)
      window.stepReview(36, {})
    } else {
      window.bossReview.placePlayer(0, -8)
      api.spawn('armored')
      const armor = g.enemies[0]
      put(armor, 0, -5.42, Math.PI)
      armor.cool = 1000
      if (mode === 'fight') armor.hp = armor.maxHp = 30000
      if (mode === 'mixed') {
        api.spawn('grunt', 24)
        api.spawn('shield', 4)
        g.enemies.slice(1).forEach((e, i) => {
          const angle = i * 2.399963
          put(e, Math.cos(angle) * (3.1 + i * .16), -.4 + Math.sin(angle) * (1 + i * .14), Math.PI)
        })
        window.armyReview.look([5.9, 3.7, -11.1], [-.05, 1.12, -5.1], 48)
      } else if (mode === 'compare') {
        window.bossReview.placePlayer(0, -21)
        put(armor, 0, 0, 0)
      }
    }
  }, mode)
  await paint(page)
}

async function fight(page, gray) {
  await setScene(page, 'fight')
  const result = await page.evaluate(async () => {
    const g = window.propReview.world(), p = g.player, e = g.enemies[0]
    const rows = []
    let critical = false
    function step(key) {
      window.stepReview(1, key ? { pressed: [key] } : {})
      critical ||= g.events.some(event => event.kind === 'hit' && event.id === e.id && event.crit)
      rows.push([g.tick, p.pos, p.hp, p.age, p.state, p.stop, e.pos, e.yaw, e.hp, e.age, e.state,
        e.attackIndex, e.stagger, e.recoil, e.stop, e.armorRim(g.tick), e.armorDisabledUntil,
        e.poise.value, e.poise.groggy, g.events.map(event => event.kind)])
    }
    function strike(key) {
      const hp = e.hp
      step(key)
      for (let i = 0; i < 100 && e.hp >= hp; i++) step()
      if (e.hp >= hp) throw Error(key + ' failed to hit Armored')
    }
    const initialRim = e.armorRim(g.tick)
    p.attributes.crit = 0
    strike('light')
    const recoil = e.recoil, armored = e.hasArmor(g.tick)
    p.attributes.crit = 1
    p.chain = 2
    p.chainUntil = Infinity
    strike('heavy')
    const broken = g.events.some(event => event.kind === 'armorBreak')
    const brokenRim = e.armorRim(g.tick)
    const stagger = e.stagger
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
    const renderedRims = { ...window.armoredRimPeak }
    for (let i = 0; i < 18; i++) step()
    return { initialRim, recoil, armored, broken, brokenRim, stagger, critical, renderedRims, rows }
  })
  await paint(page)
  const flinch = await page.evaluate(() => window.miniReview.pose().find(e => e.kind === 'armored')?.clip)
  const groggy = await page.evaluate(() => {
    const g = window.propReview.world(), p = g.player, e = g.enemies[0]
    if (!e) throw Error('Armored left the fight: ' + JSON.stringify({ phase: g.phase, tick: g.tick, enemies: g.enemies.length }))
    e.poise.value = e.definition.stats.poise - 1
    p.attributes.crit = 1
    p.chain = 2
    p.chainUntil = Infinity
    const hp = e.hp
    window.stepReview(1, { pressed: ['heavy'] })
    for (let i = 0; i < 100 && e.hp >= hp; i++) window.stepReview(1, {})
    for (let i = 0; i < 12; i++) window.stepReview(1, {})
    return [g.tick, e.hp, e.poise.groggy, e.armorRim(g.tick)]
  })
  await paint(page)
  const pose = await page.evaluate(() => window.miniReview.pose().find(e => e.kind === 'armored'))
  const { rows, ...coverage } = result
  if (!(coverage.initialRim === .5 && coverage.recoil > 0 && coverage.armored && coverage.broken &&
        coverage.brokenRim === 0 && coverage.stagger > 0 && coverage.critical && groggy[2] > 0 &&
        (gray || (flinch === 'flinch' && pose?.clip === 'groggy' &&
          coverage.renderedRims.armorRim >= .5 && coverage.renderedRims.criticalRim > 0))))
    throw Error('Missing Armored reaction: ' + JSON.stringify({ coverage, flinch, groggy, pose }))
  return { ...coverage, flinch, groggy, contact: pose?.contact,
    hash: createHash('sha256').update(JSON.stringify([rows, groggy])).digest('hex') }
}

async function compareShots(page) {
  await setScene(page, 'compare')
  await page.evaluate(async () => {
    const { MiniLabels } = await import('/src/render/mini-labels.ts')
    const update = MiniLabels.prototype.update
    MiniLabels.prototype.update = function(_game, alpha) { update.call(this, { enemies: [] }, alpha) }
    window.restoreMiniLabels = () => { MiniLabels.prototype.update = update }
  })
  const poses = [0, .76, Math.PI]
  const files = []
  for (const far of [false, true]) {
    const row = []
    for (const angle of poses) {
      await page.evaluate(({ angle, far }) => {
        const distance = far ? 7.5 : 5.2, pitch = (far ? 27 : angle === 0 ? 24 : 11) * Math.PI / 180
        const radius = distance * Math.cos(pitch)
        const offset = angle === .76 ? (far ? -.30 : -.55) : angle === 0 ? -.24 : 0
        const x = Math.cos(angle)*offset, z = -Math.sin(angle)*offset
        const y = far && angle === Math.PI ? 1.53 : 1.17
        window.armyReview.look([x+Math.sin(angle)*radius, y+distance*Math.sin(pitch), z+Math.cos(angle)*radius],
          [x, y, z], far ? 60 : 49)
      }, { angle, far })
      await paint(page)
      const width = far ? 496 : 842, height = far ? 352 : 680
      row.push(await page.screenshot({ clip: { x: (1920-width)/2, y: (1080-height)/2, width, height } }))
    }
    files.push(row)
  }
  await page.evaluate(() => window.restoreMiniLabels())
  return files
}

async function gameShots(page) {
  await setScene(page, 'mixed')
  const first = await page.screenshot()
  await page.evaluate(() => {
    const g = window.propReview.world(), armor = g.enemies[0]
    armor.cool = 0; armor.pattern = 0
    for (let i = 0; i < 100 && armor.state !== 'active'; i++) window.stepReview(1, {})
    if (armor.state !== 'active' || armor.attackIndex !== 0) throw Error('No armored slam')
    window.armyReview.look([5.9, 3.7, -11.1], [-.05, 1.0, -5.1], 48)
  })
  await paint(page)
  const slam = await page.evaluate(() => window.miniReview.pose().find(e => e.kind === 'armored'))
  if (slam?.clip !== 'slam') throw Error('Slam was not drawn')
  return [first, await page.screenshot()]
}

function label(text, left, top, size = 18, tint = '#e3ded2') {
  return { input: { text: { text: '<span foreground="' + tint + '">' + text + '</span>',
    font: 'Malgun Gothic ' + size, rgba: true, dpi: 96 } }, left, top }
}

async function sheets(shots, game) {
  const { classic, trellis } = JSON.parse(readFileSync(work + '/model.json', 'utf8'))
  const concept = await sharp('art/trellis/armored/images/concept.png').resize(422, 520, { fit: 'inside' }).png().toBuffer()
  const columns = 496, gutter = 10, start = 470
  const comp = [label('철갑병 설정화', 26, 27, 24), { input: concept, left: 24, top: 110 }]
  for (const [r, range] of ['근접 · 5.2 m', '게임 카메라 거리 · 7.5 m'].entries()) {
    const top = r ? 591 : 22
    comp.push(label(range, start, top, 20))
    for (const [a, angle] of ['정면', '3/4', '뒤'].entries()) {
      for (const [i, variant] of ['classic', 'trellis'].entries()) {
        const left = start + (a*2 + i)*(columns+gutter)
        const img = r ? shots[variant][r][a]
          : await sharp(shots[variant][r][a]).resize(columns).png().toBuffer()
        comp.push(label(angle + ' · ' + (i ? 'TRELLIS' : '기존') + ' · ' +
          (i ? trellis : classic).triangles.toLocaleString('ko-KR') + ' 삼각형', left, top + 36, 15),
        { input: img, left, top: top + 66 })
      }
    }
  }
  const bg = '#232220'
  await sharp({ create: { width: start + 6*(columns+gutter) + 14, height: 1029, channels: 3, background: bg } })
    .composite(comp).png().toFile(previews + '/compare.png')
  await sharp({ create: { width: 1920, height: 2248, channels: 3, background: bg } })
    .composite([label('일반몹 무리 속 기본 슈퍼아머', 22, 9), { input: game[0], left: 0, top: 44 },
      label('내려찍기 · 타격 시작', 22, 1133), { input: game[1], left: 0, top: 1168 }])
    .png().toFile(previews + '/game.png')
}

async function dedicatedMemory(browser) {
  if (process.platform !== 'win32') return null
  const session = await browser.newBrowserCDPSession()
  const pid = (await session.send('SystemInfo.getProcessInfo')).processInfo.find(p => p.type === 'GPU')?.id
  await session.detach()
  if (!pid) return null
  const command = `(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory |
    Where-Object Name -Like 'pid_${Number(pid)}_*' | Measure-Object DedicatedUsage -Sum).Sum`
  const { stdout } = await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command])
  return stdout.trim() ? Number(stdout.trim()) / 1048576 : null
}

async function benchmark(variant) {
  const browser = await launch()
  try {
    const { page } = await open(browser, variant === 'classic' ? '&mini=classic' : '', false)
    await setScene(page, 'bench')
    const beforeMiB = await dedicatedMemory(browser)
    const gpu = []
    const monitor = spawn('nvidia-smi', [
      '--query-gpu=utilization.gpu,memory.used', '--format=csv,noheader,nounits', '-lms', '500',
    ], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
    let pending = ''
    monitor.on('error', error => console.log('GPU telemetry unavailable', error.message))
    monitor.stdout.on('data', chunk => {
      const lines = (pending + chunk).split('\n')
      pending = lines.pop()
      for (const line of lines) {
        const values = line.trim().split(',').map(Number)
        if (values.length === 2 && values.every(Number.isFinite)) gpu.push(values)
      }
    })
    try {
      const stats = await page.evaluate(async () => {
        const canvas = document.querySelector('canvas'), gl = canvas.getContext('webgl2')
        const pixel = new Uint8Array(4), times = [], draws = new Set()
        const scenario = window.__game.getState()
        if (scenario.enemies.armored !== 2 || scenario.enemies.total !== 142 ||
            scenario.graphics.armyVisible !== 140 || scenario.graphics.quality !== 'medium' ||
            canvas.width !== 1920 || canvas.height !== 1080)
          throw Error('Wrong benchmark population or quality ' + JSON.stringify({ enemies: scenario.enemies,
            visible: scenario.graphics.armyVisible, quality: scenario.graphics.quality }))
        async function frame() {
          await new Promise(requestAnimationFrame)
          gl.finish()
          gl.readPixels(canvas.width >> 1, canvas.height >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
          return performance.now()
        }
        for (let i = 0; i < 60; i++) await frame()
        let last = await frame(), start = last
        do {
          const now = await frame()
          times.push(now-last); last = now
          draws.add(window.effectReview.inspect().draws)
        } while (last-start < 5000)
        times.sort((a,b) => a-b)
        const ext = gl.getExtension('WEBGL_debug_renderer_info')
        return { p95: times[Math.ceil(times.length*.95)-1], frames: times.length, draws: Math.max(...draws),
          triangles: window.effectReview.inspect().triangles, renderer: gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) }
      })
      const afterMiB = await dedicatedMemory(browser)
      return { variant, ...stats, dedicatedMiB: [beforeMiB, afterMiB], gpu }
    } finally {
      monitor.kill()
    }
  } finally {
    await browser.close()
  }
}

let browser
try {
  await server.listen()
  browser = await launch()
  const variants = {}, shots = {}
  let game
  for (const [name, query] of Object.entries({
    trellis: '', classic: '&mini=classic', graybox: '&gfx=graybox', classicOther: '&boss=classic&hero=classic',
  })) {
    const { page, assets } = await open(browser, query)
    if (name === 'classicOther' && !['hero-classic.glb', 'behemoth-classic.glb', 'breaker-classic.glb',
      'stalker-classic.glb'].every(asset => assets.has(asset))) throw Error('Missing classic hero or boss')
    variants[name] = { ...await fight(page, name === 'graybox'), assets: [...assets].sort() }
    if (name === 'trellis' || name === 'classic') shots[name] = await compareShots(page)
    if (name === 'trellis') game = await gameShots(page)
    await page.context().close()
  }
  await browser.close()
  browser = undefined
  if (Object.values(variants).some(v => v.hash !== variants.classic.hash))
    throw Error('Combat replay changed ' + JSON.stringify(variants))
  if (variants.classic.contact.some((value, i) => Math.abs(value - variants.trellis.contact[i]) > .00001))
    throw Error('Armored contact point changed')
  await sheets(shots, game)
  const performance = []
  if (!process.argv.includes('--no-benchmark'))
    for (const name of ['classic', 'trellis', 'trellis', 'classic']) performance.push(await benchmark(name))
  writeFileSync(work + '/browser.json', JSON.stringify({ variants, errors, performance }, null, 2) + '\n')
  if (errors.length) throw Error(errors.join('\n'))
  console.log({ hash: variants.trellis.hash, errors, performance })
} finally {
  await browser?.close()
  await server.close()
}
