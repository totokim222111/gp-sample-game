import { collectPowers, relicKeys, relics, rollRelics, type Relic } from '../data/relics'
import type { Skill } from '../data/skills'
import { clamp, type Random } from '../core/math'
import {
  growth,
  fighterOptions, optionKeys,
  options,
  rarities,
  type EquipmentKind,
  type GearOption,
  type Rarity,
  type Stat,
} from '../data/upgrades'

export interface Equipment {
  tier: number
  relics?: Relic[]
  locked?: boolean
  ascension?: number
  kind: EquipmentKind
  rarity: Rarity
  attack: number
  hp: number
  reduction: number
  options: { key: GearOption; value: number }[]
}
export interface Item extends Equipment {
  id: number
}
/** 아이템 레벨: 장비가 떨어진 스테이지와 승천 단계로 정해진다(장비 단계 + 1). 능력치 범위는 레벨마다 12%씩 커진다. */
export const itemLevel = (item: Pick<Equipment, 'tier'>) => (item.tier ?? 0) + 1
export const slots = {
  spear: '창',
  armor: '방어구',
  accessory1: '장신구 1',
  accessory2: '장신구 2',
} as const
export type Slot = keyof typeof slots
export const slotKeys = Object.keys(slots) as Slot[]
export const slotKind: Record<Slot, EquipmentKind> = {
  spear: 'spear',
  armor: 'armor',
  accessory1: 'accessory',
  accessory2: 'accessory',
}
export type Equipped = Record<Slot, Item | null>
export type Stats = Record<Stat, number>
export const emptyStats = (): Stats => ({ strength: 0, vitality: 0, endurance: 0, technique: 0 })
export const emptyEquipped = (): Equipped => ({
  spear: null,
  armor: null,
  accessory1: null,
  accessory2: null,
})
export interface Build {
  greatsword?: boolean
  skills?: readonly Skill[]
  stats: Stats
  equipped: Equipped
}
// 'spear' is the historical weapon socket key. The actual item kind and
// allowed weapon depend on the fighter. Keep three equip categories per draw.
export const weaponFor=(fighter:'gp'|'gem')=>fighter==='gem'?'greatsword':'spear'
export const kindFor=(fighter:'gp'|'gem',slot:Slot)=>slot==='spear'?weaponFor(fighter):slotKind[slot]
export const isWeapon=(kind:EquipmentKind)=>kind==='spear'||kind==='greatsword'
export const attackSpeedCap = 150
export function attackSpeedRange(rarity: Rarity, ascension: number) {
  // Match the roll's four decimals so reloading a max roll never clips it.
  const scaled = (v: number) => Math.round(v * (10 + ascension) * 1000) / 10000
  return rarity === 3
    ? [scaled(0.05), scaled(0.10)] as const
    : [scaled(options.attackSpeed.min), scaled(options.attackSpeed.max)] as const
}

export const rarityBoost = (ascension: number) => Math.min(rarities[0].weight, 2 * ascension)

export function rollRarity(random: Random, minimum: Rarity = 0, ascension = 0): Rarity {
  const common = rarities[0].weight - rarityBoost(ascension)
  const weights = rarities.map((r, i) => (i === 0 ? common : (r.weight * (100 - common)) / 30))
  const pool = weights.slice(minimum)
  let pick = random.next() * pool.reduce((sum, rarity) => sum + rarity, 0)
  for (let i = minimum; i < rarities.length; i++) {
    pick -= weights[i]
    if (pick < 0) return i as Rarity
  }
  return 3
}

/** Convert pre-roster options by relative roll, preserving tier and rarity.
 * Character gear never crosses between the two inventories during play. */
export function adaptEquipment(item:Equipment,fighter:'gp'|'gem'):Equipment {
  const kind=isWeapon(item.kind)?weaponFor(fighter):item.kind
  const opts=item.options.map(o=>{
    if(fighter==='gem'){
      if(o.key==='fury')return {key:'reprisal' as const,value:o.value}
      if(o.key==='breath')return {key:'reclaim' as const,value:o.value/100}
    }else{
      if(o.key==='reprisal')return {key:'fury' as const,value:o.value}
      if(o.key==='reclaim')return {key:'breath' as const,value:o.value*100}
    }
    return o
  })
  return {...item,kind,options:opts}
}

