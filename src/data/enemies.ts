import type { Grade } from '../combat/player'
import type { Area } from '../combat/geometry'
import type { growth } from './upgrades'

export type Movement =
  | { kind: 'chase' }
  | { kind: 'keepDistance'; minRange: number; maxRange?: number }
  | { kind: 'screenRanged'; search: number; lead: number }
  | { kind: 'formation'; spacing: number; turn: number; min: number; max: number; stagger: number }
export interface Blast {
  radius: number
  damage: number
  friendly: number
}
export interface Zone {
  type: 'net' | 'fire'
  radius: number
  duration: number
  damage: number
  friendly: number
}
export type Trait =
  | { kind: 'frontGuard'; angle: number; reduction: number; brokenTicks: number; brokenDamage: number }
  | { kind: 'ignoreLight'; grounded: boolean }
  | { kind: 'deathBlast'; delay: number; blast: Blast }
  | { kind: 'aura'; radius: number; bonus: number; silence: number; deathStagger: number; beat: number }
  | { kind: 'sideVulnerability'; angle: number; bonus: number }
  | { kind: 'enrage'; threshold: number; speed: number; wind: number }

export interface EnemyAttack {
  superArmor?: boolean
  wind: number
  active: number
  cool: number
  area: Area
  grade: Grade
  damage: number
  shotSpeed?: number
  breaksColumns?: boolean
  push?: number
  followUp?: number
  reach?: number
  minRange?: number
  charge?: { speed: number; lock: number; stun: number }
  ignite?: Blast
  zone?: Zone
}
export interface EnemyDefinition {
  armored?: boolean
  armorThresholds?: Partial<ArmorThresholds>
  role: 'normal' | 'mini'
  stats: {
    hp: number
    speed: number
    radius: number
    xp: number
    score: number
    poise: number
    groggy: number
  }
  movement: Movement
  attacks: EnemyAttack[]
  traits: Trait[]
  drop?: keyof Pick<typeof growth, 'gruntDrop' | 'throwerDrop' | 'armoredDrop'>
  weight: number
  firstAct?: number
  maxAlive?: number
  ranged?: boolean
}
const melee = (shape: Area['shape'], reach: number, width = 0, angle = 0): Area => ({
  shape,
  reach,
  width,
  angle,
})
const normalStats = (hp: number, speed: number, xp: number, score: number, radius = 0.35) => ({
  hp,
  speed,
  xp,
  score,
  radius,
  poise: 0,
  groggy: 0,
})
const powderBlast = { radius: 3.5, damage: 260, friendly: 400 }
const defineEnemy = (definition: EnemyDefinition) => definition
const mini = (hp: number, speed: number, radius: number, xp: number, poise: number, groggy: number, attacks: EnemyAttack[]) =>
  defineEnemy({
    role: 'mini', weight: 1, drop: 'armoredDrop',
    stats: { hp, speed, radius, xp, score: 500, poise, groggy },
    movement: { kind: 'chase' }, attacks, traits: [],
  })
