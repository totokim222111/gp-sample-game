// Run with the workspace's isolated Chromium preload. The audition opens from disk.
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { chromium } from '@playwright/test'

const desktop = { width: 1440, height: 900 }
const mobile = { width: 360, height: 780 }
const errors = []
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ viewport: desktop })
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  await page.addInitScript(() => {
    const create = AudioContext.prototype.createOscillator
    window.auditionOscillators = 0
    AudioContext.prototype.createOscillator = function () {
      window.auditionOscillators++
      return create.call(this)
    }
  })
  await page.goto(pathToFileURL('art/audio/audition/index.html').href)
  assert.equal(await page.locator('.voice-table tbody tr').count(), 4)
  assert.equal(await page.locator('.effects-table tbody tr').count(), 29)
  const result = await page.evaluate(async () => {
    const all = [...document.querySelectorAll('audio')]
    const unique = [...new Set(all.map((audio) => audio.src))]
    const sources = unique.values()
    const failed = []
    async function check() {
      for (const src of sources) {
        const audio = new Audio()
        await new Promise((resolve) => {
          const finish = (ok) => {
            clearTimeout(timeout)
            if (!ok) failed.push(src)
            audio.removeAttribute('src')
            resolve()
          }
          audio.onloadedmetadata = () => finish(audio.duration > 0)
          audio.onerror = () => finish(false)
          const timeout = setTimeout(() => finish(false), 7000)
          audio.src = src
        })
      }
    }
    await Promise.all(Array.from({ length: 6 }, check))
    return { players: all.length, files: unique.length, failed }
  })
  assert.deepEqual(result.failed, [])
  await page.locator('.synth-play').first().focus()
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => window.auditionOscillators === 1)
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme })
    for (const viewport of [desktop, mobile]) {
      await page.setViewportSize(viewport)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), viewport.width)
    }
  }
  assert.deepEqual(errors, [])
  console.log(`${result.players} players, ${result.files} local media files, synth playback, desktop and mobile width. Console errors: ${errors.length}`)
} finally {
  await browser.close()
}
