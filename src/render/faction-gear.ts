import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { ArmyManifest } from './army-motion'
import { sightline } from './hero-sightline'
import { uploadUsed } from './buffers'

type Batch = T.InstancedMesh<T.BufferGeometry,T.MeshStandardMaterial>
type Outfit = { id:number; near:Batch; far:Batch; fit:T.Matrix4; vest?:Outfit }
const fittings = [
  // Rest-pose centre, depth offset, uniform scale, asset yaw.
  [1.627,-.059,.443,-Math.PI/2],
  [1.622,-.052,.536,0],
  [1.581,.018,.655,0],
  [1.61,.027,.715,0],
]
const dyes = [0x971d27,0x107d83,0x5384af,0x61213d]
const up = new T.Vector3(0,1,0)
const center = new T.Vector3(), size=new T.Vector3()
const tint = new T.Color(), ivory = new T.Color(1,1,1)

/** Copy only the head and chest rows out of the existing half-float animation palette, once.
 * The other joints remain on the GPU. Avoids CPU skinning or a skeleton per soldier.
 */
export class FactionGear {
  readonly dye = new T.Color(dyes[0])
  readonly rim = new T.Color(0x443122)
  private head:Float32Array
  private chest:Float32Array
  private pose=new T.Matrix4()
  private matrix=new T.Matrix4()
  private active?: Outfit
  private pending?:Promise<void>
  private requested=0
  private nearLimit=18
  constructor(meta:ArmyManifest, buffer:ArrayBuffer, private root:T.Group, private hero:T.Vector3) {
    const half = new Uint16Array(buffer)
    const track=(name:string)=>{
      const values=new Float32Array(meta.rows*12), joint=meta.bones.indexOf(name)
      for(let row=0;row<meta.rows;row++) {
        const p=(row*meta.width+joint*3)*4
        for(let k=0;k<12;k++) values[row*12+k]=T.DataUtils.fromHalfFloat(half[p+k])
      }
      return values
    }
    this.head=track('head')
    this.chest=track('chest')
  }
  private release(set:Outfit){
    if(set.vest)this.release(set.vest)
    for (const b of [set.near,set.far]){
      b.removeFromParent()
      b.dispose()
      b.geometry.dispose()
      b.material.map?.dispose()
      b.material.metalnessMap?.dispose()
      b.material.dispose()
    }
  }
  select(id:number) {
    if(id===this.requested && this.pending) return this.pending
    this.requested=id
    this.dye.set(dyes[id-1] ?? dyes[0])
    this.rim.setHex([0x443122,0x326d6a,0x7892ae,0xffa240][id-1]??0x443122)
    if(this.active?.id===id) return this.pending=Promise.resolve()
    if(this.active)this.release(this.active)
    this.active=undefined
    return this.pending=this.load(id).catch(error=>{
      if(id===this.requested)this.requested=0
      console.warn('진영 투구를 불러오지 못해 기본 투구로 계속합니다.',error)
    })
  }
  private async load(id:number) {
    const [helm,body]=await Promise.allSettled([this.piece(id,'helm'),this.piece(id,'vest')])
    if(helm.status==='rejected') {
      if(body.status==='fulfilled')this.release(body.value)
      throw helm.reason
    }
    const kit=helm.value
    if(body.status==='fulfilled')kit.vest=body.value
    else console.warn('진영 갑옷을 불러오지 못해 기본 상의로 계속합니다.',body.reason)
    if(this.requested!==id)return this.release(kit)
    this.active=kit
    this.root.add(kit.near,kit.far)
    if(kit.vest)this.root.add(kit.vest.near,kit.vest.far)
  }
  private async piece(id:number,kind:'helm'|'vest'):Promise<Outfit> {
    const response=await fetch(import.meta.env.BASE_URL+'assets/campaign/'+kind+id+'.glb',{signal:AbortSignal.timeout(20000)})
    if(!response.ok)throw Error('Missing equipment '+id+' '+kind)
    const part=await new GLTFLoader().parseAsync(await response.arrayBuffer(),'')
    const [y,z,scale,yaw]=fittings[id-1]
    const batch=(label:string)=>{
      const model=part.scene.getObjectByName(label)
      if(!(model instanceof T.Mesh) || !(model.material instanceof T.MeshStandardMaterial))throw Error('Invalid helmet LOD')
      const mat=model.material
      mat.customProgramCacheKey=()=> 'faction/helm'
      mat.onBeforeCompile=shader=>{
        shader.uniforms.armyHero={value:this.hero}
        shader.uniforms.rimLight={value:this.rim}
        shader.fragmentShader='uniform vec3 armyHero,rimLight;\n'+shader.fragmentShader
          .replace('#include <map_fragment>',sightline+'\n#include <map_fragment>')
          .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
            float edge=pow(max(0.,1.-abs(dot(normal,normalize(vViewPosition)))),3.);
            totalEmissiveRadiance+=diffuseColor.rgb*(.105+.48*edge)+rimLight*(.013+.56*edge);`)
      }
      mat.color.multiplyScalar((id===4?1.62:1.16)*(kind==='vest'?1.38:1))
      mat.envMapIntensity=1.45
      const mesh=new T.InstancedMesh(model.geometry,mat,1024)
      mesh.name=kind+'-'+label
      mesh.setColorAt(0,ivory)
      mesh.instanceColor!.setUsage(T.DynamicDrawUsage)
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
      mesh.count=0
      mesh.visible=false
      mesh.frustumCulled=false
      return mesh
    }
    const near=batch('near'), far=batch('far')
    near.geometry.computeBoundingBox()
    near.geometry.boundingBox!.getCenter(center)
    const fit=new T.Matrix4().makeRotationAxis(up,kind==='helm'?yaw:0)
    if(kind==='helm')fit.scale(new T.Vector3(scale,scale,scale)).setPosition(0,y,z)
    else {
      near.geometry.boundingBox!.getSize(size)
      fit.scale(new T.Vector3(.652/size.x,.552/size.y,.427/size.z)).setPosition(0,1.202,.008)
    }
    fit.multiply(new T.Matrix4().makeTranslation(-center.x,-center.y,-center.z))
    return {near,far,fit,id}
  }
  get ready(){return this.active?.id ?? 0}
  begin(tier?:string){
    if (!this.active)return
    this.nearLimit=tier==='low'?5:tier==='medium'?14:24
    this.active.near.count=this.active.far.count=0
    if(this.active.vest)this.active.vest.near.count=this.active.vest.far.count=0
  }
  add(root:T.Matrix4,row:number,close:boolean,kind:string,id:number,elite=0,flash=0) {
    const set=this.active
    // Keep ranged hoods, drums, powder packs and the berserker's horns identifiable.
    if(!set || (!elite && (kind==='grunt'?id%5<2:kind!=='pike'&&kind!=='charger'&&kind!=='shield'))) return false
    tint.copy(ivory)
    if(elite) tint.setHex(elite).multiplyScalar(1.8).addScalar(.54)
    if(flash)tint.multiplyScalar(1+Math.abs(flash)*2)
    if(set.vest && (elite>0 || kind!=='grunt' || id%5>=3))this.place(set.vest,root,this.chest,row,close)
    return this.place(set,root,this.head,row,close)
  }
  private place(set:Outfit,root:T.Matrix4,track:Float32Array,row:number,close:boolean) {
    const batch=close && set.near.count<this.nearLimit?set.near:set.far
    if(batch.count>=batch.instanceMatrix.count)return false
    const i=Math.min(track.length-12,Math.max(0,Math.floor(row)*12))
    const j=Math.min(track.length-12,i+12)
    const t=row-Math.floor(row), m=this.pose.elements
    for(let k=0;k<12;k++){
      // The palette stores three rows of four coefficients. Matrix4 stores columns.
      m[(k%4)*4+(k>>2)] = track[i+k]*(1-t)+track[j+k]*t
    }
    this.matrix.multiplyMatrices(root,this.pose).multiply(set.fit)
    batch.setColorAt(batch.count,tint)
    batch.setMatrixAt(batch.count++,this.matrix)
    return true
  }
  finish() {
    if(!this.active)return 0
    return this.flush(this.active)+(this.active.vest?this.flush(this.active.vest):0)
  }
  private flush(set:Outfit){
    let calls=0
    for(const mesh of [set.near,set.far]){
      mesh.visible=mesh.count>0
      if(mesh.count){
        uploadUsed(mesh.instanceMatrix,mesh.count)
        uploadUsed(mesh.instanceColor!,mesh.count)
        calls++
      }
    }
    return calls
  }
}
