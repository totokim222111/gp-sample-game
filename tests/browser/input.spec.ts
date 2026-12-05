import { test, expect } from '@playwright/test'
import type {} from '../../src/main'

test('대시와 대시 스매시, Ctrl과 Space 구르기', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'courtyard.tuning.v3',
      JSON.stringify({ 'director.initial': 0, 'director.spawnRate': 0 }),
    )
  })
  await page.goto('/?nolock=1')
  await page.getByRole('button', { name: '클릭해서 시작' }).click()
  await page.getByRole('button', { name: '출전' }).click()
  await page.keyboard.down('KeyW')
  await page.keyboard.down('ShiftLeft')
  await page.waitForFunction(() => window.__game.getState().player.state === 'dash')
  await page.mouse.down({ button: 'right' })
  await page.mouse.up({ button: 'right' })
  await page.waitForFunction(() => window.__game.getState().player.state === 'dashSmash')
  await page.keyboard.up('ShiftLeft')
  await page.keyboard.up('KeyW')
  await page.waitForFunction(() => {
    const p = window.__game.getState().player
    return p.state === 'dashSmash' && p.age >= 10
  })
  await page.keyboard.press('ControlLeft')
  await page.waitForFunction(() => window.__game.getState().player.state === 'roll')
  await page.waitForFunction(() => window.__game.getState().player.state === 'idle')
  await page.keyboard.press('Space')
  await page.waitForFunction(() => window.__game.getState().player.state === 'roll')
})

test('키 재지정 저장과 초기화, 설정은 준비와 일시정지에서 열림', async ({ page }) => {
  await page.goto('/?nolock=1')
  await expect(page.getByText(/윈도우 고정 키 바로 가기 끄기/)).toBeVisible()
  await page.getByRole('button', { name: '클릭해서 시작' }).click()
  await page.getByRole('button', { name: '설정', exact: true }).click()
  await expect(page.getByText(/윈도우 고정 키 바로 가기 끄기/)).toBeVisible()
  await page.getByRole('button', { name: '대시 키 바꾸기' }).click()
  await page.keyboard.press('KeyQ')
  await expect(page.getByRole('button', { name: '대시 키 바꾸기' })).toHaveText('Q')
  page.once('dialog', (dialog) => dialog.accept())
  await page.reload()
  await page.getByRole('button', { name: '클릭해서 시작' }).click()
  await page.getByRole('button', { name: '설정', exact: true }).click()
  await expect(page.getByRole('button', { name: '대시 키 바꾸기' })).toHaveText('Q')
  await page.getByRole('button', { name: '돌아가기' }).click()
  await page.getByRole('button', { name: '출전' }).click()
  await page.keyboard.down('KeyW')
  await page.keyboard.down('KeyQ')
  await page.waitForFunction(() => window.__game.getState().player.state === 'dash')
  await page.keyboard.up('KeyQ')
  await page.keyboard.up('KeyW')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: '일시정지' })).toBeVisible()
  await page.getByRole('button', { name: '설정', exact: true }).click()
  await page.getByRole('button', { name: '키 기본값 되돌리기' }).click()
  await expect(page.getByRole('button', { name: '대시 키 바꾸기' })).toHaveText('왼쪽 Shift')
  await page.getByRole('button', { name: '돌아가기' }).click()
  await expect(page.getByRole('heading', { name: '일시정지' })).toBeVisible()
})

