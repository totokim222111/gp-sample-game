import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { NodeIO } from '@gltf-transform/core'
import { EXTMeshoptCompression, KHRTextureBasisu } from '@gltf-transform/extensions'
import { dedup, prune, reorder } from '@gltf-transform/functions'
import { MeshoptEncoder } from 'meshoptimizer'
import sharp from 'sharp'

const work = 'art/out/t2a'
const temp = resolve(work, 'temp')
mkdirSync(temp, {recursive:true})
const env = {...process.env,TEMP:temp,TMP:temp,BLENDER_USER_CONFIG:temp,PYTHONDONTWRITEBYTECODE:'1'}
const blender = process.env.BLENDER_BIN ??
  ['blender',
    'C:/Program Files/Blender Foundation/Blender 4.4/blender.exe'].find(existsSync) ?? 'blender'
const run = (file,args) => execFileSync(file,args,{env,stdio:'inherit'})
if(!process.argv.includes('--pack-only'))
  run(blender,['-b','--factory-startup','--python-exit-code','1','-t','4','-P','art/blender/trellis_army.py'])

await MeshoptEncoder.ready
const io = new NodeIO().registerExtensions([KHRTextureBasisu,EXTMeshoptCompression])
  .registerDependencies({'meshopt.encoder':MeshoptEncoder})
const doc = await io.read(work+'/army-trellis.glb')
await doc.transform(dedup(),prune({keepAttributes:true,keepLeaves:true}),reorder({encoder:MeshoptEncoder}))
const root = doc.getRoot()
if(root.listMaterials().length!==1 || root.listTextures().length!==3)
  throw Error('The levy must use one atlas layout with three shared PBR maps')
const dir = resolve('node_modules/@gpu-tex-enc/basis')
const tools = JSON.parse(readFileSync(dir+'/package.json')).bin
const encoder = resolve(dir,tools['basisu-'+process.platform+'-'+process.arch])
doc.createExtension(KHRTextureBasisu).setRequired(true)
const maps = {}
for(const texture of root.listTextures()){
  const name=texture.getName()
  const source=work+'/'+name+'-opaque.png', target=work+'/'+name+'.ktx2'
  const pixels=sharp(texture.getImage()).removeAlpha()
  const {width,height}=await pixels.metadata()
  if(width!==2048 || height!==2048)throw Error('Atlas must be 2048 × 2048')
  await pixels.png().toFile(source)
  run(encoder,['-file',source,'-ktx2','-no_alpha','-mipmap','-q','235','-comp_level','2',
    '-no_multithreading',...(name==='Levy-color'?[]:['-linear','-mip_linear']),'-output_file',target])
  const ktx=readFileSync(target)
  texture.setImage(ktx).setMimeType('image/ktx2')
  // BC1/RGB ETC2 each use 8 bytes per 4x4 block including on the smallest mips.
  let residentBytes=0
  for(let n=width;n>0;n>>=1)residentBytes+=Math.ceil(n/4)**2*8
  maps[name]={encodedBytes:ktx.length,residentBytes}
}
const meshes={}
for(const mesh of root.listMeshes()){
  const primitives=mesh.listPrimitives()
  if(primitives.length!==1)throw Error('Each levy batch must have one primitive')
  const primitive=primitives[0],count=primitive.getIndices().getCount()/3
  if(!primitive.getAttribute('TEXCOORD_1') || count>(mesh.getName().endsWith('_near')?2000:480))
    throw Error('Invalid levy mesh '+mesh.getName())
  const weights=primitive.getAttribute('WEIGHTS_0').getArray()
  for(let i=0;i<weights.length;i+=4)
    if(weights[i]!==1 || weights[i+1]!==0 || weights[i+2]!==0 || weights[i+3]!==0)
      throw Error('Non-rigid levy weights on '+mesh.getName())
  meshes[mesh.getName()]=count
}
doc.createExtension(EXTMeshoptCompression).setRequired(true)
  .setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.FILTER})
await io.write('public/assets/army-trellis.glb',doc)
const atlasBytes=Object.values(maps).reduce((sum,map)=>sum+map.encodedBytes,0)
const residentBytes=Object.values(maps).reduce((sum,map)=>sum+map.residentBytes,0)
writeFileSync(work+'/atlas.json',JSON.stringify({meshes,maps,atlasBytes,residentBytes},null,2)+'\n')
console.log({meshes,atlasBytes,residentBytes})
