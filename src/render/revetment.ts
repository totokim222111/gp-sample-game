import * as T from 'three'
import { Random } from '../core/math'
import { campaignModel, disposeBranch, type CampaignModel } from './campaign-model'

type Plinth={matrix:T.Matrix4; sphere:T.Sphere; lod:number}

/** Geometry occupies the strip outside the playable floor. The same art budget
 * buys one or two draws regardless of how many spires are in the distance. */
function arrange(id:number,model:CampaignModel) {
  const dice=new Random(2718+id)
  const random=()=>dice.next()
  const list:Plinth[]=[]
  const anchor=new T.Object3D()
  const recenter=new T.Matrix4().makeTranslation(-model.center.x,-model.center.y,-model.center.z)
  function place(angle:number,radius:number,base:number,w:number,h:number,d:number,turn=0,lean=0) {
    anchor.position.set(radius*Math.sin(angle),base+h*.5,radius*Math.cos(angle))
    anchor.rotation.set(0,angle+Math.PI+turn,lean,'YXZ')
    anchor.scale.set(w/model.size.x,h/model.size.y,d/model.size.z)
    anchor.updateMatrix()
    const sphere=new T.Sphere(anchor.position.clone(),.52*Math.hypot(w,h,d))
    list.push({matrix:anchor.matrix.clone().multiply(recenter),sphere,lod:Math.max(w,h)*2.8})
  }
  const step=Math.PI/36
  if(id===1) {
    // Centred between the wall standards. Leave room for the portcullis and the gate guardians.
    for(const n of [6,12,24,30,42,48,60,66])place(n*step,46.75,-.37,10.14,10.35+.87*random(),2.51)
  } else if(id===2) {
    for(const n of [6,12,21,27,33,39,45,51,60,66]){
      place(n*step,48.3,-.85,4.9,11.4+random()*1.3,4.02,(random()-.5)*.25)
    }
    for(const side of [-1,1])place(side*.313,48.69,-1.16,4.35,9.65,4.37,-side*.45,side*.093)
  } else if(id===3) {
    for(let i=4;i<69;i+=2){
      const a=(i+.44*random())*step
      const cut=8.42+random()*5.3
      place(a,51.88,-2.7,cut,6+6.3*random(),9.1,random()*6.28,(random()-.5)*.67)
      if(i%6===0){
        place(a+step,63.45,-3.5,19.7,15.5+10*random(),16.89,random()*6.28,.4*random()-.2)
      }
    }
  }else{
    for(const n of [5,10,16,20,23,28,32,37,40,44,50,56,62,67]){
      const h=18+14.1*random()
      const w=10.61+.24*(h-16)
      place(n*step,53.9,-1,w,h,11.6,.49*random()-.245)
    }
    for(const side of [-1,1])place(side*.313,51.84,-1.09,8.56,14.73,8,-side*.31)
  }
  return list
}

export class Revetment {
  private version=0
  private active?:CampaignModel
  private sites:Plinth[]=[]
  private matrix=new T.Matrix4()
  private frustum=new T.Frustum()
  private flame={value:0}
  constructor(private scene:T.Scene){}
  async select(id:number){
    const version=++this.version
    if(this.active)disposeBranch(this.active.root)
    this.active=undefined
    this.sites=[]
    try{
      const model=await campaignModel('ward',id,64)
      if(this.version!==version){disposeBranch(model.root);return}
      for(const {material:m} of [model.near,model.far]){
        m.color.multiplyScalar([1.19,2.12,1.03,1.46][id-1])
        m.envMapIntensity=id===3?.68:1.18
        m.emissiveMap=m.map
        m.emissive.setHex([0x816467,0xb9cfa1,0x859ac4,0xff6231][id-1])
        m.emissiveIntensity=id===2?.42:.27
        m.roughness=.91
        if(id===4) {
          m.onBeforeCompile=s=>{
            s.uniforms.kilnTime=this.flame
            s.vertexShader='varying vec3 kilnPos;\n'+s.vertexShader
              .replace('#include <begin_vertex>','#include <begin_vertex>\nkilnPos=(instanceMatrix*vec4(position,1.)).xyz;')
            s.fragmentShader='varying vec3 kilnPos; uniform float kilnTime;\n'+s.fragmentShader
              .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
                float pulse=.84+.08*sin(kilnTime*4.1+kilnPos.y)+.16*sin(kilnTime*2.74+kilnPos.x);
                float glass=smoothstep(.095,.28,diffuseColor.r)*smoothstep(.014,.09,diffuseColor.r-diffuseColor.b);
                totalEmissiveRadiance+=glass*pulse*vec3(5.6,1.04,.08);
              `)
          }
          m.customProgramCacheKey=()=>'furnace'
        }
      }
      this.active=model
      this.sites=arrange(id,model)
      this.scene.add(model.root)
    }catch(error){
      if(this.version===version)console.warn('외곽 석조물 로드 실패',error)
    }
  }
  step(dt:number,camera:T.PerspectiveCamera,low:boolean){
    const active=this.active
    if(!active)return
    this.flame.value+=Math.min(.08,dt)
    camera.updateMatrixWorld()
    this.matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    this.frustum.setFromProjectionMatrix(this.matrix)
    active.reset()
    for(const s of this.sites){
      if(!this.frustum.intersectsSphere(s.sphere))continue
      const range=s.lod*(low?.52:1)
      const mesh=camera.position.distanceToSquared(s.sphere.center)<range*range?active.near:active.far
      mesh.setMatrixAt(mesh.count++,s.matrix)
    }
    active.upload()
  }
}
