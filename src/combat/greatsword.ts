import type { Attack, Move } from '../data/moves'
import { tuning } from '../data/tuning'
import type { Player } from './player'

/** The shoulder uses the dodge input and the dashSmash contact shape. The character stays upright. */
export const drive = { duration: 24, contact: 3, activeEnd: 15, perfectEnd: 8, link: 11, distance: 4.15, cost: 16 }
const blade = (wind:number,active:number,recovery:number,link:number,power:number,reach:number,angle:number,
               distance:number,poise:number,cost=0):Move=>({
  wind,active,recovery,link,power,shape:angle===360?'circle':'sector',reach,angle,distance,poise,
  cost,width:0,interval:0,drain:0,
})

/** Action costs are in stamina points. Contact windows are in animation ticks. */
export const greatswordMoves: Partial<Record<Attack,Move>> = {
  light1: blade(9,6,15,13,.86,3.12,138,1.55,6),
  light2: blade(10,6,15,14,.95,3.24,155,1.42,8),
  light3: blade(12,6,17,15,1.15,3.45,197,1.72,10),
  light4: blade(14,7,20,18,1.64,3.68,242,1.86,16),
  dashSmash: blade(3,12,9,11,.83,1.68,132,0,26),
  heavy1: blade(13,7,21,18,2.38,3.65,202,1.52,31,20),
  heavy2: blade(16,7,24,21,3.46,4.18,278,1.82,52,12),
  spinFinish: blade(16,9,26,23,4.95,4.46,360,1.95,65,24),
}
export function bladeTiming(action:Attack) {
  return greatswordMoves[action] ?? tuning.moves[action]
}

/** HP committed to an action can be reclaimed for four seconds. Each swing pays back only once. */
export class BladeGuard {
  reserve = 0
  reserveUntil = 0
  chargedUntil = 0
  guardUntil = 0
  flashUntil = 0
  recoveredUntil = 0
  recovered = 0
  blocked = 0
  perfect = false
  linked = false
  empowered = false

  update(p:Player) {
    if(p.tick>=this.reserveUntil)this.reserve=0
    else this.reserve=Math.min(this.reserve, Math.max(0,p.maxHp-p.hp))
  }
  paid = 0
  paidUntil = 0

  // One missing point costs 0.125% max HP. A partial bar is used in full
  // before converting the shortfall. Never impose the lancer's exhaustion lock.
  spend(p:Player,points:number) {
    const cost=points*p.staminaFactor
    const stamina=Math.min(cost,p.stamina)
    p.stamina-=stamina
    p.lastSpend=p.tick
    if(cost-stamina>1e-8)this.commitHealth(p,p.maxHp*(cost-stamina)/800)
  }
  commitHealth(p:Player,cost:number) {
    const paid=Math.max(0,Math.min(p.hp-1,cost))
    if(!paid)return
    p.hp-=paid
    this.paid=paid
    this.paidUntil=p.tick+28
    this.bank(p,paid)
  }
  private bank(p:Player,n:number) {
    this.reserve=Math.min(p.maxHp*.22,this.reserve+n)
    this.reserveUntil=p.tick+240
  }
  guard(p:Player,raw:number,god:boolean) {
    const perfect = p.age<=drive.perfectEnd
    const damage = raw*(1-p.attributes.reduction)
    const absorbed = damage*(perfect?1:.76)
    if(!god) p.hp=Math.max(0,p.hp-(damage-absorbed))
    if(this.guardUntil<=p.tick) {
      this.blocked=0
      this.perfect=perfect
      this.guardUntil=p.tick+drive.duration
      p.impactClock.hold(perfect?4:2,2,p.tick)
      p.hooks.sound?.(perfect?'parry':'guard')
    }
    this.blocked+=absorbed
    this.bank(p,Math.min(p.maxHp*.038,absorbed*.52))
    this.flashUntil=p.tick+24
    this.chargedUntil=p.tick+84
  }
  refund(p:Player,amount:number) {
    const recovered=Math.max(0,Math.min(this.reserve,amount,p.maxHp-p.hp))
    if(!recovered||p.hp<=0)return
    this.reserve-=recovered
    p.hp+=recovered
    this.recovered=recovered
    this.recoveredUntil=p.tick+22
  }
  connect(p:Player,a:Attack) {
    if(a==='dashSmash')return
    const fraction=a==='heavy2'||a==='spinFinish'?.055*(1+p.bonus('reclaim')):a==='heavy1'?.028:.016
    this.refund(p,p.maxHp*fraction*(this.empowered?1.6:1))
  }
}
