import * as T from 'three'
import { Random } from '../core/math'
import type { Player } from '../combat/player'
import { uploadUsed } from './buffers'

type Trace = { x:number; y:number; z:number; yaw:number; start:number; type:'drive'|'guard'|'launch'|'impact'; power:number }
const capacity=5700
const cyan=new T.Color(.18,1.46,2.3),gold=new T.Color(2.6,1.35,.32),white=new T.Color(2.1,2.8,3.2)

/** The crest is attached to the leading shoulder. The marks left by contact stay in world space. */
export class AstralFX {
  private pos = new T.BufferAttribute(new Float32Array(capacity*3),3).setUsage(T.DynamicDrawUsage)
  private tint = new T.BufferAttribute(new Float32Array(capacity*3),3).setUsage(T.DynamicDrawUsage)
  readonly mesh = new T.Mesh(new T.BufferGeometry(),new T.MeshBasicMaterial({
    vertexColors:true, transparent:true, blending:T.AdditiveBlending, depthWrite:false, side:T.DoubleSide,
  }))
  private traces:Trace[]=[]
  private hit=-1
  private parry=0
  private count=0
  private gain=0
  constructor(scene:T.Scene) {
    this.mesh.geometry.setAttribute('position',this.pos).setAttribute('color',this.tint)
    this.mesh.frustumCulled=false
    this.mesh.renderOrder=6
    this.mesh.material.forceSinglePass=true
    this.mesh.visible=false
    scene.add(this.mesh)
  }
  reset() {
    this.traces.length=0
    this.hit=-1
    this.parry=0
    this.mesh.visible=false
  }
  step(p:Player){
    const b=p.blade
    if(!b)return
    if(b.flashUntil>this.parry) {
      this.parry=b.flashUntil
      this.add(p,'guard',.58,1.14,b.perfect?1.13:.8)
    }
    if(!p.swing||this.hit===p.swing.id)return
    const a=p.swing.attack
    if(a==='heavy2'&&p.age<18)return
    this.hit=p.swing.id
    if(a==='dashSmash')this.add(p,'drive',.14,.06,.72)
    if(a==='heavy1')this.add(p,'launch',1.3,.13,b.empowered?1.35:.85)
    if(a==='heavy2'||a==='spinFinish')this.add(p,'impact',a==='heavy2'?1.9:.5,.06,b.empowered?1.32:1)
  }
  private add(p:Player,type:Trace['type'],r:number,y:number,power:number){
    if(this.traces.length>=5)this.traces.shift()
    this.traces.push({type,x:p.pos.x+Math.sin(p.yaw)*r,y,z:p.pos.z+Math.cos(p.yaw)*r,yaw:p.yaw,start:p.tick,power})
  }
  private point(x:number,y:number,z:number,c:T.Color,light:number) {
    this.pos.setXYZ(this.count,x,y,z)
    const f=light*this.gain
    this.tint.setXYZ(this.count++,f*c.r,f*c.g,f*c.b)
  }
  private crest(p:Player) {
    const dx=Math.cos(p.yaw),dz=-Math.sin(p.yaw)
    const intensity=Math.min(1,(p.age+2)*.25,(18-p.age)*.26)
    const x=p.pos.x-dz*.62+dx*.16,z=p.pos.z+dx*.62+dz*.16
    for(let j=0;j<3;j++){
      const radius=j===0?.84:j===1?.63:.98
      const n=j===1?8:40
      const width=j===0?.034:j===1?.053:.012
      const col=j===1?gold:cyan
      for(let i=0;i<n;i++){
        if(j===2&&i%5===0)continue
        const g=(j===0?.91:j===1?.33:.51)*intensity
        for(let k=0;k<6;k++){
          const outside=k===0||k===2||k===3
          const s=i+Number(k===2||k===3||k===5)
          const theta=s*Math.PI*2/n+(j===2?p.age*.033:0)
          const r=(outside?radius:radius-width)*(j===1&&s%2?.76:1)
          const normal=r*r*.3
          this.point(x+dx*Math.cos(theta)*r+dz*normal,1.12+Math.sin(theta)*r,
            z+dz*Math.cos(theta)*r-dx*normal,col,outside?g:0)
        }
      }
    }
    for(let i=0;i<9;i++){
      const a=i*2.63, r=.78+(i%3)*.12, px=x+dx*Math.cos(a)*r,py=1.12+Math.sin(a)*r,pz=z+dz*Math.cos(a)*r
      const end=1.2+(i*5%8)*.2
      this.point(px,py,pz,cyan,intensity)
      this.point(px+dx*.03,py+.025,pz+dz*.03,white,intensity)
      this.point(px+dz*end,py*.94,pz-dx*end,cyan,0)
    }
  }
  private wave(e:Trace,t:number){
    const {x,y,z,yaw}=e
    const vertical=e.type==='guard'
    const slam=e.type==='impact'
    const power=(1-t)**2*e.power
    const dx=vertical?Math.cos(yaw):1,dz=vertical?-Math.sin(yaw):0
    for(let band=0;band<(slam||vertical?3:1);band++){
      const r=(.14+Math.sqrt(t)*(slam?3.8:vertical?1.92:1.6))*(1-.13*band)
      const c=band===1?gold:cyan
      for(let i=0;i<48;i++){
        if(band===1&&i%8===0)continue
        const width=band===0?(vertical?.089:.24):band===1?.035:.023
        for(let k=0;k<6;k++){
          const outer=k===0||k===2||k===3
          const a=(i+Number(k===2||k===3||k===5))*Math.PI/24
          const radius=Math.max(0,r-(outer?0:width))
          const u=radius*Math.cos(a),v=radius*Math.sin(a)
          this.point(x+dx*u,y+(vertical?v:outer?0:band===0?.13:.03),z+dz*u+(vertical?0:v),c,outer?power*(band?2.3:1.6):0)
        }
      }
    }
    const random=new Random(e.start+827)
    for(let i=0;i<(slam?49:vertical?9:25);i++){
      const theta=random.next()*Math.PI*2, vx=Math.sin(theta),vz=Math.cos(theta)
      const radius=(slam?4.2:2.2)*(.32+random.next()*.82)*Math.pow(t,.72)+(vertical?.68:0)
      const height=(vertical?.6:slam?1.05:1.68)*(.21+random.next())*(1-t)*Math.sin(t*Math.PI)
      const px=x+vx*radius,py=y+height,pz=z+vz*radius,span=.12+random.next()*.34
      const c=i%3===0?cyan:gold
      this.point(px,py,pz,c,(vertical?1.05:2.5)*power)
      this.point(px+vz*.035,py+.06,pz-vx*.035,white,power)
      this.point(px-vx*span,Math.max(.03,py-span*(1-t)*1.45),pz-vz*span,c,0)
      if(slam&&i%2===0){
        // Narrow tapered fissures linger after the forward edge of the wave.
        const d=radius*.79
        this.point(x+vx*.14,.086,z+vz*.14,gold,power)
        this.point(x+vx*d-vz*.03,.084,z+vz*d+vx*.03,cyan,power)
        this.point(x+vx*(d+.6),.086,z+vz*(d+.6),cyan,0)
      }
    }
  }
  update(p:Player, strength:number) {
    this.mesh.visible=false
    if(!p.blade||strength<=0)return
    this.count=0
    this.gain=strength
    if(p.state==='roll'&&p.age<18)this.crest(p)
    for(let i=this.traces.length-1;i>=0;i--){
      const t=this.traces[i]
      const life=t.type==='impact'?29:t.type==='guard'?19:14
      const age=Math.max(0,p.tick-t.start)/life
      if(age>=1)this.traces.splice(i,1)
      else if(this.count+1100<=capacity)this.wave(t,age)
    }
    if(!this.count)return
    this.mesh.visible=true
    this.mesh.geometry.setDrawRange(0,this.count)
    uploadUsed(this.pos,this.count)
    uploadUsed(this.tint,this.count)
  }
}
