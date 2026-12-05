import { test, expect } from '@playwright/test'
import type {} from '../../src/main'

test('실사 에셋, 저장한 품질, 그레이박스와 다운로드 실패 복구', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if(m.type() === 'error') errors.push(m.text()) })
  await page.goto('/?nolock=1')
  await expect.poll(() => page.evaluate(() => window.__game?.getState().graphics.mode)).toBe('fortress')
  await page.getByRole('button',{name:'클릭해서 시작'}).click()
  await page.getByRole('button',{name:'설정',exact:true}).click()
  await page.getByLabel('품질 자동 조절').uncheck()
  for (const quality of ['low','medium','high']) {
    await page.getByLabel('그래픽 품질').selectOption(quality)
    await expect.poll(() => page.evaluate(() => window.__game.getState().graphics.quality)).toBe(quality)
  }
  await page.reload()
  await expect.poll(() => page.evaluate(() => window.__game?.getState().graphics.quality)).toBe('high')
  await page.goto('/?gfx=graybox&nolock=1')
  await expect.poll(() => page.evaluate(() => window.__game?.getState().graphics.mode)).toBe('graybox')
  expect(errors).toEqual([])
  // Deliver a malformed body with HTTP 200 so a network failure message from the
  // browser itself does not mask a renderer exception.
  // The build serves a gzip copy first, so damage both names.
  await page.route(/\/assets\/court\.glb(\.gz)?$/, route => route.fulfill({status:200,body:'damaged glTF'}))
  await page.goto('/?nolock=1')
  await expect.poll(() => page.evaluate(() => window.__game?.getState().graphics.mode)).toBe('graybox')
  // The player is told why the screen is plain and can retry or carry on.
  await expect(page.locator('#art-failed')).toBeVisible()
  await page.locator('#art-failed [data-dismiss]').click()
  await expect(page.locator('#art-failed')).toBeHidden()
  await page.getByRole('button',{name:'클릭해서 시작'}).click()
  await page.getByRole('button',{name:'출전'}).click()
  await expect.poll(() => page.evaluate(() => window.__game.getState().tick)).toBeGreaterThan(30)
  expect(errors).toEqual([])
})
