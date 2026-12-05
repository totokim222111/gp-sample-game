import type { Game } from '../core/game'
import { distance, facing, offset, travelLimit, type Vec } from '../core/math'
import { tickUnit } from '../core/tempo'
import { enemies, miniRules, type EnemyAttack } from '../data/enemies'
import { tuning } from '../data/tuning'
import { Enemy } from '../entities/enemy'
import { contactDistance } from '../entities/projectiles'
import { slide } from '../world/obstacles'
import { overlaps } from './geometry'

type Standing = Game['columns']
type Leap = { left: number; height: number; recovery: number; startedAt: number }
type Gunner = { mortar?: Enemy; installAt: number; panicUntil: number; reloadAt: number }
type Salvo = { start: number; fired: number; cancelled: boolean; marks: { pos: Vec; origin: Vec; landsAt: number }[] }
type Barrel = { pos: Vec; yaw: number; left: number }
const { mace, houndmaster, hound, tower, gunner } = miniRules

// Actions in this file share Game's hit reactions and clock with ordinary enemies.
export class MiniCombat {
  private packs = new WeakMap<Enemy, Enemy[]>()
  private leaps = new WeakMap<Enemy, Leap>()
  private gunners = new WeakMap<Enemy, Gunner>()
  salvos = new Map<Enemy, Salvo>()
  barrels: Barrel[] = []

  constructor(private g: Game) {}

  attach(e: Enemy) {
    if (e.kind === 'houndmaster') {
      const stats = enemies.hound.stats
      const dogs = Array.from({ length: houndmaster.packSize }, (_, i) => {
        const point = offset(e.pos, e.yaw + (i - 1) * 0.95, 1.8)
        const dog = new Enemy(this.g.nextId++, 'hound', point, stats.hp * this.g.rules.hp * this.g.overtimeStrength, stats.radius)
        dog.owner = e
        dog.yaw = e.yaw
        slide(dog.pos, dog.radius, this.g.standing)
        this.g.enemies.push(dog)
        return dog
      })
      this.packs.set(e, dogs)
    } else if (e.kind === 'gunner') this.gunners.set(e, this.newGunner())
  }

  escort(e: Enemy, pos: Vec) {
    this.g.enemyCombat.interruptRangedAim(e)
    const dx = pos.x - e.pos.x, dz = pos.z - e.pos.z
    const move = (actor: Enemy) => {
      actor.pos = { x: actor.pos.x + dx, z: actor.pos.z + dz }
      slide(actor.pos, actor.radius, this.g.standing)
      actor.prev = { ...actor.pos }
    }
    move(e)
    for (const dog of this.packs.get(e) ?? []) if (dog.hp > 0) move(dog)
    const mortar = this.gunners.get(e)?.mortar
    if (mortar) move(mortar)
  }

  private newGunner(): Gunner {
    return { installAt: this.g.tick + gunner.setup, panicUntil: 0, reloadAt: 0 }
  }

  onDeath(e: Enemy) {
    if (e.kind === 'gunner') {
      const mortar = this.gunners.get(e)?.mortar
      if (mortar) mortar.hp = 0
      this.salvos.delete(e)
    }
    if (e.kind !== 'mortar') return false
    this.g.events.push(
      { kind: 'sound', name: 'mortarBreak' },
      { kind: 'burst', pos: { ...e.pos }, material: 'wood', yaw: e.yaw },
      { kind: 'blast', pos: { ...e.pos }, radius: 1.35 },
    )
    const owner = e.owner
    if (owner && owner.hp > 0) {
      const rig = this.gunners.get(owner)!
      rig.mortar = undefined
      rig.panicUntil = this.g.tick + gunner.panic
      rig.installAt = rig.panicUntil + gunner.reinstall
      owner.set('rest')
      this.salvos.delete(owner)
    }
    return true
  }

  damageShield(e: Enemy, amount: number) {
    if (e.shieldHp <= 0) return false
    e.shieldHp = Math.max(0, e.shieldHp - amount)
    if (e.shieldHp > 0) return false
    this.g.events.push(
      { kind: 'sound', name: 'shieldBreak' },
      { kind: 'burst', pos: offset(e.pos, e.yaw, 0.7), material: 'stone', yaw: e.yaw },
      { kind: 'blast', pos: { ...e.pos }, radius: 1.6 },
    )
    this.groggy(e, enemies.tower.stats.groggy)
    return true
  }

  towerCollision(e: Enemy) {
    if (!this.damageShield(e, tower.collisionDamage)) this.groggy(e, tower.collisionGroggy)
  }

  private groggy(e: Enemy, duration: number) {
    e.poise.value = 0
    e.poise.groggy = duration
    e.set('rest')
    e.cool = 0
  }

