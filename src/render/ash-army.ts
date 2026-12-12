import { fetchAsset } from './asset-fetch'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import type { Enemy } from '../entities/enemy'
import { tuning } from '../data/tuning'
import { ArmyMotion, clipRow, type ArmyManifest, type ArmyModel } from './army-motion'
import weaponFloor from './army-floor.glsl?raw'
import { uploadUsed } from './buffers'
import { SoldierShadows } from './soldier-shadows'
import { FactionGear } from './faction-gear'
import { sightline } from './hero-sightline'
import { sunDirection } from './sun'

const families=['grunt','thrower','shield','charger','powder','net','drummer','berserker','oil','pike']
const trellisFamilies=['grunt','shield'] as const
type Batch={mesh:T.InstancedMesh;pose:T.InstancedBufferAttribute;tint:T.InstancedBufferAttribute;drop:T.InstancedBufferAttribute}
type Family={model:ArmyModel;near:Batch;far:Batch}
const scratch=new T.Object3D(),axis=new T.Vector3(0,1,0),pivot=new T.Vector3()
const frustum=new T.Frustum(),cameraMatrix=new T.Matrix4(),sphere=new T.Sphere()
const vertexHeader=`
attribute vec4 armyJoints,armyWeights,armyPose,armyTint,armyDrop;
attribute vec3 armyTool;
attribute vec2 armySignal;
uniform vec3 rightGrip,leftGrip;
varying float levySignal,levyAO,levyHeight;
uniform sampler2D armyPalette;
uniform vec2 texel;
uniform float shieldJoint,headIndex;
uniform float firstCollar,secondCollar;
varying vec4 levyTint;
varying float levySeed;
varying vec3 levyElite;
mat4 skinJoint(float id) {
  bool arm=(id>=firstCollar && id<firstCollar+5.) || (id>=secondCollar && id<secondCollar+5.);
  bool accessory=armyPose.w>.5?arm:abs(id-shieldJoint)<.1;
  float row=(armyPose.y>=0. && accessory)?armyPose.y:armyPose.x;
  vec2 uv=vec2(id*3.+.5,row+.5)*texel;
  mat4 bone=transpose(mat4(texture2D(armyPalette,uv),texture2D(armyPalette,uv+vec2(texel.x,0.)),
    texture2D(armyPalette,uv+vec2(2.*texel.x,0.)),vec4(0,0,0,1)));
  if(armyPose.y>=0. && armyPose.w<=0. && accessory) {
    bone=mat4(vec4(armyDrop.z,0.,-armyDrop.w,0.),vec4(0.,1.,0.,0.),vec4(armyDrop.w,0.,armyDrop.z,0.),
              vec4(armyDrop.x,armyPose.w,armyDrop.y,1.))*bone;
  }
  return bone;
}

${weaponFloor}`
function shaderMaterial(source:T.MeshStandardMaterial,texture:T.DataTexture,meta:ArmyManifest,hasNet:boolean,trellis:boolean,hero:T.Vector3,dye:T.Color,edgeLight:T.Color) {
  const mat=source.clone()
  mat.customProgramCacheKey=()=>trellis?'levy-trellis':hasNet?'levy-cutout':'levy-opaque'
  mat.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,{edgeLight:{value:edgeLight},armyDye:{value:dye},headIndex:{value:meta.bones.indexOf('head')},armyHero:{value:hero},armyPalette:{value:texture},texel:{value:new T.Vector2(1/meta.width,1/meta.rows)},
      rightGrip:{value:new T.Vector3(...meta.grips[0])},leftGrip:{value:new T.Vector3(...meta.grips[1])},
      windGlow:{get value(){return tuning.feel.enemyWindGlow}},shieldJoint:{value:meta.bones.indexOf('tooll')},firstCollar:{value:meta.bones.indexOf('collarr')},
      secondCollar:{value:meta.bones.indexOf('collarl')},hitGlow:{get value(){return tuning.feel.hitGlow}},levySun:{value:sunDirection}})
    shader.vertexShader=vertexHeader+'\n'+shader.vertexShader
      .replace('#include <beginnormal_vertex>',`#include <beginnormal_vertex>
        mat4 joint=skinJoint(armyJoints.x)*armyWeights.x;
        if(armyWeights.y>.0001) joint+=skinJoint(armyJoints.y)*armyWeights.y;
        if(armyWeights.z>.0001) joint+=skinJoint(armyJoints.z)*armyWeights.z;
        if(armyWeights.w>.0001) joint+=skinJoint(armyJoints.w)*armyWeights.w;
        if(armyPose.w==2. && armyTool.x>0.) {
          vec3 grip=abs(armyJoints.x-shieldJoint)<.1?leftGrip:rightGrip;
          joint=settleTool(joint,instanceMatrix,grip,armyTool);
        }
        objectNormal=mat3(joint)*objectNormal;
        levySignal=armySignal.x; levyAO=1.-armySignal.y; levyHeight=position.y;
        levyTint=armyTint; levySeed=armyPose.z < 0. ? -1.-armyPose.z : armyPose.z;
        levyElite=mod(floor(armyTint.w/vec3(65536.,256.,1.)),256.)/255.;`)
      .replace('#include <begin_vertex>',`vec3 rest=position;
        if(armyPose.z<0. && abs(armyJoints.x-headIndex)<.1)rest=mix(vec3(0.,1.56,.02),position,.48);
        vec3 transformed=(joint*vec4(rest,1.)).xyz;`)
    shader.fragmentShader='uniform vec3 armyHero,levySun,armyDye,edgeLight; uniform float hitGlow,windGlow; varying float levySignal,levyAO,levyHeight; varying vec4 levyTint; varying float levySeed; varying vec3 levyElite;\n'+shader.fragmentShader
      .replace('#include <map_fragment>',`${sightline}
        #include <map_fragment>
        ${trellis?'':`vec2 tile=floor(vec2(vMapUv.x,1.-vMapUv.y)*4.);
        float wool=float(tile.y<.5 && tile.x<.5);
        float dyed=float(tile.y<.5 && tile.x>2.5)+float(tile.y>2.5 && tile.x>1.5 && tile.x<2.5);
        /* Muted vegetable dyes per soldier: undyed, walnut, woad, madder, weld-olive, charcoal. */
        float pick=fract(levySeed*7.31);
        vec3 dye=pick<.28?vec3(1.03,.99,.91):pick<.46?vec3(.76,.63,.50):pick<.62?vec3(.66,.72,.80):
          pick<.78?vec3(.86,.64,.55):pick<.91?vec3(.76,.75,.58):vec3(.56,.55,.54);
        diffuseColor.rgb*=mix(vec3(1.),dye,wool);
        diffuseColor.rgb*=1.+dyed*(fract(levySeed*3.7)-.5)*.22;
        float luma=dot(diffuseColor.rgb,vec3(.32,.52,.16));
        float livery=clamp(wool*.70+dyed*.83,0.,1.)*mix(.65,1.,pick);
        diffuseColor.rgb=mix(diffuseColor.rgb,armyDye*(luma*2.85+.025),livery);
        /* Cavity and contact darkening baked per vertex in the rest pose. */
        diffuseColor.rgb*=mix(1.,levyAO,.30);
        /* Dust and mud climbing from the soles, broken up by the atlas position. */
        vec2 splashUV=vMapUv*vec2(23.,19.)+levySeed*5.;
        float splash=.5+.25*sin(splashUV.x*2.1+sin(splashUV.y*1.7))+.25*sin(splashUV.y*2.6-splashUV.x*.9);
        float mud=(1.-smoothstep(.10,.46+.12*splash,levyHeight))*(.55+.45*splash);
        float dust=1.-smoothstep(.0,1.05,levyHeight);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.105,.085,.062),mud*.50);
        diffuseColor.rgb*=1.-.10*dust;
        ${hasNet?`if(tile.x>2.5 && tile.y>2.5) {
          vec2 net=(fract(vec2(vMapUv.x,1.-vMapUv.y)*4.)-.018)/.964;
          vec2 cord=abs(fract(vec2(net.x*14.+net.y*5.,net.x*14.-net.y*5.)+.5)-.5);
          if(min(cord.x,cord.y)>.082)discard;
        }`:''}`}
        diffuseColor.rgb=mix(diffuseColor.rgb,levyElite*(.03+dot(diffuseColor.rgb,vec3(.6,.8,.3))),step(.5,levyTint.w)*.62);`)
      .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        ${trellis?'':'roughnessFactor=min(1.,roughnessFactor+mud*.35);'}`)
      .replace('#include <aomap_fragment>',`#include <aomap_fragment>
        reflectedLight.indirectDiffuse*=levyAO; reflectedLight.indirectSpecular*=levyAO*levyAO;`)
      .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
        float rim=pow(max(0.,1.-abs(dot(normal,normalize(vViewPosition)))),2.);
        ${trellis?'':`{
          /* Separation from the paving at gameplay distance: a warm grazing rim from the sun
             and gate side, and a little warm bounce from the lit floor on downward faces. */
          vec3 worldN=normalize((vec4(normal,0.)*viewMatrix).xyz);
          float sunSide=clamp(dot(worldN,normalize(vec3(levySun.x,.25,levySun.z)))*.6+.4,0.,1.);
          float gate=clamp(worldN.z*.5+.5,0.,1.);
          float graze=smoothstep(.30,.85,rim);
          totalEmissiveRadiance+=diffuseColor.rgb*graze*(vec3(1.25,.62,.30)*sunSide*sunSide+vec3(.65,.36,.16)*gate*gate)*.85;
          totalEmissiveRadiance+=diffuseColor.rgb*vec3(.17,.13,.095)*clamp(.45-worldN.y*.55,0.,1.)*levyAO;
        }`}
        totalEmissiveRadiance+=edgeLight*(.008+.45*rim*rim)*(.31+.69*levyAO);
        totalEmissiveRadiance+=levyElite*(.022+.72*rim*rim);
        totalEmissiveRadiance+=max(0.,levyTint.x)*hitGlow*vec3(.98,.83,.69)*(.05+.9*rim)
          + max(0.,-levyTint.x)*vec3(1.24,.93,.59)*smoothstep(.54,1.,rim)
          + levyTint.z*vec3(.34,.027,.012)*rim*rim
          + levyTint.y*windGlow*(levySignal*vec3(1.9,.48,.072)+rim*rim*vec3(.24,.061,.013));`)
  }
  return mat
}