export function generateEquipment(
  random: Random,
  bossKills: number,
  minimum: Rarity = 0,
  tier = 0,
  ascension = 0,
  fighter:'gp'|'gem'='gp',
): Equipment {
  const rarity = rollRarity(random, minimum, ascension)
  const type = Math.floor(random.next()*3)
  const kind=type===0?weaponFor(fighter):type===1?'armor':'accessory'
  // Grade and bosses bias rolls within the documented bounds.
  const roll = (min: number, max: number, precision = 1000, scale = 1 + 0.12 * tier) => {
    const quality = clamp(random.next() * 0.6 + rarity * 0.115 + bossKills * 0.035, 0, 1)
    return (Math.round((min + (max - min) * quality) * precision) / precision) * scale
  }
  const pool = fighterOptions(fighter==='gem').filter((key) => rarity >= 2 || key !== 'attackSpeed')
  const gear: Equipment = {
    kind,
    tier,
    ascension,
    rarity,
    attack: isWeapon(kind) ? roll(0.05, 0.2) : 0,
    hp: kind === 'armor' ? roll(0.05, 0.15) : 0,
    reduction: kind === 'armor' ? roll(0.04, 0.15) : 0,
    options: Array.from({ length: rarities[rarity].options + Number(kind === 'accessory') }, () => {
      const [key] = pool.splice(Math.floor(random.next() * pool.length), 1)
      if (key === 'attackSpeed') {
        const [min, max] = attackSpeedRange(rarity, ascension)
        return { key, value: roll(min, max, 10000, 1) }
      }
      const { min, max } = options[key]
      return { key, value: roll(min, max, min >= 1 ? 1 : 1000) }
    }),
  }
  gear.relics = rollRelics(gear, random.seed)
  return gear
}

export function attributes(
  base: {
    attack: number
    hp: number
    stamina: number
    regen: number
    crit: number
    critMultiplier: number
    attackSpeed?: number
  },
  { stats, equipped }: Build,
) {
  const bonuses: Partial<Record<GearOption, number>> = {}
  let attack = 0,
    hp = 0,
    reduction = 0
  for (const slot of slotKeys) {
    const item = equipped[slot]
    if (!item) continue
    attack += item.attack
    hp += item.hp
    reduction += item.reduction
    for (const { key, value } of item.options) {
      if (key !== 'attackSpeed' || item.rarity >= 2) bonuses[key] = (bonuses[key] ?? 0) + value
    }
  }
  const powers = collectPowers(slotKeys.map(slot => equipped[slot]))
  if (powers.tempo) bonuses.attackSpeed = (bonuses.attackSpeed ?? 0) + powers.tempo
  if (bonuses.attackSpeed !== undefined) bonuses.attackSpeed = Math.min(attackSpeedCap / 100, bonuses.attackSpeed)
  return {
    attack: base.attack * (1 + stats.strength * growth.strengthAttack + attack),
    maxHp: base.hp * (1 + stats.vitality * growth.vitalityHp + hp + (bonuses.hp ?? 0)),
    maxStamina: base.stamina + stats.endurance * growth.enduranceStamina + (bonuses.stamina ?? 0),
    regen: base.regen * (1 + stats.endurance * growth.enduranceRegen),
    crit: Math.min(1, base.crit + stats.technique * growth.techniqueCrit + (bonuses.crit ?? 0)),
    critMultiplier:
      base.critMultiplier + stats.technique * growth.techniqueMultiplier + (bonuses.multiplier ?? 0),
    reduction: Math.min(.8, reduction),
    powers,
    attackSpeed: clamp((base.attackSpeed ?? 0) + (bonuses.attackSpeed ?? 0) * 100, 0, attackSpeedCap),
    bonuses,
  }
}

export function combatPower(a: ReturnType<typeof attributes>) {
  // HP, stamina and critical options already contribute through derived attributes.
  let utility = a.reduction * 500
  for (const key of relicKeys) {
    if (key !== 'tempo' && a.powers[key]) utility += 68 * a.powers[key]! / relics[key].base
  }
  for (const key of optionKeys) {
    if (['hp', 'stamina', 'crit', 'multiplier'].includes(key)) continue
    utility += (a.bonuses[key] ?? 0) * (key === 'breath' ? 5 : 100)
  }
  return Math.round(
    a.attack * (1 + a.crit * (a.critMultiplier - 1)) * 6 + a.maxHp * 0.8 + a.maxStamina * 5 + utility,
  )
}
export function recommendedPower(base: Parameters<typeof attributes>[0], hp: number, damage: number) {
  return Math.round(
    combatPower(attributes(base, { stats: emptyStats(), equipped: emptyEquipped() })) *
      Math.sqrt(hp * damage),
  )
}
