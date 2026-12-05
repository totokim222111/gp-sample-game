import type { Enemy } from '../entities/enemy'
import { tuning } from '../data/tuning'

export type ArmyClip = {row:number; ticks:number; samples:number; phases?:[number,number,number]; rigidRow?:number;stride?:number}
export type ArmyModel = {scale:[number,number]; tools:Partial<Record<string,[number,number,number]>>; clips:Record<string,ArmyClip>; triangles:[number,number]}
export type ArmyManifest = {width:number; rows:number; grips:[number,number,number][]; bones:string[]; models:Record<string,ArmyModel>}

export function clipRow(clip:ArmyClip, tick:number) {
  return clip.row + Math.max(0,Math.min(1,tick/clip.ticks))*clip.samples
}

/** State owned by the renderer, advanced once per simulation tick even during catch-up. */
export class ArmyMotion {
  name='idle'
  time=0
  row=0
  previous=0
  shieldRow=-1
  drumRow=-1
  dropX=0
  dropZ=0
  dropYaw=0
  private distance=0
  private clock=0
  private rageAt=-Infinity
  private landAt=-Infinity
  private airborne=false
  private lastStagger=0
  private staggerLength=0
  private blockedAt=-Infinity
  private brokenAt=-Infinity
  private rage=false
  private formed=false
  private scatteredAt=-Infinity
  private stopped=false
  private lastTick=-1
  constructor(readonly model:ArmyModel, readonly seed:number) {
    this.row=this.previous=model.clips.idle.row
    this.distance=(seed*.618034%1)*1.1
  }
  advance(e:Enemy,tick:number) {
    if(tick===this.lastTick) return
    this.lastTick=tick
    this.previous=this.row
    if(e.kind==='shield' && e.flash && !e.stagger && e.guardUntil<=tick && this.clock-this.blockedAt>12)
      this.blockedAt=this.clock
    const stopped=this.stopped||e.stop>0
    this.stopped=e.stop>0
    if(stopped) return
    this.clock += e.impactClock.speedAt(tick)
    if(e.kind==='drummer') {
      const beat=this.model.clips.drum
      this.drumRow=clipRow(beat,(this.clock+e.id)%beat.ticks)
    }
    if(this.formed && e.formation===undefined)this.scatteredAt=this.clock
    this.formed=e.formation!==undefined
    if(e.enrage&&!this.rage) this.rageAt=this.clock
    this.rage=e.enrage
    const air=e.height>.001||e.vy>0
    if(!air&&this.airborne) this.landAt=this.clock
    this.airborne=air
    if(e.stagger>this.lastStagger) this.staggerLength=e.stagger
    this.lastStagger=e.stagger
    const clips=this.model.clips
    const broken=e.guardUntil>tick && !!clips.broken
    if(broken && this.shieldRow<0) {
      this.brokenAt=this.clock;this.dropX=e.pos.x;this.dropZ=e.pos.z;this.dropYaw=e.yaw
    }
    this.shieldRow=broken?clipRow(clips.broken,this.clock-this.brokenAt):-1
    const dx=e.pos.x-e.prev.x,dz=e.pos.z-e.prev.z
    const dist=Math.hypot(dx,dz)/this.model.scale[0]
    this.distance+=dist
    let name='idle', time=this.clock+this.seed*13
    if(air) {
      name='flight';time=Math.min(clips.flight.ticks,Math.max(0,(tuning.feel.lift-e.vy)/tuning.feel.gravity))
    } else if(this.clock-this.landAt<clips.land.ticks) {
      name='land';time=this.clock-this.landAt
    } else if(e.hp<=0) {
      name=this.seed%2?'deathA':'deathB';time=this.name===name?this.time+1:0
    } else if(e.kind==='charger' && e.stagger>0 && this.staggerLength>tuning.feel.furyStagger) {
      name='stun';time=clips.stun.ticks-e.stagger
    } else if(broken && this.clock-this.brokenAt<18) {
      name='broken';time=this.clock-this.brokenAt
    } else if(e.stagger>0) {
      name=Math.abs(e.vx)+Math.abs(e.vz)>.08?'push':'flinch'
      time=clips[name].ticks*(1-e.stagger/Math.max(1,this.staggerLength))
    } else if(this.clock-this.blockedAt<12) {
      name='block';time=this.clock-this.blockedAt
    } else if(e.state==='wind'||e.state==='active'||(e.state==='rest' && !e.rangedRecovery && clips.attack)) {
      name=e.rangedMelee?'jab':e.kind==='berserker' && e.followUp?(e.enrage?'rageSecond':'second'):
        e.kind==='berserker'&&e.enrage?'rageAttack':'attack'
      const phase=clips[name]?.phases
      if(phase) {
        time=e.state==='wind'?e.poseAge*phase[0]/Math.max(1,e.wind):
          e.state==='active'?phase[0]+e.poseAge*phase[1]/Math.max(1,e.active):phase[0]+phase[1]+e.poseAge
        if(e.kind==='charger' && e.state==='active' && e.age>0 && e.attack?.charge) {
          const traveled=e.attack.area.reach-e.chargeLeft
          time=phase[0]+6.8*((traveled/(1.54*this.model.scale[0]))%1)
        }
      } else name='idle'
    } else if(e.rangedRecovery>0) {
      name='recover';time=clips.recover.ticks-e.rangedRecovery
    } else if(e.cowering && clips.cower) name='cower'
    else if(e.kind==='berserker' && this.clock-this.rageAt<clips.roar.ticks) {
      name='roar';time=this.clock-this.rageAt
    } else if(e.kind==='drummer' && e.auraUntil>tick) {
      name='silenced';time=clips.silenced.ticks-(e.auraUntil-tick)
    } else if(dist>.002 || e.formation!==undefined) {
      const retreat=(e.retreatDistance>0 || dx*Math.sin(e.yaw)+dz*Math.cos(e.yaw)<-.004) && clips.retreat
      name=retreat?'retreat':e.formation!==undefined?'formation':this.clock-this.scatteredAt<24?'scatter':
        e.kind==='powder'&&dist>.05?'scramble':e.enrage?'rageRun':dist>.05?'run':'walk'
      time=this.distance/clips[name].stride!*clips[name].ticks
    } else if(e.kind==='drummer') {name='drum';time=tick+e.id}
    const clip=clips[name]
    if(!clip) throw Error('Missing army clip '+name)
    const loops=name==='idle'||name==='drum'||name==='cower'||clip.stride!==undefined
    time=loops?time%clip.ticks:Math.max(0,Math.min(clip.ticks,time))
    this.row=clipRow(clip,time)
    if(name!==this.name || (loops && time<this.time) || (e.state==='active' && e.age===0)) this.previous=this.row
    this.name=name;this.time=time
  }
}

