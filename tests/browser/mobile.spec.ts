import { expect, test, type Page } from '@playwright/test'
import type {} from '../../src/main'

test.use({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 })

const start = (page: Page) => page.getByRole('button', { name: '시작', exact: true }).tap()
const deploy = (page: Page) => page.getByRole('button', { name: '출전', exact: true }).tap()
const action = (page: Page, name: string) => page.locator(`[data-touch-action="${name}"]`)
const state = (page: Page) => page.evaluate(() => window.__game.getState())
const turnGap = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))
/** The model must face where the simulation says the hero faces, with no flip about X/Z. */
async function facesForward(page: Page, yaw?: number) {
  const s = await state(page)
  expect(s.heroTilt).toBeLessThan(1e-6)
  expect(turnGap(s.heroFacing, yaw ?? s.player.yaw)).toBeLessThan(.05)
}

function browserErrors(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  return errors
}

async function smallBattle(page: Page) {
  await page.goto('/?seed=44&review=1')
  await page.evaluate(() => {
    const game = window.__game
    game.setTuning('director.initial', 0)
    game.setTuning('director.spawnRate', 0)
    game.setTuning('boss.intro', 0)
  })
  await expect(page.locator('#art-loading')).toBeHidden()
}

async function fingerInput(page: Page) {
  const cdp = await page.context().newCDPSession(page)
  return {
    start: (...touchPoints: { x: number; y: number; id: number }[]) =>
      cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints }),
    move: (...touchPoints: { x: number; y: number; id: number }[]) =>
      cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints }),
    end: () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }),
    cancel: () => cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] }),
  }
}

