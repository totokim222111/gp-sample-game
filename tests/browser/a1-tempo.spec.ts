import { expect, test, type Page } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import sharp, { type OverlayOptions } from 'sharp'
import type { Input } from '../../src/core/input'
import { moves } from '../../src/data/moves'
import type {} from '../../src/main'

const lights = ['light1', 'light2', 'light3', 'light4'] as const
const poses = [...lights, 'heavy2'] as const
const state = (page: Page) => page.evaluate(() => ({
  ...window.__game.getState(), serial: window.propReview.world().player.serial,
}))
const step = (page: Page, ticks: number, input: Partial<Input> = {}) =>
  page.evaluate(([n, command]) => window.stepReview(n, command), [ticks, input] as const)

async function deploy(page: Page, speed: number, query: string) {
  await page.addInitScript(() => localStorage.setItem('courtyard.graphics.v1', JSON.stringify({quality:'medium',auto:false})))
  await page.goto('/?review=1&nolock=1&seed=817' + query)
  await expect.poll(() => page.evaluate(() => window.__game?.getState().graphics.hero))
    .toBe(query.includes('graybox') ? 'mannequin' : 'lancer')
  await page.getByRole('button', { name: '클릭해서 시작' }).click()
  await page.evaluate(speed => {
    window.stepReview(0)
    const api = window.__game
    api.setTuning('director.initial', 0)
    api.setTuning('director.spawnRate', 0)
    api.setTuning('player.crit', 0)
    api.setTuning('player.attackSpeed', speed)
  }, speed)
  await expect(page.locator('.attributes div').filter({ hasText: '공격속도' })).toContainText(`+${speed}%`)
  await page.evaluate(() => {
    window.__game.deploy()
    const g = window.propReview.world()
    g.enemies.length = g.objects.items.length = 0
    g.cameraYaw = 0
    g.player.pos = g.player.prev = { x: 0, z: -8 }
  })
}

for (const [speed, query] of [[0, ''], [100, ''], [100, '&hero=classic'], [100, '&gfx=graybox']] as const) {
  test(`평타 4타와 선풍의 판정·재생 +${speed}% ${query || '기본 모델'}`, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
    await deploy(page, speed, query)
    const rate = 1 + speed / 100
    const elapsed = (n: number) => Math.ceil(n / rate)
    let serial = (await state(page)).serial
    await step(page, 1, { pressed: ['light'] })
    for (const [i, a] of lights.entries()) {
      const m = moves[a]
      const wind = elapsed(m.wind)
      await step(page, wind - 1)
      const ready = await state(page)
      expect([ready.player.state, ready.serial]).toEqual([a, serial])
      expect(ready.graphics.motionTick).toBeLessThan(m.wind)
      await step(page, 1)
      const hit = await state(page)
      expect([hit.player.state, hit.serial, hit.graphics.motion]).toEqual([a, ++serial, a])
      expect(hit.graphics.motionTick).toBeCloseTo(wind * rate)
      const link = elapsed(m.link)
      await step(page, link - wind - 1)
      await step(page, 1, i === 3 ? { pressed: ['heavy'], held: true } : { pressed: ['light'] })
    }
    const spin = moves.heavy4
    expect((await state(page)).player.state).toBe('heavy4')
    for (let i = 1, last = 0; i <= 3; i++) {
      const at = elapsed(spin.wind + (i - 1) * spin.interval)
      await step(page, at - last - 1, { held: true, move: { x: 0, z: 1 } })
      expect((await state(page)).serial).toBe(serial)
      await step(page, 1, { held: true, move: { x: 0, z: 1 } })
      const hit = await state(page)
      expect(hit.serial).toBe(++serial)
      const clip = query.includes('graybox') ? hit.player.age :
        spin.wind + (at * rate - spin.wind) % (2 * spin.interval)
      expect(hit.graphics.motionTick).toBeCloseTo(clip)
      last = at
    }
    await step(page, elapsed(spin.interval) - 1, { held: true })
    await page.evaluate(() => {
      window.reviewEncounter('target')
      const e = window.propReview.world().enemies.at(-1)!
      e.hp = 10000
      e.stop = 120
    })
    await step(page, 1, { held: true })
    const contact = await state(page)
    expect(contact.serial).toBe(serial + 1)
    expect(contact.player.hitStop).toBe(0)
    expect(await page.evaluate(() => window.propReview.world().enemies.at(-1)!.hp)).toBeLessThan(10000)
    expect(errors).toEqual([])
  })
}

test('A1 게임 화면의 평1~평4와 강2 자세 시트', async ({ page }) => {
  test.skip(process.env.A1_PREVIEW !== '1', '검수 이미지 출력은 A1_PREVIEW=1로 실행')
  await page.setViewportSize({ width: 1280, height: 720 })
  await deploy(page, 0, '')
  const width = 448, height = 352, margin = 20, gap = 10, label = 96, top = 60
  const panels: OverlayOptions[] = []
  const text = (value: string, left: number, y: number, size: number) =>
    panels.push({ input: { text: { text: `<span foreground="#e3dfd4">${value}</span>`,
      font: `Malgun Gothic ${size}`, rgba: true, dpi: 96 } }, left, top: y })
  const headings = ['준비 끝', '타격', '후딜 중간']
  for (const [i, heading] of headings.entries()) text(heading, label + i * (width + gap), 18, 18)
  for (const [row, a] of poses.entries()) {
    const y = top + row * (height + gap)
    const m = moves[a]
    await page.evaluate(a => {
      const g = window.propReview.world(), p = g.player
      p.pos = p.prev = { x: -2, z: -6 }
      p.set('idle')
      p.chain = a.startsWith('light') ? Number(a.slice(-1)) - 1 : 2
      p.chainUntil = Infinity
    }, a)
    await step(page, 1, { pressed: [a === 'heavy2' ? 'heavy' : 'light'] })
    text(a === 'heavy2' ? '강2' : `평${row + 1}`, margin, y + height / 2 - 15, 21)
    const marks = [m.wind - 1, m.wind + Math.floor(m.active / 2), m.wind + m.active + Math.floor(m.recovery / 2)]
    for (const [i, age] of marks.entries()) {
      await step(page, age - (marks[i - 1] ?? 0))
      expect((await state(page)).graphics.motionTick).toBeCloseTo(age)
      await page.evaluate(({ angle, jump }) => {
        window.frameLancerReview(angle, 6.6, 2.25, jump ? 1.3 : 1.05)
      }, { angle: [2.27, 2.25, 2.48, 2.0, 2.15][row], jump: a === 'light4' })
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      const input = await page.screenshot({ clip: { x: (1280 - width) / 2, y: (720 - height) / 2, width, height } })
      panels.push({ input, left: label + i * (width + gap), top: y })
    }
  }
  await mkdir('art/previews/a1', { recursive: true })
  await sharp({ create: { width: label + 3 * width + 2 * gap + margin,
    height: top + 5 * height + 4 * gap + margin, channels: 3, background: '#242620' } })
    .composite(panels).png().toFile('art/previews/a1/light-combo-poses.png')
})
