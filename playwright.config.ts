import { defineConfig, chromium } from '@playwright/test'
import { existsSync } from 'node:fs'
const port = Number(process.env.PLAYWRIGHT_PORT ?? 5174)
const url = 'http://127.0.0.1:' + port
const localChrome =
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ??
  (process.platform === 'win32' && existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe')
    ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
    : undefined)
export default defineConfig({
  testDir: 'tests/browser',
  workers: 1,
  projects: [
    // Run uncapped GPU timing in a fresh worker, before the long browser tests.
    { name: 'performance', testMatch: '**/performance.spec.ts' },
    { name: 'browser', testIgnore: '**/performance.spec.ts' },
  ],
  timeout: 180_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: url,
    viewport: { width: 1280, height: 720 },
    browserName: 'chromium',
    launchOptions: {
      executablePath:
        localChrome ?? (existsSync(chromium.executablePath()) ? chromium.executablePath() : undefined),
    },
  },
  webServer: {
    command: 'npm run build && npm run preview -- --host 127.0.0.1 --port ' + port + ' --strictPort',
    url,
    reuseExistingServer: false,
    timeout: 30_000,
  },
})
