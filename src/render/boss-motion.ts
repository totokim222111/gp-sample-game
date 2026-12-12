import { fetchAsset } from './asset-fetch'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import type { BossId } from '../data/bosses'
import type { Boss } from '../entities/boss/boss'
import { behemoth } from '../data/bosses'
import { tuning } from '../data/tuning'
import type { Regalia } from './regalia'
import { addCriticalRim } from './critical-rim'
import { HitPose } from './hit-pose'

type Phases = {ticks:number;wind:number;active:number;rest:number}
export class TickActions {
  readonly mixer:T.AnimationMixer
  private actions=new Map<string,T.AnimationAction>()
  name=''
  time=-1
  constructor(root:T.Object3D,clips:T.AnimationClip[]){
    this.mixer=new T.AnimationMixer(root)
    for(const clip of clips){
      const action=this.mixer.clipAction(clip)
      action.setLoop(T.LoopOnce,1);action.clampWhenFinished=true;action.paused=true
      this.actions.set(clip.name,action)
    }
  }
  has(name:string){return this.actions.has(name)}
  reset(){this.mixer.stopAllAction();this.name='';this.time=-1}
  sample(name:string,time:number,refresh=false){
    if(!refresh && name===this.name && time===this.time)return false
    if(name!==this.name){
      this.actions.get(this.name)?.stop()
      const action=this.actions.get(name)!
      action.reset().play();action.paused=true
    }
    this.actions.get(name)!.time=time/60
    this.mixer.update(0)
    this.name=name;this.time=time
    return true
  }
}

export class ArmoredBoss {
  private player:TickActions
  private phaseAccent:T.AnimationAction
  private materials=new Set<T.MeshStandardMaterial>()
  private signal:T.MeshStandardMaterial
  readonly hammerTip?: T.Object3D
  private readonly critical = { value: 0 }
  private readonly armorRim = { value: 0 }
  private readonly recoil: HitPose
  private timing:Record<string,Phases>
  private actor?:Boss
  private phaseAt=-Infinity
  private previousPhase=false
  private chargeGroggy=false
  private groggyLength=0
  private lastGroggy=0
  private bank=0
  private hem=0
  private hemVelocity=0
  private coat:{bone:T.Bone;base:T.Quaternion}[]=[]
  private wallSlide=false
  private vapor?:T.Points<T.BufferGeometry,T.ShaderMaterial>
  private lastTick=-1
  readonly root=new T.Group()
  landmark(name:string){
    const joint=this.root.getObjectByName(name)
    return joint?.getWorldPosition(new T.Vector3())
  }
  get clip(){return this.player.name}
  dress(regalia:Regalia){
    for(const material of this.materials)if(material!==this.signal)regalia.finishArmor(material)
  }
  get sampledTick(){return this.player.time}

