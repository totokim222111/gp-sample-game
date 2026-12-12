import type { Relic } from '../data/relics'
import type { Attack } from '../data/moves'
import type { Vec } from './math'
import type { EnemyKind } from '../data/enemies'
import type { Equipment } from '../progression/equipment'
import type { Spirit } from '../data/apparitions'
export type GameEvent =
  | { kind:'spirit'; id:Spirit; pos:Vec; radius:number }
  | { kind: 'relic'; key: Relic; pos: Vec; radius: number; arcs?: Vec[] }
  | { kind: 'sound'; name: string }
  | { kind: 'hit'; pos: Vec; value: number; crit: boolean; attack: Attack; id: number }
  | { kind: 'armorBreak'; pos: Vec; yaw: number; height: number; id: number }
  | {
      kind: 'burst'
      pos: Vec
      yaw: number
      material: 'stone' | 'wood' | 'body' | 'column'
      actor?: EnemyKind | 'boss'
      playerImpact?: boolean
    }
  | { kind: 'shake'; amount: number; zoom?: boolean }
  | { kind: 'blast'; pos: Vec; radius: number }
  | { kind: 'blur' }
  | { kind: 'bossDeath' }
  | { kind: 'breakthrough' }
  | { kind: 'loot'; item: Equipment }
