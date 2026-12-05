import { isSmash, type Attack } from '../data/moves'
import { tuning } from '../data/tuning'

export type ImpactTarget = 'normal' | 'mini' | 'boss'
export type ArmorThresholds = { single: number; total: number }
export const targetWeight = { normal: 0, mini: 1, boss: 2 }
export const releaseTicks = (stop: number) => Math.floor(stop / 2)

export function impactStop(attack: Attack, crit: boolean, rate = 1, target: ImpactTarget = 'normal') {
  const row = tuning.hitStop[target]
  let stop: number
  if (attack === 'fury') stop = row.fury
  else if (attack === 'slam' || attack === 'toss') stop = row.prop
  else {
    const light = attack.startsWith('light')
    const move = light ? 'light' : attack === 'dashSmash' ? 'heavy1' : attack === 'spinFinish' ? 'heavy2' : attack
    stop = row[move as keyof typeof row] + (crit ? (light ? row.critLight : row.crit) : 0)
  }
  // Eleven full ticks and five half-speed ticks are the longest permitted impact.
  return Math.min(11, Math.round(stop / Math.sqrt(rate)))
}

export function eliteStagger(target: 'mini' | 'boss', attack: Attack, crit: boolean) {
  if (attack === 'fury') return 24
  if (target === 'boss') return crit && isSmash(attack) ? 16 : 0
  if (crit) return 18
  if (attack === 'heavy2' || attack === 'spinFinish') return 14
  return attack === 'heavy1' || attack === 'dashSmash' || attack === 'heavy3' ? 10 : 0
}

export const armorThresholds = (target: ImpactTarget, armored: boolean): ArmorThresholds =>
  target === 'boss' ? { single: armored ? 80 : 70, total: armored ? 220 : 180 } : { single: 50, total: 120 }

export const impactPoise = (poise: number, crit: boolean) => poise * (crit ? 1.5 : 1)

export function impactStagger(attack: Attack, crit: boolean) {
  const f = tuning.feel
  if (attack === 'fury') return f.furyStagger
  if (crit) return f.critStagger
  if (attack === 'slam' || attack === 'toss') return f.propStagger
  if (attack === 'heavy4') return f.spinStagger
  return isSmash(attack) ? f.smashStagger : f.lightStagger
}

export const allowsImpactShake = (attack: Attack) => attack !== 'heavy4' && !attack.startsWith('light')

export function impactShake(attack: Attack, crit: boolean) {
  const f = tuning.feel
  if (!allowsImpactShake(attack)) return 0
  if (attack === 'fury') return f.shakeFury
  if (attack === 'slam' || attack === 'toss') return f.shakeProp
  if (isSmash(attack) && crit) return f.shakeCrit
  return attack === 'heavy2' || attack === 'spinFinish' ? f.shakeHeavy : 0
}
