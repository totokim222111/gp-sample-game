import { expect,test,type Page } from '@playwright/test'
import { existsSync,writeFileSync } from 'node:fs'
import sharp from 'sharp'
import type { EnemyKind } from '../../src/data/enemies'
import type {} from '../../src/main'

const dest='art/previews/g5b'
const capture=process.env.G5B_PREVIEW==='1'
const present=(page:Page)=>page.evaluate(()=>new Promise<void>(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
function errorsOf(page:Page){
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  return errors
}
async function open(page:Page,gray=false,pause=true){
  await page.addInitScript(()=>localStorage.setItem('courtyard.graphics.v1',JSON.stringify({quality:'medium',auto:false})))
  await page.goto('/?review=1&nolock=1&seed=817'+(gray?'&gfx=graybox':''))
  await page.getByRole('button',{name:'클릭해서 시작'}).click()
  await page.evaluate(pause=>{
    const g=window.__game
    g.unlockAll();g.selectStage(1,5);g.setGod(true)
    g.setTuning('director.spawnRate',0);g.setTuning('director.initial',0)
    g.deploy()
    if(pause)window.stepReview(0,{})
    window.bossReview.placePlayer(0,0)
    window.armyReview.look([1.7,5.8,11],[0,1,-2],55)
  },pause)
}

test('중간보스 모델 실패와 그레이박스에서 마네킹으로 진행',async({page})=>{
  const errors=errorsOf(page)
  const warnings:string[]=[]
  page.on('console',m=>{if(m.type()==='warning')warnings.push(m.text())})
  let requests=0
  // Every miniboss file, old pack and new models alike, plus the gzip copies the build serves first.
  await page.route(/\/assets\/(minis|armored|mace|houndmaster|tower|gunner|hound|mortar)\.glb(\.gz)?$/,route=>{
    requests++
    return route.fulfill({status:200,body:'invalid glTF'})
  })
  for(const gray of [true,false]){
    await open(page,gray)
    await page.evaluate(()=>{
      for(const kind of ['armored','mace','houndmaster','tower','gunner'] as const)window.__game.spawn(kind)
      window.stepReview(105,{})
    })
    if(!gray)await expect.poll(()=>warnings.some(w=>w.includes('중간보스 모델 로딩 실패'))).toBe(true)
    await present(page)
    const state=await page.evaluate(()=>window.__game.getState())
    expect(state.graphics.minis).toBe('mannequin')
    expect(state.enemies).toMatchObject({armored:1,mace:1,houndmaster:1,hound:3,tower:1,gunner:1,mortar:1})
    expect(state.graphics.draws).toBeGreaterThan(0)
  }
  // Seven new models and, once they fail, the old pack as a fallback: each asked for exactly once, greybox asks for none.
  expect(requests).toBe(8)
  expect(errors).toEqual([])
})

test('중간보스 판정 틱, 연계, 방패 파손, 사냥개와 박격포',async({page})=>{
  const errors=errorsOf(page)
  await page.setViewportSize({width:1920,height:1080})
  await open(page)
  await page.waitForFunction(()=>window.__game.getState().graphics.minis==='field')
  const coverage=await page.evaluate(async()=>{
    const g=window.__game,r=window.armyReview,v=window.miniReview
    const seen=new Set<string>()
    const step=(n=1)=>window.stepReview(n,{})
    const frame=()=>new Promise<void>(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())))
    const put=(e:ReturnType<typeof r.actors>[number],x:number,z:number)=>{
      e.pos={x,z};e.prev={...e.pos};e.yaw=0
    }
    const wait=(label:string,predicate:()=>boolean,limit=240)=>{
      for(let i=0;i<limit&&!predicate();i++)step()
      if(!predicate())throw Error('Missing simulation state '+label)
    }
    const read=async(kind:string,clip:string)=>{
      await frame()
      const pose=v.pose().find(p=>p.kind===kind && p.clip===clip)
      if(!pose)throw Error(kind+' '+clip+' missing '+JSON.stringify(v.pose()))
      seen.add(kind+'/'+clip)
      return pose
    }
    const start=(kind:EnemyKind,gap:number)=>{
      r.actors().splice(0)
      g.spawn(kind)
      const e=r.actors().find(a=>a.kind===kind)!
      put(e,0,-gap)
      window.bossReview.placePlayer(0,0)
      return e
    }
    const attack=async(e:ReturnType<typeof r.actors>[number],index:number,clip:string,gap:number)=>{
      e.set('chase');e.cool=0;e.pattern=index;e.followUp=false;e.rangedRecovery=0;e.stop=0
      put(e,0,-gap)
      wait(e.kind+clip,()=>e.state==='wind' && e.attackIndex===index)
      await read(e.kind,clip)
      wait(e.kind+' contact',()=>e.state==='active'||(e.kind==='tower' && e.state==='wind' && e.attackIndex===3))
      return read(e.kind,e.kind==='tower'&&index===0?'charge':index===2&&e.kind==='tower'?'thrust':clip)
    }
    const armor=start('armored',2.2)
    await attack(armor,0,'slam',2.2)
    await attack(armor,1,'swing',2.35)
    armor.poise.groggy=180;step(15);await read('armored','groggy')

    const mace=start('mace',4)
    const first=await attack(mace,0,'spins',4)
    wait('second spin',()=>mace.followUp&&mace.state==='active')
    const second=await read('mace','spins')
    if(second.time-first.time!==38)throw Error('Spin interval '+JSON.stringify([first,second]))
    const range=(point:number[],e:ReturnType<typeof r.actors>[number])=>Math.hypot(point[0]-e.pos.x,point[2]-e.pos.z)
    if(Math.abs(range(second.contact!,mace)-5)>.20)throw Error('Flail contact radius')
    await attack(mace,1,'lodge',5.1)
    wait('embedded',()=>mace.state==='rest');step(40)
    const lodged=await read('mace','lodge')
    if(lodged.contact![1]>.40)throw Error('Flail did not stay embedded')
    // Stand outside the line when the chain releases so its full extension can be sampled.
    put(mace,0,-8);mace.cool=0;mace.set('chase');mace.pattern=2
    wait('pull wind',()=>mace.state==='wind')
    await read('mace','pull')
    window.bossReview.placePlayer(3,0)
    wait('pull contact',()=>mace.state==='active')
    await read('mace','pull')
    put(mace,0,-8);mace.cool=0;mace.set('chase');mace.pattern=2
    window.bossReview.placePlayer(0,0)
    wait('pull wind on target',()=>mace.state==='wind')
    // A landed pull announces the spin for 24 ticks now; it used to strike on the very tick of the pull.
    wait('announced spin after pull',()=>mace.state==='wind'&&mace.attackIndex===0)
    await read('mace','spins')
    wait('spin after pull',()=>mace.state==='active'&&mace.attackIndex===0)
    await read('mace','spins')

    const master=start('houndmaster',6)
    const dogs=r.actors().filter(a=>a.kind==='hound')
    dogs.forEach((dog,i)=>put(dog,-1+i,-8.5))
    step(2);await read('hound','run')
    const whip=await attack(master,0,'whip',5.5)
    if(Math.abs(range(whip.contact!,master)-7)>.12)throw Error('Whip reach')
    await attack(master,1,'whistle',6)
    await read('hound','bite')
    step(13);await read('hound','pant')
    dogs[0].height=.85;dogs[0].vy=.07;step();await read('hound','flight')
    dogs[0].stop=7
    v.destroy(dogs[0]);step(2);await read('hound','death')
    v.destroy(master)
    wait('surviving hound released',()=>dogs.slice(1).some(d=>!d.stop&&!d.stagger&&!d.height))
    step(2);await read('hound','flee')
    const frenzied=start('houndmaster',5.6)
    for(const dog of r.actors().filter(e=>e.kind==='hound'))dog.hp=0
    await attack(frenzied,0,'whip',5.6)
    wait('frenzy follow-up',()=>frenzied.followUp&&frenzied.state==='wind')
    await read('houndmaster','rageWhip')

    const tower=start('tower',5.5)
    await attack(tower,0,'shieldWind',5.5)
    tower.chargeLeft=0
    await attack(tower,1,'shieldSlam',4.2)
    await attack(tower,2,'push',2.1)
    v.combat().damageShield(tower,800)
    await read('tower','broken')
    step(28)
    const broken=await read('tower','groggy')
    if(broken.shield!==-1)throw Error('Broken shield still attached')
    tower.poise.groggy=0
    await attack(tower,3,'thrust',3.25)

    const gunner=start('gunner',9.6)
    step(20);await read('gunner','setup')
    wait('mortar installed',()=>r.actors().some(e=>e.kind==='mortar'))
    const mortar=r.actors().find(e=>e.kind==='mortar')!
    const right=await read('mortar','idle')
    if(Math.hypot(right.position[0]-mortar.pos.x,right.position[2]-mortar.pos.z)>.001)throw Error('Mortar world position')
    wait('salvo',()=>Boolean(v.combat().salvos.get(gunner)))
    await read('mortar','recoil')
    await read('gunner','salvo')
    for(let i=2;i<=3;i++){
      wait('round '+i,()=>v.combat().salvos.get(gunner)?.fired===i)
      await read('mortar','recoil')
    }
    v.destroy(mortar);step()
    await read('gunner','panic')
    if(!v.pose().some(p=>p.kind==='mortar' && p.wreck))throw Error('Missing ruined mortar')
    step(61);await read('gunner','reinstall')
    wait('replacement',()=>r.actors().some(e=>e.kind==='mortar'))
    window.bossReview.placePlayer(0,-5.1)
    wait('barrel wind',()=>gunner.state==='wind'&&gunner.attackIndex===1)
    await read('gunner','barrel')
    wait('rolling barrel',()=>v.combat().barrels.length>0)
    await read('gunner','barrel')
    step(31)
    put(gunner,0,-2.8);gunner.set('chase');gunner.rangedRecovery=0
    window.bossReview.placePlayer(0,0)
    step();await read('gunner','cower')
    put(gunner,0,-1.3);gunner.rangedMeleeCool=0
    wait('close jab',()=>gunner.state==='wind'&&gunner.rangedMelee)
    await read('gunner','jab')
    wait('jab contact',()=>gunner.state==='active')
    await read('gunner','jab')
    return [...seen]
  })
  expect(coverage).toHaveLength(31)
  expect(errors).toEqual([])
  if(capture)writeFileSync(dest+'/browser-coverage.json',JSON.stringify(coverage,null,2))
})

