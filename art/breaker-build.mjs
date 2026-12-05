import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { bossIO as io, checkBossClips, checkRigidWeights, metrics, packBoss } from './trellis-boss-pack.mjs'
import { standaloneBlender } from './hero-build.mjs'

const work = 'art/out/t4a'
const classic = 'public/assets/breaker-classic.glb'
const dest = 'public/assets/breaker.glb'
const studio = process.argv.includes('--studio')
mkdirSync(work, { recursive: true })
const baseline = (await io.read(classic)).getRoot()
const timing = baseline.listNodes().find(n => n.getName() === 'breaker').getExtras().bossTiming
const height = 4.5
writeFileSync(`${work}/rig.json`, JSON.stringify({ clips: JSON.parse(timing), height }))

const blenderPath = 'blender'
const repoBlender = 'blender'
process.env.BLENDER_BIN ??= [repoBlender, blenderPath].find(existsSync)
const { blender, run } = standaloneBlender()
run(blender, ['-b', '-t', '8', '--factory-startup', '--python-exit-code', '1',
  '-P', 'art/blender/trellis_breaker.py', '--', ...(studio ? ['--studio'] : [])],
{ CUDA_CACHE_PATH: resolve('art/out/cuda'), OPTIX_CACHE_PATH: resolve('art/out/optix') })

const doc = await io.read(`${work}/breaker.glb`)
await packBoss(doc, baseline, name => name?.startsWith('tasset_'))

const candidate = `${work}/breaker-packed.glb`
await io.write(candidate, doc)
const packed = (await io.read(candidate)).getRoot()
const identicalChannels = checkBossClips(packed, baseline)
const report = { trellis: metrics(packed), classic: metrics(baseline), identicalChannels,
  clips: Object.fromEntries(Object.entries(JSON.parse(timing)).map(([name, data]) => [name, data.ticks])),
  bytes: statSync(candidate).size, classicBytes: statSync(classic).size }
if (report.trellis.triangles > 30_000 || report.trellis.bones < 40 || report.trellis.bones > 60 ||
    packed.listTextures().length !== 3 || packed.listTextures().some(t => t.getSize().some(s => s !== 2048)) ||
    report.trellis.textureBytes > 4_000_000 || report.trellis.drawPrimitives > report.classic.drawPrimitives)
  throw Error('Breaker mesh, atlas, skin or draw-call budget exceeded: ' + JSON.stringify(report))
checkRigidWeights(packed)
writeFileSync(dest + '.building', readFileSync(candidate))
renameSync(dest + '.building', dest)
writeFileSync(`${work}/model.json`, JSON.stringify(report, null, 2) + '\n')
console.log(report)
if (studio) run(process.execPath, ['art/breaker-review.mjs'])
