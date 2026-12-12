import type { Game } from '../core/game'
import { distance, facing, offset } from '../core/math'
import { Enemy } from '../entities/enemy'
import { contactDistance } from '../entities/projectiles'
import { slide, walkable } from '../world/obstacles'
import { spirits, flightTicks, type Spirit } from '../data/apparitions'
import { overlaps } from './geometry'

/** Replace individual foot soldiers, leaving troop budgets, formation slots and
 * the director's random stream intact. Neither elites nor summoned actors change. */
export class SpiritCombat {
  private ordinary = 0
  treasure?: Enemy
  leaveAt = 0
  caught = false
  constructor(private g:Game){}

  private bind(e:Enemy,id:Spirit){
    e.spirit=id
    const {stats}=spirits[id].def
    e.radius=stats.radius
    e.hp=e.maxHp=stats.hp*this.g.rules.hp*this.g.overtimeStrength
  }

  enlist(e:Enemy, front:number){
    const id=this.g.stage.id
    if(id!==2 && id!==3 && id!==4)return
    if(e.kind!=='grunt'||e.elite||e.fragment||e.bossSummon)return
    if(front ? front===4 : ++this.ordinary%8===0)this.bind(e,id)
  }

  prize(){
    const g=this.g
    if(g.stage.id!==1 || g.cleared || this.treasure?.hp)return
    const walls=g.standing
    for(const gap of [6.6,5,3.5])for(const side of [-.27,.27,0,.55,-.55,1.2,-1.2,2,-2,Math.PI]){
      const pos=offset(g.player.pos,g.cameraYaw+side,gap)
      if(!walkable(pos,.55,walls)||walls.some(o=>Number.isFinite(contactDistance(g.player.pos,pos,o.pos,o.radius+.36))))continue
      const e=this.treasure=new Enemy(g.nextId++,'grunt',pos)
      this.bind(e,1)
      e.yaw=facing(pos,g.player.pos)
      this.leaveAt=g.tick+720
      this.caught=false
      g.enemies.push(e)
      g.events.push({kind:'sound',name:'loot'})
      return
    }
  }

  expire(){
    const e=this.treasure,g=this.g
    if(!e || !e.hp || (g.tick<this.leaveAt && !g.boss && g.progress.phase!=='cleanup'))return
    e.hp=0
    g.events.push({kind:'spirit',id:1,pos:{...e.pos},radius:.62})
  }

  private flee(e:Enemy,a:number,d:number){
    const g=this.g
    // An initial landing and short rests let either fighter close the gap.
    const age=720+g.tick-this.leaveAt
    if(age<56 || age%158>123){e.yaw=a;return}
    const tangent=Math.sin(age*.044)*.79
    const angle=d>10?a+1:d<4.8?a+Math.PI+tangent:a+1.08+tangent*.54
    e.yaw=Math.hypot(e.pos.x,e.pos.z)>37 ? facing(e.pos,{x:0,z:0}) : angle
    g.walkEnemy(e,e.yaw,spirits[1].def.stats.speed)
  }

  step(e:Enemy,a:number,d:number,slot:boolean,walls:Game['columns']){
    const g=this.g,p=g.player,id=e.spirit!
    if(id===1){this.flee(e,a,d);return}
    const attack=e.attack!
    if(e.state==='chase'){
      e.yaw=a
      if(!e.cool && slot && d<=attack.reach! && g.tick>=e.attackNotBefore && (d<3.1 || !g.visible || g.visible(e.pos))){
        e.wind=attack.wind
        e.active=attack.active
        e.set('wind')
        if(id===3){
          e.target={...p.pos}
          let limit=d
          for(const wall of walls)limit=Math.min(limit,contactDistance(e.pos,p.pos,wall.pos,wall.radius+e.radius))
          if(limit<d)e.target=offset(e.pos,a,limit)
          slide(e.target,e.radius,walls)
        }
        if(id===4)g.events.push({kind:'sound',name:'fuse'})
      }else if(d>1.65)g.walkEnemy(e,a,e.definition!.stats.speed)
      else if(e.cool>33)g.walkEnemy(e,a+Math.PI,e.definition!.stats.speed*.61)
      g.separate(e)
      return
    }
    if(e.state==='rest'){
      if(e.age>=20)e.set('chase')
      return
    }
    if(e.state==='active'){
      if(attack.charge){
        const first=!e.dealt
        g.enemyCombat.charge(e,attack,walls)
        if(first && e.dealt && !p.absorbing){
          p.pos=offset(p.pos,e.yaw,attack.push!)
          slide(p.pos,.34,walls)
        }
      }else{ e.set('rest'); e.cool=attack.cool }
      return
    }
    if(attack.charge && e.age<e.wind-attack.charge.lock)e.yaw=a
    const left=e.wind-e.age
    if(e.target && left<flightTicks){
      const t=1/Math.max(1,left+1)
      e.pos.x+=(e.target.x-e.pos.x)*t
      e.pos.z+=(e.target.z-e.pos.z)*t
    }
    if(left>0)return
    e.set('active')
    if(attack.charge){
      e.chargeLeft=attack.area.reach
      e.chargeHits.clear()
      g.events.push({kind:'sound',name:'chargeStep'})
      return
    }
    const radius=attack.area.reach
    g.events.push({kind:'spirit',id,pos:{...e.pos},radius},{kind:'sound',name:id===3?'chargeStep':'explode'})
    if(overlaps(e.pos,0,attack.area,p.pos,.32)){
      const hit=p.hurt(attack.damage*g.rules.damage*g.overtimeStrength,attack.grade,g.god)
      if(hit && id===3 && !p.absorbing)p.moveSlowUntil=Math.max(p.moveSlowUntil,p.tick+81)
    }
    if(id===4){
      for(const other of g.grid.near(e.pos,radius+.65)){
        if(other===e || other.hp<=0 || other.impactTarget!=='normal' || other.kind==='mortar')continue
        if(distance(other.pos,e.pos)>radius+other.radius)continue
        g.enemyCombat.friendlyDamage(other,164*g.rules.hp)
      }
    }
  }
}