test('중간보스 혼합 전투와 탑방패 내구도 검수',async({page})=>{
  const errors=errorsOf(page)
  await page.setViewportSize({width:1920,height:1080})
  await open(page)
  await page.waitForFunction(()=>window.__game.getState().graphics.minis==='field')
  for(const roster of [['armored','mace','houndmaster'],['tower','gunner','houndmaster']] as EnemyKind[][]){
    await page.evaluate(roster=>{
      const g=window.__game,r=window.armyReview
      r.actors().splice(0)
      roster.forEach(k=>g.spawn(k))
      g.spawn('grunt',22)
      const positions:Record<string,[number,number]>={armored:[-2.0,-2.0],mace:[2.65,-4.1],houndmaster:[.05,-6.7],tower:[-1.75,-4.3],gunner:[3.2,-8.2]}
      r.actors().forEach((e,i)=>{
        const [x,z]=positions[e.kind]??(e.kind==='hound'?[-2.1+(i%3)*2.15,-5.1-(i%3)*.65]:
          [((i*2.766)%12)-6,-5.8-(i%8)*.90])
        e.pos={x,z};e.prev={...e.pos};e.yaw=0
      })
      window.bossReview.placePlayer(0,0)
      window.stepReview(roster[0]==='tower'?110:36,{})
      if(roster[0]==='tower'){
        const tower=r.actors().find(e=>e.kind==='tower')!
        tower.pos={x:-2.6,z:-3.7};tower.prev={...tower.pos};tower.yaw=.57
        tower.poise.groggy=0;tower.stop=tower.cool=0;tower.pattern=1;tower.set('chase')
        window.stepReview(16,{})
      }
      r.look([.3,4.5,7.3],[0,.97,-3.35],55)
    },roster)
    await present(page)
    expect(await page.evaluate(()=>window.miniReview.pose().filter(p=>!p.wreck).length)).toBeGreaterThanOrEqual(6)
    if(capture)await page.screenshot({path:dest+'/game-mixed-'+roster[0]+'.png'})
  }
  await page.evaluate(()=>{
    const t=window.armyReview.actors().find(e=>e.kind==='tower')!
    const {x,z}=t.pos
    const actors=window.armyReview.actors();actors.splice(0,actors.length,t)
    t.state='chase';t.prev={...t.pos};t.yaw=0
    window.armyReview.look([x-.36,2.03,z+5.8],[x,1.44,z],41)
  })
  const shots:Buffer[]=[]
  for(const [stage,hp] of [800,440,130].entries()){
    await page.evaluate(hp=>{window.armyReview.actors().find(e=>e.kind==='tower')!.shieldHp=hp},hp)
    await present(page)
    expect(await page.evaluate(()=>window.miniReview.pose().find(e=>e.kind==='tower')?.shield)).toBe(stage)
    if(capture)shots.push(await page.screenshot({clip:{x:626,y:90,width:668,height:890}}))
  }
  if(capture)await sharp({create:{width:2004,height:926,channels:3,background:'#282b30'}})
    .composite(shots.flatMap((input,i)=>[{input,left:i*668,top:0},
      {input:Buffer.from('<svg width="668" height="36"><text x="20" y="25" fill="#eee9e0" font-family="Arial" font-size="18">'+
        [800,440,130][i]+' / 800</text></svg>'),left:i*668,top:890}])).png().toFile(dest+'/game-shield-stages.png')
  expect(errors).toEqual([])
})

