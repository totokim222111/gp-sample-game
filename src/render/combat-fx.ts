import * as T from 'three'
import { surge } from '../data/realms'
import { spirits } from '../data/apparitions'
import type { Game } from '../core/game'
import type { GameEvent } from '../core/events'
import { Random, distance, offset, type Vec } from '../core/math'
import { skillRules } from '../data/skills'
import { enemies } from '../data/enemies'
import type { Enemy } from '../entities/enemy'
import type { Player } from '../combat/player'
import type { SpearSkin } from './model'
import { EffectBatch, effectTile as tile } from './effect-batch'
import { Telegraphs } from './telegraphs'
import { effectQuality, type Quality } from './quality'
import { LancerSkin } from './lancer-skin'

type Owner = Enemy | Player
type Particle = Vec & {
  y: number; vx: number; vy: number; vz: number; gravity: number; age: number; life: number;
  size: number; aspect: number; turn: number; tile: number; tint: number; opacity: number;
  mode: number; growth: number; owner?: Owner;
}
type Ground = { pos: Vec; size: number; length: number; tile: number; tint: number; life: number; age: number;
  yaw: number; opacity: number; growth: number; owner?: Owner }
type Distortion = { pos: Vec; y: number; radius: number; heat: boolean; age: number; life: number; owner?: Owner }
const baseParticle = { vx: 0, vy: 0, vz: 0, gravity: 0, size: 1, aspect: 1, turn: 0, tile: tile.smoke,
  tint: 0xa79a84, opacity: .67, mode: 0, growth: .73, life: 39 }
const potion = [0xfa5963, 0xc0dc87, 0xffbe64, 0x6ba5ff]
const metalKinds = new Set(['shield', 'pike', 'armored', 'tower', 'mace', 'boss'])

export class CombatFx {
  readonly scene = new T.Scene()
  readonly atlas: T.Texture
  readonly warnings: Telegraphs
  readonly particles: EffectBatch
  private readonly floor: EffectBatch
  private readonly rng = new Random(668141)
  private readonly tint = new T.Color()
  private readonly tip = new T.Vector3()
  private readonly base = new T.Vector3()
  private readonly pos = { x: 0, z: 0 }
  private readonly actors = new Map<number, Enemy>()
  private readonly shields = new Map<Enemy, number>()
  private readonly criticals = new Map<Enemy, number>()
  private readonly roaring = new WeakSet<Enemy>()
  private readonly fluids = new Set<Game['enemyCombat']['zones'][number]>()
  private readonly mist: Particle[] = []
  private readonly stains: Ground[] = []
  private readonly curls: Distortion[] = []
  private quality: Quality = 'medium'
  private countScale = 1
  private strength = 1
  private wasRush = false
  private wasAirborne = false
  private furyHits: { event: Extract<GameEvent, { kind: 'hit' }>; owner?: Enemy }[] = []
  private lastBodyCue = 0
  private wasAwakened = false
  private playerClock = 0
  private simTick = 0
  private combatParticles = 0
  enabled = true
  get limit() { return Math.floor(effectQuality[this.quality].capacity * this.countScale) }
  get counts() { return { particles: this.particles.count, decals: this.floor.count,
    warnings: this.warnings.count, limit: this.limit, distortions: this.curls.length } }
  get awakeEdge() { return this.enabled && this.wasAwakened ? this.strength : 0 }
  get gain() { return this.strength }
  get clock() { return this.playerClock / 60 }
  get distortion() { return this.enabled && this.strength ? this.curls : [] }
  get needsDepth() { return this.combatParticles > 0 }
  actor(id: number) { return this.actors.get(id) }
  criticalRim(owner: Enemy) { return (this.criticals.get(owner) ?? 0) * .5 * this.strength }
  private rate(owner: Owner) { return owner.impactClock.speedAt(this.simTick) }

