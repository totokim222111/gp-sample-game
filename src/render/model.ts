import * as T from 'three'
import { type Action, isAttack } from '../data/moves'
import { tuning } from '../data/tuning'
import { clamp } from '../core/math'
export interface Pose {
  showcase?:boolean
  speech?:import('../audio/articulation').Mouth
  action: Action
  age: number
  stride: number
  fury: boolean
  clock?: number
  rate?: number
  distance?: number
  moving?: boolean
  exhausted?: boolean
  frozen?: boolean
  sweep?: number
  bloodAge?: number
  awakenAge?: number
  airAge?: number
  deathAge?: number
  hitFlash?: boolean
  carrying?: boolean
  settle?: number
  leap?: boolean
  awakened?: boolean
  insight?: boolean
}
export interface ActorSkin {
  root: T.Group
  pose(p: Pose): void
}
export interface SpearSkin extends ActorSkin {
  sampleTrail(tip: T.Vector3, base: T.Vector3, end: 1 | -1): void
}
export function solid(geo: T.BufferGeometry, color: number) {
  return new T.Mesh(geo, new T.MeshStandardMaterial({ color, flatShading: true, roughness: 0.86 }))
}
export function block(x: number, y: number, z: number, color: number) {
  return solid(new T.BoxGeometry(x, y, z), color)
}
function joint(parent: T.Object3D, x: number, y: number, z: number) {
  const g = new T.Group()
  g.position.set(x, y, z)
  parent.add(g)
  return g
}
function part(parent: T.Object3D, obj: T.Mesh, x = 0, y = 0, z = 0) {
  parent.add(obj)
  obj.position.set(x, y, z)
  obj.castShadow = true
  return obj
}
export class Lancer implements SpearSkin {
  root = new T.Group()
  hips = joint(this.root, 0, 0.9, 0)
  trunk = joint(this.hips, 0, 0.05, 0)
  head = joint(this.trunk, 0, 0.77, 0)
  arms = [joint(this.trunk, -0.34, 0.53, 0), joint(this.trunk, 0.34, 0.53, 0)]
  legs = [joint(this.hips, -0.17, 0, 0), joint(this.hips, 0.17, 0, 0)]
  weapon = joint(this.arms[1], 0, -0.43, 0.12)
  sampleTrail(tip: T.Vector3, base: T.Vector3, end: 1 | -1) {
    this.weapon.localToWorld(tip.set(0, 0, end * 1.73))
    this.weapon.localToWorld(base.set(0, 0, end * 1.14))
  }
  blade: T.Mesh
  private axis = new T.Vector3(0, 0, 1)
  private direction = new T.Vector3()
  private armFrame = new T.Quaternion()
  private localAim = new T.Quaternion()
  private scarf: T.Mesh
  private costume = new Map<T.MeshStandardMaterial, T.Color>()
  private costumeMode = 0
  private ember = new T.Color(0x51191d)
  private azure = new T.Color(0x70cafd)
  constructor(public boss = false) {
    const dark = boss ? 0x3e3937 : 0x263c40,
      linen = boss ? 0x74695a : 0xc8c2a9,
      red = boss ? 0x58423d : 0xa54830
    part(this.hips, solid(new T.CylinderGeometry(0.28, 0.38, 0.36, 6), dark))
    part(this.trunk, solid(new T.CylinderGeometry(0.39, 0.26, 0.58, 6), linen), 0, 0.29)
    part(this.trunk, block(0.55, 0.09, 0.46, dark), 0, 0.13)
    part(this.head, solid(new T.IcosahedronGeometry(0.24, 0), linen))
    part(this.head, solid(new T.CylinderGeometry(0.15, 0.255, 0.18, 7), dark), 0, 0.14)
    part(this.head, block(0.35, 0.065, 0.13, dark), 0, 0.015, 0.17)
    part(this.trunk, solid(new T.CylinderGeometry(0.27, 0.22, 0.12, 6), red), 0, 0.61)
    this.scarf = part(this.trunk, block(0.19, 0.72, 0.055, red), -0.12, 0.29, -0.32)
    part(this.trunk, block(0.12, 0.53, 0.05, dark), 0.04, 0.33, 0.3).rotation.z = -0.54
    for (let row = 0; row < 3; row++) {
      const plate = part(
        this.hips,
        solid(
          new T.CylinderGeometry(0.3 + row * 0.025, 0.335 + row * 0.025, 0.09, 8),
          row % 2 ? 0x43514e : dark,
        ),
        0,
        0.1 - row * 0.087,
        0,
      )
      plate.rotation.y = 0.18
    }
    if (!boss) {
      part(this.head, block(0.09, 0.28, 0.28, red), 0, 0.28, -0.058).rotation.x = -0.43
      part(this.arms[0], solid(new T.CylinderGeometry(0.16, 0.23, 0.14, 6), 0x788077), -0.04, -0.018)
    }
    this.arms.forEach((a, i) => {
      part(a, solid(new T.IcosahedronGeometry(0.215, 0), i ? dark : linen))
      part(a, block(0.17, 0.33, 0.18, dark), 0, -0.16)
      part(a, block(0.16, 0.16, 0.33, linen), 0, -0.34, 0.1)
    })
    this.legs.forEach((l) => {
      part(l, block(0.22, 0.42, 0.24, dark), 0, -0.21)
      part(l, block(0.18, 0.35, 0.2, linen), 0, -0.57)
      part(l, block(0.23, 0.14, 0.35, dark), 0, -0.77, 0.04)
    })
    const shaft = part(
      this.weapon,
      solid(new T.CylinderGeometry(0.037, 0.037, boss ? 3.18 : 2.6, 8), 0x674c38),
      0,
      0,
      boss ? 0.48 : 0,
    )
    shaft.rotation.x = Math.PI / 2
    this.blade = boss ? block(0.48, 0.51, 0.8, 0x514e46) : solid(new T.OctahedronGeometry(1), 0xd3dbd2)
    if (boss) {
      part(this.weapon, this.blade, 0, 0, 2.1)
      part(this.weapon, block(0.12, 0.09, 0.23, red), 0, 0, 1.8)
    } else {
      this.blade.scale.set(0.123, 0.045, 0.31)
      part(this.weapon, this.blade, 0, 0, 1.42)
      part(this.weapon, this.blade.clone(), 0, 0, -1.42)
      for (const end of [-1, 1]) part(this.weapon, block(0.105, 0.085, 0.22, red), 0, 0, end * 1.19)
      const grip = part(this.weapon, solid(new T.CylinderGeometry(0.053, 0.053, 0.42, 8), 0x2c3030))
      grip.rotation.x = Math.PI / 2
    }
    if (boss) this.root.scale.setScalar(2.28)
    else
      this.root.traverse((o) => {
        if (o instanceof T.Mesh && o.material instanceof T.MeshStandardMaterial)
          this.costume.set(o.material, o.material.color.clone())
      })
  }
  pose({ action: a, age: t, stride, fury, carrying, settle = 0, leap, awakened, insight }: Pose) {
    const mode = insight ? 2 : awakened ? 1 : 0
    if (this.costumeMode !== mode) {
      this.costumeMode = mode
      for (const [material, color] of this.costume) {
        material.color.copy(color)
        if (mode) material.color.lerp(mode === 1 ? this.ember : this.azure, mode === 1 ? 0.83 : 0.78)
      }
    }
    const walk = a === 'walk' || a === 'dash' ? Math.sin(stride * (a === 'dash' ? 0.33 : 0.2)) : 0
    this.hips.position.set(0, 0.9 + Math.abs(walk) * 0.055, 0)
    this.hips.rotation.set(0, 0, 0)
    this.trunk.rotation.set(0.08, -0.18, 0)
    this.weapon.rotation.set(-0.23, -0.32, 0.1)
    this.arms[0].rotation.set(-0.67 + walk * 0.22, 0, -0.2)
    this.arms[1].rotation.set(-0.42, 0, 0.12)
    this.scarf.rotation.set(0.29 + Math.abs(walk) * 0.22, 0, walk * 0.1)
    this.legs[0].rotation.x = walk * 0.65 + 0.1
    this.legs[1].rotation.x = -walk * 0.65 - 0.12
    if (isAttack(a)) {
      const m = tuning.moves[a],
        w = clamp(t / Math.max(1, m.wind), 0, 1)
      const strike = clamp((t - m.wind) / Math.max(1, m.active - 1), 0, 1),
        follow = clamp((t - m.wind - m.active) / Math.max(1, m.recovery), 0, 1)
      // The first active tick is contact. Hitstop must hold the extended pose.
      const snap = Math.max(1, Math.min(3, m.wind * 0.4))
      const entry = clamp((t - m.wind + snap) / snap, 0, 1)
      const arc = 0.82 * entry * entry + 0.18 * Math.sin((strike * Math.PI) / 2),
        relax = 1 - follow * 0.75
      this.hips.position.y -= 0.17 * w * (1 - arc)
      if (a === 'heavy4') {
        this.hips.rotation.y =
          t < m.wind ? -w * 1.6 : -1.6 + ((t - m.wind) * Math.PI * 2) / Math.max(1, m.interval)
        this.trunk.rotation.x = 0.14
        this.trunk.rotation.z = -0.1 * w
        this.scarf.rotation.x = 1.22 * w
        this.arms[1].rotation.set(-0.48, 0, 0.68 * w)
        this.arms[0].rotation.set(-1.08, 0, -0.55 * w)
        this.aim(0.94, -0.12 * (1 - w), 0.34)
      } else if (a === 'heavy3') {
        const f = ((t - m.wind) * Math.PI) / Math.max(1, m.interval)
        this.trunk.rotation.y = 0.26 * Math.sin(2 * f)
        this.aim(0.57 * Math.sin(2 * f) * w, 0.82 * Math.sin(f) * w, 1)
      } else if (a === 'heavy2' || a === 'spinFinish') {
        const turn = clamp((t - m.wind + 3) / (m.active + 3), 0, 1)
        this.hips.rotation.y = -1.6 * w + turn * Math.PI * 2 - follow * 1.1
        this.hips.position.y -= 0.13 * w * relax
        this.trunk.rotation.x = 0.19 * relax
        this.arms[1].rotation.set(-0.74, 0, 0.63 * relax)
        this.arms[0].rotation.set(-1.3, 0, -0.5 * relax)
        this.scarf.rotation.x = 1.25 * w * relax
        const jump = leap ? Math.sin(Math.PI * clamp(t / (m.wind + m.active), 0, 1)) : 0
        this.hips.position.y += jump * 1.25
        if (leap) this.legs.forEach((leg) => (leg.rotation.x = -jump * 1.1))
        this.aim(1, -jump * (t >= m.wind ? 0.75 : -0.45), 0.17)
      } else if (a === 'fury' || a === 'heavy1' || a === 'dashSmash') {
        const force = a === 'fury' ? 1 : 0.72
        this.hips.position.z = (-0.32 * w + 0.73 * arc) * force * relax
        this.hips.position.y -= 0.18 * arc * force * relax
        this.trunk.rotation.x = (-0.42 * w + 1.02 * arc) * force * relax
        this.arms[1].rotation.x = -0.42 - arc * 0.85 * relax
        this.arms[0].rotation.x = -0.9 - 0.74 * arc * relax
        this.legs[0].rotation.x = -0.95 * arc * force * relax
        this.legs[1].rotation.x = 0.85 * arc * force * relax
        this.scarf.rotation.x = 0.33 + arc * 0.95 * force
        this.aim(-0.13 * (1 - arc), 0.14 * (1 - arc), 1)
      } else if (a === 'light3') {
        const first = (1 - Math.abs(arc * 2 - 1)) * (1 - strike)
        const swap = clamp((strike - 0.14) / 0.61, 0, 1) * Math.PI
        this.hips.position.z = (first * 0.35 + strike * 0.5) * relax
        this.trunk.rotation.set((0.15 + arc * 0.5) * relax, Math.cos(swap) * 0.62, 0)
        this.arms[1].rotation.x = -0.7 - 0.95 * Math.max(first, strike) * relax
        this.arms[0].rotation.x = -0.77 - 0.76 * first
        this.legs[0].rotation.x = -0.78 * arc
        this.legs[1].rotation.x = 0.68 * arc
        this.aim(Math.sin(swap) * 0.7, Math.sin(swap) * 0.43, Math.cos(swap))
      } else if (a === 'light4') {
        const raise = Math.sin(Math.PI * clamp(t / (m.wind + 2), 0, 1))
        this.hips.position.y += 0.48 * raise
        this.hips.position.z += 0.46 * arc * relax
        this.trunk.rotation.set(-0.36 * w + 0.95 * arc * relax, -0.42 * w, -0.12 * arc)
        this.arms[1].rotation.x = -0.76 - 1.55 * w * (1 - arc)
        this.legs[0].rotation.x = -1.12 * raise + 0.4 * arc
        this.legs[1].rotation.x = 0.8 * raise - 0.86 * arc
        const chop = -1.8 * w + 2.75 * arc
        this.aim(0.17 * relax, -Math.sin(chop), Math.cos(chop))
      } else {
        const dir = a === 'light2' ? -1 : 1
        this.trunk.rotation.y = dir * (-1.18 * w + 2.64 * arc) * relax
        this.hips.rotation.y = dir * (-0.29 * w + 0.52 * arc)
        this.hips.position.z = 0.37 * arc * relax
        this.legs[0].rotation.x = -0.93 * arc * relax
        this.legs[1].rotation.x = 0.71 * arc * relax
        this.arms[0].rotation.x = -0.8 - 0.48 * arc
        this.aim(
          Math.sin((-1.37 * w + 2.77 * arc) * relax),
          dir * (0.35 * (1 - arc) - 0.12 * arc),
          dir * Math.cos((-1.37 * w + 2.77 * arc) * relax),
        )
        if (a === 'slam') {
          this.weapon.rotation.x = -1.65 * w + 1.65 * arc
        }
      }
      if (settle) {
        this.hips.rotation.y += settle * 0.57
        this.trunk.rotation.x += settle * 0.1
        this.arms[1].rotation.z *= 1 - settle
      }
    } else if (a === 'dash') {
      this.trunk.rotation.x = 0.51
      this.legs[0].rotation.x = 1.12 * walk
      this.legs[1].rotation.x = -1.12 * walk
      this.arms[0].rotation.x = -0.75 - 0.52 * walk
      this.scarf.rotation.x = 1.16
      this.aim(0.71, 0.08, -0.65)
    } else if (a === 'roll') {
      this.hips.position.y = 0.67
      this.hips.rotation.x = (Math.PI * 2 * t) / tuning.player.rollTicks
      this.trunk.rotation.x = 0.85
      this.legs.forEach((l) => (l.rotation.x = -1.25))
    } else if (a === 'flinch' || a === 'down') {
      this.hips.rotation.x = a === 'down' ? -1.45 : -0.43
      this.hips.position.y = a === 'down' ? 0.35 : 0.76
    }
    if (carrying || a === 'lift') this.arms.forEach((s) => (s.rotation.x = -1.8))
    const mat = this.blade.material as T.MeshStandardMaterial
    mat.emissive.setHex(
      insight ? 0x2178b6 : awakened ? 0x620e10 : fury || a === 'fury' ? 0xffb643 : 0x000000,
    )
  }
  // Direction in pelvis space. Counter-rotate the hand so the blade plane stays level.
  private aim(x: number, y: number, z: number) {
    this.armFrame.copy(this.trunk.quaternion).multiply(this.arms[1].quaternion).invert()
    this.direction.set(x, y, z).normalize()
    this.localAim.setFromUnitVectors(this.axis, this.direction)
    this.weapon.quaternion.copy(this.armFrame).multiply(this.localAim)
  }
}
