import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import type { Input } from '../../src/core/input'
import { moves } from '../../src/data/moves'
import type {} from '../../src/main'

declare global {
  interface Window {
    inspectSpearTips():number[][]
    frameLancerReview(angle:number,distance:number,height:number,targetHeight:number):void
    stepReview(n:number,input?:Partial<Input>):string[]
    reviewEncounter(kind:'prop'|'target'|'medium'|'strong'|'horn'|'fatal'):void
  }
}

test('창술사 전 동작 · 봇과 입력 · 실제 판정 틱', async ({page})=>{
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  const expected:string[]=JSON.parse(readFileSync('art/previews/g3b/model.json','utf8')).clips
  await page.setViewportSize({width:1920,height:1080})
  await page.goto('/?review=1&debug=1&nolock=1&seed=817')
  await expect.poll(()=>page.evaluate(()=>window.__game?.getState().graphics.hero)).toBe('lancer')
  await page.getByRole('button',{name:'클릭해서 시작'}).click()
  await page.evaluate(()=>{
    const g=window.__game
    window.stepReview(0)
    g.setLevel(20);g.setGod(true)
    g.setTuning('director.initial',0);g.setTuning('director.spawnRate',0)
    g.setTuning('camera.distance',4.2);g.setTuning('visuals.blur',32)
    g.deploy()
  })
  const seen=new Set<string>()
  async function step(n:number, command:Partial<Input>|null={}) {
    const names=await page.evaluate(([n,input])=>window.stepReview(n,input??undefined),[n,command] as const)
    names.forEach(k=>seen.add(k))
  }
  async function captureState(clip:string) {
    expect(await page.evaluate(()=>window.__game.getState().graphics.motion)).toBe(clip)
  }
  async function capture(name:string,clip:string) {
    await captureState(clip)
    if(process.env.G3_PREVIEW==='1') {
      const angles:Record<string,number>={idle:-.10,run:-.84,light4:-1.18,whirlwind:-.54,roll:-1.06,fury:-1.58,awakened:1.85}
      await page.evaluate(a=>window.frameLancerReview(a,4.1,1.67,.95),angles[name])
      await page.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))))
      await page.screenshot({path:'art/previews/g3b/game-'+name+'.png'})
    }
  }
  const press=(key:Input['pressed'][number],n:number,held=false)=>step(n,{pressed:[key],held})
  const move={x:0,z:1}
  async function reset(){
    await page.evaluate(()=>{window.__game.restart();window.__game.deploy()})
    await step(9)
  }
  // Seven-tick button samples include the six-tick Blood chord recognition window.
  async function lights(count:number) {
    for(let i=0;i<count;i++) await press('light',[18,19,22,18][i])
  }
  await step(16);await capture('idle','idle')
  // Moving always runs (run clip 'dash'); a smash pressed while running, outside a combo, is the dash smash.
  await step(18,{move});await capture('run','dash')
  await step(12,{move});await step(13,{move,pressed:['heavy'],held:true})
  await reset();await lights(3);await press('light',8)
  let elapsed=8
  while(elapsed<23 && await page.evaluate(()=>window.__game.getState().graphics.motionTick)<12) {
    await step(1);elapsed++
  }
  expect(await page.evaluate(()=>window.__game.getState().graphics.motionTick)).toBe(12)
  await capture('light4','light4')
  await step(23-elapsed);await press('heavy',44,true)
  // At the G3 review camera angle, catch a pivot with both blades visible in profile.
  for(let i=0;i<12;i++){
    const span=await page.evaluate(()=>{
      const [a,b]=window.inspectSpearTips(), yaw=window.__game.getState().player.yaw-.54
      return Math.abs((a[0]-b[0])*Math.cos(yaw)-(a[2]-b[2])*Math.sin(yaw))
    })
    if(span>=2.43) break
    await step(1,{held:true})
  }
  await capture('whirlwind','heavy4')
  const axis=()=>page.evaluate(()=>{
    const [front,back]=window.inspectSpearTips()
    const x=front[0]-back[0], z=front[2]-back[2], length=Math.hypot(x,z)
    return [x/length,z/length]
  })
  const first=await axis()
  await step(moves.heavy4.interval,{held:true})
  const half=await axis()
  expect(first[0]*half[0]+first[1]*half[1]).toBeLessThan(-.98)
  await step(moves.heavy4.interval,{held:true})
  const full=await axis()
  expect(first[0]*full[0]+first[1]*full[1]).toBeGreaterThan(.98)
  await step(8)
  await reset();await lights(2);await press('heavy',30,true)
  await press('heavy',30,true);await press('heavy',28,true)
  await reset();await lights(3);await press('heavy',50,true)
  await step(8,{pressed:['light','heavy'],held:true});await captureState('heavy3');await step(12)
  await reset();await press('roll',21);await capture('roll','roll')
  await reset();await press('p1',20);await step(22,{move})
  await page.evaluate(()=>window.reviewEncounter('prop'));await press('use',32)
  await step(12,{move});await press('heavy',24)
  await reset();await page.evaluate(()=>window.reviewEncounter('prop'));await press('use',32)
  await press('light',18)
  await reset()
  // Exhausted walking (the run no longer drains stamina, so empty it directly).
  await page.evaluate(()=>{const p=window.propReview.world().player;p.stamina=0;p.exhaustUntil=p.tick+40})
  await step(22,{move})
  await step(9,{pressed:['light','heavy']})
  await reset();await page.evaluate(()=>{window.__game.setTuning('player.crit',1);window.reviewEncounter('target')})
  await press('heavy',moves.heavy1.wind + 7,true)
  expect(await page.evaluate(()=>window.__game.getState().player.furyWindowOpen)).toBe(true)
  const stopped=await page.evaluate(()=>window.__game.getState())
  expect(stopped.player.hitStop).toBeGreaterThan(1)
  const tips=await page.evaluate(()=>window.inspectSpearTips())
  await step(1)
  expect(await page.evaluate(()=>window.__game.getState().graphics.motionTick)).toBe(stopped.graphics.motionTick)
  expect(await page.evaluate(()=>window.inspectSpearTips())).toEqual(tips)
  await press('heavy',17,true);await capture('fury','fury')
  await reset();await press('awaken',19);await capture('awakened','awaken')
  await step(30);await press('heavy',14,true)
  const quick=await page.evaluate(()=>window.__game.getState())
  expect(quick.player.state).toBe('heavy1')
  expect(quick.graphics.motionTick).toBeCloseTo(quick.player.age)
  expect(quick.player.age).toBeCloseTo(7 * 1.35)
  await reset();await page.evaluate(()=>window.reviewEncounter('medium'));await step(30)
  await page.evaluate(()=>window.reviewEncounter('strong'));await step(96)
  await page.evaluate(()=>window.reviewEncounter('horn'));await step(68)
  await page.evaluate(()=>{window.__game.setAutoplay(true);window.__game.spawn('grunt',8)})
  await step(120,null)
  await reset();await page.evaluate(()=>window.reviewEncounter('fatal'));await step(52)
  expect([...expected].filter(n=>!seen.has(n))).toEqual([])
  expect(errors).toEqual([])
})

