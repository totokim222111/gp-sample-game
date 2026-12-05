import { expect, test } from '@playwright/test'
import type {} from '../../src/main'

test('조절 패널에서 중간보스 4종을 소환하고 자동 조작이 65초 동안 진행된다', async ({ page }, info) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await page.goto('/?debug=1&nolock=1&seed=71')
  await page.getByRole('button', { name: '클릭해서 시작' }).click()
  await page.evaluate(() => {
    const g = window.__game
    g.setGod(true)
    g.setTuning('director.spawnMin', 9)
    g.setTuning('director.spawnMax', 13)
  })
  await page.getByRole('button', { name: '출전', exact: true }).click()
  await page.getByText('조절 패널', { exact: true }).click()
  await page.getByRole('button', { name: /적 소환$/ }).click()
  for (const label of ['철퇴병', '사냥개 조련사', '탑방패 대장', '포격 기술자'])
    await page.getByRole('button', { name: label + ' 소환', exact: true }).click()
  expect(await page.evaluate(() => window.__game.getState().enemies)).toMatchObject({
    mace: 1, houndmaster: 1, hound: 3, tower: 1, gunner: 1,
  })
  await expect.poll(() => page.evaluate(() => window.__game.getState().enemies.mortar)).toBe(1)
  await page.getByText('조절 패널', { exact: true }).click()
  await page.evaluate(() => window.__game.setAutoplay(true))
  await page.waitForFunction(() => window.__game.getState().timeSec >= 6)
  await page.screenshot({ path: info.outputPath('중간보스 혼합.png') })
  await page.evaluate(() => window.__game.setTimeScale(8))
  await page.waitForFunction(() => window.__game.getState().timeSec >= 65, undefined, { timeout: 45000 })
  expect(await page.evaluate(() => window.__game.getState().phase)).toBe('play')
  expect(errors).toEqual([])
})
