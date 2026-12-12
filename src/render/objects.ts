import * as T from 'three'
import type { Game } from '../core/game'
import { LancerSkin } from './lancer-skin'
import { tuning } from '../data/tuning'
import { block, solid } from './model'
import type { ObjectKind } from '../world/objects'
import { uploadUsed } from './buffers'
import { crateVariant } from '../world/scenery'
import type { Stage } from './stage'
import { rarities } from '../data/upgrades'
function prop(kind: ObjectKind) {
  const g = new T.Group(),
    wood = 0x796148,
    iron = 0x474f48
  function add(m: T.Mesh, y: number) {
    m.position.y = y
    g.add(m)
    return m
  }
  if (kind === 'barrel') {
    add(solid(new T.CylinderGeometry(0.43, 0.41, 1.05, 9), wood), 0.53)
    for (const y of [0.22, 0.81]) add(solid(new T.CylinderGeometry(0.449, 0.449, 0.095, 9), iron), y)
  } else if (kind === 'crate') {
    add(block(1, 0.85, 0.92, wood), 0.43)
    for (const x of [-0.39, 0.39]) {
      const m = add(block(0.12, 0.89, 0.97, iron), 0.44)
      m.position.x = x
    }
    const m = add(block(1.08, 0.1, 0.95, 0x94785a), 0.43)
    m.rotation.z = 0.52
  } else if (kind === 'jar') {
    add(solid(new T.IcosahedronGeometry(0.53, 0), 0x977b5b), 0.45)
    add(solid(new T.CylinderGeometry(0.19, 0.22, 0.25, 8), 0x79634c), 0.9)
  } else {
    const m = add(
      solid(
        kind === 'fragment'
          ? new T.CylinderGeometry(0.46, 0.52, 1.1, 7)
          : new T.DodecahedronGeometry(0.54, 0),
        0x7b8074,
      ),
      0.43,
    )
    m.rotation.z = 1.23
  }
  return g
}
export class ObjectSkin {
  private models = new Map<number, T.Group>()
  private used = new Set<number>()
  private handAnchor = new T.Vector3()
  private shotMesh: T.InstancedMesh
  private dummy = new T.Object3D()
  private scene: T.Scene
  private beaconGeometry = new T.PlaneGeometry(.78,1.78).translate(0,.9,0)
  private beaconMaterials = new Map<string, T.ShaderMaterial>()
  private beaconTime = {value:0}
  constructor(private stage: Stage) {
    const scene = this.scene = stage.scene
    this.shotMesh = new T.InstancedMesh(
      new T.BoxGeometry(0.08, 0.08, 1.05),
      new T.MeshBasicMaterial({ color: 0xe19955 }),
      512,
    )
    this.shotMesh.count = 0
    this.shotMesh.visible = false
    this.shotMesh.frustumCulled = false
    scene.add(this.shotMesh)
  }
  private remove(m: T.Group) {
    this.scene.remove(m)
    if (m.userData.shared) {
      if (!m.userData.beacon) this.stage.renderer.shadowMap.needsUpdate = true
      return
    }
    m.traverse(o => {
      if (o instanceof T.Mesh) { o.geometry.dispose(); o.material.dispose() }
    })
  }
  reset() {
    for (const m of this.models.values()) this.remove(m)
    this.models.clear()
  }
  private prop(kind: ObjectKind, id: number, slot: number) {
    if (kind === 'fragment' && this.stage.destruction)
      return this.stage.destruction.model('carry-pillar-'+(id%2),true)
    return this.stage.assets?.model(kind === 'crate' ? crateVariant(slot) : kind) ?? prop(kind)
  }
  showForWarmup(group: T.Group) {
    group.add(this.pickup('potion-0','#ed8879'))
    // The first moving shadow can reach props outside the title camera.
    for (const kind of ['crate','fence','cart','barrel','jar','rock'] as const) {
      const model = this.stage.assets!.model(kind)
      if (kind === 'jar') model.traverse(mesh => {
        if (!(mesh instanceof T.Mesh)) return
        mesh.frustumCulled = false
        // Exercise the opaque, untextured variant of the shared depth material.
        mesh.onBeforeShadow = (_renderer,_object,_camera,_shadow,_geometry,depth) => {
          if (!(depth instanceof T.MeshDepthMaterial) || depth.alphaTest > 0) return
          depth.map = null
          depth.needsUpdate = true
        }
      })
      group.add(model)
    }
  }
  warmLooseDebris(group: T.Group) {
    // Fallback fragments can be created even when the fracture art is available.
    const assets = this.stage.assets
    if (!assets) return
    const geometry = new T.BoxGeometry()
    for (const kind of ['wood', 'stone'] as const) {
      const mesh = new T.InstancedMesh(geometry, assets.debris(kind), 1)
      mesh.count = 0
      group.add(mesh)
    }
  }
  private bladePickup(){
    const group=new T.Group()
    const mesh=this.stage.hero.root.getObjectByName('Astral_edge')
    // The character owns this geometry. Dropped miniatures share it without
    // allocating another texture or disposing the actor's material on pickup.
    const model=mesh instanceof T.Mesh?mesh.clone():this.token.clone()
    model.scale.setScalar(mesh instanceof T.Mesh ? .35 : 1)
    model.rotation.set(0,0,.58)
    model.position.set(0,.52,0)
    model.visible=true
    model.castShadow=false
    const pivot=new T.Group()
    pivot.add(model)
    group.add(pivot)
    group.userData.shared=true
    return group
  }
  private token=block(.148,.78,.056,0xffd999)
  private pickup(name: string, color: string) {
    const group = name==='loot-greatsword'?this.bladePickup():this.stage.destruction!.model(name)
    let material = this.beaconMaterials.get(color)
    if (!material) {
      material = new T.ShaderMaterial({
        uniforms:{ hue:{value:new T.Color(color)}, clock:this.beaconTime },
        transparent:true,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending,
        vertexShader:`
          varying vec2 st;
          void main() { st=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }
        `,
        fragmentShader:`
          uniform vec3 hue;
          uniform float clock;
          varying vec2 st;
          void main() {
            float d=abs(st.x-.5);
            float beam=exp(-d*d*(31.+110.*st.y)) * pow(1.-st.y,2.) * st.y;
            float motes=exp(-abs(st.y-fract(clock*.57)) * 63. - d*47.)*sin(st.y*3.14159);
            gl_FragColor=vec4(hue,.57*beam+.27*motes);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      })
      this.beaconMaterials.set(color,material)
    }
    const beam = new T.Mesh(this.beaconGeometry,material)
    group.add(beam)
    group.userData.beacon = true
    return group
  }
  private placePickup(m: T.Group, x: number, z: number, tick: number, defaultY: number) {
    if (m.userData.beacon) {
      m.position.set(x,.028+.038*(1+Math.sin(tick*.052)),z)
      m.children[0].rotation.y = tick*.021
      const camera = this.stage.camera.position
      m.children[1].rotation.y = Math.atan2(camera.x-x,camera.z-z)
    } else {
      m.position.set(x,defaultY+.07*Math.sin(tick*.06),z)
      m.rotation.y = tick*.035
    }
  }
  update(g: Game, alpha: number, textured = false) {
    this.beaconTime.value = (g.tick+alpha)/60
    const used = this.used
    used.clear()
    const get = (id: number, create: () => T.Group) => {
      let m = this.models.get(id)
      if (!m) {
        m = create()
        this.models.set(id, m)
        this.scene.add(m)
        if (m.userData.shared && !m.userData.beacon) this.stage.renderer.shadowMap.needsUpdate = true
      }
      used.add(id)
      m.visible = true
      return m
    }
    if (g.phase !== 'start') for (const o of g.objects.items) {
      if (!o.alive && o !== g.objects.carried) continue
      const m = get(o.id, () => this.prop(o.kind,o.id,o.slot))
      const skin=this.stage.hero
      if(skin instanceof LancerSkin && (o===g.objects.carried || (o===g.objects.pending && g.player.state==='lift'))) {
        const t=o===g.objects.carried ? 1 : T.MathUtils.smoothstep(g.player.age/tuning.props.liftTicks,.23,.92)
        skin.carryAnchor(this.handAnchor)
        m.position.set(o.pos.x,0,o.pos.z).lerp(this.handAnchor,t)
        m.updateMatrix()
        this.stage.renderer.shadowMap.needsUpdate=true
        continue
      }
      const carried = o === g.objects.carried
      const {x,z} = carried ? g.player.pos : o.pos
      const height = carried ? 1.85 : 0
      m.matrixAutoUpdate = false
      if (m.position.x !== x || m.position.y !== height || m.position.z !== z) {
        m.position.set(x,height,z)
        m.updateMatrix()
        this.stage.renderer.shadowMap.needsUpdate = true
      }
    }
    for (const t of g.objects.thrown) {
      const m = get(-t.s.id, () => this.prop(t.kind,t.propId,t.slot))
      this.stage.renderer.shadowMap.needsUpdate = true
      m.position.set(t.pos.x, 1 + Math.sin((Math.PI * t.travel) / 15), t.pos.z)
      m.rotation.x = t.travel * 0.42
    }
    for (const p of g.objects.drops) {
      const m = get(p.id, () => {
        if (this.stage.destruction) return this.pickup('potion-'+p.kind,p.kind<2 ? '#ed8879' : '#f1c77a')
        const group = new T.Group()
        group.add(
          solid(new T.OctahedronGeometry(0.24), [0xd98872, 0xc29485, 0x8cb88c, 0xbbc48d][p.kind]),
        )
        const top = block(0.14, 0.12, 0.14, 0x584739)
        top.position.y = 0.25
        group.add(top)
        return group
      })
      this.placePickup(m,p.pos.x,p.pos.z,g.tick+alpha,.38)
    }
    for (const drop of g.groundLoot) {
      const model = get(drop.id, () => {
        if (this.stage.destruction) return this.pickup('loot-'+drop.item.kind,rarities[drop.item.rarity].color)
        const group = new T.Group()
        const color = 0xd5cfb7
        const gear =
          drop.item.kind==='greatsword'?block(.145,.72,.057,0xe1c59c):drop.item.kind === 'spear'
            ? block(0.08, 0.64, 0.08, color)
            : drop.item.kind === 'armor'
              ? block(0.43, 0.35, 0.15, color)
              : solid(new T.TorusGeometry(0.15, 0.045, 5, 10), color)
        if (drop.item.kind === 'spear'||drop.item.kind==='greatsword') gear.rotation.z = 0.55
        group.add(gear)
        return group
      })
      this.placePickup(model,drop.pos.x,drop.pos.z,g.tick+alpha,.49)
    }
    for (const [id, m] of this.models)
      if (!used.has(id)) {
        this.remove(m)
        this.models.delete(id)
      }
    this.shotMesh.count = textured ? 0 : Math.min(512, g.shots.length)
    this.shotMesh.visible = this.shotMesh.count > 0
    for (let i = 0; i < this.shotMesh.count; i++) {
      const s = g.shots[i]
      this.dummy.position.set(
        T.MathUtils.lerp(s.prev.x, s.pos.x, alpha),
        1.08,
        T.MathUtils.lerp(s.prev.z, s.pos.z, alpha),
      )
      this.dummy.rotation.y = s.yaw
      this.dummy.updateMatrix()
      this.shotMesh.setMatrixAt(i, this.dummy.matrix)
    }
    uploadUsed(this.shotMesh.instanceMatrix, this.shotMesh.count)
  }
}
