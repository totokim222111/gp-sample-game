import { type Vec } from '../core/math'
import type { Shape } from '../data/moves'
export interface Area {
  shape: Shape
  reach: number
  width: number
  angle: number
}
export function overlaps(origin: Vec, yaw: number, area: Area, p: Vec, r = 0) {
  const x = p.x - origin.x,
    z = p.z - origin.z,
    d = Math.hypot(x, z)
  const forward = x * Math.sin(yaw) + z * Math.cos(yaw),
    side = x * Math.cos(yaw) - z * Math.sin(yaw)
  if (area.shape === 'box')
    return forward >= -r && forward <= area.reach + r && Math.abs(side) <= area.width / 2 + r
  if (d > area.reach + r) return false
  if (area.shape === 'ring') return d + r >= area.reach - area.width
  if (area.shape === 'circle' || d <= r) return true
  return (
    Math.acos(Math.min(1, Math.max(-1, forward / d))) <=
    (area.angle * Math.PI) / 360 + Math.asin(Math.min(1, r / d))
  )
}
export class Grid<T extends { pos: Vec }> {
  private cells = new Map<number, T[]>()
  constructor(readonly size = 4) {}
  private key(x: number, z: number) {
    return (x + 1024) * 4096 + z + 1024
  }
  build(items: Iterable<T>) {
    for (const cell of this.cells.values()) cell.length = 0
    for (const item of items) {
      const key = this.key(Math.floor(item.pos.x / this.size), Math.floor(item.pos.z / this.size))
      let cell = this.cells.get(key)
      if (!cell) {
        cell = []
        this.cells.set(key, cell)
      }
      cell.push(item)
    }
  }
  *near(p: Vec, r: number) {
    for (let x = Math.floor((p.x - r) / this.size); x <= Math.floor((p.x + r) / this.size); x++)
      for (let z = Math.floor((p.z - r) / this.size); z <= Math.floor((p.z + r) / this.size); z++) {
        const cell = this.cells.get(this.key(x, z))
        if (cell) yield* cell
      }
  }
}
