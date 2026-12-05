import type { EnemyKind } from './enemies'
import type { ArmorThresholds } from '../combat/impact'

type ArmorDefinition = { armored?: boolean; armorThresholds?: Partial<ArmorThresholds> }
const defineBoss = <T extends object>(definition: T & ArmorDefinition): T & ArmorDefinition => definition

export interface BossPopulation {
  rate: number
  cap: number
  duel: boolean
}

interface EncounterRules extends Partial<BossPopulation> {
  escortFrom?: number
  twinFinalFrom?: number
  summonOnRoar?: EnemyKind
}

const ascensionEncounter = { escortFrom: 10, twinFinalFrom: 15 }
export const bossTempo = (ascension: number) => 1 + 0.02 * ascension
export const bossBreath = { min: 30, max: 60, turn: 0.027 }

export const boss = defineBoss({
  armored: true,
  encounter: { ...ascensionEncounter, summonOnRoar: 'grunt' } satisfies EncounterRules,
  name: '성문 파쇄자',
  hp: 24000,
  radius: 1.04,
  height: 4.5,
  poise: 600,
  groggy: 240,
  intro: 120,
  speed: 2.8,
  sweep: { minAscension: 0, wind: 48, active: 8, reach: 6, angle: 180, damage: 260, rest: 50 },
  slam: {
    minAscension: 0,
    wind: 60,
    active: 6,
    reach: 3.5,
    damage: 340,
    rest: 60,
    ringWidth: 1.2,
    ringSpeed: 12,
    ringReach: 14,
    ringDamage: 160,
    ringGap: 20,
  },
  triple: {
    minAscension: 0,
    wind1: 40,
    wind2: 30,
    wind3: 66,
    damage1: 220,
    damage2: 220,
    damage3: 300,
    rest: 70,
  },
  charge: {
    minAscension: 0,
    wind: 54,
    active: 30,
    reach: 18,
    width: 3,
    damage: 300,
    stun: 120,
    rest: 60,
    cooldown: 600,
  },
  second: { threshold: 0.5, roar: 90, summon: 12, faster: 0.15 },
  tripleWave: { minAscension: 5 },
  pillar: { minAscension: 10, wind: 60, active: 1, reach: 4, damage: 320, rest: 60 },
})

export const stalker = defineBoss({
  encounter: { ...ascensionEncounter } satisfies EncounterRules,
  name: '쌍검 추적자', hp: 20000, poise: 500, groggy: 180, speed: 3.8, radius: 0.55, height: 2.56,
  cuts: { minAscension: 0, winds: [36, 24, 24, 24, 24], active: 1, reach: 3.5, angle: 120, damage: 150, rest: 60 },
  feint: { minAscension: 0, winds: [36, 24, 56], active: 1, reach: 3.5, angle: 120, damage: 150, finisher: 220, rest: 64 },
  pass: { superArmor: true, minAscension: 0, wind: 44, active: 12, width: 2, reach: 14, damage: 240, rest: 70, cooldown: 540 },
  leap: { superArmor: true, minAscension: 0, wind: 56, active: 1, reach: 3, damage: 280, rest: 70, cooldown: 600, minDistance: 9 },
  parry: { minAscension: 0, contact: 90, wind: 30, rest: 50 },
  knives: { minAscension: 5, wind: 36, active: 1, count: 5, angle: 64, speed: 20, damage: 90, rest: 50, cooldown: 600 },
  counterLeap: { minAscension: 10, rest: 60 },
})
export const behemoth = defineBoss({
  encounter: { ...ascensionEncounter } satisfies EncounterRules,
  name: '뿔 달린 거수', hp: 28000, poise: 700, groggy: 200, speed: 3.2, radius: 1.2, height: 2.9,
  halfSpine: 1.8,
  rush: { superArmor: true, minAscension: 0, wind: 60, secondWind: 48, active: 48, reach: 30, width: 4, damage: 320, stun: 150, rest: 80, tripleRest: 120, wallLink: 16, cooldown: 480 },
  horn: { minAscension: 0, wind: 40, active: 1, angle: 140, reach: 5, damage: 260, rest: 55 },
  kick: { minAscension: 0, wind: 36, active: 1, angle: 120, reach: 4.5, damage: 180, rest: 50 },
  stomp: { superArmor: true, minAscension: 0, winds: [36, 28, 28], active: 1, reach: 3, damage: 200, rest: 65 },
  bellow: { superArmor: true, minAscension: 0, wind: 50, active: 1, reach: 9, damage: 100, slow: 90, push: 3, rest: 60, cooldown: 840 },
  rocks: { minAscension: 0, count: 6, wind: 60, reach: 2.5, damage: 220 },
  cracks: { minAscension: 5, wind: 120, damage: 200, spacing: 3 },
  turn: { minAscension: 10, angle: 65 },
})
export const bossDefinitions = { breaker: boss, stalker, behemoth }
export type BossId = keyof typeof bossDefinitions

export function encounterRules(id: BossId): EncounterRules {
  return bossDefinitions[id].encounter
}

export function bossPopulation(id: BossId, finalAct: boolean): BossPopulation {
  const rules = encounterRules(id)
  const duel = rules.duel ?? finalAct
  return { duel, rate: duel ? 0 : (rules.rate ?? 0.1), cap: duel ? 0 : (rules.cap ?? 20) }
}
