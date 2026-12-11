import { gearIcon, relicDescription, compareWithEquipped, signature } from './armory'
import { relicKeys, relics, describeRelic } from '../data/relics'
import { skillKeys, skills, type Skill } from '../data/skills'
import { keyLabel, type Bindings } from './bindings'
import { potionSlots } from './potions'
import { changes, modifiers, stages, stageKey, maxAscension } from '../data/stages'
import { unlockedAscension } from '../progression/profile'
import { combatPower, itemLevel, recommendedPower } from '../progression/equipment'
export interface Destination {
  id: number
  ascension: number
  debugUnlocked: boolean
}
import { tuning } from '../data/tuning'
import { outfitPicker, savedOutfit } from './outfit-pick'
import {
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
  slotKind,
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
    option.effect + ' ' + ('decrease' in option ? '−' : '+') + number(raw ? value : value * 100) + unit
  )
}
export function gearEffects(item: Equipment) {
  const base = [
    item.attack ? '공격력 +' + percent(item.attack) : '',
    item.hp ? '최대 체력 +' + percent(item.hp) : '',
    item.reduction ? '받는 피해 −' + percent(item.reduction) : '',
  ].filter(Boolean)
  return `${relicDescription(item)}<ul class="gear-effects"><li>아이템 레벨 ${itemLevel(item)} · 승천 ${item.ascension ?? 0}</li>${base.map((effect) => `<li>${effect}</li>`).join('')}${item.options.map(({ key, value }) => `<li><b>${options[key].name}</b><span>${optionEffect(key, value)}</span></li>`).join('')}</ul>`
}

