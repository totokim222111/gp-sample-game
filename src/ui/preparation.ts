import { gearIcon, relicDescription, compareWithEquipped, signature } from './armory'
import { bladeOptions, bladeSkills, powerText, weaponName } from './blade-guide'
import { relicKeys, relics } from '../data/relics'
import { skillKeys, skills, type Skill } from '../data/skills'
import { keyLabel, type Bindings } from './bindings'
import { potionSlots } from './potions'
import { modifiers, stages, maxAscension } from '../data/stages'
import { fieldGuide, validPage, type Page } from './field-guide'
import { campMenu, expedition, panels, type Panel } from './expedition'
import { unlockedAscension } from '../progression/profile'
import { combatPower, itemLevel, recommendedPower } from '../progression/equipment'
export interface Destination {
  id: number
  ascension: number
  debugUnlocked: boolean
}
import { tuning } from '../data/tuning'
import { outfitPicker, savedOutfit, usesBlade } from './outfit-pick'
import {
  growth,
  equipmentKinds,
  options,
  optionKeys,
  rarities,
  statKeys,
  statNames,
  type GearOption,
} from '../data/upgrades'
import {
  attributes,
  slotKeys,
  kindFor,
  slots,
  emptyStats,
  type Equipment,
  type Item,
  type Slot,
} from '../progression/equipment'
import {
  allocate,
  dismantle,
  dismantleOutclassed,
  outclassed,
  equip,
  freePoints,
  inventoryLimit,
  slotOf,
  threshold,
  toggleSkill,
  unequip,
  type Profile,
} from '../progression/profile'

const koreanNumber = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 })
export const number = (value: number) => koreanNumber.format(value)
const percent = (value: number) => number(value * 100) + '%'
export const itemName = (item: Equipment) => rarities[item.rarity].name + ' ' + signature(item)
export const rarityText = (item: Equipment, label = itemName(item)) =>
  `<span style="color:${rarities[item.rarity].color}">${label}</span>`
function optionEffect(key: GearOption, value: number) {
  const option = options[key]
  const raw = 'unit' in option && option.unit === ''
  const unit = 'unit' in option ? option.unit : '%'
  return (
    (usesBlade()?bladeOptions[key]?.[1]??option.effect:option.effect) + ' ' + ('decrease' in option ? '−' : '+') + number(raw ? value : value * 100) + unit
  )
}
export function gearEffects(item: Equipment, comparison = '') {
  const base = [
    item.attack ? '공격력 +' + percent(item.attack) : '',
    item.hp ? '최대 체력 +' + percent(item.hp) : '',
    item.reduction ? '받는 피해 −' + percent(item.reduction) : '',
  ].filter(Boolean)
  return `${relicDescription(item)}${comparison}<ul class="gear-effects"><li>아이템 레벨 ${itemLevel(item)} · 승천 ${item.ascension ?? 0}</li>${base.map((effect) => `<li>${effect}</li>`).join('')}${item.options.map(({ key, value }) => `<li><b>${usesBlade()?bladeOptions[key]?.[0]??options[key].name:options[key].name}</b><span>${optionEffect(key, value)}</span></li>`).join('')}</ul>`
}

