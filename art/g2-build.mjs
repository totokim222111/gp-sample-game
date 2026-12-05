import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, meshopt, prune, textureCompress, weld } from '@gltf-transform/functions'
import { MeshoptEncoder } from 'meshoptimizer'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Box3, Matrix4, Mesh, Vector3 } from 'three'
import sharp from 'sharp'
import { packPropAtlas } from './prop-atlas.mjs'

const out = 'art/out', dest = 'public/assets', previews = 'art/previews/g2'
for (const dir of [out+'/temp',out+'/config',previews]) mkdirSync(dir,{recursive:true})
const temp = resolve(out,'temp')
const env = {...process.env,TEMP:temp,TMP:temp,TMPDIR:temp,PYTHONDONTWRITEBYTECODE:'1',
  BLENDER_USER_CONFIG:resolve(out,'config'),BLENDER_USER_EXTENSIONS:resolve(out,'extensions'),
  OPTIX_CACHE_PATH:resolve(out,'optix'),CUDA_CACHE_PATH:resolve(out,'cuda')}
const blender = [env.BLENDER_BIN,'C:/Program Files/Blender Foundation/Blender 4.4/blender.exe',
  'blender'].find(p=>p&&existsSync(p)) ?? 'blender'
const version = spawnSync(blender,['--version'],{encoding:'utf8',env})
if (version.status !== 0) throw version.error ?? Error('Set BLENDER_BIN to your Blender executable')
const bake = (...args) => {
  const r=spawnSync(blender,['-b','--factory-startup','--python-exit-code','1','-P','art/blender/g2.py','--',...args],
    {stdio:'inherit',env})
  if (r.status !== 0) throw r.error ?? Error('G2 Blender export failed')
}
const digest = createHash('sha256').update(version.stdout.split('\n')[0])
  .update(JSON.stringify(JSON.parse(readFileSync('art/world.json')).props))
for (const name of ['g2','fracture','pickups','props','geometry','trellis_props'])
  digest.update(readFileSync('art/blender/'+name+'.py'))
const expected = {crate:11,barrel:8,jar:10,fence:8,cart:12,rock:8,pillar:4}
const trellis = Object.keys(expected).map(name => name==='pillar'?'pillar-stages':name+'-fracture')
for (const file of ['art/g2-build.mjs','art/prop-atlas.mjs','package-lock.json',
  ...trellis.map(name=>`art/trellis/props/t3b/${name}.glb`)])
  digest.update(readFileSync(file))
const key = digest.digest('hex'), cache = out+'/g2-key'
const model = dest+'/destruction.glb.gz', texture = dest+'/destruction.webp'
if (!existsSync(cache) || readFileSync(cache,'utf8') !== key || !existsSync(model) || !existsSync(texture)) {
  bake()
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder})
  await MeshoptEncoder.ready
  bake('--collision')
  const procedural = await io.read(out+'/destruction-collision.glb')
  await compressGeometry(procedural)
  const legacyBinary = await io.writeBinary(procedural)
  const {scene: legacy} = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(legacyBinary.buffer,'')
  legacy.updateMatrixWorld(true)
  const doc = await io.read(out+'/destruction.glb')
  await packPropAtlas(doc,false)
  await doc.transform(textureCompress({encoder:sharp,targetFormat:'webp',resize:[512,512],quality:80}))
  await compressGeometry(doc)
  const counts = {}
  for (const node of doc.getRoot().listNodes()) {
    const match = /^shard-(\w+)-\d+$/.exec(node.getName())
    if (!match) continue
    counts[match[1]] = (counts[match[1]] ?? 0) + 1
    const source = legacy.getObjectByName(node.getName())
    const extras = {collision:shardCollision(source,1)}
    if (match[1]==='pillar') extras.fragmentCollision = shardCollision(source,.48)
    node.setExtras(extras)
  }
  for (const [kind,count] of Object.entries(expected))
    if (counts[kind] !== count) throw Error('Wrong fracture inventory for '+kind)
  const embeddedBytes = doc.getRoot().listTextures().reduce((size,map)=>size+map.getImage().byteLength,0)
  const glb = await io.writeBinary(doc)
  const compressed = gzipSync(glb,{level:9}), mask = await masks()
  const info={pieces:counts,modelBytes:compressed.length,textureBytes:mask.length+embeddedBytes,
    decodedModelBytes:glb.length}
  if (info.textureBytes > 4_000_000) throw Error('G2 texture budget exceeded')
  writeFileSync(model,compressed)
  writeFileSync(texture,mask)
  console.log(info)
  writeFileSync(cache,key)
} else console.log('Unchanged: destruction')
const courtyard = Object.values(JSON.parse(readFileSync(dest+'/sizes.json'))).reduce((a,b)=>a+b,0)
  + statSync(dest+'/sizes.json').size + statSync(model).size + statSync(texture).size