test('파쇄자 횡베기의 주인공 피격 발광 비교',async({page})=>{
  const errors=errorsOf(page)
  await page.setViewportSize({width:1920,height:1080})
  await open(page)
  await page.evaluate(()=>{
    const g=window.__game,r=window.bossReview
    g.setTuning('director.cap',0)
    g.spawnBoss('breaker');window.armyReview.actors().splice(0)
    window.stepReview(129,{})
    window.armyReview.actors().splice(0)
    const b=r.actors()[0]
    b.intro=b.roar=b.poise.groggy=b.flash=b.stop=b.stagger=0
    b.second=false;b.marks.length=b.waves.length=0
    r.placePlayer(-4,0);b.pos={x:-4,z:4.7};b.prev={...b.pos}
    b.combo=0;b.mode='sweep';b.yaw=b.prevYaw=Math.PI
    r.tell(0);b.prevYaw=b.yaw
    for(let n=0;n<180&&b.state==='wind';n++)window.stepReview(1,{})
    const ca=b.yaw+.85
    window.armyReview.look([b.pos.x+Math.sin(ca)*10,3,b.pos.z+Math.cos(ca)*10],[b.pos.x,2.87,b.pos.z],46)
  })
  await page.waitForFunction(()=>window.bossReview.pose().some(s=>s.type==='breaker'&&s.clip==='sweep'))
  await present(page)
  expect(await page.evaluate(()=>window.__game.getState().graphics.hero)).toBe('lancer')
  const baseline='art/out/g5b-before/game-breaker-active-sweep.png'
  if(capture && existsSync(baseline)){
    const before=await sharp(baseline).resize(960,540).png().toBuffer()
    const after=await sharp(await page.screenshot()).resize(960,540).png().toBuffer()
    await sharp({create:{width:1920,height:540,channels:3,background:'#202328'}})
      .composite([{input:before,left:0,top:0},{input:after,left:960,top:0}]).png().toFile(dest+'/game-hero-hit-before-after.png')
  }
  expect(errors).toEqual([])
})

