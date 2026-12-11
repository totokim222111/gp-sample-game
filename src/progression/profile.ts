import { rollRelics } from '../data/relics'
import { activeSkills, skills, type Skill } from '../data/skills'
import { maxAscension, stageKey, stages } from '../data/stages'
import { growth, rarities, statKeys, type Stat } from '../data/upgrades'
import {
  emptyEquipped,
  emptyStats,
  itemLevel,
  slotKeys,
  slotKind,
  type Build,
  type Equipment,
  type Item,
  type Slot,
} from './equipment'
import type { EquipmentKind } from '../data/upgrades'
import { best, type RunRecord } from './run'

export const inventoryLimit = 40
export const threshold = (level: number) => growth.xpBase + growth.xpStep * level
export interface Profile extends Build {
  version: 2
  openedStages: number[]
  highestClear: Record<number, number>
  scores: Record<string, number>
  highScore: number
  firstRewards: string[]
  disabledSkills: Skill[]
  level: number
  xp: number
  points: number
  nextId: number
  inventory: Item[]
  overflow: Item[]
  records: RunRecord
}
export function createProfile(): Profile {
  return {
    version: 2,
    disabledSkills: [],
    openedStages: [1],
    highestClear: {},
    scores: {},
    highScore: 0,
    firstRewards: [],
    level: 1,
    xp: 0,
    points: 0,
    nextId: 1,
    stats: emptyStats(),
    equipped: emptyEquipped(),
    inventory: [],
    overflow: [],
    records: { time: 0, kills: 0, bosses: 0, hit: 0, spin: 0 },
  }
}
export const freePoints = (profile: Profile) =>
  profile.points - statKeys.reduce((sum, key) => sum + profile.stats[key], 0)
export function addXp(profile: Profile, amount: number) {
  if (!Number.isFinite(amount) || amount <= 0) return
  profile.xp += Math.min(Number.MAX_SAFE_INTEGER - profile.xp, Math.floor(amount))
  // Sum the arithmetic sequence of level costs, including bulk grants.
  const first = threshold(profile.level)
  const cost = (levels: number) => levels * first + (growth.xpStep * levels * (levels - 1)) / 2
  let low = 0,
    high = Math.floor(profile.xp / first)
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (cost(middle) <= profile.xp) low = middle
    else high = middle - 1
  }
  profile.xp -= cost(low)
  profile.level += low
  profile.points += low * growth.pointsPerLevel
}
export function allocate(profile: Profile, key: Stat, amount: 1 | -1) {
  if (amount === 1 ? freePoints(profile) <= 0 : profile.stats[key] <= 0) return false
  profile.stats[key] += amount
  return true
}
export function storeEquipment(profile: Profile, gear: Equipment) {
  const item: Item = { ...gear, id: profile.nextId++ }
  item.relics = rollRelics(item)
  const destination = profile.inventory.length < inventoryLimit ? profile.inventory : profile.overflow
  destination.push(item)
  return item
}
export function settle(profile: Profile, xp: number, loot: Equipment[], result: RunRecord) {
  addXp(profile, xp)
  for (const gear of loot) storeEquipment(profile, gear)
  profile.records = best(result, profile.records)
}
function fillSlot(profile: Profile) {
  if (profile.inventory.length < inventoryLimit && profile.overflow.length)
    profile.inventory.push(profile.overflow.shift()!)
}
export function equip(profile: Profile, id: number, slot: Slot) {
  const index = profile.inventory.findIndex((item) => item.id === id && item.kind === slotKind[slot])
  if (index < 0) return false
  const [item] = profile.inventory.splice(index, 1)
  const old = profile.equipped[slot]
  if (old) profile.inventory.push(old)
  profile.equipped[slot] = item
  fillSlot(profile)
  return true
}
export function unequip(profile: Profile, slot: Slot) {
  const item = profile.equipped[slot]
  if (!item || profile.inventory.length >= inventoryLimit) return false
  profile.inventory.push(item)
  profile.equipped[slot] = null
  return true
}
export function dismantle(profile: Profile, id: number) {
  for (const items of [profile.inventory, profile.overflow]) {
    const index = items.findIndex((item) => item.id === id)
    if (index < 0) continue
    if (items[index].locked) return 0
    const [item] = items.splice(index, 1)
    const xp = rarities[item.rarity].xp
    addXp(profile, xp)
    fillSlot(profile)
    return xp
  }
  return 0
}
/**
 * 일괄 분해 대상: 같은 부위에 착용한 장비보다 레벨이 높지 않고 등급도 높지 않은 보관함·수령 대기 장비.
 * 그 부위 칸이 하나라도 비어 있으면(견줄 대상이 없으면) 그 부위는 건드리지 않는다.
 * 장신구는 두 칸 중 낮은 쪽을 기준으로 삼아, 어느 칸과 바꿔도 손해인 것만 고른다.
 */
