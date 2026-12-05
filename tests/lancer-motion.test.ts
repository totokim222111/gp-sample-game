import { readFileSync } from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder } from 'meshoptimizer'
import * as T from 'three'
import { expect, it } from 'vitest'
import { tuning } from '../src/data/tuning'
import { skillRules } from '../src/data/skills'
import { normalizeHeroRotationKeys, requiredLancerClips } from '../src/render/lancer-skin'

type Sample = { tick: number; tips: number[][] }
type ContactTrack = { poses: Sample[]; ratio: number; minimumRatio: number }

const openRig = async (path:string) => {
  await MeshoptDecoder.ready
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder': MeshoptDecoder})
  const asset = (await io.read(path)).getRoot()
  const nodes = new Map(asset.listNodes().map(node => {
    const object = new T.Object3D()
    object.name = node.getName()
    object.position.fromArray(node.getTranslation())
    object.quaternion.fromArray(node.getRotation())
    object.scale.fromArray(node.getScale())
    return [node,object] as const
  }))
  const root = new T.Group()
  for (const [node,object] of nodes) {
    const parent = node.getParentNode()
    ;(parent ? nodes.get(parent)! : root).add(object)
  }
  const landmarks = ['tipFront','tipBack'].map(n=>root.getObjectByName(n)!)
  const mixer = new T.AnimationMixer(root)
  const play=(name:string)=>{
    const animation = asset.listAnimations().find(a=>a.getName()===name)!
    const keys = animation.listChannels().map(channel=>{
      const node = nodes.get(channel.getTargetNode()!)!
      const sampler = channel.getSampler()!
      const times = sampler.getInput()!.getArray()!
      const value = sampler.getOutput()!
      // getElement also expands normalized integer accessors emitted by meshopt.
      const values = Array.from({length:value.getCount()},(_,i)=>value.getElement(i,[])).flat()
      switch (channel.getTargetPath()) {
        case 'rotation': {
          if(path==='public/assets/hero.glb') normalizeHeroRotationKeys(values)
          return new T.QuaternionKeyframeTrack(node.uuid+'.quaternion',times,values)
        }
        case 'translation': return new T.VectorKeyframeTrack(node.uuid+'.position',times,values)
        case 'scale': return new T.VectorKeyframeTrack(node.uuid+'.scale',times,values)
        default: throw Error('Unexpected lancer animation channel')
      }
    })
    const clip = new T.AnimationClip(name,-1,keys)
    const action = mixer.clipAction(clip).setLoop(T.LoopOnce,1)
    action.clampWhenFinished=true
    action.play()
    return {sample:(tick:number)=>mixer.setTime(tick/60), dispose:()=>{action.stop();mixer.uncacheClip(clip)}}
  }
  return {landmarks,play}
}

it('압축 GLB의 양날 끝이 Blender에서 검수한 모든 판정 틱을 재현한다', async () => {
  const tracks: Record<string, ContactTrack> = JSON.parse(readFileSync('art/previews/g3b/blade-travel.json','utf8'))
  const {landmarks,play}=await openRig('public/assets/hero-lancer.glb')
  const position = new T.Vector3()
  for (const [name,track] of Object.entries(tracks)) {
    const {sample,dispose}=play(name)
    let largestError=0
    for(const {tick,tips} of track.poses) {
      sample(tick)
      landmarks.forEach((bone,i)=>{
        const [x,forward,height]=tips[i]
        bone.getWorldPosition(position)
        largestError=Math.max(largestError,Math.hypot(position.x-x,position.y-height,position.z-forward))
      })
    }
    expect(largestError,name+' exported tips (m)').toBeLessThan(.003)
    expect(track.ratio,name+' travel').toBeGreaterThanOrEqual(track.minimumRatio)
    dispose()
  }
})

it('지피짱의 두 창끝은 원본 공격 방향과 창 길이를 유지한다', async () => {
  const tracks: Record<string, ContactTrack> = JSON.parse(readFileSync('art/previews/g3b/blade-travel.json','utf8'))
  const {landmarks,play}=await openRig('public/assets/hero.glb')
  const front=new T.Vector3(), back=new T.Vector3(), original=new T.Vector3()
  for (const [name,{poses}] of Object.entries(tracks)) {
    const {sample,dispose}=play(name)
    for (const {tick,tips:[a,b]} of poses) {
      sample(tick)
      landmarks[0].getWorldPosition(front)
      landmarks[1].getWorldPosition(back)
      const axis=front.sub(back)
      expect(axis.length(),name+' spear length').toBeCloseTo(2.6,4)
      original.set(a[0]-b[0],a[2]-b[2],a[1]-b[1]).normalize()
      expect(axis.normalize().distanceTo(original),name+' spear axis').toBeLessThan(.006)
    }
    dispose()
  }
})

it('지피짱 GLB의 모든 전투 클립은 튜닝과 같은 틱에 끝난다', async () => {
  // Read glTF accessor bounds directly, including the meshopt export path.
  const file = readFileSync('public/assets/hero.glb')
  const model = JSON.parse(file.toString('utf8',20,20+file.readUInt32LE(12))) as {
    animations:{name:string; samplers:{input:number}[]}[]
    accessors:{min:number[];max:number[]}[]
  }
  const {player,props,moves} = tuning
  const expected: Record<string, number> = {
    idle:96, walk:22, dash:16, exhaust:29, carry:32, carryIdle:80, roll:player.rollTicks,
    flinch:player.flinch, down:Math.trunc(player.down*.6), getUp:Math.trunc(player.down*.4),
    airborne:36, death:48, lift:props.liftTicks, drink:props.drinkTicks, blood:28,
    awaken:skillRules.awakenImmune, recover:player.exhaustRecovery,
  }
  for (const [name,move] of Object.entries(moves))
    expected[name]=Math.trunc(move.wind+(move.interval||move.active+move.recovery))
  expected.heavy4+=moves.heavy4.interval
  expected.heavy2_2=expected.heavy2_3=expected.heavy2
  expect(Object.keys(expected).sort()).toEqual([...requiredLancerClips].sort())
  expect(model.animations.map(clip=>clip.name).sort()).toEqual(Object.keys(expected).sort())
  for (const clip of model.animations) {
    const starts=clip.samplers.map(({input})=>model.accessors[input].min[0])
    const ends=clip.samplers.map(({input})=>model.accessors[input].max[0])
    expect(Math.min(...starts),clip.name+' first tick').toBe(0)
    // Compare against the exact Float32 representation of the final tick.
    expect(Math.max(...ends),clip.name+' last tick').toBe(Math.fround(expected[clip.name]/60))
  }
})

