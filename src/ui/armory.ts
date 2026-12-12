import { powerText, weaponName } from './blade-guide'
import { usesBlade } from './outfit-pick'
import { relics, relicValue } from '../data/relics'
import { equipmentKinds, rarities } from '../data/upgrades'
import { attributes, combatPower, itemLevel, slots, slotKeys, kindFor, type Equipment, type Item } from '../progression/equipment'
import type { Profile } from '../progression/profile'
import { tuning } from '../data/tuning'

export function gearIcon(item: Equipment) {
  if(item.kind==='greatsword')return `<i class="gear-icon astral-icon" aria-hidden="true" style="background-position:${(item.rarity%2)*100}% ${item.rarity<2?0:100}%"></i>`
  const row = { spear: 0, armor: 1, accessory: 2 }[item.kind]
  return `<i class="gear-icon" aria-hidden="true" style="background-position:${item.rarity * 100 / 3}% ${row * 100 / 3}%"></i>`
}
export function signature(item: Equipment) {
  return item.relics?.length ? relics[item.relics[0]].name + '의 ' + weaponName(equipmentKinds[item.kind]) : '수련용 ' + weaponName(equipmentKinds[item.kind])
}
export function relicDescription(item: Equipment) {
  if (!item.relics?.length) return ''
  return `<ul class="relics">${item.relics.map(key =>
    `<li><strong>${relics[key].name}</strong>${powerText(key, relicValue(key, item.tier))}</li>`).join('')}</ul>`
}
const delta = (n: number, suffix: string) => {
  const value = Math.round(n * 10) / 10
  return `<b class="${value > 0 ? 'positive' : value < 0 ? 'negative' : ''}">${value > 0 ? '+' : ''}${value}${suffix}</b>`
}
export function compareWithEquipped(p: Profile, item: Item) {
  const base = attributes(tuning.player,p)
  return slotKeys.filter(slot=>kindFor(p.fighter,slot)===item.kind).map(slot=>{
    const now = p.equipped[slot]
    const after = attributes(tuning.player,{ ...p, equipped:{...p.equipped,[slot]:item} })
    const diff = combatPower(after)-combatPower(base)
    const stats = [['공격력',after.attack-base.attack,''],['공속',after.attackSpeed-base.attackSpeed,'%p'],
      ['체력',after.maxHp-base.maxHp,''],[usesBlade()?'지구력':'스태미나',after.maxStamina-base.maxStamina,''],
      ['치명타',(after.crit-base.crit)*100,'%p'],['피해 감소',(after.reduction-base.reduction)*100,'%p']] as const
    const changed = stats.filter(([,n])=>Math.abs(n)>=.05).map(([name,value,suffix])=>name+' '+delta(value,suffix))
    const lost = now?.relics?.filter(key=>!after.powers[key]).map(key=>relics[key].name) ?? []
    return `<div class="swap-summary"><div>${weaponName(slots[slot])} · 전투력 ${delta(diff, '')}</div>
      ${now?`<small>현재 ${rarities[now.rarity].name} Lv.${itemLevel(now)} ${signature(now)}</small>`:''}
      ${changed.length ? '<span>'+changed.join('　')+'</span>':''}
      ${lost.length?'<small class="negative">해제 · '+lost.join(', ')+'</small>':''}</div>`
  }).join('')
}
