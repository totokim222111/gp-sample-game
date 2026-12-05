import { expect, test, type Page } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import sharp, { type OverlayOptions } from 'sharp'
import type { Input } from '../../src/core/input'
import type {} from '../../src/main'

const step = (page: Page, ticks: number, input: Partial<Input> = {}) =>
  page.evaluate(([n, command]) => window.stepReview(n, command), [ticks, input] as const)

type Target = 'houndmaster' | 'armored' | 'stalker' | 'breaker'
async function setup(page: Page, target: Target) {
  await page.evaluate(target => {
    window.__game.restart()
    window.__game.deploy()
    const g = window.propReview.world(), p = g.player
    g.objects.items = g.objects.items.filter(o => o.kind === 'rock').slice(0, 1)
    p.pos = p.prev = { x: 0, z: -8 }
    if (target === 'houndmaster' || target === 'armored') {
      g.spawn(target)
      const e = g.enemies.find(e => e.kind === target)!
      g.enemies = [e]
      e.pos = e.prev = { x: 0, z: -5.4 }
      e.yaw = Math.PI
      e.wind = 120
      e.set('wind')
    } else {
      g.spawnBoss(target)
      const b = g.boss!
      b.pos = b.prev = { x: 0, z: -5.4 }
      b.yaw = b.prevYaw = Math.PI
      b.intro = 0
      window.bossReview.tell(0)
      b.wind = 120
    }
    if (target === 'breaker') window.armyReview.look([8.15, 3.7, -9.7], [0, 2.45, -6.55], 47)
    else window.armyReview.look([4.85, 2.95, -9.1], [0, 1.38, -6.7], 44)
  }, target)
}

const read = (page: Page) => page.evaluate(() => {
  const g = window.propReview.world(), p = g.player, e = g.boss ?? g.enemies[0]
  return {
    stop: p.stop, slow: p.impactClock.slow, action: p.state, age: p.age,
    hp: e.hp, state: e.state, stagger: e.stagger, recoil: e.recoil,
    rim: e.armorRim(g.tick), armor: e.hasArmor(g.tick), poise: e.poise.value,
    broken: g.events.some(event => event.kind === 'armorBreak'),
    shake: g.events.some(event => event.kind === 'shake'),
  }
})

async function pressUntilHit(page: Page, key: 'light' | 'heavy') {
  const contact = await page.evaluate(key => {
    const g = window.propReview.world(), target = g.boss ?? g.enemies[0], hp = target.hp
    window.stepReview(1, { pressed: [key] })
    for (let i = 0; i < 100 && target.hp >= hp; i++) window.stepReview(1, {})
    return target.hp < hp
  }, key)
  expect(contact, '공격이 대상에 닿는다').toBe(true)
  return read(page)
}

async function heavy2(page: Page, crit = false) {
  await page.evaluate(crit => {
    const p = window.propReview.world().player
    p.attributes.crit = crit ? 1 : 0
    p.chain = 2
    p.chainUntil = Infinity
  }, crit)
  return pressUntilHit(page, 'heavy')
}

async function sheet(panels: Buffer[]) {
  const labels = ['강2에 경직된 사냥개 조련사', '평타에 움찔한 쌍검 추적자',
    '성문 파쇄자의 기본 슈퍼아머', '퓨리에 깨진 슈퍼아머']
  const overlays: OverlayOptions[] = []
  for (const [i, input] of panels.entries()) {
    const x = 24 + (i % 2) * 1944, y = 24 + Math.floor(i / 2) * 1156
    overlays.push({ input: { text: { text: '<span foreground="#e6e4d9">' + labels[i] + '</span>',
      font: 'Malgun Gothic 25', rgba: true, dpi: 96 } }, left: x, top: y })
    overlays.push({ input, left: x, top: y + 44 })
  }
  await mkdir('art/previews/a2', { recursive: true })
  await sharp({ create: { width: 3912, height: 2328, channels: 3, background: '#20211f' } })
    .composite(overlays).png().toFile('art/previews/a2/hit-reactions.png')
}