test('그레이박스와 주인공 GLB 단독 손상 복구', async ({page})=>{
  const errors:string[]=[]
  let requests=0
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.route(/\/assets\/hero\.glb(\.gz)?$/,route=>{requests++;return route.fulfill({status:200,body:'invalid GLB'})})
  for(const gray of [true,false]){
    await page.goto('/?nolock=1&seed=817'+(gray?'&gfx=graybox':''))
    await expect.poll(()=>page.evaluate(()=>window.__game?.getState().graphics.mode)).toBe(gray?'graybox':'fortress')
    expect(await page.evaluate(()=>window.__game.getState().graphics.hero)).toBe('mannequin')
    await page.getByRole('button',{name:'클릭해서 시작'}).click()
    await page.getByRole('button',{name:'출전'}).click()
    await expect.poll(()=>page.evaluate(()=>window.__game.getState().tick)).toBeGreaterThan(12)
  }
  expect(requests).toBe(1)
  expect(errors).toEqual([])
})

test('지피짱, 랜서, 클래식과 그레이박스의 모델 선택', async ({page})=>{
  const errors:string[]=[]
  page.on('pageerror',error=>errors.push(error.message))
  page.on('console',message=>{if(message.type()==='error') errors.push(message.text())})
  const files=new Set<string>()
  page.on('request',request=>{
    const match=new URL(request.url()).pathname.match(/\/(hero(?:-lancer|-classic)?)\.glb(?:\.gz)?$/)
    if(match) files.add(match[1])
  })
  for(const [choice,asset] of [['','hero'],['&hero=lancer','hero-lancer'],['&hero=classic','hero-classic'],
                             ['&gfx=graybox',null]] as const){
    files.clear()
    await page.goto('/?review=1&nolock=1'+choice)
    await expect.poll(()=>page.evaluate(()=>window.__game?.getState().graphics.mode)).toBe(asset?'fortress':'graybox')
    expect(await page.evaluate(()=>window.__game.getState().graphics.hero)).toBe(asset?'lancer':'mannequin')
    expect([...files]).toEqual(asset?[asset]:[])
    if(asset) {
      const length=await page.evaluate(()=>{
        const [a,b]=window.inspectSpearTips()
        return Math.hypot(...a.map((value,i)=>value-b[i]))
      })
      expect(length).toBeCloseTo(2.6,3)
    }
  }
  expect(errors).toEqual([])
})

