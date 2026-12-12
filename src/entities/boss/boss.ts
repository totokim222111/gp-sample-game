import { Enemy } from '../enemy'
import { bossBreath, bossDefinitions, bossTempo, type BossId } from '../../data/bosses'
import { tuning } from '../../data/tuning'
import type { Game } from '../../core/game'
import { overlaps, type Area } from '../../combat/geometry'
import type { Grade, Swing } from '../../combat/player'
import { angleDelta, clamp, facing, type Vec } from '../../core/math'
import { fixedRate, tickUnit } from '../../core/tempo'

export const circle = (reach: number): Area => ({ shape: 'circle', reach, width: 0, angle: 360 })
export const sector = (reach: number, angle: number): Area => ({ shape: 'sector', reach, width: 0, angle })
export const lane = (reach: number, width: number): Area => ({ shape: 'box', reach, width, angle: 0 })
export interface GroundAttack {
  kind: 'rock' | 'crack'
  pos: Vec
  area: Area
  yaw: number
  due: number
  start: number
  wind: number
  damage: number
}

export abstract class Boss extends Enemy {
  abstract mode: string
  intro = tuning.boss.intro
  second = false
  roar = 0
  prevYaw = 0
  combo = 0
  rest = 0
  breath = 0
  private progress = 0
  private stepSize = tickUnit
  private readonly readyAt = new Map<string, number>()
  hitTaken = false
  marks: GroundAttack[] = []
  waves: { pos: Vec; radius: number; wait: number; hit: boolean }[] = []

