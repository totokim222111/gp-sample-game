import { Document } from '@gltf-transform/core'
import { copyToDocument } from '@gltf-transform/functions'
import { mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import sharp from 'sharp'
import { standaloneBlender } from './hero-build.mjs'
import { bossIO, checkBossClips, checkRigidWeights, metrics, packBoss } from './trellis-boss-pack.mjs'

const heights = { mace: 2.62, houndmaster: 2.16, tower: 2.68, gunner: 1.77, hound: 1.15, mortar: 1.15 }
const kinds = process.argv.slice(2).filter(arg => !arg.startsWith('--'))
if (!kinds.length || kinds.some(kind => !Object.hasOwn(heights, kind))) throw Error('Specify a T5-B asset to rebuild')
const minis = await bossIO.read('public/assets/minis.glb')
const { blender, run } = standaloneBlender()
const atlasSize = 1024

function visibleMetrics(root, kind) {
  const rig = root.listNodes().find(n => n.getName() === kind)
  const parts = {}
  function visit(node) {
    const primitives = node.getMesh()?.listPrimitives()
    if (primitives) parts[node.getName()] = {
      triangles: primitives.reduce((sum, p) => sum + p.getIndices().getCount()/3, 0),
      draws: primitives.length,
    }
    for (const child of node.listChildren()) visit(child)
  }
  visit(rig)
  const live = Object.entries(parts).filter(([name]) => !/shield\d$|-wreck$|^shard-mortar-/.test(name))
  const shields = Object.entries(parts).filter(([name]) => /shield\d$/.test(name))
  return {
    parts,
    triangles: live.reduce((sum, [, part]) => sum+part.triangles, 0)
      + Math.max(0, ...shields.map(([, part]) => part.triangles)),
    draws: live.reduce((sum, [, part]) => sum+part.draws, 0)
      + Math.max(0, ...shields.map(([, part]) => part.draws)),
    wreck: Object.entries(parts).filter(([name]) => /-wreck$|^shard-mortar-/.test(name))
      .reduce((sum, [, part]) => sum+part.triangles, 0),
  }
}

for (const kind of kinds) {
  const work = 'art/out/t5b/'+kind
  mkdirSync(work, { recursive: true })
  const classicRig = minis.getRoot().listNodes().find(node => node.getName()===kind)
  const classicClips = minis.getRoot().listAnimations().filter(clip => clip.getName().startsWith(kind+'/'))
  const clips = JSON.parse(classicRig.getExtras().miniTiming)
  const classic = new Document()
  copyToDocument(classic, minis, [classicRig,...classicClips])
  const baseline = classic.getRoot()
  writeFileSync(work+'/rig.json', JSON.stringify({ height: heights[kind], clips }))

  run(blender, ['-b', '-t', '8', '--factory-startup', '--python-exit-code', '1',
    '-P', 'art/blender/trellis_minis.py', '--', kind])
  const doc = await bossIO.read(work+'/'+kind+'.glb')
  const root = doc.getRoot()
  root.listNodes().find(node => node.getName()===kind).setExtras(classicRig.getExtras())
  for (const clip of root.listAnimations()) clip.setName(kind+'/'+clip.getName())
  for (const texture of root.listTextures())
    texture.setImage(await sharp(texture.getImage()).resize(atlasSize,atlasSize).png().toBuffer())
  await packBoss(doc, baseline)
  const candidate = work+'/'+kind+'-packed.glb'
  await bossIO.write(candidate, doc)
  const packed = (await bossIO.read(candidate)).getRoot()
  const report = {
    classic: { ...metrics(baseline), ...visibleMetrics(baseline,kind) },
    trellis: { ...metrics(packed), ...visibleMetrics(packed,kind) },
    atlasSize, identicalChannels: checkBossClips(packed,baseline),
    clips: Object.fromEntries(Object.entries(clips).map(([name,data]) => [name,data.ticks])),
    bytes: statSync(candidate).size,
  }
  const limit = kind==='hound' ? 1680 : kind==='mortar' ? 1680 : 8000
  if (report.trellis.triangles>limit || report.trellis.bones!==report.classic.bones ||
      report.trellis.draws>report.classic.draws || packed.listAnimations().length!==classicClips.length ||
      packed.listTextures().length!==3 || packed.listTextures().some(t=>t.getSize().some(s=>s!==atlasSize)))
    throw Error('Invalid field asset '+kind+' '+JSON.stringify(report))
  const skinned = new Set(packed.listNodes().filter(node => node.getSkin()).map(node => node.getMesh()))
  checkRigidWeights({ listMeshes: () => [...skinned] })
  if (kind==='tower' && [0,1,2].some(i=>!report.trellis.parts['tower-shield'+i]))
    throw Error('Missing tower shield stage')
  if (kind==='gunner' && !report.trellis.parts['gunner-powder']) throw Error('Missing powder model')
  if (kind==='mortar' && Object.keys(report.trellis.parts).filter(name=>name.startsWith('shard-mortar-')).length!==6)
    throw Error('Missing mortar fracture pieces')
  renameSync(candidate,'public/assets/'+kind+'.glb')
  writeFileSync(work+'/model.json', JSON.stringify(report,null,2)+'\n')
  console.log(kind,report)
}
if (process.argv.includes('--studio')) run(process.execPath,['art/trellis-mini-review.mjs'])
