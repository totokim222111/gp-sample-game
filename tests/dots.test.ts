import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { requiredLancerClips } from '../src/render/lancer-skin'

const models = [
  ['jacket','hero','Chatjip','3c642926d8755555e25c6da46fcbfe444c7215d7'],
  ['light','hero-light','Chatjip','2a11c4f2b582908e7377a0aa16ca44be914824f3'],
  ['gem','hero-gem','Gemhwang','3ad13eee0ae77d5aa9e56296a45dad4ca7759997'],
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
