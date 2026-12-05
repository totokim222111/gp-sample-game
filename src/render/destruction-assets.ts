import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import type { FractureSkin } from '../world/objects'
import type { FortressAssets } from './fortress'
import { inPillar, oxideIron, seasonedFibres } from './pillar-look'

const inventory = {crate:11,barrel:8,jar:10,fence:8,cart:12,rock:8,pillar:4,fragment:4} as const
export const debrisCapacity = 120

interface ShardPrimitive {
  batch: T.BatchedMesh
  geometry: number
}
export interface ShardMesh {
  origin: T.Vector3
  half: T.Vector3
  hull: Float32Array
  large: boolean
  primitives: ShardPrimitive[]
}

interface ShardCollision {
  origin: [number, number, number]
  half: [number, number, number]
  hull: number[]
}

function floatGeometry(mesh: T.Mesh, matrix: T.Matrix4) {
  const g = new T.BufferGeometry()
  for (const name of ['position','normal','uv','color']) {
    const source = mesh.geometry.getAttribute(name)
    if (!source && name === 'color') {
      const count = g.getAttribute('position').count
      g.setAttribute(name, new T.BufferAttribute(new Float32Array(count*3).fill(1),3))
      continue
    }
    const values = new Float32Array(source.count * source.itemSize)
    for (let i = 0; i < source.count; i++)
      for (let k = 0; k < source.itemSize; k++)
        values[i*source.itemSize+k] = source.getComponent(i, k)
    g.setAttribute(name, new T.BufferAttribute(values, source.itemSize))
  }
  g.setIndex(mesh.geometry.getIndex()!.clone())
  g.applyMatrix4(matrix)
  return g
}

function supportPoints(geometries: readonly T.BufferGeometry[]) {
  // A small collision hull captures bevels and the irregular ends cheaply.
  const points = new Set<T.Vector3>(), vertices: T.Vector3[] = []
  for (const g of geometries) {
    const p = g.getAttribute('position')
    for (let i=0;i<p.count;i++) vertices.push(new T.Vector3().fromBufferAttribute(p,i))
  }
  const direction = new T.Vector3()
  for (let x=-1;x<=1;x++) for (let y=-1;y<=1;y++) for (let z=-1;z<=1;z++) {
    direction.set(x,y,z)
    if (!direction.lengthSq()) continue
    let far = vertices[0], max = -Infinity
    for (const v of vertices) {
      const d = direction.dot(v)
      if (d > max) { max = d; far = v }
    }
    points.add(far)
  }
  return new Float32Array([...points].flatMap(v=>v.toArray()))
}

