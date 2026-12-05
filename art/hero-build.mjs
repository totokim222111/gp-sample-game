import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, meshopt, resample, textureCompress } from '@gltf-transform/functions'
import { MeshoptEncoder } from 'meshoptimizer'
import sharp from 'sharp'

const work = 'art/out/t1b'
const raw = 'art/trellis/hero/raw'
const destination = 'public/assets/hero-lancer.glb'
const classic = 'public/assets/hero-classic.glb'

function glbJson(path) {
  const file = readFileSync(path)
  return JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12)))
}

function clipTicks(gltf) {
  return Object.fromEntries(gltf.animations.map(({name, samplers}) => [name,
    Math.round(60 * Math.max(...samplers.map(({input}) => gltf.accessors[input].max[0]))) ]))
}

export function standaloneBlender() {
  const temp = resolve('art/out/temp')
  for (const path of [temp, 'art/out/config']) mkdirSync(path, {recursive:true})
  const env = {...process.env, TMP:temp, TEMP:temp, TMPDIR:temp, PYTHONDONTWRITEBYTECODE:'1',
    BLENDER_USER_CONFIG:resolve('art/out/config'), BLENDER_USER_EXTENSIONS:resolve('art/out/extensions')}
  const blender = [env.BLENDER_BIN, 'C:/Program Files/Blender Foundation/Blender 4.4/blender.exe',
    'blender'].find(p => p && existsSync(p)) ?? 'blender'
  const check = spawnSync(blender, ['--version'], {env, encoding:'utf8'})
  if (check.status !== 0) throw check.error ?? Error('Set BLENDER_BIN to your Blender executable')
  const run = (cmd, args, extraEnv = {}) => {
    const result = spawnSync(cmd, args, {env:{...env,...extraEnv}, stdio:'inherit'})
    if (result.status !== 0) throw result.error ?? Error(`${cmd} exited ${result.status}`)
  }
  return {blender, run, version:check.stdout.split('\n')[0]}
}

async function buildClassic({blender, run, version, animation}) {
  const hash = createHash('sha256').update(version).update(animation)
  for (const file of ['hero', 'hero_atlas', 'hero_mesh', 'hero_motion', 'hero_attacks', 'hero_face', 'hero_checks', 'hero_source'])
    hash.update(readFileSync('art/blender/'+file+'.py'))
  for (const file of ['art/hero-build.mjs', 'art/hero-sources.json', 'package-lock.json']) hash.update(readFileSync(file))
  const stamp = 'art/out/hero-classic-key'
  const key = hash.digest('hex')
  if (existsSync(classic) && existsSync(stamp) && readFileSync(stamp, 'utf8') === key) {
    console.log('Unchanged: classic lancer')
    return
  }
  writeFileSync('art/out/hero-timing.json', animation)
  run(blender, ['-b', '-t', '8', '--factory-startup', '--python-exit-code', '1', '-P', 'art/blender/hero.py',
    '--', '--classic'])
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder})
  await MeshoptEncoder.ready
  const doc = await io.read('art/out/hero.glb')
  const materials = doc.getRoot().listMaterials()
  materials.find(m => m.getName() === 'Flyaway silver').setAlphaMode('MASK').setAlphaCutoff(.39)
  materials.find(m => m.getName() === 'Honed edges').setBaseColorFactor([.975,.99,1,1])
  for (const material of materials) material.setDoubleSided(true)
  await doc.transform(dedup(), resample({tolerance:.00004}), textureCompress({encoder:sharp,targetFormat:'webp',quality:92}),
    meshopt({encoder:MeshoptEncoder,level:'medium',quantizePosition:16,quantizeTexcoord:16,cleanup:false}))
  await io.write(classic+'.building.glb', doc)
  renameSync(classic+'.building.glb', classic)
  writeFileSync(stamp, key)
}

