import { expect, test } from '@playwright/test'
import type {} from '../../src/main'
import type {} from './boss-art.spec'

test.use({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 })

test('예열한 프로그램이 첫 공격부터 보스까지 그대로다', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await page.addInitScript(() => {
    localStorage.setItem('courtyard.graphics.v1', JSON.stringify({ quality: 'high', auto: false }))
  })
  await page.goto('/?review=1&seed=44&shader-check')
  await page.waitForFunction(() => window.effectReview?.inspect().warm)
  const { programs, checkpoints } = await page.evaluate(async () => {
    const api = window.__game, bosses = window.bossReview
    const inspect = () => window.effectReview.inspect()
    const graphics = api.getState().graphics
    if (graphics.hero !== 'lancer' || graphics.minis !== 'field' || inspect().mode !== 'textured' ||
        bosses.pose().some(boss => boss.model !== 'armored')) throw Error('Missing production combat art')
    const frame = () => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())))
    const checks: Record<string, number> = {}
    async function check(label: string, condition: boolean) {
      if (!condition) throw Error('Missing combat state: ' + label)
      await frame()
      checks[label] = inspect().programs
    }
    const step = window.stepReview
    const until = (condition: () => boolean, limit = 120) => {
      for (let i = 0; i < limit && !condition(); i++) step(1, {})
      return condition()
    }
    step(0, {})
    await frame()
    if (inspect().ghosts.visible) throw Error('Warm-up exposed afterimages before combat')
    const programs = inspect().programs
    api.setTuning('director.initial', 0)
    api.setTuning('director.spawnRate', 0)
    api.setTuning('boss.intro', 0)
    api.setTuning('boss.speed', 0)
    api.setTuning('player.crit', 1)
    api.start()
    api.setLevel(15)
    api.setGod(true)
    if (!api.deploy()) throw Error('Could not deploy warm-up encounter')
    const g = window.propReview.world(), p = g.player
    g.spawn('grunt', 1, true, undefined, Infinity, { x: p.pos.x + 2, z: p.pos.z + 6 })
    step(1, {})
    await frame()
    await check('soldier shadow', api.getState().graphics.armyVisible > 0)
    g.enemies.length = 0
    for (const [index, ticks] of [18, 19, 22, 23].entries()) {
      step(ticks, { pressed: ['light'] })
      await check('light' + (index + 1), p.state === 'light' + (index + 1))
    }
    step(1, { pressed: ['heavy'], held: true })
    for (let i = 0; i < 70 && !(p.state === 'heavy4' && p.age >= 22); i++) step(1, { held: true })
    await check('whirlwind', p.state === 'heavy4')
    step(70, {})
    const move = { x: 0, z: 1 }
    step(5, { move, dash: true })
    await check('dash', p.state === 'dash')
    step(15, { move, dash: true, pressed: ['heavy'] })
    await check('dash smash', p.state === 'dashSmash')
    step(60, {})

    g.spawnBoss('breaker')
    const target = g.boss!
    target.pos = target.prev = { x: p.pos.x, z: p.pos.z + 2.5 }
    step(1, { pressed: ['heavy'] })
    await check('critical smash', until(() => p.furyWindowOpen))
    step(1, { pressed: ['heavy'] })
    await check('fury', until(() => p.furyRushing && p.age >= 13))
    await check('afterimages', inspect().ghosts.visible > 0)
    target.pos = target.prev = { x: 0, z: 18 }
    step(65, {})

    g.objects.column(0, 2000, 0)
    step(1, {})
    await check('fracture', window.propReview.inspect().pieces > 0)
    p.stamina = 0
    step(1, { pressed: ['light', 'heavy'] })
    await check('blood', p.bloodFlashUntil > p.tick)
    step(1, { pressed: ['awaken'] })
    await check('awakening', p.awakened)
    const potions = p.potions[0]
    step(1, { pressed: ['p1'] })
    await check('flask', until(() => p.state === 'drink'))
    await check('potion', until(() => p.potions[0] < potions))

    g.spawn('armored', 1, true, undefined, Infinity, { x: p.pos.x, z: p.pos.z - 2.2 })
    const mini = g.enemies.find(e => e.kind === 'armored')!
    mini.cool = 0
    await check('field warning', until(() => mini.state === 'wind'))
    await check('field attack', until(() => mini.state === 'active'))
    target.intro = target.stop = target.poise.groggy = 0
    target.mode = 'slam'
    target.pos = target.prev = { x: p.pos.x, z: p.pos.z + 4 }
    bosses.tell(0)
    step(6, {})
    await check('breaker warning', target.state === 'wind')
    await check('breaker attack', until(() => target.state === 'active'))
    return { programs, checkpoints: checks }
  })
  expect(programs).toBeGreaterThan(0)
  await test.info().attach('shader-programs', {
    body: JSON.stringify({ programs, checkpoints }, null, 2),
    contentType: 'application/json',
  })
  for (const [label, count] of Object.entries(checkpoints)) expect.soft(count, label).toBe(programs)
  expect(errors).toEqual([])

  // A stalled frame at a high time scale still has a bounded simulation budget.
  await page.evaluate(() => {
    window.__game.setTimeScale(8)
    window.propReview.resume()
    const until = performance.now() + 200
    while (performance.now() < until) { /* simulate a main-thread stall */ }
  })
  await expect.poll(() => page.evaluate(() => window.effectReview.inspect().maxTicks)).toBe(4)
})
