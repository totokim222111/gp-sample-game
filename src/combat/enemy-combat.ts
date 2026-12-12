import { eliteBlast } from './mutations'
import type { Game } from '../core/game'
import {
  angleDelta,
  clamp,
  constrain,
  distance,
  facing,
  offset,
  travelLimit,
  type Vec,
} from '../core/math'
import { miniRules, type Blast, type EnemyAttack, type Zone } from '../data/enemies'
import { tuning } from '../data/tuning'
import type { Enemy } from '../entities/enemy'
import { contactDistance } from '../entities/projectiles'
import { slide } from '../world/obstacles'
import type { Swing } from './player'

type Ground = Zone & { pos: Vec; until: number }
type Fuse = { enemy: Enemy; until: number; blast: Blast; warning?: number }
type Standing = Game['columns']
type Formation = { center: Vec; yaw: number; members: Enemy[]; nextAttack: number }

const inside = (center: Vec, pos: Vec, radius: number) =>
  (center.x - pos.x) ** 2 + (center.z - pos.z) ** 2 <= radius * radius
const facingHit = (e: Enemy, source: Vec, angle: number) =>
  distance(e.pos, source) < 1e-6 ||
  Math.abs(angleDelta(e.yaw, facing(e.pos, source))) <= (angle * Math.PI) / 360

export class EnemyCombat {
  zones: Ground[] = []
  fuses: Fuse[] = []
  private formations = new Map<number, Formation>()
  constructor(private game: Game) {}

  playerHit(e: Enemy, swing: Swing, source: Vec, crit: boolean) {
    const g = this.game
    if (e.impactTarget === 'normal') this.interruptRangedAim(e)
    let factor = this.rangedDamageFactor(e),
      flinch = true,
      push = true,
      launch = true
    for (const trait of e.definition?.traits ?? []) {
      switch (trait.kind) {
        case 'frontGuard':
          if (g.tick < e.guardUntil) factor *= 1 + trait.brokenDamage
          else if (facingHit(e, source, trait.angle)) {
            if (
              crit ||
              ['heavy2', 'heavy3', 'spinFinish', 'fury', 'slam', 'toss'].includes(swing.attack)
            ) {
              e.guardUntil = g.tick + trait.brokenTicks
              g.events.push({ kind: 'sound', name: 'shieldBreak' })
            } else {
              factor *= 1 - trait.reduction
              push = flinch = false
              g.events.push({ kind: 'sound', name: 'shieldBlock' })
            }
          }
          break
        case 'ignoreLight':
          flinch &&= crit || (!swing.attack.startsWith('light') && swing.attack !== 'heavy4')
          launch &&= !trait.grounded
          break
        case 'sideVulnerability':
          if (!facingHit(e, source, trait.angle)) factor *= 1 + trait.bonus
          break
        case 'aura':
          e.auraUntil = g.tick + trait.silence
          break
      }
    }
    return { factor, flinch, push, launch }
  }

  private rangedDamageFactor(e: Enemy) {
    return e.usesRangedRules && inside(e.pos, this.game.player.pos, tuning.ranged.cowerRange)
      ? 1 + tuning.ranged.cowerDamageBonus : 1
  }

  interruptRangedAim(e: Enemy) {
    if (!e.usesRangedRules || e.state !== 'wind') return
    if (e.kind === 'gunner') this.game.minis.interruptSalvo(e)
    e.set('chase')
  }

  endRetreat(e: Enemy) {
    e.retreatDistance = 0
    e.retreatCooldown = tuning.ranged.retreatCooldownTicks
  }

  retreat(e: Enemy, yaw: number, standing: Standing) {
    if (e.retreatCooldown > 0) return
    const r = tuning.ranged
    const length = Math.min(r.retreatSpeed / 60, r.retreatDistance - e.retreatDistance)
    if (length <= 0) return
    const end = offset(e.pos, yaw, length)
    let clear = Math.min(length, travelLimit(e.pos, yaw, Math.min(44.5, 45 - e.radius)))
    for (const column of standing) {
      const ahead = (column.pos.x - e.pos.x) * Math.sin(yaw) + (column.pos.z - e.pos.z) * Math.cos(yaw)
      if (ahead > 0) clear = Math.min(clear, contactDistance(e.pos, end, column.pos, column.radius + e.radius))
    }
    e.pos = offset(e.pos, yaw, clear)
    e.retreatDistance += clear
    if (clear < length || e.retreatDistance >= r.retreatDistance - 1e-8) this.endRetreat(e)
  }

