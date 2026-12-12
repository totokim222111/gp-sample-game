import { distance,facing,offset,type Vec } from '../core/math'
import type { Game } from '../core/game'
import { type Area,overlaps } from './geometry'
import { Boss,circle,lane } from '../entities/boss/boss'
import type { Enemy } from '../entities/enemy'
import { contactDistance } from '../entities/projectiles'
import { bossTempo } from '../data/bosses'
import { surge,type Realm } from '../data/realms'
import { slide } from '../world/obstacles'

export type Omen = {
  realm:Realm; pos:Vec; yaw:number; area:Area; start:number; due:number
}
type Effect = Omen & { born:number }
const ring=(reach:number,width:number):Area=>({shape:'ring',reach,width,angle:360})

/** A single interruptible cast across the field, even in a two-boss encounter.
 * The shapes stored here drive damage, enemy friendly fire, HUD and decal geometry. */
export class RegionCombat {
  owner?:Enemy
  marks:Omen[]=[]
  after:Effect[]=[]
  private watching?:Enemy
  private next=0
  private pressure=0
  private impactAt=-100
  private turn=0
  private since=0
  private until=0
  interruptedAt=-1000
  constructor(private g:Game){}
  get hint(){
    const m=this.marks[0]
    if(!m)return ''
    return m.area.shape==='ring'?'화환 · 안쪽으로':surge[m.realm].warning+' · '+surge[m.realm].escape
  }
  get progress(){
    return Math.max(0,Math.min(1,(this.g.tick-this.since)/Math.max(1,this.until-this.since)))
  }
  progressOf(m:Omen){return (this.g.tick-m.start)/Math.max(1,m.due-m.start)}
  private get limit(){return this.owner instanceof Boss?52:32}
  get stability(){return 1-this.pressure/this.limit}
  hit(actor:Enemy,poise:number){
    if(this.owner!==actor)return
    this.pressure+=poise
    if(this.pressure>=this.limit || actor.stagger || actor.poise.groggy)this.interrupt(true)
  }
  interrupt(reward=false){
    if(!this.owner)return
    const actor=this.owner
    if(reward && actor.hp>0){
      this.g.player.restoreBreath(12)
      if(!actor.poise.groggy && actor.stagger<22)actor.staggerAttack(22)
      this.interruptedAt=this.g.tick
      this.g.events.push({kind:'sound',name:'shieldBreak'},{kind:'shake',amount:.045})
    }
    actor.channel=0
    this.owner=undefined
    this.marks.length=0
    this.pressure=0
  }
  private eligible(e:Enemy){
    const g=this.g
    if(e.hp<=0 || e.height>0 || e.stop || e.stagger || e.poise.groggy || e.fleeing ||
      e.state==='wind'||e.state==='active'|| distance(e.pos,g.player.pos)>25)return false
    if(e instanceof Boss)return !e.intro && !e.roar && !e.waves.length && !e.marks.length &&
      (e.state==='chase'|| e.breath>0)
    return e.definition?.role==='mini' && !(e.kind==='gunner' &&
      (g.minis.gunnerSetup(e) || g.minis.salvos.has(e) || e.rangedRecovery || e.retreatDistance))
  }
  cast(e:Enemy){
    const g=this.g,id=g.stage.id
    if(this.owner || (id!==2 && id!==3 && id!==4) || !this.eligible(e))return false
    const boss=e instanceof Boss
    const kind=boss?e.type:e.kind
    const player=g.player.pos, yaw=facing(e.pos,player)
    const heavy=kind==='breaker'||kind==='armored'||kind==='tower'
    const cuts=kind==='stalker'||kind==='houndmaster'||kind==='mace'
    const advanced=boss && (e.second || g.ascension>=5)
    const ticks=(n:number)=>Math.ceil(n/(boss?bossTempo(g.ascension):1))
    const wind=ticks(boss?83:76)
    const add=(pos:Vec,area:Area,delay=0,angle=yaw)=>{
      this.marks.push({realm:id,pos:{...pos},area,yaw:angle,start:g.tick,due:g.tick+wind+ticks(delay)})
    }
    const lateral=yaw+Math.PI/2
    if(id===2){
      // A column intercepting the centreline stops the jet before the player.
      const jet=(from:Vec,a:number,width:number,delay=0)=>{
        let length=distance(from,player)+6
        const end=offset(from,a,length)
        for(const o of g.standing)
          length=Math.min(length,contactDistance(from,end,o.pos,o.radius+.12))
        if(length>.15)add(from,lane(length,width),delay,a)
      }
      if(cuts){
        for(const dir of [-1,1]){
          const heading=yaw+dir*.68
          jet(offset(player,heading,-7),heading,1.72,dir===1?29:0)
        }
      }else{
        jet(e.pos,yaw,heavy?3.45:2.35)
        if(boss||!heavy)for(const dir of [-1,1])
          jet(offset(e.pos,lateral,dir*4.5),yaw,2.25,heavy?35:0)
        if(advanced&&!heavy)jet(offset(player,lateral,-8),lateral,2.5,44)
      }
    }else if(id===3){
      add(player,circle(heavy?2.52:1.94))
      if(heavy){
        for(const dir of [-1,1])add(offset(player,yaw,3.74*dir),circle(1.8),23)
      }else{
        for(const dir of [-1,1])add(offset(player,lateral,3.6*dir),circle(1.62),cuts?(dir===1?45:22):0)
      }
      if(advanced) add(player,circle(2.8),65)
    }else if(heavy){
      add(player,circle(2.45))
      if(boss)add(player,ring(6.9,3.4),48)
      if(advanced)add(player,circle(2.8),94)
    }else if(cuts){
      for(const dir of [-1,0,1])add(offset(player,lateral,3.2*dir),circle(2.05),dir===0?0:34)
    }else{
      const radius=distance(e.pos,player)
      if(radius>=4.2 && radius<10)add(e.pos,ring(radius+1.65,3.55))
      else add(player,circle(2.9))
      if(boss)add(player,circle(advanced?3.85:3.1),49)
    }
    if(!this.marks.length){this.next=g.tick+45;return false}
    this.marks.sort((a,b)=>a.due-b.due)
    this.owner=e
    this.watching=e
    this.since=g.tick
    this.until=this.marks.at(-1)!.due
    this.next=this.until+ticks(boss?(advanced?244:319):381)
    this.impactAt=-100
    this.pressure=0
    e.channel=.001
    e.yaw=yaw
    g.events.push({kind:'sound',name:id===2?'blades':id===3?'perfect':'fuse'})
    return true
  }
  private erupt(m:Omen,owner:Enemy){
    const g=this.g,p=g.player, boss=owner instanceof Boss
    const {area,pos,yaw,realm}=m
    const touch=(a:Vec,r:number)=>overlaps(pos,yaw,area,a,r)
    if(g.tick-this.impactAt>17 && touch(p.pos,.32)){
      this.impactAt=g.tick
      const hit=p.hurt((boss?99:56)*(boss?owner.damageFactor:g.rules.damage*g.overtimeStrength),boss?'medium':'weak',g.god)
      if(hit && !p.absorbing){
        if(realm===2){p.pos=offset(p.pos,yaw,boss?1.95:1.45);slide(p.pos,.34,g.standing)}
        if(realm===3)p.moveSlowUntil=Math.max(p.moveSlowUntil,p.tick+83)
      }
    }
    for(const actor of g.enemies){
      if(actor.hp<=0||!actor.countsForGate||!touch(actor.pos,actor.radius))continue
      g.enemyCombat.friendlyDamage(actor,(boss?183:117)*g.rules.hp*g.overtimeStrength)
    }
    this.after.push({...m,born:g.tick})
  }
  step(){
    const g=this.g
    if(g.stage.id===1)return
    while(this.after.length && g.tick-this.after[0].born>=45)this.after.shift()
    const e=this.owner
    if(!e){
      const next=g.bosses[this.turn%Math.max(1,g.bosses.length)] ?? g.progress.mini
      if(!next){this.watching=undefined;return}
      if(next!==this.watching){
        this.watching=next
        this.next=g.tick+(next instanceof Boss?next.ticks(next.intro+91):136)
      }
      if(g.tick>=this.next)this.cast(next)
      return
    }
    if(e.hp<=0 || !(e instanceof Boss?g.bosses.includes(e):g.enemies.includes(e)) ||
      (!(e instanceof Boss) && !!g.boss) || (e.kind==='gunner' && !!g.minis.gunnerSetup(e))){
      this.interrupt()
      return
    }
    if(e.poise.groggy || e.stagger){this.interrupt(true);return}
    const delay=1-e.impactClock.speedAt(g.tick)
    if(delay){
      for(const m of this.marks){m.start+=delay;m.due+=delay}
      this.since+=delay
      this.until+=delay
      this.next+=delay
    }
    e.channel=Math.max(.001,this.progress)
    if(this.marks[0]?.due>g.tick)return
    const realm=this.marks[0].realm
    while(this.marks.length && this.marks[0].due<=g.tick)this.erupt(this.marks.shift()!,e)
    g.events.push({kind:'sound',name:realm===4?'explode':realm===3?'shieldBreak':'chargeStep'})
    if(!this.marks.length){
      if(e instanceof Boss)this.turn++
      this.interrupt()
    }
  }
  threatens(){
    return this.marks.some(m=>m.due-this.g.tick<=7 && overlaps(m.pos,m.yaw,m.area,this.g.player.pos,.32))
  }
}
