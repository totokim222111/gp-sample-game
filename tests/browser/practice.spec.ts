import { test,expect } from '@playwright/test'
import type {} from '../../src/main'

test('잠긴 전장에서 젬으로 연습·재대결·귀환 후 지피로 본편을 정상 출전한다',async({page})=>{
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto('/?review=1&gfx=graybox&nolock=1&seed=521')
  await page.waitForFunction(()=>window.effectReview?.inspect().warm)
  const act=(s:string)=>page.locator('[data-act="'+s+'"]').first().click()
  const save=()=>page.evaluate(()=>localStorage.getItem('courtyard.profile'))
  await act('outfit/gem')
  await act('start')
  await page.evaluate(()=>{window.__game.grantXp(900);window.stepReview(0,{})})
  const before=await save()
  expect(before).toBeTruthy()
  await expect(page.locator('[data-act="stage/4"]')).toBeDisabled()
  await act('practice')
  await page.keyboard.press('Escape')
  await expect(page.locator('dialog.practice')).toBeHidden()
  await act('practice')
  await page.locator('[data-place="4"]').click()
  await page.locator('[data-match=gunner]').click()
  await expect(page.locator('.duel-art')).toContainText('화염 포격수')
  await page.locator('[data-ease="0"]').click()
  await page.locator('[data-practice]').click()
  // The gunner erects its emplacement during the first 90 ticks.
  await page.evaluate(()=>window.stepReview(95,{}))
  expect(await page.evaluate(()=>{
    const g=window.propReview.world()
    return [g.stage.id,g.practice?.opponent,g.normalEnemies.length,g.player.blade!==undefined,g.counts().mortar,!!g.focused]
  })).toEqual([4,'gunner',0,true,1,true])
  await page.evaluate(()=>{
    const g=window.propReview.world()
    g.kill(g.progress.mini!)
    window.stepReview(56,{})
  })
  await expect(page.locator('.drill-end')).toContainText('격파 성공')
  await act('repeat')
  await page.evaluate(()=>window.stepReview(3,{}))
  await expect.poll(()=>page.evaluate(()=>window.__game.getState().practice)).toBe('gunner')
  await page.keyboard.press('Escape')
  await act('return')
  await act('practice')
  await page.locator('[data-match=stalker]').click()
  await page.locator('[data-practice]').click()
  await page.evaluate(()=>{
    const g=window.propReview.world()
    if(!g.boss)throw Error('쌍검 보스 소환 실패')
    g.player.hp=0
    window.stepReview(2,{})
  })
  await expect(page.locator('.drill-end')).toContainText('잿불의 처형인')
  await act('prepare')
  expect(await save()).toEqual(before)
  await expect(page.locator('[data-act="stage/4"]')).toBeDisabled()
  await expect(page.locator('[data-act="stage/1"]')).toHaveAttribute('aria-pressed','true')
  await page.evaluate(()=>window.__game.setOutfit('jacket'))
  await act('deploy')
  expect(await page.evaluate(()=>{
    window.stepReview(3,{})
    const g=window.propReview.world()
    return g.stage.id===1 && !g.practice && !g.player.blade && !!g.normalEnemies.length
  })).toBe(true)
  expect(errors).toEqual([])
})

test('세로에서 대결을 예약하고 가로로 돌리면 같은 보스를 불러온다',async({browser,baseURL})=>{
  const c=await browser.newContext({baseURL,isMobile:true,hasTouch:true,viewport:{width:390,height:844}})
  try{
    const p=await c.newPage()
    await p.goto('/?review=1&gfx=graybox&nolock=1&seed=815')
    await p.waitForFunction(()=>window.effectReview?.inspect().warm)
    await p.locator('[data-act=start]').tap()
    await p.locator('[data-act=practice]').tap()
    await p.locator('[data-place="3"]').tap()
    await p.locator('[data-match=behemoth]').tap()
    await expect(p.locator('[data-practice]')).toBeInViewport({ratio:1})
    await p.locator('[data-practice]').tap()
    expect(await p.evaluate(()=>window.__game.getState().phase)).toBe('prepare')
    await p.setViewportSize({width:844,height:390})
    await p.waitForFunction(()=>window.__game.getState().phase==='play')
    expect(await p.evaluate(()=>[window.__game.getState().stage,window.propReview.world().boss?.type])).toEqual([3,'behemoth'])
  } finally {await c.close()}
})
