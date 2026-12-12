import type { Game } from '../core/game'
import type { Relic } from '../data/relics'
import { distance, type Vec } from '../core/math'
import type { Enemy } from '../entities/enemy'
import type { Swing } from './player'

/** All trigger budgets belong to a single run. Secondary hits cannot trigger another chain. */
export class RelicCombat {
  private lightningReady = 0
  private rushReady = 0
  private novaReady = 0
  private strikes = 0
  private kills = 0
  private counted = new WeakSet<Swing>()
  frenzyUntil = 0
  constructor(private g: Game) {}

  announce(key: Relic, pos: Vec = this.g.player.pos, radius = 1.3, arcs?: Vec[]) {
    this.g.events.push({ kind: 'relic', key, pos: { ...pos }, radius, arcs })
  }
  multiplier(e: Enemy) {
    const traits = this.g.player.attributes.powers
    let mult = 1
    if (e.kind === 'boss' || e.definition?.role === 'mini') mult += traits.hunter ?? 0
    if (e.hp <= .3 * e.maxHp) mult += traits.finish ?? 0
    if (this.g.tick < this.frenzyUntil) mult += traits.frenzy ?? 0
    return mult
  }
  takedown() {
    const p = this.g.player, value = p.attributes.powers.mend
    if (value && ++this.kills % 6 === 0 && p.hp > 0 && p.hp < p.maxHp) {
      p.hp = Math.min(p.maxHp, p.hp + p.maxHp * value)
      this.announce('mend')
    }
  }
  connect(s: Swing, first: Enemy, critical: Enemy | undefined, count: number) {
    const g = this.g, p = g.player, traits = p.attributes.powers
    if (traits.frenzy && count >= 3) {
      if (this.frenzyUntil <= g.tick) this.announce('frenzy')
      this.frenzyUntil = g.tick + 240
    }
    if (critical && traits.rush && g.tick >= this.rushReady && (p.blade?p.blade.reserve>0:p.stamina < p.maxStamina)) {
      this.rushReady = g.tick + 120
      p.restoreBreath(traits.rush)
      this.announce('rush')
    }
    if (critical && traits.lightning && g.tick >= this.lightningReady) {
      const victims = this.targets(critical.pos, 7).filter(e => e !== critical)
        .sort((a,b) => distance(critical.pos, a.pos) - distance(critical.pos, b.pos) || a.id - b.id).slice(0,3)
      if (victims.length) {
        this.lightningReady = g.tick + 120
        this.announce('lightning', critical.pos, 0, victims.map(e => ({ ...e.pos })))
        this.damage(victims, traits.lightning, s)
      }
    }
    const novaHit=p.blade?s.attack==='heavy2':s.attack==='fury'
    if (traits.nova && novaHit && g.tick >= this.novaReady) {
      this.novaReady = g.tick + 180
      this.announce('nova', first.pos, 6)
      this.damage(this.targets(first.pos, 6), traits.nova, s)
    }
    if (traits.quake && !this.counted.has(s)) {
      this.counted.add(s)
      if (++this.strikes % 5 === 0) {
        this.announce('quake', p.pos, 4)
        this.damage(this.targets(p.pos, 4), traits.quake, s)
      }
    }
  }
  private targets(origin: Vec, radius: number) {
    const result: Enemy[] = []
    for (const e of this.g.grid.near(origin, radius + 3.2))
      if (e.hp > 0 && !e.fleeing && distance(origin, e.pos) <= radius + e.radius) result.push(e)
    return result
  }
  private damage(targets: Enemy[], strength: number, swing: Swing) {
    const g = this.g
    let labels = 0
    for (const e of targets) {
      if (e.hp <= 0) continue
      const value = g.player.attributes.attack * strength * this.multiplier(e) * e.incoming
      e.lastWound=g.tick
      e.hp -= value
      e.flash = 4
      g.maxHit = Math.max(g.maxHit, value)
      if (labels++ < 4 || e.kind === 'boss' || e.definition?.role === 'mini')
        g.events.push({ kind:'hit', pos:{ ...e.pos }, value, crit:false, attack:swing.attack, id:e.id })
      if (e.hp <= 0) g.kill(e)
    }
  }
}