export function outclassed(profile: Profile): Item[] {
  const bar = new Map<EquipmentKind, { level: number; rarity: number }>()
  const open = new Set<EquipmentKind>()
  for (const slot of slotKeys) {
    const kind = slotKind[slot], worn = profile.equipped[slot]
    if (!worn) { open.add(kind); continue }
    const now = bar.get(kind)
    bar.set(kind, {
      level: Math.min(now?.level ?? Infinity, itemLevel(worn)),
      rarity: Math.min(now?.rarity ?? Infinity, worn.rarity),
    })
  }
  return [...profile.inventory, ...profile.overflow].filter((item) => {
    const worn = bar.get(item.kind)
    return !item.locked && item.rarity !== 3 && !!worn && !open.has(item.kind) && itemLevel(item) <= worn.level && item.rarity <= worn.rarity
  })
}
/** Dismantles everything `outclassed` lists; returns how many and the experience gained. */
export function dismantleOutclassed(profile: Profile) {
  const targets = outclassed(profile)
  let xp = 0
  for (const item of targets) xp += dismantle(profile, item.id)
  return { count: targets.length, xp }
}
export function snapshotBuild(profile: Profile): Build {
  return {
    stats: { ...profile.stats },
    equipped: { ...profile.equipped },
    skills: activeSkills(profile.level, profile.disabledSkills),
  }
}
export function slotOf(profile: Profile, id: number) {
  return slotKeys.find((slot) => profile.equipped[slot]?.id === id)
}

export function unlockedAscension(p: Profile, id: number) {
  return Math.min(maxAscension, (p.highestClear[id] ?? -1) + 1)
}
export function canDeploy(p: Profile, id: number, n: number) {
  return (
    p.openedStages.includes(id) &&
    !!stages.find((s) => s.id === id)?.map &&
    Number.isInteger(n) &&
    n >= 0 &&
    n <= unlockedAscension(p, id)
  )
}
export function claimClear(p: Profile, stage: number, n: number, roll: (minimum: 1 | 2) => Equipment) {
  const key = stageKey(stage, n)
  const previous = unlockedAscension(p, stage)
  const rewards = Array.from({ length: 3 }, () => roll(1))
  if (!p.firstRewards.includes(key)) {
    rewards.push(roll(2))
    p.firstRewards.push(key)
  }
  for (const item of rewards) storeEquipment(p, item)
  p.highestClear[stage] = Math.max(p.highestClear[stage] ?? -1, n)
  const next = stages.find((s) => s.id === stage + 1)
  const opened = n === 0 && next && !p.openedStages.includes(next.id) ? next : undefined
  if (opened) p.openedStages.push(opened.id)
  const ascension = unlockedAscension(p, stage)
  return { rewards, newAscension: ascension > previous ? ascension : null, newStage: opened?.name, newStageReady: !!opened?.map }
}
export function recordScore(p: Profile, id: number, n: number, total: number) {
  const key = stageKey(id, n)
  const stageBest = total > (p.scores[key] ?? 0)
  const overallBest = total > p.highScore
  p.scores[key] = Math.max(total, p.scores[key] ?? 0)
  p.highScore = Math.max(p.highScore, total)
  return { stageBest, overallBest }
}

export function toggleSkill(profile: Profile, skill: Skill) {
  if (profile.level < skills[skill].level) return false
  profile.disabledSkills = profile.disabledSkills.includes(skill)
    ? profile.disabledSkills.filter((key) => key !== skill)
    : [...profile.disabledSkills, skill]
  return true
}
