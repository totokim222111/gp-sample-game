import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, statSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { createServer } from 'vite'
import { NodeIO } from '@gltf-transform/core'
import { EXTMeshoptCompression, KHRTextureBasisu } from '@gltf-transform/extensions'
import { dedup, prune, reorder } from '@gltf-transform/functions'
import { MeshoptEncoder } from 'meshoptimizer'
import sharp from 'sharp'

const out='art/out', dest='public/assets', preview='art/previews/g4b'
for (const dir of [out+'/temp',out+'/config',preview,dest]) mkdirSync(dir,{recursive:true})
const temp=resolve(out,'temp')
const env={...process.env,TEMP:temp,TMP:temp,TMPDIR:temp,PYTHONDONTWRITEBYTECODE:'1',
  BLENDER_USER_CONFIG:resolve(out,'config'),BLENDER_USER_EXTENSIONS:resolve(out,'extensions'),
  OPTIX_CACHE_PATH:resolve(out,'optix'),CUDA_CACHE_PATH:resolve(out,'cuda')}
const blender=[process.env.BLENDER_BIN,'C:/Program Files/Blender Foundation/Blender 4.4/blender.exe',
  'blender'].find(p=>p&&existsSync(p))??'blender'
function run(cmd,args) {
  const r=spawnSync(cmd,args,{env,stdio:'inherit'})
  if(r.status!==0) throw r.error??Error(cmd+' exited '+r.status)
}
const vite=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null}})
let data
try {
  const {tuning}=await vite.ssrLoadModule('/src/data/tuning.ts')
  data={enemies:tuning.enemies,feel:tuning.feel,ranged:tuning.ranged}
  // Sample the actual effects at release. Zone attacks resolve at the aimed point in one tick.
  const {Game}=await vite.ssrLoadModule('/src/core/game.ts')
  data.releases={}
  for(const kind of ['thrower','net','oil','powder']){
    const game=new Game(817);game.spawn(kind)
    const e=game.enemies[0],a=e.attack
    e.pos=e.prev={x:0,z:0};e.yaw=0;e.state='wind';e.wind=a.wind;e.active=a.active;e.age=a.wind-2
    game.player.pos={x:0,z:a.reach??a.area.reach};e.target={...game.player.pos}
    const effect=()=>game.shots[0]??game.enemyCombat.zones[0]??game.events.find(v=>v.kind==='blast')
    game.stepEnemy(e,true,[])
    if(effect())throw Error(kind+' released early')
    game.stepEnemy(e,true,[])
    const actual=effect()
    if(!actual)throw Error(kind+' missing release')
    data.releases[kind]={tick:a.wind,origin:actual.pos,radius:actual.radius??0,yaw:actual.yaw??0,speed:actual.speed??0}
  }
} finally { await vite.close() }
writeFileSync(out+'/army-timing.json',JSON.stringify(data))
const files=['army','army_mesh','army_motion','army_atlas','hero_source','hero_mesh','hero_motion','hero_atlas']
const hash=createHash('sha256').update(JSON.stringify(data)).update(spawnSync(blender,['--version'],{env}).stdout)
for(const f of [...files.map(n=>'art/blender/'+n+'.py'),'art/army-build.mjs','art/army-sources.json','art/sources.json','art/hero-sources.json','package-lock.json'])
  hash.update(readFileSync(f))
