import { spirits, type Spirit } from '../data/apparitions'
import type { Mutation } from '../combat/mutations'
import { vec, type Vec } from '../core/math'
import { enemies, miniRules, type EnemyAttack, type EnemyKind } from '../data/enemies'
import { Poise } from '../combat/poise'
import { tuning } from '../data/tuning'
import { armorThresholds, type ArmorThresholds, type ImpactTarget } from '../combat/impact'
import { ImpactClock, tickUnit } from '../core/tempo'
export type EnemyState = 'chase' | 'wind' | 'active' | 'rest'
export class Enemy {
  /** Progress of a cancellable regional attack. Zero outside a cast. */
  channel=0
  spirit?: Spirit
  readonly mutations: Mutation[] = []
  hasMutation(key:Mutation) { return this.mutations.includes(key) }
  get elite() { return this.mutations.length>0 }
  get size() { return this.fragment ? .67 : this.elite && this.definition?.role==='normal' ? 1.12 : 1 }
  get stride() { return this.hasMutation('swift') ? 1.4 : 1 }
  get incoming() { return this.guarded ? .5 : 1 }
  guarded=false
  fragment=false
  lastWound=0
  prev: Vec
  yaw = 0
  state: EnemyState = 'chase'
  age = 0
  cool = 0
  readonly impactClock = new ImpactClock()
  get stop() { return this.impactClock.stop }
  set stop(ticks: number) { this.impactClock.stop = ticks }
  motionClock = 0
  private motionRemainder = 0
  get poseAge() { return this.age + this.motionRemainder }
  flash = 0
  stagger = 0
  staggerDuration = 0
  staggerImmuneUntil = 0
  recoil = 0
  recoilYaw = 0
  armorFlash = 0
  armorDisabledUntil = 0
  private armorDamage = 0
  private armorDamageAt = 0
  vx = 0
  vz = 0
  vy = 0
  height = 0
  poise = new Poise()
  guardUntil = 0
  auraUntil = 0
  auraBoost = 0
  get empowered() {
    return this.auraBoost > 0
  }
  enrage = false
  clockRemainder = 0
  target?: Vec
  followUp = false
  chargeLeft = 0
  chargeHits = new Set<number>()
  formation?: number
  formationOffset = 0
  attackNotBefore = 0
  attackIndex = 0
  dealt = false
  pattern = 0
  wind = 0
  active = 0
  cowering = false
  rangedMelee = false
  rangedMeleeCool = 0
  rangedRecovery = 0
  retreatDistance = 0
  retreatCooldown = 0
  /** Ticks left of running from the field when a boss arrives (STAGES 2.1.2). */
  fleeing = 0
  shieldHp: number
  owner?: Enemy
  bossSummon = false
  get countsForGate() {
    return this.spirit !== 1 && this.definition?.role === 'normal' && this.kind !== 'mortar' && !this.bossSummon
  }
  radius: number
  maxHp: number
  hp: number
  constructor(
    readonly id: number,
    readonly kind: EnemyKind | 'boss',
    public pos = vec(),
    hp = 130,
    radius = 0.35,
  ) {
    this.prev = { ...pos }
    this.hp = this.maxHp = hp
    this.radius = radius
    this.shieldHp = kind === 'tower' ? miniRules.tower.shieldHp : 0
  }
  get definition() {
    if (this.spirit) return spirits[this.spirit].def
    return this.kind === 'boss' ? undefined : enemies[this.kind]
  }
  get impactTarget(): ImpactTarget { return this.kind === 'boss' ? 'boss' : this.definition?.role ?? 'normal' }
  protected get armorDefinition(): { armored?: boolean; armorThresholds?: Partial<ArmorThresholds> } | undefined {
    return this.definition
  }
  get attackArmored() { return !!this.attack?.superArmor }
  private get armorAttackActive() { return (this.state === 'wind' || this.state === 'active') && this.attackArmored }
  private get baseArmored() { return !!this.armorDefinition?.armored }
  hasArmor(tick: number) {
    return this.hp > 0 && !this.poise.groggy && tick >= this.armorDisabledUntil &&
      (this.armorAttackActive || this.baseArmored)
  }
  armorRim(tick: number) {
    if (!this.hasArmor(tick)) return 0
    const baseline = this.baseArmored && tick >= this.armorDisabledUntil ? (this.impactTarget === 'boss' ? .5 : .26) : 0
    return Math.max(baseline, this.armorAttackActive ? 1.1 * this.armorFlash / 12 : 0)
  }
  breakArmor(poise: number, tick: number) {
    if (!this.hasArmor(tick)) return false
    const limits = { ...armorThresholds(this.impactTarget, this.baseArmored), ...this.armorDefinition?.armorThresholds }
    // Always-armoured enemies have no attack window to reset the tally, so it bleeds off instead:
    // steady chip damage never breaks them, a burst (fury, a thrown prop, a crit smash) does.
    if (this.baseArmored) this.armorDamage = Math.max(0, this.armorDamage - (tick - this.armorDamageAt) * 0.5)
    this.armorDamageAt = tick
    this.armorDamage += poise
    if (poise < limits.single && this.armorDamage < limits.total) return false
    this.armorDamage = this.armorFlash = 0
    if (this.baseArmored) this.armorDisabledUntil = tick + 240
    return true
  }
  cancelAttack() {
    this.set('chase')
    this.followUp = false
    this.chargeLeft = 0
  }
  staggerAttack(ticks: number) {
    this.cancelAttack()
    this.staggerDuration = this.stagger = ticks
  }
  stepStagger(tick: number, rate: number) {
    if (this.stagger <= 0) return false
    this.stagger = Math.max(0, this.stagger - rate)
    if (!this.stagger && this.staggerDuration) this.staggerImmuneUntil = tick + 61
    return true
  }
  stepImpact(tick: number) {
    const rate = this.impactClock.step(tick) / tickUnit
    this.motionClock += rate
    this.flash = Math.max(0, this.flash - rate)
    this.recoil = Math.max(0, this.recoil - rate)
    this.armorFlash = Math.max(0, this.armorFlash - rate)
    if (this.poise.groggy) this.armorDamage = 0
    return rate
  }
  wholeMotionTick(rate: number) {
    this.motionRemainder += rate
    if (this.motionRemainder < 1) return false
    this.motionRemainder -= 1
    return true
  }
  get usesRangedRules() {
    return this.kind === 'gunner' || !!this.definition?.ranged
  }
  get aimingRanged() {
    return !!this.definition?.ranged && !this.rangedMelee && (this.state === 'wind' || this.state === 'active')
  }
  get attack(): EnemyAttack | undefined {
    return this.rangedMelee ? tuning.ranged.cowerAttack : this.definition?.attacks[this.attackIndex]
  }
  get canBePushedAside() {
    return (
      this.kind !== 'boss' && this.kind !== 'mortar' && !this.hasMutation('iron') &&
      enemies[this.kind].role === 'normal' &&
      enemies[this.kind].movement.kind === 'chase'
    )
  }
  actionTicks(useAura=true) {
    this.clockRemainder += (useAura ? Math.round(this.auraBoost * 10) : 0) + (this.hasMutation('swift') ? 4 : 0)
    const elapsed = 1 + Math.floor(this.clockRemainder / 10)
    this.clockRemainder %= 10
    return elapsed
  }
  set(s: EnemyState) {
    this.state = s
    if (s === 'chase') {
      this.target = undefined
      this.rangedMelee = false
    }
    this.age = 0
    this.motionRemainder = 0
    this.dealt = false
    if (s === 'wind') {
      this.armorFlash = this.attackArmored ? 12 : 0
      if (!this.baseArmored) this.armorDamage = 0
    } else if (s !== 'active' && !this.baseArmored) this.armorDamage = 0
  }
  flinch(ticks: number) {
    this.stagger = ticks
    if (ticks > 0) this.set('chase')
  }
}
