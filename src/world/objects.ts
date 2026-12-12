import type { Game } from '../core/game'
import { breakableRadius, crateVariant } from './scenery'
import { distance, offset, type Vec } from '../core/math'
import { overlaps } from '../combat/geometry'
import type { Swing } from '../combat/player'
import { allowsImpactShake } from '../combat/impact'
import { contactDistance } from '../entities/projectiles'
import { tuning } from '../data/tuning'
import type { GameEvent } from '../core/events'
export type ObjectKind = 'crate' | 'jar' | 'barrel' | 'rock' | 'fragment'
export type FractureSkin = ObjectKind | ReturnType<typeof crateVariant> | 'pillar'
export type PropVisual =
  | { type: 'break'; burst: Extract<GameEvent, {kind: 'burst'}>; skin: FractureSkin; slot?: number; shake: boolean }
  | { type: 'pillarCrack'; pos: Vec; yaw: number; stage: 1 | 2 | 3 }
  | { type: 'thrownPillar'; pos: Vec; yaw: number }
export function pillarStage(hp: number) {
  return hp <= 0 ? 3 : hp <= tuning.props.pillarHp * .33 ? 2 : hp <= tuning.props.pillarHp * .66 ? 1 : 0
}
export interface Prop {
  id: number
  pos: Vec
  kind: ObjectKind
  alive: boolean
  slot: number
}
export interface Pickup {
  pos: Vec
  kind: number
  id: number
}
export class Objects {
  items: Prop[] = []
  drops: Pickup[] = []
  carried?: Prop
  pending?: Prop
  thrown: { s: Swing; pos: Vec; travel: number; kind: ObjectKind; slot: number; propId: number }[] = []
  onVisual?: (cue: PropVisual) => void
  private slots: { pos: Vec; kind: ObjectKind }[] = []
  constructor(private g: Game) {
    const kinds: ObjectKind[] = ['crate', 'barrel', 'jar', 'rock']
    for (let i = 0; i < 20; i++) {
      const id=this.g.stage.id
      let angle=i*2.399+.54+(id-1)*1.24
      if(id===1&&i===18)angle=-1.27
      const near=id===1?4:6
      const radius=near+(i%6)*(id===1?4.9:5.57)
      let pos=offset({x:0,z:0},angle,radius)
      for(let attempt=0;attempt<24;attempt++){
        const blocked=this.g.columns.some(c=>Math.hypot(c.pos.x-pos.x,c.pos.z-pos.z)<2.1)||
          this.slots.some(c=>Math.hypot(c.pos.x-pos.x,c.pos.z-pos.z)<1.7)
        if(!blocked&&(id===1||pos.z<0||pos.z>12||Math.abs(pos.x)>5))break
        angle+=.28
        pos=offset({x:0,z:0},angle,radius)
      }
      this.slots.push({ pos, kind: kinds[i % 4] })
      this.restore(i)
    }
  }
  restore(i: number) {
    const slot = this.slots[i]
    this.items.push({ id: this.g.nextId++, pos: { ...slot.pos }, kind: slot.kind, slot: i, alive: true })
  }
  repair() {
    this.items = this.items.filter((o) => (o.alive && o.slot >= 0) || o === this.carried)
    for (let i = 0; i < this.slots.length; i++)
      if (!this.items.some((o) => o.slot === i)) this.restore(i)
  }
  nearest() {
    let nearest: Prop | undefined,
      d = tuning.props.pickRange
    for (const o of this.items) {
      const dist = distance(o.pos, this.g.player.pos)
      if (o.alive && o.kind !== 'crate' && o.kind !== 'jar' && dist <= d) {
        nearest = o
        d = dist
      }
    }
    return nearest
  }
  beginLift() {
    this.pending = this.nearest()
    return !!this.pending
  }
  lift() {
    if (this.pending?.alive) {
      this.carried = this.pending
      this.carried.alive = false
      this.g.player.carrying = true
    }
    this.pending = undefined
  }
  drop() {
    if (this.carried) {
      this.carried.pos = offset(this.g.player.pos, this.g.player.yaw, 0.9)
      this.carried.alive = true
      this.carried = undefined
    }
    this.pending = undefined
  }
  attack(s: Swing) {
    if (!this.carried) return
    if (s.attack === 'toss')
      this.thrown.push({ s, pos: { ...this.g.player.pos }, travel: 0, kind: this.carried.kind,
        slot: this.carried.slot, propId: this.carried.id })
    else this.breakProp(this.carried, s.origin, s.yaw)
    this.carried = undefined
  }
  hit(s: Swing) {
    const p = this.g.player
    const power = p.attributes.attack * (s.power ?? tuning.moves[s.attack].power)
    this.g.columns.forEach((c, i) => {
      const key = -i - 1
      if (
        c.hp <= 0 ||
        s.hit.has(key) ||
        s.attack.startsWith('light') ||
        !overlaps(s.origin, s.yaw, s.area, c.pos, c.radius)
      )
        return
      s.hit.add(key)
      this.column(i, power, s.yaw, allowsImpactShake(s.attack), true)
    })
    for (const o of this.items) {
      if (
        !o.alive ||
        (o.kind !== 'crate' && o.kind !== 'jar') ||
        !overlaps(s.origin, s.yaw, s.area, o.pos, breakableRadius)
      )
        continue
      o.alive = false
      this.breakProp(o, o.pos, s.yaw, allowsImpactShake(s.attack))
      this.maybeDrop(o.pos)
      this.g.dropLoot(o.pos, tuning.growth.propDrop)
    }
  }
  column(i: number, n: number, yaw: number, shake = true, playerImpact = false) {
    const c = this.g.columns[i]
    if (c.hp <= 0) return
    const before = pillarStage(c.hp)
    c.hp -= n
    if (c.hp > 0) {
      const stage = pillarStage(c.hp)
      if ((stage === 1 || stage === 2) && stage > before)
        this.onVisual?.({ type: 'pillarCrack', pos: { ...c.pos }, yaw, stage })
      return
    }
    this.onVisual?.({ type: 'pillarCrack', pos: { ...c.pos }, yaw, stage: 3 })
    this.break(c.pos, 'column', yaw, shake, 'pillar', undefined, playerImpact)
    this.fragments(c.pos, yaw)
  }
  thrownPillar(pos: Vec, yaw: number) {
    this.fragments(pos, yaw)
    this.onVisual?.({ type: 'thrownPillar', pos: { ...pos }, yaw })
  }
  fragments(pos: Vec, yaw: number) {
    for (const side of [-1, 1])
      this.items.push({
        pos: offset(pos, yaw + (side * Math.PI) / 2, 1.25),
        kind: 'fragment',
        slot: -1,
        id: this.g.nextId++,
        alive: true,
      })
  }
  private breakProp(o: Pick<Prop,'kind'|'slot'>, pos: Vec, yaw: number, shake = true) {
    const skin = o.kind === 'crate' ? crateVariant(o.slot) : o.kind
    this.break(pos, o.kind === 'crate' || o.kind === 'barrel' ? 'wood' : 'stone', yaw, shake, skin, o.slot, true)
  }
  break(pos: Vec, material: 'wood' | 'stone' | 'column', yaw: number, shake = true,
    skin?: FractureSkin, slot?: number, playerImpact = false) {
    const burst = { kind: 'burst', pos: { ...pos }, material, yaw, playerImpact: playerImpact || undefined } as const
    this.g.events.push(burst, { kind: 'sound', name: 'break' })
    if (skin) this.onVisual?.({ type: 'break', burst, skin, slot, shake })
    if (shake) this.g.events.push({ kind: 'shake', amount: tuning.feel.shakeProp })
  }
  maybeDrop(pos: Vec, always = false) {
    if (
      (always && this.g.rules.potion === 1) ||
      this.g.random.next() < (always ? 1 : tuning.props.dropChance) * this.g.rules.potion
    )
      this.drops.push({
        pos: { ...pos },
        kind: Math.floor(this.g.random.next() * 4),
        id: this.g.nextId++,
      })
  }
  step() {
    const g = this.g,
      p = g.player,
      cfg = tuning.props
    if (g.tick % cfg.respawn === 0) {
      this.items = this.items.filter((o) => o.alive || o === this.carried)
      for (let i = 0; i < this.slots.length; i++)
        if (!this.items.some((o) => o.slot === i)) this.restore(i)
    }
    this.drops = this.drops.filter((v) => {
      if (distance(p.pos, v.pos) < 1.3 && p.potions[v.kind] < cfg.maxStock) {
        p.potions[v.kind]++
        p.potionFlash[v.kind] = p.tick + 22
        return false
      }
      return true
    })
    this.thrown = this.thrown.filter((t) => {
      const next = offset(t.pos, t.s.yaw, cfg.throwSpeed / 60)
      let first = Infinity
      for (const target of [...g.standing, ...g.grid.near(t.pos, 4)])
        first = Math.min(first, contactDistance(t.pos, next, target.pos, target.radius + 0.32))
      t.travel += cfg.throwSpeed / 60
      if (Number.isFinite(first) || t.travel >= cfg.throwRange || Math.hypot(next.x, next.z) > 44.5) {
        t.s.origin = Number.isFinite(first) ? offset(t.pos, t.s.yaw, first) : next
        g.strike(t.s)
        this.breakProp(t, t.s.origin, t.s.yaw)
        return false
      }
      t.pos = next
      return true
    })
  }
}
