import { test, expect } from '@playwright/test'
import type {} from '../../src/main'

test('4막 종료 후 승천 1→2→3, 귀환·새로고침·사망 후에도 3부터 새 게임', async ({page},info) => {
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error') errors.push(m.text())})
  page.on('dialog',d=>d.accept())
  await page.goto('/?review=1&gfx=graybox&seed=142&nolock=1')
  const act=(id:string)=>page.locator('[data-act="'+id+'"]').click()
  const ascent=page.locator('#ascension')
  const state=()=>page.evaluate(()=>window.__game.getState())
  const save=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('courtyard.profile')!))
  const start=async()=>{
    await page.waitForFunction(()=>window.effectReview?.inspect().warm)
    await act('start')
    await page.evaluate(()=>{
      window.__game.setGod(true)
      window.stepReview(0,{})
    })
  }
  // Shorten the gates but defeat each boss with an actual player attack so
  // settlement, the event handler and browser storage run on the same tick.
  const defeat=()=>page.evaluate(()=>{
    const g=window.propReview.world()
    if(!g.spawnBoss()) throw Error('보스전 시작 실패')
    const b=g.boss!
    const p=g.player
    p.set('idle')
    p.yaw=0
    b.intro=0
    b.hp=1
    b.pos=b.prev={x:p.pos.x,z:p.pos.z+1.7}
    b.stop=90
    window.stepReview(70,{pressed:['light']})
    if(g.boss) throw Error('보스가 살아 있습니다. '+b.type+' '+g.stage.id+' '+g.act)
  })
  await start()
  for(let id=1;id<=4;id++){
    await expect(ascent).toHaveValue('0')
    await expect(page.locator('.prize')).toContainText('장비 Lv.'+[1,3,6,10][id-1])
    expect(await page.evaluate(()=>window.__game.selectStage(1,1))).toBe(false)
    await act('deploy')
    for(let i=0;i<3;i++)await defeat()
    await expect(page.locator('.result-sheet h2')).toHaveText(id+'막 돌파')
    expect((await state()).phase).toBe('result')
    await expect(page.locator('#battle')).toBeHidden()
    await expect(page.locator('.result-gear summary').first()).toContainText('Lv.'+[1,3,6,10][id-1])
    if (id===4) {
      await expect(page.locator('.result-score')).toContainText('승천 1 해금')
      await page.screenshot({path:info.outputPath('clear.png')})
    }
    await act('prepare')
  }
  await expect(ascent).toHaveValue('1')
  await expect(page.locator('.prize')).toContainText('장비 Lv.11')
  await expect(page.locator('.destination')).toContainText('파상 공세 50초마다')
  const first=await save()
  const count=(p:typeof first)=>p.inventory.length + p.overflow.length
  await act('deploy')
  for(let n=1;n<=2;n++) {
    for(let i=1;i<=3;i++){
      expect(await state()).toMatchObject({phase:'play',stage:4,ascension:n,act:i})
      await defeat()
    }
    expect(await state()).toMatchObject({phase:'play',stage:4,ascension:n+1,act:1})
    await expect(page.locator('#clear-notice')).toContainText('승천 '+(n+1)+' 진입 · 장비 Lv.'+(11+n))
    const p=await save()
    expect(p.highestClear[4]).toBe(n)
    expect(count(p)).toBe(count(first)+(await state()).run.lootCount)
    expect(p.overflow.at(-1)).toMatchObject({tier:9+n,ascension:n})
  }
  await page.screenshot({path:info.outputPath('advance.png')})
  const after=await save()
  await page.keyboard.press('Escape')
  await act('return')
  await expect(page.locator('.result-score')).toContainText('다음 출전 · 승천 3')
  expect(count(await save())).toBe(count(after))
  await act('prepare')
  await expect(ascent).toHaveValue('3')
  await page.reload()
  await start()
  await expect(ascent).toHaveValue('3')
  await expect(page.locator('.prize')).toContainText('장비 Lv.13')
  expect(await page.evaluate(()=>window.__game.selectStage(4,4))).toBe(false)
  await act('deploy')
  expect(await state()).toMatchObject({phase:'play',stage:4,ascension:3,act:1,tick:0})
  await page.evaluate(()=>{
    const g=window.propReview.world()
    g.player.hp=0
    window.stepReview(1,{})
  })
  await act('prepare')
  await expect(ascent).toHaveValue('3')
  await act('stage/1')
  await expect(ascent).toHaveValue('3')
  await ascent.selectOption('0')
  await expect(page.locator('.prize h3')).toHaveText('장비 Lv.1')
  expect(errors).toEqual([])
})

test('모바일에서 승천 20의 쌍보스 돌파 직후 새로고침해도 21과 장비가 남는다',async({browser,baseURL},info)=>{
  const context = await browser.newContext({baseURL,isMobile:true,hasTouch:true,viewport:{width:844,height:390}})
  try {
    const page = await context.newPage()
    page.on('dialog',d=>d.accept())
    await page.goto('/?review=1&seed=281&nolock=1&gfx=graybox')
    await page.waitForFunction(()=>window.effectReview?.inspect().warm)
    await page.evaluate(()=>{
      window.__game.resetSave()
      const key='courtyard.profile'
      const save=JSON.parse(localStorage.getItem(key)!)
      save.openedStages=[1,2,3,4]
      save.highestClear={1:0,2:0,3:0,4:19}
      localStorage.setItem(key,JSON.stringify(save))
    })
    const enter=async()=>{
      await page.reload()
      await page.waitForFunction(()=>window.effectReview?.inspect().warm)
      await page.locator('[data-act=start]').tap()
      await page.evaluate(()=>{window.__game.setGod(true);window.stepReview(0,{})})
    }
    await enter()
    await expect(page.locator('#ascension')).toHaveValue('20')
    await page.locator('[data-act=deploy]').tap()
    await page.evaluate(()=>{
      const g=window.propReview.world()
      for (let i=0;i<2;i++){
        g.spawnBoss()
        g.kill(g.boss!)
      }
      g.spawnBoss()
      window.stepReview(1,{})
    })
    await expect(page.locator('.boss-row')).toHaveCount(2)
    await expect(page.locator('#act')).toHaveText('승천 20 · 3/3')
    expect(await page.locator('#act').evaluate(el=>{
      const range=document.createRange()
      range.selectNodeContents(el)
      const rect=range.getBoundingClientRect()
      return range.getClientRects().length===1 && rect.right<=el.closest('.top')!.getBoundingClientRect().right
    })).toBe(true)
    await page.screenshot({path:info.outputPath('twins.png')})
    await page.evaluate(()=>{
      const g=window.propReview.world()
      g.kill(g.boss!)
      if(g.ascension!==20)throw Error('두 번째 보스가 남아 있습니다')
      const b=g.boss!
      b.intro=0
      b.hp=1
      b.pos=b.prev={x:g.player.pos.x,z:g.player.pos.z+1.65}
      b.stop=90
      window.stepReview(70,{pressed:['light']})
    })
    await expect(page.locator('#act')).toHaveText('승천 21 · 1/3')
    await expect(page.locator('#clear-notice')).toContainText('장비 Lv.31')
    await page.screenshot({path:info.outputPath('mobile21.png')})
    await enter()
    await expect(page.locator('#ascension')).toHaveValue('21')
    await expect(page.locator('.prize h3')).toHaveText('장비 Lv.31')
    expect(await page.evaluate(()=>window.__game.getState().meta.inventoryCount)).toBe(12)
  } finally {
    await context.close()
  }
})
