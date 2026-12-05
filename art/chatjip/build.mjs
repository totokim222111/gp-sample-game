import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createServer } from 'vite'
import { NodeIO, PropertyType } from '@gltf-transform/core'
import { ALL_EXTENSIONS, KHRTextureBasisu } from '@gltf-transform/extensions'
import { dedup, meshopt, prune, resample } from '@gltf-transform/functions'
import { MeshoptEncoder } from 'meshoptimizer'
import sharp from 'sharp'
import { buildLegacyHero, standaloneBlender } from '../hero-build.mjs'
import { pathToFileURL } from 'node:url'

const jacketWork = 'art/out/h2'
const legacy = 'public/assets/hero-lancer.glb'
const output = 'public/assets/hero.glb'
const rawLegacy = 'art/out/t1b/hero.glb'
const source = process.env.CHATJIP_SOURCE ?? '../ai_sheet_3d_fable'
const python = process.env.PYTHON_BIN ?? 'python'

export async function buildChatjip({blender, run, version, timing, rebuildLancer=false, only}) {
  if (only && only !== 'jacket' && only !== 'light') throw Error('Unknown outfit: '+only)
  const animation = JSON.stringify(timing)
  const legacyTiming = 'art/out/t1b/timing.json'
  if (!existsSync(legacy) && existsSync(rawLegacy) && existsSync(legacyTiming) &&
      readFileSync(legacyTiming,'utf8')===animation && existsSync(output) && !readFileSync(output).includes('Chatjip outfit')) {
    copyFileSync(output,legacy)
  }
  if (only === 'light' && (!existsSync(output) || !existsSync(legacy) || !existsSync(rawLegacy)))
    throw Error('Build the jacket and its legacy gear source before building the light outfit')
  if (only !== 'light' && (rebuildLancer || !existsSync(legacy) || !existsSync(rawLegacy) || !existsSync(legacyTiming) ||
      readFileSync(legacyTiming,'utf8')!==animation))
    await buildLegacyHero({blender,run,version,timing})
  const inputs = ['common.py','simplify.py','atlas.py','motions.py','assemble.py','build.mjs','check_content.py','copy_motions.py']
    .map(name=>`art/chatjip/${name}`)
  const stamp = createHash('sha256').update(animation).update(version)
  for (const name of [...inputs,'art/blender/chatjip_touch.py','package-lock.json',
    source+'/dist/chatjip/manifest.json',source+'/tools/export/retarget_motion.py']) stamp.update(readFileSync(name))
  for (const name of [source+'/dist/chatjip/chatjip_pbr.glb',rawLegacy]) {
    const info = statSync(name)
    stamp.update(`${name}:${info.size}:${info.mtimeMs}`)
  }
  for (const outfit of only ? [only] : ['jacket','light']) {
    const light = outfit === 'light'
    const work = light ? 'art/out/outfit' : jacketWork
    const evidence = light ? 'art/previews/outfit' : 'art/previews/h2'
    const destination = light ? 'public/assets/hero-light.glb' : output
    const packed = work+'/chatjip-packed.glb'
    const shipping = light ? work+'/hero-light.glb' : packed
    const marker = work+'/build-key'
    const outfitStamp = stamp.copy().update(outfit)
    if (light) outfitStamp.update(readFileSync(output))
    const key = outfitStamp.digest('hex')
    const env = {CHATJIP_WORK:resolve(work)}
    const check = path=>run(python,['art/chatjip/check_content.py',path,'--outfit',outfit,'--legacy',legacy,
      '--report',light ? work+'/content-check.txt' : evidence+'/content-check.txt'])
    mkdirSync(work,{recursive:true})
    mkdirSync(evidence,{recursive:true})
    if (existsSync(marker) && existsSync(destination) && readFileSync(marker,'utf8')===key) {
      check(destination)
      continue
    }
    writeFileSync(work+'/timing.json',animation)
    run(blender,['-b','-t','8','--factory-startup','--python-exit-code','1','-P','art/chatjip/simplify.py','--',outfit],env)
    run(python,['art/chatjip/assemble.py',rawLegacy,outfit],env)
    await packChatjip(run,work)
    if (light) run(python,['art/chatjip/copy_motions.py',output,packed,shipping],env)
    check(shipping)
    copyFileSync(shipping,destination+'.building')
    renameSync(destination+'.building',destination)
    writeFileSync(marker,key)
  }
}

