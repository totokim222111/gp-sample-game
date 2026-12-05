import * as T from 'three'
import type { Boss } from '../entities/boss/boss'
import { Lancer, block, solid } from './model'

function attach<TObject extends T.Object3D>(parent: T.Object3D, obj: TObject, x: number, y: number, z: number) {
  parent.add(obj)
  obj.position.set(x, y, z)
  obj.castShadow = true
  return obj
}
const tell = (b: Boss) => b.state === 'wind' ? Math.min(1, b.age / Math.max(1, b.wind)) : 0
export const breathPose = (b: Boss) => b.breath ? Math.sin(Math.PI * b.age / b.breath) ** 2 : 0

export class StalkerSkin {
  get torso() { return this.fighter.trunk }
  private fighter = new Lancer()
  root = this.fighter.root
  constructor() {
    const f = this.fighter
    this.root.scale.set(0.98, 1.3, 1.08)
    f.weapon.visible = false
    // Dark violet cloth and pale steel keep the duelist legible beside the spear fighter.
    const costume = new Map([[0xc8c2a9, 0x7d7189], [0xa54830, 0x443852], [0x263c40, 0x2d303b]])
    this.root.traverse((part) => {
      if (!(part instanceof T.Mesh) || !(part.material instanceof T.MeshStandardMaterial)) return
      const color = costume.get(part.material.color.getHex())
      if (color !== undefined) part.material.color.setHex(color)
    })
    for (const [i, arm] of f.arms.entries()) {
      const hand = attach(arm, new T.Group(), 0, -0.4, 0.12)
      hand.rotation.z = i ? -0.16 : 0.16
      attach(hand, block(0.08, 0.1, 0.3, 0x5c3c31), 0, 0, 0)
      attach(hand, block(0.32, 0.06, 0.065, 0xb59f70), 0, 0, 0.15)
      const blade = attach(hand, solid(new T.OctahedronGeometry(1), 0xd6e3dc), 0, 0.02, 0.79)
      blade.scale.set(0.11, 0.052, 0.78)
    }
  }
  pose(b: Boss) {
    const f = this.fighter, t = tell(b), striking = b.state === 'active'
    f.pose({ action: b.state === 'chase' ? 'walk' : 'idle', age: b.age, stride: b.age * 1.7, fury: false })
    const low = b.mode === 'pass' || b.mode === 'leap'
    f.hips.position.y = b.poise.groggy ? 0.53 : 0.9 - (low ? 0.37 : 0.15) * t
    f.trunk.rotation.x = b.poise.groggy ? 0.72 : (low ? 0.65 : 0.18) * t
    const hand = b.combo % 2 ? -1 : 1
    f.trunk.rotation.y = hand * (striking ? 1.02 : -0.86 * t)
    f.arms.forEach((arm, i) => {
      const side = i ? 1 : -1
      if (b.mode === 'parry' && b.state === 'wind') arm.rotation.set(-1.05, side * -0.65, side * -0.9)
      else if (b.state === 'wind' || striking) {
        arm.rotation.set(striking ? -0.8 : -0.46 + t * 0.7, side * (striking ? -0.9 : 1.18 * t), side * (0.4 + t * 0.55))
      }
    })
    f.trunk.rotation.x += 0.14 * breathPose(b)
  }
}

export class BehemothSkin {
  root = new T.Group()
  private trunk = attach(this.root, new T.Group(), 0, 1.65, 0)
  get torso() { return this.trunk }
  private head = attach(this.trunk, new T.Group(), 0, 0.04, 1.63)
  private legs: T.Group[] = []
  constructor() {
    const hide = 0x5b5248, mane = 0x393e38, horn = 0xd5c59c, hoof = 0x33332c
    const mass = (parent: T.Group, x: number, y: number, z: number, w: number, h: number, l: number, color: number) => {
      const mesh = attach(parent, solid(new T.IcosahedronGeometry(1, 1), color), x, y, z)
      mesh.scale.set(w, h, l)
      return mesh
    }
    mass(this.trunk, 0, 0, -0.25, 1.12, 1.04, 2.12, hide)
    mass(this.trunk, 0, 0.15, 0.93, 1.23, 1.13, 1.2, mane)
    mass(this.trunk, 0, -0.08, -1.47, 1, 0.93, 1.15, hide)
    mass(this.head, 0, -0.03, 0.31, 0.81, 0.75, 0.88, mane)
    mass(this.head, 0, -0.33, 0.91, 0.59, 0.41, 0.47, hide)
    for (const side of [-1, 1]) {
      const base = attach(this.head, solid(new T.ConeGeometry(0.32, 1.35, 7), horn), side * 0.83, 0.25, 0.72)
      base.rotation.set(0.95, 0, -side * 0.67)
      const tip = attach(this.head, solid(new T.ConeGeometry(0.17, 0.87, 7), 0xeee1bd), side * 1.17, 0.68, 1.08)
      tip.rotation.set(0.54, 0, side * 0.24)
      mass(this.head, side * 0.62, 0.17, 0.71, 0.12, 0.09, 0.12, 0xe99c4c)
      for (const z of [-1.4, 1.11]) {
        const leg = attach(this.trunk, new T.Group(), side * 0.72, -0.33, z)
        this.legs.push(leg)
        mass(leg, 0, -0.36, 0, 0.39, 0.71, 0.48, hide)
        attach(leg, block(0.43, 0.53, 0.48, mane), 0, -0.91, 0)
        attach(leg, block(0.56, 0.28, 0.7, hoof), 0, -1.19, 0.08)
      }
    }
  }
  pose(b: Boss, alpha: number) {
    const wind = tell(b), t = b.age + alpha * b.actionTempo, rush = b.mode === 'rush', stomp = b.mode === 'stomp'
    const striking = b.state === 'active'
    const charging = rush && striking
    this.trunk.position.y = b.poise.groggy ? 1.12 : 1.65 + (stomp ? 0.43 * wind : 0)
    this.trunk.rotation.x = b.poise.groggy ? 0.16 : (rush ? 0.16 : stomp ? -0.27 : 0) * wind
    this.head.rotation.x = b.poise.groggy ? 0.65 : b.mode === 'horn' && striking ? -0.9
      : b.mode === 'bellow' ? -0.72 * wind : 0.65 * wind
    this.trunk.position.y -= 0.12 * breathPose(b)
    this.legs.forEach((leg, i) => {
      const phase = i === 1 || i === 2 ? Math.PI : 0
      let swing = b.state === 'chase' || charging ? Math.sin(t * (charging ? 0.52 : 0.22) + phase) * 0.43 : 0
      if (rush && wind && i === 1) swing = Math.sin(t * 0.49) * 0.67
      if (b.mode === 'kick' && i % 2 === 0) swing = striking ? 1.35 : -0.63 * wind
      leg.rotation.x = swing
    })
  }
}
