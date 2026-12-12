import * as T from 'three'
import type { Enemy } from '../entities/enemy'
import { campaignModel,disposeBranch,type CampaignModel } from './campaign-model'

type Part='crown'|'mantle'
type Pin={joint:T.Object3D,local:T.Matrix4,part:Part}
type Kit=CampaignModel & {normalize:T.Matrix4}
const stamp=new T.Object3D(), world=new T.Matrix4(), dye=new T.Color()
const gold=[0xff833e,0x50efc4,0x73b5ff,0xff581c]

/** Measure in the rest pose. Mesh compression uses different bind matrices on
 * every actor. Resolve placement once in metres and then follow the actual bones. */
export function fitRegalia(root:T.Object3D,kind:string){
  const pins:Pin[]=[]
  if(kind==='hound'||kind==='mortar')return pins
  root.updateWorldMatrix(true,true)
  function attach(part:Part,jointName:string,x:number,y:number,z:number,size:number,
    yaw=0,pitch=0,roll=0,depth=1){
    const joint=root.getObjectByName(jointName)
    if(!joint)return
    stamp.position.set(x,y,z)
    stamp.rotation.set(pitch,yaw,roll,'YXZ')
    stamp.scale.set(size,size,size*depth)
    stamp.updateMatrix()
    const local=joint.matrixWorld.clone().invert().multiply(root.matrixWorld).multiply(stamp.matrix)
    pins.push({joint,part,local})
  }
  const mask=(y:number,z:number,size:number,pitch=0)=>attach('crown','head',0,y,z,size,0,pitch)
  function shoulders(offset:number,y:number,z:number,size:number,angle=.88,side=0){
    for(const sign of [-1,1]){
      if(side && side!==sign)continue
      attach('mantle','chest',offset*sign,y,z,size,sign*angle,-.23,-sign*.17)
    }
  }
  switch(kind){
    case 'breaker':
      mask(4.148,.243,1.072,.03)
      shoulders(.91,3.62,.17,.99)
      break
    case 'stalker':
      attach('crown','chest',0,1.768,.185,.234,0,-.18,0,.62)
      shoulders(.286,1.833,.054,.391,.98,-1)
      break
    case 'behemoth':
      mask(2.235,2.813,.806,.43)
      shoulders(.98,2.26,1.24,1.42,1.14)
      break
    case 'armored':
      shoulders(.405,1.795,.08,.496)
      break
    case 'tower':
      // Embossed on the shield. The intact crest vanishes when it shatters.
      attach('crown','shield',.96,1.53,.851,.948,0,0,0,.68)
      shoulders(.414,2.077,.09,.493,.76,-1)
      break
    case 'mace':
      shoulders(.46,2.045,.07,.557,.9)
      break
    case 'houndmaster':
      shoulders(.288,1.666,.047,.415,.93,1)
      break
    case 'gunner':
      attach('crown','chest',0,1.352,.193,.258,0,0,0,.62)
      shoulders(.249,1.396,.06,.276)
      break
  }
  return pins
}