  static async load() {
    const atlas = await new T.TextureLoader().loadAsync(import.meta.env.BASE_URL + 'assets/combat-fx.webp')
    atlas.colorSpace = T.NoColorSpace
    atlas.minFilter = T.LinearMipmapLinearFilter
    return new CombatFx(atlas)
  }
  private constructor(atlas: T.Texture) {
    this.atlas = atlas
    this.warnings = new Telegraphs(this.scene, atlas)
    this.particles = new EffectBatch(this.scene, atlas, effectQuality.high.capacity, false)
    this.floor = new EffectBatch(this.scene, atlas, 148, true)
  }
  async warm(renderer: T.WebGLRenderer, camera: T.Camera) {
    const previous = renderer.getRenderTarget()
    const target = new T.WebGLRenderTarget(2, 2, { type: T.HalfFloatType, depthBuffer: false })
    try {
      renderer.initTexture(this.atlas)
      renderer.setRenderTarget(target)
      this.particles.add(this.pos, 1, tile.smoke, 1, 1, 0, 0, this.tint.setHex(0xffffff), .5)
      this.floor.add(this.pos, .05, tile.soot, 1, 1, 0, 0, this.tint, .5)
      this.warnings.warmDrawing(true)
      this.upload()
      await renderer.compileAsync(this.scene, camera)
      renderer.render(this.scene, camera)
    } finally {
      this.warnings.warmDrawing(false)
      this.particles.count = this.floor.count = 0
      this.upload()
      renderer.setRenderTarget(previous)
      target.dispose()
    }
  }
  configure(quality: Quality, strength: number, count: number) {
    this.quality = quality
    this.strength = strength
    this.countScale = count
  }
  reset() {
    this.mist.length = this.stains.length = this.curls.length = this.furyHits.length = 0
    this.actors.clear()
    this.shields.clear()
    this.criticals.clear()
    this.fluids.clear()
    this.wasRush = this.wasAirborne = this.wasAwakened = false
    this.lastBodyCue = this.playerClock = 0
    this.rng.seed = 668141
    this.warnings.reset()
  }
  captureActors(g: Game) {
    this.actors.clear()
    this.shields.clear()
    for (const e of g.enemies) {
      this.actors.set(e.id, e)
      if (e.kind === 'tower' && e.shieldHp) this.shields.set(e, e.shieldHp)
    }
    for (const e of g.bosses) this.actors.set(e.id, e)
    for (const { enemy } of g.fallen) this.actors.set(enemy.id, enemy)
  }
  private particle(pos: Vec, y: number, attrs: Partial<Particle>, important = false) {
    if (!this.enabled || !this.strength || !this.limit) return
    const cap = important ? this.limit : Math.floor(this.limit * .86)
    if (this.mist.length >= cap) {
      if (!important) return
      this.mist.shift()
    }
    this.mist.push({ ...baseParticle, x: pos.x, z: pos.z, y, age: 0, ...attrs })
  }
  private dust(pos: Vec, size: number, yaw: number, count: number, owner?: Owner, tint = 0xa19783) {
    for (let i = 0; i < Math.ceil(count * this.countScale * effectQuality[this.quality].density); i++) {
      const a = yaw + (this.rng.next() - .5) * 2.7, speed = .7 + this.rng.next() * 3.8
      this.particle(offset(pos, a, this.rng.next() * size * .27), .12 + this.rng.next() * .19, {
        vx: Math.sin(a) * speed, vz: Math.cos(a) * speed, vy: .58 + this.rng.next() * 1.14,
        gravity: 1.4, size: size * (.64 + this.rng.next() * .7), life: 30 + this.rng.next() * 21,
        turn: (this.rng.next() - .5) * 1.9, owner, tint, opacity: .61,
      })
    }
  }
  private spray(pos: Vec, y: number, count: number, power: number,
    material: 'metal' | 'body' | 'wood' | 'stone' | 'ash', owner?: Owner, delay = 0) {
    const steel = material === 'metal', body = material === 'body'
    const ink = steel ? 0xffa950 : body ? 0xa1372c : material === 'wood' ? 0xad7745 : material === 'ash' ? 0x554449 : 0xaba092
    for (let i = 0; i < Math.ceil(count * this.countScale * effectQuality[this.quality].density); i++) {
      const a = this.rng.next() * Math.PI * 2, s = power * (.26 + this.rng.next() * .91)
      this.particle(pos, y, { vx: Math.sin(a) * s, vz: Math.cos(a) * s, vy: s * (this.rng.next() * .87 + .12),
        gravity: steel ? 7 : 13, size: steel ? .25 + .09 * s : .048 + .026 * s, aspect: steel ? .17 : .59,
        tile: steel ? tile.spark : tile.chip, turn: a, tint: ink, life: steel ? 8 + this.rng.next() * 12 : 11 + this.rng.next() * 15,
        mode: steel ? 2 : 0, opacity: steel ? .94 : .78, growth: -.39, owner, age: -delay }, power > 6)
    }
  }
  private flash(pos: Vec, y: number, size: number, tint: number, owner?: Owner) {
    this.particle(pos, y, { tile: tile.flash, size, tint, owner, mode: 1, life: 8, opacity: 1, growth: -.38 }, true)
    this.particle(pos, y, { tile: tile.glow, size: size * 1.68, tint, owner, mode: 1, life: 11, opacity: .47, growth: .24 }, true)
  }
  private ground(pos: Vec, size: number, mask: number, tint: number, life: number, opacity: number,
    growth = 0, owner?: Owner, yaw = 0, length = size) {
    if (!this.enabled || !this.strength) return
    if (this.stains.length >= 132) this.stains.shift()
    this.stains.push({ pos: { ...pos }, size, length, tile: mask, tint, life, opacity, yaw, growth, age: 0, owner })
  }
  private ripple(pos: Vec, y: number, radius: number, life: number, heat = false, owner?: Owner) {
    if (!this.enabled || !this.strength || this.curls.length >= 8) return
    this.curls.push({ pos: { ...pos }, y, radius, age: 0, life, heat, owner })
  }
  private impact(pos: Vec, radius: number, owner?: Owner, dark = false) {
    const ink = dark ? 0x493333 : 0xb19f87
    this.ground(pos, radius * .66, tile.dustRing, ink, 23, .67, 3.04, owner)
    this.ground(pos, radius * 1.67, dark ? tile.soot : tile.crack, dark ? 0x211b1b : 0x4a4137, 173, .64, 0, owner)
    for (let i = 0; i < Math.ceil(8 * this.countScale * effectQuality[this.quality].density); i++) {
      const a = i * 2.39996
      this.dust(offset(pos, a, radius * .64), Math.max(.42, radius * .27), a, 1, owner, ink)
    }
    this.spray(pos, .16, 11, Math.min(7, radius * 1.35), 'stone', owner)
  }
  private slam(pos: Vec, radius: number, yaw: number, owner: Enemy) {
    const contact = offset(pos, yaw, Math.min(1.85, radius * .46))
    this.ground(contact, radius*1.96, tile.crack, 0x221915, 176, .99, 0, owner, yaw)
    this.ground(contact, radius*1.27, tile.dustRing, 0xb29b7f, 20, .94, 1.5, owner)
    const count = Math.ceil(18 * this.countScale * effectQuality[this.quality].density)
    for (let i = 0; i < count; i++) {
      const a = i*2.39996, speed = 3 + this.rng.next()*6
      const from = offset(contact, a, .43 + this.rng.next()*radius*.43)
      this.particle(from, .13, { size: .57 + this.rng.next()*.69, aspect: .65,
        vx: Math.sin(a)*speed*.7, vz: Math.cos(a)*speed*.7, vy: .57 + this.rng.next()*1.32,
        tint: 0x9d8a77, opacity: .77, life: 28 + i%9, turn: a, owner })
      this.particle(from, .25, { tile: tile.chip, size: .14 + this.rng.next()*.18, aspect: .81,
        vx: Math.sin(a)*speed, vz: Math.cos(a)*speed, vy: 4 + this.rng.next()*3.5,
        gravity: 15, tint: i%3 ? 0x998374 : 0xdac2a5, opacity: .99, life: 22 + i%7, turn: a, owner }, true)
    }
    this.ripple(contact, .17, radius*.66, 9, false, owner)
  }
  explode(pos: Vec, radius: number) {
    const count = Math.ceil(10 * this.countScale * effectQuality[this.quality].density)
    for (let i = 0; i < count; i++) {
      const a = i*2.39996
      const from = offset(pos, a, this.rng.next()*radius*.34)
      const size = radius*(.29 + this.rng.next()*.20)
      this.particle(from, .35 + this.rng.next()*.63, { tile: tile.fireball, mode: 1,
        vx: Math.sin(a)*4.1, vz: Math.cos(a)*4.1, vy: 4.6 + this.rng.next()*3.2,
        size, aspect: .86 + this.rng.next()*.31, opacity: 1, life: 8 + i%4, growth: .39, turn: a }, true)
      // Smoke stays a rising column: half as many puffs, shorter, thinner. Three blasts used to black out the screen.
      const lift = .68 + this.rng.next()*.74
      if (i % 2 === 0) this.particle(from, lift, { vx: Math.sin(a)*1.6, vz: Math.cos(a)*1.6, vy: 3.6 + i*.23,
        age: -4-i%5*2, size, aspect: .86+i%4*.13, life: 42+i*2, growth: .8,
        tint: i%3 === 0 ? 0x514641 : 0x312c2e, opacity: .5, turn: a, mode: 4 })
    }
    this.spray(pos, .60, 22, 8.3, 'metal', undefined, 6)
    if (radius >= 2.5) this.ground(pos, radius*1.84, tile.glow, 0xff853d, 8, .62, .31)
    this.ground(pos, radius * 1.86, tile.soot, 0x29211e, 276, .80)
    this.ground(pos, radius * .55, tile.dustRing, 0xc69a6e, 21, .74, 2.9)
    this.ripple(pos, .28, radius, 13)
  }
  event(event: GameEvent, next: GameEvent | undefined, g: Game) {
    if (!this.enabled) return
    if(event.kind==='spirit'){
      const {id,pos,radius}=event,tint=spirits[id].tint
      const burst=radius>1
      this.flash(pos,burst?.28:1,burst?1.4:.76,tint)
      if(burst){
        this.ripple(pos,.32,radius,17,id===4)
        this.ground(pos,radius*.96,tile.dustRing,tint,21,.78,1.18)
        if(id===4)this.ground(pos,radius*1.37,tile.crack,0x8d3925,103,.73)
      }
      for(let j=0;j<(burst?22:11)*this.countScale*effectQuality[this.quality].density;j++){
        const a=j*2.4,s=(.53+this.rng.next()*.82)*(burst?radius*2.9:3.1)
        this.particle(pos,burst?.23:1,{vx:Math.sin(a)*s,vz:Math.cos(a)*s,vy:2+this.rng.next()*5,
          gravity:14,size:id===3?.23:.37,aspect:id===3?.55:.24,opacity:.9,
          tile:id===3?tile.chip:tile.spark,mode:id===3?0:2,tint,life:17+this.rng.next()*19,turn:a,growth:-.58})
      }
    } else if (event.kind === 'hit') {
      const owner = this.actors.get(event.id)
      if (event.attack === 'fury' && g.player.furyRushing) this.furyHits.push({ event, owner })
      else this.hit(event, g.player, owner)
    } else if (event.kind === 'armorBreak') {
      const owner = this.actors.get(event.id)
      for (let i = 0; i < 23; i++) {
        const a = event.yaw + i * 2.39996
        const speed = 4 + this.rng.next() * 6
        const from = offset(event.pos, a, .34 + this.rng.next() * .61)
        this.particle(from, event.height + (this.rng.next() - .5) * .84, {
          vx: Math.sin(a) * speed, vz: Math.cos(a) * speed, vy: 2 + this.rng.next() * 4,
          gravity: 13, size: .14 + this.rng.next() * .14, aspect: .42, turn: a,
          tile: tile.chip, tint: i % 3 ? 0x9caaad : 0xe2dacc, opacity: .96,
          life: 19 + i % 8, growth: -.24, owner,
        }, true)
      }
    } else if (event.kind === 'blast') {
      if (next?.kind === 'sound' && next.name === 'explode') this.explode(event.pos, event.radius)
      else this.impact(event.pos, event.radius)
    } else if (event.kind === 'burst' && !event.actor && event.material === 'wood') {
      this.spray(event.pos, .48, 6, 3.7, 'wood', event.playerImpact ? g.player : undefined)
    }
  }
  private hit(e: Extract<GameEvent, { kind: 'hit' }>, player: Player, owner?: Enemy) {
    const fury = e.attack === 'fury', critical = fury || e.crit
    const heavy = !e.attack.startsWith('light') && e.attack !== 'heavy4' && e.attack !== 'heavy3'
    const steel = owner && metalKinds.has(owner.kind)
    const y = (owner?.height ?? 0) + (owner?.kind === 'boss' ? 1.61 : 1.05)
    const residue = player.awakened ? 'ash' : 'body'
    if (!critical || fury)
      this.spray(e.pos, y, fury ? 12 : heavy ? 6 : 3, fury ? 7.5 : heavy ? 4.7 : 2.5, steel ? 'metal' : residue, owner)
    if (!steel && !critical) this.particle(e.pos, y, {
      size: heavy ? .60 : .44, tint: player.awakened ? 0x4a393b : 0x864238, life: 16, vy: .43, opacity: .43, owner,
    })
    if (fury) {
      if (!steel) this.spray(e.pos, y, 7, 7, 'metal', owner)
      this.flash(e.pos, y, 1.33, 0xffbe80, owner)
      this.ripple(e.pos, y, 1.25, 13, false, owner)
    } else if (critical) {
      const yaw = Math.atan2(player.pos.x-e.pos.x, player.pos.z-e.pos.z)
      const isShield = owner?.kind === 'shield' || owner?.kind === 'tower'
      const contact = offset(e.pos, yaw, owner ? owner.radius*(isShield ? 1.64 : 1.04) : .46)
      this.particle(contact, y, { tile: tile.flash, size: 1.73, tint: 0xffefd2,
        opacity: 1, life: 2, mode: 1, growth: -.34, turn: .18+this.rng.next()*.44, owner }, true)
      this.particle(contact, y, { tile: tile.glow, size: 1.47, tint: 0xffc77b,
        opacity: .28, life: 5, mode: 1, growth: -.19, owner }, true)
      const rays = Math.ceil(19 * this.countScale * effectQuality[this.quality].density)
      for (let i = 0; i < rays; i++) {
        const a = i*2.39996, speed = 6 + this.rng.next()*6
        const from = offset(contact, a, .19 + this.rng.next()*.24)
        this.particle(from, y+.11*Math.cos(a*3), { tile: tile.spark, size: .36 + speed*.058, aspect: .13,
          vx: Math.sin(a)*speed, vz: Math.cos(a)*speed, vy: Math.sin(a*1.83)*speed*.58,
          gravity: 5, tint: i%3 === 0 ? 0xfff5da : 0xffba53, mode: 2, life: 9 + i%7,
          opacity: 1, growth: -.54, owner }, true)
      }
      if (owner) this.criticals.set(owner, 2)
      this.ripple(contact, y, 1.42, 7, false, owner)
    }
  }
  plume(pos: Vec, y: number, size: number, tint = 0x5d5551, owner?: Owner) {
    this.particle(pos, y, { size, tint, life: 48, opacity: .7, vy: 1.25, turn: (this.rng.next() - .5) * 2.1, owner })
  }
  private wind(pos: Vec, y: number, yaw: number, size: number, tint: number, owner?: Owner) {
    this.particle(pos, y, { vx: Math.sin(yaw)*4.5, vz: Math.cos(yaw)*4.5, vy: .06,
      tile: tile.wind, mode: 2, size, aspect: .24, tint, life: 12, opacity: .68, owner })
  }
  step(g: Game, hero: SpearSkin, playerStep: number) {
    if (!this.enabled) return
    this.simTick = g.tick
    const p = g.player
    for (const [owner, life] of this.criticals) {
      const remaining = life - this.rate(owner)
      if (remaining <= 0) this.criticals.delete(owner)
      else this.criticals.set(owner, remaining)
    }
    for (let i = this.mist.length - 1; i >= 0; i--) {
      const k = this.mist[i]
      const delta = k.owner ? this.rate(k.owner) : 1
      if (!delta) continue
      if ((k.age += delta) >= k.life) { this.mist[i] = this.mist[this.mist.length - 1]; this.mist.pop(); continue }
      if (k.age <= 0) continue
      k.x += k.vx * delta / 60
      k.z += k.vz * delta / 60
      k.y = Math.max(.048, k.y + k.vy * delta / 60)
      k.vy -= k.gravity * delta / 60
    }
    for (const list of [this.stains, this.curls]) for (let i = list.length - 1; i >= 0; i--) {
      const k = list[i]
      if ((k.age += k.owner ? this.rate(k.owner) : 1) >= k.life) list.splice(i, 1)
    }
    if (playerStep) {
      this.playerClock += playerStep
      this.heroStep(p, hero)
    }
    for(const m of g.regions.marks){
      const t=g.regions.progressOf(m)
      if(t<.21 || g.tick%3!==0 || !this.countScale)continue
      const a=g.tick*2.39996,r=m.area.reach
      const pos=m.area.shape==='box'?offset(m.pos,m.yaw,r*this.rng.next()):
        offset(m.pos,a,m.area.shape==='ring'?r-m.area.width*.5:r*.85)
      this.particle(pos,.1,{tint:surge[m.realm].tint,tile:tile.glow,mode:1,size:.26+t*.25,opacity:.5,
        life:18,vy:.9+t*1.98,growth:-.37})
    }
    for(const effect of g.regions.after){
      if(effect.born!==g.tick)continue
      const {pos,area,yaw,realm}=effect,r=area.reach
      const jet=area.shape==='box',hoop=area.shape==='ring'
      const tint=surge[realm].tint
      if(!jet&&!hoop){
        this.ripple(pos,.3,r,18,realm===4)
        this.ground(pos,r*1.87,tile.crack,realm===3?0x3c5991:0x5d2320,110,.84)
      }
      const n=jet?Math.ceil(r):hoop?22:10
      for(let j=0;j<n;j++){
        const a=j*2.39996
        const v=jet?offset(pos,yaw,r*j/n):offset(pos,a,hoop?r-area.width*.5:r*this.rng.next()*.75)
        if(!jet&&j%2===0)this.ground(v,jet?area.width:1.28,tile.dustRing,tint,19,jet?.38:.58,1.11)
        if(j%8===0)this.flash(v,.24,.91,tint)
        if(!this.countScale)continue
        this.particle(v,.22,{tile:realm===4?tile.flame:tile.smoke,tint:realm===2?0xe5faff:tint,opacity:realm===2?.37:.23,
          mode:realm===4?1:0,life:29,turn:a,size:realm===4?.71:.72,vy:1.87+this.rng.next()*1.7,growth:.91,
          vx:Math.sin(jet?yaw:a)*2.61,vz:Math.cos(jet?yaw:a)*2.61})
        this.particle(v,.41,{tile:tile.spark,mode:2,aspect:.26,size:.32,tint,vy:5+4*this.rng.next(),
          gravity:21,turn:a,life:28,opacity:.78})
      }
    }
    for (const [e, hp] of this.shields) if (e.shieldHp < hp)
      this.spray(offset(e.pos, e.yaw, .79), 1.04, 7, 4.1, 'metal', e)
    for (const z of this.fluids) {
      if (g.enemyCombat.zones.includes(z)) continue
      this.fluids.delete(z)
      if (z.type === 'fire') for (let i = 0; i < 4; i++) this.plume(offset(z.pos, 2.4*i, z.radius*.46), .25, 1.15)
    }
    for (const z of g.enemyCombat.zones) {
      this.fluids.add(z)
      if (z.type !== 'fire' || g.tick % 4 !== 0) continue
      const a = g.tick * 2.39996 + z.pos.x
      const from = offset(z.pos, a, z.radius * (.16 + .65 * this.rng.next()))
      for (let i = 0; i < 2; i++) {
        const h = (.74 + this.rng.next()*.86)*(i ? .76 : 1)
        this.particle(offset(from, a+1.57, i*.25), h*.48+.035, { tile: tile.flame,
          size: h*(.43+.18*this.rng.next()), aspect: 1.95, mode: 1, vy: .40 + i*.31,
          opacity: .93, life: 22 + i*6, growth: .12, turn: Math.sin(a+i)*.19 })
      }
      if (g.tick % 12 === 0) {
        this.particle(from, .92, { mode: 4, tint: 0x494044, size: .69, aspect: 1.28, vy: 1.84,
          life: 37, opacity: .71, turn: a, growth: .91 })
        this.ripple(from, .60, .47, 15, true)
      }
    }
    for (const b of g.bosses) {
      if (!b.impactClock.rate || b.poise.groggy || b.stagger) continue
      if (b.roar && !this.roaring.has(b)) {
        this.roaring.add(b)
        this.ripple(b.pos, b.stats.height * .63, b.radius * 4.3, 26, false, b)
        this.dust(b.pos, b.radius, b.yaw, 6, b)
      } else if (!b.roar) this.roaring.delete(b)
      if (b.state === 'active' && b.age === 0) {
        if (b.type === 'breaker' && (b.mode === 'slam' || (b.mode === 'triple' && b.combo === 2)))
          this.slam(b.attackOrigin, b.area().reach, b.attackYaw, b)
        else if (b.mode === 'stomp' || b.mode === 'leap') this.impact(b.attackOrigin, b.area().reach, b)
        if (b.mode === 'bellow') {
          this.ripple(b.pos, 1.52, b.area().reach, 29, false, b)
          this.ground(b.pos, 3.8, tile.dustRing, 0xafa28d, 32, .52, 3.8, b)
        }
        if (b.mode === 'sweep') this.wind(offset(b.pos, b.yaw, 2.4), 1.35, b.yaw + 1.57, 4, 0xd2c5ae, b)
      }
      if (b.state === 'active' && ['rush', 'charge', 'pass'].includes(b.mode) && g.tick % 4 === 0)
        this.dust(b.pos, 1.25, b.yaw + Math.PI, 3, b)
      if (b.state === 'wind' && b.mode === 'parry' && Math.floor(b.age / 8) !== Math.floor((b.age - b.tempo) / 8))
        this.particle(b.pos, 1.35, { tile: tile.glow, mode: 1, size: 1.18, tint: 0x8db6b8, life: 11, opacity: .54, owner: b })
    }
    for (const e of g.enemies) {
      if (!e.impactClock.rate || e.stagger) continue
      if(e.spirit){
        const id=e.spirit, tint=spirits[id].tint
        const casting=e.state==='wind'
        const flash=casting?e.poseAge/e.wind:0
        if((g.tick+e.id)%(casting||e.state==='active'||id===1?2:6)===0){
          const a=g.tick*.35+e.id
          const pos=offset(e.pos,a,.4+.22*flash)
          this.particle(pos,e.height+.65+.32*Math.sin(a),{tile:id===4?tile.flame:tile.glow,
            size:id===4?.74:.36, mode:1,tint,opacity:.56,life:23,vy:1.3,growth:-.68})
        }
        if((casting || id===1) && g.tick%5===0)
          this.particle(e.pos,1.16+e.height,{tile:tile.glow,size:1.4+flash,mode:1,tint,opacity:.32+.2*flash,life:9})
      }
      if (e.state === 'wind' && e.attack?.ignite && e.poseAge % 6 === 0) this.fuse(e.pos, e.height + 1.25, e)
      if (e.state === 'active' && e.poseAge === 0 && (e.kind === 'mace' || (e.kind === 'tower' && e.attackIndex === 1))) {
        const a = g.enemyArea(e)
        if (e.kind === 'tower' || e.attackIndex === 1) this.impact(offset(e.pos, e.yaw, a.reach * .47), a.reach * .56, e)
        else this.wind(offset(e.pos, e.yaw, 1.8), 1.14, e.yaw + 1.57, 3.8, 0xd2b99d, e)
      }
      if (e.state === 'active' && e.attack?.charge && (g.tick+e.id)%6 === 0)
        this.dust(e.pos, .81, e.yaw + Math.PI, 2, e)
    }
    for (const { enemy, until, warning = 45 } of g.enemyCombat.fuses)
      if (until - g.tick <= warning && (g.tick + enemy.id) % 6 === 0) this.fuse(enemy.pos, enemy.height + .31, enemy)
    const flight = Math.ceil(enemies.gunner.attacks[0].wind * .57)
    for (const [gunner, salvo] of g.minis.salvos) for (const mark of salvo.marks) {
      const remaining = mark.landsAt - g.tick
      if (remaining === enemies.gunner.attacks[0].wind) this.plume(mark.origin, 1.04, 1.61, 0x75665d, gunner)
      if (remaining > 0 && remaining < flight && remaining % 3 === 0) {
        const t = 1 - remaining / flight
        this.plume({ x: T.MathUtils.lerp(mark.origin.x, mark.pos.x, t), z: T.MathUtils.lerp(mark.origin.z, mark.pos.z, t) },
          .95 * (1-t) + 40*t*(1-t), .33, 0x71665d)
      }
    }
    if (g.tick % 4 === 0) for (const b of g.minis.barrels) this.plume(b.pos, .42, .45, 0x6d6054)
  }
  private fuse(pos: Vec, y: number, owner: Enemy) {
    this.particle(pos, y, { tile: tile.flame, size: .28, tint: 0xff742a, mode: 1,
      life: 12, opacity: .83, vy: .55, growth: .31, owner })
  }
  private heroStep(p: Player, hero: SpearSkin) {
    const turn = p.yaw + Math.PI
    if (p.awakened && !this.wasAwakened) {
      this.impact(p.pos, skillRules.awakenPush, p, true)
    }
    if (p.awakened && this.playerClock % 2 === 0) {
      for (let i = 0; i < (this.quality === 'low' ? 1 : 2); i++) {
        const a = this.playerClock * 2.39996 + i * 2.1
        this.tip.set(p.pos.x, hero.root.position.y + .93, p.pos.z)
        if (hero instanceof LancerSkin) hero.sampleAura(this.tip, this.playerClock + i)
        this.pos.x = this.tip.x + Math.cos(a) * .15
        this.pos.z = this.tip.z + Math.sin(a) * .15
        this.particle(this.pos, this.tip.y, { tile: tile.flame, mode: 3, size: .46 + .22*this.rng.next(), aspect: 1.77,
          opacity: .85, life: 19, vy: 2.04, turn: Math.sin(a)*.41,
          vx: Math.cos(a)*.36, vz: Math.sin(a)*.36, owner: p })
      }
      hero.sampleTrail(this.tip, this.base, this.playerClock % 4 ? 1 : -1)
      this.pos.x = this.tip.x
      this.pos.z = this.tip.z
      this.particle(this.pos, this.tip.y, { tile: tile.flame, mode: 3, size: .48, aspect: 1.65,
        opacity: .91, life: 17, vy: 1.46, owner: p })
      if (this.playerClock % 6 === 0) {
        this.particle(this.pos, this.tip.y+.21, { mode: 4, tint: 0x251f27, size: .57, aspect: 1.2,
          vy: 1.93, life: 26, opacity: .85, owner: p })
        this.ripple(this.pos, this.tip.y+.19, .32, 9, true, p)
      }
    }
    this.wasAwakened = p.awakened
    if (p.furyRushing) {
      if (!this.wasRush) {
        this.impact(p.prev, 1.42, p)
        this.ripple(p.prev, .75, 1.84, 13, false, p)
        this.flash(p.prev, .78, 1.19, p.awakened ? 0xca3b42 : 0xffc883, p)
      }
      if (distance(p.prev, p.pos) > .04) {
        this.ground(p.pos, 1.24, tile.skid, 0x63564c, 75, .49, .31, p, p.yaw, 1.83)
        this.dust(p.prev, .74, turn, 3, p)
        this.wind(p.prev, .69, turn, 2.13, 0xd9c4a2, p)
      }
    } else if (this.wasRush || this.furyHits.length) {
      for (const { event, owner } of this.furyHits) this.hit(event, p, owner)
      this.furyHits.length = 0
    }
    this.wasRush = p.furyRushing
    const airborne = p.state === 'down' && p.tick - p.launchAt < 36
    if ((this.wasAirborne && !airborne) || ((p.state === 'dash' || p.state === 'roll' || p.state === 'dashSmash') &&
      distance(p.prev, p.pos) > .029 && this.playerClock % 4 === 0)) this.dust(p.prev, .69, turn, 3, p)
    this.wasAirborne = airborne
    if (p.state === 'dashSmash' && p.swingTick === p.tick) {
      this.wind(offset(p.pos, p.yaw, 1.68), 1.08, p.yaw, 3.2, 0xffc880, p)
      this.flash(offset(p.pos, p.yaw, 2.04), 1.13, .82, 0xffd9a8, p)
    }
    if (p.bloodFlashUntil > this.lastBodyCue && p.bloodFlashUntil === p.tick + 28) {
      for (let i = 0; i < 9; i++) this.particle(offset(p.pos, i*2.4, .32), .45 + .12*i,
        { tint: 0xa42e42, size: .68, opacity: .66, vy: 2.9, life: 30, owner: p })
      this.lastBodyCue = p.tick
    }
    if (p.insightFlashUntil === p.tick + 22) this.flash(p.pos, 1.26, 1.43, 0x76b3f9, p)
    const drink = p.potionFlash.findIndex(until => until === p.tick + 22)
    if (drink !== -1) this.flash(p.pos, 1.39, 1.15, potion[drink], p)
  }
  update(g: Game, inspect: boolean) {
    const bias = effectQuality[this.quality].atlasBias
    this.warnings.update(g, bias, inspect)
    this.floor.count = this.particles.count = 0
    for (const z of g.enemyCombat.zones) {
      const net = z.type === 'net'
      const spread = net ? 1 : .61 + .39 * T.MathUtils.smoothstep(z.duration - z.until + g.tick, 0, 22)
      this.floor.add(z.pos, .043, net ? tile.net : tile.oil, z.radius*2, z.radius*2, 0, 0,
        this.tint.setHex(net ? 0xab9d82 : 0x332523), Math.min(1, (z.until - g.tick) / 11) * (net ? .95 : .88))
      if (spread < .999) this.floor.add(z.pos, .046, tile.oil, z.radius*2*spread, z.radius*2*spread, 0, 0,
        this.tint.setHex(0x261d1b), .61)
    }
    this.combatParticles = 0
    if (this.enabled && this.strength) {
      const a = this.strength
      for (const b of g.bosses) for (const mark of b.marks) {
        const progress = b.markProgress(mark, g.tick)
        if (mark.kind === 'rock') this.floor.add(mark.pos, .036, tile.shadow, mark.area.reach*1.9, mark.area.reach*1.9, 0, 0,
          this.tint.setHex(0x21201d), .36 * progress)
        else {
          const center = offset(mark.pos, mark.yaw, mark.area.reach / 2)
          this.floor.add(center, .047, tile.crack, mark.area.width, mark.area.reach, mark.yaw, 0,
            this.tint.setHex(0xaa5438), .44 + .41 * progress)
        }
      }
      for (const e of g.enemies) {
        if (e.state === 'wind' && e.attack?.zone?.type === 'net' && e.target) {
          const t = Math.max(0, (e.age / e.wind - .45) / .55)
          if (t > 0 && this.particles.count < this.limit) {
            this.pos.x = T.MathUtils.lerp(e.pos.x, e.target.x, t)
            this.pos.z = T.MathUtils.lerp(e.pos.z, e.target.z, t)
            const s = .63 + 3.7 * t
            this.particles.add(this.pos, 1.25*(1-t) + 8*t*(1-t), tile.net, s, s*.65, t*.74, 0,
              this.tint.setHex(0xc1ae8e), .97, 1)
          }
        }
        const aura = e.definition?.traits.find(t => t.kind === 'aura')
        if (!aura || !g.enemyCombat.isPlaying(e)) continue
        const age = (g.tick + 13 * e.id) % aura.beat / aura.beat
        const size = aura.radius * (1.2 + .8 * age)
        this.floor.add(e.pos, .051, tile.dustRing, size, size, 0, 0, this.tint.setHex(0xb7ab90), .25 * (1-age) * a)
      }
      for (const k of this.stains) {
        const t = k.age / k.life, scale = 1 + k.growth * t
        this.floor.add(k.pos, .041, k.tile, k.size * scale, k.length * scale, k.yaw, 0, this.tint.setHex(k.tint),
          k.opacity * a * (1 - T.MathUtils.smoothstep(t, .23, 1)))
      }
      for (let i = 0; i < this.mist.length && this.particles.count < this.limit; i++) {
        const k = this.mist[i]
        if (k.age < 0) continue
        const t = k.age / k.life, s = k.size * (1 + k.growth * t)
        const fade = (1 - T.MathUtils.smoothstep(t, k.tile === tile.smoke ? .16 : .31, 1)) *
          (k.tile === tile.smoke ? Math.min(1, .25 + t * 7) : 1)
        const frame = k.tile === tile.flame ? k.age*.55 + k.turn*5 : t
        this.particles.add(k, k.y, k.tile, s, s * k.aspect, k.turn + t*.38, frame,
          this.tint.setHex(k.tint).multiplyScalar(k.mode === 1 || k.mode === 2 ? 1.42 : 1),
          k.opacity * a * fade, k.mode, k.vx, k.vy, k.vz)
      }
      this.combatParticles = this.particles.count
    }
  }
  hammerWarning(tip: T.Vector3, age: number, wind: number) {
    if (!this.strength || this.particles.count >= this.limit) return
    const gain = this.strength * T.MathUtils.smoothstep(age / Math.max(1, wind), .34, 1)
    if (!gain) return
    this.particles.add(tip, tip.y, tile.glow, .64, .55, 0, 0, this.tint.setHex(0xff963b), .18*gain, 1)
    for (let i = 0; i < 5 && this.particles.count < this.limit; i++) {
      const t = (age + i*3) % 15 / 15
      const yaw = (Math.floor((age+i*3)/15)*5 + i)*2.39996
      const vx = Math.sin(yaw), vz = Math.cos(yaw)
      this.pos.x = tip.x + vx*(.27+t*.43)
      this.pos.z = tip.z + vz*(.27+t*.43)
      this.particles.add(this.pos, tip.y + t*(.58-.37*t), tile.spark, .12+t*.14, .025, yaw, t,
        this.tint.setHex(0xffae59).multiplyScalar(1.7), (1-t)*gain, 2, vx, .65-t, vz)
    }
    this.combatParticles = this.particles.count
  }
  sharedDust(pos: Vec, y: number, size: number, turn: number, age: number, tint: number, opacity: number) {
    if (!this.enabled || !this.strength || this.particles.count >= this.limit) return
    this.particles.add(pos, y, tile.smoke, size, size * .87, turn, age, this.tint.setHex(tint), opacity * this.strength)
  }
  sharedChip(pos: Vec, y: number, size: number, turn: number, tint: number, strip: boolean) {
    if (!this.enabled || !this.strength || this.particles.count >= this.limit) return
    this.particles.add(pos, y, tile.chip, size * (strip ? 2.6 : 1.2), size, turn, 0, this.tint.setHex(tint), this.strength)
  }
  upload() {
    const bias = effectQuality[this.quality].atlasBias
    this.particles.upload(bias)
    this.floor.upload(bias)
  }
}
