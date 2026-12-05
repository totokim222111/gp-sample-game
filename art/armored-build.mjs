import { Document } from '@gltf-transform/core'
import { copyToDocument } from '@gltf-transform/functions'
import { mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import sharp from 'sharp'
import { standaloneBlender } from './hero-build.mjs'
import { bossIO, checkBossClips, checkRigidWeights, metrics, packBoss } from './trellis-boss-pack.mjs'

const work = 'art/out/t5a'
const dest = 'public/assets/armored.glb'
const atlasSize = 1024
mkdirSync(work, { recursive: true })
const minis = await bossIO.read('public/assets/minis.glb')
const classicRig = minis.getRoot().listNodes().find(node => node.getName() === 'armored')
const classicClips = minis.getRoot().listAnimations().filter(clip => clip.getName().startsWith('armored/'))
const timing = JSON.parse(classicRig.getExtras().miniTiming)
const classic = new Document()
copyToDocument(classic, minis, [classicRig, ...classicClips])
const baseline = classic.getRoot()
writeFileSync(work + '/clip-timing.json', JSON.stringify(timing))

const { blender, run } = standaloneBlender()
run(blender, ['-b', '-t', '8', '--factory-startup', '--python-exit-code', '1', '-P', 'art/blender/trellis_armored.py'])

const doc = await bossIO.read(work + '/armored.glb')
const root = doc.getRoot()
root.listNodes().find(node => node.getName() === 'armored').setExtras(classicRig.getExtras())
for (const clip of root.listAnimations()) clip.setName('armored/' + clip.getName())
for (const texture of root.listTextures()) {
  texture.setImage(await sharp(texture.getImage()).resize(atlasSize, atlasSize).png().toBuffer())
}
await packBoss(doc, baseline)
const candidate = work + '/armored-packed.glb'
await bossIO.write(candidate, doc)
const packed = (await bossIO.read(candidate)).getRoot()
const report = {
  trellis: metrics(packed),
  classic: metrics(baseline),
  atlasSize,
  identicalChannels: checkBossClips(packed, baseline),
  clips: Object.fromEntries(Object.entries(timing).map(([name, data]) => [name, data.ticks])),
  bytes: statSync(candidate).size,
}
if (report.trellis.triangles > 8_000 || report.trellis.bones !== report.classic.bones ||
    report.trellis.drawPrimitives > report.classic.drawPrimitives || packed.listAnimations().length !== classicClips.length ||
    packed.listTextures().length !== 3 || packed.listTextures().some(t => t.getSize().some(s => s !== atlasSize)))
  throw Error('Armored exceeds mesh or atlas budget: ' + JSON.stringify(report))
checkRigidWeights(packed)
renameSync(candidate, dest)
writeFileSync(work + '/model.json', JSON.stringify(report, null, 2) + '\n')
console.log(report)
if (process.argv.includes('--studio')) run(process.execPath, ['art/armored-review.mjs'])
