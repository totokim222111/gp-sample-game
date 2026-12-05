import RAPIER from '@dimforge/rapier3d-compat'
import * as T from 'three'
import type { GameEvent } from '../core/events'
import { Random } from '../core/math'
import { tuning } from '../data/tuning'
import { uploadUsed } from '../render/buffers'
import type { FortressAssets } from '../render/fortress'
import type { CrowdSkin } from '../render/enemies'
import type { FractureSkin } from '../world/objects'
import type { Quality } from '../render/quality'
import type { DestructionAssets, ShardMesh } from '../render/destruction-assets'
import { destructionBudget } from '../render/destruction-fx'
type Burst = Extract<GameEvent, { kind: 'burst' }>
type Contact = (x: number, z: number, major: boolean) => void
const capacity = 144
const columnMotion = [
  { spread:-.85, lift:-1.4, spin:2.6 },
  { spread:.32, lift:-.65, spin:5.6 },
  { spread:-.29, lift:1.1, spin:3.2 },
  { spread:.66, lift:.35, spin:6.7 },
]
interface BodySlot {
  body: RAPIER.RigidBody
  collider: RAPIER.Collider
  shape?: ShardMesh
}
interface Piece {
  slot: BodySlot
  surface: 'wood' | 'stone'
  corpse: boolean
  actor: Burst['actor']
  seed: number
  yaw: number
  groundAge: number
  life: number
  color: number
  scale: T.Vector3
  mesh?: ShardMesh
  instances?: number[]
  contact?: (x: number, z: number) => void
  hideAt?: number
  asleep?: boolean
  drawnAt?: number
}
const bodyParts = [
  [0, 0.08, 0, 0.88, 0.39, 0.98],
  [0, 0.38, 0, 0.64, 0.25, 0.78],
  [-0.54, 0.06, 0, 0.26, 0.36, 0.59],
  [0.54, 0.05, 0.07, 0.26, 0.36, 0.59],
  [-0.23, -0.29, 0, 0.34, 0.42, 0.66],
  [0.23, -0.29, 0, 0.34, 0.42, 0.66],
]
export class Debris {
  private world: RAPIER.World
  private floor: RAPIER.Collider
  private rng = new Random(241)
  private live: Piece[] = []
  private idle: BodySlot[] = []
  private shadowDirty = false
  private propsLive = 0
  private stepId = 0
  get propCount() { return this.propsLive }
  private mesh: T.InstancedMesh
  private dummy = new T.Object3D()
  private color = new T.Color()
  private limb = new T.Object3D()
  private shards: Partial<Record<'wood' | 'stone', T.InstancedMesh>> = {}
  static async create(scene: T.Scene, assets: () => FortressAssets | undefined) {
    await RAPIER.init()
    return new Debris(scene,assets)
  }
  private constructor(private scene: T.Scene, private assets: () => FortressAssets | undefined) {
    this.world = new RAPIER.World({ x: 0, y: -15, z: 0 })
    this.world.timestep = 1 / 60
    this.floor=this.world.createCollider(RAPIER.ColliderDesc.cuboid(48, 0.2, 48).setTranslation(0, -0.2, 0))
    this.mesh = new T.InstancedMesh(
      new T.BoxGeometry(),
      new T.MeshStandardMaterial({ flatShading: true }),
      capacity * bodyParts.length,
    )
    this.mesh.frustumCulled = false
    this.mesh.count = 0
    this.mesh.visible = false
    scene.add(this.mesh)
  }
  private hull(shape: ShardMesh) {
    const h = shape.half
    return RAPIER.ColliderDesc.convexHull(shape.hull) ?? RAPIER.ColliderDesc.cuboid(h.x,h.y,h.z)
  }
  prepare(art?: DestructionAssets) {
    if (art) for (const shape of art.allShards()) this.allocate(shape)
    // Two pillars can fall together. Keep their duplicate hulls ready as well.
    for (const shape of art?.shards('pillar') ?? []) this.allocate(shape)
    while (this.idle.length < capacity) this.allocate()
    const sample = this.idle.find(slot=>slot.shape?.large) ?? this.idle.at(-1)!
    sample.body.setTranslation({x:0,y:.08,z:0},true)
    sample.body.setEnabled(true)
    this.world.step()
    sample.body.setEnabled(false)
  }
  private allocate(shape?: ShardMesh) {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setEnabled(false))
    const collider = this.world.createCollider(shape ? this.hull(shape) : RAPIER.ColliderDesc.cuboid(.1,.1,.1),body)
    this.idle.push({body,collider,shape})
  }
  private acquire(shape?: ShardMesh, box?: T.Vector3) {
    const match = this.idle.findIndex(slot=>slot.shape===shape)
    const index = match < 0 ? this.idle.findIndex(slot=>!slot.shape) : match
    const last = this.idle.pop()!
    const slot = index >= 0 && index < this.idle.length ? this.idle[index] : last
    if (slot !== last) this.idle[index] = last
    if (box) slot.collider.setShape(new RAPIER.Cuboid(box.x*.5,box.y*.5,box.z*.5))
    else if (shape && slot.shape!==shape) slot.collider.setShape(this.hull(shape).shape)
    slot.shape = shape
    slot.body.setEnabled(true)
    slot.body.setRotation({x:0,y:0,z:0,w:1},true)
    return slot
  }
  private remove(i: number) {
    const o = this.live[i]
    o.slot.body.setEnabled(false)
    this.idle.push(o.slot)
    if (!o.corpse) this.propsLive--
    o.mesh?.primitives.forEach(({batch},k) => {
      batch.deleteInstance(o.instances![k])
      if (!batch.instanceCount) batch.removeFromParent()
    })
    this.shadowDirty ||= Boolean(o.mesh?.large)
    this.live.splice(i,1)
  }
  private reserve(corpse: boolean, quality: Quality) {
    if (!corpse) this.limit(quality,1)
    if (this.live.length>=capacity) this.remove(0)
  }
  private limit(quality: Quality, reserve = 0) {
    const cap = destructionBudget(quality).bodies
    while (this.propsLive+reserve>cap) this.remove(this.live.findIndex(o=>!o.corpse))
  }
  fracture(art: DestructionAssets, e: Burst, kind: FractureSkin, quality: Quality, contact?: Contact, thrown = false) {
    const shapes = art.shards(kind)
    const column = kind === 'pillar', count = column ? shapes.length : Math.min(shapes.length,destructionBudget(quality).pieces)
    const r = () => this.rng.next()
    const begin = Math.floor(r()*shapes.length)
    for (let i=0;i<count;i++) {
      const shape = shapes[column ? i : (begin+i)%shapes.length]
      const fall = column ? columnMotion[i] : undefined
      this.reserve(false,quality)
      const origin = shape.origin
      const a = e.yaw+(fall ? fall.spread+(r()-.5)*.24 : (r()-.5)*2.4)
      const speed = column ? 1.5+i*1.37+r()*.65 : 1.75+r()*3.25
      const y = thrown ? .85+origin.y*.24 : origin.y+(column ? i*.07 : .18)
      const slot = this.acquire(shape)
      const {body,collider} = slot
      const spin = fall?.spin ?? 6
      body.setTranslation({x:e.pos.x+origin.x,y,z:e.pos.z+origin.z},true)
      body.setLinvel({x:Math.sin(a)*speed,y:fall ? fall.lift+r()*.7 : 2.4+r()*3,z:Math.cos(a)*speed},true)
      body.setAngvel({x:Math.cos(a)*spin,y:(r()-.5)*(column ? 7 : 4),z:-Math.sin(a)*spin},true)
      body.setLinearDamping(.23)
      body.setAngularDamping(column ? .52 : .64)
      body.setSoftCcdPrediction(column ? .3 : 0)
      collider.setFriction(column ? .67 : .76)
      collider.setRestitution(column ? .37 : .24)
      collider.setCollisionGroups(column && !thrown ? 0x00080009 : 0x00020001)
      const instances = shape.primitives.map(primitive => art.addShard(primitive))
      this.live.push({
        slot, surface:e.material==='wood'?'wood':'stone', corpse:false, seed:0, actor:undefined, yaw:e.yaw,
        groundAge:-1, life:column ? 330+i*14 : 145+Math.floor(r()*105), color:0, scale:new T.Vector3(1,1,1),
        mesh:shape, instances, contact:contact && ((x,z)=>contact(x,z,i===count-1)),
      })
      this.propsLive++
    }
  }
  burst(e: Burst, id=0, yaw=e.yaw, quality: Quality='medium') {
    const body = e.material === 'body',
      column = e.material === 'column',
      count = body ? 1 : Math.min(column ? 9 : 7,destructionBudget(quality).pieces)
    for (let i = 0; i < count; i++) {
      this.reserve(body,quality)
      const r = () => this.rng.next(),
        scale = body
          ? new T.Vector3(0.48, 1.4, 0.4).multiplyScalar(
              e.actor === 'boss' ? 2.8 : e.actor === 'armored' ? 1.5 : 1,
            )
          : column
            ? new T.Vector3(0.65 + r() * 0.4, 0.65 + r() * 0.6, 0.7)
            : new T.Vector3(0.13 + r() * 0.3, 0.1 + r() * 0.16, 0.13 + r() * 0.26)
      const a = body ? e.yaw : e.yaw + (r() - 0.5) * 3.7,
        v = body ? tuning.feel.launch * 30 : 2 + r() * 3
      const slot = this.acquire(undefined,scale), {body:rb,collider} = slot
      rb.setTranslation({x:e.pos.x+(body?0:(r()-.5)*.4),
        y:column?1+i*.43:body?scale.y*.53:.75,z:e.pos.z+(body?0:(r()-.5)*.4)},true)
      rb.setLinvel({x:Math.sin(a)*v,y:body?tuning.feel.lift*24:2+r()*3,z:Math.cos(a)*v},true)
      rb.setAngvel({x:r()*7,y:r()*4,z:r()*6},true)
      rb.setLinearDamping(0)
      rb.setAngularDamping(0)
      rb.setSoftCcdPrediction(0)
      collider.setFriction(.5)
      collider.setRestitution(.24)
      collider.setCollisionGroups(0x00040005)
      this.live.push({
        slot,
        surface: e.material === 'wood' ? 'wood' : 'stone',
        corpse: body,
        actor:e.actor,seed:id,yaw,groundAge:-1,
        life: body ? 60 : 140,
        color: body
          ? e.actor === 'armored' || e.actor === 'boss'
            ? 0x45514b
            : e.actor === 'thrower'
              ? 0x98753d
              : 0x736958
          : e.material === 'wood'
            ? 0x725139
            : 0x797e76,
        scale,
      })
      if (!body) this.propsLive++
    }
  }
  step(quality: Quality) {
    if (!this.live.length) return
    this.limit(quality)
    this.world.step()
    this.stepId++
    for (let i = this.live.length - 1; i >= 0; i--) {
      const item=this.live[i]
      if(item.corpse) {
        if(item.groundAge>=0)item.groundAge++
        else if(item.life<54)this.world.contactPair(item.slot.collider,this.floor,manifold=>{
          if(manifold.numSolverContacts()>0)item.groundAge=0
        })
      }
      if (item.contact) this.world.contactPair(item.slot.collider,this.floor,manifold=>{
        if (manifold.numSolverContacts()===0 || !item.contact) return
        const pos = item.slot.body.translation()
        item.contact(pos.x,pos.z)
        item.contact = undefined
      })
      if (--item.life <= 0) this.remove(i)
    }
  }
  private drawPiece(o: Piece) {
    if (o.drawnAt === this.stepId) return
    o.drawnAt = this.stepId
    const mesh = o.mesh!
    const sink = Math.max(0,1-o.life/44)
    const body = o.slot.body
    const asleep = body.isSleeping()
    if (o.hideAt === sink && o.asleep && asleep) return
    o.asleep = asleep
    o.hideAt = sink
    const p = body.translation(), q = body.rotation()
    this.dummy.position.set(p.x,p.y-sink*(mesh.half.y+.24),p.z)
    this.dummy.quaternion.set(q.x,q.y,q.z,q.w)
    this.dummy.scale.setScalar(1-sink*.64)
    this.dummy.updateMatrix()
    mesh.primitives.forEach(({batch},i) => {
      batch.setMatrixAt(o.instances![i],this.dummy.matrix)
    })
    this.shadowDirty ||= mesh.large
  }
  draw(crowd?:CrowdSkin,camera?:T.Camera) {
    if (!this.live.length && !this.mesh.count && !this.shards.wood?.count && !this.shards.stone?.count) {
      const dirty = this.shadowDirty
      this.shadowDirty = false
      return dirty
    }
    let index = 0
    const counts = { wood: 0, stone: 0 }
    const assets = this.assets()
    this.live.forEach((o) => {
      if (o.mesh) {
        this.drawPiece(o)
        return
      }
      const p = o.slot.body.translation(),
        q = o.slot.body.rotation()
      this.dummy.position.set(p.x, p.y, p.z)
      this.dummy.quaternion.set(q.x, q.y, q.z, q.w)
      this.dummy.scale.copy(o.scale).multiplyScalar(Math.min(1, o.life / 12))
      this.dummy.updateMatrix()
      if (o.corpse) {
        if(camera && o.actor && crowd?.corpse(o.actor,o.seed,p,q,o.yaw,60-o.life,o.groundAge,Math.min(1,o.life/12),camera))return
        for (const [x, y, z, w, h, d] of bodyParts) {
          this.limb.position.set(x, y, z)
          this.limb.scale.set(w, h, d)
          this.limb.updateMatrix()
          this.limb.matrix.premultiply(this.dummy.matrix)
          this.mesh.setMatrixAt(index, this.limb.matrix)
          this.mesh.setColorAt(index++, this.color.setHex(o.color))
        }
      } else if (assets) {
        let mesh = this.shards[o.surface]
        if (!mesh) {
          mesh = this.shards[o.surface] = new T.InstancedMesh(this.mesh.geometry,assets.debris(o.surface),capacity)
          mesh.count = 0
          mesh.frustumCulled = false
          this.scene.add(mesh)
        }
        mesh.setMatrixAt(counts[o.surface]++, this.dummy.matrix)
      } else {
        this.mesh.setMatrixAt(index, this.dummy.matrix)
        this.mesh.setColorAt(index++, this.color.setHex(o.color))
      }
    })
    for (const kind of ['wood','stone'] as const) {
      const mesh = this.shards[kind]
      if (mesh) { mesh.count = counts[kind]; mesh.visible = mesh.count > 0; uploadUsed(mesh.instanceMatrix,mesh.count) }
    }
    this.mesh.count = index
    this.mesh.visible = index > 0
    uploadUsed(this.mesh.instanceMatrix, index)
    if (this.mesh.instanceColor) uploadUsed(this.mesh.instanceColor, index)
    const dirty = this.shadowDirty
    this.shadowDirty = false
    return dirty
  }
  clear() {
    this.rng.seed = 241
    while (this.live.length) this.remove(this.live.length-1)
    const dirty = this.draw()
    this.shadowDirty = dirty
  }
}
