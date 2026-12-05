import { expect,test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import type { Enemy } from '../../src/entities/enemy'
import type {} from '../../src/main'
import type { ArmyManifest } from '../../src/render/army-motion'

const kinds=['grunt','thrower','shield','charger','powder','net','drummer','berserker','oil','pike'] as const
type Kind=typeof kinds[number]
declare global {
  interface Window {
    armyReview:{actors:()=>Enemy[];look:(eye:number[],target:number[],fov:number)=>void;
      sample:()=>{kind:string;name?:string;tick?:number;row?:number}[]}
  }
}
async function boot(page:Page) {
  await page.goto('/?nolock=1&review=1&seed=817')
  await expect.poll(()=>page.evaluate(()=>window.__game?.getState().graphics.army)).toBe('levy')
  await page.getByRole('button',{name:'클릭해서 시작'}).click()
  await page.evaluate(()=>{
    window.stepReview(0)
    const g=window.__game;g.setGod(true);g.setLevel(20)
    g.setTuning('director.initial',0);g.setTuning('director.spawnRate',0)
    g.deploy()
  })
}
function errorsOf(page:Page) {
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  return errors
}
async function present(page:Page) {
  await page.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))))
}

test('잿빛 군세 · 10종 상태별 GPU 포즈와 타격 멈춤',async({page})=>{
  const errors=errorsOf(page);await boot(page)
  const meta:ArmyManifest=JSON.parse(readFileSync('public/assets/army.json','utf8'))
  const seen=await page.evaluate(async(kinds)=>{
    const g=window.__game,r=window.armyReview
    // Stage two actors of each parity for the two falls. Ranged slots apply per encounter.
    const seen:Record<string,string[]>={}
    for(const kind of kinds){
      g.restart();g.deploy();g.spawn(kind)
      const e=r.actors()[0]
      e.pos={x:0,z:2};e.prev={...e.pos};e.formation=undefined;e.yaw=0
      r.look([1,1.7,-3],[0,.9,2],39)
      const clips=new Set<string>()
      async function pose(expected:string|undefined){
        const sample=r.sample()[0]
        if(expected && sample.name!==expected)throw Error(kind+' expected '+expected+', got '+sample.name)
        clips.add(sample.name!)
        await new Promise(requestAnimationFrame)
        return sample
      }
      await pose(kind==='drummer'?'drum':'idle')
      e.prev.z=e.pos.z-.026;await pose('walk')
      e.prev.z=e.pos.z-.10;await pose(kind==='powder'?'scramble':'run')
      if(kind==='pike'){
        e.formation=1;await pose('formation');e.formation=undefined;await pose('scatter')
      }
      e.prev={...e.pos}
      if(e.usesRangedRules){
        e.retreatDistance=1;e.prev.z+=.04;await pose('retreat');e.retreatDistance=0;e.prev={...e.pos}
        e.cowering=true;await pose('cower');e.rangedMelee=true
        e.wind=e.attack!.wind;e.state='wind';e.age=15;await pose('jab')
        e.state='active';e.active=1;e.age=0;await pose('jab')
        e.rangedMelee=e.cowering=false;e.state='rest';e.rangedRecovery=21;await pose('recover');e.rangedRecovery=0
      }
      if(e.attack){
        e.wind=e.attack.wind;e.active=e.attack.active;e.state='wind';e.age=Math.floor(e.wind*.85)
        await pose('attack');e.state='active';e.age=0
        const contact=await pose('attack');if(contact.tick!==e.wind)throw Error('Contact row drift')
        e.stop=3;e.age=2;const held=await pose('attack')
        if(held.row!==contact.row)throw Error('Hit-stop advanced bone palette')
        e.stop=0;await pose('attack');e.state='rest';await pose('attack');e.state='chase'
      }
      if(kind==='berserker'){
        e.followUp=true;e.state='wind';await pose('second');e.state='chase';e.enrage=true;await pose('roar')
        for(let i=0;i<24;i++)r.sample()
        e.prev.z-=.10;await pose('rageRun');e.prev={...e.pos}
        e.state='wind';await pose('rageSecond');e.followUp=false;await pose('rageAttack');e.state='chase'
      }
      if(kind==='shield'){
        e.flash=2;await pose('block');e.flash=0
        e.guardUntil=g.getState().tick+120;await pose('broken')
        for(let i=0;i<20;i++)r.sample();e.guardUntil=0
      }
      if(kind==='drummer'){e.auraUntil=g.getState().tick+60;await pose('silenced');e.auraUntil=0}
      if(kind==='charger'){e.stagger=90;await pose('stun');e.stagger=0;r.sample()}
      e.stagger=6;await pose('flinch');e.vx=.14;await pose('push');e.stagger=e.vx=0
      e.height=.55;e.vy=.16;await pose('flight');e.height=e.vy=0;await pose('land')
      for(let i=0;i<14;i++)r.sample()
      e.hp=0;await pose(e.id%2?'deathA':'deathB')
      // Start the adjacent parity through the same normal spawn path.
      if(e.kind==='pike' && r.actors().length>1){
        const other=r.actors()[1];other.hp=0
        for(const state of r.sample())clips.add(state.name!)
      } else {
        r.actors().splice(0);g.spawn(kind);const other=r.actors()[0];other.hp=0;await pose(other.id%2?'deathA':'deathB')
      }
      seen[kind]=[...clips]
    }
    return seen
  },kinds)
  for(const k of kinds){
    const expected=Object.keys(meta.models[k].clips).filter(n=>!(k==='drummer'&&n==='idle')&&!(k==='powder'&&n==='run'))
    expect(expected.filter(n=>!seen[k].includes(n)),k).toEqual([])
  }
  expect(errors).toEqual([])
})

