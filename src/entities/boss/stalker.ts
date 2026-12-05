import { Boss, circle, lane, sector } from './boss'
import { stalker as cfg } from '../../data/bosses'
import { angleDelta, clamp, constrain, distance, facing, offset, type Vec } from '../../core/math'
import type { Game } from '../../core/game'
import { overlaps } from '../../combat/geometry'
import type { Swing } from '../../combat/player'
import { continuous } from '../../data/moves'
import { Shot } from '../projectiles'

type Mode = 'cuts' | 'feint' | 'pass' | 'leap' | 'knives' | 'parry'
export class Stalker extends Boss {
  mode: Mode = 'cuts'
  private previous?: Mode
  private repeats = 0
  private firstContact = -1
  private pressureAction?: Swing['attack']
  private counter = false
  private launch = this.pos
  private crossCenter = this.pos
  private crossStart?: Vec
  private travelled = 0
  constructor(id: number, pos: Vec, hp: number, damage = 1, at = 0) {
    super('stalker', id, pos, hp, damage, at)
  }
  get guarding() { return this.mode === 'parry' && this.state === 'wind' }
  override get blocksPlayer() { return super.blocksPlayer && !(this.mode === 'pass' && this.state === 'active') }
  override get elevation() {
    return this.mode === 'leap' && this.state === 'wind' ? 3.5 * Math.sin(Math.PI * this.leapProgress()) : 0
  }
  private leapProgress() { return clamp((this.age - (this.wind - 18)) / 18, 0, 1) }
  override get attackOrigin() {
    if (this.mode === 'pass' && this.crossStart && this.state === 'wind') return this.crossStart
    return super.attackOrigin
  }
  area() {
    switch (this.mode) {
      case 'pass': return lane(this.state === 'active' ? Math.max(0, cfg.pass.reach - this.travelled) : cfg.pass.reach, cfg.pass.width)
      case 'leap': return circle(cfg.leap.reach)
      case 'knives': return sector(14, cfg.knives.angle)
      case 'parry': return circle(this.radius)
      default: return sector(cfg[this.mode].reach, cfg[this.mode].angle)
    }
  }
  private front(pos: Vec) {
    return Math.abs(angleDelta(this.yaw, facing(this.pos, pos))) <= Math.PI / 2
  }
  override deflect(g: Game, swing: Swing) {
    if (this.guarding) {
      this.counter = true
      this.combo = 0
      this.mode = 'pass'
      this.tell(g)
      this.wind = 0
      this.impactClock.clear()
      g.events.push({ kind: 'sound', name: 'parry' }, { kind: 'blast', pos: { ...this.pos }, radius: 1 })
      return true
    }
    if (continuous(swing.attack) && this.front(swing.origin) && !this.intro && !this.poise.groggy) {
      if (this.firstContact < 0 || this.pressureAction !== swing.attack) this.firstContact = g.tick
      this.pressureAction = swing.attack
    }
    return false
  }
  protected observe(g: Game) {
    if (this.firstContact < 0) return
    const p = g.player
    if (p.state !== this.pressureAction || !p.swing || !this.front(p.pos) || this.poise.groggy ||
        !overlaps(p.pos, p.yaw, p.swing.area, this.pos, this.radius)) this.firstContact = -1
  }
  protected choose(g: Game) {
    if (this.firstContact >= 0 && g.tick - this.firstContact + 1 >= cfg.parry.contact &&
        g.ascension >= cfg.parry.minAscension && this.available('pass', g)) {
      this.firstContact = -1
      this.mode = 'parry'
      this.counter = false
      this.tell(g)
      g.events.push({ kind: 'sound', name: 'bladeReady' })
      return
    }
    const d = distance(this.pos, g.player.pos)
    this.yaw = facing(this.pos, g.player.pos)
    if (d > cfg.pass.reach) {
      g.walkEnemy(this, this.yaw, cfg.speed)
      return
    }
    // Identical weights keep the two opening sword sequences indistinguishable.
    const pool: Mode[] = d <= cfg.cuts.reach
      ? ['cuts', 'feint']
      : ['pass', 'pass', 'leap', 'knives']
    const choices = pool.filter((m) =>
      g.ascension >= cfg[m].minAscension && (m !== this.previous || this.repeats < 2) &&
      this.available(m, g) && (m !== 'leap' || d > cfg.leap.minDistance))
    if (!choices.length) { g.walkEnemy(this, this.yaw, cfg.speed); return }
    this.mode = choices[Math.floor(g.random.next() * choices.length)]
    this.repeats = this.previous === this.mode ? this.repeats + 1 : 1
    this.previous = this.mode
    this.counter = false
    this.combo = 0
    this.tell(g)
  }
  tell(g: Game) {
    const pattern = cfg[this.mode]
    this.target = this.crossStart = undefined
    this.launch = { ...this.pos }
    this.travelled = 0
    if (this.mode === 'pass' && this.combo === 1) {
      this.yaw += Math.PI / 2
      this.crossStart = offset(this.crossCenter, this.yaw + Math.PI, cfg.pass.reach / 2)
      constrain(this.crossStart, 44)
    } else this.yaw = facing(this.pos, g.player.pos)
    if (this.mode === 'leap') this.target = { ...g.player.pos }
    if (this.mode === 'pass' && this.combo === 0)
      this.crossCenter = offset(this.pos, this.yaw, Math.min(cfg.pass.reach, distance(this.pos, g.player.pos)))
    this.wind = 'winds' in pattern ? pattern.winds[this.combo] : pattern.wind
    this.active = 'active' in pattern ? pattern.active : 1
    this.startWind(g)
    if ('cooldown' in pattern) this.cooldown(this.mode, pattern.cooldown, g)
  }
  protected windMotion(g: Game) {
    if (this.guarding) {
      this.yaw = facing(this.pos, g.player.pos)
      g.walkEnemy(this, this.yaw + Math.PI, 2.4)
      return
    }
    const dest = this.target ?? this.crossStart
    if (!dest) return
    const t = this.mode === 'leap' ? this.leapProgress() : clamp(this.age / this.wind, 0, 1)
    this.pos = { x: this.launch.x + (dest.x - this.launch.x) * t, z: this.launch.z + (dest.z - this.launch.z) * t }
  }
  impact(g: Game) {
    if (this.mode === 'parry') { this.recover(cfg.parry.rest); return }
    if (!this.age) g.events.push({ kind: 'sound', name: 'blades' })
    if (this.mode === 'knives') {
      if (!this.age) for (let i = 0; i < cfg.knives.count; i++) {
        const spread = (i / (cfg.knives.count - 1) - 0.5) * cfg.knives.angle * Math.PI / 180
        g.shots.push(new Shot({ ...this.pos }, this.yaw + spread, cfg.knives.speed * this.tempo, cfg.knives.damage * this.damageFactor, 'medium', 'knife'))
      }
    } else if (this.mode === 'pass') {
      const travel = Math.min(1, (this.age + this.actionTempo) / this.active) * cfg.pass.reach
      const end = offset(this.pos, this.yaw, travel - this.travelled)
      constrain(end, 44)
      if (!this.dealt && overlaps(this.pos, this.yaw, lane(distance(this.pos, end), cfg.pass.width), g.player.pos, 0.32))
        this.dealt = this.hurt(g, cfg.pass.damage, 'strong')
      this.pos = end
      this.travelled = travel
    } else if (this.mode === 'leap') this.contact(g, cfg.leap.damage, 'strong')
    else if (this.mode === 'feint' && this.combo === 2) this.contact(g, cfg.feint.finisher, 'strong')
    else this.contact(g, cfg[this.mode].damage, 'medium')
  }
  protected finish(g: Game) {
    const cuts = this.mode === 'cuts' ? (this.second ? 5 : 3) : this.mode === 'feint' ? 3 : 1
    if (this.combo + 1 < cuts || (this.mode === 'pass' && this.second && !this.counter && this.combo === 0)) {
      this.combo++
      this.tell(g)
    } else if (this.mode === 'pass' && this.counter && g.ascension >= cfg.counterLeap.minAscension &&
        distance(this.pos, g.player.pos) > cfg.leap.minDistance && this.available('leap', g)) {
      this.combo = 0
      this.mode = 'leap'
      this.tell(g)
    } else this.recover(this.mode === 'leap' && this.counter ? cfg.counterLeap.rest : cfg[this.mode].rest)
  }
}