function soldierMesh(scene:T.Group,kind:string,lod:string) {
  const mesh=scene.getObjectByName(kind+'_'+lod)
  if(!(mesh instanceof T.SkinnedMesh)||!(mesh.material instanceof T.MeshStandardMaterial))
    throw Error('Missing army mesh '+kind+' '+lod)
  return mesh as T.SkinnedMesh<T.BufferGeometry,T.MeshStandardMaterial>
}

export class AshArmy {
  gear!:FactionGear
  readonly hero=new T.Vector3(0,-500,0)
  atlas!:T.MeshStandardMaterial
  private motions=new WeakMap<Enemy,ArmyMotion>()
  private families=new Map<string,Family>()
  private batches:Batch[]=[]
  readonly group=new T.Group()
  readonly shadows=new SoldierShadows()
  private beatTicks=36
  calls=0
  count=0
  private nearDistanceSquared=100
  private constructor(readonly trellis:boolean) {}
  static async load(renderer:T.WebGLRenderer,useTrellis=false) {
    const maxTextureSize=renderer.capabilities.maxTextureSize
    const ktx=new KTX2Loader().setTranscoderPath(import.meta.env.BASE_URL+'assets/').detectSupport(renderer)
    // RGB military atlases fit 4 bpp. Prefer BC1 over BC7 on desktop devices with both.
    if(ktx.workerConfig.dxtSupported)ktx.workerConfig.bptcSupported=false
    ktx.setWorkerLimit(2)
    const base=import.meta.env.BASE_URL+'assets/army.'
    async function read(ext:string) {
      const r=await fetch(base+ext,{signal:AbortSignal.timeout(30000)})
      if(!r.ok) throw Error('Army asset '+ext+': '+r.status)
      return r
    }
    const parse=(buffer:ArrayBuffer)=>new GLTFLoader().setKTX2Loader(ktx).setMeshoptDecoder(MeshoptDecoder).parseAsync(buffer,'')
    const loadTrellis=async()=>{
      try {
        const r=await fetch(import.meta.env.BASE_URL+'assets/army-trellis.glb',{signal:AbortSignal.timeout(30000)})
        if(!r.ok)throw Error('Army Trellis asset: '+r.status)
        const {scene}=await parse(await r.arrayBuffer())
        for(const kind of trellisFamilies)
          for(const lod of ['near','far'])soldierMesh(scene,kind,lod)
        return scene
      } catch(error) {console.warn('TRELLIS 군세 모델 로딩 실패. 기존 병사로 계속합니다.',error)}
    }
    const models=Promise.all([read('glb').then(r=>r.arrayBuffer()).then(parse),useTrellis?loadTrellis():undefined])
      .finally(()=>{if(ktx.transcoderPending)ktx.dispose()})
    const [meta,buffer,[model,trellis]]=await Promise.all([
      read('json').then(r=>r.json() as Promise<ArmyManifest>),fetchAsset('army.f16'),models])
    if(buffer.byteLength!==meta.width*meta.rows*8 || meta.width!==meta.bones.length*3 ||
      Math.max(meta.rows,meta.width)>maxTextureSize) throw Error('Invalid army palette')
    const palette=new T.DataTexture(new Uint16Array(buffer),meta.width,meta.rows,T.RGBAFormat,T.HalfFloatType)
    palette.magFilter=palette.minFilter=T.LinearFilter;palette.needsUpdate=true
    const army=new AshArmy(trellis!==undefined)
    army.gear=new FactionGear(meta,buffer,army.group,army.hero)
    const materials=new Map<string,T.MeshStandardMaterial>()
    army.atlas=soldierMesh(model.scene,'grunt','near').material
    for(const kind of families) {
      const config=meta.models[kind]
      const common=['idle','walk','run','flinch','push','flight','land','deathA','deathB']
      const roles:Record<string,string[]>={
        grunt:['attack'],thrower:['attack','jab','recover','retreat','cower'],net:['attack','jab','recover','retreat','cower'],
        oil:['attack','jab','recover','retreat','cower'],pike:['attack','formation','scatter'],drummer:['drum','silenced'],
        shield:['attack','block','broken'],charger:['attack','stun'],powder:['attack','scramble'],
        berserker:['attack','second','roar','rageRun','rageAttack','rageSecond'],
      }
      if(!config || !config.scale.every(x=>Number.isFinite(x)&&x>0) ||
        [...common,...roles[kind]].some(name=>!config.clips[name]))throw Error('Incomplete army model '+kind)
      for(const clip of Object.values(config.clips)){
        if(!(clip.ticks>0 && clip.samples>0 && Number.isInteger(clip.row) && clip.row>=0 &&
          Math.max(clip.row,clip.rigidRow??0)+clip.samples<meta.rows))throw Error('Invalid clip in '+kind)
      }
      const replacement=trellis&&(kind==='grunt'||kind==='shield')?trellis:undefined
      const make=(lod:string):Batch=>{
        const src=soldierMesh(replacement??model.scene,kind,lod)
        const cutout=kind==='net'
        const key=replacement?'trellis':cutout?'net':'classic'
        let material=materials.get(key)
        if(!material){material=shaderMaterial(src.material,palette,meta,cutout,!!replacement,army.hero,army.gear.dye,army.gear.rim);materials.set(key,material)}
        const geo=src.geometry.clone(),joint=geo.getAttribute('skinIndex'),weights=geo.getAttribute('skinWeight')
        const remap=src.skeleton.bones.map(b=>meta.bones.indexOf(b.name))
        if(remap.includes(-1)) throw Error('Unknown army joint')
        const indices=new Uint8Array(joint.count*4)
        for(let i=0;i<joint.count;i++) for(let c=0;c<4;c++) indices[i*4+c]=remap[joint.getComponent(i,c)]
        const uv=geo.getAttribute('uv1')
        if(!uv)throw Error('Missing army signal')
        const signal=new Float32Array(joint.count*2),tools=new Float32Array(joint.count*3)
        for(let i=0;i<joint.count;i++){
          // X: socket and striking-edge mask. Y: baked rest-pose occlusion (classic levy only; glTF flips V).
          signal[i*2]=uv.getX(i);signal[i*2+1]=replacement?0:T.MathUtils.clamp(1-uv.getY(i),0,1)
          const bounds=config.tools[meta.bones[indices[i*4]]]
          if(bounds && weights.getX(i)>.99)tools.set(bounds,i*3)
        }
        geo.deleteAttribute('uv1')
        geo.setAttribute('armySignal',new T.BufferAttribute(signal,2))
        geo.setAttribute('armyTool',new T.BufferAttribute(tools,3))
        geo.setAttribute('armyJoints',new T.BufferAttribute(indices,4))
        geo.setAttribute('armyWeights',weights)
        geo.deleteAttribute('skinIndex');geo.deleteAttribute('skinWeight')
        const capacity=1024
        const attribute=()=>new T.InstancedBufferAttribute(new Float32Array(capacity*4),4).setUsage(T.DynamicDrawUsage)
        const pose=attribute(),tint=attribute(),drop=attribute()
        geo.setAttribute('armyPose',pose);geo.setAttribute('armyTint',tint);geo.setAttribute('armyDrop',drop)
        const mesh=new T.InstancedMesh(geo,material,capacity)
        mesh.name=src.name;mesh.count=0;mesh.visible=false;mesh.frustumCulled=false
        mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
        army.group.add(mesh)
        const batch={mesh,pose,tint,drop};army.batches.push(batch);return batch
      }
      army.families.set(kind,{model:config,near:make('near'),far:make('far')})
    }
    return army
  }
  advance(e:Enemy,tick:number) {
    const family=this.families.get(e.kind)
    if(!family)return
    let motion=this.motions.get(e)
    if(!motion){motion=new ArmyMotion(family.model,e.id);this.motions.set(e,motion)}
    motion.advance(e,tick)
    return motion
  }
  begin(camera:T.PerspectiveCamera,bufferHeight:number,tier?:string) {
    this.gear.begin(tier)
    this.shadows.begin();this.shadows.enabled=tier!=='low'
    this.beatTicks=tuning.enemies.drummer.traits.find(trait=>trait.kind==='aura')?.beat??36
    for(const b of this.batches)b.mesh.count=0
    frustum.setFromProjectionMatrix(cameraMatrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    // Preserve the full armour and hands when a standing soldier covers roughly 175 pixels.
    this.nearDistanceSquared=(1.75*bufferHeight/(350*Math.tan(T.MathUtils.degToRad(camera.fov/2))))**2
  }
  private batch(f:Family,camera:T.Camera,x:number,y:number,z:number,kind:string) {
    sphere.center.set(x,y+.9,z);sphere.radius=kind==='pike'?5.15:2.2
    if(!frustum.intersectsSphere(sphere))return
    return sphere.center.distanceToSquared(camera.position)<this.nearDistanceSquared?f.near:f.far
  }
  actor(e:Enemy,alpha:number,tick:number,camera:T.Camera,eliteRGB=0,critical=0) {
    const f=this.families.get(e.kind)
    if(!f)return false
    const x=T.MathUtils.lerp(e.prev.x,e.pos.x,alpha),z=T.MathUtils.lerp(e.prev.z,e.pos.z,alpha)
    // Long dusk shadows reach the screen from soldiers outside it, so cast before culling.
    this.shadows.standing(x,z,e.height,STATURE[e.kind]??1.8)
    const batch=this.batch(f,camera,x,e.height,z,e.kind)
    if(!batch)return true
    const m=this.advance(e,tick)!
    scratch.position.set(x,e.height,z);scratch.quaternion.setFromAxisAngle(axis,e.yaw)
    scratch.scale.set(f.model.scale[0]*e.size,f.model.scale[1]*e.size,f.model.scale[0]*e.size);scratch.updateMatrix()
    const i=batch.mesh.count++
    batch.mesh.setMatrixAt(i,scratch.matrix)
    const drumming=e.kind==='drummer' && (m.name==='walk'||m.name==='run') && e.auraUntil<=tick
    const alternate=drumming?m.drumRow:m.shieldRow
    if(m.shieldRow>=0) {
      const dx=m.dropX-x,dz=m.dropZ-z,c=Math.cos(e.yaw),s=Math.sin(e.yaw),turn=m.dropYaw-e.yaw
      batch.drop.setXYZW(i,(c*dx-s*dz)/f.model.scale[0],(s*dx+c*dz)/f.model.scale[0],Math.cos(turn),Math.sin(turn))
    }
    const row=T.MathUtils.lerp(m.previous,m.row,alpha)
    const fitted=this.gear.add(scratch.matrix,row,batch===f.near,e.kind,e.id,eliteRGB,critical||Number(e.flash>0))
    const seed=(e.id*.618033989)%1
    batch.pose.setXYZW(i,row,alternate,fitted?-1-seed:seed,
      drumming?1:m.shieldRow>=0?-e.height/f.model.scale[1]:0)
    const progress=e.state==='wind'?Math.min(1,e.age/Math.max(1,e.wind)):0
    const wind=progress*progress*(.18+.82*Math.min(1,progress*2))
    const aura=e.empowered ? .14+.86*(.5+.5*Math.cos(tick*Math.PI*2/this.beatTicks))**3 : 0
    batch.tint.setXYZW(i,critical > 0 ? -critical : Number(e.flash>0),wind,aura,eliteRGB)
    return true
  }
  corpse(kind:string,seed:number,p:T.Vector3Like,q:T.QuaternionLike,yaw:number,age:number,groundAge:number,fade:number,camera:T.Camera) {
    const f=this.families.get(kind)
    if(!f)return false
    if(fade>.0001) {
      body.set(0,1,0).applyQuaternion(turn.set(q.x,q.y,q.z,q.w))
      this.shadows.lying(p.x,p.z,Math.max(0,p.y-.3),body.x,body.z,fade)
    }
    const batch=this.batch(f,camera,p.x,p.y,p.z,kind)
    if(!batch || fade<=.0001)return true
    const clip=f.model.clips[groundAge<0?'flight':groundAge<9?'land':seed%2?'deathA':'deathB']
    scratch.quaternion.set(q.x,q.y,q.z,q.w).multiply(turn.setFromAxisAngle(axis,yaw))
    const [w,h]=f.model.scale
    scratch.scale.set(w*fade,h*fade,w*fade)
    pivot.set(0,-.82*h*fade,0).applyQuaternion(scratch.quaternion)
    scratch.position.set(p.x,p.y,p.z).add(pivot);scratch.updateMatrix()
    const i=batch.mesh.count++
    batch.mesh.setMatrixAt(i,scratch.matrix)
    const row=clipRow(clip,groundAge<0?age:groundAge<9?groundAge:groundAge-9)
    const rigid=row+(clip.rigidRow??clip.row)-clip.row
    const fitted=this.gear.add(scratch.matrix,rigid,false,kind,seed)
    const tint=(seed*.618033989)%1
    batch.pose.setXYZW(i,rigid,-1,fitted?-1-tint:tint,2)
    batch.tint.setXYZW(i,0,0,0,0)
    return true
  }
  finish() {
    this.calls=this.gear.finish()
    this.count=0
    for(const b of this.batches){
      const n=b.mesh.count;b.mesh.visible=n>0
      if(!n)continue
      this.calls++;this.count+=n
      uploadUsed(b.mesh.instanceMatrix,n);uploadUsed(b.pose,n);uploadUsed(b.tint,n)
      if(b.mesh.name.startsWith('shield_'))uploadUsed(b.drop,n)
    }
  }
}
const turn=new T.Quaternion(),body=new T.Vector3()
// Soldier heights in metres, matching art/blender/army_mesh.py STATURE.
const STATURE:Record<string,number>={grunt:1.79,thrower:1.78,shield:1.82,charger:1.84,powder:1.75,net:1.78,drummer:1.81,berserker:1.85,oil:1.76,pike:1.83}