  static async load(id:BossId,classic=false){
    const asset=classic?id+'-classic':id
    const gltf=await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(await fetchAsset(asset+'.glb'),'')
    return new ArmoredBoss(gltf.scene,gltf.animations)
  }
  private constructor(scene:T.Group,clips:T.AnimationClip[]){
    let timing:Record<string,Phases>|undefined,signal:T.MeshStandardMaterial|undefined
    this.root.add(scene)
    this.player=new TickActions(scene,clips)
    const beast = !!scene.getObjectByName('muzzle')
    this.recoil = new HitPose(scene.getObjectByName(beast ? 'pelvis' : 'spine'), beast ? .29 : .43)
    scene.traverse(o=>{
      if(o instanceof T.Bone && /^coat\d$/.test(o.name))this.coat.push({bone:o,base:o.quaternion.clone()})
      if(o.userData.bossTiming)timing=JSON.parse(o.userData.bossTiming)
      if(o instanceof T.Mesh && o.material instanceof T.MeshStandardMaterial){
        this.materials.add(o.material)
        if(o.material.name==='Signal')signal=o.material
        o.castShadow=o.receiveShadow=true;o.frustumCulled=false
      }
    })
    if(!signal||!timing)throw Error('Incomplete boss material or animation data')
    this.timing=timing;this.signal=signal
    this.hammerTip=scene.getObjectByName('pillar') ? scene.getObjectByName('tipr') : undefined
    for (const material of this.materials) addCriticalRim(material, this.critical, this.armorRim)
    for(const n of Object.keys(timing))if(!this.player.has(n))throw Error('Missing boss animation '+n)
    const accent=clips.find(c=>c.name==='phase')!.clone()
    accent.name='Phase head lift'
    accent.tracks=accent.tracks.filter(t=>/^(neck|head|jaw)\.quaternion$/.test(t.name))
    T.AnimationUtils.makeClipAdditive(accent,0,accent,60)
    this.phaseAccent=this.player.mixer.clipAction(accent)
    this.phaseAccent.setLoop(T.LoopOnce,1);this.phaseAccent.paused=true
    const muzzle=scene.getObjectByName('muzzle')
    if(muzzle){
      const seeds=Array.from({length:24},(_,i)=>[(i%2?1:-1)*.22,(i>>1)/12,Math.sin(i*14.7)]).flat()
      const geo=new T.BufferGeometry()
      geo.setAttribute('position',new T.Float32BufferAttribute(seeds,3))
      const mat=new T.ShaderMaterial({
        uniforms:{clock:{value:0},density:{value:0}},
        transparent:true,depthWrite:false,
        vertexShader:`uniform float clock;varying float fade;
          void main(){
            float t=fract(clock/53.+position.y);
            vec3 p=vec3(position.x*(1.+t*.65)+position.z*.052*t,.04+t*.58,.13*t*t-.085*t);
            vec4 eye=modelViewMatrix*vec4(p,1.);
            gl_Position=projectionMatrix*eye;
            gl_PointSize=clamp((22.+t*92.)/max(.3,-eye.z),2.,48.);
            fade=sin(3.14159*t)*(1.-t)*smoothstep(-.55,.75,cos(6.283*(clock/65.-t*.52)));
          }`,
        fragmentShader:`uniform float density;varying float fade;
          void main(){
            float r=length(gl_PointCoord-.5)*2.;
            gl_FragColor=vec4(.61,.64,.63,(1.-smoothstep(.16,1.,r))*fade*density);
          }`,
      })
      this.vapor=new T.Points(geo,mat);this.vapor.frustumCulled=false;muzzle.add(this.vapor)
    }
    this.root.visible=false
  }

