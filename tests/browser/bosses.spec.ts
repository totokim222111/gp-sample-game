import { expect, test } from '@playwright/test'
import type {} from '../../src/main'
import { bossDefinitions, type BossId } from '../../src/data/bosses'

for (const type of Object.keys(bossDefinitions) as BossId[]) {
  const name = bossDefinitions[type].name
  test(name + ' 소환·등장·국면 전환과 자동 조작', async ({ page }, info) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
    await page.goto('/?debug=1&nolock=1&seed=55')
    await page.getByRole('button', { name: '클릭해서 시작' }).click()
    await page.evaluate(() => {
      const api = window.__game
      api.setGod(true)
      api.unlockAll()
      api.selectStage(1, 10)
      api.deploy()
    })
    await page.getByText('조절 패널', { exact: true }).click()
    await page.getByRole('button', { name: /적 소환$/ }).click()
    await page.getByRole('button', { name: name + ' 소환', exact: true }).click()
    await expect(page.locator('#bossIntro')).toHaveText(name)
    await expect(page.locator('#bossName')).toHaveText(name)
    await page.screenshot({ path: info.outputPath(type + '-intro.png') })
    await expect(page.locator('#bossbar .meter')).toHaveCount(2)
    await page.getByRole('button', { name: '보스 2국면으로', exact: true }).click()
    expect(await page.evaluate(() => window.__game.getState().bosses[0])).toMatchObject({ type, second: true })
    await page.getByText('조절 패널', { exact: true }).click()
    await page.evaluate(() => { window.__game.setAutoplay(true); window.__game.setTimeScale(2) })
    await page.waitForFunction(() => window.__game.getState().timeSec >= 8)
    await page.screenshot({ path: info.outputPath(type + '.png') })
    expect(errors).toEqual([])
  })
}

test('승천 15의 3막 두 보스 체력·경직 표시', async ({ page }) => {
  await page.goto('/?debug=1&nolock=1&seed=32')
  await page.getByRole('button', { name: '클릭해서 시작' }).click()
  await page.evaluate(() => {
    const g = window.__game
    g.unlockAll()
    g.selectStage(1, 15)
    g.deploy()
    g.setGod(true)
  })
  await page.getByText('조절 패널', { exact: true }).click()
  const next = page.getByRole('button', { name: '다음 막으로', exact: true })
  await next.click()
  await next.click()
  await page.evaluate(() => window.__game.skipToBoss())
  await expect(page.locator('#bossbar .boss-row')).toHaveCount(2)
  await expect(page.locator('#bossbar .meter')).toHaveCount(4)
  const bosses = await page.evaluate(() => window.__game.getState().bosses)
  expect(new Set(bosses.map((b) => b.type)).size).toBe(2)
  expect(await page.locator('#bossbar b').allTextContents()).toEqual(bosses.map((b) => bossDefinitions[b.type].name))
})
