import { BladeGuard, bladeTiming, drive } from './greatsword'
import { startingPotions } from '../data/props'
import { miniRules } from '../data/enemies'
import { Buffer, type Button, type Input } from '../core/input'
import { angleDelta, clamp, constrain, offset, Random, travelLimit, vec, type Vec } from '../core/math'
import { type Action, type Attack, continuous, isAttack, isSmash } from '../data/moves'
import { skillRules as rules, type Skill } from '../data/skills'
import { tuning } from '../data/tuning'
import type { Relic } from '../data/relics'
import type { GearOption } from '../data/upgrades'
import { attributes, emptyEquipped, emptyStats, type Build } from '../progression/equipment'
import type { Area } from './geometry'
import { stepDistance } from './movement'
import type { ImpactTarget } from './impact'
import type { Enemy } from '../entities/enemy'
import { tickUnit, fixedRate, ImpactClock } from '../core/tempo'
export type Grade = 'weak' | 'medium' | 'strong'
export interface Swing {
  id: number
  attack: Attack
  counter?: boolean
  guaranteedCrit?: boolean
  critical?: boolean
  power?: number
  hit: Set<number>
  connected: boolean
  impact?: { target: ImpactTarget; broken: boolean; start?: number; stop: number; shook: boolean; actors: Set<Enemy> }
  area: Area
  origin: Vec
  yaw: number
}
export interface PlayerHooks {
  aimReply?: (heading:number) => {yaw:number,travel:number}|undefined
  relic?: (key: Relic) => void
  hurt?: (grade: Grade) => void
  strike?: (s: Swing) => void
  sound?: (name: string) => void
  use?: () => boolean
  drop?: () => void
  lift?: () => void
  propAttack?: (s: Swing) => void
  potion?: (kind: number) => void
  awaken?: () => void
  advance?: (from: Vec, yaw: number, length: number, fury: boolean) => number
  aimStrike?: () => number | undefined
  aimFury?: (look: number, move: Vec) => number
}
const p = tuning.player
type AttackKey = 'light' | 'heavy'
interface AttackEdge {
  key: AttackKey
  tick: number
  rollSlash: boolean
  fury: boolean
}
export const heavyFor = (chain: number): Attack => `heavy${clamp(chain, 1, 4)}` as Attack
export function damage(attack: number, power: number, crit: number, roll: number, bonus = 1) {
  return attack * power * crit * (1 - p.damageSpread + 2 * p.damageSpread * roll) * bonus
}
export class Player {
  pos = vec()
  prev = vec()
  yaw = 0
  prevYaw = 0
  hp: number
  stamina: number
  readonly blade?: BladeGuard
  get absorbing() {
    return !!this.blade && this.state==='roll' && this.age<=drive.activeEnd
  }
  get bladeLink() {
    return !!this.blade && (this.state==='roll'||this.tick<=this.rollEndedAt+13)
  }
  get bladeCharged() {
    return !!this.blade && this.tick<this.blade.chargedUntil
  }
  get bladePair() {
    return !!this.blade && (this.state==='heavy1' && this.blade.linked || this.state==='heavy2')
  }
  restoreBreath(amount:number) {
    this.stamina=Math.min(this.maxStamina,this.stamina+amount)
  }
  attributes: ReturnType<typeof attributes>
  state: Action = 'idle'
  private actionAge = 0
  get age() { return this.actionAge / tickUnit }
  set age(ticks: number) { this.actionAge = Math.round(ticks * tickUnit) }
  chain = 0
  tick = 0
  readonly impactClock = new ImpactClock()
  get stop() { return this.impactClock.stop }
  set stop(ticks: number) { this.impactClock.stop = ticks }
  exhaustUntil = 0
  lastSpend = -1000
  immuneUntil = 0
  furyUntil = 0
  chainUntil = 0
  resume: Attack = 'heavy1'
  recovery = 0
  pulses = 0
  nextPulse = 0
  swing?: Swing
  swingTick = -1
  serial = 0
  readonly unlockedSkills: readonly Skill[]
  galeUntil = 0
  revived = false
  bloodUntil = 0
  bloodFlashUntil = 0
  bloodHpBefore = 0
  insightUntil = 0
  insightFlashUntil = 0
  awakenUntil = 0
  awakenReadyAt = 0
  sweepStage = 1
  potionFlash = [0, 0, 0, 0]
  private rollEndedAt = -Infinity
  private rollSlashInput = false
  private readThisRoll = false
  counterUntil = 0
  counterFlashUntil = 0
  private countering = false
  private replyDistance = 0
  get counterReady() { return this.counterUntil>this.tick && (this.state==='roll' || this.atRest()) }
  private assuredSmash = false
  private pending?: AttackEdge
  private resumeSweep = 1
  private queuedFury = false
  private queuedLight4 = false
  private furyChain = 0
  private advanceBlocked = false
  private travelAge = 0
  buffer = new Buffer()
  releasePose: { action: Attack; age: number } | null = null
  carrying = false
  netted = false
  launchAt = -Infinity
  get launchHeight() {
    const age = this.tick - this.launchAt
    return this.state === 'down' && age < 36 ? 2.3 * Math.sin(Math.PI * age / 36) : 0
  }
  moveSlowUntil = 0
  potions = [...startingPotions] as number[]
  drinkKind = 0
  healUntil = 0
  boostUntil = 0
  lastSpin = 0
  spinTicks = 0
  constructor(
    readonly random = new Random(1),
    readonly hooks: PlayerHooks = {},
    private readonly build: Build = { stats: emptyStats(), equipped: emptyEquipped() },
  ) {
    if(build.greatsword)this.blade=new BladeGuard()
    this.unlockedSkills = Object.freeze([...(build.skills ?? [])])
    this.attributes = attributes(p, build)
    this.hp = this.maxHp
    this.stamina = this.maxStamina
  }
  refreshAttributes() {
    const old = this.attributes
    this.attributes = attributes(p, this.build)
    this.hp = clamp(this.hp + this.maxHp - old.maxHp, 0, this.maxHp)
    this.stamina = clamp(this.stamina + this.maxStamina - old.maxStamina, 0, this.maxStamina)
  }
  bonus(k: GearOption) {
    return this.attributes.bonuses[k] ?? 0
  }
  get maxHp() {
    return this.attributes.maxHp
  }
  get maxStamina() {
    return this.attributes.maxStamina
  }
  has(skill: Skill) {
    return this.unlockedSkills.includes(skill)
  }
  get awakened() {
    return this.tick < this.awakenUntil
  }
  get awakenRemainSec() {
    return Math.max(0, this.awakenUntil - this.tick) / 60
  }
  get awakenCooldownSec() {
    return Math.max(0, this.awakenReadyAt - this.tick) / 60
  }
  get rangeFactor() {
    return this.awakened ? rules.awakenRange : 1
  }
  get staminaFactor() {
    return this.awakened ? rules.awakenCost : 1
  }
  private get baseRollCost() {
    return (this.blade ? drive.cost : p.rollCost) * Math.max(0, 1 - this.bonus('roll'))
  }
  get rollCost() {
    return this.baseRollCost * this.staminaFactor
  }
  get rollSlashWindow() {
    return (
      this.has('rollSlash') &&
      (this.state === 'roll'
        ? this.age + 1 >= p.rollTicks - rules.rollWindow
        : this.tick > this.rollEndedAt && this.tick <= this.rollEndedAt + rules.rollWindow)
    )
  }
  timing(a: Attack) {
    return this.blade ? bladeTiming(a) : tuning.moves[a]
  }
  get currentAttackSpeed() {
    const gust = this.tick < this.galeUntil ? this.attributes.powers.gale ?? 0 : 0
    return Math.min(150, this.attributes.attackSpeed + gust * 100)
  }
  private get attackStep() {
    return fixedRate((1 + this.currentAttackSpeed / 100) * (this.awakened ? rules.awakenAttack : 1))
  }
  get attackRate() {
    return this.attackStep / tickUnit
  }
  get actionRate() {
    const rate = isAttack(this.state) || this.state === 'recover' ? this.attackRate : 1
    return rate * this.impactClock.rate / tickUnit
  }
  pulseInterval(a: Attack) {
    return Math.max(
      1,
      Math.round(this.timing(a).interval * (a === 'heavy3' ? 1 - this.bonus('interval') : 1)),
    )
  }
  poseAge(a: Attack, age: number) {
    const { wind, interval } = this.timing(a)
    return continuous(a) && age >= wind ? wind + (age - wind) * interval / this.pulseInterval(a) : age
  }
  get furyWindowOpen() {
    return this.furyTicks > 0
  }
  get furyTicks() {
    return this.blade?0:Math.max(0, this.furyUntil - this.tick)
  }
  get furyRushing() {
    const m = this.timing('fury')
    return this.state === 'fury' && this.age >= m.wind && this.age < m.wind + m.active
  }
  get invincible() {
    return (
      this.tick < this.immuneUntil ||
      // Knocked down: follow-up hits of a boss string must not be guaranteed (DESIGN 3.8).
      this.state === 'down' ||
      (this.countering && this.state==='heavy2' && this.age < this.timing('heavy2').wind+2) ||
      (this.state === 'fury' && this.age < this.timing('fury').wind + this.timing('fury').active) ||
      (!this.blade && this.state === 'roll' && this.age >= p.invStart && this.age <= p.invEnd)
    )
  }
  get superArmor() {
    if(this.blade && (this.state==='heavy1'||this.state==='heavy2'))
      return this.blade.empowered || this.age>=this.timing(this.state).wind-4
    return (this.state === 'heavy4' && this.age >= this.timing('heavy4').wind) || this.state === 'spinFinish'
  }
  set(a: Action) {
    if (this.state.startsWith('light')) this.chainUntil = this.tick + p.chainIdle
    if (a.startsWith('light')) this.chainUntil = Infinity
    if(this.blade && a!=='heavy1' && a!=='heavy2') {
      this.blade.linked=false
      this.blade.empowered=false
    }
    this.state = a
    this.sweepStage = 1
    this.assuredSmash = false
    this.countering = false
    this.queuedLight4 = false
    this.age = 0
    this.advanceBlocked = false
    this.travelAge = 0
    this.swing = undefined
    this.pulses = 0
    this.nextPulse = isAttack(a) ? this.timing(a).wind : 0
  }
  private spend(n: number) {
    if (n <= 0) return
    if (this.blade) return this.blade.spend(this,n)
    this.stamina = Math.max(0, this.stamina - n * this.staminaFactor)
    this.lastSpend = this.tick
    if (this.stamina <= 1e-8) {
      this.stamina = 0
      this.exhaustUntil = this.tick + p.exhaust
    }
  }
  private canPay(n: number) {
    if (this.blade) return this.hp>0
    return this.tick >= this.exhaustUntil && this.stamina + 1e-8 >= n * this.staminaFactor
  }
  private turn(v: Vec) {
    if (v.x || v.z) this.yaw = Math.atan2(v.x, v.z)
  }
  private travel(yaw: number, n: number) {
    this.pos = offset(
      this.pos,
      yaw,
      (n / 60) *
        (this.awakened ? rules.awakenMove : 1) *
        (this.netted && this.state !== 'roll' ? 0.5 : 1) *
        (this.state !== 'roll' && this.tick < this.moveSlowUntil ? miniRules.hound.slowFactor : 1),
    )
    constrain(this.pos)
  }
  private advance(length: number, fury: boolean) {
    if (this.advanceBlocked || length <= 0) return 0
    if (this.netted) length *= 0.5
    const requested = Math.min(length, travelLimit(this.pos, this.yaw, 44.66))
    const actual = this.hooks.advance?.(this.pos, this.yaw, requested, fury) ?? requested
    if (actual + 1e-6 < length) this.advanceBlocked = true
    this.pos = offset(this.pos, this.yaw, actual)
    return actual
  }
  private breakChain() {
    this.chain = 0
    this.furyUntil = 0
    this.queuedFury = false
  }
  hurt(value: number, grade: Grade, god = false, continuousDamage = false) {
    if (this.invincible) {
      if (!continuousDamage) this.readEvade()
      return false
    }
    const guard=this.blade && this.absorbing && !continuousDamage
    if (guard) {
      this.blade!.guard(this,value,god)
      if (this.has('insight')) this.insightUntil=this.tick+rules.insightWindow
      if (this.hp>0) return true
    } else if (!god) this.hp = Math.max(0, this.hp - value * (1 - this.attributes.reduction))
    if (!this.hp && !this.revived && this.attributes.powers.ward) {
      this.revived = true
      this.hp = this.maxHp * Math.min(1, this.attributes.powers.ward)
      this.immuneUntil = this.tick + 120
      this.hooks.relic?.('ward')
    }
    this.hooks.hurt?.(grade)
    if (!continuousDamage) this.hooks.sound?.('hurt')
    if (this.superArmor && grade !== 'strong' && !continuousDamage) {
      this.impactClock.hold(1, 0, this.tick)
      return true
    }
    if (grade === 'weak') return true
    this.breakChain()
    this.buffer.clear()
    this.pending = undefined
    this.rollSlashInput = false
    this.hooks.drop?.()
    this.carrying = false
    this.impactClock.clear()
    this.set(grade === 'strong' ? 'down' : 'flinch')
    return true
  }
  readEvade() {
    if (this.blade) return
    if (
      this.readThisRoll ||
      this.state !== 'roll' ||
      this.age < p.invStart ||
      this.age > p.invEnd
    )
      return
    this.readThisRoll = true
    // Only the leading edge of the roll rewards an active counter. A damage-over-time tick never qualifies.
    if (this.age<=10) {
      this.counterUntil=this.tick+48
      this.counterFlashUntil=this.tick+15
      this.stamina=Math.min(this.maxStamina,this.stamina+12)
      this.exhaustUntil=0
      this.hooks.sound?.('perfect')
    }
    if(!this.has('insight'))return
    this.insightUntil = this.tick + rules.insightWindow
    this.insightFlashUntil = this.tick + 22
    this.hooks.sound?.('insight')
  }
  private startAttack(a: Attack, v: Vec, look: number, step = 1, counter=false) {
    const heading = v.x || v.z ? Math.atan2(v.x, v.z) : look
    this.yaw = a === 'fury' ? (this.hooks.aimFury?.(look, v) ?? heading) : (this.hooks.aimStrike?.() ?? heading)
    if(this.blade && (a==='heavy1'||a==='heavy2'||a==='spinFinish')) {
      const second=a==='heavy2'&&this.state==='heavy1'
      this.blade.linked=a==='heavy1' && this.bladeLink
      if(!second) this.blade.empowered=this.bladeCharged
      this.blade.chargedUntil=0
      this.rollEndedAt=-Infinity
      if(this.blade.empowered&&!second)this.hooks.sound?.('riposte')
    }
    this.set(a)
    this.sweepStage = step
    if (isSmash(a)) {
      this.assuredSmash = this.insightUntil > 0 && this.tick <= this.insightUntil
      if (this.assuredSmash) this.insightUntil = 0
      this.buffer.take('heavy', this.tick)
      this.resume = a === 'spinFinish' ? 'heavy4' : a
      this.resumeSweep = step
      this.countering=counter
      if(counter) {
        const aim=this.hooks.aimReply?.(heading)
        this.replyDistance=aim?.travel??0
        if(aim)this.yaw=aim.yaw
      }
      if(!counter) {
        if(this.blade) {
          const fast=this.blade.linked && this.has('rollSlash')
          this.spend(this.timing(a).cost*(fast?.5:1)*Math.max(.3,1-this.bonus('drain')))
          if(this.blade.linked) this.age=fast?6:4
        } else this.spend(step>1 ? rules.sweepCost : this.timing(a).cost)
      }
      if (a === 'dashSmash') this.chain = 0
    }
    if (a === 'fury') {
      this.furyUntil = 0
      this.chainUntil = this.tick + p.chainIdle
      this.chain = p.keepChain ? this.furyChain : 0
    }
    this.hooks.sound?.(a === 'fury' ? 'furyWind' : this.blade&&isSmash(a) ? 'bladeWind' : 'swing')
  }
  private roll(v: Vec) {
    this.hooks.drop?.()
    this.carrying = false
    this.spend(this.baseRollCost)
    this.readThisRoll = false
    this.counterUntil = 0
    this.rollEndedAt = -Infinity
    this.rollSlashInput = false
    this.turn(v)
    this.set('roll')
    if (this.attributes.powers.gale) {
      this.galeUntil = this.tick + 180
      this.hooks.relic?.('gale')
    }
    this.breakChain()
    if(this.blade)this.blade.guardUntil=0
    this.hooks.sound?.(this.blade?'drive':'roll')
  }
  private interruptible() {
    if (this.state === 'idle' || this.state === 'walk' || this.state === 'dash') return true
    if (this.state === 'recover') return p.cancelRecovery || this.age >= this.recovery
    if (!isAttack(this.state) || continuous(this.state)) return false
    const m = this.timing(this.state)
    const end = m.wind + m.active
    return this.age >= (p.cancelRecovery ? Math.max(end, m.link) : end + m.recovery)
  }
  private endHold() {
    const a = this.state
    if (!continuous(a)) return
    this.recovery =
      a === 'heavy4' && this.tick < this.exhaustUntil
        ? p.exhaustRecovery
        : this.timing(a as Attack).recovery
    this.releasePose = { action: a as Attack, age: this.poseAge(a as Attack, this.age) }
    this.set('recover')
  }
  private shouldEndHold(held: boolean) {
    return this.pulses >= p.minHits && (!held || this.stamina === 0 || this.tick < this.exhaustUntil)
  }
  private finishHold(held: boolean, direction: Vec, look: number) {
    const m = this.timing('heavy4')
    if (
      this.state === 'heavy4' &&
      this.has('spinFinish') &&
      !held &&
      this.stamina > 0 &&
      this.tick >= this.exhaustUntil &&
      this.age - m.wind >= rules.finishTurns * Math.max(1, m.interval)
    ) {
      this.startAttack('spinFinish', direction, look)
    } else this.endHold()
  }
  private emit(a: Attack, origin = this.pos, pathReach?: number) {
    const m = this.timing(a)
    const variant = !this.blade && a === 'heavy2' ? rules.sweeps[this.sweepStage - 2] : undefined
    const area: Area = {
      shape: m.shape,
      angle: m.angle,
      width: m.width * this.rangeFactor,
      reach: pathReach ?? (variant?.reach ?? m.reach) * this.rangeFactor,
    }
    if (a === 'heavy4' || (this.blade && (a==='heavy2'||a==='spinFinish'))) area.reach *= 1 + this.bonus('radius')
    const swing: Swing = {
      id: ++this.serial,
      attack: a,
      guaranteedCrit: this.assuredSmash,
      counter: this.countering || (this.blade?.empowered && (a==='heavy1'||a==='heavy2'||a==='spinFinish')),
      power: this.blade ? m.power*(this.blade.empowered ? 1.42 : 1)*
        (a==='heavy2' && this.has('sweepChain') ? 1.15:1) : this.countering ? m.power * 1.45 : variant?.power,
      hit: new Set(),
      connected: false,
      area,
      origin: { ...origin },
      yaw: this.yaw,
    }
    this.swing = swing
    this.swingTick = this.tick
    this.pulses++
    if (continuous(a)) this.hooks.sound?.('pulse')
    if (a === 'slam') swing.origin = offset(this.pos, this.yaw, tuning.props.slamOffset)
    if (a === 'slam' || a === 'toss') {
      this.carrying = false
      this.hooks.propAttack?.(swing)
    }
    if (a !== 'toss') this.hooks.strike?.(swing)
  }
  rollCrit(s: Swing) {
    return s.guaranteedCrit || this.random.next() < this.attributes.crit
  }
  connect(s: Swing, crit: boolean) {
    const a = s.attack
    if (!s.connected) {
      s.connected = true
      if(this.blade)this.blade.connect(this,a)
      else if (a === 'fury') this.restoreBreath(this.bonus('breath'))
    }
    if (!crit || s.critical) return
    s.critical = true
    if (!this.blade && isSmash(a)) {
      this.furyUntil = this.tick + p.furyWindow
      this.resume = a === 'spinFinish' ? 'heavy4' : a
      this.furyChain = this.chain
      if (this.buffer.take('heavy', this.tick)) this.queuedFury = true
    }
  }
  private releaseEdge(edge: AttackEdge) {
    if (edge.key === 'heavy') {
      if ((edge.fury || this.furyWindowOpen) && this.state !== 'light4') {
        this.queuedFury = true
        return
      }
      this.rollSlashInput = edge.rollSlash
    }
    this.buffer.press(edge.key, this.tick, p.buffer)
  }
  private controls(input: Input) {
    if(this.blade) {
      const blood=this.has('blood') && input.pressed.includes('heavy') && input.pressed.includes('light') && this.releaseBlood()
      for (const key of input.pressed) {
        if(blood&&(key==='light'||key==='heavy'))continue
        this.buffer.press(key,this.tick,key==='roll'?22:key==='heavy'?24:p.buffer)
      }
      return input.held
    }
    let refillHold = false
    for (const key of input.pressed) {
      if (key !== 'light' && key !== 'heavy') {
        this.buffer.press(key, this.tick, p.buffer)
        continue
      }
      const edge = {
        key,
        tick: this.tick,
        rollSlash: key === 'heavy' && this.rollSlashWindow,
        fury: key === 'heavy' && this.furyWindowOpen && this.state !== 'light4',
      }
      if (!this.has('blood')) this.releaseEdge(edge)
      else if (
        this.pending &&
        this.pending.key !== key &&
        this.tick - this.pending.tick <= rules.chordWindow
      ) {
        this.pending = undefined
        refillHold = this.releaseBlood()
      } else if (!this.pending) this.pending = edge
    }
    const waitingForHeavy =
      this.pending?.key === 'light' && this.tick - this.pending.tick < rules.chordWindow
    if (this.pending && this.tick - this.pending.tick >= rules.chordWindow) {
      this.releaseEdge(this.pending)
      this.pending = undefined
    }
    return input.held || refillHold || Boolean(waitingForHeavy && continuous(this.state))
  }
  private releaseBlood() {
    const cost = this.maxHp * rules.bloodCost
    if (this.tick < this.bloodUntil || this.hp <= cost || (this.blade&&this.stamina>1e-8)) return false
    this.bloodHpBefore = this.hp
    if (this.blade) {
      this.blade.commitHealth(this,cost)
      this.blade.chargedUntil=this.tick+180
    } else this.hp -= cost
    this.stamina = this.maxStamina
    this.exhaustUntil = 0
    this.lastSpend = this.tick
    this.bloodUntil = this.tick + rules.bloodCooldown
    this.bloodFlashUntil = this.tick + 28
    this.hooks.sound?.('blood')
    return true
  }
  private awaken() {
    if (this.has('awaken') && this.buffer.take('awaken', this.tick) && this.tick >= this.awakenReadyAt) {
      this.awakenUntil = this.tick + rules.awakenDuration
      this.awakenReadyAt = this.tick + rules.awakenCooldown
      this.immuneUntil = Math.max(this.immuneUntil, this.tick + rules.awakenImmune)
      this.hooks.awaken?.()
      this.hooks.sound?.('awaken')
    }
  }
  private stepStrike(a: Attack, rate: number) {
    const m = this.timing(a)
    const end = m.wind + m.active
    // At higher rates one simulation tick can cross the entire active window.
    const first = !this.swing && this.age >= m.wind
    if (this.age >= end && !first) return
    const until = Math.min(end, this.age + rate)
    if (a === 'fury') {
      if (this.age < m.wind) return
      const from = this.pos
      const travelled = this.advance(
        (until - Math.max(m.wind, this.travelAge)) * m.distance * this.rangeFactor / m.active,
        true,
      )
      this.travelAge = until
      if (first) this.emit(a, from, travelled)
      else if (travelled > 0 && this.swing) {
        this.swing.origin = from
        this.swing.area.reach = travelled
        this.hooks.strike?.(this.swing)
      }
    } else {
      if (this.countering && this.replyDistance && this.travelAge < m.wind) {
        // The riposte starts at tick 9. Travel through the remaining wind-up
        // with a short deceleration, using the same collision sweep as thrusts.
        const after=Math.min(m.wind,until)
        const arc=(t:number)=>1-((m.wind-Math.max(9,t))/(m.wind-9))**2
        this.advance(this.replyDistance*(arc(after)-arc(this.travelAge)),false)
        this.travelAge=after
      }
      if (m.distance) {
        let length = 0
        for (let from = this.travelAge; from < until;) {
          const tick = Math.floor(from)
          const to = Math.min(tick + 1, until)
          length += (to - from) * stepDistance(tick, m.wind, end, m.distance)
          from = to
        }
        this.advance(length, false)
        this.travelAge = until
      }
      if (first) this.emit(a)
      else if (this.swing && a !== 'toss') {
        if (m.distance) this.swing.origin = { ...this.pos }
        this.hooks.strike?.(this.swing)
      }
    }
  }
  step(input: Input, look = this.yaw) {
    this.tick++
    if (this.tick > this.chainUntil) this.chain = 0
    this.prev = { ...this.pos }
    this.prevYaw = this.yaw
    this.blade?.update(this)
    const held = this.controls(input)
    this.awaken()
    const moving = Boolean(input.move.x || input.move.z)
    // 2026-12-10: walking and running are one movement. Moving always runs and costs no stamina.
    if (this.tick >= this.exhaustUntil && this.tick - this.lastSpend >= p.regenDelay)
      this.stamina = Math.min(
        this.maxStamina,
        this.stamina +
          (this.attributes.regen / 60) * (this.tick < this.boostUntil ? tuning.props.staminaBoost : 1),
      )
    if (this.tick < this.healUntil)
      this.hp = Math.min(
        this.maxHp,
        this.hp + (this.maxHp * tuning.props.healFraction) / tuning.props.healTicks,
      )
    const rate = this.impactClock.step(this.tick)
    if (!rate) return
    const speed = rate / tickUnit
    this.actionAge += Math.round((isAttack(this.state) || this.state === 'recover' ? this.attackStep : tickUnit) * speed)
    const current = this.state
    if (isAttack(current) && !continuous(current) && !this.swing &&
        this.age >= this.timing(current).wind + this.timing(current).active) {
      this.stepStrike(current, this.attackRate * speed)
      if (this.stop > 0) return
    }
    if (!this.blade && this.queuedFury) {
      this.queuedFury = false
      this.buffer.take('heavy', this.tick)
      this.startAttack('fury', input.move, look)
    }
    let ready = this.interruptible()
    // 낙법: a roll pressed right after the knockdown gets up at once; a flinch can be rolled out of late.
    const escape =
      (this.state === 'down' && this.age <= p.techWindow) ||
      (this.state === 'flinch' && this.age >= p.flinchRoll)
    if (
      (ready ||
        escape ||
        continuous(this.state) ||
        (this.state === 'drink' && this.age < tuning.props.drinkCommit)) &&
      this.canPay(this.baseRollCost) &&
      this.buffer.take('roll', this.tick)
    ) {
      if (this.blade && !moving) this.yaw=this.hooks.aimStrike?.()??look
      this.roll(input.move)
      ready = false
    }
    if (continuous(this.state) && this.shouldEndHold(held)) {
      this.finishHold(held, input.move, look)
      ready = this.interruptible()
    }
    const light4 = this.timing('light4')
    const inLight4Recovery =
      this.state === 'light4' && this.age >= light4.wind + light4.active && !this.atRest()
    // A light press during this recovery survives beyond the normal short input buffer.
    const canRestart=inLight4Recovery && this.swing?.connected && this.age>=light4.link+13
    if (inLight4Recovery && this.buffer.take('light', this.tick)) this.queuedLight4 = true
    const sweepLink =
      this.state === 'heavy2' &&
      this.has('sweepChain') &&
      this.sweepStage < 3 &&
      this.age >= this.timing('heavy2').wind + this.timing('heavy2').active
    const linkShoulder=this.bladeLink && (this.state!=='roll'||this.age>=drive.link)
    const linkSecond=this.blade && this.state==='heavy1' && this.age>=Math.max(this.timing('heavy1').wind+2,this.timing('heavy1').link*(1-this.bonus('interval')))
    if (linkShoulder && (this.buffer.take('heavy',this.tick)||held||this.buffer.take('light',this.tick))) {
      this.buffer.take('light',this.tick)
      this.startAttack('heavy1',input.move,look)
    } else if(linkSecond && (this.blade!.linked||held||this.buffer.take('heavy',this.tick))) {
      this.startAttack('heavy2',input.move,look)
    } else if(this.blade && this.state==='heavy2' && this.has('spinFinish') &&
        this.age>=this.timing('heavy2').link && this.buffer.take('heavy',this.tick)) {
      this.startAttack('spinFinish',input.move,look)
    } else if (!this.blade && this.counterReady && (this.state!=='roll' || this.age>=14) && this.buffer.take('heavy',this.tick)) {
      this.counterUntil=0
      this.rollSlashInput=false
      this.startAttack('heavy2',input.move,look,1,true)
      this.age=9
      this.hooks.sound?.('riposte')
    } else if (
      (this.state === 'roll' || ready) &&
      this.rollSlashInput &&
      this.buffer.take('heavy', this.tick)
    ) {
      this.rollSlashInput = false
      if (this.canPay(tuning.moves.heavy2.cost)) this.startAttack('heavy2', input.move, look)
    } else if (!this.blade && sweepLink && this.buffer.take('heavy', this.tick)) {
      if (this.canPay(rules.sweepCost)) this.startAttack('heavy2', input.move, look, this.sweepStage + 1)
    } else if (ready) {
      const resume = !this.blade && this.state === 'fury' && p.keepChain && held && this.tick <= this.chainUntil
      // A smash started while running, outside a combo, is the running (dash) smash.
      const running = this.state === 'walk' && moving && this.chain === 0
      const chosen = this.blade ? (this.chain>=3 ? 'spinFinish' : this.chain===2?'heavy2':'heavy1')
        : resume ? this.resume : running ? 'dashSmash' : heavyFor(this.chain)
      if ((!inLight4Recovery || canRestart) && (this.buffer.take('light', this.tick) || this.queuedLight4)) {
        if (this.carrying) this.startAttack('toss', input.move, look)
        else {
          this.chain = (this.chain % 4) + 1
          this.startAttack(`light${this.chain}` as Attack, input.move, look)
        }
      } else if (
        (resume || this.buffer.take('heavy', this.tick)) &&
        !(this.state === 'heavy2' && this.sweepStage === 3 && !this.atRest()) &&
        (this.carrying ||
          this.canPay(
            resume && chosen === 'heavy2' && this.resumeSweep > 1
              ? rules.sweepCost
              : this.timing(chosen).cost,
          ))
      ) {
        this.startAttack(
          this.carrying ? 'slam' : chosen,
          input.move,
          look,
          resume && chosen === 'heavy2' ? this.resumeSweep : 1,
        )
      } else if (this.atRest() && this.buffer.take('use', this.tick)) {
        if (this.carrying) {
          this.hooks.drop?.()
          this.carrying = false
        } else if (this.hooks.use?.()) this.set('lift')
      } else if (this.atRest())
        for (let k = 0; k < 4; k++)
          if (
            this.potions[k] > 0 &&
            this.buffer.take((['p1', 'p2', 'p3', 'p4'] as const)[k], this.tick)
          ) {
            this.drinkKind = k
            this.set('drink')
            break
          }
    }
    const a = this.state
    if (isAttack(a)) {
      const m = this.timing(a)
      if (continuous(a)) {
        if (a === 'heavy4') {
          this.spinTicks++
          this.lastSpin = Math.max(this.lastSpin, this.spinTicks)
        }
        if (this.age >= m.wind) {
          if (a === 'heavy4') {
            if (input.move.x || input.move.z)
              this.travel(
                Math.atan2(input.move.x, input.move.z),
                p.spinSpeed * this.attackRate * speed * (1 + this.bonus('spinSpeed')),
              )
          } else {
            if (input.move.x || input.move.z)
              this.yaw += clamp(
                angleDelta(this.yaw, Math.atan2(input.move.x, input.move.z)),
                (-p.eightTurn * Math.PI * this.attackRate * speed) / 10800,
                (p.eightTurn * Math.PI * this.attackRate * speed) / 10800,
              )
            this.travel(this.yaw, p.eightSpeed * this.attackRate * speed)
          }
          if (this.age >= this.nextPulse) {
            this.emit(a)
            this.nextPulse += this.pulseInterval(a)
          }
          if (this.stamina > 0)
            // Attack speed raises the hit rate in full but the upkeep only by half (DESIGN 3.0).
            this.spend(
              (m.drain / 60) * (1 + (this.attackRate - 1) / 2) *
                (a === 'heavy4' ? Math.max(0, 1 - this.bonus('drain')) : 1),
            )
          if (this.shouldEndHold(held)) this.finishHold(held, input.move, look)
        }
      } else {
        this.stepStrike(a, this.attackRate * speed)
        if (this.age >= m.wind + m.active + m.recovery) {
          this.set('idle')
        }
      }
    } else if (a==='roll' && this.blade) {
      if(this.age<drive.activeEnd) {
        const t=this.age/drive.activeEnd, width=Math.min(speed,drive.activeEnd-this.age)/drive.activeEnd
        this.advance(drive.distance*(1+this.bonus('spinSpeed'))*width*(1.8-1.6*(t+width*.5)),false)
        if (this.age>=drive.contact) {
          if (!this.swing)this.emit('dashSmash')
          else {
            this.swing.origin={...this.pos}
            this.hooks.strike?.(this.swing)
          }
        }
      }
      if(this.age+1>=drive.duration) {
        this.rollEndedAt=this.tick
        this.set('idle')
      }
    } else if (a === 'roll') {
      // Carry the weight forward during the tuck, brake as the foot plants. Integrated length is unchanged.
      const fraction=(this.age+.5*speed)/p.rollTicks
      this.travel(this.yaw, (p.rollDistance * 60 * speed) / p.rollTicks * (1.55-1.1*fraction))
      if (this.age + 1 >= p.rollTicks) {
        this.rollEndedAt = this.tick
        this.set('idle')
      }
    } else if (a === 'lift') {
      if (this.age >= tuning.props.liftTicks) {
        this.hooks.lift?.()
        this.set('idle')
      }
    } else if (a === 'flinch' || a === 'down' || a === 'recover') {
      if (this.age >= (a === 'down' ? p.down : a === 'flinch' ? p.flinch : this.recovery)) {
        if (a === 'down') this.immuneUntil = Math.max(this.immuneUntil, this.tick + p.wakeInv)
        this.set('idle')
      }
    } else {
      if (a !== 'drink') this.state = moving ? 'walk' : 'idle'
      if (moving) {
        this.turn(input.move)
        // Running is the normal pace. Drinking, exhaustion and carrying drop to the walking pace,
        // which also matches the stride of the walk, exhausted and carry animations.
        const exhausted = this.tick < this.exhaustUntil
        const walking = exhausted || this.carrying || a === 'drink'
        this.travel(
          this.yaw,
          (walking ? p.walkSpeed : p.speed) * speed *
            (exhausted ? 0.5 : 1) *
            (this.carrying ? tuning.props.carrySpeed : 1),
        )
      }
      if (a === 'drink' && this.age >= tuning.props.drinkTicks) {
        this.potions[this.drinkKind]--
        this.consume()
        this.set('idle')
      }
    }
    if (a !== 'heavy4') this.spinTicks = 0
  }
  private atRest() {
    if (this.state === 'idle' || this.state === 'walk' || this.state === 'dash') return true
    if (this.state === 'recover') return this.age >= this.recovery
    if (!isAttack(this.state)) return false
    const m = this.timing(this.state)
    return this.age >= m.wind + m.active + m.recovery
  }
  private consume() {
    const k = this.drinkKind,
      d = tuning.props
    if (k === 0) this.hp = Math.min(this.maxHp, this.hp + this.maxHp * d.instantHp)
    if (k === 1) this.healUntil = this.tick + d.healTicks + 1
    if (k === 2) {
      this.stamina = this.maxStamina
      this.exhaustUntil = 0
    }
    if (k === 3) this.boostUntil = this.tick + d.boostTicks + 1
    this.hooks.potion?.(k)
  }
}