export const miniRules = {
  mace: { sweepGap: 30, chainAscension: 5, pullStop: 2, pullWind: 24 },
  houndmaster: { packSize: 3, speedFactor: 1.3, whipGap: 18, rageRest: 40 },
  hound: { slowTicks: 90, slowFactor: 0.7, leapTicks: 12, commandedDamage: 90, commandedRest: 60 },
  tower: { shieldHp: 800, propFactor: 3, collisionDamage: 300, collisionGroggy: 120 },
  gunner: { setup: 90, panic: 60, reinstall: 180, rounds: 3, interval: 30, friendly: 400, barrelSpeed: 14, blastRadius: 2.5 },
}
export const enemies = {
  grunt: defineEnemy({
    role: 'normal',
    weight: 9,
    drop: 'gruntDrop',
    stats: { hp: 130, speed: 3.4, radius: 0.35, xp: 1, score: 10, poise: 0, groggy: 0 },
    movement: { kind: 'chase' },
    attacks: [
      {
        wind: 36,
        active: 6,
        cool: 90,
        area: { shape: 'box', reach: 1.6, width: 1.05, angle: 0 },
        grade: 'weak',
        damage: 40,
      },
    ],
    traits: [],
  }),
  thrower: defineEnemy({
    ranged: true,
    role: 'normal',
    weight: 1,
    drop: 'throwerDrop',
    stats: { hp: 200, speed: 3, radius: 0.35, xp: 3, score: 20, poise: 0, groggy: 0 },
    movement: { kind: 'keepDistance', minRange: 12 },
    attacks: [
      {
        wind: 48,
        active: 1,
        cool: 210,
        area: { shape: 'box', reach: 18, width: 0.09, angle: 0 },
        grade: 'medium',
        damage: 90,
        shotSpeed: 24,
      },
    ],
    traits: [],
  }),
  shield: defineEnemy({
    role: 'normal',
    weight: 2,
    drop: 'gruntDrop',
    stats: normalStats(260, 2.8, 3, 20, 0.43),
    movement: { kind: 'screenRanged', search: 10, lead: 2.2 },
    traits: [{ kind: 'frontGuard', angle: 120, reduction: 0.8, brokenTicks: 120, brokenDamage: 0.5 }],
    attacks: [
      { wind: 30, active: 6, cool: 120, area: melee('box', 2, 1.3), grade: 'weak', damage: 50, push: 1 },
    ],
  }),
  charger: defineEnemy({
    role: 'normal',
    weight: 1,
    drop: 'gruntDrop',
    stats: normalStats(220, 3.2, 3, 25),
    movement: { kind: 'chase' },
    traits: [],
    attacks: [
      {
        wind: 54,
        active: 60,
        cool: 240,
        area: melee('box', 14, 1.4),
        minRange: 8,
        grade: 'medium',
        damage: 110,
        charge: { speed: 14, lock: 12, stun: 90 },
      },
    ],
  }),
  powder: defineEnemy({
    role: 'normal',
    weight: 1,
    drop: 'gruntDrop',
    stats: normalStats(150, 4.2, 3, 25),
    movement: { kind: 'chase' },
    traits: [{ kind: 'deathBlast', delay: 120, blast: powderBlast }],
    attacks: [
      {
        wind: 72,
        active: 1,
        cool: 0,
        area: melee('circle', 3.5),
        reach: 2.5,
        grade: 'strong',
        damage: 260,
        ignite: powderBlast,
      },
    ],
  }),
  net: defineEnemy({
    role: 'normal',
    weight: 1,
    drop: 'throwerDrop',
    ranged: true,
    stats: normalStats(180, 3, 3, 20),
    movement: { kind: 'keepDistance', minRange: 7, maxRange: 11 },
    traits: [],
    attacks: [
      {
        wind: 48,
        active: 1,
        cool: 300,
        area: melee('circle', 2.2),
        reach: 11,
        grade: 'weak',
        damage: 0,
        zone: { type: 'net', radius: 2.2, duration: 180, damage: 0, friendly: 0 },
      },
    ],
  }),
  drummer: defineEnemy({
    role: 'normal',
    weight: 0.5,
    firstAct: 2,
    maxAlive: 2,
    drop: 'gruntDrop',
    stats: normalStats(160, 2.6, 5, 40),
    movement: { kind: 'keepDistance', minRange: 14, maxRange: 18 },
    traits: [{ kind: 'aura', radius: 12, bonus: 0.3, silence: 60, deathStagger: 30, beat: 60 }],
    attacks: [],
  }),
  berserker: defineEnemy({
    role: 'normal',
    weight: 1,
    firstAct: 2,
    drop: 'gruntDrop',
    stats: normalStats(650, 4, 6, 50, 0.49),
    movement: { kind: 'chase' },
    traits: [
      { kind: 'ignoreLight', grounded: true },
      { kind: 'enrage', threshold: 0.4, speed: 5, wind: 18 },
    ],
    attacks: [
      {
        wind: 24,
        active: 6,
        cool: 120,
        area: melee('sector', 2.4, 0, 120),
        grade: 'medium',
        damage: 100,
        followUp: 14,
      },
    ],
  }),
  oil: defineEnemy({
    role: 'normal',
    weight: 1,
    drop: 'throwerDrop',
    ranged: true,
    stats: normalStats(180, 3, 3, 25),
    movement: { kind: 'keepDistance', minRange: 9, maxRange: 13 },
    traits: [],
    attacks: [
      {
        wind: 54,
        active: 1,
        cool: 360,
        area: melee('circle', 3),
        reach: 13,
        grade: 'weak',
        damage: 60,
        zone: { type: 'fire', radius: 3, duration: 360, damage: 60, friendly: 40 },
      },
    ],
  }),
  pike: defineEnemy({
    role: 'normal',
    weight: 0.6,
    firstAct: 2,
    drop: 'gruntDrop',
    stats: normalStats(240, 2.4, 4, 30),
    movement: { kind: 'formation', spacing: 1.5, turn: Math.PI / 3, min: 3, max: 5, stagger: 12 },
    traits: [{ kind: 'sideVulnerability', angle: 120, bonus: 0.3 }],
    attacks: [
      { wind: 42, active: 6, cool: 150, area: melee('box', 4.6, 0.8), grade: 'medium', damage: 120 },
    ],
  }),
  armored: defineEnemy({
    armored: true,
    role: 'mini',
    weight: 1,
    drop: 'armoredDrop',
    stats: { hp: 2600, speed: 2.2, radius: 0.72, xp: 15, score: 500, poise: 300, groggy: 180 },
    movement: { kind: 'chase' },
    attacks: [
      {
        wind: 54,
        active: 7,
        cool: 100,
        area: { shape: 'circle', reach: 2.6, width: 0, angle: 360 },
        grade: 'strong',
        damage: 220,
        breaksColumns: true,
      },
      {
        wind: 36,
        active: 7,
        cool: 100,
        area: { shape: 'sector', reach: 3, width: 0, angle: 160 },
        grade: 'medium',
        damage: 150,
        breaksColumns: true,
      },
    ],
    traits: [],
  }),
  mace: mini(3200, 2.4, 0.79, 22, 350, 180, [
    { superArmor: true, wind: 66, active: 8, cool: 40, area: melee('circle', 5), grade: 'strong', damage: 200 },
    { superArmor: true, wind: 48, active: 1, cool: 90, area: melee('box', 6, 1.6), grade: 'strong', damage: 240 },
    { wind: 40, active: 1, cool: 50, area: melee('box', 9, 1), grade: 'medium', damage: 80 },
  ]),
  houndmaster: mini(2200, 3, 0.65, 20, 250, 150, [
    { wind: 36, active: 1, cool: 30, area: melee('box', 7, 1), grade: 'medium', damage: 130 },
    { wind: 48, active: 1, cool: 60, area: melee('circle', 4), reach: 10, grade: 'medium', damage: 90 },
  ]),
  tower: mini(3000, 2.2, 0.85, 25, 400, 200, [
    { superArmor: true, wind: 48, active: 1, cool: 40, area: melee('box', 10, 2.4), grade: 'strong', damage: 220, charge: { speed: 18, lock: 12, stun: 120 } },
    { wind: 40, active: 1, cool: 45, area: melee('sector', 5, 0, 150), grade: 'medium', damage: 150 },
    { wind: 24, active: 1, cool: 50, area: melee('sector', 2.5, 0, 150), grade: 'medium', damage: 110, push: 1 },
    { wind: 30, active: 1, cool: 50, area: melee('box', 4, 1), grade: 'strong', damage: 200 },
  ]),
  gunner: mini(1800, 3.2, 0.59, 18, 200, 150, [
    { wind: 78, active: 1, cool: 150, area: melee('circle', 3), grade: 'strong', damage: 240 },
    { wind: 30, active: 24, cool: 0, area: melee('box', 8, 0.68), reach: 5, grade: 'strong', damage: 200 },
  ]),
  hound: defineEnemy({
    role: 'normal', weight: 0, movement: { kind: 'chase' }, traits: [],
    stats: normalStats(350, 6.5, 0, 0, 0.42),
    attacks: [{ wind: 18, active: 12, cool: 45, area: melee('box', 4, 0.9), grade: 'weak', damage: 60 }],
  }),
  mortar: defineEnemy({
    role: 'normal', weight: 0, movement: { kind: 'chase' }, traits: [],
    stats: normalStats(600, 0, 0, 0, 0.57), attacks: [],
  }),
}
export type EnemyKind = keyof typeof enemies
export const enemyKinds = Object.keys(enemies) as EnemyKind[]
export const miniNames = {
  armored: '철갑병', mace: '철퇴병', houndmaster: '사냥개 조련사', tower: '탑방패 대장', gunner: '포격 기술자',
}
export function spawnSize(kind: EnemyKind) {
  if (kind === 'houndmaster') return 1 + miniRules.houndmaster.packSize
  return kind === 'gunner' ? 2 : 1
}
export const director = {
  initial: 30,
  growth: 0.4,
  cap: 140,
  spawnMin: 22,
  spawnMax: 30,
  spawnRate: 2.8,
  wavePeriod: 60,
  waveLength: 15,
  rangedStart: 0,
  attackers: 6,
}
import type { ArmorThresholds } from '../combat/impact'