export class Preparation {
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
    if (verb === 'filter' && (arg === 'all' || Object.hasOwn(equipmentKinds, arg))) {
      this.filter = arg as typeof this.filter
    } else if (verb === 'sort') this.sorted = !this.sorted
    else if (verb === 'stage') {
      const id = Number(arg)
      if (this.profile.openedStages.includes(id) && stages.find((s) => s.id === id)?.map) {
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
  }
  setProfile(profile: Profile) {
    if (profile !== this.profile) {
      this.selected = null
      this.message = ''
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
    const skill = skills[key]
    const left = keyLabel(this.bindings.light),
      right = keyLabel(this.bindings.heavy)
    const inputs: Record<Skill, string> = {
      rollSlash: '구르기 끝 무렵 · ' + right,
      sweepChain: '회전 베기 판정 뒤 · ' + right,
      blood: left + ' + ' + right + ' · 6틱 이내',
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
    const locked = this.profile.level < skill.level
    const enabled = !this.profile.disabledSkills.includes(key)
    const toggle = locked
      ? '<span class="muted">잠김</span>'
      : `<button class="secondary" data-act="skill/${key}" aria-pressed="${enabled}" aria-label="${skill.name} 사용">${enabled ? '켜짐' : '꺼짐'}</button>`
    return `<li class="skill-row"><div><strong>${skill.name}</strong> <small>레벨 ${skill.level}</small><span class="skill-key desktop-only">${inputs[key]}</span><span class="skill-key touch-only">${touchInputs[key]}</span></div>${toggle}<p>${skill.description}</p></li>`
  }
  private render() {
    const p = this.profile
    const available = freePoints(p)
    const a = attributes(tuning.player, p)
    const { id, ascension } = this.destination
    const rules = modifiers(id, ascension)
    const power = combatPower(a)
    const recommended = recommendedPower(tuning.player, rules.hp, rules.damage)
    const assessment = power < recommended * 0.85 ? '위험' : power >= recommended * 1.5 ? '쉬움' : '적정'
    const conditions = changes.filter(([n]) => n <= ascension).map(([, label]) => label)
    const current = slotKeys.flatMap((slot) => p.equipped[slot] ?? [])
    const selected = [...p.inventory, ...current, ...p.overflow].find(
      (item) => item.id === this.selected,
    )
    const equipped = selected ? slotOf(p, selected.id) : undefined
    const waiting = !!selected && p.overflow.includes(selected)
    const next = threshold(p.level)
    const attrRows = [
      ['공격력', number(Math.round(a.attack))],
      ['공격속도', '+' + percent(a.attackSpeed / 100)],
      ['최대 체력', number(a.maxHp)],
      ['최대 스태미나', number(a.maxStamina)],
      ['크리 확률', percent(a.crit)],
      ['크리 피해', percent(a.critMultiplier)],
      ['스태미나 재생', number(a.regen) + ' / 초'],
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
        <div><h2 tabindex="-1">준비 화면</h2><p><strong>레벨 ${number(p.level)}</strong><span>경험치 ${number(p.xp)} / ${number(next)}</span></p>
          <progress aria-label="다음 레벨 경험치" max="${next}" value="${p.xp}"></progress></div>
        ${outfitPicker(savedOutfit())}
        <div class="prepare-actions"><button class="secondary" data-act="settings">설정</button>
          <button class="primary" data-act="deploy">출전 <span aria-hidden="true">↗</span></button></div>
      </header>
      <section class="destination" aria-label="출전지 고르기"><h3>출전지</h3>
        <div class="stage-list">${stages
          .map((stage) => {
            const open = p.openedStages.includes(stage.id)
            const state = !stage.map ? (open ? '해금 · 준비 중' : '잠김') : open ? '' : '잠김'
            return `<button class="secondary" data-act="stage/${stage.id}" aria-pressed="${id === stage.id}" ${state ? 'disabled' : ''}>${stage.id}. ${stage.name}${state ? ' · ' + state : ''}</button>`
          })
          .join('')}</div>
        <div class="stage-stats"><label>승천 <select id="ascension" aria-label="승천 단계">${Array.from({ length: maxAscension + 1 }, (_, n) => `<option value="${n}" ${ascension === n ? 'selected' : ''} ${n > this.limit ? 'disabled' : ''}>${n}${n > this.limit ? ' · 잠김' : ''}</option>`).join('')}</select></label>
        <span>내 전투력 <b>${number(power)}</b></span><span>권장 <b>${number(recommended)}</b> · ${assessment}</span>
        <span>최고 점수 <b>${number(p.scores[stageKey(id, ascension)] ?? 0)}</b></span></div>
        <p class="muted">${conditions.length ? conditions.join(' · ') : '기본 공세'} · 적 체력 ×${rules.hp.toFixed(2)} · 피해 ×${rules.damage.toFixed(2)} · 점수 ×${(rules.stageScore * rules.ascensionScore).toFixed(2)} · 경험치 ×${rules.xp.toFixed(2)} · 드롭 Lv.${rules.tier+1}${ascension ? ' · 희귀 이상 +' + 2 * ascension + '%p' : ''}</p></section>
      <div class="prepare-columns">
        <section class="prepare-stats">
          <h3>스탯 <small>남은 점수 <b>${number(available)}</b></small></h3>
          <div class="allocation">${statKeys.map((key) => `<div><span>${statNames[key]}</span><button data-act="minus/${key}" aria-label="${statNames[key]} 점수 빼기" ${p.stats[key] ? '' : 'disabled'}>−</button><b>${number(p.stats[key])}</b><button data-act="add/${key}" aria-label="${statNames[key]} 점수 더하기" ${available ? '' : 'disabled'}>+</button></div>`).join('')}</div>
          <button class="secondary reset-stats" data-act="reset-stats" ${available === p.points ? 'disabled' : ''}>전부 되돌리기</button>
          <h3>현재 능력치</h3>
          <dl class="attributes">${attrRows.map(([name, value]) => `<div><dt>${name}</dt><dd>${value}</dd></div>`).join('')}</dl>
          <h3>적용 중인 옵션</h3>
          ${totals.length ? `<ul class="total-options">${totals.join('')}</ul>` : '<p class="muted">장착한 옵션 없음</p>'}
          ${active.length?`<h3>고유 효과</h3><ul class="relics">${active.map(key=>`<li><strong>${relics[key].name}</strong>${describeRelic(key,a.powers[key]!)}</li>`).join('')}</ul><p class="muted">중복 효과는 가장 높은 수치에 나머지의 절반을 더합니다.</p>`:''}
        </section>
        <section class="prepare-gear">
          <h3>장착 장비</h3>
          <div class="gear-slots">${slotKeys
            .map((slot) => {
              const item = p.equipped[slot]
              return `<div><span>${slots[slot]}</span>${item ? this.itemButton(item, false) : '<small>비어 있음</small>'}</div>`
            })
            .join('')}</div>
          <h3>보관함 <small>${p.inventory.length} / ${inventoryLimit}</small></h3>
          <div class="gear-tools"><div class="gear-filters">${Object.entries({all:'전체', ...equipmentKinds}).map(([key,label])=>`<button class="secondary" data-act="filter/${key}" aria-pressed="${this.filter===key}">${label}</button>`).join('')}</div><button class="secondary" data-act="sort">${this.sorted?'등급순':'획득순'}</button></div>
          <div class="bag" aria-label="장비 보관함">${Array.from({ length: inventoryLimit }, (_, i) => (items[i] ? this.itemButton(items[i], true) : '<span aria-hidden="true"></span>')).join('')}</div>
          ${this.bulkButton()}
          ${p.overflow.length ? `<h3>수령 대기 <small>${p.overflow.length}개</small></h3><p class="muted">보관함에 자리가 나면 자동으로 들어갑니다.</p><div class="overflow-gear">${p.overflow.map((item) => this.itemButton(item, false)).join('')}</div>` : ''}
        </section>
        <section class="prepare-inspect" aria-label="장비 상세">
          ${
            selected
              ? `<h3><span>${gearIcon(selected)}${rarityText(selected)} · Lv.${itemLevel(selected)}</span> <small>${equipped ? slots[equipped] + '에 장착 중' : waiting ? '수령 대기' : ''}</small></h3>
              <div class="gear-actions">${this.itemActions(selected, equipped, waiting)}<button class="secondary" data-act="lock" aria-pressed="${!!selected.locked}">${selected.locked?'잠금 해제':'장비 잠금'}</button></div>
              ${equipped ? '' : compareWithEquipped(p,selected)}${gearEffects(selected)}`
              : `<h3>장비 상세</h3><p class="muted">${p.inventory.length || current.length ? '장비를 선택하면 옵션을 볼 수 있습니다.' : '첫 중간보스를 처치하면 희귀 이상 장비를 받습니다.'}</p><p class="gear-tip">고유 효과는 희귀 1개 · 영웅 2개 · 전설 4개입니다. 승천할수록 높은 레벨의 장비가 나옵니다.</p>`
          }
          <p class="gear-message" role="status">${this.message}</p>
        </section>
      </div>
      <div class="prepare-loadout">
        <section><h3>가지고 출전하는 물약</h3><div class="potion-grid">${potionSlots(this.bindings)}</div></section>
        <section><h3>기술</h3><ul class="skill-list">${skillKeys.map((key) => this.skillRow(key)).join('')}</ul></section>
      </div>`
    this.root.scrollTop = scroll
    if (focused) {
      const controls = [...this.root.querySelectorAll<HTMLButtonElement>('button[data-act]')]
      const [verb, stat] = focused.split('/')
      const alternate =
        verb === 'add' ? 'minus/' + stat : verb === 'minus' ? 'add/' + stat : 'add/strength'
      const next =
        controls.find((button) => button.dataset.act === focused && !button.disabled) ??
        controls.find((button) => button.dataset.act === 'gear/' + this.selected) ??
        controls.find((button) => button.dataset.act === alternate && !button.disabled) ??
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
    return `<button class="gear-item" data-grade="${item.rarity}" title="${signature(item)} · Lv.${itemLevel(item)}" data-act="gear/${item.id}" aria-pressed="${this.selected === item.id}" aria-label="${rarities[item.rarity].name} 레벨 ${itemLevel(item)} ${equipmentKinds[item.kind]} ${item.id}번">${gearIcon(item)}${item.locked ? '<span class="lock">◆</span>' : ''}${label}</button>`
  }
  private itemActions(item: Item, equipped: Slot | undefined, waiting: boolean) {
    if (equipped) {
      const full = this.profile.inventory.length >= inventoryLimit
      return `<button class="secondary" data-act="unequip/${equipped}" ${full ? 'disabled' : ''}>해제</button>${full ? '<p class="muted">보관함이 가득 찼습니다.</p>' : ''}`
    }
    const equipButtons = waiting
      ? ''
      : slotKeys
          .filter((slot) => slotKind[slot] === item.kind)
          .map(
            (slot) => `<button class="secondary" data-act="equip/${slot}">${slots[slot]} 장착</button>`,
          )
          .join('')
    return (
      equipButtons +
      `<button class="secondary${this.disarm?' armed':''}" data-act="dismantle" ${item.locked?'disabled':''}>${this.disarm?'한 번 더 눌러 분해':'분해'} · 경험치 +${rarities[item.rarity].xp}</button>`
    )
  }
}
