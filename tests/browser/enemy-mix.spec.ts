import { expect, test } from '@playwright/test'
import type {} from '../../src/main'

test('조절 패널의 일반몹 8종과 섞어 소환한 자동 조작이 60초를 넘긴다', async ({ page }, info) => {
  page.setDefaultTimeout(10000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.goto('/?debug=1&nolock=1&seed=44')
  await page.getByRole('button', { name: '클릭해서 시작' }).click()
  await page.evaluate(() => {
    const g = window.__game
    g.setGod(true)
    g.setTuning('director.spawnMin', 10)
    g.setTuning('director.spawnMax', 15)
    g.setTuning('director.initial', 0)
    g.setTuning('director.spawnRate', 0)
  })
  await page.getByRole('button', { name: '출전', exact: true }).click()
  await page.getByText('조절 패널', { exact: true }).click()
  await page.getByRole('button', { name: /적 소환$/ }).click()
  for (const label of [
    '방패병',
    '돌격병',
    '화약병',
    '그물꾼',
    '북잡이',
    '광전사',
    '기름 단지병',
    '장창병 대열',
  ])
    await page.getByRole('button', { name: new RegExp(label + ' 소환$') }).click()
  const kinds = ['shield', 'charger', 'powder', 'net', 'drummer', 'berserker', 'oil', 'pike'] as const
  const counts = await page.evaluate(() => window.__game.getState().enemies)
  for (const kind of kinds) expect(counts[kind], kind).toBeGreaterThanOrEqual(kind === 'pike' ? 3 : 1)
  await page.getByText('조절 패널', { exact: true }).click()
  await page.evaluate((kinds) => {
    const g = window.__game
    for (const kind of kinds) g.spawn(kind, kind === 'pike' ? 2 : 5)
    g.setTuning('director.initial', 30)
    g.setTuning('director.spawnRate', 2.8)
    g.setAutoplay(true)
  }, kinds)
  await page.waitForFunction(() => window.__game.getState().timeSec >= 7)
  await page.screenshot({ path: info.outputPath('일반몹 혼합.png') })
  await page.evaluate(() => window.__game.setTimeScale(8))
  await page.waitForFunction(() => window.__game.getState().timeSec >= 65, undefined, { timeout: 30000 })
  expect(await page.evaluate(() => window.__game.getState().phase)).toBe('play')
  expect(errors).toEqual([])
})
