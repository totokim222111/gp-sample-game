import * as T from 'three'
import type { Boss } from '../entities/boss/boss'
import { fitRegalia } from './regalia'
import { ArmoredBoss } from './boss-motion'
import type { BossId } from '../data/bosses'
import type { Stage } from './stage'
import { StalkerSkin, BehemothSkin, breathPose } from './boss-models'
import { angleDelta } from '../core/math'
import { Lancer, solid } from './model'
import { tuning } from '../data/tuning'
import type { CombatFx } from './combat-fx'
import { addCriticalRim } from './critical-rim'
import { HitPose } from './hit-pose'
class BreakerSkin {
  model = new Lancer(true)
  root = this.model.root
  get torso() { return this.model.trunk }
  private pillar = solid(new T.CylinderGeometry(0.4, 0.45, 1.8, 7), 0x949587)
  constructor() {
    this.model.arms[0].add(this.pillar)
    this.pillar.position.set(0, -0.3, 0.22)
  }
  pose(b: Boss) {
    const m = this.model
    this.pillar.visible = b.mode === 'pillar' && b.state === 'wind' && b.age < b.wind * 0.67
    m.root.scale.setScalar(tuning.boss.height / 1.97)
    m.pose({
      action: b.poise.groggy ? 'flinch' : b.state === 'chase' ? 'walk' : 'idle',
      age: b.age,
      stride: b.age,
      fury: false,
    })
    const wind =
      b.state === 'wind' ? Math.min(1, b.age / Math.max(1, b.wind)) : b.state === 'active' ? 1 : 0
    const release = b.state === 'active' ? Math.min(1, (b.age + 1) / 4) : 0
    if (b.mode === 'slam' || (b.mode === 'triple' && b.combo === 2)) {
      m.trunk.rotation.x = -0.48 * wind + 1.18 * release
      m.arms[1].rotation.x = -0.5 - 1.85 * wind + 2.55 * release
    } else if (b.mode === 'charge') {
      m.trunk.rotation.x = 0.65 * wind
      m.hips.position.y -= 0.16 * wind
    } else m.trunk.rotation.y = -1.46 * wind + 3.05 * release
    if (b.mode === 'pillar' && b.state === 'wind') {
      m.arms[0].rotation.x = -0.6 - 2.3 * Math.sin(Math.PI * wind)
      m.trunk.rotation.x = 0.65 * Math.cos(Math.PI * wind)
    }
    m.trunk.rotation.x += 0.18 * breathPose(b)
    if (b.roar) {
      m.trunk.rotation.x = -0.38
      m.arms.forEach((a, i) => (a.rotation.z = (i ? 1 : -1) * 1.65))
    }
    if (b.poise.groggy) {
      m.hips.position.y = 0.54
      m.trunk.rotation.x = 0.75
      m.head.rotation.x = 0.42
    } else m.head.rotation.x = 0
  }
}

const skins = { breaker: BreakerSkin, stalker: StalkerSkin, behemoth: BehemothSkin }
interface Skin {
  root: T.Group
  torso: T.Group
  pose(b: Boss, alpha: number): void
}
export class BossSkin {
  private armor?: ArmoredBoss
  private pins:ReturnType<typeof fitRegalia>=[]
  private gray?: {skin:Skin;materials:T.MeshStandardMaterial[];rim:{value:number};recoil:HitPose}
  private actor?:Boss
  private deathAt?:number
  private readonly hammer = new T.Vector3()
  constructor(private stage:Stage,readonly type:BossId){}
  async load(classic=false){
    try {
      this.armor=await ArmoredBoss.load(this.type,classic)
      this.armor.dress(this.stage.regalia)
      this.pins=fitRegalia(this.armor.root,this.type)
      this.stage.scene.add(this.armor.root)
      this.stage.trackShadowCaster(this.armor.root)
      this.stage.warmScene([this.armor.root])
    } catch(error){
      console.warn('보스 모델 로딩 실패',this.type,error)
      this.mannequin()
    }
  }
  landmark(name:string){return this.armor?.landmark(name)}
  get status(){return this.armor?'armored':'mannequin'}
  get clip(){return this.armor?.clip}
  get sampledTick(){return this.armor?.sampledTick}
  reset(){
    this.actor=undefined;this.deathAt=undefined
    if(this.armor)this.armor.root.visible=false
    if(this.gray)this.gray.skin.root.visible=false
  }
  fallen(actor:Boss,tick:number){
    if(this.actor===actor && this.deathAt!==undefined)return
    this.actor=actor;this.deathAt=tick
  }
  update(live:Boss|undefined,alpha:number,tick:number,ascension:number,fx?:CombatFx){
    if(live){this.actor=live;this.deathAt=undefined}
    const elapsed=this.deathAt===undefined?undefined:tick-this.deathAt
    const death=elapsed!==undefined && elapsed>=0?elapsed:undefined
    const b=live??(elapsed!==undefined && elapsed<=(this.armor?48:-1)?this.actor:undefined)
    if(!b){this.reset();return}
    const skin=this.armor??this.mannequin()
    if(this.gray)this.gray.skin.root.visible=skin===this.gray.skin
    skin.root.visible=true
    skin.root.position.set(T.MathUtils.lerp(b.prev.x,b.pos.x,alpha),b.height+b.elevation,T.MathUtils.lerp(b.prev.z,b.pos.z,alpha))
    skin.root.rotation.y=this.armor && b.type==='behemoth' && b.state==='active'
      ? b.yaw : b.prevYaw+angleDelta(b.prevYaw,b.yaw)*alpha
    if(this.armor){
      this.armor.pose(b,tick,ascension,death,fx?.criticalRim(b) ?? 0,!!fx)
      this.stage.regalia.wear(this.pins,this.stage.camera,this.stage.tier==='low',b)
      if(fx && live && this.armor.hammerTip && b.state==='wind' && !b.poise.groggy && !b.intro)
        fx.hammerWarning(this.armor.hammerTip.getWorldPosition(this.hammer), b.age, b.wind)
    }
    else if(this.gray){
      const glow=b.mode==='parry' && b.state==='wind'?0x8eaeac:b.flash?0xe9e3d7:0
      for(const m of this.gray.materials)m.emissive.setHex(glow).multiplyScalar(b.flash?tuning.feel.hitGlow*.29:1)
      this.gray.rim.value=b.armorRim(tick)
      this.gray.recoil.reset()
      this.gray.skin.pose(b,alpha)
      this.gray.recoil.apply(b)
    }
  }
  private mannequin(){
    if(!this.gray){
      const skin=new skins[this.type]()
      const materials=new Set<T.MeshStandardMaterial>()
      skin.root.traverse(o=>{if(o instanceof T.Mesh && o.material instanceof T.MeshStandardMaterial)materials.add(o.material)})
      const rim={value:0}
      for(const material of materials) addCriticalRim(material,{value:0},rim)
      this.gray={skin,materials:[...materials],rim,recoil:new HitPose(skin.torso,.43)}
      skin.root.visible=false
      this.stage.scene.add(skin.root);this.stage.trackShadowCaster(skin.root)
      this.stage.warmScene([skin.root])
    }
    return this.gray.skin
  }
}
