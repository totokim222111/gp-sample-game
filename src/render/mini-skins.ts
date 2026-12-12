import { fetchAsset } from './asset-fetch'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import type { Enemy } from '../entities/enemy'
import type { MiniCombat } from '../combat/mini-combat'
import { enemies, miniRules } from '../data/enemies'
import { tuning } from '../data/tuning'
import { fitRegalia } from './regalia'
import { TickActions } from './boss-motion'
import type { Stage } from './stage'
import { uploadUsed } from './buffers'
import { addCriticalRim } from './critical-rim'
import { HitPose } from './hit-pose'

const kinds=['armored','mace','houndmaster','tower','gunner','hound','mortar'] as const
type Kind=typeof kinds[number]
const attackClips:Partial<Record<Kind,readonly string[]>>={
  armored:['slam','swing'],mace:['spins','lodge','pull'],houndmaster:['whip','whistle'],
  tower:['shieldWind','shieldSlam','push','thrust'],gunner:['salvo','barrel'],
}
type Timing={ticks:number;wind:number;active:number;rest:number}
type Template={root:T.Object3D;clips:T.AnimationClip[];timing:Record<string,Timing>;pool:FieldActor[];material?:T.MeshStandardMaterial}
const dummy=new T.Object3D(), axis=new T.Vector3(0,1,0)
const facing=new T.Quaternion()

class FieldActor {
  readonly root=new T.Group()
  readonly pins:ReturnType<typeof fitRegalia>
  readonly rig:T.Object3D
  readonly player:TickActions
  readonly shields:(T.Object3D|undefined)[]
  readonly wreck?:T.Object3D
  readonly body?:T.Object3D
  readonly powder?:T.Object3D
  private readonly shards:{mesh:T.Object3D;origin:T.Vector3;rotation:T.Quaternion}[]=[]
  private contact?:T.Object3D
  corpseShield=-1
  private material:T.MeshStandardMaterial
  private signal:T.MeshStandardMaterial
  private readonly critical = { value: 0 }
  private readonly armorRim = { value: 0 }
  private readonly recoil: HitPose
  id=-1
  used=false
  shieldBroken=-Infinity
  hadShield=false
  deadSince=-Infinity
  groggyStart=0
  previousGroggy=0
  lastSeen=0
  motionTime=0

  constructor(readonly kind:Kind,readonly template:Template,atlas:T.MeshStandardMaterial,stage:Stage){
    this.rig=clone(template.root)
    this.recoil = new HitPose(this.rig.getObjectByName('spine'), .29)
    this.root.add(this.rig)
    this.player=new TickActions(this.rig,template.clips)
    this.material=(template.material??atlas).clone()
    this.material.alphaTest=0
    this.material.side=T.DoubleSide
    this.material.shadowSide=T.FrontSide
    if(kind==='hound'&&!template.material)this.material.color.setRGB(.76,.86,1)
    this.signal=this.material.clone()
    // The crowd's instanced contact shadow already follows each small hound.
    const castsShadow=kind!=='hound'
    addCriticalRim(this.material, this.critical, this.armorRim)
    addCriticalRim(this.signal, this.critical, this.armorRim)
    if(kind!=='mortar'&&kind!=='hound')stage.regalia.finishArmor(this.material)
    this.rig.traverse(o=>{
      if(/^contact(?:_\d+)?$/.test(o.name))this.contact=o
      if(!(o instanceof T.Mesh))return
      const replace=(m:T.Material)=>m.name==='Field signal'?this.signal:this.material
      o.material=Array.isArray(o.material)?o.material.map(replace):replace(o.material)
      o.frustumCulled=false
      o.castShadow=castsShadow
      o.receiveShadow=true
    })
    this.shields=[0,1,2].map(i=>this.rig.getObjectByName('tower-shield'+i))
    this.body=this.rig.getObjectByName(kind+'-body')
    this.wreck=this.rig.getObjectByName('mortar-wreck')
    this.wreck?.children.forEach(mesh=>{
      if(mesh.name.startsWith('shard-mortar-'))this.shards.push({mesh,origin:mesh.position.clone(),rotation:mesh.quaternion.clone()})
    })
    this.powder=this.rig.getObjectByName('gunner-powder')
    this.pins=fitRegalia(this.root,kind)
    stage.scene.add(this.root)
    if(castsShadow)stage.trackShadowCaster(this.root)
  }
  bind(id:number,tick:number){
    this.id=id;this.player.reset();this.hadShield=false;this.shieldBroken=-Infinity
    this.corpseShield=-1
    this.deadSince=-Infinity;this.previousGroggy=0;this.groggyStart=0
    this.lastSeen=tick;this.motionTime=0
  }
  sample(name:string,time:number){
    if(!this.player.has(name)){name='idle';time=0}
    this.player.sample(name,T.MathUtils.clamp(time,0,this.template.timing[name].ticks))
  }
  light(flash:boolean,wind:number,rage=false,order=false){
    this.critical.value=0
    this.armorRim.value=0
    this.material.emissive.setHex(flash?0xe9e3d7:0x942713)
    this.material.emissiveIntensity=flash?tuning.feel.hitGlow*.3:rage?.22:0
    this.signal.emissive.setHex(flash?0xe9e3d7:0xff712a)
    this.signal.emissiveIntensity=flash?tuning.feel.hitGlow*.3:
      order?2.35:.02+(rage?.21:0)+wind*tuning.feel.enemyWindGlow*1.35
  }