  pose(b:Boss,tick:number,ascension:number,death:number|undefined,critical:number,textured:boolean){
    this.recoil.reset()
    if(this.actor!==b){
      this.actor=b;this.player.reset();this.lastTick=-1
      this.phaseAt=-Infinity;this.previousPhase=false;this.lastGroggy=0;this.bank=0;this.hem=this.hemVelocity=0
    }
    const advance=this.lastTick!==tick
    const stopped=!!b.stop || !b.impactClock.rate
    this.lastTick=tick
    if(b.second&&!this.previousPhase)this.phaseAt=b.motionClock
    this.previousPhase=b.second
    if(b.poise.groggy>this.lastGroggy){
      this.groggyLength=b.poise.groggy
      this.chargeGroggy=(b.mode==='rush'||b.mode==='charge') && b.state==='rest' && b.age===0 && b.poise.groggy!==b.stats.groggy
    }
    this.lastGroggy=b.poise.groggy
    let name:string=b.mode,time=0
    if(death!==undefined){name='death';time=death}
    else if(b.intro){name='intro';time=this.timing.intro.ticks-b.intro}
    else if(b.poise.groggy){
      name=this.chargeGroggy?'crash':'groggy'
      time=this.timing[name].ticks*(1-b.poise.groggy/Math.max(1,this.groggyLength))
    } else if(b.stagger && b.staggerDuration) {
      name='breath';time=this.timing.breath.ticks*(1-b.stagger/b.staggerDuration)
    } else if(b.channel) {
      name='phase'
      time=this.timing.phase.ticks*Math.min(.96,b.channel)
    } else if(b.roar || (b.second && b.state==='chase' && (b.motionClock-this.phaseAt)*b.tempo<this.timing.phase.ticks)){
      name='phase';time=b.roar?this.timing.phase.ticks-b.roar:(b.motionClock-this.phaseAt)*b.tempo
    } else if(b.breath){
      name='breath';time=this.timing.breath.ticks*b.age/b.breath
    } else if(b.mode==='rush' && b.state==='rest' && (this.wallSlide ||
      (Math.hypot(b.pos.x,b.pos.z)>39 && Math.hypot(b.pos.x-b.prev.x,b.pos.z-b.prev.z)>.001))){
      name=b.rest===behemoth.rush.wallLink?'slideLink':b.second?'slideSecond':'slide'
      time=this.timing[name].ticks*b.age/Math.max(1,b.rest);this.wallSlide=true
    } else if(b.state==='chase'){
      const movement=Math.hypot(b.pos.x-b.prev.x,b.pos.z-b.prev.z)
      name=movement<.0001?'idle':'walk'
      time=b.age%this.timing[name].ticks
    } else {
      if(this.timing[name+'0'])name+=b.combo
      if(name==='rush')name+=(b.second?'Second':'')+(ascension>=10?'Turn':'')
      const c=this.timing[name]
      if(!c)throw Error('Unknown boss pose '+name)
      time=b.state==='wind'?c.wind*Math.max(0,b.age)/Math.max(1,b.wind):
        b.state==='active'?c.wind+c.active*b.age/Math.max(1,b.active):c.wind+c.active+c.rest*b.age/Math.max(1,b.rest)
    }
    if(b.mode!=='rush'||b.state!=='rest')this.wallSlide=false
    if(stopped && this.player.name && death===undefined){name=this.player.name;time=this.player.time}
    time=T.MathUtils.clamp(time,0,this.timing[name].ticks)
    const accentTime=(b.motionClock-this.phaseAt)*b.tempo
    const accentActive=name!=='phase' && b.second && accentTime>=0 && accentTime<24 && death===undefined && !b.poise.groggy
    if(!stopped){
      this.phaseAccent.enabled=accentActive
      if(accentActive){
        this.phaseAccent.play();this.phaseAccent.paused=true
        this.phaseAccent.time=this.timing.phase.ticks*accentTime/(24*60)
        this.phaseAccent.weight=.75
      }
    }
    if(this.player.sample(name,time,advance&&accentActive&&!stopped)){
      for(const {bone,base} of this.coat)base.copy(bone.quaternion)
    }
    // The crest and eye sockets retain a muted phase-two glow between wind-ups.
    const phaseGlow=Math.max(0,1-accentTime/24)
    const parry=b.state==='wind' && b.mode==='parry'
    this.critical.value=critical
    this.armorRim.value=b.armorRim(tick)
    for(const m of this.materials){
      m.emissive.setHex(b.flash?0xe9e3d7:parry?0x8eaeac:0x9c3821)
      m.emissiveIntensity=b.flash?tuning.feel.hitGlow*.29:parry ? .64 : phaseGlow*.55
    }
    if(!b.flash){
      const wind=b.state==='wind'&&!b.poise.groggy&&!b.intro
      this.signal.emissive.setHex(parry?0xcbece7:0xff712a)
      const progress = T.MathUtils.clamp(b.age/Math.max(1,b.wind),0,1)
      const restrained = textured && b.type==='breaker'
      this.signal.emissiveIntensity=wind
        ? restrained ? .035+.096*progress*progress : .16+1.85*progress*progress
        : b.second ? .17 : .035
    }
    // Match the sign of the actual steering impulse, including a leftward turn.
    if(advance&&!stopped){
      const delta=T.MathUtils.euclideanModulo(b.yaw-b.prevYaw+Math.PI,2*Math.PI)-Math.PI
      const rate=b.impactClock.speedAt(tick)
      this.bank=b.mode==='rush' && b.state==='active'?this.bank*Math.pow(.82,rate)+T.MathUtils.clamp(delta,-.9,.9)*.35:0
      if(b.type==='stalker'){
        this.hemVelocity=(this.hemVelocity-this.hem*.075*rate+T.MathUtils.clamp(delta,-.68,.68)*.26)*Math.pow(.86,rate)
        this.hem=T.MathUtils.clamp(this.hem+this.hemVelocity*rate,-.77,.77)
      }
    }
    if(b.type==='stalker')this.coat.forEach(({bone,base},i)=>{
      bone.quaternion.copy(base)
      bone.rotateY(this.hem*(.53+i*.055))
      bone.rotateX(-Math.abs(this.hem)*.33)
    })
    this.root.children[0].rotation.z=this.bank
    if (death===undefined) this.recoil.apply(b)
    if(this.vapor){
      const v=this.vapor.material.uniforms
      v.clock.value=b.motionClock
      v.density.value=b.poise.groggy || b.mode==='bellow' ? .19 : .095
      this.vapor.visible=death===undefined
    }
  }
}