const key=hash.digest('hex'),cache=out+'/army-key'
const bake=(...args)=>run(blender,['-b','--factory-startup','--python-exit-code','1','-P','art/blender/army.py','--',...args])
if(!existsSync(cache)||readFileSync(cache,'utf8')!==key||['army.blend','army.f16'].some(n=>!existsSync(out+'/'+n))||
    ['army.glb','army.json','army.f16'].some(n=>!existsSync(dest+'/'+n))||
    ['model.json','contact-travel.json','foot-plant.json'].some(n=>!existsSync(preview+'/'+n))) {
  run(process.env.PYTHON_BIN??'python',['art/fetch.py'])
  bake()
  await MeshoptEncoder.ready
  const io=new NodeIO().registerExtensions([KHRTextureBasisu,EXTMeshoptCompression]).registerDependencies({'meshopt.encoder':MeshoptEncoder})
  const doc=await io.read(out+'/army.glb')
  await doc.transform(dedup(),prune({keepAttributes:true,keepLeaves:true}),reorder({encoder:MeshoptEncoder}))
  const resolutions={'Army-color':2048,'Army-normal':2048,'Army-ORM':1024}
  const basisDir=resolve('node_modules/@gpu-tex-enc/basis')
  const bins=JSON.parse(readFileSync(basisDir+'/package.json')).bin
  const encoder=resolve(basisDir,bins['basisu-'+process.platform+'-'+process.arch])
  doc.createExtension(KHRTextureBasisu).setRequired(true)
  for(const tex of doc.getRoot().listTextures()){
    const name=tex.getName(),size=resolutions[name]
    if(!size) throw Error('Unknown army atlas '+name)
    const source=out+'/'+name+'-opaque.png',target=out+'/'+name+'.ktx2'
    await sharp(tex.getImage()).removeAlpha().resize(size,size).png().toFile(source)
    run(encoder,['-file',source,'-ktx2','-no_alpha','-mipmap','-q','235','-comp_level','2',
      '-no_multithreading',...(name==='Army-color'?[]:['-linear','-mip_linear']),'-output_file',target])
    tex.setImage(readFileSync(target)).setMimeType('image/ktx2')
  }
  for(const mat of doc.getRoot().listMaterials())mat.setAlphaMode('OPAQUE')
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.FILTER})
  await io.write(dest+'/army.glb',doc)
  for(const name of ['army.f16','army.json']) copyFileSync(out+'/'+name,dest+'/'+name)
  const meta=JSON.parse(readFileSync(out+'/army.json'))
  const maps=Object.fromEntries(doc.getRoot().listTextures().map(t=>[t.getName(),t.getImage().length]))
  const paletteBytes=statSync(dest+'/army.f16').size
  const textureBytes=Object.values(maps).reduce((a,b)=>a+b,paletteBytes)
  // Three transcodes RGB ETC1S to ETC2 RGB8 or BC1, both eight bytes per 4x4 block.
  let residentBytes=paletteBytes
  for(const tex of doc.getRoot().listTextures()){
    const payload=Buffer.from(tex.getImage())
    let w=payload.readUInt32LE(20),h=payload.readUInt32LE(24)
    if(w!==resolutions[tex.getName()]||h!==w)throw Error('Unexpected army map size '+tex.getName())
    while(true){residentBytes+=Math.ceil(w/4)*Math.ceil(h/4)*8;if(w===1 && h===1)break;w=Math.max(1,w>>1);h=Math.max(1,h>>1)}
  }
  const meshes=new Map(doc.getRoot().listMeshes().map(m=>[m.getName(),m]))
  const triangles=Object.fromEntries(Object.keys(meta.models).map(kind=>[kind,['near','far'].map(lod=>{
    const primitives=meshes.get(kind+'_'+lod).listPrimitives()
    if(!primitives[0].getAttribute('TEXCOORD_1'))throw Error('Missing socket and weapon signal masks for '+kind)
    if(primitives.length!==1)throw Error('Each army batch must have a single material')
    return primitives[0].getIndices().getCount()/3
  })]))
  if(Math.max(textureBytes,residentBytes)>8000000||Object.values(triangles).some(([near,far])=>near>2000||far>=near)) throw Error('Army asset budget')
  writeFileSync(preview+'/model.json',JSON.stringify({triangles,bones:meta.bones.length,maps,resolutions,paletteBytes,textureBytes,residentBytes,releases:data.releases},null,2)+'\n')
  writeFileSync(cache,key)
} else console.log('Unchanged: ash levy')
for(const ext of ['js','wasm'])copyFileSync('node_modules/three/examples/jsm/libs/basis/basis_transcoder.'+ext,dest+'/basis_transcoder.'+ext)
if(process.argv.includes('--preview')) {
  bake('--studio')
  run(process.env.PYTHON_BIN??'python',['art/blender/army_sheets.py'])
  run(process.execPath,['node_modules/@playwright/test/cli.js','test','army.spec.ts'])
}

