import { Boss, circle, lane, sector } from './boss'
import { behemoth as cfg } from '../../data/bosses'
import type { Game } from '../../core/game'
import type { Swing } from '../../combat/player'
import { angleDelta, clamp, constrain, distance, facing, offset, travelLimit, type Vec } from '../../core/math'
import { overlaps } from '../../combat/geometry'
import { contactDistance } from '../projectiles'
import { slide } from '../../world/obstacles'

type Mode = 'rush' | 'horn' | 'kick' | 'stomp' | 'bellow'
export class Behemoth extends Boss {
  mode: Mode = 'rush'
  private previous?: Mode
  private travelled = 0
  private turned = false
  private crackStart = this.pos
  private wallTangent?: number
  private resumeRush = false
  constructor(id: number, pos: Vec, hp: number, damage = 1, at = 0) {
    super('behemoth', id, pos, hp, damage, at)
  }
  // A six-metre beast wheels slowly while it catches its breath, so standing behind it invites the kick.
  protected override get breathTurn() { return 0.012 }
  override get attackYaw() { return this.yaw + (this.mode === 'kick' ? Math.PI : 0) }
  override get attackOrigin() {
    if (this.mode === 'rush' || this.mode === 'stomp') return offset(this.pos, this.yaw, cfg.halfSpine)
    return this.pos
  }
  override bodies() {
    return [-cfg.halfSpine, 0, cfg.halfSpine].map((n) => ({ pos: offset(this.pos, this.yaw, n), radius: this.radius }))
  }
  override touches(s: Swing) {
    return this.bodies().some((b) => overlaps(s.origin, s.yaw, s.area, b.pos, b.radius))
  }
  area() {
    switch (this.mode) {
      case 'rush': return lane(this.state === 'active' ? Math.max(0, cfg.rush.reach - this.travelled) : cfg.rush.reach, cfg.rush.width)
      case 'horn': return sector(cfg.horn.reach, cfg.horn.angle)
      case 'kick': return sector(cfg.kick.reach, cfg.kick.angle)
      case 'stomp': return circle(cfg.stomp.reach)
      case 'bellow': return circle(cfg.bellow.reach)
    }
  }
  protected choose(g: Game) {
    const p = g.player.pos, d = distance(this.pos, p), toward = facing(this.pos, p)
    const behind = Math.abs(angleDelta(this.yaw, toward)) >= Math.PI * 2 / 3
    const pool: Mode[] = []
    if (behind && d <= cfg.kick.reach) pool.push('kick', 'kick')
    if (!behind && d <= cfg.horn.reach) pool.push('horn')
    if (d <= 6) pool.push('stomp')
    // The roar pushes the hero back into its own range, so without a cooldown it chains forever.
    if (d <= cfg.bellow.reach && this.available('bellow', g)) pool.push('bellow')
    // The charge is the signature move: offered whenever the hero stands off, not only beyond roar range.
    if (d >= 6 && d <= cfg.rush.reach && this.available('rush', g)) pool.push('rush', 'rush')
    const eligible = pool.filter((m) => g.ascension >= cfg[m].minAscension)
    const others = eligible.filter((m) => m !== this.previous)
    const choices = others.length ? others : eligible
    if (!choices.length) {
      this.yaw = toward
      g.walkEnemy(this, toward, cfg.speed)
      return
    }
    this.mode = choices[Math.floor(g.random.next() * choices.length)]
    this.previous = this.mode
    this.combo = 0
    this.tell(g)
  }
  tell(g: Game) {
    const pattern = cfg[this.mode]
    if (this.mode !== 'kick') this.yaw = facing(this.pos, g.player.pos)
    this.wallTangent = undefined
    this.resumeRush = false
    this.wind = 'winds' in pattern ? pattern.winds[this.combo] : pattern.wind
    if (this.mode === 'rush' && this.second) this.wind = cfg.rush.secondWind
    this.active = pattern.active
    this.travelled = 0
    this.turned = false
    this.crackStart = { ...this.pos }
    this.startWind(g)
    if (this.mode === 'rush') this.cooldown('rush', cfg.rush.cooldown, g)
    if (this.mode === 'bellow') this.cooldown('bellow', cfg.bellow.cooldown, g)
    if (this.mode === 'rush' || this.mode === 'stomp') g.events.push({ kind: 'sound', name: 'hoof' })
    if (this.mode === 'bellow') g.events.push({ kind: 'sound', name: 'beastRoar' })
  }
  protected windMotion(g: Game) {
    if (this.mode === 'stomp') {
      this.yaw = facing(this.pos, g.player.pos)
      if (distance(this.pos, g.player.pos) > cfg.halfSpine + 0.8) g.walkEnemy(this, this.yaw, cfg.speed)
    }
  }
  private layCrack(g: Game, flush: boolean) {
    if (g.ascension < cfg.cracks.minAscension) return
    const length = distance(this.crackStart, this.pos)
    if (length < (flush ? 0.05 : cfg.cracks.spacing)) return
    this.marks.push({
      kind: 'crack', pos: this.crackStart, yaw: facing(this.crackStart, this.pos), area: lane(length, cfg.rush.width),
      ...this.schedule(g, cfg.cracks.wind), damage: cfg.cracks.damage,
    })
    this.crackStart = { ...this.pos }
  }
  private charge(g: Game) {
    if (g.ascension >= cfg.turn.minAscension && !this.turned && this.travelled >= cfg.rush.reach / 2) {
      this.layCrack(g, true)
      const max = cfg.turn.angle * Math.PI / 180
      this.yaw += clamp(angleDelta(this.yaw, facing(this.pos, g.player.pos)), -max, max)
      this.turned = true
      g.events.push({ kind: 'sound', name: 'hoof' })
    }
    const head = this.attackOrigin
    const advance = cfg.rush.reach * Math.min(1, (this.age + this.actionTempo) / this.active) - this.travelled
    const wall = travelLimit(head, this.yaw, 45 - this.radius)
    let length = Math.min(advance, wall), column = -1
    const end = offset(head, this.yaw, length)
    g.columns.forEach((c, i) => {
      if (c.hp <= 0) return
      const contact = contactDistance(head, end, c.pos, c.radius + this.radius)
      if (contact <= length) { length = contact; column = i }
    })
    const stop = offset(head, this.yaw, length)
    if (!this.dealt && overlaps(head, this.yaw, lane(length, cfg.rush.width), g.player.pos, 0.32))
      this.dealt = this.hurt(g, cfg.rush.damage, 'strong')
    this.pos = offset(this.pos, this.yaw, length)
    this.travelled += length
    this.layCrack(g, column >= 0 || wall <= length || this.travelled >= cfg.rush.reach)
    if (column >= 0) {
      g.objects.column(column, g.columns[column].hp, this.yaw)
      this.poise.value = 0
      this.poise.groggy = cfg.rush.stun
      this.resumeRush = false
      this.recover(0)
      g.events.push({ kind: 'sound', name: 'beastCrash' })
    } else if (wall <= advance) {
      const radial = Math.atan2(stop.x, stop.z)
      this.wallTangent = radial + (angleDelta(radial, this.yaw) < 0 ? -1 : 1) * Math.PI / 2
      this.resumeRush = this.second && this.combo < 2
      this.recover(this.resumeRush ? cfg.rush.wallLink : this.second ? cfg.rush.tripleRest : cfg.rush.rest)
      g.events.push({ kind: 'sound', name: 'beastCrash' })
    } else if (Math.floor(this.age / 8) !== Math.floor((this.age - this.actionTempo) / 8)) {
      g.events.push({ kind: 'sound', name: 'hoof' })
    }
  }
  private fallingRocks(g: Game) {
    if (g.ascension < cfg.rocks.minAscension) return
    const angle = g.random.next() * Math.PI * 2
    for (let i = 0; i < cfg.rocks.count; i++) {
      const pos = i === 0 ? { ...g.player.pos } : offset(g.player.pos, angle + (i - 1) * Math.PI * 2 / 5, 4 + g.random.next() * 6)
      constrain(pos, 43)
      this.marks.push({ kind: 'rock', pos, yaw: 0, area: circle(cfg.rocks.reach), ...this.schedule(g, cfg.rocks.wind), damage: cfg.rocks.damage })
    }
  }
  impact(g: Game) {
    if (this.mode === 'rush') { this.charge(g); return }
    const pattern = cfg[this.mode]
    const hit = this.contact(g, pattern.damage, this.mode === 'kick' || this.mode === 'bellow' ? 'medium' : 'strong')
    if (hit && this.mode === 'horn') g.player.launchAt = g.player.tick
    if (this.age) return
    g.events.push({ kind: 'sound', name: this.mode === 'bellow' ? 'beastRoar' : 'hoof' })
    if (this.mode === 'bellow') {
      if (hit) {
        const p = g.player
        p.moveSlowUntil = p.tick + cfg.bellow.slow
        p.pos = offset(p.pos, facing(this.pos, p.pos), cfg.bellow.push)
        slide(p.pos, 0.34, g.standing)
      }
      this.fallingRocks(g)
    }
  }
  protected restMotion(_g: Game) {
    if (this.wallTangent !== undefined && this.age <= 15) {
      this.pos = offset(this.pos, this.wallTangent, 0.22 * this.actionTempo * (1 - this.age / 16))
      constrain(this.pos, 45 - cfg.halfSpine - this.radius)
    }
  }
  protected continuePattern(g: Game) {
    if (!this.resumeRush) return false
    this.resumeRush = false
    this.combo++
    this.tell(g)
    return true
  }
  protected finish(g: Game) {
    if ((this.mode === 'stomp' || (this.mode === 'rush' && this.second)) && this.combo < 2) {
      this.combo++
      this.tell(g)
    } else this.recover(this.mode === 'rush' && this.second ? cfg.rush.tripleRest : cfg[this.mode].rest)
  }
}
