import { expect, test, type Page } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import sharp, {type OverlayOptions} from 'sharp'
import { bossDefinitions, type BossId } from '../../src/data/bosses'
import type { Boss } from '../../src/entities/boss/boss'
import type {} from '../../src/main'

const dest='art/previews/g5a'
const capturing=process.env.G5_PREVIEW==='1'
const ids=Object.keys(bossDefinitions) as BossId[]
declare global {
  interface Window {
    bossReview:{
      actors:()=>Boss[]
      placePlayer:(x:number,z:number)=>void
      counter:()=>boolean
      shots:()=>{pos:{x:number;z:number};prev:{x:number;z:number};yaw:number;speed:number}[]
      columns:()=>{pos:{x:number;z:number};radius:number;hp:number}[]
      landmark:(id:BossId,name:string)=>number[]|undefined
      kill:()=>void
      marks:(show:boolean)=>void
      pose:()=>{type:BossId;model:string;clip?:string;time?:number}[]
      tell:(index:number)=>void
      project:(x:number,z:number)=>number[]
    }
  }
}
const present=(page:Page)=>page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
function observe(page:Page){
  const errors:string[]=[]
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  page.on('pageerror',e=>errors.push(e.message))
  return errors
}
async function open(page:Page,id:BossId,gray=false,ascension=10){
  await page.addInitScript(()=>localStorage.setItem('courtyard.graphics.v1',JSON.stringify({quality:'medium',auto:false})))
  await page.goto('/?review=1&nolock=1&seed=817'+(gray?'&gfx=graybox':''))
  await page.getByRole('button',{name:'클릭해서 시작'}).click()
  await page.evaluate(({id,ascension})=>{
    const g=window.__game;g.unlockAll();g.selectStage(1,ascension)
    g.setTuning('director.spawnRate',0);g.setTuning('director.initial',0);g.setGod(true)
    g.deploy();window.stepReview(0,{});g.spawnBoss(id);window.armyReview.actors().splice(0)
  },{id,ascension})
}
test('보스 모델 로딩 실패와 그레이박스',async({page})=>{
  const errors=observe(page)
  let requests=0,bad:BossId='breaker'
  const warnings:string[]=[]
  page.on('console',m=>{if(m.type()==='warning')warnings.push(m.text())})
  await page.route(/assets\/(breaker|stalker|behemoth)\.glb(\.gz)?$/,route=>{
    requests++
    return new RegExp('/'+bad+'\.glb(\.gz)?$').test(route.request().url())
      ? route.fulfill({status:200,body:'invalid model'}) : route.continue()
  })
  await open(page,bad,true)
  await page.evaluate(()=>window.stepReview(144,{}));await present(page)
  expect(requests).toBe(0)
  expect(await page.evaluate(()=>window.bossReview.pose().map(p=>p.model))).toEqual(ids.map(()=>'mannequin'))
  for(const id of ids){
    bad=id
    await open(page,id)
    await page.waitForFunction(id=>window.bossReview.pose().filter(p=>p.type!==id).every(p=>p.model==='armored'),id)
    await expect.poll(()=>warnings.filter(w=>w.includes('보스 모델 로딩 실패')&&w.includes(id)).length).toBeGreaterThan(0)
    await page.evaluate(()=>window.stepReview(144,{}))
    await present(page)
    expect(await page.evaluate(id=>window.bossReview.pose().find(p=>p.type===id)?.model,id)).toBe('mannequin')
    expect(await page.evaluate(()=>window.__game.getState().tick)).toBeGreaterThanOrEqual(144)
  }
  expect(requests).toBe(9)
  expect(errors).toEqual([])
})

