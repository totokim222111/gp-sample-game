import { expect, test, type Page } from '@playwright/test'
import type { Mesh, Scene } from 'three'
import type {} from '../../src/main'

declare global {
  interface Window {
    __THREE_DEVTOOLS__?: EventTarget
    outfitScenes: Scene[]
  }
}

const heroMeshes = (page: Page) => page.evaluate(() => {
  const meshes: string[] = []
  for (const scene of window.outfitScenes) {
    const hero = scene.children.find(group =>
      group.getObjectByName('Chatjip')?.getObjectByName('Chatjip_outfit')?.castShadow)
    const parts = hero?.getObjectByName('Chatjip')?.userData.visibleParts
    if (Array.isArray(parts)) meshes.push(...parts)
    hero?.traverse(object => {
      if ((object as Mesh).isMesh) meshes.push(object.name)
    })
  }
  return meshes
})

test('전투 중 의상 교체, 동작 유지, 새로고침 후 선택 복원', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  await page.addInitScript(() => {
    window.outfitScenes = []
    window.__THREE_DEVTOOLS__ = new EventTarget()
    window.__THREE_DEVTOOLS__.addEventListener('observe', event => {
      const object = (event as CustomEvent<Scene>).detail
      if (object.isScene) window.outfitScenes.push(object)
    })
  })
  await page.goto('/?review=1&nolock=1&seed=817')
  await expect.poll(() => page.evaluate(() => window.__game?.getState().graphics.hero)).toBe('lancer')
  await page.locator('[data-act="start"]').click()
  await page.getByRole('button', { name: '출전', exact: true }).click()
  const readOutfit = () => page.evaluate(() => window.__game.getState().outfit)
  expect(await readOutfit()).toBe('jacket')
  const jacket = await heroMeshes(page)
  expect(jacket).toContain('Chatjip_outfit')

  let releaseDownload!: () => void
  const download = new Promise<void>(resolve => { releaseDownload = resolve })
  await page.route('**/hero-light.glb.gz', async route => {
    await download
    await route.continue()
  })
  const requested = page.waitForRequest('**/hero-light.glb.gz')
  await page.evaluate(() => {
    window.stepReview(9, {})
    void window.__game.setOutfit('light')
  })
  try {
    await requested
    expect(await readOutfit()).toBe('jacket')
    expect(await heroMeshes(page)).toEqual(jacket)
  } finally {
    releaseDownload()
  }
  await expect.poll(readOutfit).toBe('light')
  const light = await heroMeshes(page)
  expect(light).toEqual(expect.arrayContaining(['Body__exposed', 'Body__jacket', 'Chatjip_face', 'Double-ended_spear', 'Flask']))
  expect(light.some(name => /^(jacket|jacket_lining)$/i.test(name))).toBe(false)

  const before = await page.evaluate(() => {
    window.stepReview(18, { pressed: ['light'] })
    const { motion, motionTick } = window.__game.getState().graphics
    return { motion, motionTick, tips: window.inspectSpearTips() }
  })
  expect(before.motion).toBe('light1')
  expect(before.motionTick).toBeGreaterThan(0)
  const after = await page.evaluate(async () => {
    let notified: string | undefined
    window.addEventListener('ccta:outfitchange', e => {
      notified = (e as CustomEvent<{ outfit: string }>).detail.outfit
    }, { once: true })
    await window.__game.setOutfit('jacket')
    const { motion, motionTick } = window.__game.getState().graphics
    return { motion, motionTick, tips: window.inspectSpearTips(), notified }
  })
  expect(after).toEqual({ ...before, notified: 'jacket' })
  expect(await heroMeshes(page)).toEqual(jacket)
  expect(await page.evaluate(() => localStorage.getItem('ccta.outfit'))).toBe('jacket')

  await page.reload()
  await expect.poll(() => page.evaluate(() => window.__game?.getState().graphics.hero)).toBe('lancer')
  expect(await readOutfit()).toBe('jacket')
  expect(await heroMeshes(page)).toEqual(jacket)
  await page.evaluate(() => window.__game.setOutfit('light'))
  await page.reload()
  await expect.poll(() => page.evaluate(() => window.__game?.getState().graphics.hero)).toBe('lancer')
  expect(await readOutfit()).toBe('light')
  expect(await heroMeshes(page)).toEqual(light)
  for (const override of ['classic', 'lancer']) {
    await page.goto('/?review=1&nolock=1&hero=' + override)
    await expect.poll(() => page.evaluate(() => window.__game?.getState().graphics.hero)).toBe('lancer')
    await page.evaluate(() => window.__game.setOutfit('light'))
    expect(await heroMeshes(page)).toEqual([])
    expect(await page.evaluate(() => localStorage.getItem('ccta.outfit'))).toBe('light')
  }
  expect(errors).toEqual([])
})
