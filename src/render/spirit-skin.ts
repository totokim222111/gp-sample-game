import * as T from 'three'
import { Manes } from './manes'
import { campaignModel,disposeBranch,type CampaignModel } from './campaign-model'
import { spirits,flightTicks,type Spirit } from '../data/apparitions'
import type { Enemy } from '../entities/enemy'

const frame=new T.Object3D(), shade=new T.Color()
/** Both levels of detail use the same centre and flight path. The collision
 * shadow stays at floor level while the spirit banks, dives or springs up. */
export class SpiritSkin {
  requested=0
  private generation=0
  private model?:CampaignModel
  private pivot=new T.Matrix4()
  ready=0
  drawn=0
  private manes:Manes
  constructor(private scene:T.Scene){this.manes=new Manes(scene)}
  async select(id:number){
    this.requested=id
    const generation=++this.generation
    if(this.model)disposeBranch(this.model.root)
    this.ready=0
    this.model=undefined
    try {
      const m=await campaignModel('wisp',id,64)
      if(this.generation!==generation){disposeBranch(m.root);return}
      const tint=spirits[id as Spirit].tint
      for(const batch of [m.near,m.far]){
        const material=batch.material
        material.envMapIntensity=id===1?1.52:.88
        material.metalness=id===1?.46:id===4?.24:.08
        material.roughness=id===1?.31:.55
        material.emissiveMap=material.map
        material.emissive.setHex(tint)
        material.emissiveIntensity=[.84,.49,.21,1.4][id-1]
        material.color.multiplyScalar([1.63,2.18,1.02,2.25][id-1])
        batch.setColorAt(0,shade.setRGB(1,1,1))
        batch.instanceColor!.setUsage(T.DynamicDrawUsage)
      }
      this.model=m
      this.pivot.makeTranslation(-m.center.x,-m.center.y,-m.center.z)
      this.ready=id
      this.scene.add(m.root)
    }catch(error){if(this.generation===generation)this.requested=0;console.warn('정령 모델을 불러오지 못했습니다.',error)}
  }
  begin(){this.model?.reset();this.manes.reset();this.drawn=0}
  actor(e:Enemy,alpha:number,camera:T.Camera,reduced:boolean,critical:number){
    const m=this.model,id=e.spirit
    if(!id || !m || id!==this.ready)return false
    const age=e.motionClock+e.id*117
    const wind=e.state==='wind'?Math.min(1,e.poseAge/e.wind):0
    const rush=e.state==='active'
    const leap=id===3&&wind?Math.sin(Math.PI*Math.max(0,1-(e.wind-e.poseAge)/flightTicks)):0
    const beat=Math.sin(age*.082)
    const y=[1.28,.96,1.04,1.15][id-1]+beat*.105+leap*1.9+.12*wind
    frame.position.set(T.MathUtils.lerp(e.prev.x,e.pos.x,alpha),e.height+y,T.MathUtils.lerp(e.prev.z,e.pos.z,alpha))
    const near=camera.position.distanceToSquared(frame.position)<(reduced?13:23)**2
    const b=near?m.near:m.far
    if(b.count>=b.instanceMatrix.count)return false
    const shiver=wind*wind*Math.sin(age*1.87)
    frame.rotation.set((rush?.19:wind*-.24)+Math.cos(age*.081)*.087+(e.stagger?.43:0),
      e.yaw+.13*Math.sin(age*.061)*(wind||rush?.21:1),
      id===4?age*.016:Math.sin(age*.091)*.174+shiver*.062,'YXZ')
    const k=([1.48,1.75,1.57,1.34][id-1]+.18*wind)/Math.max(m.size.y,m.size.x,m.size.z*.83)
    frame.scale.setScalar(k)
    frame.updateMatrix()
    b.setMatrixAt(b.count,frame.matrix.multiply(this.pivot))
    const glint=(e.flash?2.9:0)+critical*.7
    shade.setRGB(1+wind*1.95+glint,1+wind*.26+glint,1+glint)
    b.setColorAt(b.count++,shade)
    if(near)this.manes.add(e,frame.position,wind)
    this.drawn++
    return true
  }
  upload(){this.model?.upload();this.manes.upload()}
}
