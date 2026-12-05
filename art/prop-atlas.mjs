import { PropertyType } from '@gltf-transform/core'
import { EXTTextureWebP } from '@gltf-transform/extensions'
import { prune } from '@gltf-transform/functions'
import sharp from 'sharp'

export const propAtlasMaterial = 'trellis-prop-atlas'
const names = ['crate', 'barrel', 'jar', 'rock', 'fragment', 'pillar-course', 'fence', 'cart']
const tile = 512, padding = 8
const content = tile - 2 * padding
// Equal scale on both UV axes preserves the derivative-based normal map frame.
const columns = 3, edge = columns * tile
const tilePosition = index => [index % columns * tile, Math.floor(index / columns) * tile]

export async function packPropAtlas(doc, includeImages) {
  const root = doc.getRoot()
  const materials = new Map(root.listMaterials().map(mat => [mat.getName(), mat]))
  const exterior = names.map(name => materials.get(`t3b-${name}-pbr`))
  const atlas = doc.createMaterial(propAtlasMaterial).setDoubleSided(true)
  if (includeImages) {
    if (exterior.some(mat => !mat)) throw Error('Missing a TRELLIS prop atlas tile')
    doc.createExtension(EXTTextureWebP).setRequired(true)
    for (const [channel, getter, setter, quality] of [
      ['color', 'getBaseColorTexture', 'setBaseColorTexture', 82],
      ['normal', 'getNormalTexture', 'setNormalTexture', 88],
      ['orm', 'getMetallicRoughnessTexture', 'setMetallicRoughnessTexture', 85],
    ]) {
      const tiles = await Promise.all(exterior.map(async (mat, i) => {
        const [left, top] = tilePosition(i)
        let image = sharp(mat[getter]().getImage()).resize(content, content)
        if (channel === 'color' && names[i] === 'rock')
          image = image.linear([.70, .64, .59], [0, 0, 0])
        const pixels = await image.removeAlpha().extend({
          top:padding,bottom:padding,left:padding,right:padding,extendWith:'copy',
        }).png().toBuffer()
        return {input:pixels,left,top}
      }))
      const image = await sharp({create:{width:edge,height:edge,channels:3,background:'#000'}})
        .composite(tiles).webp({quality}).toBuffer()
      atlas[setter](doc.createTexture(`props-${channel}`).setMimeType('image/webp').setImage(image))
    }
  }
  const remapped = new Map()
  for (const mesh of root.listMeshes()) for (const primitive of mesh.listPrimitives()) {
    const index = exterior.indexOf(primitive.getMaterial())
    if (index < 0) continue
    const source = primitive.getAttribute('TEXCOORD_0')
    if (!remapped.has(source)) remapped.set(source, new Map())
    const mappings = remapped.get(source)
    if (!mappings.has(index)) {
      const uv = source.clone()
      const values = uv.getArray()
      const [left, top] = tilePosition(index)
      for (let i = 0; i < values.length; i += 2) {
        values[i] = (left + padding + values[i] * content) / edge
        values[i + 1] = (top + padding + values[i + 1] * content) / edge
      }
      mappings.set(index, uv)
    }
    primitive.setAttribute('TEXCOORD_0', mappings.get(index)).setMaterial(atlas)
  }
  for (const material of exterior) material?.dispose()
  await doc.transform(prune({propertyTypes:[PropertyType.TEXTURE,PropertyType.ACCESSOR],keepAttributes:true}))
}
