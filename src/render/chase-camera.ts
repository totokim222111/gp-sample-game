import { angleDelta, clamp, distance, facing } from '../core/math'
import type { Game } from '../core/game'
import { isAttack, isSmash } from '../data/moves'
import { tuning } from '../data/tuning'
import { viewDistance, type CameraView } from './camera-view'

/** A camera rig in the player's horizontal reference frame. All motion is visual.
 * A dash should open the view before the player reaches the enemy, and never change aim. */
export class ChaseCamera {
  private ready = false
  private time = 0
  private length = 0
  private run = 0
  private strike = 0
  private slip = 0
  private charge = 0
  private crowd = 0
  private pressure = 0
  private high = 0
  private tip = 0
  private side = 0
  private impulse = 0
  private contact = -1
  private polarity = 1
  private obstruction = Infinity
  private spring = 0
  private shift = 0
  private spin = 0
  private lens = 0
  private height = 0
  private phase = 0
  private motion = 1
  private freeze = false
  private threat = 0
  private angle = 0
  get range() { return this.length }
  get lean() { return this.spin }
  get offset() { return this.shift }
  get lift() { return this.height }
  get fov() { return this.lens }
  get speed() { return this.run }
  get pitchOffset() { return this.angle }
  get follow() { return 19 + this.charge * 20 + this.slip * 9 }
  reset() {
    this.ready = false
    this.obstruction = Infinity
    this.time = this.charge = this.slip = this.run = this.strike = this.pressure = this.high = 0
    this.spring = this.tip = this.side = this.impulse = this.phase = this.threat = this.angle = 0
    this.crowd=0
    this.contact = -1
  }
  /** Tick input is sampled once per presentation, even on a low-refresh display. */
  sample(g: Game, dt:number, view:CameraView, aspect:number, motion:number, touch=false) {
    const p=g.player, a=p.state
    this.freeze = g.phase!=='play'
    dt = this.freeze ? 0 : clamp(dt,0,.08)
    this.motion=motion
    const follow=(v:number,t:number,lambda:number)=> this.ready ? t+(v-t)*Math.exp(-lambda*dt) : t
    this.time+=dt
    const d=distance(p.prev,p.pos)
    const moving=a==='walk'||a==='dash'
    const attack=isAttack(a)
    const hard=attack && (isSmash(a)||a==='slam')
    const rush=p.furyRushing||a==='dashSmash'
    const final=a==='heavy4'||a==='spinFinish'||a==='heavy2'
    const step=moving ? Math.min(d*60/8,1.15) : 0
    this.phase+=dt*step*23
    this.run=follow(this.run,step,step>0?6:9)
    this.charge=follow(this.charge,rush?1:0,rush?24:9)
    this.slip=follow(this.slip,a==='roll'?1:0,13)
    this.strike=follow(this.strike,final?1:attack?.35:0,7)
    this.tip=follow(this.tip,hard && p.age<p.timing(a).wind ? 1 : 0,12)
    const swing=p.swing
    if(swing?.connected && swing.id!==this.contact) {
      this.contact=swing.id
      const power=p.blade && a==='roll'?.92:hard||a==='fury' ? (a==='heavy4'?.44:1) : .24
      this.impulse=Math.min(1.35,Math.max(this.impulse,power*(swing.critical?1.27:1)))
      this.polarity=a==='light2'||a==='heavy3'||a==='light4'||(p.blade&&a==='heavy2')?-1:1
    }
    this.impulse*=Math.exp(-dt*15)
    let nearby=0
    for(const e of g.enemies) {
      if(e.hp<=0||e.fleeing)continue
      const dx=e.pos.x-p.pos.x, dz=e.pos.z-p.pos.z, d2=dx*dx+dz*dz
      if(d2<24)nearby+=d2<6?1:.45
      if(nearby>=10)break
    }
    const surrounding=clamp((nearby-3)/7,0,1)
    this.crowd=follow(this.crowd,surrounding,surrounding>this.crowd?5:2.4)
    const aim=g.focused??g.boss
    let pressure=0, high=0
    if(aim && aim.hp>0) {
      const gap=distance(p.pos,aim.pos)
      const alignment=Math.cos(angleDelta(g.cameraYaw,facing(p.pos,aim.pos)))
      const facingThreat=clamp((alignment-.1)/.62,0,1)
      pressure=clamp((11-gap)/7,0,1)*facingThreat
      const big=g.bosses.find(b=>b===aim)
      high=big?clamp((big.stats.height-1.85)*.26,0,1)*pressure:0
    }
    this.pressure=follow(this.pressure,pressure,6)
    this.high=follow(this.high,high,7)
    this.threat=follow(this.threat,g.focused?1:0,8)
    this.side=follow(this.side,moving?Math.sin(angleDelta(g.cameraYaw,p.yaw))*step:0,9)
    const compact=view==='near', wide=view==='far'
    const pulse=(this.charge*8.2+this.run*4.8+this.slip*5.8-this.tip*1.9)*motion
    const base=tuning.camera.fov-(wide?1:compact?5:8)
    this.lens=follow(this.lens,base+pulse+this.crowd*4+this.pressure*2.6+this.strike*2,16)
    this.spring=follow(this.spring,this.impulse,36)
    this.length=follow(this.length,viewDistance[view]+this.crowd*(wide?.55:1.78)+this.strike*.52+this.pressure*.75+this.high*1.08+
      (.28*this.slip+.28*this.charge-.13*this.run-.14*this.tip)*motion,10)
    this.shift=follow(this.shift,(wide?.27:compact?.48:.63)*clamp(aspect/1.58,.38,1)*
      (1-this.crowd*.52-this.strike*.39-this.charge*.32+this.threat*.23)-this.side*.28*motion,8)
    const stepLift=.014*Math.sin(this.phase)*this.run
    this.height=(touch ? 1.04 : 1.19)+this.high*.4+this.pressure*.09+(.05*this.run-.14*this.slip+stepLift)*motion
    this.spin=motion*(this.side*.009+this.polarity*this.spring*.016)
    this.angle=follow(this.angle,(wide?6:touch?-1.5:-3.8)+this.crowd*(wide?13.5:16.9)+this.pressure*3.2-this.high*5.2+this.strike*3.8-
      this.run*1.65*motion+this.slip*1.9*motion,9)
    this.ready=true
  }
  get kick() { return this.motion*this.spring }
  /** Enter a collision immediately, exit smoothly. Never ease through a solid column. */
  clearance(wanted:number, dt:number) {
    if(this.obstruction>wanted)this.obstruction=wanted
    else this.obstruction+= (wanted-this.obstruction)*(1-Math.exp(-11*dt))
    return this.obstruction
  }
}