  constructor(readonly type: BossId, id: number, pos: Vec, factor: number, readonly damageFactor = 1, readonly spawnedAt = 0) {
    super(id, 'boss', pos, bossDefinitions[type].hp * factor, bossDefinitions[type].radius)
  }
  get stats() { return bossDefinitions[this.type] }
  protected override get armorDefinition() { return this.stats }
  override get attackArmored() {
    const attack: unknown = this.stats[this.mode as keyof typeof this.stats]
    return !!attack && typeof attack === 'object' && 'superArmor' in attack && attack.superArmor === true
  }
  override cancelAttack() {
    super.cancelAttack()
    this.roar = this.combo = 0
    this.marks.length = this.waves.length = 0
  }
  get tempo() { return this.stepSize / tickUnit }
  get actionTempo() { return this.tempo * this.impactClock.rate / tickUnit }
  private setTempo(g: Game) { this.stepSize = fixedRate(bossTempo(g.ascension)) }
  private clock(tick: number) { return tick * this.stepSize }
  ticks(base: number) { return Math.ceil(base * tickUnit / this.stepSize) }
  markProgress(mark: GroundAttack, tick: number) {
    return Math.min(1, this.clock(tick - mark.start) / Math.max(1, mark.wind * tickUnit))
  }
  protected schedule(g: Game, wind: number) { return { start: g.tick, due: g.tick + this.ticks(wind), wind } }
  protected available(pattern: string, g: Game) { return this.clock(g.tick) >= (this.readyAt.get(pattern) ?? 0) }
  protected cooldown(pattern: string, base: number, g: Game) {
    this.readyAt.set(pattern, this.clock(g.tick) + base * tickUnit)
  }
  protected startWind(g: Game) {
    this.setTempo(g)
    this.set('wind')
  }
  override set(state: 'chase' | 'wind' | 'active' | 'rest') {
    super.set(state)
    this.progress = 0
    this.breath = 0
  }
  get attackYaw() { return this.yaw }
  get attackOrigin() { return this.target ?? this.pos }
  get elevation() { return 0 }
  get blocksPlayer() { return this.elevation < 0.5 }
  label() {
    if (this.intro) return '등장'
    if (this.roar) return '포효'
    if (this.poise.groggy) return '그로기'
    return this.second ? '2국면' : '1국면'
  }
  touches(s: Swing) { return overlaps(s.origin, s.yaw, s.area, this.pos, this.radius) }
  deflect(_g: Game, _s: Swing) { return false }
  bodies() { return [this as { pos: Vec; radius: number }] }
  protected hurt(g: Game, value: number, grade: Grade) {
    return g.player.hurt(value * this.damageFactor, grade, g.god)
  }
  protected contact(g: Game, value: number, grade: Grade) {
    if (this.dealt || !overlaps(this.attackOrigin, this.attackYaw, this.area(), g.player.pos, 0.34)) return false
    this.dealt = this.hurt(g, value, grade)
    return this.dealt
  }
  protected recover(time: number) {
    this.rest = time
    this.set('rest')
  }
  enterSecond(g: Game) {
    if (this.second) return
    this.second = true
    this.poise.groggy = 0
    this.combo = 0
    this.set('chase')
    g.events.push({ kind: 'sound', name: this.type === 'stalker' ? 'blades' : 'beastRoar' })
  }
  stepGround(g: Game) {
    if (!this.marks.length) return
    this.marks = this.marks.filter((mark) => {
      if (g.tick < mark.due) return true
      if (overlaps(mark.pos, mark.yaw, mark.area, g.player.pos, 0.32)) this.hurt(g, mark.damage, 'strong')
      g.events.push({ kind: 'blast', pos: { ...mark.pos }, radius: mark.kind === 'rock' ? mark.area.reach : mark.area.width / 2 },
        { kind: 'sound', name: mark.kind === 'rock' ? 'beastCrash' : 'explode' })
      return false
    })
  }
  protected windMotion(_g: Game) {}
  protected observe(_g: Game) {}
  protected get breathTurn() { return bossBreath.turn }
  protected restMotion(_g: Game) {}
  protected continuePattern(_g: Game) { return false }
  protected roarEnd(_g: Game) {}
  step(g: Game) {
    this.prev = { ...this.pos }
    this.prevYaw = this.yaw
    this.setTempo(g)
    const rate = this.stepImpact(g.tick)
    if (rate < 1) {
      const delay = 1 - rate
      for (const mark of this.marks) {
        mark.start += delay
        mark.due += delay
      }
    }
    if (!rate) return
    const step = Math.round(this.stepSize * rate)
    this.stepGround(g)
    this.observe(g)
    if (this.intro) { this.intro = Math.max(0, Math.round(this.intro * tickUnit - step) / tickUnit); return }
    const groggy = this.poise.groggy > 0
    this.poise.step(g.tick, rate)
    if (this.stepStagger(g.tick, rate) || this.height > 0 || groggy) return
    if (this.channel) return
    if (this.state === 'chase' && !this.second && this.hp <= this.maxHp * tuning.boss.second.threshold) this.enterSecond(g)
    if (this.roar) {
      this.roar = Math.max(0, Math.round(this.roar * tickUnit - step) / tickUnit)
      if (this.roar === 0) this.roarEnd(g)
      return
    }
    this.progress += step
    this.age = this.progress / tickUnit
    if (this.state === 'chase') this.choose(g)
    else if (this.state === 'wind') {
      this.windMotion(g)
      if (this.age >= this.wind) {
        this.set('active')
        this.impact(g)
      }
    } else if (this.state === 'active') {
      if (this.age < this.active) this.impact(g)
      else this.finish(g)
    } else if (this.breath) {
      const maxTurn = this.breathTurn * this.actionTempo
      this.yaw += clamp(angleDelta(this.yaw, facing(this.pos, g.player.pos)), -maxTurn, maxTurn)
      if (this.age >= this.breath) {
        this.set('chase')
        if (!this.second && this.hp <= this.maxHp * tuning.boss.second.threshold) this.enterSecond(g)
        if (!this.roar) this.choose(g)
      }
    } else {
      this.restMotion(g)
      if (this.age >= this.rest && !this.continuePattern(g)) {
        this.set('rest')
        this.breath = bossBreath.min + Math.floor(g.random.next() * (bossBreath.max - bossBreath.min + 1))
      }
    }
  }
  abstract area(): Area
  abstract tell(g: Game): void
  abstract impact(g: Game): void
  protected abstract choose(g: Game): void
  protected abstract finish(g: Game): void
}
