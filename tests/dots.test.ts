import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { requiredLancerClips } from '../src/render/lancer-skin'

const models = [
  ['jacket','hero','Chatjip','483fc0471b9d452baf7b2895de7eb5815099bb7b'],
  ['light','hero-light','Chatjip','8138f7ba3dba8ff96e417683e6da2828d71a9238'],
] as const

for (const [style,file,hero,hash] of models) it(`${file}.glb uses the reviewed Dots geometry and only the visible costume`,()=>{
  const buf=readFileSync('public/assets/'+file+'.glb')
  const meta=buf.toString('utf8',20,20+buf.readUInt32LE(12))
  const glb=JSON.parse(meta)
  const {extras}=glb.nodes.find((n:{name:string})=>n.name===hero)
  expect(extras.sourceBlob).toBe(hash)
  expect(extras.heroType).toBe(style)
  expect(extras.visibleParts.includes('jacket')).toBe(style==='jacket')
  expect(extras.visibleParts.includes('Body__jacket')).toBe(style==='light')
  expect(meta).not.toMatch(/bust|base_pbr|body__(halter|shorts|shirt|skirt)|[DEF]:[\\/]/i)
  expect(glb.animations.map((a:{name:string})=>a.name).sort()).toEqual([...requiredLancerClips].sort())
  const meshes=glb.meshes
  const expression=meshes.find((m:{name:string})=>m.name===hero+' face')
  expect(expression.extras.targetNames).toHaveLength(12)
  expect(expression.extras.targetNames).toEqual(expect.arrayContaining(['angry','sorrow','aa','blink']))
  for(const mesh of meshes)for(const primitive of mesh.primitives){
    if(mesh!==expression)expect(primitive.targets).toBeUndefined()
    expect(primitive.attributes.JOINTS_1).toBeUndefined()
  }
  expect(glb.images.every((image:{mimeType:string})=>image.mimeType==='image/ktx2')).toBe(true)
  expect(buf.length).toBeLessThan(4_500_000)
})
