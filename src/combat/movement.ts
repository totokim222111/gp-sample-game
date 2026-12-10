import { angleDelta, distance, facing, type Vec } from '../core/math'

export function stepDistance(age: number, wind: number, total: number, length: number) {
  const peak = Math.max(0, Math.min(total - 1, wind - 1))
  const weight = age <= peak ? (age + 1) / (peak + 1) : (total - age) / (total - peak)
  return (length * weight) / ((total + 1) / 2)
}

export interface AimTarget {
  pos: Vec
  boss: boolean
}
export function furyYaw(
  from: Vec,
  look: number,
  move: Vec,
  targets: Iterable<AimTarget>,
  range: number,
  angle: number,
) {
  // A direction held on the stick or the keys decides the rush outright; auto-aim only helps a neutral stick.
  if (move.x || move.z) return Math.atan2(move.x, move.z)
  let closest: AimTarget | undefined
  let best = Infinity
  for (const target of targets) {
    const length = distance(from, target.pos)
    if (length <= 1e-6 || length > range) continue
    if (Math.abs(angleDelta(look, facing(from, target.pos))) > (angle * Math.PI) / 360) continue
    if (!closest || (target.boss && !closest.boss) || (target.boss === closest.boss && length < best)) {
      closest = target
      best = length
    }
  }
  if (closest) return facing(from, closest.pos)
  return move.x || move.z ? Math.atan2(move.x, move.z) : look
}
