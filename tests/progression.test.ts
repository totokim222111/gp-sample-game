import { expect, it } from 'vitest'
import { Game } from '../src/core/game'
import { Random } from '../src/core/math'
import { tuning } from '../src/data/tuning'
import { rarities, options } from '../src/data/upgrades'
import { attackSpeedRange, attributes, generateEquipment, type Equipment } from '../src/progression/equipment'
import {
  addXp,
  allocate,
  createProfile,
  dismantle,
  dismantleOutclassed,
  equip,
  freePoints,
  outclassed,
  settle,
  snapshotBuild,
  storeEquipment,
  threshold,
  unequip,
} from '../src/progression/profile'
import { loadProfile, saveProfile, saveKey } from '../src/progression/save'

it('레벨별 필요 경험치와 레벨당 3점', () => {
  expect([1, 2, 3, 4].map(threshold)).toEqual([160, 220, 280, 340])
  const profile = createProfile()
  addXp(profile, 159)
  expect(profile).toMatchObject({ level: 1, xp: 159, points: 0 })
  addXp(profile, 1 + 220 + 29)
  expect(profile).toMatchObject({ level: 3, xp: 29, points: 6 })
})

it('네 스탯 배분과 반환, 출전 스냅샷의 능력치', () => {
  const p = createProfile()
  addXp(p, 380)
  for (const key of ['strength', 'vitality', 'endurance', 'technique'] as const)
    expect(allocate(p, key, 1)).toBe(true)
  expect(freePoints(p)).toBe(2)
  const player = new Game(3, snapshotBuild(p)).player
  expect(player.attributes.attack).toBeCloseTo(102)
  expect(player.hp).toBeCloseTo(1030)
  expect(player.stamina).toBe(102)
  expect(player.attributes.regen).toBeCloseTo(25.25)
  expect(player.attributes.crit).toBeCloseTo(0.123)
  expect(player.attributes.critMultiplier).toBeCloseTo(1.815)
  expect(allocate(p, 'strength', -1)).toBe(true)
  expect(allocate(p, 'strength', -1)).toBe(false)
  expect(freePoints(p)).toBe(3)
  expect(player.attributes.attack).toBeCloseTo(102)
})

