import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { createServer } from 'vite'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, meshopt, resample, textureCompress } from '@gltf-transform/functions'
import { MeshoptEncoder } from 'meshoptimizer'
import sharp from 'sharp'

const out='art/out', preview='art/previews/g5a'
for(const dir of [out+'/config',out+'/temp',preview]) mkdirSync(dir,{recursive:true})
const temp=resolve(out,'temp')
const env={...process.env,TMP:temp,TEMP:temp,TMPDIR:temp,PYTHONDONTWRITEBYTECODE:'1',
  BLENDER_USER_CONFIG:resolve(out,'config'),BLENDER_USER_EXTENSIONS:resolve(out,'extensions'),
  CUDA_CACHE_PATH:resolve(out,'cuda'),OPTIX_CACHE_PATH:resolve(out,'optix')}
const blender=[env.BLENDER_BIN,'C:/Program Files/Blender Foundation/Blender 4.4/blender.exe',
  'blender'].find(p=>p&&existsSync(p))??'blender'
function run(cmd,args) {
  const r=spawnSync(cmd,args,{env,stdio:'inherit'})
  if(r.status!==0) throw r.error??Error(cmd+' exited '+r.status)
}
const bake=(...args)=>run(blender,['-b','--factory-startup','--python-exit-code','1','-P','art/blender/boss.py','--',...args])
const vite=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null}})
const roster={}
try{
  const {Game}=await vite.ssrLoadModule('/src/core/game.ts')
  const {bossDefinitions:defs}=await vite.ssrLoadModule('/src/data/bosses.ts')
  for(const [id,patterns] of Object.entries({breaker:['sweep','slam','triple','charge','pillar'],
      stalker:['cuts','feint','pass','leap','parry','knives'],behemoth:['rush','horn','kick','stomp','bellow']})){
    const g=new Game(817);g.spawnBoss(id);const b=g.boss,stats=defs[id]
    const clips={}
    for(const [name,ticks] of Object.entries({idle:90,walk:44,breath:60,...(id==='breaker'?{}:{run:28}),intro:defs.breaker.intro,
      groggy:stats.groggy,phase:id==='breaker'?defs.breaker.second.roar:24,death:48,
      ...(id==='breaker'?{crash:stats.charge.stun}:id==='behemoth'?{
        crash:stats.rush.stun,slide:stats.rush.rest,slideLink:stats.rush.wallLink,slideSecond:stats.rush.tripleRest,
      }:{})})){
      clips[name]={ticks,wind:0,active:0,rest:0}
    }
    for(const mode of patterns){
      const count=mode==='triple'?3:stats[mode].winds?.length??1
      for(let i=0;i<count;i++){
        b.mode=mode;b.combo=i;b.tell(g)
        const name=mode+(count>1?i:'')
        const data={mode,combo:i,wind:b.wind,active:b.active,rest:stats[mode].rest,area:b.area()}
        clips[name]={...data,ticks:b.wind+b.active+data.rest}
        if(mode==='rush'){
          b.second=true;b.tell(g);b.second=false
          for(const [suffix,wind] of [['Second',b.wind],['Turn',data.wind],['SecondTurn',b.wind]]){
            const rest=suffix.startsWith('Second')?stats.rush.tripleRest:data.rest
            clips[name+suffix]={...data,wind,rest,ticks:wind+data.active+rest}
          }
        }
      }
    }
    roster[id]={halfSpine:stats.halfSpine??0,height:id==='stalker'?2.3:stats.height,clips}
  }
} finally {await vite.close()}
writeFileSync(out+'/boss-timing.json',JSON.stringify(roster))
await MeshoptEncoder.ready
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder})
const version=spawnSync(blender,['--version'],{encoding:'utf8',env}).stdout
const shared=['boss','boss_checks','boss_mesh','boss_motion','boss_atlas','army_mesh','army_atlas','hero_source','hero_mesh','hero_atlas','hero_motion']
const report={}
for(const [id,data] of Object.entries(roster)){
  const dest='public/assets/'+id+'-classic.glb',cache=out+'/'+id+'-key',file=preview+'/'+id+'.json'
  const hash=createHash('sha256').update(version).update(JSON.stringify(data))
  for(const f of [...shared,...(id==='behemoth'?['boss_beast']:[])])hash.update(readFileSync('art/blender/'+f+'.py'))
  for(const f of ['art/boss-build.mjs','art/sources.json','art/army-sources.json','art/hero-sources.json','package-lock.json'])hash.update(readFileSync(f))
  const key=hash.digest('hex')
  if([dest,cache,file,preview+'/'+id+'-strikes.json',out+'/'+id+'.blend'].every(existsSync)&&readFileSync(cache,'utf8')===key){
    console.log('Unchanged:',id);report[id]=JSON.parse(readFileSync(file));continue
  }
  run(env.PYTHON_BIN??'python',['art/fetch.py']);bake(id)
  const doc=await io.read(out+'/'+id+'.glb'),root=doc.getRoot()
  const signal=root.listMaterials().find(m=>m.getName()==='Signal')
  signal.setBaseColorFactor([.98,.99,1,1])
  for(const m of root.listMaterials()){
    m.setDoubleSided(true)
    m.setOcclusionTexture(m.getMetallicRoughnessTexture())
  }
  await doc.transform(dedup(),resample({tolerance:.00012}),textureCompress({encoder:sharp,targetFormat:'webp',quality:86}),
    meshopt({encoder:MeshoptEncoder,level:'medium',quantizePosition:16,quantizeTexcoord:16,cleanup:false}))
  const textures=Object.fromEntries(root.listTextures().map(t=>[t.getName(),t.getImage().length]))
  const triangles=root.listMeshes().flatMap(m=>m.listPrimitives()).reduce((n,p)=>n+p.getIndices().getCount()/3,0)
  const textureBytes=Object.values(textures).reduce((a,b)=>a+b,0)
  const clips=root.listAnimations().map(a=>a.getName())
  if(triangles>30000||textureBytes>4000000||Object.keys(data.clips).some(n=>!clips.includes(n))||
    root.listTextures().length!==3||root.listTextures().some(t=>t.getSize().some(x=>x!==2048)))throw Error('Invalid boss asset '+JSON.stringify({id,triangles,textures,clips}))
  report[id]={triangles,textures,textureBytes,bones:root.listSkins()[0].listJoints().length,clips}
  await io.write(dest,doc);writeFileSync(file,JSON.stringify(report[id],null,2));writeFileSync(cache,key)
  console.log(id,triangles,textureBytes)
}
if(process.argv.includes('--preview')){
  bake('studio')
  env.G5_PREVIEW='1'
  run(process.execPath,['node_modules/@playwright/test/cli.js','test','boss-art.spec.ts'])
}