  live(e:Enemy,tick:number,alpha:number,minis:MiniCombat,critical:number){
    const stopped=e.stop>0 || !e.impactClock.rate
    this.motionTime=e.motionClock
    this.root.position.set(T.MathUtils.lerp(e.prev.x,e.pos.x,alpha),
      e.height+(this.kind==='hound'?minis.leapHeight(e):0),T.MathUtils.lerp(e.prev.z,e.pos.z,alpha))
    this.root.rotation.set(0,e.yaw,0)
    this.root.scale.setScalar(1)
    this.root.visible=this.used=true
    this.lastSeen=tick
    const ordered=this.kind==='hound' && minis.ordered(e)
    const wind=e.state==='wind'?Math.min(1,e.poseAge/Math.max(1,e.wind)):0
    this.light(e.flash>0,wind*wind,e.enrage,ordered)
    if(e.channel && !e.flash)this.signal.emissiveIntensity=.55+e.channel*1.86
    this.critical.value=critical
    this.armorRim.value=e.armorRim(tick)
    if(e.poise.groggy>this.previousGroggy)this.groggyStart=e.poise.groggy
    let name='idle',phase=this.motionTime
    if(e.hp<=0){
      if(this.deadSince<0)this.deadSince=tick
      name='death';phase=tick-this.deadSince
    }else if(this.kind==='mortar'){
      this.body!.visible=true
      this.wreck!.visible=false
      const mark=e.owner && minis.salvos.get(e.owner)?.marks.at(-1)
      const age=mark?tick-(mark.landsAt-enemies.gunner.attacks[0].wind):Infinity
      if(age<this.template.timing.recoil.ticks){
        name='recoil';phase=age
        if(!e.flash)this.signal.emissiveIntensity=.02+Math.max(0,1-age/6)**2*1.5
      }
    }else if(this.kind==='tower' && !e.shieldHp && this.hadShield && tick-this.shieldBroken<this.template.timing.broken.ticks){
      if(this.shieldBroken===-Infinity)this.shieldBroken=tick
      name='broken';phase=tick-this.shieldBroken
    }else if(e.poise.groggy){
      name='groggy';phase=this.template.timing.groggy.ticks*(1-e.poise.groggy/Math.max(1,this.groggyStart))
    }else if(e.height>0){name='flight';phase=this.motionTime%this.template.timing.flight.ticks}
    else if(e.stagger){name='flinch';phase=e.staggerDuration ?
      this.template.timing.flinch.ticks*(1-e.stagger/e.staggerDuration) : e.age}
    else if(this.kind==='hound'){
      if(e.owner && e.owner.hp<=0)name='flee'
      else if(e.state==='active'){name='bite';phase=e.poseAge}
      else if(e.state==='wind' || ordered){name='crouch';phase=ordered?e.owner!.poseAge/e.owner!.wind*this.template.timing.crouch.ticks:e.poseAge}
      else if(e.state==='rest'){name='pant';phase=e.poseAge%this.template.timing.pant.ticks}
      else if(this.moved(e))name='run'
    }else{
      const setup=this.kind==='gunner'?minis.gunnerSetup(e):undefined
      const salvo=this.kind==='gunner'?minis.salvos.get(e):undefined
      if(setup){
        name=setup.panic?'panic':e.state==='rest'?'reinstall':'setup'
        phase=(setup.panic?e.age:setup.progress*this.template.timing[name].ticks)
      }else if(salvo && !salvo.cancelled){
        name='salvo';phase=tick-salvo.start
      }else if(e.cowering && !e.rangedMelee)name='cower'
      else if(this.kind==='tower' && e.state==='active' && e.attackIndex===0)name='charge'
      else if(e.state!=='chase' && e.attack){
        const pullHit=this.kind==='mace' && e.state==='active' && e.attackIndex===0 &&
          e.wind===enemies.mace.attacks[2].wind && e.age<3
        name=e.rangedMelee?'jab':
          pullHit?'pull':
          this.kind==='houndmaster' && e.attackIndex===0 && e.followUp?'rageWhip':attackClips[this.kind]?.[e.attackIndex]??'idle'
        const c=this.template.timing[name]
        phase=e.state==='wind'?wind*c.wind:e.state==='active'?c.wind+e.poseAge:c.wind+c.active+e.poseAge
        if(this.kind==='mace' && name==='spins' && e.followUp && e.state==='active')phase+=e.active+miniRules.mace.sweepGap
      }else if(this.moved(e))name=this.kind==='gunner' && e.retreatDistance>0?'retreat':e.enrage?'run':'walk'
    }
    this.previousGroggy=e.poise.groggy
    if(this.kind==='tower'){
      if(this.hadShield && !e.shieldHp && this.shieldBroken===-Infinity){
        this.shieldBroken=tick
        if(e.hp>0){name='broken';phase=0}
      }
      const hp=e.shieldHp/miniRules.tower.shieldHp
      const index=hp>2/3?0:hp>1/3?1:hp>0 || name==='broken'?2:-1
      this.shields.forEach((shield,i)=>{shield!.visible=index===i})
      this.hadShield ||= hp>0
    }
    if(this.powder)this.powder.visible=name==='barrel' && e.state==='wind'
    this.recoil.reset()
    if(stopped && this.player.name && e.hp>0 && name!=='broken'){
      this.recoil.apply(e)
      return
    }
    if(['walk','run','idle','charge','flee','retreat','cower'].includes(name))phase=this.motionTime%this.template.timing[name].ticks
    this.sample(name,phase)
    this.recoil.apply(e)
  }
  private moved(e:Enemy){return Math.abs(e.pos.x-e.prev.x)+Math.abs(e.pos.z-e.prev.z)>.001}
  contactPosition(){return this.contact?.getWorldPosition(new T.Vector3()).toArray()}

