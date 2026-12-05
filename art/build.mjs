import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { NodeIO, PropertyType } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, meshopt, prune, textureCompress } from '@gltf-transform/functions'
import { MeshoptEncoder } from 'meshoptimizer'
import sharp from 'sharp'
import { packPropAtlas } from './prop-atlas.mjs'

process.chdir(fileURLToPath(new URL('../', import.meta.url)))
const out = 'art/out', dest = 'public/assets', previews = 'art/previews/g1b'
for (const dir of [out, dest, previews, out+'/temp', out+'/config']) mkdirSync(dir,{recursive:true})
const temp = resolve(out,'temp')
const env = {...process.env, TEMP:temp, TMP:temp, PYTHONDONTWRITEBYTECODE:'1',
  BLENDER_USER_CONFIG:resolve(out,'config'), BLENDER_USER_EXTENSIONS:resolve(out,'extensions'),
  OPTIX_CACHE_PATH:resolve(out,'optix'), CUDA_CACHE_PATH:resolve(out,'cuda')}
function run(cmd,args,extraEnv={}) {
  const result=spawnSync(cmd,args,{stdio:'inherit',env:{...env,...extraEnv,TMPDIR:temp}})
  if (result.error) throw result.error
  if (result.status!==0) throw Error(cmd+' exited '+result.status)
}
const blender = [process.env.BLENDER_BIN,'C:/Program Files/Blender Foundation/Blender 4.4/blender.exe',
  'blender'].find(p=>p && existsSync(p)) ?? 'blender'
const python=process.env.PYTHON_BIN ?? 'python'
const version=spawnSync(blender,['--version'],{encoding:'utf8',env})
if (version.status!==0) throw Error('Set BLENDER_BIN to your Blender executable.')
const bake = task => run(blender,['-b','--factory-startup','--python-exit-code','1','-P','art/blender/scene.py','--',task])
run(python,['art/fetch.py'])

const vite=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null},appType:'custom'})
let world, heroTiming
try {
  const {Game}=await vite.ssrLoadModule('/src/core/game.ts')
  const {courtRadius,propDimensions,breakableRadius,crateVariant}=await vite.ssrLoadModule('/src/world/scenery.ts')
  const {tuning}=await vite.ssrLoadModule('/src/data/tuning.ts')
  const {skillRules}=await vite.ssrLoadModule('/src/data/skills.ts')
  // The thrown prop can land after the throwing animation ends. Measure a clear
  // lane with the live projectile rules to annotate this delayed area in the sheet.
  const lane=new Game(817)
  lane.columns=[]
  const rock=lane.objects.items.find(o=>o.kind==='rock')
  rock.pos={...lane.player.pos}
  lane.objects.beginLift();lane.objects.lift()
  let tossImpact
  lane.strike=s=>{tossImpact={tick:lane.tick-1,origin:{...s.origin},area:{...s.area}}}
  while(!tossImpact && lane.tick<240) {
    lane.tick++
    lane.player.step({move:{x:0,z:0},pressed:lane.tick===1?['light']:[],held:false})
    lane.objects.step()
  }
  if(!tossImpact) throw Error('Missing thrown prop impact')
  heroTiming={moves:tuning.moves,player:tuning.player,props:tuning.props,skills:skillRules,tossImpact}
  const game=new Game(817)
  world={radius:courtRadius,props:propDimensions,breakableRadius,
    pillars:game.columns.map(c=>({...c.pos,radius:c.radius,height:propDimensions.pillar[1]})),
    slots:game.objects.items.map(p=>({...p.pos,kind:p.kind,skin:p.kind==='crate'?crateVariant(p.slot):p.kind}))}
} finally { await vite.close() }
writeFileSync('art/world.json',JSON.stringify(world,null,2)+'\n')
const cacheFile=out+'/build-cache.json'
const cache=existsSync(cacheFile)?JSON.parse(readFileSync(cacheFile)): {}
const sources=JSON.parse(readFileSync('art/sources.json'))
function hash(files, extra) {
  const h=createHash('sha256').update(extra)
  for (const f of files) h.update(f).update(readFileSync(f))
  return h.digest('hex')
}
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder})
await MeshoptEncoder.ready
const common=['art/build.mjs','art/sun.json','art/blender/scene.py','art/blender/geometry.py',
  'art/blender/trellis_props.py','package-lock.json']
