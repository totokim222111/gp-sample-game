import { Quaternion, Vector3, type Object3D } from 'three'
import type { Enemy } from '../entities/enemy'

const axis = new Vector3()
const world = new Quaternion()

export class HitPose {
  private base = new Quaternion()
  private applied = false
  constructor(private joint?: Object3D, private strength = 1) {}

  reset() {
    if (this.applied) this.joint!.quaternion.copy(this.base)
    this.applied = false
  }

  apply(e: Enemy) {
    const joint = this.joint
    if (!joint) return
    this.base.copy(joint.quaternion)
    const span = e.impactTarget === 'boss' ? 16 : 12
    const t = e.recoil / span
    const elapsed = e.staggerDuration - e.stagger
    const stagger = e.stagger > 0 && e.staggerDuration > 0
      ? Math.sin(elapsed * .39) * .54 * e.stagger / e.staggerDuration : 0
    const recoil = t * t * Math.cos((1 - t) * 6)
    const lean = (recoil + stagger) * this.strength
    if (!lean) return
    joint.getWorldQuaternion(world)
    axis.set(Math.cos(e.recoilYaw), 0, -Math.sin(e.recoilYaw)).applyQuaternion(world.invert())
    joint.rotateOnAxis(axis, lean)
    this.applied = true
  }
}