  stepCower(e: Enemy, yaw: number, gap: number, slot: boolean) {
    const g = this.game, attack = tuning.ranged.cowerAttack
    if (e.cowering) {
      if (e.retreatDistance > 0) this.endRetreat(e)
      if (!e.rangedMelee) this.interruptRangedAim(e)
    }
    if (e.rangedMelee && e.state === 'wind') {
      if (e.age >= e.wind) {
        e.set('active')
        e.rangedMeleeCool = attack.cool
        g.enemyHit(e)
      }
      return true
    }
    if (e.rangedMelee && e.state === 'active') {
      if (e.age < e.active) g.enemyHit(e)
      else e.set('chase')
      return true
    }
    if (!e.cowering) return false
    e.yaw = yaw
    if (gap <= attack.area.reach && !e.rangedMeleeCool && slot && g.canAimAt(e.pos)) {
      e.rangedMelee = true
      e.wind = attack.wind
      e.active = attack.active
      e.set('wind')
    }
    return true
  }

  stepRanged(e: Enemy, yaw: number, gap: number, slot: boolean, standing: Standing) {
    const g = this.game, cfg = e.definition!, attack = cfg.attacks[0], move = cfg.movement
    if (move.kind !== 'keepDistance') return
    if (e.state === 'wind') {
      if (e.age >= e.wind) {
        e.set('active')
        g.enemyHit(e)
        e.rangedRecovery = tuning.ranged.recoveryTicks
        e.cool = attack.cool
      }
      return
    }
    if (e.state !== 'chase') e.set('chase')
    e.yaw = yaw
    if (gap < move.minRange) {
      this.retreat(e, yaw + Math.PI, standing)
      return
    }
    if (e.retreatDistance > 0) this.endRetreat(e)
    const reach = attack.reach ?? attack.area.reach
    if (gap <= reach && !e.cool && slot && g.tick >= e.attackNotBefore && g.canAimAt(e.pos)) {
      e.wind = attack.wind
      e.active = attack.active
      e.set('wind')
      if (attack.zone) e.target = { ...g.player.pos }
    } else if (gap > (move.maxRange ?? reach)) {
      g.walkEnemy(e, yaw, cfg.stats.speed)
      slide(e.pos, e.radius, standing)
    }
  }

  onDeath(e: Enemy) {
    if (e.hasMutation('blast')) {
      this.fuses.push({ enemy:e, until:this.game.tick+120, blast:eliteBlast, warning:120 })
      return true
    }
    for (const trait of e.definition?.traits ?? []) {
      if (trait.kind === 'aura') {
        for (const ally of this.game.grid.near(e.pos, trait.radius)) {
          if (ally.hp <= 0 || !inside(e.pos, ally.pos, trait.radius)) continue
          if (ally.definition?.role === 'normal') ally.flinch(Math.max(ally.stagger, trait.deathStagger))
          else if (!ally.hasArmor(this.game.tick) && !ally.poise.groggy &&
            !ally.stagger && this.game.tick >= ally.staggerImmuneUntil)
            ally.staggerAttack(trait.deathStagger)
        }
      }
      if (trait.kind === 'deathBlast') {
        if (!e.vy) e.vy = tuning.feel.lift
        this.fuses.push({ enemy: e, until: this.game.tick + trait.delay, blast: trait.blast })
        return true
      }
    }
    return false
  }

  blockTower(e: Enemy, swing: Swing, source: Vec, damage: number) {
    if (!e.shieldHp || !facingHit(e, source, 180)) return false
    const prop = swing.attack === 'slam' || swing.attack === 'toss'
    if (!this.game.minis.damageShield(e, damage * (prop ? miniRules.tower.propFactor : 1)))
      this.game.events.push({ kind: 'sound', name: 'shieldBlock' })
    return true
  }

  addZone(zone: Zone, pos: Vec) {
    if (zone.type === 'fire' && this.zones.filter((z) => z.type === 'fire').length >= 4) return false
    this.zones.push({ ...zone, pos: { ...pos }, until: this.game.tick + zone.duration })
    return true
  }

  isPlaying(e: Enemy) {
    return e.hp > 0 && !e.stagger && !e.height && !e.stop && e.auraUntil <= this.game.tick
  }