type Panel={image:Buffer;label:string;outline?:number[][];lines?:number[][][]}
async function sheet(name:string,rows:Panel[][]){
  if(!capturing)return
  const w=510,h=287,caption=36
  const tiles:OverlayOptions[]=[]
  for(const [iy,row] of rows.entries())for(const [ix,p] of row.entries()){
    const x=ix*w,y=iy*(h+caption)
    const lines=[...(p.outline?[p.outline]:[]),...(p.lines??[])].map(line=>line.map(([px,py])=>(px*w/1920).toFixed(1)+','+(py*h/1080).toFixed(1)).join(' '))
    tiles.push({input:await sharp(p.image).resize(w,h).png().toBuffer(),left:x,top:y})
    tiles.push({input:Buffer.from('<svg width="'+w+'" height="'+(h+caption)+'">'+
      lines.map(points=>'<polygon points="'+points+'" fill="#f1b564" fill-opacity=".12" stroke="#f9c377" stroke-width="1.8"/>').join('')+
      '<text x="13" y="'+(h+24)+'" font-family="Arial" font-size="15" fill="#eee9df">'+p.label+'</text></svg>'),left:x,top:y})
  }
  await sharp({create:{width:w*Math.max(...rows.map(r=>r.length)),height:(h+caption)*rows.length,channels:3,background:'#262827'}})
    .composite(tiles).png().toFile(dest+'/'+name+'.png')
}

const patterns={
  breaker:[['sweep',1],['slam',1],['triple',3],['charge',1],['pillar',1]],
  stalker:[['cuts',3],['feint',3],['pass',1],['leap',1],['parry',1],['knives',1],['five',5],['cross',2],['counter',2]],
  behemoth:[['rush',1],['horn',1],['kick',1],['stomp',3],['bellow',1],['tripleRush',3],['turn',1]],
} as const

