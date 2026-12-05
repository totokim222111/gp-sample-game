import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { standaloneBlender } from './hero-build.mjs'
import { bossIO, checkBossClips, metrics, packBoss } from './trellis-boss-pack.mjs'

const work = 'art/out/t4c'
const classic = 'public/assets/behemoth-classic.glb'
const dest = 'public/assets/behemoth.glb'
const studio = process.argv.includes('--studio')
mkdirSync(work, { recursive: true })
const baseline = (await bossIO.read(classic)).getRoot()
const timing = JSON.parse(baseline.listNodes().find(n => n.getName() === 'behemoth').getExtras().bossTiming)
writeFileSync(work + '/clip-timing.json', JSON.stringify({ clips: timing }))

process.env.BLENDER_BIN ??= [
  'blender',
  'blender',
].find(existsSync)
const { blender, run } = standaloneBlender()
run(blender, ['-b', '-t', '8', '--factory-startup', '--python-exit-code', '1',
  '-P', 'art/blender/trellis_behemoth.py', '--', ...(studio ? ['--studio'] : [])])

const doc = await bossIO.read(work + '/behemoth.glb')
await packBoss(doc, baseline)
const candidate = work + '/behemoth-packed.glb'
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
    report.trellis.drawPrimitives > report.classic.drawPrimitives + 1 || report.trellis.textureBytes > 4_000_000 ||
    packed.listTextures().length !== 3 || packed.listTextures().some(t => t.getSize().some(s => s !== 2048)))
  throw Error('Behemoth exceeds mesh or atlas budget: ' + JSON.stringify(report))

const fur = packed.listMaterials().find(m => m.getName() === 'Behemoth fur cards')
if (fur?.getAlphaMode() !== 'MASK') throw Error('Behemoth fur atlas must use alpha testing')
for (const primitive of packed.listMeshes().flatMap(m => m.listPrimitives())) {
  const mat = primitive.getMaterial()
  const weights = primitive.getAttribute('WEIGHTS_0')
  const values = weights.getArray()
  const full = weights.getNormalized() ? (weights.getComponentType() === 5121 ? 255 : 65535) : 1
  let blends = 0
  for (let i = 0; i < values.length; i += 4) {
    if (values[i] === full && !values[i + 1] && !values[i + 2] && !values[i + 3]) continue
    if (mat !== fur) throw Error('Non-rigid Behemoth armor or fittings')
    if (Math.abs(values[i] + values[i + 1] + values[i + 2] + values[i + 3] - full) > (full === 1 ? 1e-5 : 2))
      throw Error('Non-normalized Behemoth flexible weights')
    blends++
  }
  if (mat === fur && !blends) throw Error('Rigid Behemoth secondary geometry')
}

writeFileSync(dest + '.building', readFileSync(candidate))
renameSync(dest + '.building', dest)
writeFileSync(work + '/model.json', JSON.stringify(report, null, 2) + '\n')
console.log(report)
if (studio) run(process.execPath, ['art/behemoth-review.mjs'])
