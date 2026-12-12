import { expect, test } from '@playwright/test'
import type {} from '../../src/main'
import type { Scene } from 'three'

declare global {
  interface Window { bladeScenes: Scene[] }
}

test('젬 선택과 저장, 어깨치기, 흡수 뒤 2연타와 재돌진, 두 손과 대검의 일치',async({page})=>{
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.addInitScript(()=>{
    window.bladeScenes=[]
    window.__THREE_DEVTOOLS__=new EventTarget()
    window.__THREE_DEVTOOLS__.addEventListener('observe',e=>{
      const scene=(e as CustomEvent<Scene>).detail
      if(scene.isScene)window.bladeScenes.push(scene)
    })
  })
  await page.goto('/?nolock=1&review=1&seed=817')
  await page.waitForFunction(()=>window.effectReview?.inspect().warm)
  const gem=page.locator('[data-act="outfit/gem"]')
  await gem.click()
  await expect(gem).toHaveAttribute('aria-pressed','true',{timeout:20000})
  await page.locator('[data-act="guide"]').click()
  await expect(page.locator('#field-manual')).toContainText('어깨치기')
  await page.keyboard.press('Escape')
  await page.reload()
  await page.waitForFunction(()=>window.effectReview?.inspect().warm)
  await expect(gem).toHaveAttribute('aria-pressed','true')
  await page.locator('[data-act="start"]').click()
  await page.locator('[data-act="panel/skills"]').click()
  await expect(page.locator('.skill-row').first()).toContainText('철벽 돌파')
  await page.locator('[data-act="deploy"]').click()
  const sequence=await page.evaluate(async()=>{
    const api=window.__game
    api.setGod(true)
    const g=window.propReview.world(),p=g.player
    const hero=window.bladeScenes.find(s=>s.getObjectByName('Gemhwang_outfit')?.castShadow)!.getObjectByName('Gemhwang')!
    const point=(s:string)=>{const node=hero.getObjectByName(s)!;return node.getWorldPosition(node.position.clone())}
    let largest=0,span=0,minY=Infinity,maxY=-Infinity,shifts=0
    let prev=point('tipFront')
    function measure(){
      const a=point('tipFront'),b=point('tipBack'),o=point('Astral')
      minY=Math.min(minY,a.y)
      maxY=Math.max(maxY,a.y)
      shifts=Math.max(shifts,a.distanceTo(prev))
      prev=a.clone()
      span=Math.max(span,Math.abs(a.distanceTo(b)-2.21865))
      const axis=a.clone().sub(b).normalize()
      for(const side of ['L','R']){
        const m=point('J_Bip_'+side+'_Middle1')
        const projection=o.clone().addScaledVector(axis,axis.dot(m.clone().sub(o)))
        largest=Math.max(largest,m.distanceTo(projection))
      }
    }
    window.stepReview(7,{pressed:['roll']})
    const protectedNow=p.absorbing
    const hp=p.hp
    p.hurt(182,'strong')
    const perfect=p.hp===hp
    const seen=new Set<string>()
    for(let i=0;i<86;i++){
      window.stepReview(1,{pressed:i===0?['heavy']:[]})
      seen.add(p.state)
      measure()
      if(p.state==='heavy2'&&p.age>=22)break
    }
    window.stepReview(6,{pressed:['roll']})
    await api.setOutfit('jacket')
    return {protectedNow,perfect,hp,largest,span,minY,maxY,shifts,seen:[...seen],state:api.getState()}
  })
  expect(sequence.protectedNow).toBe(true)
  expect(sequence.perfect).toBe(true)
  expect(sequence.largest).toBeLessThan(.042)
  expect(sequence.span).toBeLessThan(.002)
  expect(sequence.maxY).toBeGreaterThan(2.7)
  expect(sequence.minY).toBeGreaterThan(-.15)
  expect(sequence.seen).toEqual(expect.arrayContaining(['heavy1','heavy2']))
  expect(sequence.state.player.state).toBe('roll')
  expect(sequence.state.outfit).toBe('gem')
  expect(sequence.state.player.greatsword).toBe(true)
  await expect(page.locator('#resource-name')).toHaveText('스태미나')
  expect(sequence.hp).toBe(sequence.state.player.maxHp)
  expect(sequence.state.player.stamina).toBeLessThan(sequence.state.player.maxStamina)
  await expect(page.locator('#stText')).toContainText(' / 100')
  expect(errors).toEqual([])
})

test('터치만으로 젬으로 교체해 2연타를 연결한다',async({browser,baseURL})=>{
  const ctx=await browser.newContext({baseURL,viewport:{width:844,height:390},hasTouch:true,isMobile:true,deviceScaleFactor:2})
  try {
    const page=await ctx.newPage()
    await page.goto('/?nolock=1&review=1&seed=482')
    await page.waitForFunction(()=>window.effectReview?.inspect().warm)
    await page.locator('[data-act="start"]').tap()
    const gem=page.locator('[data-act="outfit/gem"]')
    await expect(gem).toBeInViewport({ratio:1})
    await gem.tap()
    await expect(gem).toHaveAttribute('aria-pressed','true',{timeout:20000})
    await page.locator('[data-act="deploy"]').tap()
    await page.evaluate(()=>{window.__game.setGod(true);window.stepReview(3,{})})
    const shoulder=page.locator('[data-touch-action=roll]')
    await expect(shoulder).toHaveText('어깨치기')
    await shoulder.tap()
    await page.evaluate(()=>window.stepReview(6))
    expect(await page.evaluate(()=>window.__game.getState().player.absorbing)).toBe(true)
    const smash=page.locator('[data-touch-action=heavy]')
    await expect(smash).toHaveText('2연타')
    await smash.tap()
    const clips=await page.evaluate(()=>window.stepReview(56))
    expect(clips).toEqual(expect.arrayContaining(['heavy1','heavy2']))
    await expect(page.locator('#resource-name')).toHaveText('스태미나')
    await expect(page.locator('#stText')).toContainText('/ 100')
    await expect(page.locator('.fury-ready')).toHaveCount(0)
    const p=await page.evaluate(()=>window.__game.getState().player)
    expect(p.stamina).toBeLessThan(84)
    expect(p.hp).toBe(p.maxHp)
  }finally{await ctx.close()}
})