test('휴대폰 터치만으로 전투, 멀티터치, 설정, 회전 중 일시정지, 재출전', async ({ page }) => {
  const errors = browserErrors(page)
  await smallBattle(page)
  // The outfit toggle on the title screen swaps the hero in place, before the run starts.
  const lightOutfit = page.getByRole('button', { name: '자켓 벗음' })
  await lightOutfit.tap()
  await expect.poll(async () => (await state(page)).outfit, { timeout: 30000 }).toBe('light')
  await expect(lightOutfit).toHaveAttribute('aria-pressed', 'true')
  // The title pose turns the hero 150°: swapping the model there once left it facing backwards all game.
  await facesForward(page, 2.62)
  await start(page)
  await expect(page.getByRole('heading', { name: '준비 화면' })).toBeVisible()
  await expect(page.getByRole('button', { name: '자켓 벗음' })).toHaveAttribute('aria-pressed', 'true')
  await deploy(page)
  await expect(page.locator('#touch-controls')).toBeVisible()
  expect(await page.evaluate(() => document.pointerLockElement)).toBeNull()
  await facesForward(page)
  // Phones start with the close camera; the view button cycles near → middle → far.
  expect((await state(page)).cameraView).toBe('near')
  await page.locator('#touch-view').tap()
  await expect.poll(async () => (await state(page)).cameraView).toBe('mid')
  await expect(page.locator('#touch-view')).toHaveText('중간')
  await page.locator('#touch-view').tap()
  await page.locator('#touch-view').tap()
  await expect.poll(async () => (await state(page)).cameraView).toBe('near')
  expect((await state(page)).graphics.quality).toBe('low')

  const finger = await fingerInput(page)
  const before = (await state(page)).player.pos
  // Only attack, smash and roll are fixed buttons. There is no dash: any stick push runs.
  await expect(action(page, 'dash')).toHaveCount(0)
  await expect(action(page, 'blood')).toBeHidden()
  await expect(action(page, 'awaken')).toBeHidden()
  const origin = { x: 115, y: 270, id: 1 }, forward = { ...origin, y: 244 }, rim = { ...origin, y: 196 }
  await finger.start(origin)
  await expect(page.locator('#touch-stick')).toBeVisible()
  await finger.move(forward)
  await expect.poll(async () => (await state(page)).player.pos.z).toBeGreaterThan(before.z + .1)
  expect((await state(page)).player.state).toBe('walk')
  await facesForward(page)
  const light = (await action(page, 'light').boundingBox())!
  await finger.start(forward, { x: light.x + light.width / 2, y: light.y + light.height / 2, id: 2 })
  await expect.poll(async () => (await state(page)).player.state).toBe('light1')
  await expect(page.locator('#touch-stick')).toBeVisible()
  await finger.end()
  await expect(page.locator('#touch-stick')).toBeHidden()
  await page.evaluate(() => window.__game.setTimeScale(.6))
  for (const [chain, age] of [[1, 15], [2, 16], [3, 18], [4, 21]]) {
    if (chain > 1) await action(page, 'light').tap()
    await page.waitForFunction(({ chain, age }) => {
      const p = window.__game.getState().player
      return p.state === 'light' + chain && p.age >= age
    }, { chain, age })
  }
  const heavy = (await action(page, 'heavy').boundingBox())!
  await finger.start({ x: heavy.x + heavy.width / 2, y: heavy.y + heavy.height / 2, id: 3 })
  await page.waitForFunction(() => {
    const p = window.__game.getState().player
    return p.state === 'heavy4' && p.age >= 45
  })
  await finger.cancel()
  await expect.poll(async () => (await state(page)).player.state).toBe('idle')
  await action(page, 'roll').tap()
  await expect.poll(async () => (await state(page)).player.state).toBe('roll')
  await expect.poll(async () => (await state(page)).player.state).toBe('idle')
  // A small push and a push to the rim both run at the one pace and spend no stamina.
  await page.evaluate(() => window.__game.setTimeScale(1))
  const pace = async (point: typeof origin) => {
    await finger.start(origin)
    await finger.move(point)
    await expect.poll(async () => (await state(page)).player.state).toBe('walk')
    const a = await state(page)
    await page.waitForTimeout(400)
    const b = await state(page)
    await finger.end()
    await expect.poll(async () => (await state(page)).player.state).toBe('idle')
    expect(b.player.stamina).toBeGreaterThanOrEqual(a.player.stamina)
    return Math.hypot(b.player.pos.x - a.player.pos.x, b.player.pos.z - a.player.pos.z) / Math.max(1, b.tick - a.tick)
  }
  const small = await pace(forward), full = await pace(rim)
  expect(Math.abs(small - full)).toBeLessThan(.002)
  await page.evaluate(() => window.__game.setTimeScale(.6))

  const yaw = (await state(page)).cameraYaw
  await finger.start({ x: 550, y: 178, id: 5 })
  await finger.move({ x: 610, y: 165, id: 5 })
  await finger.end()
  await expect.poll(async () => (await state(page)).cameraYaw).toBeLessThan(yaw - .1)
  await page.evaluate(() => (window as unknown as { reviewEncounter(kind: string): void }).reviewEncounter('prop'))
  await expect(action(page, 'use')).toBeVisible()
  await action(page, 'use').tap()
  await expect.poll(async () => (await state(page)).player.state).toBe('lift')
  await expect(action(page, 'light')).toHaveText('던지기')
  await expect(action(page, 'use')).toHaveText('놓기')
  await expect.poll(async () => (await state(page)).player.state).toBe('idle')
  await action(page, 'light').tap()
  await expect.poll(async () => (await state(page)).player.state).toBe('toss')
  await expect.poll(async () => (await state(page)).player.state).toBe('idle')
  await action(page, 'p2').tap()
  await expect(action(page, 'p2').locator('b')).toHaveText('×0')

  const pause = page.locator('#touch-pause')
  await pause.tap()
  await page.getByRole('button', { name: '설정', exact: true }).tap()
  const sensitivity = page.getByRole('slider', { name: '시점 감도' })
  await expect(sensitivity).toHaveValue('100')
  await expect(page.locator('#gfx-auto')).toBeChecked()
  await sensitivity.scrollIntoViewIfNeeded()
  const slider = (await sensitivity.boundingBox())!
  await page.touchscreen.tap(slider.x + slider.width * .85, slider.y + slider.height / 2)
  await expect(sensitivity).not.toHaveValue('100')
  await page.getByRole('button', { name: '돌아가기' }).tap()
  await expect(page.getByRole('heading', { name: '일시정지' })).toBeVisible()
  await page.getByRole('button', { name: '계속하기' }).tap()
  await expect(pause).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByText('가로로 돌려 주세요', { exact: true })).toBeVisible()
  await expect.poll(async () => (await state(page)).phase).toBe('paused')
  const tick = (await state(page)).tick
  await page.evaluate(() => new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  }))
  expect((await state(page)).tick).toBe(tick)
  await page.setViewportSize({ width: 844, height: 390 })
  await expect(page.getByText('가로로 돌려 주세요', { exact: true })).toBeHidden()
  await page.getByRole('button', { name: '귀환', exact: true }).tap()
  await expect(page.getByRole('heading', { name: '전투 결과' })).toBeVisible()
  await page.getByRole('button', { name: '준비 화면으로' }).tap()
  await deploy(page)
  await expect(pause).toBeVisible()
  expect(errors).toEqual([])
})

