import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from '@playwright/test'
import sharp from 'sharp'
import { createServer } from 'vite'

const work = 'art/out/t5b'
const previews = 'art/previews/t5b'
const labels = { mace: '철퇴병', houndmaster: '사냥개 조련사', tower: '탑방패 대장',
  gunner: '포격 기술자', hound: '사냥개', mortar: '박격포' }
const kinds = Object.keys(labels)
const errors = []
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? (existsSync(chrome) ? chrome : undefined)
const server = await createServer({ configFile: false, logLevel: 'warn',
  server: { host: '127.0.0.1', port: 0, strictPort: true, hmr: false,
    watch: { ignored: ['**/art/out/**', '**/art/previews/**', '**/art/trellis/**'] } } })
const browserTemp = resolve(work,'browser-temp')
mkdirSync(browserTemp,{recursive:true})
Object.assign(process.env,{ TMP:browserTemp, TEMP:browserTemp, TMPDIR:browserTemp })

const paint = page => page.evaluate(() =>
  new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))

async function open(browser, query, rims = false) {
  const page = await browser.newPage({ baseURL: server.resolvedUrls.local[0],
    viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })
  const assets = new Set()
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => {
    if (m.type()==='error' || m.text().includes('모델 로딩 실패')) errors.push(m.text())
  })
  page.on('response', r => {
    if (r.ok() && r.url().endsWith('.glb')) assets.add(r.url().split('/').at(-1))
  })
  await page.addInitScript(() => {
    localStorage.setItem('courtyard.graphics.v1',JSON.stringify({ quality:'medium',auto:false }))
  })
  if (rims) await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype, locations = new WeakMap()
    const locate = gl.getUniformLocation, setFloat = gl.uniform1f
    window.t5bRims = { armorRim:0, criticalRim:0 }
    gl.getUniformLocation = function(program,name) {
      const location = locate.call(this,program,name)
      if (location && Object.hasOwn(window.t5bRims,name)) locations.set(location,name)
      return location
    }
    gl.uniform1f = function(location,value) {
      const name = locations.get(location)
      if (name) window.t5bRims[name] = Math.max(window.t5bRims[name],value)
      return setFloat.call(this,location,value)
    }
  })
  await page.goto('/?review=1&nolock=1&seed=817'+query)
  await page.getByRole('button',{ name:'클릭해서 시작' }).click()
  const gray = query.includes('graybox')
  await page.waitForFunction(gray => {
    const g = window.__game.getState().graphics
    return gray ? g.mode==='graybox' : g.mode==='fortress' && g.minis==='field' && g.hero==='lancer'
      && window.bossReview.pose().every(b=>b.model==='armored')
  },gray)
  const upgraded = !gray && !query.includes('mini=classic')
  for (const kind of [...kinds,'armored'])
    if (assets.has(kind+'.glb')!==upgraded) throw Error('Wrong asset '+kind+' for '+query)
  const expected = { boss:['breaker','stalker','behemoth'], hero:['hero'] }
  for(const [type,names] of Object.entries(expected)) {
    const suffix=query.includes(type+'=classic')?'-classic':''
    if(!gray && names.some(n=>!assets.has(n+suffix+'.glb')))throw Error('Wrong '+type+' asset for '+query)
  }
  return { page,assets }
}

async function setup(page) {
  await page.evaluate(() => {
    window.stepReview(0,{})
    const g=window.__game
    g.restart()
    g.setTuning('director.initial',0)
    g.setTuning('director.spawnRate',0)
    g.setTuning('feel.blurHit',0)
    g.setTuning('feel.blurFury',0)
    g.setGod(true)
    g.deploy()
    window.armyReview.actors().splice(0)
    window.bossReview.placePlayer(0,-8)
    const p=window.propReview.world().player
    p.yaw=p.prevYaw=0
  })
}

