import { rollRelics } from '../data/relics'
import { skillKeys } from '../data/skills'
import { equipmentKinds, options, rarities, statKeys } from '../data/upgrades'
import { attackSpeedRange, slotKeys, slotKind, type Item, type Slot } from './equipment'
import { createProfile, freePoints, inventoryLimit, type Profile } from './profile'
import { best } from './run'

export const saveKey = 'courtyard.profile'
interface SaveStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}
const whole = (n: unknown, min = 0): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= min
function validItem(item: unknown): item is Item {
  if (!item || typeof item !== 'object') return false
  const i = item as Item
  return (
    whole(i.id, 1) &&
    whole(i.tier ?? 0) &&
    (i.tier ?? 0) <= 32 &&
    whole(i.ascension ?? 0) &&
    (i.ascension ?? 0) <= 20 &&
    Object.hasOwn(equipmentKinds, i.kind) &&
    whole(i.rarity) &&
    i.rarity < rarities.length &&
    [i.attack, i.hp, i.reduction].every(
      (n) => Number.isFinite(n) && n >= 0 && n <= 1 + 0.12 * (i.tier ?? 0),
    ) &&
    Array.isArray(i.options) &&
    i.options.length <= 5 &&
    i.options.every(
      (o) =>
        o &&
        Object.hasOwn(options, o.key) &&
        Number.isFinite(o.value) &&
        o.value >= 0 &&
        (o.key === 'attackSpeed'
          ? i.rarity >= 2 && o.value >= attackSpeedRange(i.rarity, i.ascension ?? 0)[0] - 1e-9 &&
            o.value <= attackSpeedRange(i.rarity, i.ascension ?? 0)[1] + 1e-9
          : o.value <= options[o.key].max * (1 + 0.12 * (i.tier ?? 0))),
    )
  )
}
/**
 * Balance patches move the legal ranges, so a stored value outside today's range is pulled back in
 * rather than treated as corruption. Only a structurally broken item is unusable.
 */