test('효과 세기는 저장되고 대시 중에도 블러 0%는 후처리를 건너뛴다', async ({ page }, info) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'courtyard.tuning.v3',
      JSON.stringify({ 'director.initial': 0, 'director.spawnRate': 0 }),
    )
  })
  await page.goto('/?nolock=1&seed=44')
  await page.getByRole('button', { name: '클릭해서 시작' }).click()
  const settings = page.getByRole('button', { name: '설정', exact: true })
  const back = page.getByRole('button', { name: '돌아가기' })
  const blur = page.getByRole('slider', { name: '블러 세기' })
  const shake = page.getByRole('slider', { name: '흔들림 세기' })
  await settings.click()
  await expect(blur).toHaveValue('100')
  await blur.focus()
  await page.keyboard.press('Home')
  await shake.focus()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('#value-shake')).toHaveText('1%')
  await expect(page.locator('#value-blur')).toHaveText('0%')
  await page.screenshot({ path: info.outputPath('효과 설정.png') })
  page.once('dialog', (dialog) => dialog.accept())
  await page.reload()
  await page.getByRole('button', { name: '클릭해서 시작' }).click()
  await settings.click()
  await expect(shake).toHaveValue('1')
  await expect(blur).toHaveValue('0')
  await back.click()
  await page.getByRole('button', { name: '출전' }).click()
  const drive = async (active: boolean) => {
    await page.keyboard.down('KeyW')
    await page.keyboard.down('ShiftLeft')
    await page.waitForFunction(
      (on) => {
        const { player, effects } = window.__game.getState()
        return player.state === 'dash' && player.age >= 2 && effects.blurActive === on
      },
      active,
    )
    if (active) await page.screenshot({ path: info.outputPath('대시 블러.png') })
    await page.keyboard.up('ShiftLeft')
    await page.keyboard.up('KeyW')
    await page.waitForFunction(() => !window.__game.getState().effects.blurActive)
  }
  await drive(false)
  await page.keyboard.press('Escape')
  await settings.click()
  await blur.focus()
  await page.keyboard.press('End')
  await expect(page.locator('#value-blur')).toHaveText('100%')
  await back.click()
  await page.getByRole('button', { name: '계속하기' }).click()
  await drive(true)
})

test('전체 화면 거부에도 진행하며 조합키·기능키·휠·메뉴·선택을 취소', async ({ page }) => {
  await page.addInitScript(() => {
    Element.prototype.requestFullscreen = () =>
      Promise.reject(new DOMException('거부', 'NotAllowedError'))
  })
  await page.goto('/?nolock=1')
  await page.getByRole('button', { name: '클릭해서 시작' }).click()
  await page.getByRole('button', { name: '출전' }).click()
  await expect(page.getByText(/이 브라우저에서는 Ctrl\+W가 탭을 닫을 수 있습니다/)).toBeVisible()
  await page.evaluate(() => {
    const log: string[] = []
    for (const type of ['keydown', 'wheel', 'contextmenu', 'selectstart'])
      window.addEventListener(type, (event) => {
        log.push(type + ':' + ((event as KeyboardEvent).code ?? '') + ':' + event.defaultPrevented)
        document.body.dataset.suppressed = log.join(';')
      })
    document
      .querySelector('canvas')!
      .dispatchEvent(new Event('selectstart', { bubbles: true, cancelable: true }))
  })
  await page.keyboard.down('ControlLeft')
  await page.keyboard.press('KeyD')
  await page.mouse.wheel(0, 160)
  await page.keyboard.up('ControlLeft')
  await page.keyboard.press('F2')
  await page.mouse.down({ button: 'right' })
  await page.mouse.up({ button: 'right' })
  await expect(page.locator('body')).toHaveAttribute('data-suppressed', /contextmenu::true/)
  const suppression = await page.locator('body').getAttribute('data-suppressed')
  for (const target of ['selectstart::true', 'keydown:KeyD:true', 'keydown:F2:true', 'wheel::true'])
    expect(suppression).toContain(target)
  expect(await page.evaluate(() => window.__game.getState().phase)).toBe('play')
})

test('전체 화면에 키보드를 잠그고 해제되면 일시정지, 탭 닫기 확인', async ({ page }) => {
  await page.addInitScript(() => {
    const keyboard = (navigator as Navigator & { keyboard?: { lock: () => Promise<void> } }).keyboard
    if (keyboard) {
      const lock = keyboard.lock.bind(keyboard)
      keyboard.lock = async () => {
        await lock()
        document.body.dataset.keyboardLocked = 'true'
      }
    }
  })
  await page.goto('/?nolock=1')
  await page.getByRole('button', { name: '클릭해서 시작' }).click()
  await page.getByRole('button', { name: '출전' }).click()
  await page.waitForFunction(() => document.fullscreenElement === document.documentElement)
  await expect(page.locator('body')).toHaveAttribute('data-keyboard-locked', 'true')
  await page.evaluate(() => document.exitFullscreen())
  await expect(page.getByRole('heading', { name: '일시정지' })).toBeVisible()
  const confirmation = page.waitForEvent('dialog')
  await page.close({ runBeforeUnload: true })
  const dialog = await confirmation
  expect(dialog.type()).toBe('beforeunload')
  await dialog.accept()
})