async function fight(page, gray) {
  await setup(page)
  const replay = await page.evaluate(async gray => {
    const api=window.__game, g=window.propReview.world()
    const visual=window.miniReview
    const rows=[], coverage={}
    const frame=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
    const snap=()=>rows.push([g.tick,g.player.pos,g.player.hp,g.player.state,g.player.age,
      g.enemies.map(e=>[e.id,e.kind,e.pos,e.yaw,e.hp,e.state,e.age,e.attackIndex,e.shieldHp,
        e.stop,e.recoil,e.stagger,e.armorRim(g.tick),e.poise.value,e.poise.groggy]),
      g.events.map(e=>[e.kind,e.id,e.crit,e.name])])
    function step(key, move) { window.stepReview(1,key?{pressed:[key],move}:{});snap() }
    function until(label,test,limit=300) {
      for (let i=0;i<limit&&!test();i++)step()
      if (!test())throw Error('Missing combat state '+label)
    }
    function start(kind,gap) {
      g.enemies.splice(0)
      window.bossReview.placePlayer(0,-8)
      api.spawn(kind)
      const e=g.enemies.find(e=>e.kind===kind)
      e.pos={x:0,z:-8+gap};e.prev={...e.pos};e.yaw=Math.PI
      e.hp=e.maxHp=30000
      return e
    }
    function strike(e,key,crit) {
      const p=g.player,hp=e.hp
      p.stop=0
      p.stamina=p.maxStamina
      p.set('idle')
      p.attributes.crit=crit?1:0
      p.chain=crit?2:0
      p.chainUntil=Infinity
      const dx=e.pos.x-p.pos.x, dz=e.pos.z-p.pos.z, distance=Math.hypot(dx,dz)
      step(key,{x:dx/distance,z:dz/distance})
      until(e.kind+' '+e.attackIndex+' '+key+' hit',()=>e.hp<hp,110)
    }
    for(const [kind,patterns] of [['mace',[0,1]],['tower',[0]]]) {
      for(const pattern of patterns) {
        const actor=start(kind,2.55)
        actor.pattern=pattern;actor.cool=0
        until(kind+' wind',()=>actor.state==='wind'&&actor.attackIndex===pattern)
        const initial=actor.armorRim(g.tick)
        await frame()
        if(kind==='tower') {
          actor.stop=65
          window.bossReview.placePlayer(actor.pos.x,actor.pos.z+2.35)
        }
        strike(actor,'light',false)
        const recoil=actor.recoil
        const armored=actor.hasArmor(g.tick)
        strike(actor,'heavy',true)
        const broken=g.events.some(e=>e.kind==='armorBreak')
        const critical=g.events.some(e=>e.kind==='hit'&&e.crit)
        const stagger=actor.stagger
        const brokenRim=actor.armorRim(g.tick)
        await frame()
        if(kind==='tower')actor.stop=0
        for(let i=0;i<12;i++)step()
        await frame()
        const hitClip=visual.pose().find(p=>p.id===actor.id)?.clip
        actor.poise.groggy=120
        for(let i=0;i<18;i++)step()
        await frame()
        const groggy=visual.pose().find(p=>p.id===actor.id)?.clip
        if(!(initial>0&&recoil>0&&armored&&broken&&brokenRim===0&&critical&&stagger>0&&
             (gray||(hitClip==='flinch'&&groggy==='groggy'))))
          throw Error('Missing hit reaction '+kind+'/'+pattern)
        coverage[kind+'/'+pattern]={initial,recoil,armored,broken,brokenRim,critical,stagger,hitClip,groggy}
      }
    }
    const tower=start('tower',4)
    tower.cool=1000
    for(const hp of [800,430,150]) {
      tower.shieldHp=hp;step();await frame()
      const shield=visual.pose().find(p=>p.id===tower.id)?.shield
      if(!gray && shield!==[800,430,150].indexOf(hp)) throw Error('Wrong shield stage at '+hp)
    }
    visual.combat().damageShield(tower,800);step();await frame()
    if(!gray && !visual.pose().some(p=>p.id===tower.id&&p.clip==='broken'&&p.shield===2))
      throw Error('Shield did not show its break frame')
    const master=start('houndmaster',5.8)
    master.pattern=1;master.cool=0
    until('hound leap',()=>g.enemies.filter(e=>e.kind==='hound'&&e.state==='active').length===3)
    for(let i=0;i<24;i++)step()
    const gunner=start('gunner',9.6)
    until('mortar installed',()=>g.enemies.some(e=>e.kind==='mortar'))
    const tube=g.enemies.find(e=>e.kind==='mortar')
    until('mortar recoil',()=>visual.combat().salvos.get(gunner)?.fired===1)
    await frame()
    if(!gray && !visual.pose().some(p=>p.id===tube.id&&p.clip==='recoil'))throw Error('Mortar recoil missing')
    visual.destroy(tube)
    for(let i=0;i<8;i++)step()
    await frame()
    if(!gray && !visual.pose().some(p=>p.kind==='mortar'&&p.wreck))throw Error('Mortar wreck missing')
    until('replacement mortar',()=>g.enemies.some(e=>e.kind==='mortar'))
    if(!gray && !(window.t5bRims.armorRim>0&&window.t5bRims.criticalRim>0))
      throw Error('Missing rendered rim uniform')
    return {rows,coverage,rims:window.t5bRims}
  }, gray)
  const { rows, ...coverage } = replay
  return { ...coverage,hash:createHash('sha256').update(JSON.stringify(rows)).digest('hex') }
}