test('스매시 크리 뒤 퓨리, 쓸 수 있을 때만 나타나는 혈기 해방과 흑염 각성', async ({ page }) => {
  const errors = browserErrors(page)
  await smallBattle(page)
  await start(page)
  await page.evaluate(() => {
    const g = window.__game
    g.setLevel(15)
    g.setTuning('player.crit', 1)
    g.setTuning('boss.speed', 0)
    g.setGod(true)
    g.setTimeScale(.5)
  })
  await deploy(page)
  const blood = action(page, 'blood'), awaken = action(page, 'awaken')
  await expect(blood).toBeHidden()
  await expect(awaken).toBeVisible()
  await page.evaluate(() => {
    const p = window.propReview.world().player
    p.stamina = 0
    p.exhaustUntil = p.tick + 600
  })
  await expect(blood).toBeVisible()
  await blood.tap()
  await expect(blood).toBeHidden()
  expect((await state(page)).player.hp).toBe(900)
  await awaken.tap()
  await expect(awaken).toBeHidden()
  expect((await state(page)).player.awakenCooldownSec).toBeGreaterThan(595)
  await page.evaluate(() => {
    const g = window.propReview.world()
    g.spawnBoss('breaker')
    const { x, z } = g.player.pos
    g.boss!.prev = g.boss!.pos = { x, z: z + 2 }
  })
  const smash = action(page, 'heavy')
  await smash.tap()
  await expect(smash).toHaveClass(/fury-ready/)
  await expect(smash).toHaveText('퓨리')
  // Fury follows the stick: hold it to the side (the breaker is straight ahead) and the rush goes that way.
  const finger = await fingerInput(page)
  const before = await state(page)
  const camera = before.cameraYaw
  await finger.start({ x: 115, y: 270, id: 7 })
  await finger.move({ x: 165, y: 270, id: 7 })
  const box = (await smash.boundingBox())!
  await finger.start({ x: 165, y: 270, id: 7 }, { x: box.x + box.width / 2, y: box.y + box.height / 2, id: 8 })
  await page.waitForFunction(() => window.__game.getState().player.state === 'fury', undefined, { timeout: 5000 })
  const rush = await state(page)
  await finger.end()
  // Stick to the right = camera-relative right: move = (-cos(yaw), sin(yaw)) in this game's axes.
  const stickYaw = Math.atan2(-Math.cos(camera), Math.sin(camera))
  expect(turnGap(rush.player.yaw, stickYaw)).toBeLessThan(.05)
  expect(errors).toEqual([])
})

test('iOS 두 번 탭 확대, 핀치, 텍스트 선택, 길게 누르기 메뉴 차단', async ({ page }) => {
  const errors = browserErrors(page)
  await smallBattle(page)
  const viewport = await page.locator('meta[name=viewport]').getAttribute('content')
  expect(viewport).toContain('maximum-scale=1')
  expect(viewport).toContain('user-scalable=no')
  // touch-action is not inherited and stops at inner scrollers, so every touchable element must carry
  // a value without zoom (WebKit honours none, pan-y and manipulation for double-tap zoom).
  const guard = () => page.evaluate(() => {
    const loose = [...document.querySelectorAll<HTMLElement>('body *')]
      .filter((el) => el.checkVisibility() && getComputedStyle(el).pointerEvents !== 'none')
      .filter((el) => {
        const style = getComputedStyle(el)
        return !['none', 'pan-y'].includes(style.touchAction) || style.userSelect !== 'none'
      })
      .map((el) => el.id || String(el.className) || el.tagName)
    const cancelled = (type: string) => !document.dispatchEvent(new Event(type, { cancelable: true }))
    const dblclick = !document.body.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
    return { loose: [...new Set(loose)], pinch: cancelled('gesturestart'), dblclick }
  })
  const safe = { loose: [], pinch: true, dblclick: true }
  expect(await guard(), '시작').toEqual(safe)
  await start(page)
  expect(await guard(), '준비').toEqual(safe)
  await deploy(page)
  expect(await guard(), '전투').toEqual(safe)
  const finger = await fingerInput(page)
  for (const point of [{ x: 420, y: 200, id: 1 }, { x: 60, y: 120, id: 2 }]) {
    for (let i = 0; i < 2; i++) {
      await finger.start(point)
      await finger.end()
    }
  }
  const light = (await action(page, 'light').boundingBox())!
  await finger.start({ x: light.x + light.width / 2, y: light.y + light.height / 2, id: 3 })
  await page.waitForTimeout(700)
  await finger.end()
  expect(await page.evaluate(() => ({ scale: visualViewport!.scale, selected: getSelection()!.toString() })))
    .toEqual({ scale: 1, selected: '' })
  await page.locator('#touch-pause').tap()
  expect(await guard(), '일시정지').toEqual(safe)
  expect(errors).toEqual([])
})