  showWreck(age:number){
    this.body!.visible=false
    this.wreck!.visible=true
    this.light(age<3,0)
    this.sample('idle',0)
    this.shards.forEach(({mesh,origin,rotation},i)=>{
      const angle=i*2.399963, roll=Math.min(1,age/(25+i*3))
      const drift=(1-(1-roll)**2)*(.54+.14*(i%3))
      const lift=Math.max(.12,origin.y+roll*(1.25+.18*i)-2.2*roll*roll)
      mesh.position.set(origin.x+Math.cos(angle)*drift,lift,origin.z+Math.sin(angle)*drift)
      mesh.quaternion.copy(rotation).multiply(facing.setFromAxisAngle(axis,angle*roll))
      mesh.rotateX(roll*(.63+i*.44))
    })
  }
}

export class MiniSkins {
  private templates=new Map<string,Template>()
  private actors=new Map<string,FieldActor>()
  private knownMortars=new Map<number,{x:number;z:number;yaw:number;seen:number;broken?:number}>()
  private readonly barrel:T.InstancedMesh
  private readonly barrelTransform:T.Matrix4
  private tick=0

  static async load(stage:Stage,atlas:T.MeshStandardMaterial,classic:boolean){
    const load=async (name:string)=>{
      return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(await fetchAsset(name+'.glb'),'')
    }
    const upgraded=classic?[]:kinds.map(kind=>load(kind).then(asset=>{
      const template=MiniSkins.template(kind,asset.scene,asset.animations)
      const materialName=kind==='armored'?'Armored plate':'Trellis field kit'
      template.root.traverse(o=>{
        if(o instanceof T.Mesh && o.material instanceof T.MeshStandardMaterial &&
            o.material.name===materialName)template.material=o.material
      })
      if(!template.material)throw Error('Missing material for '+kind)
      return [kind,template] as const
    }).catch(error=>{
      console.warn((kind==='armored'?'철갑병':kind)+' 모델 로딩 실패. 기존 모델로 계속합니다.',error)
      return undefined
    }))
    const templates=new Map((await Promise.all(upgraded)).filter(t=>t!==undefined))
    // The 4 MB pack of old models is only fetched for ?mini=classic or to cover a model that failed to load.
    const asset=templates.size<kinds.length?await load('minis'):undefined
    return new MiniSkins(stage,atlas,asset?.scene,asset?.animations??[],templates)
  }
  private static template(kind:Kind,scene:T.Group,clips:T.AnimationClip[]):Template{
    const root=scene.getObjectByName(kind),timing:Record<string,Timing>|undefined=root?.userData.miniTiming && JSON.parse(root.userData.miniTiming)
    const actions=clips.filter(c=>c.name.startsWith(kind+'/')).map(c=>new T.AnimationClip(c.name.split('/')[1],c.duration,c.tracks))
    if(!root || !timing || Object.keys(timing).some(n=>!actions.some(a=>a.name===n)))throw Error('Incomplete mini model '+kind)
    return {root,clips:actions,timing,pool:[]}
  }
  private constructor(private stage:Stage,private atlas:T.MeshStandardMaterial,scene:T.Group|undefined,clips:T.AnimationClip[],upgraded:Map<Kind,Template>){
    for(const kind of kinds)this.templates.set(kind,upgraded.get(kind)??MiniSkins.template(kind,scene!,clips))
    const template=this.templates.get('gunner')!
    const gunner=template.root
    const model=gunner.getObjectByName('gunner-powder') as T.Mesh
    gunner.updateMatrixWorld(true)
    const origin=gunner.worldToLocal(gunner.getObjectByName('powder')!.getWorldPosition(new T.Vector3()))
    this.barrelTransform=new T.Matrix4().makeTranslation(-origin.x,-origin.y,-origin.z)
      .multiply(gunner.matrixWorld.clone().invert()).multiply(model.matrixWorld)
    this.barrel=new T.InstancedMesh(model.geometry,template.material??atlas,16)
    this.barrel.frustumCulled=false;this.barrel.count=0;this.barrel.visible=false
    this.barrel.matrixAutoUpdate=false
    this.barrel.instanceMatrix.setUsage(T.DynamicDrawUsage)
    stage.scene.add(this.barrel)
    const warm = [this.barrel as T.Object3D]
    for (const kind of kinds) {
      const template = this.templates.get(kind)!
      const actor = new FieldActor(kind, template, atlas, stage)
      actor.root.visible = false
      template.pool.push(actor)
      warm.push(actor.root)
    }
    stage.warmScene(warm)
  }

