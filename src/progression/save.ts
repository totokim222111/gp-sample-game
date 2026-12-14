import { rollRelics } from '../data/relics'
import { skillKeys } from '../data/skills'
import { equipmentKinds, options, rarities, statKeys } from '../data/upgrades'
import { attackSpeedRange, slotKeys, adaptEquipment, kindFor, type Item, type Slot } from './equipment'
import { createProfile, createTraining, switchFighter, freePoints, inventoryLimit, type Profile, type Training, type Fighter } from './profile'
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
    whole(i.ascension ?? 0) &&
    (i.tier ?? 0) <= Math.max(32, 9 + (i.ascension ?? 0)) &&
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
  const ascension = whole(i.ascension ?? 0) ? i.ascension ?? 0 : 0
  // Before the campaign rebalance the highest legal tier was 32.
  const tier = whole(i.tier ?? 0) ? Math.min(Math.max(32, 9 + ascension), i.tier ?? 0) : 0
  const base = (n: unknown) => Number.isFinite(n) ? Math.min(Math.max(n as number, 0), 1 + 0.12 * tier) : 0
  const kept = i.options.filter((o) => o && Object.hasOwn(options, o.key) && Number.isFinite(o.value) &&
    (o.key !== 'attackSpeed' || i.rarity >= 2)).slice(0, 5)
  return {
    ...i, tier, ascension, relics: rollRelics({ ...i, tier }), ...(i.locked === true ? { locked: true } : {}), attack: base(i.attack), hp: base(i.hp), reduction: base(i.reduction),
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
const validKey = (key: string) =>
  /^[1-4]\/(0|[1-9]\d*)$/.test(key) && whole(Number(key.slice(2)))
function readTraining(data:unknown, fighter:Fighter):Training|null{
  if(!data||typeof data!=='object')return null
  const p=data as Training
  repairItems(p)
  if(!whole(p.level,1)||!whole(p.xp)||!whole(p.points)||!whole(p.nextId,1)||
    !p.stats||!statKeys.every(k=>whole(p.stats[k]))||freePoints(p)<0||
    !Array.isArray(p.inventory)||p.inventory.length>inventoryLimit||
    !Array.isArray(p.overflow)||!p.equipped||
    !Array.isArray(p.firstRewards)||!p.firstRewards.every(key=>typeof key==='string'&&validKey(key)))return null
  const equipped={spear:p.equipped.spear,armor:p.equipped.armor,accessory1:p.equipped.accessory1,accessory2:p.equipped.accessory2}
  const items=[...p.inventory,...p.overflow,...slotKeys.flatMap((k:Slot)=>equipped[k]??[])]
  if(!items.every(validItem)||items.some(i=>i.id>=p.nextId)||new Set(items.map(i=>i.id)).size!==items.length)return null
  for(const item of items){
    // Legacy players shared a weapon slot and both characters stored 'spear'.
    Object.assign(item,adaptEquipment(item,fighter))
  }
  if(!slotKeys.every(k=>equipped[k]===null || equipped[k]?.kind===kindFor(fighter,k)))return null
  return {fighter,level:p.level,xp:p.xp,points:p.points,stats:p.stats,nextId:p.nextId,
    disabledSkills:skillKeys.filter(k=>Array.isArray(p.disabledSkills)&&p.disabledSkills.includes(k)),
    inventory:p.inventory,overflow:p.overflow,equipped,firstRewards:p.firstRewards}
}

export const rejectedKey=saveKey+'.rejected'
export const sharedBackupKey=saveKey+'.shared'
export let saveRejected=false

/** Keep one atomic save with the active hero at the original root. Character
 * selection is restored independently of which outfit finished downloading. */
export function loadProfile(storage:SaveStorage,selected?:Fighter):Profile{
  const fresh=createProfile(selected)
  saveRejected=false
  let saved:string|null=null
  try{
    saved=storage.getItem(saveKey)
    if(saved!==null){
      const raw=JSON.parse(saved) as Profile
      const version=(raw as {version:number}).version
      if(version!==1&&version!==2)throw Error('Unknown save version')
      const legacy=version===1||(!raw.fighter&&!raw.standby)
      if(!legacy&&raw.fighter!=='gp'&&raw.fighter!=='gem')throw Error('Unknown fighter')
      const id=legacy?(selected??'gp'):raw.fighter
      const other=id==='gem'?'gp':'gem'
      const account=version===1?fresh:raw
      if(!Array.isArray(account.openedStages)||!account.openedStages.includes(1)||
          !account.openedStages.every(n=>whole(n,1)&&n<=4)||
          !account.highestClear||!Object.entries(account.highestClear).every(([stage,n])=>/^[1-4]$/.test(stage)&&whole(n))||
          !account.scores||!Object.entries(account.scores).every(([key,n])=>validKey(key)&&whole(n))||
          !whole(account.highScore))throw Error('Unreadable campaign')
      if(version===1)raw.firstRewards=[]
      const active=readTraining(raw,id)
      const standby=legacy?createTraining(other):raw.standby?.fighter===other?readTraining(raw.standby,other):null
      if(!active&&!standby||legacy&&!active)throw Error('Unreadable save')
      if(!active||!standby){
        // Salvage the intact fighter and preserve a copy of the broken record.
        saveRejected=true
        try{storage.setItem(rejectedKey,saved)}catch{}
      }
      const profile:Profile={
        version:2,...(active??createTraining(id)),standby:standby??createTraining(other),
        openedStages:account.openedStages,highestClear:account.highestClear,
        scores:account.scores,highScore:account.highScore,records:best(fresh.records,raw.records??{})
      }
      if(legacy){
        try{
          if(!storage.getItem(sharedBackupKey))storage.setItem(sharedBackupKey,saved)
        }catch{ /* Keep the in-memory migration even when storage is full. */ }
        saveProfile(storage,profile)
      }
      return selected?switchFighter(profile,selected):profile
    }
    const old=JSON.parse(storage.getItem('courtyard.records')??'null')
    if(old)fresh.records=best(fresh.records,old)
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