async function frameScene(page, kind, gameShot = false) {
  await setup(page)
  return page.evaluate(async ({kind,gameShot})=>{
    const api=window.__game, g=window.propReview.world(), review=window.armyReview
    if(!gameShot) {
      g.objects.items=[]
      if(!window.t5bRemoveLabels) {
        const {MiniLabels}=await import('/src/render/mini-labels.ts')
        const update=MiniLabels.prototype.update
        MiniLabels.prototype.update=function(_game,alpha){update.call(this,{enemies:[]},alpha)}
        window.t5bRemoveLabels=()=>{
          MiniLabels.prototype.update=update
          window.t5bRemoveLabels=undefined
        }
      }
    } else window.t5bRemoveLabels?.()
    const step=(n=1)=>window.stepReview(n,{})
    const put=(e,x,z,yaw=0)=>{e.pos={x,z};e.prev={...e.pos};e.yaw=yaw;e.formation=undefined}
    const owner = {hound:'houndmaster',mortar:'gunner'}[kind]??kind
    const e = (api.spawn(owner),g.enemies.find(e=>e.kind===owner))
    e.cool=1000; e.hp=e.maxHp=30000
    window.bossReview.placePlayer(0,gameShot?-5:-22)
    put(e,0,0)
    if(owner==='gunner') {
      for(let i=0;i<115&&!g.enemies.some(e=>e.kind==='mortar');i++)step()
      const tube=g.enemies.find(e=>e.kind==='mortar')
      if(!tube)throw Error('No mortar for capture')
      if(kind==='mortar') {g.enemies=[tube];put(tube,0,0)}
      else if(gameShot) {put(e,-.85,0);put(tube,1.06,-.50)}
      else {g.enemies=[e];put(e,0,0)}
    }
    if(owner==='houndmaster') {
      const dogs=g.enemies.filter(e=>e.kind==='hound')
      if(kind==='hound') {g.enemies=[dogs[0]];put(dogs[0],0,0);dogs[0].cool=1000}
      else if(gameShot) dogs.forEach((dog,i)=>{put(dog,-1.95+i*1.85,1.75-(i%2)*.48);dog.cool=1000})
      else g.enemies=[e]
    }
    if(gameShot && kind==='mace') {
      api.spawn('grunt',10)
      g.enemies.filter(a=>a.kind==='grunt').forEach((a,i)=>put(a,Math.cos(i*2.4)*(3.2+i*.2),1.7+Math.sin(i*2.4)*2.6))
      e.cool=0;e.pattern=0
      for(let i=0;i<120&&e.state!=='active';i++)step()
      if(e.state!=='active'||e.attackIndex!==0)throw Error('No spin for capture')
      step(2)
    }
    const targetHeight={mace:1.25,houndmaster:1.05,tower:1.28,gunner:.91,hound:.60,mortar:.54}[kind]
    if(gameShot) {
      const views={mace:[5.9,5.6,-6.8],houndmaster:[3.7,4.25,7.3],tower:[.2,3.7,7.9],gunner:[3.9,3.5,6.9]}
      review.look(views[kind],[0,targetHeight,.35],54)
    } else review.look([4.25,targetHeight+3.3,5.6],[0,targetHeight,0],59)
  },{kind,gameShot}).then(()=>paint(page))
}