test('보통 1080p · 중간보스 셋, 사냥개 셋, 일반몹 140',async({playwright},info)=>{
  const browser=await playwright.chromium.launch({...info.project.use.launchOptions,args:['--disable-frame-rate-limit']})
  try{
    const page=await browser.newPage({viewport:{width:1920,height:1080},baseURL:info.project.use.baseURL})
    const errors=errorsOf(page)
    await open(page,false,false)
    await page.waitForFunction(()=>window.__game.getState().graphics.minis==='field')
    const population=await page.evaluate(()=>{
      const g=window.__game,r=window.armyReview
      g.setTuning('director.cap',0)
      r.actors().splice(0)
      for(const k of ['houndmaster','tower','gunner'] as const)g.spawn(k)
      for(const e of r.actors())if(e.kind==='hound')e.hp=e.maxHp=30000
      for(const k of ['grunt','shield','charger','berserker','pike','drummer','net','oil','thrower'] as const){
        g.setTuning('enemies.'+k+'.stats.hp',30000)
        g.spawn(k,k==='drummer'?2:['net','oil','thrower'].includes(k)?1:16)
      }
      const ordinary=()=>r.actors().filter(e=>e.definition?.role==='normal'&&e.kind!=='hound'&&e.kind!=='mortar')
      g.spawn('grunt',140-ordinary().length)
      r.actors().forEach((e,i)=>{
        const a=(i*.618034%1-.5)*1.5,d=i<6?5+(i%3)*2:5+(i%17)*.66
        e.pos={x:Math.sin(a)*d,z:Math.cos(a)*d};e.prev={...e.pos};e.yaw=a+Math.PI;e.formation=undefined
      })
      r.look([0,10,-17],[0,1,4],61)
      return {ordinary:ordinary().length,counts:g.getState().enemies}
    })
    expect(population.ordinary,JSON.stringify(population.counts)).toBe(140)
    await page.waitForFunction(()=>window.__game.getState().timeSec>=4)
    const result=await page.evaluate(async()=>{
      const canvas=document.querySelector('canvas')!,gl=canvas.getContext('webgl2')!
      const pixel=new Uint8Array(4),frames:number[]=[]
      let last=performance.now(),draws=0,visible=0
      const begin=last
      do{
        await new Promise(requestAnimationFrame)
        gl.finish();gl.readPixels(canvas.width>>1,canvas.height>>1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
        const now=performance.now();frames.push(now-last);last=now
        const {enemies:e,graphics:g}=window.__game.getState()
        if(e.hound!==3 || e.houndmaster!==1 || e.tower!==1 || e.gunner!==1 || e.total-(e.mortar??0)!==146 || g.quality!=='medium')
          throw Error('Benchmark population or quality changed '+JSON.stringify({e,g}))
        visible=Math.max(visible,g.armyVisible);draws=Math.max(draws,g.draws)
      }while(last-begin<10000)
      frames.sort((a,b)=>a-b)
      const ext=gl.getExtension('WEBGL_debug_renderer_info')
      return {p95:frames[Math.ceil(frames.length*.95)-1],frames:frames.length,draws,peakCrowdVisible:visible,
        viewport:[canvas.width,canvas.height],quality:'medium',minis:3,hounds:3,ordinary:140,
        renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)}
    })
    writeFileSync(dest+'/performance.json',JSON.stringify({...result,chrome:browser.version()},null,2)+'\n')
    expect(result.viewport).toEqual([1920,1080])
    expect(result.peakCrowdVisible).toBe(140)
    expect(result.p95).toBeLessThanOrEqual(8)
    expect(errors).toEqual([])
  }finally{await browser.close()}
})
