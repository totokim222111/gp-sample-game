import type { Grade } from '../combat/player'
import { distance, offset, type Vec } from '../core/math'
export function contactDistance(a: Vec, b: Vec, p: Vec, r: number) {
  const dx = b.x - a.x,
    dz = b.z - a.z,
    len = Math.hypot(dx, dz)
  if (distance(a, p) <= r) return 0
  if (!len) return Infinity
  const x = p.x - a.x,
    z = p.z - a.z,
    along = (x * dx + z * dz) / len,
    side = (x * dz - z * dx) / len
  if (Math.abs(side) > r) return Infinity
  const enter = along - Math.sqrt(r * r - side * side)
  return enter >= 0 && enter <= len ? enter : Infinity
}
export interface Obstacle {
  pos: Vec
  radius: number
}
export class Shot {
  prev: Vec
  travel = 0
  dead = false
  constructor(
    public pos: Vec,
    public yaw: number,
    public speed: number,
    public damage: number,
    public grade: Grade = 'medium',
    readonly visual: 'spear' | 'knife' | 'axe' = 'spear',
  ) {
    this.prev = { ...pos }
  }
  step(target: Vec, columns: Obstacle[], hit: () => void) {
    this.prev = { ...this.pos }
    this.pos = offset(this.pos, this.yaw, this.speed / 60)
    this.travel += this.speed / 60
    const victim = contactDistance(this.prev, this.pos, target, 0.4)
    let wall = Infinity
    for (const c of columns) wall = Math.min(wall, contactDistance(this.prev, this.pos, c.pos, c.radius))
    if (Number.isFinite(victim) && victim < wall) {
      hit()
      this.dead = true
    }
    if (Number.isFinite(wall) || this.travel > 56 || Math.hypot(this.pos.x, this.pos.z) > 45)
      this.dead = true
  }
}
