import type { BossId } from '../data/bosses'
import type { miniNames } from '../data/enemies'
import type { Enemy } from '../entities/enemy'
import { bossName,keeperName } from '../data/realms'

export type Opponent=BossId|keyof typeof miniNames
export interface Match { id:number, opponent:Opponent, eased:boolean }
export type Practice=Match & {target:Enemy, won?:number}
export const opponents=['breaker','stalker','behemoth','gunner','armored','tower','mace','houndmaster'] as const
export function major(kind:Opponent):kind is BossId {
  return kind==='breaker'||kind==='stalker'||kind==='behemoth'
}
export function opponentName({id,opponent}:Match){
  return major(opponent)?bossName(id,opponent):keeperName(id,opponent)
}