  prepare() {
    const g = this.game
    this.zones = this.zones.filter((z) => g.tick < z.until)
    g.player.netted = this.zones.some((z) => z.type === 'net' && inside(z.pos, g.player.pos, z.radius))
    for (const e of g.enemies) e.auraBoost = 0
    for (const e of g.bosses) e.auraBoost = 0
    for (const e of g.enemies) {
      const aura = e.definition?.traits.find((t) => t.kind === 'aura')
      if (!aura || !this.isPlaying(e)) continue
      for (const ally of g.grid.near(e.pos, aura.radius))
        if (ally !== e && ally.hp > 0 && inside(e.pos, ally.pos, aura.radius))
          ally.auraBoost = Math.max(ally.auraBoost, aura.bonus)
      if ((g.tick + e.id) % aura.beat === 0 && inside(e.pos, g.player.pos, 25))
        g.events.push({ kind: 'sound', name: 'drum' })
    }
    this.stepFormations()
  }

  stepGround(standing = this.game.standing) {
    const g = this.game
    if (!this.zones.length && !this.fuses.length) return
    const fires = this.zones.filter((z) => z.type === 'fire')
    for (const fire of fires) {
      const scale = g.rules.damage * g.overtimeStrength
      if (inside(fire.pos, g.player.pos, fire.radius))
        g.player.hurt((fire.damage * scale) / 60, 'weak', g.god, true)
      for (const actor of g.grid.near(fire.pos, fire.radius + 1)) {
        if (actor.hp <= 0 || !inside(fire.pos, actor.pos, fire.radius)) continue
        const powder = actor.definition?.traits.find((t) => t.kind === 'deathBlast')
        if (powder) this.ignite(actor, powder.blast)
        else this.friendlyDamage(actor, fire.friendly / 60)
      }
    }
    for (const fuse of this.fuses) {
      const e = fuse.enemy
      e.prev = { ...e.pos }
      const rate = e.stepImpact(g.tick)
      if (e.wholeMotionTick(rate)) {
        e.height = Math.max(0, e.height + e.vy)
        e.vy -= tuning.feel.gravity
        e.pos.x += e.vx
        e.pos.z += e.vz
        e.vx *= e.height > 0 ? 0.97 : 0.7
        e.vz *= e.height > 0 ? 0.97 : 0.7
        slide(e.pos, e.radius, standing)
        if (e.height > 0) g.bumpAirborne(e)
      }
      if (g.tick >= fuse.until || fires.some((f) => inside(f.pos, e.pos, f.radius))) {
        fuse.until = -1
        this.blast(e.pos, fuse.blast)
      }
    }
    this.fuses = this.fuses.filter((f) => f.until !== -1)
  }

  ignite(e: Enemy, blast: Blast) {
    if (e.hp <= 0) return
    e.hp = 0
    this.game.kill(e, undefined, false, true)
    this.blast(e.pos, blast)
  }

  blast(pos: Vec, blast: Blast, launch = false) {
    const g = this.game
    g.events.push(
      { kind: 'blast', pos: { ...pos }, radius: blast.radius },
      { kind: 'sound', name: 'explode' },
    )
    if (inside(pos, g.player.pos, blast.radius))
      g.player.hurt(blast.damage * g.rules.damage * g.overtimeStrength, 'strong', g.god)
    if (!blast.friendly) return
    for (const actor of g.grid.near(pos, blast.radius + 1)) {
      if (actor.hp > 0 && inside(pos, actor.pos, blast.radius)) {
        this.interruptRangedAim(actor)
        if (launch && !actor.hasMutation('iron') && actor.kind !== 'mortar' && actor.impactTarget === 'normal') {
          const yaw = distance(pos, actor.pos) < 1e-6 ? actor.yaw : facing(pos, actor.pos)
          actor.vx = Math.sin(yaw) * tuning.feel.launch
          actor.vz = Math.cos(yaw) * tuning.feel.launch
          actor.vy = tuning.feel.lift
          actor.flinch(tuning.feel.stagger)
        }
        this.friendlyDamage(actor, blast.friendly)
      }
    }
  }

  private friendlyDamage(e: Enemy, damage: number) {
    const aura = e.definition?.traits.find((t) => t.kind === 'aura')
    if (aura) e.auraUntil = this.game.tick + aura.silence
    if (damage > 0) this.interruptRangedAim(e)
    if (damage>0) e.lastWound=this.game.tick
    e.hp -= damage * this.rangedDamageFactor(e) * e.incoming
    if (e.hp <= 0) this.game.kill(e)
  }