export async function buildLegacyHero({blender, run, version, timing, preview = false}) {
  mkdirSync(work, {recursive:true})
  mkdirSync('art/previews/g3b', {recursive:true})
  const inputs = readdirSync('art/blender').filter(name => /^(hero_|trellis_hero).*\.py$/.test(name))
    .map(name => `art/blender/${name}`)
  const selection = 'art/trellis/hero/selection.json'
  if (existsSync(selection)) inputs.push(selection)
  const {moves, player, props, skills} = timing
  const animation = JSON.stringify({moves, player, props, skills})
  await buildClassic({blender, run, version, animation})
  const hash = createHash('sha256').update(version).update(animation)
  for (const path of [...inputs, 'art/hero-build.mjs', 'package-lock.json']) hash.update(readFileSync(path))
  for (const name of readdirSync(raw).filter(name => /^t1b-.*\.glb$/.test(name))) {
    const meta = statSync(`${raw}/${name}`)
    hash.update(`${name}:${meta.size}:${meta.mtimeMs}`)
  }
  const key = hash.digest('hex')
  const stamp = `${work}/build-key`
  const studioStamp = `${work}/studio-key`
  const studio = ['front', 'side', 'back', 'three-quarter', 'neck', 'waist', 'shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle']
  const hasStudio = existsSync(studioStamp) && readFileSync(studioStamp,'utf8') === key &&
    studio.every(n => existsSync(`${work}/studio/${n}.png`))
  if (!existsSync(stamp) || readFileSync(stamp,'utf8') !== key || !existsSync(destination) ||
      !existsSync(`${work}/hero-assembly.blend`) || !existsSync(`${work}/blade-travel.json`) || (preview && !hasStudio)) {
    writeFileSync(`${work}/timing.json`, animation)
    run(blender, ['-b', '-t', '8', '--factory-startup', '--python-exit-code', '1', '-P', 'art/blender/trellis_hero.py',
      '--', ...(preview ? ['--studio'] : [])])
    const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder})
    await MeshoptEncoder.ready
    const doc = await io.read(`${work}/hero.glb`)
    const root = doc.getRoot()
    const blade = root.listMaterials().find(material => material.getName() === 'Honed edges')
    if (!blade) throw Error('Missing independent spear blade material')
    // The blade's material name is the runtime address for the Fury glow.
    await doc.transform(dedup({keepUniqueNames:true}), resample({tolerance:.00004}), textureCompress({encoder:sharp,targetFormat:'webp',quality:81}),
      meshopt({encoder:MeshoptEncoder,level:'medium',quantizePosition:16,quantizeTexcoord:16,cleanup:false}))
    const meshes = root.listMeshes()
    const primitives = meshes.flatMap(mesh => mesh.listPrimitives())
    const triangles = primitives.reduce((n,p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0)
    const textures = root.listTextures()
    const maps = Object.fromEntries(textures.map((t, i) => [`${i + 1} ${t.getName()}`, t.getImage().length]))
    const textureBytes = textures.reduce((size, tex) => size + tex.getImage().length, 0)
    const report = {triangles, maps, textureBytes, drawPrimitives:primitives.length,
      bones:root.listSkins()[0].listJoints().length, clips:root.listAnimations().map(a => a.getName())}
    console.log(report)
    if (triangles > 15000 || textures.length !== 3 || textures.some(t => t.getSize().some(n => n !== 2048)) || primitives.length > 3)
      throw Error('T1B triangles, atlas or draw-call budget exceeded')
    const classicGltf = glbJson(classic)
    const classicTextureBytes = classicGltf.images.reduce((sum, im) => sum + classicGltf.bufferViews[im.bufferView].byteLength, 0)
    if (textureBytes > classicTextureBytes * 1.15) throw Error(`T1B texture budget exceeded vs ${classicTextureBytes} classic bytes`)
    await io.write(`${work}/hero-packed.glb`, doc)
    const ticks = clipTicks(glbJson(`${work}/hero-packed.glb`))
    const classicTicks = clipTicks(classicGltf)
    if (Object.keys(ticks).length !== Object.keys(classicTicks).length || Object.keys(classicTicks).some(n => ticks[n] !== classicTicks[n]))
      throw Error('Combat animation ticks changed')
    const artifact = `${destination}.building`
    copyFileSync(`${work}/hero-packed.glb`, artifact)
    renameSync(artifact, destination)
    const output = JSON.stringify({...report, ticks, classicTextureBytes}, null, 2) + '\n'
    writeFileSync(`${work}/model.json`, output)
    writeFileSync('art/previews/g3b/model.json', output)
    writeFileSync(stamp, key)
    if (preview) writeFileSync(studioStamp, key)
  } else {
    console.log('Unchanged: medium lancer')
  }
  copyFileSync(`${work}/blade-travel.json`, 'art/previews/g3b/blade-travel.json')
}