const trellisProps=[...Object.keys(world.props),'pillar-course'].map(name=>`art/trellis/props/t3b/${name}.glb`)
const stamp=version.stdout.split('\n')[0]
const metadata={}
for (const task of ['props','court']) {
  const court=task==='court'
  const files=[...common,...trellisProps,'art/blender/props.py','art/blender/ground.py','art/blender/paving.py',...(court?[
    'art/blender/fortress.py','art/blender/battlements.py','art/blender/horizon.py','art/blender/sun_depth.py','art/blender/fire.py',
    ...['scaffold','stable'].map(name=>`art/trellis/terrain/t3b/${name}.glb`)]:['art/prop-atlas.mjs'])]
  const inputs=sources.filter(s=>court||/^(wood|soil|stone|iron|cloth)-/.test(s.file))
  const digest=hash(files,stamp+JSON.stringify(inputs)+JSON.stringify(court?world:world.props))
  const outputs=[task+'.glb',...(court?['irradiance.webp','ground-light.webp','ground-mask.webp','sun-depth.png','courtyard-probe.hdr','dusk.hdr','paving.webp','flags.webp','earth.webp']:[])]
  if (cache[task]!==digest || outputs.some(f=>!existsSync(dest+'/'+f))) {
    if (court || !existsSync(out+'/ground-color.jpg') || !existsSync(out+'/flax-color.jpg')) run(python,['art/blender/ground.py'])
    bake(task)
    const doc=await io.read(out+'/'+task+'.glb')
    if (!court) {
      await packPropAtlas(doc,true)
      // Generic prop, crown and fallback maps are already in court.glb.
      const shared = new Set(['wood','trim','iron','cloth','clay'])
      for (const mat of doc.getRoot().listMaterials()) if (shared.has(mat.getName()))
        mat.setBaseColorTexture(null).setNormalTexture(null).setMetallicRoughnessTexture(null)
      await doc.transform(prune({propertyTypes:[PropertyType.TEXTURE],keepAttributes:true}))
    }
    await doc.transform(dedup({keepUniqueNames:!court}),textureCompress({encoder:sharp,targetFormat:'webp',
      pattern:/^(?!props-(color|normal|orm)$)/,resize:court?[2048,2048]:[1024,1024],quality:78}),
      meshopt({encoder:MeshoptEncoder,level:'medium',quantizePosition:16,quantizeTexcoord:16,cleanup:false}))
    if (court && !doc.getRoot().listMeshes().some(m=>m.listPrimitives().some(p=>p.getAttribute('TEXCOORD_1'))))
      throw Error('Missing baked UV atlas')
    if (court) {
      const floor=doc.getRoot().listTextures().find(t=>t.getName()==='ground-color')
      if (floor) floor.setImage(await sharp(floor.getImage()).resize(512,512).webp({quality:79}).toBuffer())
    }
    await io.write(dest+'/'+task+'.glb',doc)
    if (court) {
      await sharp(out+'/irradiance.png').webp({quality:96}).toFile(dest+'/irradiance.webp')
      copyFileSync(out+'/courtyard-probe.hdr',dest+'/courtyard-probe.hdr')
      copyFileSync(out+'/dusk.hdr',dest+'/dusk.hdr')
      copyFileSync(out+'/sun-depth.png',dest+'/sun-depth.png')
      for (const name of ['ground-light','ground-mask'])
        await sharp(out+'/'+name+'.png').webp({quality:98}).toFile(dest+'/'+name+'.webp')
      for (const file of ['paving','flags'])
        await sharp(out+'/'+file+'-color.jpg').webp({quality:86}).toFile(dest+'/'+file+'.webp')
      await sharp('art/sources/soil-color.jpg').resize(1024,1024).webp({quality:84}).toFile(dest+'/earth.webp')
    }
    cache[task]=digest
    writeFileSync(cacheFile,JSON.stringify(cache))
  } else console.log('Unchanged:',task)
  for (const name of outputs) metadata[name]=statSync(dest+'/'+name).size
}
writeFileSync(dest+'/sizes.json',JSON.stringify(metadata)+'\n')
function triangleTotals(name) {
  const bytes = readFileSync(dest+'/'+name+'.glb')
  const gltf = JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)))
  return Object.fromEntries(gltf.meshes.map(mesh => [mesh.name,mesh.primitives.reduce(
    (n,p) => n+gltf.accessors[p.indices ?? p.attributes.POSITION].count/3,0)]))
}
const staticTriangles = Object.values(triangleTotals('court')).reduce((a,b) => a+b,0)
const props = triangleTotals('props')
const intactTriangles = staticTriangles + props.pillar*world.pillars.length + 2*(props.standard+props.firecup)
  + world.slots.reduce((n,p) => n+props[p.skin],0)
const bytes = Object.values(metadata).reduce((a,b) => a+b,statSync(dest+'/sizes.json').size)
console.log({bytes,staticTriangles,intactTriangles})
if (bytes>25_000_000 || staticTriangles>400_000) throw Error('Courtyard exceeds the stage asset budget')
const { buildChatjip } = await import('./chatjip/build.mjs')
await buildChatjip({blender,run,version:stamp,timing:heroTiming})
if (process.argv.includes('--preview')) {
  bake('preview')
  await import('./preview.mjs')
}
