import { enemies, type EnemyKind } from '../enemies'
import { Breaker } from '../../entities/boss/breaker'
import type { Random } from '../../core/math'
import type { BossId } from '../bosses'
import { Stalker } from '../../entities/boss/stalker'
import { Behemoth } from '../../entities/boss/behemoth'
import { tuning } from '../tuning'

export const bossTypes = { breaker: Breaker, stalker: Stalker, behemoth: Behemoth }
export type { BossId } from '../bosses'
export interface Assault {
  deployment: 'surround' | 'line' | 'screen' | 'column'
  name: string
  groups: { kind: string; count: number }[]
}
function stageCoefficients(id: number) {
  return { hp: 1.72 ** (id - 1), damage: 1.4 ** (id - 1), score: 2 ** (id - 1), xp: 1.6 ** (id - 1) }
}
export interface StageDefinition {
  coefficients: ReturnType<typeof stageCoefficients>
  id: number
  name: string
  map?: string
  normals: string[]
  minis: string[]
  bosses: string[]
  assaults: Assault[]
}
const wave = (
  name: string,
  groups: Record<string, number | (() => number)>,
  deployment: Assault['deployment'],
): Assault => ({
  deployment,
  name,
  groups: Object.entries(groups).map(([kind, count]) => ({
    kind,
    get count() { return typeof count === 'number' ? count : count() },
  })),
})
export const fortress: StageDefinition = {
  coefficients: stageCoefficients(1),
  id: 1,
  name: '무너진 변경 요새',
  map: 'courtyard',
  normals: [
    'grunt',
    'thrower',
    'shield',
    'charger',
    'powder',
    'net',
    'drummer',
    'berserker',
    'oil',
    'pike',
  ],
  minis: ['armored', 'mace', 'houndmaster', 'tower', 'gunner'],
  bosses: ['breaker', 'stalker', 'behemoth'],
  assaults: [
    wave('포위', { grunt: 40 }, 'surround'),
    wave('창벽 전진', { pike: 3 }, 'line'),
    wave('궁수 진형', { shield: 4, thrower: () => tuning.ranged.archerWaveCount }, 'screen'),
    wave('돌격대', { charger: 6 }, 'column'),
    wave('폭파조', { powder: 6, oil: 2 }, 'column'),
    wave('북소리 진군', { drummer: 2, berserker: 4, grunt: 20 }, 'column'),
  ],
}
// Roles share the readable tell, guard and stagger vocabulary across chapters.
// Each region has its own wave composition, formation, terrain and encounter rules.
function frontier(id:number, name:string, map:string, order:EnemyKind[], assaults:Assault[]):StageDefinition {
  return {id, name, map, coefficients:stageCoefficients(id), normals: order,
    minis:fortress.minis.slice(), bosses:fortress.bosses.slice(), assaults}
}
const bowCount=()=>tuning.ranged.archerWaveCount
export const stages: StageDefinition[] = [
  fortress,
  frontier(2, '가라앉은 수로', 'sluice',
    ['grunt','net','thrower','oil','charger','powder','shield','pike','drummer','berserker'], [
      wave('넘치는 파도', { grunt: 34 }, 'surround'),
      wave('침수 그물', { net: 3, grunt: 13 }, 'surround'),
      wave('각갑의 벽', { shield: 4, thrower: bowCount }, 'screen'),
      wave('부서진 수문', { charger: 4, grunt: 12 }, 'column'),
      wave('맹독 소용돌이', { oil: 2, powder: 4, grunt: 6 }, 'surround'),
      wave('심해의 행진', { drummer: 2, pike: 2, berserker: 3 }, 'column'),
    ]),
  frontier(3, '얼어붙은 고갯길', 'pass',
    ['grunt','berserker','thrower','charger','pike','drummer','oil','shield','net','powder'], [
      wave('설원의 사냥', { grunt: 31 }, 'surround'),
      wave('쇄빙 돌격', { charger: 3, grunt: 3 }, 'line'),
      wave('고개의 매복', { shield: 4, net: 3 }, 'screen'),
      wave('울부짖는 무리', { berserker: 6, grunt: 13 }, 'surround'),
      wave('서리 송곳니', { pike: 3, thrower: 3 }, 'line'),
      wave('눈사태', { drummer: 2, powder: 7, oil: 2 }, 'column'),
    ]),
  frontier(4, '불타는 왕도', 'caldera',
    ['grunt','powder','shield','pike','oil','thrower','berserker','charger','drummer','net'], [
      wave('왕도의 최후', { grunt: 44 }, 'surround'),
      wave('검은 성벽', { shield: 4, oil: 3 }, 'screen'),
      wave('불씨의 포위망', { powder: 7, grunt: 11 }, 'surround'),
      wave('용광로의 함성', { drummer: 2, berserker: 5, charger: 3 }, 'column'),
      wave('황실 근위대', { pike: 3, shield: 3 }, 'line'),
      wave('대장장이의 징벌', { net: 2, thrower: 3, charger: 4 }, 'column'),
    ]),
]
export function shuffled<T>(items: T[], random: Random) {
  const result = items.slice()
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random.next() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}
export function formation(stage: StageDefinition, random: Random) {
  const available = (k: string): k is EnemyKind => Object.hasOwn(enemies, k)
  const [basic, ...others] = stage.normals.filter(available)
  const early = shuffled(
    others.filter((k) => (enemies[k].firstAct ?? 1) === 1),
    random,
  )
  const ranged = early.findIndex((k) => enemies[k].ranged)
  if (ranged >= 2) [early[0], early[ranged]] = [early[ranged], early[0]]
  const first = basic ? [basic, ...early.slice(0, 2)] : early.slice(0, 3)
  const all = [
    ...first,
    ...shuffled(
      others.filter((k) => !first.includes(k)),
      random,
    ),
  ]
  const bosses = shuffled(
    stage.bosses.filter((k): k is BossId => Object.hasOwn(bossTypes, k)),
    random,
  )
  return {
    bosses,
    acts: [3, 6, 8, 10].map((count) => {
      const normals = all.slice(0, count)
      return {
        normals,
        minis: shuffled(stage.minis.filter(available), random).slice(0, 2),
        assaults: stage.assaults.filter((w) => w.groups.every((g) => normals.some((k) => k === g.kind))),
      }
    }),
  }
}
// Item tiers are zero-based. Ascension starts one level above the royal capital.
const campaignLevels = [1, 3, 6, 10] as const
export function dropLevel(id: number, ascension: number) {
  return ascension > 0 ? campaignLevels[3] + ascension : campaignLevels[id - 1]
}
export const stageKey = (id: number, ascension: number) => id + '/' + ascension
export function modifiers(id: number, n: number) {
  const stage = stages.find((s) => s.id === id)!
  const base = stage.coefficients
  return {
    hp: base.hp * (1 + 0.18 * n),
    damage: base.damage * (1 + 0.1 * n),
    stageScore: base.score,
    ascensionScore: 1 + 0.25 * n,
    xp: base.xp * (1 + 0.15 * n),
    tier: dropLevel(id, n) - 1,
    ascension: n,
    waveIntervalReduction: n >= 1 ? 10 : 0,
    extraAttackers: n >= 2 ? 2 : 0,
    potion: n >= 8 ? 0.7 : 1,
    speed: n >= 20 ? 1.15 : 1,
    eliteChance: n >= 12 ? 0.15 : n >= 3 ? 0.05 : 0,
    miniElite: n >= 7,
    maxMutations: n >= 12 ? 2 : 1,
  }
}
export const changes: [number, string][] = [
  [1, '파상 공세 50초마다'],
  [2, '동시 공격 +2'],
  [3, '정예 5% · 중간보스 문 40~80 처치'],
  [5, '보스·중간보스 추가 패턴'],
  [7, '중간보스 변이'],
  [8, '물약 드롭 −30%'],
  [10, '보스 추가 패턴 · 중간보스 1체 동반'],
  [12, '정예 15% · 최대 2개 변이'],
  [15, '세 번째 보스전 2체 동시'],
  [20, '적 이동 속도 +15%'],
]
