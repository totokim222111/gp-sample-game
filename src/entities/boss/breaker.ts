import { Boss, circle } from './boss'
import type { Game } from '../../core/game'
import { distance, facing, offset, type Vec, constrain } from '../../core/math'
import { overlaps, type Area } from '../../combat/geometry'
import { contactDistance } from '../projectiles'
import { tuning } from '../../data/tuning'
import { encounterRules } from '../../data/bosses'
import { tickUnit } from '../../core/tempo'
export type Pattern = 'sweep' | 'slam' | 'triple' | 'charge' | 'pillar'
export class Breaker extends Boss {
  mode: Pattern = 'sweep'
  sequence = 0
  private columnHits = new Set<number>()
  constructor(id: number, pos: Vec, factor: number, damageFactor = 1, spawnedAt = 0) {
    super('breaker', id, pos, factor, damageFactor, spawnedAt)
  }
  override enterSecond(g: Game) {
    super.enterSecond(g)
    this.roar = tuning.boss.second.roar
  }
  protected roarEnd(g: Game) {
    const kind = encounterRules(this.type).summonOnRoar
    if (kind) g.spawnBossAdd(kind, Math.min(tuning.boss.second.summon, tuning.director.cap - g.enemies.length))
  }
  area(): Area {
    const b = tuning.boss
    if (this.mode === 'pillar') return circle(b.pillar.reach)
    if (this.mode === 'charge')
      return {
        shape: 'box',
        reach: this.state === 'wind' ? b.charge.reach : 1.8,
        width: b.charge.width,
        angle: 0,
      }
    if (this.mode === 'slam' || (this.mode === 'triple' && this.combo === 2))
      return { shape: 'circle', reach: b.slam.reach, width: 0, angle: 360 }
    return { shape: 'sector', reach: b.sweep.reach, width: 0, angle: b.sweep.angle }
  }
  tell(g: Game) {
    const b = tuning.boss
    this.yaw = facing(this.pos, g.player.pos)
    const winds = {
      pillar: b.pillar.wind,
      sweep: b.sweep.wind,
      slam: b.slam.wind,
      charge: b.charge.wind,
      triple: [b.triple.wind1, b.triple.wind2, b.triple.wind3][this.combo],
    }
    this.wind = Math.max(1, Math.round(winds[this.mode] * (this.second ? 1 - b.second.faster : 1)))
    this.active =
      this.mode === 'charge'
        ? b.charge.active
        : this.mode === 'slam' || (this.mode === 'triple' && this.combo === 2)
          ? b.slam.active
          : b.sweep.active
    this.target = this.mode === 'pillar' ? { ...g.player.pos } : undefined
    if (this.mode === 'pillar') {
      this.wind = b.pillar.wind
      this.active = b.pillar.active
    }
    this.columnHits.clear()
    this.startWind(g)
    if (this.mode === 'charge') this.cooldown('charge', b.charge.cooldown, g)
  }
  override stepGround(g: Game) {
    super.stepGround(g)
    const b = tuning.boss
    for (const w of this.waves) {
      if (w.wait > 0) {
        w.wait = Math.max(0, w.wait - this.impactClock.rate / tickUnit)
        continue
      }
      w.radius += b.slam.ringSpeed * this.actionTempo / 60
      if (
        !w.hit &&
        overlaps(
          w.pos,
          0,
          { shape: 'ring', reach: w.radius, width: b.slam.ringWidth, angle: 360 },
          g.player.pos,
          0.3,
        )
      )
        w.hit = g.player.hurt(b.slam.ringDamage * this.damageFactor, 'medium', g.god)
    }
    this.waves = this.waves.filter((w) => w.radius <= b.slam.ringReach)
  }
  protected choose(g: Game) {
    const b = tuning.boss
    this.yaw = facing(this.pos, g.player.pos)
    const d = distance(this.pos, g.player.pos)
    const melee = (['sweep', 'slam', 'triple'] as const).filter(
      (k) => g.ascension >= b[k].minAscension && d <= (k === 'slam' ? b.slam.reach : b.sweep.reach),
    )
    const pillar = this.second && g.ascension >= b.pillar.minAscension && this.sequence % 4 === 3
    const charge = d <= b.charge.reach && g.ascension >= b.charge.minAscension && this.available('charge', g)
    // Seeded pick that never repeats the last swing; a fixed cycle was learnable in one loop.
    const fresh = melee.filter((k) => k !== this.mode)
    const pool = fresh.length ? fresh : melee
    const pattern = pillar ? 'pillar' : melee.length ? pool[Math.floor(g.random.next() * pool.length)] : charge ? 'charge' : undefined
    if (!pattern) { g.walkEnemy(this, this.yaw, b.speed); return }
    this.mode = pattern
    this.combo = 0
    this.tell(g)
    if (pattern !== 'charge') {
      this.sequence++
    }
  }
  protected finish(g: Game) {
    if (this.mode === 'triple' && this.combo < 2) {
      this.combo++
      this.tell(g)
    } else this.recover(tuning.boss[this.mode].rest)
  }
  impact(g: Game) {
    const b = tuning.boss,
      area = this.area()
    if (this.mode === 'pillar') {
      if (!this.age && this.target) {
        g.objects.thrownPillar(this.target, this.yaw)
        g.events.push({ kind: 'blast', pos: { ...this.target }, radius: area.reach }, { kind: 'sound', name: 'beastCrash' })
        this.contact(g, b.pillar.damage, 'strong')
      }
      return
    }
    if (this.mode === 'charge') {
      const next = offset(
        this.pos,
        this.yaw,
        (b.charge.reach / b.charge.active) * Math.min(this.actionTempo, b.charge.active - this.age),
      )
      for (const [i, c] of g.columns.entries())
        if (
          c.hp > 0 &&
          Number.isFinite(contactDistance(this.pos, next, c.pos, c.radius + this.radius))
        ) {
          g.objects.column(i, c.hp, this.yaw)
          this.poise.value = 0
          this.poise.groggy = b.charge.stun
          this.recover(0)
          return
        }
      this.pos = next
      constrain(this.pos, 44)
    } else if (!this.age) {
      g.events.push({ kind: 'shake', amount: tuning.feel.shakeBoss }, { kind: 'sound', name: 'hit' })
      g.columns.forEach((c, i) => {
        if (c.hp > 0 && !this.columnHits.has(i) && overlaps(this.pos, this.yaw, area, c.pos, c.radius)) {
          this.columnHits.add(i)
          g.objects.column(i, b.slam.damage, this.yaw)
        }
      })
      if (this.mode === 'slam' || (this.mode === 'triple' && this.combo === 2 && g.ascension >= b.tripleWave.minAscension)) {
        this.waves.push({ pos: { ...this.pos }, radius: 0, wait: this.ticks(this.active), hit: false })
        if (this.second)
          this.waves.push({
            pos: { ...this.pos },
            radius: 0,
            wait: this.ticks(this.active + b.slam.ringGap),
            hit: false,
          })
      }
    }
    if (this.dealt || !overlaps(this.pos, this.yaw, area, g.player.pos, 0.35)) return
    const value =
      this.mode === 'triple'
        ? [b.triple.damage1, b.triple.damage2, b.triple.damage3][this.combo]
        : b[this.mode].damage
    this.dealt = g.player.hurt(value * this.damageFactor, 'strong', g.god)
  }
}