async function composite(comparisons, gameShots) {
  mkdirSync(previews,{recursive:true})
  const bg='#232220'
  const title=(text,left,top,size=22)=>({input:{text:{text:'<span foreground="#f3eee3">'+text+'</span>',
    font:'Malgun Gothic '+size,rgba:true,dpi:96}},left,top})
  const overlays=[title('기존',24,17,26),title('TRELLIS',754,17,26)]
  for(const [i,kind] of kinds.entries()) {
    const top=72+i*514
    const summary=JSON.parse(readFileSync(work+'/'+kind+'/model.json','utf8'))
    for(const [j,variant] of ['classic','trellis'].entries()) {
      const left=24+730*j
      const t=summary[variant].triangles.toLocaleString('ko-KR')
      overlays.push(title(labels[kind]+' · '+t+' 삼각형',left,top,16),
        {input:comparisons[variant][kind],left,top:top+34})
    }
  }
  await sharp({create:{width:1498,height:72+6*514,channels:3,background:bg}})
    .composite(overlays).png().toFile(previews+'/compare.png')
  const gameLabels=['철퇴병 · 회전 휩쓸기','조련사와 사냥개 세 마리','탑방패 대장 · 정면','포격 기술자와 박격포']
  const panels=gameShots.flatMap((input,i)=>{
    const left=i%2*1932,top=Math.floor(i/2)*1137
    return [title(gameLabels[i],left+20,top+8,22),{input,left,top:top+44}]
  })
  await sharp({create:{width:3852,height:2261,channels:3,background:bg}})
    .composite(panels).png().toFile(previews+'/game.png')
}