for (const query of ['', '&hero=classic', '&gfx=graybox']) {
  test('A2 타격·경직·슈퍼아머·기물 ' + (query || '기본'), async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
    const preview = !query && process.env.A2_PREVIEW === '1'
    if (preview) await page.setViewportSize({ width: 1920, height: 1080 })
    await page.addInitScript(() =>
      localStorage.setItem('courtyard.graphics.v1', JSON.stringify({ quality: 'medium', auto: false })))
    await page.goto('/?review=1&nolock=1&seed=817' + query)
    await page.getByRole('button', { name: '클릭해서 시작' }).click()
    await step(page, 0)
    await page.evaluate(() => {
      const api = window.__game
      api.setTuning('director.initial', 0)
      api.setTuning('director.spawnRate', 0)
      api.setTuning('player.crit', 0)
      api.deploy()
      api.setGod(true)
    })
    if (preview) await page.evaluate(() => {
      window.__game.setTuning('feel.blurFury', 0)
      window.__game.setTuning('feel.blurHit', 0)
    })
    if (!query.includes('graybox')) {
      await expect.poll(() => page.evaluate(() => window.bossReview.pose().every(s => s.model === 'armored'))).toBe(true)
    }
    const panels: Buffer[] = []
    const capture = async () => {
      if (preview) {
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
        panels.push(await page.screenshot({ animations: 'disabled' }))
      }
    }

    await setup(page, 'houndmaster')
    expect(await pressUntilHit(page, 'light')).toMatchObject({ state: 'wind', stagger: 0, recoil: 12, stop: 3 })
    await setup(page, 'houndmaster')
    const mini = await heavy2(page)
    expect(mini).toMatchObject({ action: 'heavy2', state: 'chase', stagger: 14, stop: 7, slow: 3, shake: false })
    if (!query.includes('graybox')) {
      await expect.poll(() => page.evaluate(() => window.effectReview.inspect().warnings)).toBe(0)
    }
    await step(page, 7)
    expect(await read(page)).toMatchObject({ age: mini.age, shake: true, stagger: 14 })
    await step(page, 1)
    expect(await read(page)).toMatchObject({ age: mini.age + .5, stagger: 13.5, slow: 2 })
    await step(page, 4)
    await step(page, 6)
    await capture()
    await setup(page, 'armored')
    expect(await heavy2(page, true)).toMatchObject({ armor: false, broken: true, stagger: 30, poise: 52.5 })
    await setup(page, 'armored')
    await page.evaluate(() => { window.propReview.world().player.attributes.crit = 1 })
    expect(await pressUntilHit(page, 'heavy')).toMatchObject({ action: 'heavy1', armor: true, poise: 30 })
    expect(await pressUntilHit(page, 'heavy')).toMatchObject({ action: 'fury', armor: false, broken: true, stagger: 30 })
    await setup(page, 'armored')
    await page.evaluate(() => window.reviewEncounter('prop'))
    await step(page, 40, { pressed: ['use'] })
    expect(await pressUntilHit(page, 'heavy')).toMatchObject({ action: 'slam', armor: false, broken: true, stagger: 30 })

    await setup(page, 'stalker')
    await page.evaluate(() => { window.propReview.world().player.attributes.crit = 0 })
    expect(await pressUntilHit(page, 'light')).toMatchObject({ state: 'wind', stagger: 0, recoil: 16, stop: 4, slow: 2 })
    await step(page, 9)
    await capture()
    await setup(page, 'stalker')
    expect(await heavy2(page, true)).toMatchObject({ state: 'chase', stagger: 16, poise: 52.5, stop: 11 })

    await setup(page, 'breaker')
    expect(await read(page)).toMatchObject({ armor: true, rim: .5 })
    if (preview) await page.evaluate(() => window.propReview.world().boss!.set('chase'))
    await capture()
    if (preview) await page.evaluate(() => {
      window.bossReview.tell(0)
      window.propReview.world().boss!.wind = 120
    })
    expect(await heavy2(page, true)).toMatchObject({ state: 'wind', armor: true, stagger: 0, poise: 52.5 })
    const fury = await pressUntilHit(page, 'heavy')
    expect(fury).toMatchObject({ action: 'fury', armor: false, rim: 0, stagger: 40, stop: 11, slow: 5, broken: true })
    await step(page, 23)
    await capture()

    await setup(page, 'breaker')
    await page.evaluate(() => {
      window.propReview.world().player.attributes.crit = 0
      window.reviewEncounter('prop')
    })
    await step(page, 40, { pressed: ['use'] })
    expect(await page.evaluate(() => window.propReview.world().player.carrying)).toBe(true)
    expect(await pressUntilHit(page, 'heavy')).toMatchObject({ action: 'slam', stagger: 40, armor: false, broken: true })
    if (preview) await sheet(panels)
    expect(errors).toEqual([])
  })
}
