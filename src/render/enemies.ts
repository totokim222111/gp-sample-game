import { mutations } from '../combat/mutations'
import * as T from 'three'
import type { CombatFx } from './combat-fx'
import type { EnemyKind } from '../data/enemies'
import type { Enemy } from '../entities/enemy'
import type { MiniCombat } from '../combat/mini-combat'
import { uploadUsed } from './buffers'
import { tuning } from '../data/tuning'
import type { Stage } from './stage'
import { AshArmy } from './ash-army'
import { MiniSkins } from './mini-skins'
const dummy = new T.Object3D()
const matrix = new T.Matrix4(),
  position = new T.Vector3(),
  size = new T.Vector3()
const rotation = new T.Quaternion(),
  yaw = new T.Quaternion(),
  pitch = new T.Quaternion()
const up = new T.Vector3(0, 1, 0),
  right = new T.Vector3(1, 0, 0)
const parts = [
  // Position, dimensions and geometry group (box, tapered column, faceted solid).
  [0, 0.94, 0, 0.6, 0.55, 0.41, 1],
  [0, 1.4, 0.015, 0.37, 0.35, 0.33, 2],
  [0, 1.54, 0, 0.43, 0.16, 0.39, 1],
  [-0.32, 0.92, 0.02, 0.18, 0.47, 0.19, 0],
  [0.32, 0.97, 0.08, 0.18, 0.44, 0.19, 0],
  [-0.15, 0.38, 0, 0.21, 0.65, 0.23, 0],
  [0.15, 0.38, 0, 0.21, 0.65, 0.23, 0],
  [0.35, 0.8, 0.38, 0.045, 0.055, 1.42, 0],
  [0, 0.62, 0, 0.53, 0.19, 0.38, 1],
  [-0.32, 1.15, 0, 0.27, 0.21, 0.31, 2],
  [0.32, 1.15, 0, 0.27, 0.21, 0.31, 2],
  [0, 1.4, 0.145, 0.3, 0.065, 0.07, 0],
  [0.34, 0.78, 0.15, 0.16, 0.16, 0.3, 0],
  [0.34, 0.8, 1.08, 0.09, 0.065, 0.36, 2],
]
const palettes = [0x82766b, 0x3b4a4a, 0xb08b48].map((base) =>
  [0, 1].map((mode) =>
    parts.map((_, part) => {
      const color = new T.Color(
        part === 13 ? 0xc0c3ac
          : part === 7 || part === 2 || part === 8 || part === 11 ? 0x454b44 : base,
      )
      if (part === 1) color.offsetHSL(0, -0.04, 0.105)
      if (mode === 1) color.lerp(new T.Color(0xca754c),part === 7 || part === 11 || part === 13 ? .20 : .58)
      return color
    }),
  ),
)
type Part = [number, number, number, number, number, number, number, number, number?]
const graybox: Partial<Record<EnemyKind, { scale: number; width: number; gear: Part[] }>> = {
  shield: {
    scale: 1,
    width: 1.12,
    gear: [
      [0, 0.95, 0.48, 1.08, 1.28, 0.16, 0, 0x57594e],
      [0, 0.95, 0.58, 0.25, 0.25, 0.13, 2, 0xb3b7a5],
    ],
  },
  charger: {
    scale: 0.99,
    width: 1.16,
    gear: [
      [-0.25, 1.65, 0.08, 0.14, 0.38, 0.17, 3, 0xe2d1b0, 0.52],
      [0.25, 1.65, 0.08, 0.14, 0.38, 0.17, 3, 0xe2d1b0, -0.52],
    ],
  },
  powder: {
    scale: 0.9,
    width: 1,
    gear: [
      [0, 1.08, -0.46, 0.89, 1.05, 0.82, 1, 0xac3d2c],
      [0, 0.9, -0.46, 0.93, 0.09, 0.85, 1, 0x433632],
      [0, 1.48, -0.46, 0.9, 0.09, 0.83, 1, 0x433632],
      [0, 1.73, -0.47, 0.08, 0.26, 0.08, 0, 0xf5ad55],
    ],
  },
  net: {
    scale: 0.95,
    width: 0.91,
    gear: [
      [-0.43, 1.17, 0.02, 0.87, 0.72, 0.75, 2, 0x88877c],
      [-0.48, 1.16, 0.03, 0.88, 0.1, 0.76, 1, 0x555b55],
      [-0.48, 1.31, 0.03, 0.7, 0.08, 0.64, 1, 0xa9a794],
    ],
  },
  drummer: {
    scale: 1,
    width: 1.1,
    gear: [
      [0, 0.84, 0.48, 1.05, 0.58, 0.94, 1, 0x866a47],
      [0, 1.14, 0.46, 1.07, 0.09, 0.98, 1, 0xd2be90],
      [-0.38, 1.27, 0.46, 0.06, 0.42, 0.06, 0, 0xb7a48a, 0.4],
      [0.38, 1.27, 0.46, 0.06, 0.42, 0.06, 0, 0xb7a48a, -0.4],
    ],
  },
  berserker: {
    scale: 1.2,
    width: 1.24,
    gear: [
      [-0.43, 0.82, 0.64, 0.08, 0.1, 0.87, 0, 0x524138],
      [0.43, 0.82, 0.64, 0.08, 0.1, 0.87, 0, 0x524138],
      [-0.51, 0.87, 1.02, 0.38, 0.48, 0.19, 0, 0xbdb0a5],
      [0.51, 0.87, 1.02, 0.38, 0.48, 0.19, 0, 0xbdb0a5],
    ],
  },
  oil: {
    scale: 0.94,
    width: 0.89,
    gear: [
      [0.36, 0.97, 0.47, 0.79, 0.89, 0.79, 2, 0xc46d35],
      [0.36, 1.46, 0.47, 0.25, 0.17, 0.25, 1, 0x6e4c3b],
    ],
  },
  pike: {
    scale: 1.01,
    width: 0.86,
    gear: [
      [0.34, 0.94, 1.46, 0.065, 0.07, 3.75, 0, 0x5a4836],
      [0.34, 0.94, 3.45, 0.145, 0.16, 0.49, 2, 0xc6cabd],
    ],
  },
  mace: { scale: 1.66, width: 1.23, gear: [] },
  houndmaster: {
    scale: 1.48, width: 0.91,
    gear: [
      [0.42, 0.9, 0.32, 0.11, 0.12, 0.51, 0, 0x513b31],
      [0.44, 0.8, 0.81, 0.06, 0.08, 0.55, 0, 0x332c27, 0.14],
      [0.48, 0.66, 1.07, 0.05, 0.34, 0.05, 0, 0x332c27, 0.65],
      [-0.26, 1.21, -0.22, 0.34, 0.58, 0.1, 0, 0x8b4c33, 0.38],
    ],
  },
  tower: {
    scale: 1.72, width: 1.21,
    gear: [
      [-0.1, 0.82, 0.63, 1.26, 1.56, 0.18, 0, 0x526158],
      [-0.1, 1.45, 0.71, 1.29, 0.15, 0.19, 0, 0xb6ad8e],
      [-0.1, 0.76, 0.74, 0.17, 1.42, 0.11, 0, 0xb6ad8e],
      [-0.1, 0.85, 0.84, 0.29, 0.32, 0.15, 2, 0xced2b8],
      [0.59, 0.97, 0.61, 0.072, 0.073, 1.98, 0, 0x534232],
      [0.59, 0.97, 1.59, 0.15, 0.13, 0.39, 2, 0xc6cabd],
    ],
  },
  gunner: {
    scale: 1.36, width: 1.01,
    gear: [
      [0, 1.52, 0.02, 0.52, 0.12, 0.51, 1, 0xb0854e],
      [0.37, 0.76, -0.15, 0.41, 0.52, 0.43, 1, 0x894c38],
      [0.37, 0.9, -0.15, 0.43, 0.07, 0.45, 1, 0x4c4b42],
    ],
  },
}
const houndParts: Part[] = [
  [0, 0.54, 0, 0.52, 0.43, 0.94, 2, 0x504639],
  [0, 0.65, 0.48, 0.36, 0.37, 0.42, 2, 0x685041],
  [0, 0.57, 0.7, 0.26, 0.19, 0.32, 0, 0x3c342e],
  [-0.13, 0.82, 0.43, 0.09, 0.22, 0.13, 3, 0x3c342e],
  [0.13, 0.82, 0.43, 0.09, 0.22, 0.13, 3, 0x3c342e],
  [-0.12, 0.67, 0.65, 0.07, 0.06, 0.08, 0, 0xb89652],
  [0.12, 0.67, 0.65, 0.07, 0.06, 0.08, 0, 0xb89652],
  [-0.16, 0.25, 0.29, 0.13, 0.47, 0.14, 0, 0x514036],
  [0.16, 0.25, 0.29, 0.13, 0.47, 0.14, 0, 0x514036],
  [-0.16, 0.25, -0.32, 0.14, 0.47, 0.15, 0, 0x514036],
  [0.16, 0.25, -0.32, 0.14, 0.47, 0.15, 0, 0x514036],
  [0, 0.62, -0.56, 0.13, 0.15, 0.34, 2, 0x685041],
]
const mortarParts: Part[] = [
  [0, 0.14, 0, 1.15, 0.27, 0.97, 0, 0x62503b],
  [0, 0.52, -0.1, 0.67, 0.96, 0.67, 1, 0x515d58],
  [0, 0.88, 0.14, 0.76, 0.16, 0.76, 1, 0x848977],
  [0, 0.945, 0.183, 0.55, 0.035, 0.55, 1, 0x232d2a],
  [-0.43, 0.3, 0.28, 0.15, 0.26, 0.66, 0, 0x7d6c52],
  [0.43, 0.3, 0.28, 0.15, 0.26, 0.66, 0, 0x7d6c52],
]
const gearColors = new Map<number, T.Color>()
const armorTint = new T.Color(0x8a4139)
const rageTint = new T.Color(0xcf4932)
const flashColor = new T.Color()
// Preserve the three albedo components in the existing instance buffer. Negative
// channels carry hit/aura flags and a six-bit wind intensity for the graybox skin.
function writeTint(mesh:T.InstancedMesh,index:number,color:T.Color,flash:boolean,aura=false,wind=0,tip=false,armor=0) {
  flashColor.copy(color)
  if(flash)flashColor.r=-1-color.r
  if(aura)flashColor.b=-1-color.b
  if(wind>0 || armor>0)flashColor.g=-1-color.g-2*(Math.round(wind*63)+(tip?64:0)+128*Math.round(armor*7))
  mesh.setColorAt(index,flashColor)
}
const dogEyes = new T.Color(0xff682d).multiplyScalar(2)
const iron = new T.Color(0x515954)
const chain = new T.Color(0xa6a68d)
const chainDirection = new T.Vector3()
for (const model of Object.values(graybox))
  for (const part of model.gear) gearColors.set(part[7], new T.Color(part[7]))