test('화면 비율: 렌더 비율이 늘 캔버스가 보이는 비율을 따른다', async ({ page }) => {
  const errors = browserErrors(page)
  await smallBattle(page)
  await start(page)
  await deploy(page)
  const matches = async () => {
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
    const s = await state(page)
    return Math.abs(s.cameraAspect - s.canvasAspect)
  }
  expect(await matches()).toBeLessThan(.005)
  // Phones change the canvas box without a usable resize event (fullscreen, orientation lock, toolbars).
  await page.evaluate(() => { document.getElementById('arena')!.style.width = '61%' })
  expect(await matches()).toBeLessThan(.005)
  await page.evaluate(() => { document.getElementById('arena')!.style.width = '' })
  for (const size of [{ width: 1000, height: 450 }, { width: 960, height: 442 }, { width: 1180, height: 820 }]) {
    await page.setViewportSize(size)
    expect(await matches(), `${size.width}×${size.height}`).toBeLessThan(.005)
    expect((await state(page)).cameraAspect).toBeCloseTo(size.width / size.height, 2)
  }
  expect(errors).toEqual([])
})

async function layout(page: Page) {
  return page.evaluate(() => {
    const root = document.querySelector('#screen')!
    const battle = document.querySelector('#battle')!
    const surface = root.checkVisibility() ? root : battle
    const candidates = [document.documentElement, document.body, surface,
      ...surface.querySelectorAll('.intro,.sheet,.sheet-body,.prepare-columns,.prepare-loadout,.result-columns,.effect-settings,.bag')]
    const overflow = candidates.filter((el) => el.checkVisibility() && el.clientWidth && el.scrollWidth > el.clientWidth)
      .map((el) => [el.id || el.className, el.scrollWidth, el.clientWidth])
    const smallText = [...surface.querySelectorAll<HTMLElement>('*')].filter((element) =>
      element.checkVisibility() &&
      [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) &&
      parseFloat(getComputedStyle(element).fontSize) < 12,
    ).map((element) => element.textContent)
    const body = surface.querySelector('.sheet-body')
    const footer = surface.querySelector('.settings-actions, .result-sheet > .primary')
    const footerOverlap = body && footer && body.getBoundingClientRect().bottom > footer.getBoundingClientRect().top
    return [...overflow, ...smallText, ...(footerOverlap ? ['본문과 하단 버튼 겹침'] : [])]
  })
}