if (courtyard>25_000_000) throw Error('Courtyard and destruction assets exceed the stage asset budget')
console.log({courtyardBytes:courtyard})
if (process.argv.includes('--preview')) {
  bake('--preview')
  await import('./g2-preview.mjs')
}
if (process.argv.includes('--pillar-preview')) bake('--pillar-preview')
if (process.argv.includes('--g6-pillar-preview')) bake('--g6-pillar-preview')

async function compressGeometry(doc) {
  // Atlas UVs are still used when the material is resolved from props.glb.
  await doc.transform(weld(),dedup({keepUniqueNames:true}),
    meshopt({encoder:MeshoptEncoder,level:'high',quantizePosition:14,cleanup:false}),
    prune({keepAttributes:true}))
}

function shardCollision(model, scale) {
  const center = new Matrix4().makeTranslation(-model.position.x,-model.position.y,-model.position.z)
    .premultiply(new Matrix4().makeScale(scale,scale,scale))
  const bounds = new Box3(), vertices = []
  model.traverse(object => {
    if (!(object instanceof Mesh)) return
    const transform = center.clone().multiply(object.matrixWorld)
    const positions = object.geometry.getAttribute('position')
    for (let i=0;i<positions.count;i++) {
      const p = new Vector3().fromBufferAttribute(positions,i)
      // Match the float geometry used by the original shard collider.
      p.set(Math.fround(p.x),Math.fround(p.y),Math.fround(p.z)).applyMatrix4(transform)
      p.set(Math.fround(p.x),Math.fround(p.y),Math.fround(p.z))
      bounds.expandByPoint(p)
      vertices.push(p)
    }
  })
  const points = new Set(), direction = new Vector3()
  for (let x=-1;x<=1;x++) for (let y=-1;y<=1;y++) for (let z=-1;z<=1;z++) {
    direction.set(x,y,z)
    if (!direction.lengthSq()) continue
    let far = vertices[0], best = -Infinity
    for (const point of vertices) {
      const distance = direction.dot(point)
      if (distance > best) { best = distance; far = point }
    }
    points.add(far)
  }
  return {origin:model.position.clone().multiplyScalar(scale).toArray(),
    half:bounds.getSize(new Vector3()).multiplyScalar(.5).toArray(), hull:[...points].flatMap(p=>p.toArray())}
}

async function masks() {
  // Three starting silhouettes and their expanded flipbook frames, then the two ground decals.
  const n=128, width=n*8, pixels=Buffer.alloc(width*n*4)
  const bowl=(x,y,b)=>Math.exp(-(x*x+y*y)*b)
  const lobes = Array.from({length:3},(_,variant)=>
    Array.from({length:13},(_,i)=>{
      const a=i*2.39996+variant*1.73
      const r=.14+.40*(i/12)
      return [Math.cos(a)*r,Math.sin(a)*r,.48+.16*Math.sin(i*8.23+variant),9+5*Math.cos(i*2.07)]
    }))
  for (let y=0;y<n;y++) for (let x=0;x<width;x++) {
    const u=(x%n+.5)/n*2-1, v=(y+.5)/n*2-1, r=Math.hypot(u,v)
    const tile=Math.floor(x/n)
    const cloud=.47*bowl(u+.29,v-.14,6)+.52*bowl(u-.25,v+.13,5.5)+.38*bowl(u+.03,v+.27,7)
    const late=tile>=3
    const billow=tile<6 ? lobes[tile%3].reduce((sum,[dx,dy,intensity,falloff])=>
      sum+intensity*bowl(u-dx*(late?1.21:1),v-dy*(late?1.13:1)+(late?.035:0),falloff),0) : 0
    const turbulence=.68+.15*Math.sin(16*u+8*v+tile)*Math.sin(11*v-7*u)+.12*Math.cos(29*u-19*v)*Math.sin(20*v)
    const cell=tile===7?11:9
    const jx=Math.floor(u*cell), jy=Math.floor(v*cell)
    const seed=Math.sin(jx*127.1+jy*311.7)*43758.5453
    const f=seed-Math.floor(seed)
    const a=(u*cell-jx-.19-f*.56), b=(v*cell-jy-.27-(1-f)*.44)
    const grain=Math.abs(a+b*.57)*(tile===7?1.3:6)+Math.abs(b)*(tile===7?1.4:.82)
    const patches=Math.sin(u*11.5+v*4.3)*Math.cos(v*12.5-u*6.6)
    const debris=(f>.42 && grain<.18+f*.26 ? .58+f*.24 : 0)*Math.max(0,1-r)*2
    const alpha=(tile<6 ? (1-Math.exp(-billow))*turbulence
      : ((tile===6?.39:.49)*cloud+debris)*(.69+patches*.28))*Math.max(0,Math.min(1,(.99-r)*6))
    const i=(y*width+x)*4
    pixels[i]=pixels[i+1]=pixels[i+2]=tile<6 ? Math.round(255*(.64+.36*turbulence)) : 255
    pixels[i+3]=Math.round(255*Math.max(0,Math.min(1,alpha)))
  }
  return sharp(pixels,{raw:{width,height:n,channels:4}}).webp({lossless:true}).toBuffer()
}