function repairItem(item: unknown): Item | null {
  if (!item || typeof item !== 'object') return null
  const i = item as Item
  if (!whole(i.id, 1) || !Object.hasOwn(equipmentKinds, i.kind) || !whole(i.rarity) || i.rarity >= rarities.length ||
      !Array.isArray(i.options)) return null
  const tier = whole(i.tier ?? 0) ? Math.min(32, i.tier ?? 0) : 0
  const ascension = whole(i.ascension ?? 0) ? Math.min(20, i.ascension ?? 0) : 0
  const base = (n: unknown) => Number.isFinite(n) ? Math.min(Math.max(n as number, 0), 1 + 0.12 * tier) : 0
  const kept = i.options.filter((o) => o && Object.hasOwn(options, o.key) && Number.isFinite(o.value) &&
    (o.key !== 'attackSpeed' || i.rarity >= 2)).slice(0, 5)
  return {
    ...i, tier, ascension, relics: rollRelics(i), ...(i.locked === true ? { locked: true } : {}), attack: base(i.attack), hp: base(i.hp), reduction: base(i.reduction),
    options: kept.map((o) => {
      const [min, max] = o.key === 'attackSpeed'
        ? attackSpeedRange(i.rarity, ascension) : [0, options[o.key].max * (1 + 0.12 * tier)]
      return { ...o, value: Math.min(Math.max(o.value, min), max) }
    }),
  }
}
function repairItems(data: unknown) {
  const p = data as Partial<Profile> | null
  if (!p || typeof p !== 'object') return
  const fix = (list: unknown) => Array.isArray(list) ? list.flatMap((item) => repairItem(item) ?? []) : list
  p.inventory = fix(p.inventory) as Item[]
  p.overflow = fix(p.overflow) as Item[]
  if (p.equipped && typeof p.equipped === 'object')
    for (const k of slotKeys) if (p.equipped[k] != null) p.equipped[k] = repairItem(p.equipped[k])
}
function decode(data: unknown): Profile | null {
  repairItems(data)
  if (!data || typeof data !== 'object') return null
  const version = (data as { version?: number }).version
  if (version !== 1 && version !== 2) return null
  const p = data as Profile
  if (
    !whole(p.level, 1) ||
    !whole(p.xp) ||
    !whole(p.points) ||
    !whole(p.nextId, 1) ||
    !p.stats ||
    !statKeys.every((k) => whole(p.stats[k])) ||
    freePoints(p) < 0 ||
    !Array.isArray(p.inventory) ||
    p.inventory.length > inventoryLimit ||
    !Array.isArray(p.overflow) ||
    !p.equipped ||
    !slotKeys.every(
      (k) => p.equipped[k] === null || (validItem(p.equipped[k]) && p.equipped[k]!.kind === slotKind[k]),
    )
  )
    return null
  const items = [...p.inventory, ...p.overflow, ...slotKeys.flatMap((k: Slot) => p.equipped[k] ?? [])]
  if (
    !items.every(validItem) ||
    items.some((i) => i.id >= p.nextId) ||
    new Set(items.map((i) => i.id)).size !== items.length
  )
    return null
  const fresh = createProfile()
  const progress = version === 1 ? fresh : p
  const validKey = (key: string) => /^[1-4]\/(?:[0-9]|1[0-9]|20)$/.test(key)
  if (
    !Array.isArray(progress.openedStages) ||
    !progress.openedStages.includes(1) ||
    !progress.openedStages.every((id) => whole(id, 1) && id <= 4) ||
    !progress.highestClear ||
    !Object.entries(progress.highestClear).every(
      ([id, n]) => /^[1-4]$/.test(id) && whole(n) && n <= 20,
    ) ||
    !progress.scores ||
    !Object.entries(progress.scores).every(([key, n]) => validKey(key) && whole(n)) ||
    !whole(progress.highScore) ||
    !Array.isArray(progress.firstRewards) ||
    !progress.firstRewards.every((key) => typeof key === 'string' && validKey(key))
  )
    return null
  for (const item of items) {
    item.tier ??= 0
    item.ascension ??= 0
  }
  return {
    ...p,
    version: 2,
    disabledSkills: skillKeys.filter(
      (key) => Array.isArray(p.disabledSkills) && p.disabledSkills.includes(key),
    ),
    openedStages: progress.openedStages,
    highestClear: progress.highestClear,
    scores: progress.scores,
    highScore: progress.highScore,
    firstRewards: progress.firstRewards,
    equipped: {
      spear: p.equipped.spear,
      armor: p.equipped.armor,
      accessory1: p.equipped.accessory1,
      accessory2: p.equipped.accessory2,
    },
    records: best(createProfile().records, p.records ?? {}),
  }
}
export const rejectedKey = saveKey + '.rejected'
/** Set when the stored profile could not be read; the original text is kept under `rejectedKey`. */
export let saveRejected = false
export function loadProfile(storage: SaveStorage) {
  const fresh = createProfile()
  saveRejected = false
  let saved: string | null = null
  try {
    saved = storage.getItem(saveKey)
    if (saved !== null) {
      const raw = JSON.parse(saved)
      const decoded = decode(raw)
      if (decoded && raw.version === 1) saveProfile(storage, decoded)
      if (decoded) return decoded
      throw Error('unreadable profile')
    }
    const old = JSON.parse(storage.getItem('courtyard.records') ?? 'null')
    if (old) fresh.records = best(fresh.records, old)
  } catch {
    // Never let the next save silently overwrite progress we failed to read: park the original first.
    if (saved !== null) {
      saveRejected = true
      try { storage.setItem(rejectedKey, saved) } catch {}
    }
  }
  return fresh
}
export function saveProfile(storage: SaveStorage, profile: Profile) {
  try {
    storage.setItem(saveKey, JSON.stringify(profile))
    return true
  } catch {
    return false
  }
}
