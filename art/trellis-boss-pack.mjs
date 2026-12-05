import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, meshopt, textureCompress } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'
import sharp from 'sharp'

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready])
export const bossIO = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder })

export async function packBoss(doc, baseline, secondary = () => false) {
  const root = doc.getRoot()
  const nodes = new Map(root.listNodes().map(n => [n.getName(), n]))
  const classicJoints = new Set(baseline.listSkins()[0].listJoints())
  for (const original of classicJoints) {
    const node = nodes.get(original.getName())
    if (!node || node.getParentNode()?.getName() !== original.getParentNode()?.getName())
      throw Error('Skeleton hierarchy changed at ' + original.getName())
    const oldMatrix = original.getMatrix(), newMatrix = node.getMatrix()
    if (oldMatrix.some((value, i) => Math.abs(value - newMatrix[i]) > .00012))
      throw Error('Skeleton rest transform changed at ' + original.getName())
    node.setTranslation(original.getTranslation()).setRotation(original.getRotation()).setScale(original.getScale())
  }

  // Retain newly authored secondary motion and copy the shipped samples for the original rig.
  const accessors = new Map()
  function transfer(source) {
    if (!accessors.has(source)) {
      accessors.set(source, doc.createAccessor(source.getName(), root.listBuffers()[0])
        .setType(source.getType()).setArray(source.getArray().slice()))
    }
    return accessors.get(source)
  }
  const clips = new Map(root.listAnimations().map(clip => [clip.getName(), clip]))
  for (const original of baseline.listAnimations()) {
    const clip = clips.get(original.getName())
    if (!clip) throw Error('Missing animation for ' + original.getName())
    for (const channel of clip.listChannels()) {
      if (!secondary(channel.getTargetNode()?.getName())) {
        const sampler = channel.getSampler()
        channel.dispose()
        if (!clip.listChannels().some(c => c.getSampler() === sampler)) sampler.dispose()
      }
    }
    const samplers = new Map()
    for (const channel of original.listChannels()) {
      const sampler = channel.getSampler()
      if (!samplers.has(sampler)) {
        const exact = doc.createAnimationSampler().setInterpolation(sampler.getInterpolation())
          .setInput(transfer(sampler.getInput())).setOutput(transfer(sampler.getOutput()))
        clip.addSampler(exact)
        samplers.set(sampler, exact)
      }
      clip.addChannel(doc.createAnimationChannel().setSampler(samplers.get(sampler))
        .setTargetPath(channel.getTargetPath()).setTargetNode(nodes.get(channel.getTargetNode().getName())))
    }
  }
  for (const accessor of root.listAccessors()) {
    if (accessor.listParents().every(parent => parent === root)) accessor.dispose()
  }
  for (const material of root.listMaterials()) {
    material.setDoubleSided(true).setOcclusionTexture(material.getMetallicRoughnessTexture())
  }
  await doc.transform(dedup({ keepUniqueNames: true }), textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 86 }),
    meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 16, quantizeTexcoord: 16, cleanup: false }))
}

export function checkBossClips(packed, baseline) {
  const packedClips = new Map(packed.listAnimations().map(clip => [clip.getName(), clip]))
  let identicalChannels = 0
  for (const oldClip of baseline.listAnimations()) {
    const clip = packedClips.get(oldClip.getName())
    const index = new Map(clip.listChannels().map(c => [c.getTargetNode().getName() + '.' + c.getTargetPath(), c]))
    for (const c of oldClip.listChannels()) {
      const name = c.getTargetNode().getName() + '.' + c.getTargetPath()
      const old = c.getSampler(), next = index.get(name)?.getSampler()
      const same = (a, b) => Buffer.from(a.buffer, a.byteOffset, a.byteLength)
        .equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength))
      if (!next || next.getInterpolation() !== old.getInterpolation() ||
          !same(old.getInput().getArray(), next.getInput().getArray()) ||
          !same(old.getOutput().getArray(), next.getOutput().getArray()))
        throw Error(`Clip sample changed: ${oldClip.getName()} / ${name}`)
      identicalChannels++
    }
  }
  return identicalChannels
}

export function metrics(asset) {
  const primitives = asset.listMeshes().flatMap(m => m.listPrimitives())
  const textures = Object.fromEntries(asset.listTextures().map(t => [t.getName(), t.getImage().length]))
  return {
    triangles: primitives.reduce((n, p) => n + p.getIndices().getCount() / 3, 0),
    drawPrimitives: primitives.length,
    bones: asset.listSkins()[0].listJoints().length,
    textures,
    textureBytes: Object.values(textures).reduce((a, b) => a + b, 0),
  }
}

export function checkRigidWeights(packed) {
  for (const p of packed.listMeshes().flatMap(m => m.listPrimitives())) {
    const a = p.getAttribute('WEIGHTS_0')
    const weights = a.getArray()
    const full = a.getNormalized() ? (a.getComponentType() === 5121 ? 255 : 65535) : 1
    for (let i = 0; i < weights.length; i += 4) {
      if (weights[i] !== full || weights[i + 1] || weights[i + 2] || weights[i + 3])
        throw Error('A part vertex is not rigidly weighted')
    }
  }
}
