import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { createServer } from 'vite'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, meshopt, resample } from '@gltf-transform/functions'
import { MeshoptEncoder } from 'meshoptimizer'

const out='art/out', preview='art/previews/g5b'
for(const dir of [out+'/config',out+'/temp',preview]) mkdirSync(dir,{recursive:true})
const temp=resolve(out,'temp')
const env={...process.env,TMP:temp,TEMP:temp,TMPDIR:temp,PYTHONDONTWRITEBYTECODE:'1',
  BLENDER_USER_CONFIG:resolve(out,'config'),BLENDER_USER_EXTENSIONS:resolve(out,'extensions'),
  CUDA_CACHE_PATH:resolve(out,'cuda'),OPTIX_CACHE_PATH:resolve(out,'optix')}
const blender=[env.BLENDER_BIN,'C:/Program Files/Blender Foundation/Blender 4.4/blender.exe',
  'blender'].find(p=>p&&existsSync(p))??'blender'
function run(cmd,args){
  const result=spawnSync(cmd,args,{env,stdio:'inherit'})
  if(result.status!==0) throw result.error??Error(cmd+' exited '+result.status)
}
const bake=(...args)=>run(blender,['-b','--factory-startup','--python-exit-code','1','-P','art/blender/mini.py','--',...args])
const vite=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null}})
const data={}
try{
  const {enemies,miniRules:r}=await vite.ssrLoadModule('/src/data/enemies.ts')
  const {tuning}=await vite.ssrLoadModule('/src/data/tuning.ts')
  const phase=(a,wind=a.wind,active=a.active,rest=a.cool)=>({wind,active,rest,ticks:wind+active+rest,area:a.area})
  for(const [id,height] of Object.entries({armored:2.30,mace:2.62,houndmaster:2.16,tower:2.68,gunner:1.77,hound:1.15,mortar:1.15})){
    const {stats,attacks}=enemies[id],clips={}
    const durations=id==='mortar'?{idle:60,recoil:16}:{
      idle:72,walk:48,run:28,flinch:12,flight:27,death:48,
      ...(stats.groggy?{groggy:stats.groggy}:{}),
      ...(id==='hound'?{flee:24,crouch:attacks[0].wind,bite:r.hound.leapTicks,pant:r.hound.commandedRest}:{}),
      ...(id==='tower'?{charge:28,broken:27}:{}),
      ...(id==='gunner'?{setup:r.gunner.setup,panic:r.gunner.panic,reinstall:r.gunner.reinstall,
        salvo:(r.gunner.rounds-1)*r.gunner.interval+attacks[0].wind,cower:30,retreat:36}:{}),
    }
    for(const [name,ticks] of Object.entries(durations))clips[name]={ticks,wind:0,active:0,rest:0}
    const attacksById={armored:['slam','swing'],mace:['spins','lodge','pull'],
      houndmaster:['whip','whistle'],tower:['shieldWind','shieldSlam','push','thrust'],gunner:[null,'barrel']}
    attacksById[id]?.forEach((name,i)=>{if(name)clips[name]=phase(attacks[i])})
    if(id==='mace')clips.spins={...phase(attacks[0],attacks[0].wind,2*attacks[0].active+r.mace.sweepGap),
      strike:attacks[0].active,gap:r.mace.sweepGap}
    if(id==='houndmaster')clips.rageWhip=phase(attacks[0],r.houndmaster.whipGap,attacks[0].active,r.houndmaster.rageRest)
    if(id==='gunner'){
      clips.jab=phase(tuning.ranged.cowerAttack)
      Object.assign(clips.salvo,{interval:r.gunner.interval,rounds:r.gunner.rounds})
    }
    data[id]={height,clips}
  }
}finally{await vite.close()}
writeFileSync(out+'/mini-timing.json',JSON.stringify(data))
const dest='public/assets/minis.glb',cache=out+'/mini-key',reportFile=preview+'/models.json'
const hash=createHash('sha256').update(JSON.stringify(data)).update(spawnSync(blender,['--version'],{env}).stdout)
for(const n of ['mini','mini_mesh','mini_motion','boss_mesh','boss_motion','army_mesh','army_atlas','hero_mesh','hero_motion','hero_source'])
  hash.update(readFileSync('art/blender/'+n+'.py'))
for(const n of ['art/mini-build.mjs','package-lock.json','art/out/Army-color.png','art/out/Army-normal.png','art/out/Army-ORM.png'])
  hash.update(readFileSync(n))
const key=hash.digest('hex')
if([dest,cache,reportFile,out+'/minis.blend',preview+'/contacts.json'].every(existsSync)&&readFileSync(cache,'utf8')===key){
  console.log('Unchanged: minibosses')
}else{
  bake('build')
  await MeshoptEncoder.ready
  const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder})
  const doc=await io.read(out+'/minis.glb'),root=doc.getRoot(),report={}
  for(const m of root.listMaterials()){
    m.setDoubleSided(true)
    m.setBaseColorTexture(null).setNormalTexture(null).setMetallicRoughnessTexture(null).setOcclusionTexture(null)
  }
  for(const image of root.listTextures()) image.dispose()
  const triangles=mesh=>mesh?.listPrimitives().reduce((sum,p)=>sum+p.getIndices().getCount()/3,0)??0
  for(const [id,spec] of Object.entries(data)){
    const rig=root.listNodes().find(n=>n.getName()===id)
    if(!rig)throw Error('Missing rig '+id)
    const parts=Object.fromEntries(rig.listChildren().filter(n=>n.getMesh()).map(n=>[n.getName(),triangles(n.getMesh())]))
    const shield=Math.max(0,...Object.entries(parts).filter(([n])=>n.startsWith('tower-shield')).map(([,v])=>v))
    const total=shield+Object.entries(parts).filter(([n])=>!n.startsWith('tower-shield')&&!n.endsWith('-wreck'))
      .reduce((n,[,v])=>n+v,0)
    const clips=root.listAnimations().map(a=>a.getName()).filter(n=>n.startsWith(id+'/')).map(n=>n.split('/')[1])
    const model={triangles:total,parts,bones:rig.listChildren().find(n=>n.getSkin())?.getSkin().listJoints().length,clips}
    if(total>(id==='hound'?2000:8000)||!total||Object.keys(spec.clips).some(name=>!clips.includes(name))||
       (id!=='hound'&&id!=='mortar'&&!(model.bones>=40&&model.bones<=60)))
      throw Error('Invalid miniboss asset '+JSON.stringify({id,model}))
    report[id]=model
  }
  await doc.transform(dedup(),resample({tolerance:.00015}),
    meshopt({encoder:MeshoptEncoder,level:'medium',quantizePosition:16,quantizeTexcoord:16,cleanup:false}))
  await io.write(dest,doc)
  writeFileSync(reportFile,JSON.stringify(report,null,2)+'\n')
  writeFileSync(cache,key)
  console.log(Object.fromEntries(Object.entries(report).map(([id,m])=>[id,m.triangles])))
}
if(process.argv.includes('--preview')){
  bake('studio')
  await import('./mini-sheets.mjs')
  env.G5B_PREVIEW='1'
  run(process.execPath,['node_modules/@playwright/test/cli.js','test','mini-art.spec.ts'])
}
