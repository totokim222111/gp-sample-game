import * as T from 'three'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { moves, continuous, isAttack } from '../data/moves'
import { tuning } from '../data/tuning'
import type { Pose, SpearSkin } from './model'
import { addCriticalRim } from './critical-rim'
import { GemMotion } from './gem-motion'
import { bladeTiming, drive } from '../combat/greatsword'
import { fetchAsset } from './asset-fetch'

const loops = new Set(['idle','walk','dash','exhaust','carry','carryIdle'])
const framesPerSecond = 60
export type Outfit = 'jacket' | 'light' | 'gem'
export type HeroOverride = 'classic' | 'lancer'
type Channel = { bone: T.Bone; property: 'quaternion'|'position'|'scale'; sampler: T.Interpolant }
type Clip = { ticks: number; channels: Channel[]; animated: Channel[] }
export const requiredLancerClips = [...Object.keys(moves),...loops,'roll','recover','flinch','down','getUp','airborne','death',
  'lift','drink','blood','awaken','heavy2_2','heavy2_3']
type RigMap = {
  hands: [string, string]
  lower: string[]
  blood: string[]
  awaken: string[]
  fabric: { bone: string; weight: number }[]
}
type BoneMask = (name: string) => boolean
export function normalizeHeroRotationKeys(values: Float32Array | number[]) {
  // Meshopt's decoded rotation components are quantized independently.
  const q=new T.Quaternion()
  for(let i=0;i<values.length;i+=4) q.fromArray(values,i).normalize().toArray(values,i)
}
const lowerBody = /^(thigh|shin|foot|toe|tasset_)/
const bloodBody = /^(chest|clavicle_l|upperarm_l|forearm_l|hand_l|pauldron_l|neck|head|head_shell)$/
const awakenBody = /^(clavicle_l|upperarm_l|forearm_l|hand_l|pauldron_l|neck|head|head_shell)$/
function boneMask(names:string[]|undefined, fallback:RegExp):BoneMask {
  if (!names) return name=>fallback.test(name)
  const bones = new Set(names)
  return name=>bones.has(name)
}

export class LancerSkin implements SpearSkin {
  readonly root: T.Group
  readonly tips: [T.Object3D,T.Object3D]
  private authored = moves
  private clips = new Map<string,Clip>()
  private bones: { bone:T.Bone; bindPosition:T.Vector3; bindRotation:T.Quaternion; bindScale:T.Vector3; rotation:T.Quaternion; position:T.Vector3 }[] = []
  private fabric: {bone:T.Object3D; weight:number}[] = []
  private lowerMask: BoneMask
  private bloodMask: BoneMask
  private awakenMask: BoneMask
  private materials = new Set<T.MeshStandardMaterial>()
  // Hit flash lights the silhouette edge only; a flat emissive washed the dark armour into one colour in shade.
  private hurtRim = { value: 0 }
  private gem?: GemMotion
  private face?: T.Mesh
  private head?: T.Object3D
  private blade?: T.MeshStandardMaterial
  private fire?: T.Points
  texturedFire = false
  private hands: T.Object3D[]
  private aura: { bone: T.Object3D; point: T.Vector3 }[]
  private handPosition=new T.Vector3()
  private flask?: T.Object3D
  private yaw = 0
  private spring = 0
  private drag = 0
  private lastTick = -1
  private change = -100
  private blend = 0
  activeClip = ''
  /** Clip sampled on the legs under another action (walking while drinking), for the review tools. */
  lowerClip = ''
  sampledTick = 0
  private mixQ = new T.Quaternion()
  private mixP = new T.Vector3()
  private lastPose?: Pose