it('장비 기본 능력과 두 장신구의 같은 옵션을 합산', () => {
  const p = createProfile()
  const common = { tier: 0, rarity: 0, attack: 0, hp: 0, reduction: 0 } as const
  const spear = storeEquipment(p, {
    ...common,
    kind: 'spear',
    attack: 0.12,
    options: [{ key: 'radius', value: 0.1 }],
  })
  const armor = storeEquipment(p, {
    ...common,
    kind: 'armor',
    hp: 0.08,
    reduction: 0.12,
    options: [{ key: 'hp', value: 0.06 }],
  })
  const a = storeEquipment(p, {
    ...common,
    kind: 'accessory',
    options: [
      { key: 'radius', value: 0.08 },
      { key: 'crit', value: 0.025 },
    ],
  })
  const b = storeEquipment(p, {
    ...common,
    kind: 'accessory',
    options: [
      { key: 'radius', value: 0.07 },
      { key: 'crit', value: 0.03 },
    ],
  })
  expect(equip(p, a.id, 'armor')).toBe(false)
  expect(equip(p, spear.id, 'spear')).toBe(true)
  expect(equip(p, armor.id, 'armor')).toBe(true)
  expect(equip(p, a.id, 'accessory1')).toBe(true)
  expect(equip(p, b.id, 'accessory2')).toBe(true)
  const player = new Game(3, snapshotBuild(p)).player
  expect(player.attributes.attack).toBeCloseTo(112)
  expect(player.maxHp).toBeCloseTo(1140)
  expect(player.attributes.crit).toBeCloseTo(0.175)
  expect(player.bonus('radius')).toBeCloseTo(0.25)
  player.hurt(100, 'weak')
  expect(player.hp).toBeCloseTo(1052)
  expect(unequip(p, 'armor')).toBe(true)
  expect(attributes(tuning.player, p).maxHp).toBe(1000)
})
it('등급 확률, 옵션 수와 수치 범위, 같은 시드', () => {
  const counts = [0, 0, 0, 0]
  const random = new Random(157)
  const kinds = new Set()
  for (let i = 0; i < 20000; i++) {
    const item = generateEquipment(random, 2)
    kinds.add(item.kind)
    counts[item.rarity]++
    const size = rarities[item.rarity].options + Number(item.kind === 'accessory')
    if (item.options.length !== size || new Set(item.options.map((o) => o.key)).size !== size)
      throw new Error('옵션 수 또는 중복 불일치')
    for (const { key, value } of item.options) {
      const [min, max] = key === 'attackSpeed' ? attackSpeedRange(item.rarity, 0) : [options[key].min, options[key].max]
      if (value < min || value > max) throw new Error('옵션 범위 불일치')
    }
  }
  expect(kinds.size).toBe(3)
  counts.forEach((count, i) =>
    expect(Math.abs(count / 20000 - rarities[i].weight / 100)).toBeLessThan(0.013),
  )
  const first = generateEquipment(new Random(13), 0, 1)
  const late = generateEquipment(new Random(13), 8, 1)
  expect(first).toEqual(generateEquipment(new Random(13), 0, 1))
  expect(first.rarity).toBeGreaterThanOrEqual(1)
  expect(late.options[0].value).toBeGreaterThan(first.options[0].value)
})
it.each([0, 1, 2, 3] as const)('등급 %i 장비 분해 경험치', (rarity) => {
  const p = createProfile()
  const item = storeEquipment(p, { ...generateEquipment(new Random(4), 0), rarity })
  const reward = [10, 30, 90, 270][rarity]
  expect(dismantle(p, item.id)).toBe(reward)
  expect(p.inventory).toHaveLength(0)
  expect(p.xp).toBe(reward >= 160 ? reward - 160 : reward)
  expect(dismantle(p, item.id)).toBe(0)
})
it('전리품 40칸 상한, 초과 보상 보존, 버전 저장과 불러오기', () => {
  const contents = new Map<string, string>()
  const storage = {
    getItem: (key: string) => contents.get(key) ?? null,
    setItem: (key: string, value: string) => contents.set(key, value),
  }
  storage.setItem('courtyard.records', JSON.stringify({ kills: 99 }))
  const p = loadProfile(storage)
  expect(p.records.kills).toBe(99)
  const random = new Random(47)
  const loot: Equipment[] = Array.from({ length: 43 }, () => generateEquipment(random, 1))
  settle(p, 167, loot, { time: 12, kills: 30, bosses: 1, hit: 210, spin: 2 })
  expect(p.inventory).toHaveLength(40)
  expect(p.overflow).toHaveLength(3)
  expect(
    equip(
      p,
      p.inventory[0].id,
      ({ spear: 'spear', greatsword:'spear', armor: 'armor', accessory: 'accessory1' } as const)[p.inventory[0].kind],
    ),
  ).toBe(true)
  expect(p.inventory).toHaveLength(40)
  expect(p.overflow).toHaveLength(2)
  expect(allocate(p, 'endurance', 1)).toBe(true)
  expect(saveProfile(storage, p)).toBe(true)
  expect(JSON.parse(contents.get(saveKey)!).version).toBe(2)
  expect(loadProfile(storage)).toEqual(p)
  storage.setItem(saveKey, '{"version":24}')
  expect(loadProfile(storage)).toEqual(createProfile())
  // An unreadable save is parked, not lost, and the next save cannot overwrite the parked copy.
  expect(contents.get(saveKey + '.rejected')).toBe('{"version":24}')
  saveProfile(storage, createProfile())
  expect(contents.get(saveKey + '.rejected')).toBe('{"version":24}')

  // A balance patch that narrows a range must not wipe the profile: the value is pulled back in.
  const patched = JSON.parse(JSON.stringify(p))
  patched.inventory[0].attack = 99
  patched.inventory[0].options[0].value = 99
  storage.setItem(saveKey, JSON.stringify(patched))
  const repaired = loadProfile(storage)
  expect([repaired.level, repaired.inventory.length]).toEqual([p.level, p.inventory.length])
  expect(repaired.inventory[0].attack).toBeLessThanOrEqual(1 + 0.12 * (repaired.inventory[0].tier ?? 0))
  expect(repaired.inventory[0].options[0].value).toBeLessThan(99)
})

it('착용 장비 레벨 이하 일괄 분해는 같은 부위의 레벨과 등급이 높지 않은 것만 고른다', () => {
  const p = createProfile()
  const gear = (kind: 'spear' | 'armor' | 'accessory', tier: number, rarity: 0 | 1 | 2 | 3) =>
    storeEquipment(p, { kind, tier, ascension: 0, rarity, attack: 0, hp: 0, reduction: 0, options: [] })
  const worn = gear('spear', 4, 1)
  expect(equip(p, worn.id, 'spear')).toBe(true)
  const lower = gear('spear', 3, 1), same = gear('spear', 4, 0)
  const higherLevel = gear('spear', 5, 0), higherRarity = gear('spear', 2, 2)
  // No armour is worn, so there is nothing to compare armour against and it is left alone.
  const armour = gear('armor', 0, 0)
  expect(outclassed(p).map((i) => i.id)).toEqual([lower.id, same.id])

  // Accessories are judged against the weaker of the two worn ones; an empty slot protects them all.
  const ring = gear('accessory', 6, 1), charm = gear('accessory', 2, 1), spare = gear('accessory', 3, 0)
  equip(p, ring.id, 'accessory1')
  expect(outclassed(p).some((i) => i.kind === 'accessory')).toBe(false)
  equip(p, charm.id, 'accessory2')
  expect(outclassed(p).map((i) => i.id)).toEqual([lower.id, same.id])
  const junk = gear('accessory', 2, 0)
  expect(outclassed(p).map((i) => i.id)).toEqual([lower.id, same.id, junk.id])

  const level = p.level, xp = p.xp
  expect(dismantleOutclassed(p)).toEqual({ count: 3, xp: 30 + 10 + 10 })
  expect(p.level * 1e6 + p.xp).toBeGreaterThan(level * 1e6 + xp)
  expect(p.inventory.map((i) => i.id)).toEqual([higherLevel.id, higherRarity.id, armour.id, spare.id])
  expect(dismantleOutclassed(p)).toEqual({ count: 0, xp: 0 })
})