  ordered(e: Enemy) {
    const owner = e.owner
    return owner?.kind === 'houndmaster' && owner.hp > 0 && owner.state === 'wind' && owner.attackIndex === 1
  }

  leapHeight(e: Enemy) {
    return this.leaps.get(e)?.height ?? 0
  }

  gunnerSetup(e: Enemy) {
    const rig = this.gunners.get(e)
    if (!rig || rig.mortar) return undefined
    const panic = this.g.tick < rig.panicUntil
    const duration = rig.panicUntil ? gunner.reinstall : gunner.setup
    return { panic, progress: Math.max(0, 1 - (rig.installAt - this.g.tick) / duration) }
  }

  interruptSalvo(e: Enemy) {
    const salvo = this.salvos.get(e)
    if (salvo) salvo.cancelled = true
  }

  private begin(e: Enemy, index: number, yaw: number, wind?: number) {
    const attack = e.definition!.attacks[index]
    e.attackIndex = index
    e.yaw = yaw
    e.wind = wind ?? attack.wind
    e.active = attack.active
    e.set('wind')
  }

  rest(e: Enemy, ticks: number) {
    e.set('rest')
    e.cool = ticks
    if (!ticks) e.set('chase')
  }

  private ready(e: Enemy) {
    if (e.state === 'rest' && !e.cool) e.set('chase')
    return e.state === 'chase'
  }

  private reach(attack: EnemyAttack) {
    return attack.reach ?? attack.area.reach
  }

  private path(from: Vec, yaw: number, length: number, radius: number, standing: Standing) {
    const to = offset(from, yaw, length)
    let allowed = Math.min(length, travelLimit(from, yaw, 45 - radius))
    for (const column of standing) {
      const ahead = (column.pos.x - from.x) * Math.sin(yaw) + (column.pos.z - from.z) * Math.cos(yaw)
      if (ahead > 0) allowed = Math.min(allowed, contactDistance(from, to, column.pos, column.radius + radius))
    }
    return allowed
  }

  step(e: Enemy, yaw: number, gap: number, slot: boolean, standing: Standing) {
    if (e.kind === 'hound') {
      this.stepHound(e, yaw, gap, slot, standing)
      return true
    }
    if (e.kind === 'gunner') {
      this.stepGunner(e, yaw, gap, standing)
      return true
    }
    if (e.kind !== 'mace' && e.kind !== 'houndmaster' && e.kind !== 'tower') return false

    const g = this.g, cfg = e.definition!
    const pack = e.kind === 'houndmaster' ? this.packs.get(e) ?? [] : undefined
    e.enrage = !!pack && pack.every((dog) => dog.hp <= 0)
    if (this.ready(e)) {
      const count = e.kind === 'mace' ? (g.ascension >= mace.chainAscension ? 3 : 2)
        : e.kind === 'tower' ? 3 : e.enrage ? 1 : 2
      const index = e.kind === 'tower' && !e.shieldHp ? 3 : e.pattern % count
      const attack = cfg.attacks[index]
      e.yaw = yaw
      if (gap <= this.reach(attack) && !e.cool) {
        e.pattern = (index + 1) % count
        e.followUp = false
        this.begin(e, index, yaw)
        if (pack && index === 1) g.events.push({ kind: 'sound', name: 'houndWhistle' })
      } else if (gap > this.reach(attack) * 0.83)
        g.walkEnemy(e, yaw, cfg.stats.speed * (e.enrage ? houndmaster.speedFactor : 1))
      g.separate(e)
      return true
    }
    if (e.state === 'rest') return true
    const attack = cfg.attacks[e.attackIndex]
    if (e.state === 'wind') {
      if (attack.charge && e.age < e.wind - attack.charge.lock) e.yaw = yaw
      if (e.age < e.wind) return true
      e.set('active')
      if (attack.charge) {
        e.chargeLeft = attack.area.reach
        e.chargeHits.clear()
        g.events.push({ kind: 'sound', name: 'chargeStep' })
        g.enemyCombat.charge(e, attack, standing)
      } else if (pack && e.attackIndex === 1) {
        for (const dog of pack) if (dog.hp > 0) this.leap(dog, facing(dog.pos, g.player.pos), true, standing)
      } else {
        g.enemyHit(e)
        if (e.kind === 'tower' && e.attackIndex === 2) this.begin(e, 3, yaw)
        if (e.kind === 'mace' && e.attackIndex === 2 && e.dealt) {
          const p = g.player, toward = facing(p.pos, e.pos)
          p.pos = offset(p.pos, toward, this.path(p.pos, toward, Math.max(0, gap - mace.pullStop), 0.34, standing))
          // The follow-up spin is announced; landing it on the same tick as the pull was a guaranteed hit.
          this.begin(e, 0, facing(e.pos, p.pos), mace.pullWind)
        }
      }
      return true
    }
    if (attack.charge) {
      g.enemyCombat.charge(e, attack, standing)
    } else if (e.age < e.active) {
      if (!(pack && e.attackIndex === 1)) g.enemyHit(e)
    } else if (e.kind === 'mace' && e.attackIndex === 0 && !e.followUp) {
      if (e.age >= e.active + mace.sweepGap) {
        e.followUp = true
        e.set('active')
        g.enemyHit(e)
      }
    } else if (pack && e.attackIndex === 0 && e.enrage && !e.followUp) {
      e.followUp = true
      this.begin(e, 0, yaw, houndmaster.whipGap)
    } else this.rest(e, pack && e.enrage && e.attackIndex === 0 ? houndmaster.rageRest : attack.cool)
    return true
  }

