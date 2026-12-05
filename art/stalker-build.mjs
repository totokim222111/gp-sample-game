import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { standaloneBlender } from './hero-build.mjs'
import { bossIO, checkBossClips, checkRigidWeights, metrics, packBoss } from './trellis-boss-pack.mjs'

const work = 'art/out/t4b'
const classic = 'public/assets/stalker-classic.glb'
const dest = 'public/assets/stalker.glb'
const studio = process.argv.includes('--studio')
mkdirSync(work, { recursive: true })
const baseline = (await bossIO.read(classic)).getRoot()
const timing = JSON.parse(baseline.listNodes().find(n => n.getName() === 'stalker').getExtras().bossTiming)
writeFileSync(work + '/rig.json', JSON.stringify({ clips: timing, height: 2.3 }))

process.env.BLENDER_BIN ??= [
  'blender',
  'blender',
].find(existsSync)
const { blender, run } = standaloneBlender()
run(blender, ['-b', '-t', '8', '--factory-startup', '--python-exit-code', '1',
  '-P', 'art/blender/trellis_stalker.py', '--', ...(studio ? ['--studio'] : [])],
{ CUDA_CACHE_PATH: resolve('art/out/cuda'), OPTIX_CACHE_PATH: resolve('art/out/optix') })

const doc = await bossIO.read(work + '/stalker.glb')
await packBoss(doc, baseline)
const candidate = work + '/stalker-packed.glb'
await bossIO.write(candidate, doc)
const packed = (await bossIO.read(candidate)).getRoot()
const report = {
  trellis: metrics(packed),
  classic: metrics(baseline),
  identicalChannels: checkBossClips(packed, baseline),
  clips: Object.fromEntries(Object.entries(timing).map(([name, data]) => [name, data.ticks])),
  bytes: statSync(candidate).size,
  classicBytes: statSync(classic).size,
}
if (report.trellis.triangles > 30_000 || report.trellis.bones !== report.classic.bones ||
    report.trellis.drawPrimitives > report.classic.drawPrimitives || report.trellis.textureBytes > 4_000_000 ||
    packed.listTextures().length !== 3 || packed.listTextures().some(t => t.getSize().some(s => s !== 2048)))
  throw Error('Stalker mesh, atlas or draw-call budget exceeded: ' + JSON.stringify(report))
checkRigidWeights(packed)
writeFileSync(dest + '.building', readFileSync(candidate))
renameSync(dest + '.building', dest)
writeFileSync(work + '/model.json', JSON.stringify(report, null, 2) + '\n')
console.log(report)
if (studio) run(process.execPath, ['art/stalker-review.mjs'])
