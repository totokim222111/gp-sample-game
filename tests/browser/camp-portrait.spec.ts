import { test,expect } from '@playwright/test'
import type {} from '../../src/main'

for(const viewport of [{width:390,height:844},{width:320,height:568}])test('세로 '+viewport.width+'에서 장비를 고르고 가로로 돌린 뒤에만 전투에 들어간다',async({browser,baseURL})=>{
  test.setTimeout(80000)
  const context=await browser.newContext({baseURL,isMobile:true,hasTouch:true,viewport,deviceScaleFactor:1})
  try{
    const page=await context.newPage()
    const tap=(id:string)=>page.locator('[data-act="'+id+'"]').first().tap({timeout:7000})
    const state=()=>page.evaluate(()=>window.__game.getState())
    await page.goto('/?review=1&gfx=graybox&seed=257&nolock=1')
    await page.waitForFunction(()=>window.effectReview?.inspect().warm)
    await expect(page.locator('#rotate-device')).toBeHidden()
    await tap('outfit/gem')
    await tap('start')
    await page.evaluate(()=>{window.__game.grantLoot(25);window.__game.grantXp(1600)})
    for(const panel of ['growth','skills','guide','campaign','armory']){
      await tap('panel/'+panel)
      const header=page.locator('.prepare-head')
      await expect(page.locator('#pane-'+panel)).toBeVisible()
      expect(await header.evaluate(el=>{
        const act=el.querySelector('[data-act=deploy]')!.getBoundingClientRect()
        const nav=el.querySelector('nav')!.getBoundingClientRect()
        return act.bottom<=nav.top+.5&&act.top>=0
      })).toBe(true)
      expect(await page.locator('.preparation').evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBe(true)
    }
    await tap('filter/greatsword')
    await page.locator('.bag .gear-item').first().tap()
    await tap('equip/spear')
    expect((await state()).meta.equipped.spear?.kind).toBe('greatsword')
    await tap('deploy')
    await expect(page.locator('#rotate-device')).toBeVisible()
    expect((await state()).phase).toBe('prepare')
    await page.getByRole('button',{name:'출전 취소'}).tap()
    await expect(page.locator('#pane-armory')).toBeVisible()
    await tap('deploy')
    await page.setViewportSize({width:viewport.height,height:viewport.width})
    await expect.poll(async()=>(await state()).phase).toBe('play')
    await expect(page.locator('#rotate-device')).toBeHidden()
    expect((await state()).player.greatsword).toBe(true)
    await page.setViewportSize(viewport)
    await expect.poll(async()=>(await state()).phase).toBe('paused')
    await expect(page.locator('#rotate-device')).toBeVisible()
    await expect(page.locator('#rotate-device button')).toBeHidden()
    await page.setViewportSize({width:844,height:390})
    await expect(page.locator('#rotate-device')).toBeHidden()
    expect((await state()).phase).toBe('paused')
  } finally {await context.close()}
})