for(const id of ids)test('보스 동작과 접촉 시트 '+id,async({page})=>{
  test.setTimeout(360000)
  const errors=observe(page)
  await page.setViewportSize({width:1920,height:1080})
  await open(page,id,false,10)
  await page.waitForFunction(id=>window.bossReview.pose().some(s=>s.type===id && s.model==='armored'),id)
  const snap=async(name:string)=>{
    if(capturing)await page.screenshot({path:dest+'/game-'+id+'-'+name+'.png'})
  }
  for(const [i,ticks] of [18,36,33].entries()){
    await page.evaluate(n=>window.stepReview(n,{}),ticks);await present(page)
    await snap('intro-'+(i+1))
  }
  await page.evaluate(()=>{window.stepReview(42,{});window.armyReview.actors().splice(0)})
  const contacts:unknown[]=[]
  for(const [pattern,count] of patterns[id]){
    const rows:Panel[][]=[]
    for(let combo=0;combo<count;combo++){
      const row:Panel[]=[]
      const data=await page.evaluate(({pattern,combo})=>{
        const r=window.bossReview,b=r.actors()[0]
        if(combo===0){
          if(pattern==='counter'){
            b.stop=600
            window.stepReview(600,{})
          }
          b.intro=b.roar=b.poise.groggy=b.flash=b.stop=b.stagger=0
          b.second=['five','cross','tripleRush','pillar'].includes(pattern)
          const lane=['tripleRush','turn','rush'].includes(pattern)
          b.marks.length=b.waves.length=0
          if(pattern==='tripleRush')for(const col of r.columns())if(Math.abs(col.pos.x)<3.5)col.hp=0
          r.placePlayer(lane?0:-4,pattern==='tripleRush'?-22:pattern==='counter'?1.5:0)
          b.pos={x:lane?0:-4,z:pattern==='tripleRush'?16:4.7};b.prev={...b.pos}
          b.combo=0
          const modes:Record<string,string>={five:'cuts',cross:'pass',tripleRush:'rush',turn:'rush',counter:'parry'}
          b.mode=modes[pattern]??pattern;b.yaw=b.prevYaw=Math.PI
          r.tell(0);b.prevYaw=b.yaw
          if(pattern==='counter'&&!r.counter())throw Error('Missing parry deflection')
        }
        if(pattern==='tripleRush' && combo && b.state==='rest'&&!b.poise.groggy){
          for(let n=0;n<120 && (b.state as string)!=='wind';n++)window.stepReview(1,{})
        }
        if(b.state!=='wind')throw Error(pattern+' link '+combo+' '+b.state)
        return {wind:b.wind,active:b.active,mode:b.mode}
      },{pattern,combo})
      for(const [j,state] of (['wind','active','rest'] as const).entries()){
        const sample=await page.evaluate(({j,pattern})=>{
          const r=window.bossReview,b=r.actors()[0]
          r.marks(j!==0)
          const tick=()=>window.stepReview(1,{})
          const oldWind=b.wind
          if(j===0)while(b.state==='wind' && b.age<Math.max(0,b.wind-6))tick()
          if(j===1){
            for(let n=0;n<180&&b.state==='wind';n++)tick()
            if(pattern==='turn' && b.state==='active'){
              r.placePlayer(b.pos.x+9,b.pos.z-2)
              while(b.state==='active' && b.age<b.active*.50+1)tick()
            }
          }
          if(j===2){
            for(let n=0;n<180&&b.state==='active';n++){
              if(pattern==='tripleRush'&&b.age>=b.active*.72)r.placePlayer(0,b.combo%2===0?24:-24)
              tick()
            }
            if(b.state==='rest' && b.rest>1)window.stepReview(Math.floor(b.rest*.32),{})
          }
          const dist=b.mode==='bellow'?18:b.type==='breaker'?10.0:b.type==='behemoth'?8.3:5.75
          const ca=b.yaw+(b.mode==='kick'?1.87:.85)
          window.armyReview.look([b.pos.x+Math.sin(ca)*dist,(b.mode==='bellow'?7:3.0)+b.elevation,b.pos.z+Math.cos(ca)*dist],
            [b.pos.x,(b.type==='breaker'?2.87:1.36)+b.elevation,b.pos.z],46)
          return {age:b.age,wind:oldWind,active:b.active,rest:b.rest,state:b.state,mode:b.mode,groggy:b.poise.groggy}
        },{j,pattern})
        await present(page)
        const pose=await page.evaluate(id=>window.bossReview.pose().find(p=>p.type===id),id)
        expect(pose?.model).toBe('armored')
        if(sample.groggy)expect(pose?.clip).toBe('crash')
        else if(sample.mode==='rush' && sample.state==='rest')expect(pose?.clip).toMatch(/rush|slide/)
        else expect(pose?.clip,JSON.stringify({pattern,combo,j,sample})).toContain(sample.mode)
        if(j===1 && pattern!=='parry')expect(sample.state,pattern).toBe('active')
        if(j===1 && sample.state==='active'){
          const contact=await page.evaluate(()=>{
            const r=window.bossReview,b=r.actors()[0],o=b.attackOrigin
            const names=b.type==='behemoth'?(b.mode==='kick'?['hoofrearl','hoofrearr']:b.mode==='stomp'?['hooffrontl','hooffrontr']:['hornl','hornr']):
              b.type==='breaker'?['tipr']:['tipr','tipl']
            return {origin:o,yaw:b.attackYaw,area:b.area(),landmarks:Object.fromEntries(names.map(n=>[n,r.landmark(b.type,n)]))}
          })
          contacts.push({pattern,combo,pose,...contact})
        }
        if(!capturing)continue
        const outline=state==='active' && pattern!=='parry' && pattern!=='knives'?await page.evaluate(()=>{
          const b=window.bossReview.actors()[0],a={...b.area()},o={...b.attackOrigin},y=b.attackYaw
          if(b.state==='active' && (b.mode==='rush'||b.mode==='pass')){
            const dx=b.pos.x-b.prev.x,dz=b.pos.z-b.prev.z
            o.x-=dx;o.z-=dz;a.reach=Math.hypot(dx,dz)
          }
          const local:number[][]=[]
          if(a.shape==='box'){
            for(const [x,z] of [[-1,0],[1,0],[1,1],[-1,1]])local.push([x*a.width/2,z*a.reach])
          }else{
            const angle=a.shape==='circle'?2*Math.PI:a.angle*Math.PI/180
            if(a.shape==='sector')local.push([0,0])
            for(let i=0;i<=64;i++){const t=angle*(i/64-.5);local.push([Math.sin(t)*a.reach,Math.cos(t)*a.reach])}
          }
          return local.map(([x,z])=>window.bossReview.project(o.x+x*Math.cos(y)+z*Math.sin(y),o.z+z*Math.cos(y)-x*Math.sin(y)))
        }):undefined
        const lines=pattern==='knives' && j>0?await page.evaluate(speed=>{
          const r=window.bossReview
            return r.shots().filter(s=>s.speed===speed*r.actors()[0].tempo).map(s=>{
            const x=Math.cos(s.yaw),z=-Math.sin(s.yaw)
            // Each moving segment tests against a player-centred disk of radius 0.4 m.
            const path:number[][]=[]
            for(const [point,side] of [[s.pos,1],[s.prev,-1]] as const){
              for(let i=0;i<=16;i++){
                const a=Math.PI*(i/16-.5)
                path.push(r.project(point.x+.4*side*(x*Math.sin(a)-z*Math.cos(a)),
                  point.z+.4*side*(z*Math.sin(a)+x*Math.cos(a))))
              }
            }
            return path
          })
        },bossDefinitions.stalker.knives.speed):undefined
        row.push({image:await page.screenshot({type:'jpeg',quality:89}),label:pattern+' '+(combo+1)+'   /   '+({wind:'Wind',active:'Contact',rest:'Recovery',chase:'Approach'}[sample.state])+'   /   t'+
          (sample.state==='wind'?sample.age:sample.age+data.wind+(sample.state==='rest'?data.active:0)),outline,lines})
        if(combo===0&&patterns[id].slice(0,3).some(([p])=>p===pattern)&&j<2){
          await page.evaluate(()=>window.bossReview.marks(true));await present(page)
          await snap(state+'-'+pattern)
        }
      }
      rows.push(row)
    }
    await sheet(id+'-'+pattern,rows)
  }
  if(id!=='stalker'){
    for(const collision of (id==='breaker'?['column']:['column','wall'])){
      await page.evaluate(({id,collision})=>{
        const r=window.bossReview,b=r.actors()[0]
        const c=r.columns().find(c=>c.hp>0)!
        b.second=false;b.intro=b.roar=b.poise.groggy=b.stop=b.stagger=0
        const z=collision==='column'?c.pos.z:43.4,x=collision==='column'?c.pos.x:0
        b.pos={x,z:z-8.4};b.prev={...b.pos};r.placePlayer(x,z+.4)
        b.mode=id==='breaker'?'charge':'rush';b.combo=0;r.tell(0)
        window.armyReview.look([x-8,3.6,z-8],[x,1.45,z-2],55)
        window.stepReview(b.wind-5,{})
      },{id,collision})
      const row:Panel[]=[]
      for(let j=0;j<3;j++){
        if(j===1)await page.evaluate(()=>{
          const b=window.bossReview.actors()[0]
          for(let n=0;n<110 && b.state!=='rest';n++)window.stepReview(1,{})
        })
        if(j===2)await page.evaluate(n=>window.stepReview(n,{}),collision==='wall'?11:22)
        await present(page)
        const sampled=await page.evaluate(id=>window.bossReview.pose().find(s=>s.type===id),id)
        if(j>0)expect(sampled?.clip).toBe(collision==='column'?'crash':'slide')
        if(capturing)row.push({image:await page.screenshot({type:'jpeg',quality:89}),label:collision+'   /   '+sampled?.clip+'   /   t'+Math.round(sampled?.time??0)})
      }
      await sheet(id+'-'+collision,[row])
    }
  }
  if(capturing)writeFileSync(dest+'/'+id+'-contact.json',JSON.stringify(contacts,null,2))
  if(id==='stalker' && capturing){
    const start=bossDefinitions.stalker.cuts.winds.slice(0,2).reduce((sum,w)=>sum+w+bossDefinitions.stalker.cuts.active,0)
    const common=[12,start+4,start+14,start+26,start+38,start+44]
    const rows:Panel[][]=[]
    for(const mode of ['cuts','feint']){
      await page.evaluate(mode=>{
        const r=window.bossReview,b=r.actors()[0];r.marks(false);b.mode=mode;b.combo=0;b.second=false;b.poise.groggy=0
        b.pos={x:-4,z:4.7};b.prev={...b.pos};r.placePlayer(-4,0);r.tell(0)
        window.armyReview.look([-8,2.15,.95],[-4,1.18,4.7],46)
      },mode)
      const row:Panel[]=[]
      let last=0
      for(const t of common){
        await page.evaluate(n=>window.stepReview(n,{}),t-last);last=t;await present(page)
        const current=await page.evaluate(()=>{const b=window.bossReview.actors()[0];return b.state+' '+(b.combo+1)})
        row.push({image:await page.screenshot({type:'jpeg',quality:90}),label:mode+'   /   t'+t+'   /   '+current})
      }
      rows.push(row)
    }
    await sheet('stalker-cuts-feint',rows)
    await page.evaluate(()=>window.bossReview.marks(true))
  }
  for(const [i,f] of [.12,.48,.87].entries()){
    await page.evaluate(()=>{
      const b=window.bossReview.actors()[0];b.mode=b.type==='behemoth'?'horn':b.type==='breaker'?'sweep':'cuts'
      b.pos={x:-4,z:4.7};b.prev={...b.pos};b.yaw=b.prevYaw=Math.PI
      window.bossReview.placePlayer(-4,0)
      const d=b.type==='breaker'?9:b.type==='behemoth'?8:5.3
      window.armyReview.look([-4-d*.77,3.0,4.7-d*.65],[-4,b.type==='breaker'?1.75:1.1,4.7],48)
      b.state='rest';b.poise.groggy=b.stats.groggy
      b.roar=b.intro=b.stop=0;b.age=0
    })
    await present(page)
    await page.evaluate(f=>window.stepReview(Math.round(window.bossReview.actors()[0].stats.groggy*f),{}),f)
    await present(page);await snap('groggy-'+(i+1))
    expect(await page.evaluate(id=>window.bossReview.pose().find(p=>p.type===id)?.clip,id)).toBe('groggy')
  }
  await page.evaluate(()=>{
    const b=window.bossReview.actors()[0]
    b.poise.groggy=b.stop=b.intro=0;b.second=false
    window.__game.skipBossPhase()
    b.state='chase'
  })
  await present(page)
  expect(await page.evaluate(id=>window.bossReview.pose().find(p=>p.type===id)?.clip,id)).toBe('phase')
  await page.evaluate(()=>{
    const r=window.bossReview,b=r.actors()[0];b.roar=0
    b.mode=b.type==='behemoth'?'horn':b.type==='breaker'?'slam':'cuts'
    b.combo=0;r.tell(0);window.stepReview(6,{})
  })
  await present(page)
  const before=await page.evaluate(id=>window.bossReview.pose().find(s=>s.type===id)?.time,id)
  await page.evaluate(()=>{const b=window.bossReview.actors()[0];b.stop=6;b.flash=6;window.stepReview(3,{})})
  await present(page)
  expect(await page.evaluate(id=>window.bossReview.pose().find(s=>s.type===id)?.time,id)).toBe(before)
  await page.evaluate(()=>{window.bossReview.kill();window.stepReview(12,{})})
  await present(page)
  expect(await page.evaluate(id=>window.bossReview.pose().find(s=>s.type===id)?.clip,id)).toBe('death')
  expect(errors).toEqual([])
})