  static async load(renderer:T.WebGLRenderer, outfit:Outfit, override?:HeroOverride) {
    const asset = override ? 'hero-'+override : outfit === 'gem' ? 'hero-gem' : outfit === 'light' ? 'hero-light' : 'hero'
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    const ktx = !override ? new KTX2Loader()
      .setTranscoderPath(import.meta.env.BASE_URL+'assets/').detectSupport(renderer).setWorkerLimit(2) : undefined
    if (ktx) loader.setKTX2Loader(ktx)
    try {
      return new LancerSkin(await loader.parseAsync(await fetchAsset(asset+'.glb',{gzip:override!=='classic'}),''))
    } finally {
      if (ktx?.transcoderPending) ktx.dispose()
    }
  }
  constructor(private gltf:GLTF, ghost?:T.MeshStandardMaterial) {
    this.root = ghost ? clone(gltf.scene) as T.Group : gltf.scene
    let surface: { bone: string; point: [number, number, number] }[] | undefined
    let rig: RigMap | undefined
    this.root.traverse(o=>{
      if(o.userData.moveTiming) this.authored=JSON.parse(o.userData.moveTiming)
      if(o.userData.auraSurface) surface=JSON.parse(o.userData.auraSurface)
      if(o.userData.heroRig) rig=o.userData.heroRig
      if(o.name==='J_Bip_C_Head')this.head=o
      if(o instanceof T.Bone) {
        this.bones.push({bone:o,bindPosition:o.position.clone(),bindRotation:o.quaternion.clone(),bindScale:o.scale.clone(),rotation:o.quaternion.clone(),position:o.position.clone()})
        if (/^(scarf|braid)\d$/.test(o.name)) this.fabric.push({bone:o,weight:o.name.endsWith('0')?.47:.14})
      }
      if (!(o instanceof T.Mesh)) return
      if (o.morphTargetDictionary?.blink!==undefined) this.face=o
      o.castShadow=!ghost
      o.receiveShadow=!ghost
      o.frustumCulled=false
      if(ghost) o.material=ghost
      else if(o.material instanceof T.MeshStandardMaterial) {
        if(!this.materials.has(o.material)) {addCriticalRim(o.material, this.hurtRim);addHeroLift(o.material)}
        this.materials.add(o.material)
        if(o.material.name==='Flyaway silver') o.material.alphaToCoverage=true
        if(o.material.name==='Honed edges') this.blade=o.material
      }
    })
    if (this.root.getObjectByName('Astral')) this.gem=new GemMotion(this.root)
    this.lowerMask=boneMask(rig?.lower,lowerBody)
    this.bloodMask=boneMask(rig?.blood,bloodBody)
    this.awakenMask=boneMask(rig?.awaken,awakenBody)
    if(rig) for(const {bone:name,weight} of rig.fabric) {
      const bone=this.root.getObjectByName(name)
      if(bone) this.fabric.push({bone,weight})
    }
    this.tips=['tipFront','tipBack'].map(name=>{
      const bone=this.root.getObjectByName(name)
      if(!bone) throw Error('Missing spear landmark '+name)
      return bone
    }) as typeof this.tips
    for(const clip of gltf.animations) {
      const channels:Channel[]=[]
      const animated:Channel[]=[]
      for(const track of clip.tracks) {
        const {nodeName,propertyName}=T.PropertyBinding.parseTrackName(track.name)
        const bone=this.root.getObjectByName(nodeName)
        if(!(bone instanceof T.Bone) || (propertyName!=='position' && propertyName!=='quaternion' && propertyName!=='scale')) continue
        if(rig && propertyName==='quaternion' && !ghost) normalizeHeroRotationKeys(track.values)
        const channel:Channel={bone,property:propertyName,sampler:track.InterpolantFactoryMethodLinear()}
        channels.push(channel)
        const bind=bone[propertyName].toArray()
        // Full poses already reset these transforms. Masked overlays still sample them.
        if (track.values.some((value,i)=>Math.abs(value-bind[i%bind.length])>1e-7)) animated.push(channel)
      }
      this.clips.set(clip.name,{ticks:Math.round(clip.duration*framesPerSecond),channels,animated})
    }
    for(const name of requiredLancerClips) if(!this.clips.get(name)?.channels.length) throw Error('Missing lancer action '+name)
    this.hands=(rig?.hands ?? ['fingers1_l','fingers1_r']).map(name=>{
      const bone=this.root.getObjectByName(name)
      if(!bone) throw Error('Missing carry anchor '+name)
      return bone
    })
    this.aura=(surface ?? ['clavicle_l','clavicle_r','pelvis','forearm_l','forearm_r'].map(bone=>({bone,point:[0,0,0]})))
      .map(({bone,point})=>({bone:this.root.getObjectByName(bone) ?? this.root,point:new T.Vector3().fromArray(point)}))
    this.flask=this.root.getObjectByName('Flask')
    if(this.flask) this.flask.visible=false
    if(!ghost) {
      const buffer=new T.BufferGeometry()
      buffer.setAttribute('position',new T.BufferAttribute(new Float32Array(24*3),3))
      this.fire=new T.Points(buffer,new T.ShaderMaterial({
        transparent:true,depthWrite:false,
        vertexShader:`varying float phase;
          void main(){
            phase=position.y*9.+position.x*17.;
            vec4 p=modelViewMatrix*vec4(position,1.);
            gl_Position=projectionMatrix*p;
            gl_PointSize=clamp((105.+30.*sin(phase))/-p.z,3.,52.);
          }`,
        fragmentShader:`varying float phase;
          void main(){
            float h=1.-gl_PointCoord.y;
            float x=gl_PointCoord.x-.5+.11*h*sin(phase+5.*h);
            float width=.38*pow(max(.001,1.-h),.68)*smoothstep(0.,.19,h);
            float core=1.-smoothstep(.24,.94,abs(x)/max(width,.001));
            vec3 fire=mix(vec3(.047,.009,.018),vec3(.88,.062,.019),core*(1.-h));
            gl_FragColor=vec4(fire,core*.82*(1.-h*h));
          }`,
      }))
      this.fire.visible=false;this.fire.frustumCulled=false;this.root.add(this.fire)
      this.root.add(contactShadow())
    }
  }
  ghost(material:T.MeshStandardMaterial) { return new LancerSkin(this.gltf,material) }
  copyPoseFrom(previous:LancerSkin) {
    this.root.position.copy(previous.root.position)
    // Copy the Euler angles, not the quaternion: a turn past 90° read back from a quaternion comes out as
    // (180°, 180°-y, 180°), and callers that only write rotation.y would then leave the model facing backwards.
    this.root.rotation.copy(previous.root.rotation)
    this.root.scale.copy(previous.root.scale)
    this.root.visible=previous.root.visible
    if (!!this.gem!==!!previous.gem) {
      this.pose({action:'idle',age:0,stride:0,clock:0,fury:false})
      return
    }
    this.activeClip=previous.activeClip
    this.sampledTick=previous.sampledTick
    this.lastTick=previous.lastTick
    this.change=previous.change
    this.blend=previous.blend
    this.yaw=previous.yaw
    this.spring=previous.spring
    this.drag=previous.drag
    this.texturedFire=previous.texturedFire
    const previousBones=new Map(previous.bones.map(state=>[state.bone.name,state]))
    for (const state of this.bones) {
      const old=previousBones.get(state.bone.name)
      if (!old) continue
      state.bone.position.copy(old.bone.position)
      state.bone.quaternion.copy(old.bone.quaternion)
      state.bone.scale.copy(old.bone.scale)
      state.position.copy(old.position)
      state.rotation.copy(old.rotation)
    }
    this.lastPose=previous.lastPose
    if (this.lastPose) this.present(this.lastPose,this.lastPose.clock??this.lastPose.age)
  }
  sampleAura(target:T.Vector3,index:number) {
    const {bone,point}=this.aura[index % this.aura.length]
    return bone.localToWorld(target.copy(point))
  }
  carryAnchor(target:T.Vector3) {
    this.hands[0].getWorldPosition(target)
    this.hands[1].getWorldPosition(this.handPosition)
    return target.lerp(this.handPosition,.5)
  }
  sampleTrail(tip:T.Vector3,base:T.Vector3,end:1|-1) {
    this.tips[end===1?0:1].getWorldPosition(tip)
    this.tips[end===1?1:0].getWorldPosition(base)
    base.lerp(tip,this.gem ? (end===1?.32:.994) : 1-.45/2.6)
  }
  private sample(name:string,time:number,mask?:BoneMask,weight=1) {
    const clip=this.clips.get(name)!
    const tick=T.MathUtils.clamp(time,0,clip.ticks)
    for(const {bone,property,sampler} of mask ? clip.channels : clip.animated) {
      if(mask && !mask(bone.name)) continue
      const v=sampler.evaluate(tick/framesPerSecond)
      if(weight===1) bone[property].fromArray(v)
      else if(property==='quaternion') bone.quaternion.slerp(this.mixQ.fromArray(v),weight)
      else bone[property].lerp(this.mixP.fromArray(v),weight)
    }
    return tick
  }
  pose(p:Pose) {
    let name:string=p.action, age=p.age
    const clock=p.clock??age
    if(p.deathAge!==undefined) {name='death';age=p.deathAge}
    else if(p.action==='down') {
      const fall=tuning.player.down*.6
      if(p.airAge!==undefined) {name='airborne';age=p.airAge}
      else if(age>=fall) {name='getUp';age=(age-fall)/Math.max(1,tuning.player.down-fall)*this.clips.get(name)!.ticks}
      else age=age/Math.max(1,fall)*this.clips.get(name)!.ticks
    } else if(p.settle) {name='recover';age=p.settle*this.clips.get(name)!.ticks}
    else if(isAttack(p.action)) {
      const a=p.action, m=this.gem ? bladeTiming(a) : tuning.moves[a], original=this.authored[a]
      // age already includes attack speed. Retarget phase lengths only when tuning differs from the bake.
      if(a==='heavy2' && (p.sweep??1)>1) name='heavy2_'+p.sweep
      if(age<m.wind) age=age/Math.max(1,m.wind)*original.wind
      else if(continuous(a)) {
        const pulses=a==='heavy4'?2:1
        const cycle=Math.max(1,m.interval)*pulses
        age=original.wind+((age-m.wind)%cycle)/cycle*original.interval*pulses
      }
      else if(age<m.wind+m.active) age=original.wind+(age-m.wind)/Math.max(1,m.active)*original.active
      else age=original.wind+original.active+(age-m.wind-m.active)/Math.max(1,m.recovery)*original.recovery
    } else if(p.carrying && loops.has(name)) name=p.moving?'carry':'carryIdle'
    else if(p.action==='walk') name=p.exhausted?'exhaust':'dash' // moving always runs
    if(name==='roll' || name==='drink' || name==='lift' || name==='flinch') {
      const length=name==='roll'?(this.gem?drive.duration:tuning.player.rollTicks):name==='drink'?tuning.props.drinkTicks:name==='lift'?tuning.props.liftTicks:tuning.player.flinch
      age*=this.clips.get(name)!.ticks/Math.max(1,length)
    }
    if(loops.has(name)) {
      if(name==='walk'||name==='dash'||name==='carry'||name==='exhaust'){
        const speed=name==='dash'?10:name==='exhaust'?3:name==='carry'?4.2:6
        age=(p.distance??age*speed/60)*60/speed
      }
      age%=this.clips.get(name)!.ticks
    }
    if(p.awakenAge!==undefined && !isAttack(p.action) && p.deathAge===undefined && loops.has(name)) {
      name='awaken';age=p.awakenAge
    } else if(p.bloodAge!==undefined && loops.has(name)) {name='blood';age=p.bloodAge}
    if(name!==this.activeClip || clock<this.change-1) {
      const blendTicks=loops.has(name)&&loops.has(this.activeClip)?8:3
      this.blend=this.activeClip ? blendTicks/(isAttack(p.action)?p.rate??1:1) : 0
      this.change=clock
      for(const b of this.bones){b.rotation.copy(b.bone.quaternion);b.position.copy(b.bone.position)}
      this.activeClip=name
    }
    // Missing constant channels use the exported bind transform. Reset secondary offsets too.
    for(const b of this.bones) {
      b.bone.position.copy(b.bindPosition)
      b.bone.quaternion.copy(b.bindRotation)
      b.bone.scale.copy(b.bindScale)
    }
    this.sampledTick=this.sample(name,age)
    // Drinking on the move: the legs walk (walk clip, authored for 6 m/s) under the drinking upper body.
    this.lowerClip=name==='drink' && p.moving ? 'walk' : ''
    if(this.lowerClip) this.sample('walk',((p.distance??0)*10)%this.clips.get('walk')!.ticks,this.lowerMask)
    if(p.bloodAge!==undefined && name!=='blood' && p.deathAge===undefined) {
      const w=Math.min(1,(p.bloodAge+1)/4,(28-p.bloodAge)/5)
      this.sample('blood',p.bloodAge,this.bloodMask,w)
    }
    if(p.awakenAge!==undefined && isAttack(p.action) && !p.settle && p.deathAge===undefined) {
      const w=Math.min(1,(p.awakenAge+1)/4,(40-p.awakenAge)/5)
      this.sample('awaken',p.awakenAge,this.awakenMask,w)
    }
    const fraction=this.blend ? T.MathUtils.clamp((clock-this.change)/this.blend,0,1):1
    if(fraction<1) for(const b of this.bones) {
      b.bone.quaternion.slerp(b.rotation,1-fraction);b.bone.position.lerp(b.position,1-fraction)
    }
    const step=Math.floor(clock)
    if(step!==this.lastTick && !p.frozen) {
      const turn=T.MathUtils.euclideanModulo(this.root.rotation.y-this.yaw+Math.PI,2*Math.PI)-Math.PI
      this.spring+=(T.MathUtils.clamp(turn*1.8+(name==='heavy4'?.48:0),-.65,.65)-this.spring)*.25
      this.drag+=((name==='dash'||name==='fury'?.75:name==='walk'?.23:.04)-this.drag)*.18
      this.yaw=this.root.rotation.y;this.lastTick=step
    }
    for(const {bone,weight} of this.fabric) {
      bone.rotateX(-this.drag*weight)
      bone.rotateZ(this.spring*.27)
    }
    this.gem?.pose(p,clock,this.spring)
    // Add a small listening tilt to the sampled rest pose, never to the root
    // or weapon sockets. The next sample resets the bone to its authored pose.
    if(this.head&&p.showcase){
      this.head.rotateY(.068+.035*Math.sin(clock*.016))
      this.head.rotateZ((this.gem ? .055 : -.025)+Math.sin(clock*.029)*.017)
      this.head.rotateX(.018*Math.cos(clock*.044)+(p.speech?.aa??0)*.07)
    }
    this.lastPose=p
    this.present(p,clock)
  }
  // The original facial deltas use the same clock as the skeleton, including hit stop.
  private expression(head:T.Mesh,p:Pose,t:number) {
    const channels=head.morphTargetDictionary!, weights=head.morphTargetInfluences!
    const strike=isAttack(p.action)
    const shock=p.action==='flinch'||p.action==='down'||p.hitFlash
    const fatigue=p.exhausted||p.action==='recover'
    const dead=p.deathAge??0
    const period=t%572
    const blink=Math.max(0,1-Math.min(Math.abs(period-141),Math.abs(period-349),Math.abs(period-365),Math.abs(period-510))/4)
    const effort=strike?Math.min(1,p.age/5)*Math.max(0,1-(p.age-19)/12):0
    weights[channels.blink]=Math.max(blink,Math.min(1,dead/16),shock?Math.max(0,1-p.age/18):0)
    weights[channels.angry]=shock||dead?0:p.fury?.65:effort*.6
    weights[channels.sorrow]=shock?.62:fatigue?.4:0
    weights[channels.aa]=shock?.28:effort*(p.action.startsWith('heavy')?.42:.18)
    weights[channels.ou]=this.activeClip==='drink'?.44:fatigue?.17+.1*Math.sin(t*.25):0
    const talking=p.speech&&!shock&&!dead&&this.activeClip!=='drink'?p.speech:undefined
    weights[channels.joy]=p.showcase&&this.gem?(.14+.06*Math.sin(t*.027)+(talking ? .19 : 0))*(1-blink):0
    weights[channels.fun]=p.showcase?(this.gem ? .18 : .06):0
    weights[channels.ih]=talking?.ih??0
    weights[channels.ee]=talking?.ee??0
    weights[channels.oh]=talking?.oh??0
    if(talking){
      weights[channels.aa]=Math.max(weights[channels.aa]*.4,talking.aa)
      weights[channels.ou]=talking.ou
    }
  }
  private present(p:Pose,clock:number) {
    if(this.flask)this.flask.visible=this.activeClip==='drink'
    if(this.face) this.expression(this.face,p,clock)
    this.hurtRim.value=p.hitFlash?2.6*tuning.feel.hitGlow:0
    for(const m of this.materials) {
      m.color.setHex(p.awakened?0xeaebec:0xffffff)
      m.emissive.setHex(p.hitFlash?0:p.insight?0x4695fc:p.bloodAge!==undefined?0xaa1523:0)
      m.emissiveIntensity=p.hitFlash?0:
        p.bloodAge!==undefined?.03+.08*Math.sin(p.bloodAge*.37)**2:.65
    }
    if(this.gem && this.blade) {
      this.blade.emissive.setRGB(.19,.72,1)
      this.blade.emissiveIntensity=p.hitFlash?1.3:p.fury?3.4:isAttack(p.action)?2.2:.88+.22*Math.sin(clock*.123)
    } else if(this.blade && (p.fury || p.action==='fury') && !p.insight && !p.hitFlash)
      this.blade.emissive.setHex(p.awakened?0x29141a:0xf0a342)
    if(this.fire) {
      this.fire.visible=!!p.awakened && !this.texturedFire
      if(this.fire.visible) {
        const attr=this.fire.geometry.getAttribute('position') as T.BufferAttribute
        for(let i=0;i<attr.count;i++){
          const life=(i*.618+clock*.018)%1,a=i*2.4+life*.64,r=.25+.1*Math.sin(i+life*3)
          attr.setXYZ(i,Math.cos(a)*r,life*1.72,.04+Math.sin(a)*r)
        }
        attr.needsUpdate=true
      }
    }
  }
}