async function benchmark(variant) {
  const browser = await chromium.launch({headless:true,executablePath,args:['--disable-frame-rate-limit']})
  try {
    const { page }=await open(browser,variant==='classic'?'&mini=classic':'')
    await setup(page)
    await page.evaluate(()=>{
      const api=window.__game,g=window.propReview.world()
      window.bossReview.placePlayer(0,-9)
      for (const kind of ['houndmaster','tower','gunner'])api.spawn(kind)
      for (const kind of ['shield','charger','pike','berserker','drummer','net','thrower','oil'])
        api.spawn(kind,kind==='drummer'?2:['net','thrower','oil'].includes(kind)?1:15)
      const normals=()=>g.enemies.filter(e=>e.definition.role==='normal'&&e.kind!=='hound'&&e.kind!=='mortar')
      api.spawn('grunt',140-normals().length)
      const put=(e,x,z,yaw)=>{e.pos={x,z};e.prev={...e.pos};e.yaw=yaw;e.formation=undefined}
      g.enemies.forEach((e,i)=>{
        const a=((i*.618034)%1-.5)*1.75,r=5.6+(i%17)*.83
        const x={houndmaster:-2.35,tower:0,gunner:2.6}[e.kind]
        if(x!==undefined)put(e,x,-3.5,Math.PI)
        else put(e,Math.sin(a)*r,-6+Math.cos(a)*r,a+Math.PI)
        e.hp=e.maxHp=30000
      })
      window.stepReview(95,{})
      window.armyReview.look([0,9.7,-19],[0,1.07,2.8],61)
    })
    await paint(page)
    const samples=[]
    const monitor=spawn('nvidia-smi',['--query-gpu=utilization.gpu','--format=csv,noheader,nounits','-lms','500'],
      {windowsHide:true,stdio:['ignore','pipe','ignore']})
    monitor.on('error',e=>errors.push(e.message))
    let pending=''
    monitor.stdout.on('data',chunk=>{
      const lines=(pending+chunk).split('\n')
      pending=lines.pop()
      for(const line of lines)if(line.trim()&&Number.isFinite(Number(line)))samples.push(Number(line))
    })
    try {
      const result=await page.evaluate(async()=>{
        const canvas=document.querySelector('canvas'),gl=canvas.getContext('webgl2')
        const pixel=new Uint8Array(4),times=[],draws=new Set()
        const {enemies,graphics}=window.__game.getState()
        if(enemies.houndmaster!==1||enemies.tower!==1||enemies.gunner!==1||enemies.hound!==3||enemies.mortar!==1||
           enemies.total!==147||graphics.armyVisible!==140||graphics.quality!=='medium'||canvas.width!==1920||canvas.height!==1080)
          throw Error('Wrong benchmark population '+JSON.stringify({enemies,graphics}))
        async function frame() {
          await new Promise(requestAnimationFrame)
          gl.finish()
          gl.readPixels(canvas.width>>1,canvas.height>>1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
          return performance.now()
        }
        for(let i=0;i<70;i++)await frame()
        let last=await frame()
        const start=last
        do {
          const now=await frame()
          times.push(now-last);last=now
          draws.add(window.effectReview.inspect().draws)
        } while(last-start<5000)
        times.sort((a,b)=>a-b)
        const ext=gl.getExtension('WEBGL_debug_renderer_info')
        return {p95:times[Math.ceil(times.length*.95)-1],frames:times.length,draws:Math.max(...draws),
          triangles:window.effectReview.inspect().triangles,renderer:gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL??gl.RENDERER)}
      })
      const gpu=samples.slice(2).sort((a,b)=>a-b)
      return {variant,...result,gpuMedian:gpu[Math.floor(gpu.length/2)]??null,gpu:samples}
    } finally { monitor.kill() }
  } finally { await browser.close() }
}

let browser
try {
  await server.listen()
  browser=await chromium.launch({headless:true,executablePath})
  const baseline=process.argv.includes('--baseline')
  const variants={}, comparisons={}
  const gameShots=[]
  for(const [variant,query] of Object.entries(baseline?{classic:'&mini=classic'}:{
    classic:'&mini=classic',trellis:'',graybox:'&gfx=graybox',
    classicBosses:'&boss=classic',classicHero:'&hero=classic',
  })) {
    const {page,assets}=await open(browser,query,true)
    variants[variant]={...(await fight(page,variant==='graybox')),assets:[...assets].sort()}
    if(variant==='classic'||variant==='trellis') {
      comparisons[variant]={}
      for(const kind of kinds) {
        await frameScene(page,kind)
        comparisons[variant][kind]=await page.screenshot({clip:{x:606,y:304,width:708,height:466}})
        if(baseline)writeFileSync(work+'/'+kind+'-classic.png',comparisons[variant][kind])
      }
    }
    if(variant==='trellis')for(const kind of kinds.slice(0,4)) {
      await frameScene(page,kind,true)
      gameShots.push(await page.screenshot())
    }
    await page.context().close()
  }
  await browser.close()
  browser=undefined
  const performance=[]
  if(!baseline) {
    if(Object.values(variants).some(v=>v.hash!==variants.classic.hash))throw Error('Combat replay changed')
    await composite(comparisons,gameShots)
    if(!process.argv.includes('--no-benchmark'))
      for (const variant of ['classic','trellis','trellis','classic'])performance.push(await benchmark(variant))
  }
  writeFileSync(work+'/'+(baseline?'classic':'browser')+'.json',JSON.stringify({variants,performance,errors},null,2)+'\n')
  if(errors.length)throw Error(errors.join('\n'))
  console.log({hash:variants.classic.hash,performance,errors})
} finally {
  await browser?.close()
  await server.close()
}
