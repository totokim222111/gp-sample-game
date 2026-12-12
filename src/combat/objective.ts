import type { Game } from '../core/game'
import type { Enemy } from '../entities/enemy'
import { angleDelta, distance, facing, offset, type Vec } from '../core/math'
import { contactDistance } from '../entities/projectiles'
import { walkable } from '../world/obstacles'

/** Unlike reinforcements, a gate keeper enters in the player's view with a clear approach.
 * Try both sides and progressively wider angles if a wall or column blocks the entrance. */
export function approachPoint(player: Vec, yaw: number, side: number, obstacles: Game['columns']) {
  let spare: Vec | undefined
  for (const turn of [.32, -.32, 0, .62, -.62, 1, -1, 1.45, -1.45, 1.95, -1.95, 2.5, -2.5, Math.PI]) {
    for (const radius of [13, 11, 15, 9]) {
      const pos = offset(player, yaw + turn * side, radius)
      if (!walkable(pos, 1.2, obstacles)) continue
      spare ??= pos
      if (!obstacles.some(o => Number.isFinite(contactDistance(player, pos, o.pos, o.radius + .45)))) return pos
    }
  }
  return spare
}

/** Stable gate target first. A boss escort and a straggler also work with the same camera shortcut. */
export function priorityMini(g: Game) {
  if (g.progress.mini && g.progress.mini.hp > 0) return g.progress.mini
  return g.enemies.find(e => e.hp > 0 && e.definition?.role === 'mini')
}
export function lookTarget(g: Game): Enemy | undefined {
  const primary = priorityMini(g) ?? g.boss ?? (g.spirits.treasure?.hp ? g.spirits.treasure : undefined)
  if (primary) return primary
  if (g.progress.phase !== 'cleanup') return
  let nearest: Enemy | undefined, best = Infinity
  for (const e of g.normalEnemies) {
    const gap = distance(g.player.pos, e.pos)
    if (gap < best) { nearest = e; best = gap }
  }
  return nearest
}

// Camera forward is +Z and screen-right is -X. Never project a point behind
// the near plane to infer its bearing, since the projection flips sign there.
export function bearing(player: Vec, cameraYaw: number, pos: Vec) {
  return -angleDelta(cameraYaw, facing(player, pos))
}