/** Hero-only separation from shaded paving: a faint sky-coloured fill and a top-weighted
 * rim that scale with albedo, so it reads as bounce light rather than an outline or glow. */
const heroLift={value:1}
function addHeroLift(material:T.MeshStandardMaterial) {
  const base=material.onBeforeCompile
  const bladeMinU=material.userData.bladeMinU
  if(typeof bladeMinU==='number') material.defines={...material.defines,USE_UV:''}
  material.onBeforeCompile=(shader,renderer)=>{
    base.call(material,shader,renderer)
    shader.uniforms.heroLift=heroLift
    if(typeof bladeMinU==='number') {
      shader.uniforms.bladeMinU={value:bladeMinU}
      shader.fragmentShader='uniform float bladeMinU;\n'+shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n totalEmissiveRadiance*=step(bladeMinU,vUv.x);')
    }
    shader.fragmentShader='uniform float heroLift;\n'+shader.fragmentShader.replace('#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      {
        float facing=abs(dot(nonPerturbedNormal,normalize(vViewPosition)));
        float up=clamp(.55+.45*nonPerturbedNormal.y,0.,1.);
        float rimLight=smoothstep(.62,.08,facing)*up;
        totalEmissiveRadiance+=heroLift*diffuseColor.rgb*(vec3(.20,.22,.28)+vec3(.95,1.05,1.30)*rimLight);
      }`)
  }
  material.customProgramCacheKey=()=>typeof bladeMinU==='number'?'lancer-lift-atlas-blade':'lancer-lift'
}

/** A soft occlusion pool under the feet that survives in baked shade, multiplied onto the paving. */
let contactMaterial:T.ShaderMaterial|undefined
function contactShadow() {
  contactMaterial??=new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    blending:T.CustomBlending,blendEquation:T.AddEquation,blendSrc:T.ZeroFactor,blendDst:T.SrcColorFactor,
    vertexShader:`varying vec2 vUv; void main(){vUv=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 vUv;
      void main(){
        float r=length(vUv*vec2(1.,1.18));
        float pool=exp(-r*r*5.2)*.70+exp(-r*r*22.)*.22;
        gl_FragColor=vec4(vec3(1.-pool*smoothstep(1.,.82,r)),1.);
      }`,
  })
  const mesh=new T.Mesh(new T.PlaneGeometry(1.5,1.5),contactMaterial)
  mesh.name='Hero contact shadow'
  mesh.rotation.x=-Math.PI/2;mesh.position.y=.012;mesh.renderOrder=-1
  mesh.frustumCulled=false
  return mesh
}