test('승천의 충격파·소환·낙석·발자국',async({page})=>{
  test.setTimeout(150000)
  const errors=observe(page)
  await page.setViewportSize({width:1920,height:1080})
  for(const effect of ['second-ring','summon','rocks','cracks'] as const){
    const id=effect==='second-ring'||effect==='summon'?'breaker':'behemoth'
    await open(page,id,false,10)
    await page.waitForFunction(id=>window.bossReview.pose().some(s=>s.type===id && s.model==='armored'),id)
    const frames=await page.evaluate(effect=>{
      const r=window.bossReview,b=r.actors()[0]
      b.intro=0;b.pos={x:0,z:6};b.prev={...b.pos};r.placePlayer(0,0)
      window.armyReview.look([-10,9,-12],[0,1.45,4],55)
      if(effect==='summon'){
        window.__game.skipBossPhase()
        return [4,Math.floor(b.roar*.6/1.2),Math.ceil(b.roar/1.2)]
      }
      b.mode=effect==='rocks'?'bellow':effect==='cracks'?'rush':'triple'
      b.second=effect==='second-ring';b.combo=b.second?2:0
      if(effect==='cracks')window.armyReview.look([-13,12,-7],[0,.65,-1],62)
      r.tell(0)
      return [Math.max(0,b.ticks(b.wind)-6),b.ticks(b.wind),b.ticks(b.wind)+b.ticks(b.active)]
    },effect)
    const row:Panel[]=[]
    let elapsed=0
    for(let j=0;j<(effect==='summon'?3:4);j++){
      if(j===2 && effect!=='summon'){
        const delta=await page.evaluate(effect=>{
          const b=window.bossReview.actors()[0]
          if(effect==='second-ring'){
            if(b.waves.length!==2)throw Error('Missing phase-two shockwave')
            return b.waves[1].wait+3
          }
          if(effect==='rocks'){
            if(b.marks.filter(m=>m.kind==='rock').length!==6)throw Error('Missing rock warning')
            return b.marks[0].due-window.__game.getState().tick-9
          }
          return Math.ceil(b.active*.26)
        },effect)
        frames[2]=elapsed+delta
      }
      if(j===3){
        const delta=await page.evaluate(effect=>{
          const b=window.bossReview.actors()[0]
          if(effect==='cracks'&&!b.marks.some(m=>m.kind==='crack'))throw Error('Missing ascension crack')
          return effect==='second-ring'?12:Math.max(1,Math.min(...b.marks.map(m=>m.due))-window.__game.getState().tick)
        },effect)
        frames[3]=elapsed+delta
      }
      const n=frames[j]-elapsed;elapsed=frames[j]
      // Project the actual expiring ground areas before stepGround removes them.
      const marks=await page.evaluate(()=>window.bossReview.actors()[0].marks.map(m=>({...m})))
      if(j===2 && effect==='summon'){
        const gain=await page.evaluate(n=>{
          window.stepReview(n-1,{})
          const before=window.__game.getState().enemies.grunt
          window.stepReview(1,{})
          return window.__game.getState().enemies.grunt-before
        },n)
        expect(gain).toBe(bossDefinitions.breaker.second.summon)
      }else await page.evaluate(n=>window.stepReview(n,{}),n)
      await present(page)
      if(!capturing)continue
      const lines=await page.evaluate(({marks,j,effect})=>{
        const r=window.bossReview,b=r.actors()[0],tick=window.__game.getState().tick
        const areas= j===3?marks.filter(m=>m.due===tick):[]
        const circle=(x:number,z:number,rad:number)=>Array.from({length:57},(_,i)=>r.project(x+rad*Math.cos(i*Math.PI/28),z+rad*Math.sin(i*Math.PI/28)))
        if(effect==='second-ring' && j>=2)return b.waves.filter(w=>w.wait===0).map(w=>circle(w.pos.x,w.pos.z,w.radius))
        return areas.map(m=>m.kind==='rock'?circle(m.pos.x,m.pos.z,m.area.reach):
          [[-1,0],[1,0],[1,1],[-1,1]].map(([side,z])=>r.project(m.pos.x+side*m.area.width*.5*Math.cos(m.yaw)+z*m.area.reach*Math.sin(m.yaw),
            m.pos.z-side*m.area.width*.5*Math.sin(m.yaw)+z*m.area.reach*Math.cos(m.yaw))))
      },{marks,j,effect})
      const phase=effect==='summon'?['Roar','Call','Reinforcements'][j]:['Wind','Release','Warning / travel','Contact'][j]
      row.push({image:await page.screenshot({type:'jpeg',quality:89}),label:effect+'   /   '+phase+'   /   t'+elapsed,lines})
    }
    await sheet(id+'-'+effect,[row])
  }
  expect(errors).toEqual([])
})

