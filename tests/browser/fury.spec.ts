import { test, expect, type Page } from '@playwright/test'
import type {} from '../../src/main'

const state = (page: Page) => page.evaluate(() => window.__game.getState().player)
async function approach(page: Page, lock: boolean) {
  await page.addInitScript(() => {
    localStorage.setItem(
      'courtyard.tuning.v3',
      JSON.stringify({
        'director.initial': 0,
        'director.spawnRate': 0,
        'director.bossPeriod': 210,
        'boss.intro': 0,
        'boss.speed': 0,
        'boss.charge.minAscension': 21,
        // The breaker picks its swings at random now, so the other two are switched off
        // to keep it a stationary target that only ever winds up the endless sweep.
        'boss.slam.minAscension': 21,
        'boss.triple.minAscension': 21,
        'boss.sweep.wind': 6000,
        'player.crit': 1,
      }),
    )
    window.addEventListener('contextmenu', (event) => {
      if (event.isTrusted) document.body.dataset.contextMenu = String(event.defaultPrevented)
    })
  })
  await page.goto('/?seed=21' + (lock ? '' : '&nolock=1'))
  await page.evaluate(() => {
    const observer = new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes)
          if (node instanceof Element && node.matches('.damage.fury')) {
            document.body.dataset.furyDamage = 'true'
            observer.disconnect()
            return
          }
    })
    observer.observe(document.body, { childList: true })
  })
  await page.getByRole('button', { name: '클릭해서 시작' }).click()
  await page.getByRole('button', { name: '출전' }).click()
  await page.evaluate(() => window.__game.spawnBoss('breaker'))
  if (lock) await page.waitForFunction(() => document.pointerLockElement?.id === 'arena')
  else expect(await page.evaluate(() => document.pointerLockElement)).toBeNull()
  await page.waitForFunction(() => !!window.__game.getState().boss)
  await page.keyboard.down('KeyW')
  await page.keyboard.down('ShiftLeft')
  await page.waitForFunction(() => window.__game.getState().player.pos.z > 9.35)
  await page.keyboard.up('ShiftLeft')
  await page.keyboard.up('KeyW')
  await page.waitForFunction(() => window.__game.getState().player.state === 'idle')
  if (!lock) await page.mouse.move(840, 375)
}
async function chain(page: Page, stage: number) {
  if (!stage) return
  // Leave room for Playwright to observe each short active window on a busy runner.
  await page.evaluate(() => window.__game.setTimeScale(0.5))
  for (let i = 1; i <= stage; i++) {
    await page.mouse.down({ button: 'left' })
    await page.mouse.up({ button: 'left' })
    await page.waitForFunction((n) => {
      const p = window.__game.getState().player
      return p.state === 'light' + n && p.age >= [0, 15, 16, 18, 21][n]
    }, i, { timeout: 12000 })
  }
  await page.evaluate(() => window.__game.setTimeScale(1))
}
const retap = async (page: Page) => {
  await page.mouse.up({ button: 'right' })
  await page.mouse.down({ button: 'right' })
}
for (const lock of [true, false]) {
  const mode = lock ? '포인터 잠금' : '끌기 시점'
  for (const [type, stage, timing] of [
    ['heavy1', 0, '히트스톱'],
    ['heavy1', 0, '선입력'],
    ['heavy2', 2, '후딜'],
    ['heavy3', 3, '지속형'],
    ['heavy4', 4, '지속형'],
    ['heavy1', 0, '좌클릭과 동시 입력'],
    ['dashSmash', 0, '히트스톱'],
  ] as const) {
    test(`${mode} · ${type} · ${timing}에서 퓨리 명중`, async ({ page }, info) => {
      const errors: string[] = []
      page.on('pageerror', (error) => errors.push(error.message))
      page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(msg.text())
      })
      await approach(page, lock)
      await chain(page, stage)
      if (type === 'dashSmash') {
        await page.keyboard.down('KeyW')
        await page.keyboard.down('ShiftLeft')
        await page.waitForFunction(() => window.__game.getState().player.state === 'dash')
      }
      await page.mouse.down({ button: 'right' })
      await page.waitForFunction((type) => window.__game.getState().player.state === type, type)
      if (type === 'dashSmash') {
        await page.keyboard.up('ShiftLeft')
        await page.keyboard.up('KeyW')
      }
      if (timing === '선입력') {
        await page.mouse.up({ button: 'right' })
        await page.waitForFunction(() => {
          const p = window.__game.getState().player
          return p.age >= 4 && p.age < 10 && !p.furyWindowOpen
        })
        await page.mouse.down({ button: 'right' })
      } else {
        await page.waitForFunction(() => window.__game.getState().player.furyWindowOpen)
        if (timing === '후딜') {
          await page.waitForFunction(() => {
            const p = window.__game.getState().player
            return p.state === 'heavy2' && p.age >= 26 && p.age < 56 && p.furyTicks < 63
          })
        } else if (timing === '지속형') {
          // Keep holding through the hit. A new press is required after the freeze.
          await page.waitForFunction((type) => {
            const p = window.__game.getState().player
            return p.state === type && p.hitStop === 0 && p.furyWindowOpen
          }, type)
          if (!lock && type === 'heavy4') {
            const yaw = await page.evaluate(() => window.__game.getState().cameraYaw)
            await page.mouse.move(865, 375, { steps: 3 })
            await page.waitForFunction(
              (y) => Math.abs(window.__game.getState().cameraYaw - y) > 0.08,
              yaw,
            )
            await page.mouse.move(840, 375, { steps: 3 })
            await page.waitForFunction(
              (y) => Math.abs(window.__game.getState().cameraYaw - y) < 0.03,
              yaw,
            )
            expect((await state(page)).state).toBe(type)
          }
        } else {
          expect((await state(page)).hitStop).toBeGreaterThan(0)
        }
        await expect(page.getByRole('progressbar', { name: '퓨리 입력 가능 시간' })).toBeVisible()
        if (timing === '좌클릭과 동시 입력') await page.mouse.down({ button: 'left' })
        await retap(page)
      }
      await page.waitForFunction(() => window.__game.getState().player.state === 'fury')
      await expect(page.locator('body')).toHaveAttribute('data-fury-damage', 'true')
      if (type === 'heavy4' && lock) await page.screenshot({ path: info.outputPath('퓨리 돌진.png') })
      if (timing === '좌클릭과 동시 입력') await page.mouse.up({ button: 'left' })
      await page.mouse.up({ button: 'right' })
      if (!lock) await expect(page.locator('body')).toHaveAttribute('data-context-menu', 'true')
      expect(errors).toEqual([])
    })
  }
}
