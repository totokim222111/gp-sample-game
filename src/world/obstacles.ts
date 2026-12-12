import { stagePillars } from './layout'
import { courtRadius, pillarRadius } from './scenery'
import { tuning } from '../data/tuning'
import { constrain, distance, offset, type Vec } from '../core/math'
import { contactDistance } from '../entities/projectiles'
export const makeColumns = (id=1) =>
  stagePillars(id).map((pos) => ({ pos: { ...pos }, radius: pillarRadius, hp: tuning.props.pillarHp }))
export function slide(p: Vec, r: number, obstacles: { pos: Vec; radius: number }[]) {
  for (const o of obstacles) {
    const x = p.x - o.pos.x,
      z = p.z - o.pos.z,
      reach = r + o.radius
    if (Math.abs(x) >= reach || Math.abs(z) >= reach) continue
    const d = Math.hypot(x, z),
      gap = reach - d
    if (gap > 0) {
      p.x += d ? (gap * x) / d : gap
      p.z += d ? (gap * z) / d : 0
    }
  }
  constrain(p, courtRadius - r)
}

type Obstacle = { pos: Vec; radius: number }

export function walkable(p: Vec, radius: number, obstacles: Obstacle[]) {
  return Math.hypot(p.x, p.z) <= courtRadius - radius + 0.05 &&
    obstacles.every((o) => distance(p, o.pos) >= radius + o.radius - 0.05)
}

export function recoverySpawn(player: Vec, yaw: number, radius: number, obstacles: Obstacle[], visible?: (p: Vec) => boolean) {
  const { spawnMin, spawnMax } = tuning.director
  let fallback: Vec | undefined
  for (const range of [spawnMin, spawnMax, spawnMin * 0.75, spawnMin * 0.5]) {
    for (let i = 0; i < 32; i++) {
      const angle = yaw + Math.PI + i * Math.PI / 16
      const point = offset(player, angle, range)
      if (!walkable(point, radius, obstacles) || (visible ? visible(point) : Math.cos(angle - yaw) > 0.52)) continue
      if (obstacles.every((o) => !Number.isFinite(contactDistance(point, player, o.pos, o.radius + radius))))
        return point
      fallback ??= point
    }
  }
  // In the open courtyard the player can walk around pillars to a clear spawn.
  return fallback
}