  private leap(e: Enemy, yaw: number, commanded: boolean, standing: Standing) {
    const bite = enemies.hound.attacks[0], g = this.g, p = g.player
    e.yaw = yaw
    e.height = e.vx = e.vz = e.vy = e.stagger = e.stop = 0
    e.set('active')
    e.active = bite.active
    const length = this.path(e.pos, yaw, bite.area.reach, e.radius, standing)
    this.leaps.set(e, { left: length, height: 0, recovery: commanded ? hound.commandedRest : bite.cool, startedAt: g.tick })
    g.events.push({ kind: 'sound', name: 'houndLeap' }, { kind: 'blast', pos: { ...e.pos }, radius: 0.65 })
    const area = { ...bite.area, reach: length }
    if (overlaps(e.pos, yaw, area, p.pos, 0.32) &&
        p.hurt((commanded ? hound.commandedDamage : bite.damage) * g.rules.damage * g.overtimeStrength,
          commanded ? 'medium' : bite.grade, g.god))
      p.moveSlowUntil = p.tick + hound.slowTicks
  }

  private stepHound(e: Enemy, yaw: number, gap: number, slot: boolean, standing: Standing) {
    const g = this.g, speed = enemies.hound.stats.speed, bite = enemies.hound.attacks[0]
    if (e.owner && e.owner.hp <= 0) {
      this.leaps.delete(e)
      if (e.state !== 'chase') e.set('chase')
      e.yaw = facing({ x: 0, z: 0 }, e.pos)
      g.walkEnemy(e, e.yaw, speed)
      if (Math.hypot(e.pos.x, e.pos.z) >= 44 || e.age >= 240) e.hp = 0
      return
    }
    if (e.state === 'active') {
      const leap = this.leaps.get(e)!
      if (leap.startedAt === g.tick) {
        e.age = 0
        return
      }
      const length = leap.left / Math.max(1, hound.leapTicks + 1 - e.age)
      e.pos = offset(e.pos, e.yaw, length)
      leap.left -= length
      leap.height = 0.65 * Math.sin(Math.PI * Math.min(1, e.age / hound.leapTicks))
      if (e.age >= hound.leapTicks) {
        this.leaps.delete(e)
        this.rest(e, leap.recovery)
      }
      return
    }
    this.leaps.delete(e)
    if (this.ordered(e)) {
      e.yaw = yaw
      if (e.state === 'rest') return
      if (e.state !== 'chase') e.set('chase')
      if (gap > 2.2) g.walkEnemy(e, yaw, speed)
    } else if (this.ready(e)) {
      e.yaw = yaw
      if (gap <= bite.area.reach && !e.cool && slot) this.begin(e, 0, yaw)
      else if (gap > 2.2) g.walkEnemy(e, yaw, speed)
      g.separate(e)
    } else if (e.state === 'wind' && e.age >= e.wind) this.leap(e, e.yaw, false, standing)
  }

  prepareMortar(e: Enemy, yaw: number, standing: Standing) {
    const g = this.g
    let rig = this.gunners.get(e)
    if (!rig) this.gunners.set(e, (rig = this.newGunner()))
    if (rig.mortar) return false
    if (g.tick < rig.panicUntil) return true
    if (e.state !== 'wind' && e.state !== 'active') e.yaw = yaw
    if (g.tick < rig.installAt) return true
    const stats = enemies.mortar.stats, point = offset(e.pos, yaw + Math.PI / 2, 1.7)
    slide(point, stats.radius, standing)
    rig.mortar = new Enemy(g.nextId++, 'mortar', point, stats.hp, stats.radius)
    rig.mortar.owner = e
    rig.mortar.yaw = yaw
    g.enemies.push(rig.mortar)
    return true
  }