export class Regalia{
  readonly colors={value:new T.Color(gold[0])}
  finishArmor(material:T.MeshStandardMaterial){
    const base=material.onBeforeCompile
    material.onBeforeCompile=(shader,renderer)=>{
      base.call(material,shader,renderer)
      shader.uniforms.orderTint=this.colors
      shader.fragmentShader='uniform vec3 orderTint;\n'+shader.fragmentShader
        .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
          float edgeLight=pow(max(0.,1.-abs(dot(normal,normalize(vViewPosition)))),2.74);
          float lifted=clamp(normal.y*.42+.6,0.,1.);
          vec3 fill=mix(vec3(.95,.97,1.),orderTint,.37);
          totalEmissiveRadiance+=diffuseColor.rgb*fill*(.25+lifted*.26)
            +orderTint*(.007+edgeLight*.116);
          float paint=smoothstep(.025,.14,diffuseColor.r-diffuseColor.g);
          diffuseColor.rgb=mix(diffuseColor.rgb,mix(fill,orderTint,.7)*dot(diffuseColor.rgb,vec3(.52,.39,.27))*1.27,paint*.68);`)
        .replace('vec3(.46,.53,.58)*armorRim','vec3(.26,.31,.35)*armorRim')
    }
    material.customProgramCacheKey=()=>'regal-rim'
  }
  private pieces:Partial<Record<Part,Kit>>={}
  private generation=0
  private requested=0
  ready=0
  visible=0
  constructor(private scene:T.Scene){}
  async select(id:number){
    if(id===this.requested)return
    this.requested=id
    this.colors.value.setHex(gold[id-1]??gold[0])
    const generation=++this.generation
    for(const m of Object.values(this.pieces))disposeBranch(m.root)
    this.pieces={}
    this.ready=0
    const shipped:Part[]=id===1?['crown','mantle']:[]
    await Promise.all(shipped.map(async part=>{
      try{
        const m=await campaignModel(part,id,48)
        if(generation!==this.generation){disposeBranch(m.root);return}
        for(const batch of [m.near,m.far]){
          const mat=batch.material
          mat.color.multiplyScalar([1.06,1.31,.99,1.29][id-1])
          mat.metalness=.49
          mat.roughness=.97
          mat.envMapIntensity=.76
          mat.emissiveMap=mat.map
          mat.emissive.setHex(gold[id-1])
          mat.emissiveIntensity=.129
          mat.onBeforeCompile=s=>{
            s.uniforms.courtLight={value:new T.Color(gold[id-1])}
            s.fragmentShader='uniform vec3 courtLight;\n'+s.fragmentShader
              .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
                float grazing=pow(max(0.,1.-abs(dot(normal,normalize(vViewPosition)))),2.8);
                totalEmissiveRadiance+=diffuseColor.rgb*(.17+.44*grazing)+courtLight*(.008+.104*grazing);
              `)
          }
          batch.setColorAt(0,dye.setRGB(1,1,1))
          batch.instanceColor!.setUsage(T.DynamicDrawUsage)
        }
        const size=1/Math.max(m.size.x,m.size.y)
        const normalize=new T.Matrix4().makeScale(size,size,size)
          .multiply(new T.Matrix4().makeTranslation(-m.center.x,-m.center.y,-m.center.z))
        this.pieces[part]=Object.assign(m,{normalize})
        this.scene.add(m.root)
      }catch(error){console.warn('전장 장식 로딩 실패',id,part,error)}
    }))
    if(generation===this.generation){
      if(this.pieces.crown && this.pieces.mantle)this.ready=id
      else this.requested=0
    }
  }
  begin(){
    this.visible=0
    this.pieces.crown?.reset()
    this.pieces.mantle?.reset()
  }
  wear(pins:Pin[],camera:T.Camera,low:boolean,actor?:Enemy,broken=false){
    if(!pins.length)return
    for(const pin of pins){
      const m=this.pieces[pin.part]
      if(!m || (pin.part==='crown'&&pin.joint.name==='shield'&&(broken||actor?.shieldHp===0)))continue
      pin.joint.updateWorldMatrix(true,false)
      world.multiplyMatrices(pin.joint.matrixWorld,pin.local).multiply(m.normalize)
      const radius=world.getMaxScaleOnAxis()
      const x=world.elements[12]-camera.position.x,y=world.elements[13]-camera.position.y,z=world.elements[14]-camera.position.z
      const d=x*x+y*y+z*z
      const b=d<(Math.min(30,Math.max(9,radius*28))*(low?.66:1))**2?m.near:m.far
      if(b.count>=b.instanceMatrix.count)continue
      b.setMatrixAt(b.count,world)
      const pulse=actor?.flash?1.83:actor?.channel??0
      dye.setRGB(1+pulse*.96,1+pulse*.67,1+pulse*.56)
      b.setColorAt(b.count++,dye)
      this.visible++
    }
  }
  upload(){
    this.pieces.crown?.upload()
    this.pieces.mantle?.upload()
  }
}