for (const part of [...houndParts, ...mortarParts]) gearColors.set(part[7], new T.Color(part[7]))
const roll = new T.Vector3(0, 0, 1)
const qroll = new T.Quaternion()

export class CrowdSkin {
  private drumPulse={value:0}
  army?: AshArmy
  field?: MiniSkins
  async load(useTrellis=false,classicMini=false) {
    try {
      this.army=await AshArmy.load(this.stage.renderer,useTrellis)
      this.stage.scene.add(this.army.group)
      this.army.shadows.warm(this.stage.renderer)
      this.stage.warmScene([this.army.group])
    } catch(error) { console.warn('잿빛 군세 모델 로딩 실패. 마네킹으로 계속합니다.',error) }
    if(this.army){
      try { this.field=await MiniSkins.load(this.stage,this.army.atlas,classicMini) }
      catch(error) { console.warn('중간보스 모델 로딩 실패. 마네킹으로 계속합니다.',error) }
    }
  }
  private meshes: T.InstancedMesh[]
  private minis: T.InstancedMesh[]
  private feet: T.InstancedMesh
  constructor(private stage: Stage) {
    const scene = stage.scene
    const geos = [
      new T.BoxGeometry(),
      new T.CylinderGeometry(0.49, 0.58, 1, 6),
      new T.IcosahedronGeometry(0.65, 0),
      new T.ConeGeometry(0.6, 1, 5),
    ]
    this.meshes = geos.map((geo, k) => {
      const m = new T.InstancedMesh(
        geo,
        new T.MeshStandardMaterial({ flatShading: true, roughness: 0.91 }),
        1024 * (parts.filter((p) => p[6] === k).length + 5),
      )
      m.material.onBeforeCompile = shader => {
        shader.uniforms.hitGlow = {get value() {return tuning.feel.hitGlow}}
        shader.uniforms.drumPulse=this.drumPulse
        shader.uniforms.windGlow={get value(){return tuning.feel.enemyWindGlow}}
        shader.vertexShader = 'varying float impact, steel; varying vec3 cues;\n'+shader.vertexShader.replace('#include <color_vertex>',
          `#include <color_vertex>
          impact=0.; steel=0.; cues=vec3(0.);
          #ifdef USE_INSTANCING_COLOR
          impact=step(.99,-instanceColor.r);
          if(impact>.5) vColor.r=-1.-instanceColor.r;
          if(instanceColor.b<0.){cues.z=1.;vColor.b=-1.-instanceColor.b;}
          if(instanceColor.g<0.){
            float packedGreen=-1.-instanceColor.g;
            float code=floor(packedGreen*.5);
            vColor.g=packedGreen-code*2.;
            cues.xy=vec2(mod(code,64.)/63.,step(64.,mod(code,128.)));
            steel=floor(code/128.)/7.;
          }
          #endif`)
        shader.fragmentShader='varying float impact, steel; varying vec3 cues; uniform float hitGlow,drumPulse,windGlow;\n'+shader.fragmentShader
          .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
            float facing=abs(dot(normal,normalize(vViewPosition)));
            totalEmissiveRadiance+=impact*hitGlow*vec3(.95,.28,.062)*(.29+.71*diffuseColor.rgb)
              *(.55+1.25*(1.-facing)*(1.-facing));
            float rim=pow(1.-facing,4.);
            totalEmissiveRadiance+=rim*cues.z*drumPulse*vec3(.34,.027,.012)
              +windGlow*cues.x*(cues.y*vec3(1.9,.48,.072)+rim*vec3(.24,.061,.013))
              +steel*rim*vec3(.31,.37,.40);`)
      }
      m.count = 0
      m.setColorAt(0, flashColor)
      m.frustumCulled = false
      m.instanceMatrix.setUsage(T.DynamicDrawUsage)
      scene.add(m)
      return m
    })
    this.minis = this.meshes.map(mesh => {
      const m = new T.InstancedMesh(mesh.geometry,mesh.material,mesh.instanceMatrix.count)
      m.count = 0
      m.setColorAt(0, flashColor)
      m.visible = false
      m.frustumCulled = false
      m.castShadow = true
      m.instanceMatrix.setUsage(T.DynamicDrawUsage)
      scene.add(m)
      return m
    })
    this.feet = new T.InstancedMesh(
      new T.CircleGeometry(1, 12),
      new T.MeshBasicMaterial({ color: 0x34382e, depthWrite: false, transparent: true, opacity: 0.17 }),
      1024,
    )
    this.feet.count = 0
    this.feet.frustumCulled = false
    scene.add(this.feet)
  }
  update(enemies: Enemy[], alpha: number, tick: number, minis: MiniCombat, fx?: CombatFx) {
    this.army?.hero.copy(this.stage.hero.root.position)
    this.army?.begin(this.stage.camera,this.stage.renderer.domElement.height,this.stage.tier)
    this.field?.begin(tick)
    this.stage.spirits.begin()
    const beat=tuning.enemies.drummer.traits.find(t=>t.kind==='aura')?.beat??36
    this.drumPulse.value=.4+.60*(.5+.5*Math.cos(tick*Math.PI*2/beat))**2
    const ordinary = [0, 0, 0, 0], elite = [0, 0, 0, 0]
    let n = 0
    for (const e of enemies) {
      if (n >= 1024) break
      const critical = fx?.criticalRim(e) ?? 0
      const field=(e.spirit && this.stage.spirits.actor(e,alpha,this.stage.camera,this.stage.tier==='low',critical))
        || this.field?.live(e,alpha,minis,critical)
      if(field || this.army?.actor(e,alpha,tick,this.stage.camera,e.elite ? mutations[e.mutations[0]].color : 0,critical)){
        dummy.position.set(T.MathUtils.lerp(e.prev.x,e.pos.x,alpha),.016,T.MathUtils.lerp(e.prev.z,e.pos.z,alpha))
        dummy.rotation.set(-Math.PI/2,0,0)
        dummy.scale.set(field?e.radius*1.15:.43*e.size,field?e.radius*.86:.33*e.size,1)
        dummy.updateMatrix()
        this.feet.setMatrixAt(n++,dummy.matrix)
        continue
      }
      const armored = e.kind === 'armored',
        ranged = e.kind === 'thrower',
        model = e.kind === 'boss' ? undefined : graybox[e.kind],
        s = model?.scale ?? (armored ? 1.47 : ranged ? 1.03 : 0.91),
        w = model?.width ?? (armored ? 1.15 : ranged ? 0.77 : 1)
      const charge = e.kind === 'charger' && (e.state === 'wind' || e.state === 'active')
      const mini = e.definition?.role === 'mini' && !armored
      const casts = this.stage.assets && (e.definition?.role === 'mini' || armored)
      const meshes = casts ? this.minis : this.meshes
      const counts = casts ? elite : ordinary
      const regular=e.definition?.role==='normal'
      const warning=regular && e.state==='wind'?Math.min(1,e.age/Math.max(1,e.wind))**2:0
      const bodyFlash = e.enrage
          ? rageTint
          : e.kind === 'berserker'
              ? armorTint
              : undefined
      const x = T.MathUtils.lerp(e.prev.x, e.pos.x, alpha),
        z = T.MathUtils.lerp(e.prev.z, e.pos.z, alpha)
      const step =
        e.state === 'chase' && !e.cowering && !e.stop && !e.stagger && !e.poise.groggy && e.height === 0
          ? Math.sin(e.motionClock * 0.16 + e.id)
          : 0
      const recoil =
        e.stagger > 0
          ? tuning.feel.staggerRecoil * Math.min(1, e.stagger / Math.max(1, tuning.feel.lightStagger))
          : 0
      const shove = e.recoil / 12
      const wobble = e.staggerDuration && e.stagger ? .25 * Math.sin((e.staggerDuration-e.stagger)*.4) : 0
      const react = .31 * shove * shove * Math.cos((1-shove)*6) + wobble
      const pitchHit = react * Math.cos(e.recoilYaw-e.yaw), rollHit = -react * Math.sin(e.recoilYaw-e.yaw)
      const steel = e.armorRim(tick)
      const wind = e.state === 'wind' ? Math.min(1, e.age / e.wind) : 0,
        hit = e.state === 'active' ? 1 : 0
      const lodged = e.kind === 'mace' && e.state === 'rest' && e.attackIndex === 1 && e.cool > 0
      const setup = e.kind === 'gunner' ? minis.gunnerSetup(e) : undefined
      const lean = charge ? 0.25 : e.kind === 'charger' ? 0.1
        : mini ? (lodged ? 0.48 : setup ? 0.19 : hit * 0.26 - wind * 0.17) : 0
      const crouch = e.cowering || e.poise.groggy || lodged || (setup && !setup.panic) ? 0.72 : 1
      const cs = Math.cos(e.yaw),
        sn = Math.sin(e.yaw),
        colors = palettes[armored ? 1 : ranged ? 2 : 0][!regular && e.state === 'wind' ? 1 : 0]
      dummy.position.set(x, 0.016, z)
      dummy.rotation.set(-Math.PI / 2, 0, 0)
      dummy.scale.set(0.46 * s * w, 0.37 * s, 1)
      dummy.updateMatrix()
      this.feet.setMatrixAt(n++, dummy.matrix)
      yaw.setFromAxisAngle(up, e.yaw)
      if (e.kind === 'hound' || e.kind === 'mortar') {
        const dog = e.kind === 'hound'
        const order = dog && minis.ordered(e)
        const lift = e.height + (dog ? minis.leapHeight(e) : 0)
        const modelParts = dog ? houndParts : mortarParts
        for (let i = 0; i < modelParts.length; i++) {
          const [px, py, pz, sx, sy, sz, k, color] = modelParts[i]
          const leg = dog && i >= 7 && i <= 10
          const stride = leg ? (i === 7 || i === 10 ? step : -step) : 0
          const lz = dog ? pz + stride * 0.12 - wind * py * 0.26 : pz
          position.set(x + cs * px + sn * lz, lift + py * (dog ? 1 - wind * 0.18 : 1), z - sn * px + cs * lz)
          rotation.copy(yaw)
          if (stride || (!dog && i >= 1 && i <= 3))
            rotation.multiply(pitch.setFromAxisAngle(right, dog ? stride * 0.55 : 0.58))
          size.set(sx, sy, sz)
          const m = meshes[k], idx = counts[k]++
          m.setMatrixAt(idx, matrix.compose(position, rotation, size))
          writeTint(m,idx,order && (i === 5 || i === 6) ? dogEyes : bodyFlash ?? gearColors.get(color)!,Boolean(e.flash))
        }
        continue
      }
      for (let i = 0; i < parts.length; i++) {
        if (model && (i === 7 || i === 13)) continue
        const [px, py, pz, sx, sy, sz, k] = parts[i],
          limb = i === 5 ? step : i === 6 ? -step : 0,
          weapon = i === 7 || i === 13
        const lx = px * s * w,
          lz =
            (pz +
              limb * 0.11 +
              py * (lean - recoil + pitchHit) +
              (weapon || i === 4 ? hit * 0.51 - wind * 0.25 : 0)) *
            s
        position.set(
          x + cs * (lx - rollHit * py * s) + sn * lz,
          e.height + crouch * py * s,
          z - sn * (lx - rollHit * py * s) + cs * lz,
        )
        const tilt = limb * 0.39 + lean - recoil + pitchHit + (weapon ? -wind * (armored ? 1.24 : 0.62) : 0)
        rotation.copy(yaw)
        if (tilt) rotation.multiply(pitch.setFromAxisAngle(right, tilt))
        if (rollHit) rotation.multiply(qroll.setFromAxisAngle(roll,rollHit))
        size.set(sx * s * w, sy * s, sz * s)
        if (armored && (i === 9 || i === 10)) size.multiplyScalar(1.58)
        if (i === 13 && armored) size.set(0.28, 0.32, 0.42)
        const m = meshes[k],
          idx = counts[k]++
        m.setMatrixAt(idx, matrix.compose(position, rotation, size))
        writeTint(m,idx,bodyFlash ?? colors[i],Boolean(e.flash),e.empowered,warning,i===11 || i===13,steel)
      }
      if (!model || (e.kind === 'shield' && tick < e.guardUntil)) continue
      if (e.kind === 'mace') {
        const orbit = e.attackIndex === 0 && (e.state === 'wind' || e.state === 'active')
        const angle = (tick + alpha) * 0.28
        const hand = 0.48 * s
        const bx = orbit ? Math.sin(angle) * 1.45 : hand,
          by = orbit ? 2.76 : lodged ? 0.27 : e.attackIndex === 1 && wind ? 1.1 + wind * 2.5 : 0.83,
          bz = orbit ? Math.cos(angle) * 1.45 : lodged ? 1.9 : e.attackIndex === 2 ? 0.88 + wind * 0.8 : 0.88
        const hx = x + cs * hand + sn * 0.28, hz = z - sn * hand + cs * 0.28
        const hy = e.height + (orbit ? 2.53 : crouch * 1.48)
        const endX = x + cs * bx + sn * bz, endZ = z - sn * bx + cs * bz, endY = e.height + by
        chainDirection.set(endX - hx, endY - hy, endZ - hz)
        const length = chainDirection.length()
        rotation.setFromUnitVectors(up, chainDirection.normalize())
        for (let i = 0; i < 6; i++) {
          const t = (i + 0.5) / 6, idx = counts[0]++
          position.set(T.MathUtils.lerp(hx, endX, t), T.MathUtils.lerp(hy, endY, t), T.MathUtils.lerp(hz, endZ, t))
          size.set(i % 2 ? 0.055 : 0.1, length * 0.137, i % 2 ? 0.1 : 0.055)
          meshes[0].setMatrixAt(idx, matrix.compose(position, rotation, size))
          meshes[0].setColorAt(idx, chain)
        }
        position.set(endX, endY, endZ)
        size.setScalar(0.59)
        const idx = counts[2]++
        meshes[2].setMatrixAt(idx, matrix.compose(position, rotation, size))
        meshes[2].setColorAt(idx, iron)
      }
      for (let i = 0; i < model.gear.length; i++) {
        if (e.kind === 'tower' && !e.shieldHp && i < 4) continue
        const [px, py, pz, sx, sy, sz, k, color, bank] = model.gear[i]
        const lx = px * s * w
        const throwPose = e.target || e.kind === 'houndmaster' || e.kind === 'tower' ? wind : 0
        const beat =
          e.kind === 'drummer' && !e.stagger && tick >= e.auraUntil && py > 1.2
            ? Math.sin(tick * 0.24 + (Math.sign(px) * Math.PI) / 2) * 0.12
            : 0
        const lz = (pz + py * (lean - recoil) + hit * 0.32 - throwPose * 0.45) * s
        position.set(
          x + cs * lx + sn * lz,
          e.height + (py * crouch + throwPose * 0.55 + beat) * s,
          z - sn * lx + cs * lz,
        )
        rotation.copy(yaw)
        if (bank) rotation.multiply(qroll.setFromAxisAngle(roll, bank))
        if (wind || lean) rotation.multiply(pitch.setFromAxisAngle(right, lean - wind * 0.55))
        size.set(sx * w * s, sy * s, sz * s)
        const m = meshes[k],
          idx = counts[k]++
        m.setMatrixAt(idx, matrix.compose(position, rotation, size))
        writeTint(m,idx,gearColors.get(color)!,Boolean(e.flash),e.empowered,warning)
      }
    }
    this.stage.spirits.upload()
    this.feet.count = n
    uploadUsed(this.feet.instanceMatrix, n)
    if (elite.some(Boolean) || this.minis.some(m => m.visible)) this.stage.renderer.shadowMap.needsUpdate = true
    for (const [meshes, counts] of [[this.meshes, ordinary], [this.minis, elite]] as const)
      meshes.forEach((m, k) => {
        m.count = counts[k]
        m.visible = m.count > 0
        uploadUsed(m.instanceMatrix, m.count)
        if (m.instanceColor) uploadUsed(m.instanceColor, m.count)
      })
  }
  corpse(kind:string,seed:number,p:T.Vector3Like,q:T.QuaternionLike,yaw:number,age:number,groundAge:number,fade:number,camera:T.Camera){
    return this.field?.corpse(kind,seed,p,q,yaw,age,groundAge,fade)||
      this.army?.corpse(kind,seed,p,q,yaw,age,groundAge,fade,camera)
  }
}