export class DestructionAssets {
  readonly layer = new T.Group()
  private batches: T.BatchedMesh[] = []
  private shapes = new Map<FractureSkin, ShardMesh[]>()
  static async load(scene: T.Scene, props: FortressAssets) {
    const url = import.meta.env.BASE_URL+'assets/'
    const manager = new T.LoadingManager()
    const abort = new AbortController()
    const timer = window.setTimeout(() => { abort.abort(); manager.abort() }, 12000)
    try {
      const binary = fetch(url+'destruction.glb.gz',{signal:abort.signal}).then(async response=>{
        if (!response.ok) throw Error('Destruction model unavailable')
        const bytes = await response.arrayBuffer()
        const magic = new Uint8Array(bytes,0,Math.min(2,bytes.byteLength))
        // Fetch removes HTTP Content-Encoding before exposing the body.
        if (magic[0] !== 0x1f || magic[1] !== 0x8b) return bytes
        return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
      })
      const [art,mask] = await Promise.all([
        binary.then(bytes=>new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder).parseAsync(bytes,url)),
        new T.TextureLoader(manager).loadAsync(url+'destruction.webp'),
      ])
      return new DestructionAssets(scene,props,art.scene,mask)
    } finally { clearTimeout(timer) }
  }
  *allShards() {
    for (const shapes of this.shapes.values()) yield* shapes
  }
  private constructor(scene: T.Scene, props: FortressAssets, private art: T.Group, readonly mask: T.Texture) {
    this.layer.matrixAutoUpdate = false
    for (const n of ['pillar-cracked','pillar-damaged','pillar-stump','carry-pillar-0','carry-pillar-1',
      'potion-0','potion-1','potion-2','potion-3','loot-spear','loot-armor','loot-accessory'])
      this.require(n)
    art.updateMatrixWorld(true)
    art.traverse(o => { o.matrixAutoUpdate = false })
    const colored = new Map<T.MeshStandardMaterial, T.MeshStandardMaterial>()
    art.traverse(o => {
      if (!(o instanceof T.Mesh) || !(o.material instanceof T.MeshStandardMaterial)) return
      const shared = props.material(o.material.name === 'trellis-prop-atlas' && inPillar(o) ? 'pillar-stone' : o.material.name)
      if (shared && !o.material.map && !o.material.normalMap && !o.material.roughnessMap && !o.material.metalnessMap) {
        if (o.material.vertexColors && !shared.vertexColors) {
          if (!colored.has(shared)) {
            const mat = shared.clone()
            mat.vertexColors = true
            colored.set(shared,mat)
          }
          o.material = colored.get(shared)!
        } else o.material = shared
      }
      if (o.material.name === 'iron') oxideIron(o.material)
      if (o.material.name === 't3b-fresh-wood-fibers') seasonedFibres(o.material)
      if (o.material.name === 'clay-cut') {
        o.material.map ??= props.earth
        if (!o.material.normalMap) {
          o.material.normalMap = props.material('clay')?.normalMap ?? null
          o.material.normalScale.setScalar(.30)
        }
      }
      if (o.material.name === 'pillar-core') {
        o.material.map ??= props.material('trim')?.map ?? null
        if (!o.material.normalMap) {
          o.material.normalMap = props.material('trim')?.normalMap ?? null
          o.material.normalScale.setScalar(.41)
        }
      }
      if (o.material.name === 'bottle-glass') {
        o.material.depthWrite = false
        o.material.envMapIntensity = 1.25
      }
    })
    type Queued = { geometry: T.BufferGeometry; material: T.Material; shape: ShardMesh }
    const pending = new Map<string, Queued[]>()
    for (const skin of Object.keys(inventory) as FractureSkin[]) {
      const shapes: ShardMesh[] = []
      for (let i=0;i<inventory[skin];i++) {
        const model = this.require(`shard-${skin === 'fragment' ? 'pillar' : skin}-${i}`)
        const scale = skin === 'fragment' ? .48 : 1
        const collision: ShardCollision | undefined = skin === 'fragment'
          ? model.userData.fragmentCollision : model.userData.collision
        const origin = collision ? new T.Vector3(...collision.origin) : model.position.clone().multiplyScalar(scale)
        // With a legacy collider, keep the new mesh in its assembled position
        // around the existing physics origin. Loose fragments reuse the pillar's local mesh.
        const pivot = collision && skin !== 'fragment' ? origin : model.position
        if (skin === 'fragment') origin.set((i%2-.5)*.57, .38 + (i>>1)*.21, 0)
        const size = new T.Box3()
        const entries: Omit<Queued,'shape'>[] = []
        const center = new T.Matrix4().makeTranslation(-pivot.x,-pivot.y,-pivot.z)
          .premultiply(new T.Matrix4().makeScale(scale,scale,scale))
        model.traverse(o => {
          if (!(o instanceof T.Mesh)) return
          const geometry = floatGeometry(o, center.clone().multiply(o.matrixWorld))
          if (!collision) {
            geometry.computeBoundingBox()
            size.union(geometry.boundingBox!)
          }
          entries.push({geometry,material:o.material})
        })
        if (!entries.length) throw Error('Missing geometry for '+model.name)
        const half = collision ? new T.Vector3(...collision.half) : size.getSize(new T.Vector3()).multiplyScalar(.5)
        const large = skin === 'pillar' || (skin === 'fragment' && i === 3) ||
          (skin === 'rock' && i === 0) || (skin === 'cart' && i === 0)
        const hull = collision ? new Float32Array(collision.hull) : supportPoints(entries.map(e=>e.geometry))
        const shape: ShardMesh = {origin,half,large,hull,primitives:[]}
        shapes.push(shape)
        for (const e of entries) {
          const key = e.material.name+'/'+large
          if (!pending.has(key)) pending.set(key,[])
          pending.get(key)!.push({...e,shape})
        }
      }
      this.shapes.set(skin,shapes)
    }
    for (const queued of pending.values()) {
      const vertices = queued.reduce((n,e)=>n+e.geometry.getAttribute('position').count,0)
      const indices = queued.reduce((n,e)=>n+e.geometry.getIndex()!.count,0)
      const batch = new T.BatchedMesh(debrisCapacity,vertices,indices,queued[0].material)
      batch.castShadow = queued[0].shape.large
      batch.receiveShadow = true
      batch.frustumCulled = false
      batch.sortObjects = false
      batch.perObjectFrustumCulled = false
      batch.matrixAutoUpdate = false
      for (const e of queued) {
        const geometry = batch.addGeometry(e.geometry)
        e.shape.primitives.push({batch,geometry})
      }
      this.batches.push(batch)
    }
    // Install the courtyard lighting on every shard material before storing the
    // batches off-scene. The first fracture reuses the prepared meshes.
    this.layer.add(...this.batches)
    scene.add(this.layer)
    this.layer.clear()
  }
  private require(name: string) {
    const object = this.art.getObjectByName(name)
    if (!object) throw Error('Missing destruction model '+name)
    return object
  }
  model(name: string, shadow = false) {
    const group = new T.Group()
    group.userData.shared = true
    const model = this.require(name).clone(true)
    model.traverse(o => {
      if (o instanceof T.Mesh) { o.castShadow = shadow; o.receiveShadow = true }
    })
    group.add(model)
    return group
  }
  showForWarmup(group: T.Group) {
    for (const name of ['pillar-cracked','pillar-damaged','pillar-stump','carry-pillar-0','carry-pillar-1',
      'potion-0','potion-1','potion-2','potion-3','loot-spear','loot-armor','loot-accessory']) {
      const model = this.model(name,!name.startsWith('potion') && !name.startsWith('loot'))
      // The inspection camera frames all four metres of pillar variants.
      group.add(model)
    }
    const references: {batch:T.BatchedMesh; id:number}[] = []
    const matrix = new T.Matrix4().makeTranslation(0,.55,0)
    for (const batch of this.batches) {
      const id = this.addShard({batch,geometry:0})
      batch.setMatrixAt(id,matrix)
      references.push({batch,id})
    }
    return () => {
      for (const {batch,id} of references) {
        batch.deleteInstance(id)
        batch.removeFromParent()
      }
    }
  }
  compileShards(renderer: T.WebGLRenderer, camera: T.Camera, scene: T.Scene) {
    for (const batch of this.batches) {
      if (!batch.parent) renderer.compile(batch, camera, scene)
    }
  }
  addShard({batch,geometry}: ShardMesh['primitives'][number]) {
    const id = batch.addInstance(geometry)
    if (!batch.parent) this.layer.add(batch)
    return id
  }
  shards(kind: FractureSkin) { return this.shapes.get(kind)! }
}
