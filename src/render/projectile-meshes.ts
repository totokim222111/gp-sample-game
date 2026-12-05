import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { FortressAssets } from './fortress'
import { uploadUsed } from './buffers'

type Payload = 'spear' | 'knife' | 'axe' | 'shell' | 'jar' | 'rock' | 'barrel'
const dummy = new T.Object3D()

function weapon(kind: 'spear' | 'knife' | 'axe' | 'shell') {
  const parts: T.BufferGeometry[] = []
  const add = (shape: T.BufferGeometry, tint: number) => {
    const geometry = shape.index ? shape.toNonIndexed() : shape
    geometry.deleteAttribute('uv')
    const color = new T.Color(tint), n = geometry.attributes.position.count
    const rgb = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) color.toArray(rgb, i*3)
    geometry.setAttribute('color', new T.BufferAttribute(rgb, 3))
    parts.push(geometry)
  }
  const profile = (points: number[][], sides: number) => new T.LatheGeometry(points.map(([r,h]) => new T.Vector2(r,h)), sides)
  if (kind === 'shell') {
    add(profile([[0,-.29],[.13,-.29],[.18,-.21],[.19,.13],[.13,.24],[0,.29]], 12), 0x4f514d)
    add(new T.TorusGeometry(.177,.023,5,12).rotateX(Math.PI/2).translate(0,-.172,0), 0x8c6b47)
    add(new T.CylinderGeometry(.023,.025,.13,6).translate(0,.33,0), 0xc27a37)
  } else if (kind === 'axe') {
    add(profile([[0,-.45],[.034,-.45],[.032,.32],[0,.33]], 8), 0x71503c)
    const blade = new T.Shape().moveTo(-.06,.22).lineTo(.06,.31).lineTo(.245,.38)
      .quadraticCurveTo(.36,.17,.24,-.01).lineTo(.05,.105).lineTo(-.06,.13).closePath()
    add(new T.ExtrudeGeometry(blade,{depth:.032,bevelSize:.014,bevelThickness:.008,bevelSegments:1,steps:1}).translate(0,0,-.016), 0x8d9291)
  } else {
    const spear = kind === 'spear'
    add(profile([[0,spear ? -.79 : -.23],[.023,spear ? -.79 : -.23],[.027,spear ? .39 : -.045],[0,spear ? .39 : -.045]],8),
      spear ? 0x82624a : 0x514236)
    const h = spear ? .39 : -.044, end = spear ? .77 : .32
    add(profile([[0,h],[.037,h],[spear ? .066 : .056,h+.07],[.042,end-.12],[0,end]], 4).scale(1,1,.44), 0xbfc3bc)
    add(profile([[.026,h-.065],[.042,h-.065],[.042,h-.035],[.026,h-.035]],8), 0x7e7c6d)
  }
  const geometry = mergeGeometries(parts)!.rotateX(Math.PI/2)
  for (const part of parts) part.dispose()
  return new T.Mesh(geometry, new T.MeshStandardMaterial({ vertexColors: true, roughness: .55, metalness: .25 }))
}

export class ProjectileMeshes {
  private readonly batches = new Map<Payload, T.InstancedMesh[]>()
  private readonly counts = new Map<Payload, number>()
  private readonly matrix = new T.Matrix4()
  constructor(private scene: T.Scene, private props: FortressAssets) {}
  private create(kind: Payload) {
    const model = kind === 'jar' || kind === 'rock' || kind === 'barrel' ? this.props.model(kind) : weapon(kind)
    model.updateMatrixWorld(true)
    const batches: T.InstancedMesh[] = []
    model.traverse(o => {
      if (!(o instanceof T.Mesh)) return
      const geometry = o.geometry.clone().applyMatrix4(o.matrixWorld)
      if (kind === 'jar' || kind === 'rock' || kind === 'barrel') {
        geometry.translate(0, kind === 'rock' ? -.49 : -.51, 0)
        if (kind === 'barrel') geometry.rotateX(Math.PI / 2)
      }
      const mesh = new T.InstancedMesh(geometry, o.material, kind === 'spear' || kind === 'knife' ? 256 : 72)
      mesh.count = 0
      mesh.visible = false
      mesh.frustumCulled = false
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
      batches.push(mesh)
      this.scene.add(mesh)
    })
    this.batches.set(kind, batches)
    return batches
  }
  begin() { this.counts.clear() }
  draw(kind: Payload, position: T.Vector3, rotation: T.Euler, scale: number) {
    const batches = this.batches.get(kind) ?? this.create(kind)
    const i = this.counts.get(kind) ?? 0
    if (!batches.length || i >= batches[0].instanceMatrix.count) return
    dummy.position.copy(position)
    dummy.rotation.copy(rotation)
    dummy.scale.setScalar(scale)
    dummy.updateMatrix()
    this.matrix.copy(dummy.matrix)
    for (const batch of batches) batch.setMatrixAt(i, this.matrix)
    this.counts.set(kind, i + 1)
  }
  finish() {
    for (const [kind, batches] of this.batches) for (const batch of batches) {
      batch.count = this.counts.get(kind) ?? 0
      batch.visible = batch.count > 0
      if (batch.count) uploadUsed(batch.instanceMatrix, batch.count)
    }
  }
}