  charge(e: Enemy, attack: EnemyAttack, standing: Standing) {
    const g = this.game,
      charge = attack.charge!
    const distance = Math.min(e.chargeLeft, (charge.speed * g.rules.speed * (1 + e.auraBoost) * e.stride) / 60)
    let obstacle = travelLimit(e.pos, e.yaw, 45 - e.radius)
    const end = offset(e.pos, e.yaw, distance)
    for (const column of standing)
      obstacle = Math.min(obstacle, contactDistance(e.pos, end, column.pos, column.radius + e.radius))
    let length = Math.min(distance, obstacle)
    const near = g.grid.near(e.pos, distance + 3)
    for (const other of near)
      if (other !== e && other.hp > 0 && (other.kind === 'boss' || other.definition?.role === 'mini'))
        length = Math.min(length, contactDistance(e.pos, end, other.pos, other.radius + e.radius))
    const to = offset(e.pos, e.yaw, length)
    const width = attack.area.width / 2
    if (!e.dealt && Number.isFinite(contactDistance(e.pos, to, g.player.pos, width + 0.32)))
      e.dealt = g.player.hurt(attack.damage * g.rules.damage * g.overtimeStrength, attack.grade, g.god)
    for (const other of g.grid.near(e.pos, distance + 2)) {
      if (
        other === e ||
        other.hp <= 0 ||
        other.definition?.role !== 'normal' || other.kind === 'mortar' ||
        e.chargeHits.has(other.id)
      )
        continue
      if (!Number.isFinite(contactDistance(e.pos, to, other.pos, width + other.radius))) continue
      e.chargeHits.add(other.id)
      const side = Math.sign(angleDelta(e.yaw, facing(e.pos, other.pos))) || 1
      const yaw = e.yaw + (side * Math.PI) / 2
      other.vx += Math.sin(yaw) * tuning.feel.launch
      other.vz += Math.cos(yaw) * tuning.feel.launch
      other.flinch(Math.max(other.stagger, tuning.feel.stagger))
    }
    e.pos = to
    e.chargeLeft -= length
    if (length + 1e-7 < distance || (e.kind === 'tower' && obstacle <= length + 1e-7)) {
      if (e.kind === 'tower') {
        if (obstacle <= length + 1e-7) g.minis.towerCollision(e)
        else g.minis.rest(e, attack.cool)
      } else {
        e.flinch(charge.stun)
        e.cool = attack.cool
      }
    } else if (e.chargeLeft <= 1e-7) {
      e.set('rest')
      e.cool = attack.cool
    } else if (e.age % 12 === 0) g.events.push({ kind: 'sound', name: 'chargeStep' })
  }

  addFormation(members: Enemy[], center: Vec, yaw: number, spacing: number) {
    const id = members[0].id
    this.formations.set(id, { center: { ...center }, yaw, members, nextAttack: 0 })
    members.forEach((e, i) => {
      e.formation = id
      e.formationOffset = (i - (members.length - 1) / 2) * spacing
    })
  }

  formationOf(e: Enemy) {
    return e.formation === undefined ? undefined : this.formations.get(e.formation)
  }

  private stepFormations() {
    const g = this.game
    for (const [id, group] of this.formations) {
      group.members = group.members.filter((e) => e.hp > 0)
      if (group.members.length <= 2) {
        for (const e of group.members) e.formation = undefined
        this.formations.delete(id)
        continue
      }
      const leader = group.members[0],
        move = leader.definition!.movement
      if (move.kind !== 'formation') continue
      const a = facing(group.center, g.player.pos)
      group.yaw += clamp(angleDelta(group.yaw, a), -move.turn / 60, move.turn / 60)
      if (
        distance(group.center, g.player.pos) <= 4.2 ||
        Math.abs(angleDelta(group.yaw, a)) > Math.PI / 3 ||
        group.members.some((e) => e.state !== 'chase' || e.stagger > 0)
      )
        continue
      const speed =
        leader.definition!.stats.speed *
        g.rules.speed *
        (1 + Math.min(...group.members.map((e) => e.auraBoost)))
      group.center = offset(group.center, group.yaw, speed / 60)
      slide(group.center, leader.radius, g.standing)
      constrain(group.center, 41)
    }
  }
}
