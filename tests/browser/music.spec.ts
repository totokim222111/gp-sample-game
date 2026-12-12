import { test,expect } from '@playwright/test'
import type {} from '../../src/main'

test('전장 진입과 토벌 북 합주, 보스 전환, 이전 음악 선택을 실제 파일로 재생한다',async({page})=>{
  test.setTimeout(90000)
  const errors:string[]=[],downloads:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('response',r=>{
    if(r.url().includes('/audio/music/'))downloads.push(r.url().split('/').pop()!)
  })
  await page.goto('/?review=1&seed=257&gfx=graybox&nolock=1')
  await page.waitForFunction(()=>window.effectReview?.inspect().warm)
  expect(downloads).toHaveLength(0)
  await page.locator('[data-act="start"]').click()
  const now=()=>page.evaluate(()=>window.__game.getState().music)
  const wait={timeout:15000}
  await expect.poll(async()=>(await now()).title,wait).toBe('score-embers')
  await page.locator('[data-act="deploy"]').click()
  await page.evaluate(()=>{window.__game.setGod(true);window.stepReview(3,{})})
  await expect.poll(async()=>(await now()).title,wait).toBe('score-keep')
  await page.evaluate(()=>{window.__game.spawn('gunner');window.stepReview(3,{})})
  await expect.poll(async()=>(await now()).pressure,wait).toBe(1)
  expect(downloads.filter(x=>x==='score-keep.mp3')).toHaveLength(1)
  expect(downloads.filter(x=>x==='score-hunt.mp3')).toHaveLength(1)
  expect(downloads.some(x=>x==='music-mini-a.mp3')).toBe(false)
  await page.evaluate(()=>{window.__game.spawnBoss('breaker');window.stepReview(3,{})})
  await expect.poll(async()=>(await now()).title,wait).toBe('score-iron')
  expect(downloads).not.toContain('score-crown.mp3')
  await page.keyboard.press('Escape')
  await page.getByRole('button',{name:'설정',exact:true}).click()
  await page.locator('#music-style').selectOption('original')
  await expect.poll(async()=>(await now()).title,wait).toBe('music-boss')
  expect(await page.evaluate(()=>localStorage.getItem('courtyard.music.v1'))).toBe('original')
  expect(errors).toEqual([])
})
