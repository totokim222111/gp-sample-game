import { test, expect } from '@playwright/test'
import type {} from '../../src/main'
test('준비 · 일시정지 · 적과 보스 등장 · 결과', async ({ page }, info) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/?nolock=1&seed=44')
  await expect(page.getByRole('button', { name: '클릭해서 시작' })).toBeVisible()
  await page.screenshot({ path: info.outputPath('시작.png') })
  await page.getByRole('button', { name: '클릭해서 시작' }).click()
  await expect(page.getByRole('heading', { name: '준비 화면' })).toBeVisible()
  await page.getByRole('button', { name: '출전' }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: '일시정지' })).toBeVisible()
  await page.getByRole('button', { name: '계속하기' }).click()
  await page.evaluate(() => {
    const g = window.__game
    g.setGod(true)
    g.setAutoplay(true)
    g.setTimeScale(5)
    g.spawn('mace')
    g.setTuning('director.rangedStart', 2)
  })
  await expect
    .poll(() => page.evaluate(() => {
      const { armored, mace, houndmaster, tower, gunner } = window.__game.getState().enemies
      return armored + mace + houndmaster + tower + gunner
    }))
    .toBeGreaterThan(0)
  await expect
    .poll(() =>
      page.evaluate(() => {
        const { thrower, net, oil } = window.__game.getState().enemies
        return thrower + net + oil
      }),
    )
    .toBeGreaterThan(0)
  await page.evaluate(() => {
    window.__game.setTimeScale(1)
    window.__game.skipToBoss()
  })
  await page.waitForSelector('#bossIntro:visible', { timeout: 30000 })
  await page.screenshot({ path: info.outputPath('보스.png') })
  await page.evaluate(() => {
    const g = window.__game
    g.setAutoplay(false)
    g.setGod(false)
    g.setTuning('player.hp', 1)
    g.setTimeScale(8)
  })
  await expect(page.getByRole('heading', { name: '전투 결과' })).toBeVisible({ timeout: 45000 })
  await expect(page.getByRole('columnheader', { name: '최고 기록' })).toBeVisible()
  await page.getByRole('button', { name: '준비 화면으로' }).click()
  await page.getByRole('button', { name: '출전' }).click()
  expect(await page.evaluate(() => window.__game.getState().kills)).toBe(0)
  expect(errors).toEqual([])
})
test('준비부터 무중단 전투 60초, 보상 저장과 성장 후 재출전, 졸개 140마리', async ({ page }, info) => {
  const errors: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/?nolock=1&seed=44')
  await page.getByRole('button', { name: '클릭해서 시작' }).click()
  await expect(page.getByRole('heading', { name: '준비 화면' })).toBeVisible()
  await expect(page.locator('.bag > *')).toHaveCount(40)
  await page.screenshot({ path: info.outputPath('빈 준비 화면.png') })
  await page.evaluate(() => {
    window.__game.setGod(true)
    window.__game.setAutoplay(true)
    window.__game.setTuning('growth.gruntDrop', 0.055)
  })
  await page.getByRole('button', { name: '출전' }).click()
  await page.evaluate(() => {
    const screen = document.getElementById('screen')!
    const observed = document.createElement('output')
    observed.id = 'interruption-count'
    observed.value = '0'
    observed.hidden = true
    document.body.append(observed)
    new MutationObserver((records) => {
      for (const entry of records) {
        if ((entry.attributeName === 'hidden' && entry.oldValue !== null) || !screen.hidden) {
          observed.value = String(Number(observed.value) + 1)
        }
      }
    }).observe(screen, { attributes: true, attributeFilter: ['hidden'], attributeOldValue: true })
  })
  await page.waitForFunction(() => window.__game?.getState().tick > 0)
  const before = await page.evaluate(() => window.__game.getState())
  await page.waitForTimeout(60_000)
  await expect
    .poll(() => page.evaluate(() => window.__game.getState().timeSec), { timeout: 40_000 })
    .toBeGreaterThanOrEqual(60)
  const after = await page.evaluate(() => window.__game.getState())
  expect(after.kills).toBeGreaterThan(before.kills)
  expect(after.phase).toBe('play')
  expect(after.meta.level).toBe(1)
  expect(after.run.xpGained).toBeGreaterThan(0)
  expect(after.run.lootCount).toBeGreaterThan(0)
  expect(await page.locator('#interruption-count').textContent()).toBe('0')
  await page.screenshot({ path: info.outputPath('전투.png') })
  await page.evaluate(() => {
    const g = window.__game
    g.grantLoot(12)
    g.grantXp(380)
    g.setGod(false)
    g.setAutoplay(false)
    g.setTuning('player.hp', 1)
    g.setTimeScale(6)
  })
  await expect(page.getByRole('heading', { name: '전투 결과' })).toBeVisible({ timeout: 30000 })
  const rewards = await page.evaluate(() => window.__game.getState().run)
  expect(rewards.lootCount).toBeGreaterThanOrEqual(12)
  await expect(page.locator('.result-gear details')).toHaveCount(rewards.lootCount)
  await expect(page.locator('.run-rewards')).toContainText(rewards.xpGained.toLocaleString('ko-KR'))
  await expect(page.getByRole('columnheader', { name: '최고 기록' })).toBeVisible()
  await page.screenshot({ path: info.outputPath('결과.png') })
  await page.getByRole('button', { name: '준비 화면으로' }).click()
  await page.evaluate(() => {
    window.__game.setTuning('player.hp', 1000)
    window.__game.setTimeScale(1)
  })
  await page.locator('[data-act="panel/growth"]').click()
  await page.getByRole('button', { name: '힘 점수 더하기' }).click()
  await page.getByRole('button', { name: '체력 점수 더하기' }).click()
  await page.getByRole('button', { name: '체력 점수 빼기' }).click()
  await page.getByRole('button', { name: '전부 되돌리기' }).click()
  await expect.poll(() => page.evaluate(() => window.__game.getState().meta.stats.strength)).toBe(0)
  await page.getByRole('button', { name: '힘 점수 더하기' }).click()
  await page.locator('[data-act="panel/armory"]').click()
  await page
    .locator('.bag')
    .getByRole('button', { name: /창 \d+번$/ })
    .first()
    .click()
  await page.getByRole('button', { name: '창 장착' }).click()
  await page.getByRole('button', { name: '해제', exact: true }).click()
  await page.getByRole('button', { name: '창 장착' }).click()
  const meta = await page.evaluate(() => window.__game.getState().meta)
  expect(meta.stats.strength).toBe(1)
  expect(meta.equipped.spear).not.toBeNull()
  expect(meta.attributes.attack).toBeGreaterThan(102)
  expect(meta.inventoryCount + meta.overflowCount + 1).toBe(rewards.lootCount)
  await page.screenshot({ path: info.outputPath('장비 준비 화면.png') })
  page.once('dialog', (dialog) => dialog.accept())
  await page.reload()
  await page.getByRole('button', { name: '클릭해서 시작' }).click()
  expect(await page.evaluate(() => window.__game.getState().meta)).toEqual(meta)
  await page.getByRole('button', { name: '출전' }).click()
  const deployed = await page.evaluate(() => window.__game.getState())
  expect(deployed.player.attack).toBe(meta.attributes.attack)
  expect(deployed.player.options).toEqual(meta.attributes.bonuses)
  expect(deployed.run).toEqual({ xpGained: 0, lootCount: 0 })
  await page.evaluate(() => {
    const g = window.__game
    g.setAutoplay(false)
    g.setGod(true)
    g.restart()
    g.deploy()
    g.spawn('grunt', 140)
  })
  await page.waitForTimeout(8500)
  expect(await page.evaluate(() => window.__game.getState().phase)).toBe('play')
  const stats = await page.evaluate(async () => {
    const canvas = document.querySelector('canvas')!,
      gl = canvas.getContext('webgl2')!,
      ext = gl.getExtension('WEBGL_debug_renderer_info')
    const gpu = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '확인 불가'
    const start = performance.now(),
      times: number[] = []
    let last = start,
      min = Infinity,
      max = 0
    await new Promise<void>((resolve) => {
      function frame(now: number) {
        times.push(now - last)
        last = now
        const n = window.__game.getState().enemies.grunt
        min = Math.min(n, min)
        max = Math.max(n, max)
        if (now - start < 10_000) requestAnimationFrame(frame)
        else resolve()
      }
      requestAnimationFrame(frame)
    })
    times.sort((a, b) => a - b)
    return {
      frames: times.length,
      seconds: (last - start) / 1000,
      average: (1000 * times.length) / (last - start),
      p95ms: times[Math.floor(times.length * 0.95)],
      p99ms: times[Math.floor(times.length * 0.99)],
      min,
      max,
      gpu,
      width: canvas.width,
      height: canvas.height,
    }
  })
  console.log(
    JSON.stringify({ before: before.kills, after: after.kills, time: after.timeSec, errors, stats }),
  )
  await info.attach('프레임 측정', {
    body: JSON.stringify({ before, after, errors, stats }, null, 2),
    contentType: 'application/json',
  })
  expect(stats.min).toBe(140)
  expect(stats.max).toBe(140)
  expect(errors).toEqual([])
})