for (const viewport of [{ width: 844, height: 390 }, { width: 915, height: 412 }, { width: 1180, height: 820 }]) {
  test(`${viewport.width}×${viewport.height} 메뉴와 보스 HUD 가로 배치`, async ({ page }) => {
    const errors = browserErrors(page)
    await page.setViewportSize(viewport)
    await smallBattle(page)
    await expect(page.getByRole('button', { name: '시작', exact: true })).toBeVisible()
    expect(await layout(page), '시작').toEqual([])
    await start(page)
    expect(await layout(page), '준비').toEqual([])
    // Keep the swipe test on real overflow. All six skills fit on a landscape tablet.
    await page.locator('[data-act="panel/skills"]').tap()
    expect(await layout(page), '기술').toEqual([])
    if (viewport.width >= 1100) {
      await page.evaluate(() => window.__game.grantLoot(62))
      await page.locator('[data-act="panel/armory"]').tap()
      await expect(page.locator('.overflow-gear .gear-item')).toHaveCount(22)
    }
    const prep = page.locator('.preparation')
    const finger = await fingerInput(page)
    await finger.start({ x: viewport.width * .47, y: viewport.height - 65, id: 1 })
    await finger.move({ x: viewport.width * .47, y: viewport.height - 95, id: 1 })
    await finger.move({ x: viewport.width * .47, y: viewport.height - 145, id: 1 })
    await finger.end()
    await expect.poll(() => prep.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
    await expect(page.getByRole('button', { name: '출전', exact: true })).toBeInViewport({ ratio: 1 })
    if (viewport.width === 844) {
      await page.evaluate(() => {
        window.__game.grantXp(410)
        window.__game.grantLoot(11)
      })
      await page.locator('[data-act="panel/growth"]').tap()
      await page.getByRole('button', { name: '힘 점수 더하기' }).tap()
      await page.locator('[data-act="panel/armory"]').tap()
      await prep.locator('.bag').getByRole('button', { name: /창 \d+번$/ }).first().tap()
      await page.getByRole('button', { name: '창 장착' }).tap()
      const { meta } = await state(page)
      expect(meta.stats.strength).toBe(1)
      expect(meta.equipped.spear).not.toBeNull()
      expect(await layout(page), '장비 장착 후 준비').toEqual([])
    }
    await deploy(page)
    await page.evaluate(() => { window.__game.spawnBoss('breaker') })
    await expect(page.locator('#bossbar')).toBeVisible()
    expect(await layout(page), '전투').toEqual([])
    const hud = await page.evaluate(() => {
      const parts = [...document.querySelectorAll<HTMLElement>(
        '.top,.vitals,#potions,.combo,#bossbar,#touch-pause,#touch-view,#battle [data-touch-action]',
      )]
      const overlap: string[] = []
      for (const [i, part] of parts.entries()) {
        const a = part.getBoundingClientRect()
        for (const other of parts.slice(i + 1)) {
          if (part.contains(other) || other.contains(part)) continue
          const b = other.getBoundingClientRect()
          if (Math.max(a.left, b.left) < Math.min(a.right, b.right) &&
              Math.max(a.top, b.top) < Math.min(a.bottom, b.bottom)) overlap.push(part.id + '/' + other.id)
        }
      }
      const smallButtons = parts.filter((part) => {
        if (!part.matches('[data-touch-action],#touch-pause,#touch-view') || !part.checkVisibility()) return false
        const { width, height } = part.getBoundingClientRect()
        return width < 56 || height < 56
      }).map((part) => part.dataset.touchAction || part.id)
      return { overlap, smallButtons }
    })
    expect(hud).toEqual({ overlap: [], smallButtons: [] })
    await page.locator('#touch-pause').tap()
    expect(await layout(page), '일시정지').toEqual([])
    await page.getByRole('button', { name: '설정', exact: true }).tap()
    expect(await layout(page), '설정').toEqual([])
    await expect(page.getByRole('button', { name: '돌아가기' })).toBeInViewport({ ratio: 1 })
    await page.getByRole('button', { name: '돌아가기' }).tap()
    await page.getByRole('button', { name: '귀환', exact: true }).tap()
    expect(await layout(page), '결과').toEqual([])
    await expect(page.getByRole('button', { name: '준비 화면으로' })).toBeInViewport({ ratio: 1 })
    expect(errors).toEqual([])
  })
}

test('터치스크린 노트북에서 마우스 시작과 잠금', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 1280, height: 720 } })
  try {
    const page = await context.newPage()
    const errors = browserErrors(page)
    await page.goto(baseURL + '/?seed=44')
    await page.locator('[data-act="start"]').click()
    await expect(page.locator('.touch-mode')).toHaveCount(0)
    await page.getByRole('button', { name: '출전' }).click()
    await page.waitForFunction(() => document.pointerLockElement?.id === 'arena')
    await expect(page.locator('#touch-controls')).toBeHidden()
    expect(errors).toEqual([])
  } finally {
    await context.close()
  }
})