const benefits = {
  strength: '공격력 +' + percent(growth.strengthAttack),
  vitality: '최대 체력 +' + percent(growth.vitalityHp),
  endurance: '스태미나 +' + growth.enduranceStamina + ' · 재생 +' + percent(growth.enduranceRegen),
  technique: '치명타 +' + percent(growth.techniqueCrit) + 'p · 위력 +' + percent(growth.techniqueMultiplier) + 'p',
}
export class Preparation {
  private page: Page = 'keepers'
  private panel: Panel = 'campaign'
  private selected: number | null = null
  private bulkArmed = false
  private disarm = false
  private sorted = true
  private filter: keyof typeof equipmentKinds | 'all' = 'all'
  private message = ''
  constructor(
    private root: HTMLElement,
    private profile: Profile,
    private save: () => void,
    private destination: Destination,
    private bindings: Bindings,
  ) {
    this.render()
  }
  action(action: string) {
    this.message = ''
    const [verb, arg] = action.split('/')
    if (verb !== 'bulk-dismantle') this.bulkArmed = false
    if (verb !== 'dismantle') this.disarm = false
    if (verb === 'panel' && Object.hasOwn(panels, arg)) {
      this.panel = arg as Panel
      this.root.scrollTop = 0
    } else if (verb === 'page' && validPage(arg)) {
      this.page = arg
      this.root.scrollTop = 0
    } else if (verb === 'filter' && (arg === 'all' || Object.hasOwn(equipmentKinds, arg))) {
      this.filter = arg as typeof this.filter
    } else if (verb === 'sort') this.sorted = !this.sorted
    else if (verb === 'stage') {
      const id = Number(arg)
      if (id !== this.destination.id && (this.destination.debugUnlocked || this.profile.openedStages.includes(id)) && stages.find((s) => s.id === id)?.map) {
        this.destination.id = id
        this.destination.ascension = 0
      }
    } else if (verb === 'ascension') {
      const n = Number(arg)
      if (Number.isInteger(n) && n >= 0 && n <= this.limit) this.destination.ascension = n
    } else if (verb === 'skill') {
      const key = skillKeys.find((key) => key === arg)
      if (key && toggleSkill(this.profile, key)) this.save()
    } else if (verb === 'gear') this.selected = Number(arg)
    else {
      const key = statKeys.find((key) => key === arg)
      let changed = false
      if (key && (verb === 'add' || verb === 'minus'))
        changed = allocate(this.profile, key, verb === 'add' ? 1 : -1)
      if (verb === 'reset-stats') {
        this.profile.stats = emptyStats()
        changed = true
      }
      const slot = slotKeys.find((slot) => slot === arg)
      if (this.selected !== null && slot && verb === 'equip')
        changed = equip(this.profile, this.selected, slot)
      if (slot && verb === 'unequip') changed = unequip(this.profile, slot)
      if (verb === 'bulk-dismantle') {
        // Two presses: the first arms the button and shows exactly what will go.
        if (!this.bulkArmed) this.bulkArmed = true
        else {
          const { count, xp } = dismantleOutclassed(this.profile)
          this.bulkArmed = false
          if (count) {
            this.message = `장비 ${number(count)}개를 분해해 경험치 ${number(xp)} 획득`
            this.selected = null
            changed = true
          }
        }
      } else this.bulkArmed = false
      const selection = [...this.profile.inventory, ...this.profile.overflow, ...slotKeys.flatMap(k => this.profile.equipped[k] ?? [])].find(item => item.id === this.selected)
      if (verb === 'lock' && selection) {
        selection.locked = !selection.locked
        changed = true
      }
      if (verb === 'dismantle' && selection && !selection.locked && selection.rarity >= 2 && !this.disarm) {
        this.disarm = true
      } else if (verb === 'dismantle' && this.selected !== null) {
        this.disarm = false
        const xp = dismantle(this.profile, this.selected)
        if (xp) {
          this.message = `분해로 경험치 ${number(xp)} 획득`
          this.selected = null
          changed = true
        }
      }
      if (changed) this.save()
    }
    this.render()
    if (verb === 'gear' && this.panel === 'armory') {
      const detail = this.root.querySelector<HTMLElement>('.prepare-inspect')
      if (detail) {
        detail.scrollTop = 0
        const target = this.root.querySelector<HTMLElement>('.gear-actions')
        if (target && target.getBoundingClientRect().bottom > this.root.getBoundingClientRect().bottom)
          detail.scrollIntoView({block:'start'})
      }
    }
  }
  setProfile(profile: Profile) {
    if (profile !== this.profile) {
      this.selected = null
      this.message = ''
      this.filter='all'
      this.bulkArmed=this.disarm=false
      this.profile = profile
    }
    this.render()
  }
  private get limit() {
    return this.destination.debugUnlocked
      ? maxAscension
      : unlockedAscension(this.profile, this.destination.id)
  }
  private skillRow(key: Skill) {
    const gem=usesBlade()
    const skill = gem?{...skills[key],...bladeSkills[key]}:skills[key]
    const left = keyLabel(this.bindings.light),
      right = keyLabel(this.bindings.heavy)
    const inputs: Record<Skill, string> = {
      rollSlash: '구르기 끝 무렵 · ' + right,
      sweepChain: '회전 베기 판정 뒤 · ' + right,
      blood: left + ' + ' + right + ' · 0.1초 이내',
      insight: '자동',
      awaken: keyLabel(this.bindings.awaken),
      spinFinish: '선풍 3바퀴 뒤 · ' + right + ' 놓기',
    }
    const touchInputs: Record<Skill, string> = {
      rollSlash: '구르기 끝 무렵 · 스매시',
      sweepChain: '회전 베기 판정 뒤 · 스매시',
      blood: '스태미나가 모자라면 해방 버튼',
      insight: '자동',
      awaken: '준비되면 각성 버튼',
      spinFinish: '선풍 3바퀴 뒤 · 스매시 놓기',
    }
    if(gem){
      inputs.rollSlash=keyLabel(this.bindings.roll)+' → '+right
      inputs.sweepChain=touchInputs.sweepChain='자동'
      inputs.spinFinish='스매시 2타 뒤 · '+right
      inputs.blood=left+' + '+right+' · 동시 입력'
      touchInputs.rollSlash='어깨치기 → 스매시'
      touchInputs.insight='자동'
      touchInputs.blood='해방 버튼'
      touchInputs.spinFinish='스매시 2타 뒤 · 스매시'
    }
    const locked = this.profile.level < skill.level
    const enabled = !this.profile.disabledSkills.includes(key)
    const toggle = locked
      ? '<span class="muted">잠김</span>'
      : `<button class="secondary" data-act="skill/${key}" aria-pressed="${enabled}" aria-label="${skill.name} 사용">${enabled ? '켜짐' : '꺼짐'}</button>`
    const i = skillKeys.indexOf(key)
    return `<li class="skill-row" data-locked="${locked}"><i aria-hidden="true" class="tech-art" style="background-position:${i%3*50}% ${Math.floor(i/3)*50}%"></i><div><strong>${skill.name}</strong> <small>레벨 ${skill.level}</small><span class="skill-key desktop-only">${inputs[key]}</span><span class="skill-key touch-only">${touchInputs[key]}</span></div>${toggle}<p>${skill.description}</p></li>`
  }
  private render() {
    const p = this.profile
    const available = freePoints(p)
    const a = attributes(tuning.player, p)
    const { id, ascension } = this.destination
    const rules = modifiers(id, ascension)
    const power = combatPower(a)
    const recommended = recommendedPower(tuning.player, rules.hp, rules.damage)
    const current = slotKeys.flatMap((slot) => p.equipped[slot] ?? [])
    const selected = [...p.inventory, ...current, ...p.overflow].find(
      (item) => item.id === this.selected,
    )
    const equipped = selected ? slotOf(p, selected.id) : undefined
    const waiting = !!selected && p.overflow.includes(selected)
    const next = threshold(p.level)
    const gem=usesBlade()
    const attrRows = [
      ['공격력', number(Math.round(a.attack))],
      ['공격속도', '+' + percent(a.attackSpeed / 100)],
      ['최대 체력', number(a.maxHp)],
      gem?['체력 소모 배율',percent(Math.max(.52,100/a.maxStamina))]:['최대 스태미나', number(a.maxStamina)],
      ['크리 확률', percent(a.crit)],
      ['크리 피해', percent(a.critMultiplier)],
      gem?['체력 회수 배율',percent(a.regen/25)]:['스태미나 재생', number(a.regen) + ' / 초'],
      ...(a.reduction ? [['받는 피해', '−' + percent(a.reduction)]] : []),
    ]
    const totals = optionKeys
      .filter((key) => key !== 'attackSpeed' && a.bonuses[key])
      .map((key) => `<li>${optionEffect(key, a.bonuses[key]!)}</li>`)
    const items = p.inventory.filter(item => this.filter === 'all' || item.kind === this.filter)
    if (this.sorted) items.sort((a,b) => b.rarity-a.rarity || itemLevel(b)-itemLevel(a) || b.id-a.id)
    const active = relicKeys.filter(key => a.powers[key])
    const focused = (document.activeElement as HTMLElement | null)?.dataset.act
    const scroll = this.root.scrollTop
    this.root.innerHTML = `
      <header class="prepare-head">
        <div class="camp-rank">
          <h2 tabindex="-1">준비 화면</h2>
          <p><strong>레벨 ${number(p.level)}</strong><span>경험치 ${number(p.xp)} / ${number(next)}</span></p>
          <progress aria-label="다음 레벨 경험치" max="${next}" value="${p.xp}"></progress>
        </div>
        ${campMenu(this.panel, available, p.overflow.length)}
        <div class="prepare-actions">
          <button class="secondary" data-act="settings">설정</button>
          <button class="primary" data-act="deploy">출전 <span aria-hidden="true">→</span></button>
        </div>
      </header>
      <div class="commander">
        <div><strong>${stages[id-1].name}</strong><small>승천 ${ascension}</small></div>
        ${outfitPicker(savedOutfit(),p)}
      </div>
      <section id="pane-campaign" class="destination" aria-label="출전지 고르기" ${this.panel==='campaign'?'':'hidden'}>
        ${expedition(p, this.destination, this.limit, power, recommended)}
      </section>
      <section id="pane-guide" aria-label="도감" ${this.panel==='guide'?'':'hidden'}>
        ${this.panel==='guide'?fieldGuide(this.page,this.destination,keyLabel(this.bindings.focus)):''}
      </section>
      <div class="prepare-columns" ${this.panel==='campaign'||this.panel==='skills'||this.panel==='guide'?'hidden':''}>
        <section id="pane-growth" class="prepare-stats" ${this.panel==='growth'?'':'hidden'}>
          <div>
          <h3>${gem?'젬':'지피'} 스탯 <small>남은 점수 <b>${number(available)}</b></small></h3>
          <div class="allocation">${statKeys.map((key) => `<div><span>${statNames[key]}<small>${gem&&key==='endurance'?'행동 소모 감소 · 체력 회수 증가':benefits[key]}</small></span><button data-act="minus/${key}" aria-label="${statNames[key]} 점수 빼기" ${p.stats[key] ? '' : 'disabled'}>−</button><b>${number(p.stats[key])}</b><button data-act="add/${key}" aria-label="${statNames[key]} 점수 더하기" ${available ? '' : 'disabled'}>+</button></div>`).join('')}</div>
          <button class="secondary reset-stats" data-act="reset-stats" ${available === p.points ? 'disabled' : ''}>전부 되돌리기</button>
          </div><div><h3>전투력 <b>${number(power)}</b></h3>
          <dl class="attributes">${attrRows.map(([name, value]) => `<div><dt>${name}</dt><dd>${value}</dd></div>`).join('')}</dl>
          </div><div><h3>장비 옵션</h3>
          ${totals.length ? `<ul class="total-options">${totals.join('')}</ul>` : '<p class="muted">장착한 옵션 없음</p>'}
          ${active.length?`<h3>고유 효과</h3><ul class="relics">${active.map(key=>`<li><strong>${relics[key].name}</strong>${powerText(key,a.powers[key]!)}</li>`).join('')}</ul><p class="muted">중복 효과는 가장 높은 수치에 나머지의 절반을 더합니다.</p>`:''}
          </div>
        </section>
        <div id="pane-armory" ${this.panel==='armory'?'':'hidden'}>
        <section class="prepare-gear">
          <h3>${gem?'젬':'지피'} 장착 장비</h3>
          <div class="gear-slots">${slotKeys
            .map((slot) => {
              const item = p.equipped[slot]
              return `<div><span>${weaponName(slots[slot])}</span>${item ? this.itemButton(item, false) : '<small>비어 있음</small>'}</div>`
            })
            .join('')}</div>
          <h3>보관함 <small>${p.inventory.length} / ${inventoryLimit}</small></h3>
          <div class="gear-tools"><div class="gear-filters">${Object.entries({all:'전체', ...equipmentKinds}).filter(([key])=>key!==(gem?'spear':'greatsword')).map(([key,label])=>`<button class="secondary" data-act="filter/${key}" aria-pressed="${this.filter===key}">${weaponName(label)}</button>`).join('')}</div><button class="secondary" data-act="sort">${this.sorted?'등급순':'획득순'}</button></div>
          <div class="bag" aria-label="장비 보관함">${Array.from({ length: inventoryLimit }, (_, i) => (items[i] ? this.itemButton(items[i], true) : '<span aria-hidden="true"></span>')).join('')}</div>
          ${this.bulkButton()}
          ${p.overflow.length ? `<h3>수령 대기 <small>${p.overflow.length}개</small></h3><p class="muted">보관함에 자리가 나면 자동으로 들어갑니다.</p><div class="overflow-gear">${p.overflow.map((item) => this.itemButton(item, false)).join('')}</div>` : ''}
        </section>
        <section class="prepare-inspect" aria-label="장비 상세">
          ${
            selected
              ? `<div class="gear-heading"><h3><span>${gearIcon(selected)}${rarityText(selected)} · Lv.${itemLevel(selected)}</span> <small>${equipped ? weaponName(slots[equipped]) + '에 장착 중' : waiting ? '수령 대기' : ''}</small></h3>
              <button class="secondary" data-act="lock" title="${selected.locked?'잠금 해제':'장비 잠금'}" aria-label="${selected.locked?'잠금 해제':'장비 잠금'}" aria-pressed="${!!selected.locked}">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 10h14v11H5zm3 0V7a4 4 0 0 1 8 0${selected.locked?'v3':''}m-4 4v3"/></svg>
                <span>${selected.locked?'잠금 해제':'장비 잠금'}</span>
              </button></div>
              <div class="gear-actions">${this.itemActions(selected, equipped, waiting)}</div>
              ${gearEffects(selected,equipped ? '' : compareWithEquipped(p,selected))}`
              : `<h3>장비 상세</h3><p class="muted">${p.inventory.length || current.length ? '장비를 선택하면 옵션을 볼 수 있습니다.' : '첫 중간보스를 처치하면 희귀 이상 장비를 받습니다.'}</p><p class="gear-tip">고유 효과는 희귀 1개 · 영웅 2개 · 전설 4개입니다. 승천할수록 높은 레벨의 장비가 나옵니다.</p>`
          }
          <p class="gear-message" role="status">${this.message}</p>
        </section>
        </div>
      </div>
      <div id="pane-skills" class="prepare-loadout" ${this.panel==='skills'?'':'hidden'}>
        <section><h3>출전 물약</h3><div class="potion-grid">${potionSlots(this.bindings)}</div></section>
        <section><h3>기술</h3><ul class="skill-list">${skillKeys.map((key) => this.skillRow(key)).join('')}</ul></section>
      </div>`
    this.root.scrollTop = scroll
    if (focused) {
      const controls = [...this.root.querySelectorAll<HTMLButtonElement>('button[data-act]')]
      const [verb, stat] = focused.split('/')
      const alternate =
        verb === 'add' ? 'minus/' + stat : verb === 'minus' ? 'add/' + stat : 'add/strength'
      const next =
        controls.find((button) => button.dataset.act === focused && !button.disabled && !button.closest('[hidden]')) ??
        controls.find((button) => button.dataset.act === 'gear/' + this.selected && this.panel === 'armory') ??
        controls.find((button) => button.dataset.act === alternate && !button.disabled && this.panel === 'growth') ??
        this.root.querySelector('h2')
      next?.focus({ preventScroll: true })
    }
  }
  /** "착용 레벨 이하 모두 분해": lists the count and the experience first, then asks once more. */
  private bulkButton() {
    const targets = outclassed(this.profile)
    if (!targets.length) return '<p class="bulk-dismantle muted">일괄 분해할 장비가 없습니다.</p>'
    const xp = targets.reduce((sum, item) => sum + rarities[item.rarity].xp, 0)
    const label = this.bulkArmed
      ? `한 번 더 누르면 ${number(targets.length)}개 분해 · 경험치 +${number(xp)}`
      : `착용 레벨 이하 모두 분해 · ${number(targets.length)}개`
    return `<p class="bulk-dismantle"><button class="secondary${this.bulkArmed ? ' armed' : ''}" data-act="bulk-dismantle">${label}</button><span class="muted">모든 부위 · 장착한 것 이하의 레벨과 등급만 분해합니다. 전설과 잠긴 장비는 보존합니다.</span></p>`
  }
  private itemButton(item: Item, compact: boolean) {
    const label = compact
      ? `<small>Lv.${itemLevel(item)}</small>`
      : rarityText(item, rarities[item.rarity].name + ' Lv.' + itemLevel(item))
    return `<button class="gear-item" data-grade="${item.rarity}" title="${signature(item)} · Lv.${itemLevel(item)}" data-act="gear/${item.id}" aria-pressed="${this.selected === item.id}" aria-label="${rarities[item.rarity].name} 레벨 ${itemLevel(item)} ${weaponName(equipmentKinds[item.kind])} ${item.id}번">${gearIcon(item)}${item.locked ? '<span class="lock">◆</span>' : ''}${label}</button>`
  }
  private itemActions(item: Item, equipped: Slot | undefined, waiting: boolean) {
    if (equipped) {
      const full = this.profile.inventory.length >= inventoryLimit
      return `<button class="secondary" data-act="unequip/${equipped}" ${full ? 'disabled' : ''}>해제</button>${full ? '<p class="muted">보관함이 가득 찼습니다.</p>' : ''}`
    }
    const equipButtons = waiting
      ? ''
      : slotKeys
          .filter((slot) => kindFor(this.profile.fighter,slot) === item.kind)
          .map(
            (slot) => `<button class="secondary" data-act="equip/${slot}">${weaponName(slots[slot])} 장착</button>`,
          )
          .join('')
    return (
      equipButtons +
      `<button class="secondary${this.disarm?' armed':''}" data-act="dismantle" ${item.locked?'disabled':''}>${this.disarm?'한 번 더 눌러 분해':'분해'} · 경험치 +${rarities[item.rarity].xp}</button>`
    )
  }
}