test('잿빛 군세 · 그레이박스와 모델 단독 로딩 실패',async({page})=>{
  const errors=errorsOf(page)
  let requests=0
  await page.route('**/assets/army.glb',route=>{requests++;return route.fulfill({status:200,body:'invalid army model'})})
  for(const gray of [true,false]){
    await page.goto('/?nolock=1'+(gray?'&gfx=graybox':''))
    await page.getByRole('button',{name:'클릭해서 시작'}).click()
    await page.evaluate(()=>{window.__game.deploy();window.__game.spawn('grunt',3)})
    await expect.poll(()=>page.evaluate(()=>window.__game.getState().tick)).toBeGreaterThan(30)
    const graphics=await page.evaluate(()=>window.__game.getState().graphics)
    expect(graphics.army).toBe('mannequin')
    expect(graphics.hero).toBe(gray?'mannequin':'lancer')
    expect(requests).toBe(gray?0:1)
  }
  expect(errors).toEqual([])
})

test('잿빛 군세 · 여섯 전투 장면',async({page})=>{
  const errors=errorsOf(page)
  await page.setViewportSize({width:1920,height:1080});await boot(page)
  for(const view of ['near','middle','whirlwind','formation','screen','aura']){
    await page.evaluate(({view,kinds})=>{
      const g=window.__game,r=window.armyReview;g.restart();g.deploy()
      if(view==='whirlwind') {
        window.stepReview(9,{})
        for(const n of [18,19,22,24])window.stepReview(n,{pressed:['light']})
        window.stepReview(32,{pressed:['heavy'],held:true})
        if(g.getState().player.state!=='heavy4')throw Error('Spin entry '+JSON.stringify(g.getState().player))
      }
      const list:readonly Kind[]=view==='formation'?['pike']:view==='screen'?['shield','thrower','shield']:
        view==='aura'?['drummer','grunt','berserker','charger','grunt','shield']:kinds
      for(const k of list)g.spawn(k)
      if(['near','middle','whirlwind'].includes(view))g.spawn('grunt',view==='middle'?22:7)
      const p=g.getState().player.pos
      r.actors().forEach((e,i)=>{
        let x=((i%5)-2)*1.38+Math.sin(i*.81)*.24,z=2.7+Math.floor(i/5)*1.54
        if(view==='formation'){x=-3.8+(i-(r.actors().length-1)/2)*1.5;z=4}
        if(view==='screen'){x=-3+(e.kind==='thrower'?.68:i===0?-1.05:1.05);z=e.kind==='thrower'?5.95:2.85}
        if(view==='aura'){x=i===0?0:Math.cos(i*2.4)*3;z=i===0?5:4+Math.sin(i*2.4)*2}
        if(view==='whirlwind'){const a=i*2.39996,d=1.5+.12*(i%9);x=Math.sin(a)*d;z=Math.cos(a)*d;e.hp=1}
        e.pos={x:p.x+x,z:p.z+z};e.prev={...e.pos};e.yaw=Math.atan2(-x,-z);e.cool=0
        if(e.kind==='pike')e.yaw=Math.PI
        if(view==='near'&&i===0){e.state='wind';e.wind=e.attack!.wind;e.age=e.wind-6}
        if(view==='screen'&&e.kind==='thrower'){e.state='wind';e.wind=e.attack!.wind;e.age=31}
      })
      if(view==='whirlwind'){
        for(let i=0;i<45 && (!g.getState().kills || g.getState().graphics.motion!=='heavy4');i++)window.stepReview(1,{held:true})
        window.stepReview(8,{held:true})
        if(!g.getState().kills || g.getState().player.state!=='heavy4')throw Error('Missing whirlwind kill '+JSON.stringify(g.getState().player))
      } else if(view==='near'||view==='middle')window.stepReview(15,{pressed:['light']})
      else if(view==='aura')window.stepReview(2,{})
      else r.sample()
      if(view==='near'){
        // Inspect the last wind tick with hit flash expired, at the original G4 camera.
        const soldier=r.actors().find(e=>e.kind==='grunt' && e.hp>0)!
        soldier.state='wind';soldier.wind=soldier.attack!.wind;soldier.age=soldier.wind-1
        soldier.flash=soldier.stop=soldier.stagger=0
        r.sample()
      }
      const camera:Record<string,number[][]>={
        near:[[-2.7,1.67,-2.9],[0,.95,2.55]],middle:[[-5.4,3.6,-6.3],[0,1,5.1]],
        whirlwind:[[-4.3,2.7,-5.5],[0,.88,.3]],formation:[[-8.8,2.6,-2.4],[-3.8,.91,3.0]],
        screen:[[-.65,2.64,-1.45],[-3,.99,4.03]],aura:[[-5.1,3.2,-3.2],[0,.9,4.5]],
      }
      const [eye,target]=camera[view];eye[0]+=p.x;eye[2]+=p.z;target[0]+=p.x;target[2]+=p.z
      r.look(eye,target,view==='middle'?48:43)
    },{view,kinds})
    await present(page)
    expect(await page.evaluate(()=>window.__game.getState().graphics.armyVisible)).toBeGreaterThan(0)
    await page.screenshot({path:'art/previews/g4b/game-'+view+'.png'})
  }
  expect(errors).toEqual([])
})