  begin(tick:number){
    if(tick<this.tick)this.reset()
    this.tick=tick
    for(const actor of this.actors.values())actor.used=false
  }
  reset(){
    for(const [key,actor] of this.actors){actor.root.visible=false;actor.template.pool.push(actor);this.actors.delete(key)}
    this.knownMortars.clear();this.barrel.count=0;this.barrel.visible=false;this.tick=0
  }
  private actor(kind:string,id:number,key:string){
    let actor=this.actors.get(key)
    if(actor)return actor
    const template=this.templates.get(kind)
    if(!template)return
    actor=template.pool.pop()??new FieldActor(kind as Kind,template,this.atlas,this.stage)
    actor.bind(id,this.tick)
    this.actors.set(key,actor)
    return actor
  }
  live(e:Enemy,alpha:number,minis:MiniCombat,critical:number){
    if(!this.templates.has(e.kind))return false
    const actor=this.actor(e.kind,e.id,'live'+e.id)
    if(!actor)return false
    actor.live(e,this.tick,alpha,minis,critical)
    this.stage.regalia.wear(actor.pins,this.stage.camera,this.stage.tier==='low',e)
    if(e.kind==='mortar')this.knownMortars.set(e.id,{x:e.pos.x,z:e.pos.z,yaw:e.yaw,seen:this.tick})
    return true
  }
  corpse(kind:string,id:number,p:T.Vector3Like,q:T.QuaternionLike,yaw:number,age:number,groundAge:number,fade:number){
    const actor=this.actor(kind,id,'corpse'+kind+':'+id)
    if(!actor)return false
    actor.root.visible=actor.used=true
    actor.root.quaternion.copy(q).multiply(facing.setFromAxisAngle(axis,yaw))
    actor.root.position.set(p.x,p.y,p.z)
    if(groundAge<0){
      dummy.position.set(0,kind==='hound'?-.56:-.91,0).applyQuaternion(actor.root.quaternion)
      actor.root.position.add(dummy.position)
    }else actor.root.position.y=Math.max(.015,p.y-.52)
    actor.root.scale.setScalar(fade)
    if(kind==='tower'){
      const living=this.actors.get('live'+id)
      if(living)actor.corpseShield=living.shields.findIndex(s=>s?.visible)
      actor.shields.forEach((shield,i)=>{if(shield)shield.visible=i===actor.corpseShield})
    }
    if(actor.powder)actor.powder.visible=false
    actor.light(false,0)
    actor.sample(groundAge<0?'flight':'death',groundAge<0?Math.min(age,26):groundAge)
    this.stage.regalia.wear(actor.pins,this.stage.camera,true,undefined,actor.corpseShield===-1)
    return true
  }
  finish(minis:MiniCombat){
    for(const [id,mark] of this.knownMortars){
      if(mark.seen===this.tick)continue
      mark.broken??=this.tick
      const age=this.tick-mark.broken
      if(age>=120){this.knownMortars.delete(id);continue}
      const actor=this.actor('mortar',id,'wreck'+id)!
      actor.root.visible=actor.used=true
      actor.root.position.set(mark.x,-Math.max(0,age-88)*.012,mark.z)
      actor.root.rotation.set(0,mark.yaw,0)
      actor.root.scale.setScalar(1)
      actor.showWreck(age)
    }
    for(const [key,actor] of this.actors){
      if(actor.used)continue
      actor.root.visible=false
      actor.template.pool.push(actor)
      this.actors.delete(key)
    }
    this.barrel.count=Math.min(minis.barrels.length,this.barrel.instanceMatrix.count)
    this.barrel.visible=this.barrel.count>0
    for(let i=0;i<this.barrel.count;i++){
      const b=minis.barrels[i]
      dummy.position.set(b.pos.x,.27,b.pos.z)
      dummy.rotation.set(b.left*3,b.yaw,Math.PI/2,'YXZ')
      dummy.updateMatrix()
      this.barrel.setMatrixAt(i,dummy.matrix.multiply(this.barrelTransform))
    }
    uploadUsed(this.barrel.instanceMatrix,this.barrel.count)
  }
  inspect(){
    return [...this.actors.values()].filter(a=>a.used).map(a=>({
      kind:a.kind,id:a.id,clip:a.player.name,time:a.player.time,shield:a.shields.findIndex(s=>s?.visible),
      wreck:a.wreck?.visible??false,position:a.root.position.toArray(),
      contact:a.contactPosition(),
    }))
  }
}
