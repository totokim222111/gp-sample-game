import { test, expect } from '@playwright/test'
import type {} from '../../src/main'

test('조절 패널에서 변경한 체력의 저장, 재로드와 JSON 내보내기', async ({ page }) => {
  await page.goto('/?debug=1&nolock=1')
  await page.getByText('조절 패널', { exact: true }).click()
  await page.getByRole('button', { name: /창술사$/ }).click()
  const hp = page.getByRole('textbox', { name: '체력', exact: true })
  await hp.fill('1234')
  await hp.press('Enter')
  await expect.poll(() => page.evaluate(() => window.__game.getState().player.maxHp)).toBe(1234)
  await page.getByText('브라우저에 저장', { exact: true }).click()
  const pending = page.waitForEvent('download')
  await page.getByText('수치 내보내기', { exact: true }).click()
  const file = await pending
  const chunks: Buffer[] = []
  for await (const chunk of (await file.createReadStream())!) chunks.push(Buffer.from(chunk))
  expect(JSON.parse(Buffer.concat(chunks).toString('utf8')).player.hp).toBe(1234)
  await page.reload()
  await expect.poll(() => page.evaluate(() => window.__game?.getState().player.maxHp)).toBe(1234)
})