  private stepGunner(e: Enemy, yaw: number, gap: number, standing: Standing) {
    const g = this.g, rig = this.gunners.get(e)!
    const mortar = rig.mortar!
    const barrel = enemies.gunner.attacks[1]
    if (this.salvos.has(e)) return
    if (this.ready(e)) {
      e.yaw = yaw
      const canAim = g.canAimAt(e.pos)
      if (gap <= this.reach(barrel)) {
        if (canAim && !e.cool && g.tick >= e.attackNotBefore) this.begin(e, 1, yaw)
        else this.g.enemyCombat.retreat(e, yaw + Math.PI, standing)
      } else if (canAim && g.tick >= rig.reloadAt) {
        this.begin(e, 0, yaw)
        this.salvos.set(e, { start: g.tick, fired: 0, cancelled: false, marks: [] })
        mortar.yaw = facing(mortar.pos, g.player.pos)
      } else if (gap > this.reach(barrel) + 1 && distance(e.pos, mortar.pos) > 2.1) {
        g.walkEnemy(e, facing(e.pos, mortar.pos), enemies.gunner.stats.speed)
        slide(e.pos, e.radius, standing)
      }
      if (e.state !== 'chase' || gap > this.reach(barrel)) {
        if (e.retreatDistance > 0) g.enemyCombat.endRetreat(e)
      }
      return
    }
    if (e.state === 'wind' && e.attackIndex === 1 && e.age >= e.wind) {
      this.barrels.push({ pos: { ...e.pos }, yaw: e.yaw, left: barrel.area.reach })
      e.set('active')
      e.rangedRecovery = tuning.ranged.recoveryTicks
      e.cool = barrel.cool
      g.events.push({ kind: 'sound', name: 'fuse' })
    } else if (e.state === 'active') this.rest(e, e.cool)
  }

  stepProjectiles(standing: Standing) {
    const g = this.g, shell = enemies.gunner.attacks[0], barrel = enemies.gunner.attacks[1]
    for (const [e, salvo] of this.salvos) {
      const rig = this.gunners.get(e)!
      if (e.hp <= 0 || !rig.mortar) {
        this.salvos.delete(e)
        continue
      }
      if (e.poise.groggy || e.stagger || e.height || e.rangedMelee || e.state !== 'wind') salvo.cancelled = true
      if (!salvo.cancelled) salvo.start += 1 - e.impactClock.rate / tickUnit
      const due = !salvo.cancelled && salvo.fired < gunner.rounds && g.tick >= salvo.start + salvo.fired * gunner.interval
      if (due && !g.canAimAt(e.pos)) {
        salvo.cancelled = true
        e.set('chase')
      } else if (due) {
        salvo.fired++
        salvo.marks.push({ pos: { ...g.player.pos }, origin: { ...rig.mortar.pos }, landsAt: g.tick + shell.wind })
        rig.mortar.yaw = facing(rig.mortar.pos, g.player.pos)
        g.events.push({ kind: 'sound', name: 'mortarFire' })
        if (salvo.fired === gunner.rounds) {
          e.set('active')
          e.rangedRecovery = tuning.ranged.recoveryTicks
        }
      }
      if (salvo.marks[0]?.landsAt === g.tick) {
        const { pos } = salvo.marks.shift()!
        g.enemyCombat.blast(pos, { radius: shell.area.reach, damage: shell.damage, friendly: gunner.friendly }, true)
      }
      if (this.salvos.get(e) !== salvo) continue
      if ((salvo.cancelled || salvo.fired === gunner.rounds) && salvo.marks.length === 0) {
        rig.reloadAt = g.tick + shell.cool
        this.salvos.delete(e)
        if (e.state === 'rest' || (e.state === 'wind' && e.attackIndex === 0 && !e.rangedMelee)) e.set('chase')
      }
    }
    if (!this.barrels.length) return
    this.barrels = this.barrels.filter((b) => {
      const length = Math.min(b.left, gunner.barrelSpeed / 60)
      const clear = this.path(b.pos, b.yaw, length, barrel.area.width / 2, standing)
      const end = offset(b.pos, b.yaw, clear)
      const hit = contactDistance(b.pos, end, g.player.pos, barrel.area.width / 2 + 0.32)
      b.pos = Number.isFinite(hit) ? offset(b.pos, b.yaw, hit) : end
      b.left -= clear
      if (!Number.isFinite(hit) && clear >= length && b.left > 1e-7) return true
      g.enemyCombat.blast(b.pos, { radius: gunner.blastRadius, damage: barrel.damage, friendly: 0 })
      return false
    })
  }

  threatensPlayer() {
    const { player, tick } = this.g
    for (const salvo of this.salvos.values())
      for (const mark of salvo.marks)
        if (mark.landsAt - tick <= 5 && distance(mark.pos, player.pos) <= enemies.gunner.attacks[0].area.reach)
          return true
    return this.barrels.some((b) =>
      contactDistance(b.pos, offset(b.pos, b.yaw, Math.min(b.left, 1.25)), player.pos, 0.66) !== Infinity,
    )
  }
}
