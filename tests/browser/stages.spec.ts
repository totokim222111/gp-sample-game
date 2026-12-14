import { expect, test } from '@playwright/test'
import type {} from '../../src/main'

test('1막은 보스 3회 격파로 즉시 종료하고 2막만 해금한다', async ({ page }, info) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.goto('/?nolock=1&seed=142&review=1&gfx=graybox', { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: '클릭해서 시작' }).click()
  await page.getByRole('button', { name: '1. 무너진 변경 요새' }).click()
  const ascension = page.getByRole('combobox', { name: '승천 단계' })
  await page.setViewportSize({ width: 390, height: 760 })
  await expect(page.getByRole('button', { name: '출전' })).toBeInViewport()
  expect(await page.locator('.destination').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  )
  await page.screenshot({ path: info.outputPath('출전지 작은 화면.png') })
  await page.setViewportSize({ width: 1280, height: 720 })
  await ascension.selectOption('0')
  await expect(ascension.locator('[value="1"]')).toBeDisabled()
  await expect(page.getByRole('button', { name: /가라앉은 수로/ })).toBeDisabled()
  await page.evaluate(() => {
    window.__game.setGod(true)
    window.__game.setTuning('player.attack', 30000)
    window.stepReview(0, {})
  })
  await page.getByRole('button', { name: '출전' }).click()
  const progress = page.locator('#next-boss')
  const finishGate = (ticks: number) => page.evaluate((n) => {
    const g = window.propReview.world()
    const start = g.enemies.length
    g.spawn('grunt', g.progress.remaining)
    for (const enemy of g.enemies.slice(start)) g.kill(enemy)
    window.stepReview(n, {})
  }, ticks)
  for (let act = 1; act <= 3; act++) {
    await expect(page.locator('#act')).toHaveText('1막 · ' + act + '/3')
    for (let i = 0; i < 3; i++) {
      const remaining = await page.evaluate(() => window.__game.getState().progress.remaining)
      expect(remaining).toBeGreaterThan(0)
      await expect(progress).toHaveText(`중간보스 ${i}/3 · ${remaining}마리 남음`)
      await finishGate(i ? 180 : 1)
      if (!i) await expect(page.locator('#gate-notice')).toHaveText('중간보스 문 돌파')
      if (i === 2) await expect(progress).toHaveText('중간보스 2/3 · 전투 중')
      await page.evaluate((prepareDuel) => {
        const g = window.propReview.world()
        const mini = g.progress.mini!
        if (prepareDuel) {
          for (const enemy of g.normalEnemies) g.kill(enemy)
          g.director.credit = 0
        }
        for (const enemy of g.enemies) if (enemy.owner === mini && enemy.hp > 0) g.kill(enemy)
        g.kill(mini)
        window.stepReview(1, {})
      }, act === 3 && i === 2)
    }
    await expect(progress).toHaveText('보스까지 50마리 남음')
    if (act === 3) {
      await page.evaluate(() => {
        const g = window.propReview.world()
        g.spawn('grunt', 11)
        for (const enemy of g.normalEnemies) {
          enemy.pos = enemy.prev = { x: g.player.pos.x, z: g.player.pos.z - 28 }
          enemy.stop = 500
        }
      })
    }
    await finishGate(1)
    await expect(page.locator('#gate-notice')).toHaveText('보스 문 돌파')
    if (act === 3) {
      await expect(progress).toHaveText('남은 졸개 11마리')
      await expect(page.locator('#stragglers span:visible')).toHaveCount(0)
      await page.evaluate(() => {
        const g = window.propReview.world()
        for (const enemy of g.normalEnemies.slice(1)) g.kill(enemy)
        window.stepReview(1, {})
      })
      await expect(progress).toHaveText('남은 졸개 1마리')
      await expect(page.locator('#stragglers span:visible')).toHaveCount(1)
      await page.screenshot({ path: info.outputPath('3막 남은 졸개.png') })
      await page.evaluate(() => {
        const g = window.propReview.world()
        g.kill(g.normalEnemies[0])
        window.stepReview(1, {})
      })
    }
    await expect(progress).toHaveText(act === 3 ? '보스전 · 남은 졸개 0마리' : '보스전')
    await page.evaluate(() => {
      const g = window.propReview.world()
      const b = g.boss!
      b.intro = 0
      b.hp = 1
      b.pos = b.prev = { x: g.player.pos.x, z: g.player.pos.z + 1.7 }
      b.stop = 50
      window.stepReview(40, { pressed: ['light'] })
    })
    expect(await page.evaluate(() => window.__game.getState().act)).toBe(Math.min(3,act+1))
  }
  await expect(page.locator('#breakthrough')).toBeHidden()
  await expect(page.getByRole('heading', { name: '1막 돌파' })).toBeVisible()
  const clearTick = await page.evaluate(() => window.__game.getState().clearedAt)
  expect(clearTick).toBeGreaterThan(0)
  console.log(`1막부터 돌파까지 ${clearTick}틱`)
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('courtyard.profile')!))
  expect(saved.highestClear[1]).toBe(0)
  expect(saved.firstRewards).toEqual(['1/0'])
  expect(saved.inventory.length).toBeGreaterThanOrEqual(10)
  expect(saved.inventory.every((item:{tier:number})=>item.tier===0)).toBe(true)
  for (const label of [
    '처치 점수',
    '기술 보너스',
    '돌파 점수',
    '단계 기록 갱신',
    '가라앉은 수로 해금',
  ])
    await expect(page.locator('.result-score')).toContainText(label)
  await page.screenshot({ path: info.outputPath('돌파 결과.png') })
  const final = await page.evaluate(() => window.__game.getState())
  expect(final.score).toBeGreaterThan(25000)
  expect(final.meta.inventoryCount + final.meta.overflowCount).toBe(final.run.lootCount)
  await page.getByRole('button', { name: '준비 화면으로' }).click()
  await expect(ascension.locator('[value="1"]')).toBeDisabled()
  await expect(page.locator('[data-act="stage/2"]')).toHaveAttribute('aria-pressed','true')
  await expect(page.getByRole('button', { name: /가라앉은 수로/ })).toBeEnabled()
  await expect(page.getByRole('button', { name: /얼어붙은 고갯길/ })).toBeDisabled()
  page.once('dialog', (dialog) => dialog.accept())
  await page.reload()
  await page.getByRole('button', { name: '클릭해서 시작' }).click()
  await expect(ascension).toHaveValue('0')
  await expect(page.locator('.prize')).toContainText('장비 Lv.3')
  expect(await page.evaluate(()=>window.__game.selectStage(1,1))).toBe(false)
  expect(errors).toEqual([])
})