async function packChatjip(run,work) {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder})
  await MeshoptEncoder.ready
  const doc = await io.read(work+'/chatjip-raw.glb')
  const spearKeys = doc.getRoot().listAnimations().flatMap(clip=>clip.listChannels()
    .filter(channel=>channel.getTargetNode().getName()==='spear')
    .map(channel=>{
      const sampler=channel.getSampler()
      return {sampler,input:sampler.getInput().clone(),output:sampler.getOutput().clone()}
    }))
  await doc.transform(resample({tolerance:.0012,cleanup:false}))
  // Keep the original 60 Hz tip trajectory for combat trails and impact poses.
  for(const {sampler,input,output} of spearKeys) sampler.setInput(input).setOutput(output)
  await doc.transform(dedup({keepUniqueNames:true}),prune({propertyTypes:[PropertyType.ACCESSOR]}),
    meshopt({encoder:MeshoptEncoder,level:'high',quantizePosition:14,quantizeTexcoord:13,
      quantizeNormal:10,cleanup:false}))
  const basisDir = resolve('node_modules/@gpu-tex-enc/basis')
  const bins = JSON.parse(readFileSync(basisDir+'/package.json')).bin
  const basis = resolve(basisDir,bins['basisu-'+process.platform+'-'+process.arch])
  doc.createExtension(KHRTextureBasisu).setRequired(true)
  for(const tex of doc.getRoot().listTextures()){
    const name = tex.getName()
    const color = name.endsWith('-color')
    const alpha = name==='chatjip-color'
    const normal = name.endsWith('-normal')
    const size = name.startsWith('spear') ? (normal ? 256 : 512) : color ? 2048 : 1024
    const png = work+'/'+name+'-pack.png', ktx = work+'/'+name+'.ktx2'
    const options=['-ktx2','-mipmap','-no_multithreading',
      ...(alpha?[]:['-no_alpha']), ...(color?[]:['-linear','-mip_linear']),
      ...(normal?['-uastc','-uastc_level','1','-uastc_rdo_l','1.6']:['-q',color?'196':'180','-comp_level','2'])]
    const key=createHash('sha256').update(tex.getImage()).update(JSON.stringify([options,size,statSync(basis).mtimeMs])).digest('hex')
    if (!existsSync(ktx) || !existsSync(ktx+'.key') || readFileSync(ktx+'.key','utf8')!==key) {
      const pipeline=sharp(tex.getImage()).resize(size,size)
      await (alpha?pipeline:pipeline.removeAlpha()).png().toFile(png)
      run(basis,['-file',png,...options,'-output_file',ktx])
      writeFileSync(ktx+'.key',key)
    }
    tex.setImage(readFileSync(ktx)).setMimeType('image/ktx2')
  }
  await io.write(work+'/chatjip-packed.glb',doc)
}

async function main() {
  const server = await createServer({server:{middlewareMode:true,hmr:false,watch:null},logLevel:'error'})
  try {
    const toolchain = standaloneBlender()
    const outfitIndex = process.argv.indexOf('--outfit')
    const only = outfitIndex < 0 ? undefined : process.argv[outfitIndex+1]
    if (outfitIndex >= 0 && !only) throw Error('Expected --outfit jacket or --outfit light')
    if(process.argv.includes('--pack-only')) {
      await packChatjip(toolchain.run,only === 'light' ? 'art/out/outfit' : jacketWork)
      return
    }
    const {tuning} = await server.ssrLoadModule('/src/data/tuning.ts')
    const {skillRules} = await server.ssrLoadModule('/src/data/skills.ts')
    await buildChatjip({...toolchain,only,
      timing:{moves:tuning.moves,player:tuning.player,props:tuning.props,skills:skillRules}})
  } finally {
    await server.close()
  }
}

if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) await main()
