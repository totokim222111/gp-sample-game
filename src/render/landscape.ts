import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { fetchAsset } from './asset-fetch'
import { causeway } from './causeway'
import { outerWard } from './masonry'
import { spillways, groundFog } from './spillways'
import { Skyline } from './skyline'

export const atmospheres:Record<number,{fog:number;density:number;ambient:number;fill:number;sun:number;strength:number;env:number}>={
  2:{fog:0x608f96,density:.0092,ambient:0x92cbc8,fill:1.3,sun:0xffdaa0,strength:6.2,env:.53},
  3:{fog:0x91acc8,density:.0079,ambient:0xa2bfe9,fill:1.18,sun:0xffc48c,strength:6,env:.59},
  4:{fog:0x904738,density:.0089,ambient:0xbda1cf,fill:1.01,sun:0xff7045,strength:8.9,env:.42},
}
const name=(id:number,path:string,ext='webp')=>'campaign/'+path+id+'.'+ext
const image=async(id:number,stem:string)=>{
  const bytes=await fetchAsset(name(id,stem),{gzip:false})
  const object=URL.createObjectURL(new Blob([bytes],{type:'image/webp'}))
  try {
    const t=await new T.TextureLoader().loadAsync(object)
    t.colorSpace=stem==='floor'?T.SRGBColorSpace:T.NoColorSpace
    t.wrapS=t.wrapT=T.RepeatWrapping
    t.anisotropy=4
    return t
  } finally {URL.revokeObjectURL(object)}
}

/** Start only after choosing the map. The large landmark and the portable surface maps
 * are independent, so a failed landmark never sends the player back to the old arena. */
async function monument(id:number,progress:(x:number)=>void) {
  const payload=await fetchAsset(name(id,'highmark','glb'),{
    gzip:false,progress:(n,max)=>{if(max)progress(n/max)},
  })
  const gltf=await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(payload,'')
  const g=gltf.scene
  const bounds=new T.Box3().setFromObject(g,true)
  const center=bounds.getCenter(new T.Vector3()),size=bounds.getSize(new T.Vector3())
  const width=id===2?26:id===3?33:29
  const scale=width/size.x
  const root=new T.Group()
  root.add(g)
  g.position.x-=center.x
  g.position.z-=center.z
  g.position.y-=bounds.min.y
  root.rotation.y=Math.PI
  root.scale.setScalar(scale)
  root.position.set(0,-2.15,49+size.z*scale*.46)
  root.name=['','','Floodgate','Monastery','Imperial Crucible'][id]
  g.traverse(o=>{
    if(!(o instanceof T.Mesh))return
    const m=o.material as T.MeshStandardMaterial
    m.color.multiplyScalar(id===4?1.62:id===2?1.55:1.13)
    m.emissiveMap=m.map
    m.emissive.setHex(id===2?0x4e7774:id===3?0x828ea8:0xff6025)
    m.emissiveIntensity=id===4?.38:.33
    m.metalness=.15
    m.roughness=.84
    m.envMapIntensity=.55
  })
  return root
}

function disposeBranch(root:T.Object3D){
  const mats=new Set<T.Material>(),maps=new Set<T.Texture>(),buffers=new Set<T.BufferGeometry>()
  root.removeFromParent()
  root.traverse(o=>{
    if(!(o instanceof T.Mesh))return
    for(const material of Array.isArray(o.material)?o.material:[o.material])mats.add(material)
    buffers.add(o.geometry)
    if(o instanceof T.InstancedMesh)o.dispose()
  })
  for(const m of mats){
    for(const v of Object.values(m))if(v instanceof T.Texture)maps.add(v)
    m.dispose()
  }
  for(const t of maps){t.dispose();if(t.source.data instanceof ImageBitmap)t.source.data.close()}
  for(const b of buffers)b.dispose()
  root.clear()
}

export class Landscape {
  readonly root=new T.Group()
  readonly clock={
    landTime:{value:0},landAct:{value:0},heroXZ:{value:new T.Vector2()},footMotion:{value:0},
  }
  private floor?:T.Texture
  private detail?:T.Texture
  private disposed=false
  private planted=false
  readonly ready:Promise<void>
  constructor(readonly id:number,sky:Skyline,progress:(p:number)=>void) {
    this.root.name='Campaign '+id
    this.ready=this.build(sky,progress)
  }
  private async build(sky:Skyline,progress:(n:number)=>void) {
    const id=this.id
    const [rock,normals,hero]=await Promise.allSettled([
      image(id,'floor'),image(id,'grain'),monument(id,v=>progress(.09+.85*v)),
    ])
    if(this.disposed){
      if(rock.status==='fulfilled')rock.value.dispose()
      if(normals.status==='fulfilled')normals.value.dispose()
      if(hero.status==='fulfilled')disposeBranch(hero.value)
      return
    }
    if(hero.status==='fulfilled')this.root.add(hero.value)
    else console.warn('전장 상징물 로딩 실패',hero.reason)
    if(rock.status==='fulfilled')this.floor=rock.value
    if(normals.status==='fulfilled')this.detail=normals.value
    if(this.floor&&this.detail){
      this.root.add(causeway(id,this.floor,this.detail,this.clock,sky))
    }else{
      const plane=new T.Mesh(new T.CircleGeometry(47.1,144).rotateX(-Math.PI/2),
        new T.MeshStandardMaterial({color:this.floor?0xffffff:atmospheres[id].fog,map:this.floor??null,roughness:.8}))
      this.floor?.repeat.setScalar(15)
      plane.receiveShadow=true
      this.root.add(plane)
      console.warn('지면 재질을 모두 받지 못해 단순 재질을 사용합니다.')
    }
    if(!this.floor){
      const flat=new T.DataTexture(new Uint8Array([101,101,101,255]),1,1)
      flat.needsUpdate=true
      this.floor=flat
    }
    outerWard(this.root,id,this.floor,this.clock)
    spillways(this.root,id,this.clock)
    groundFog(this.root,id,this.clock)
    progress(1)
  }
  update(dt:number,p:T.Vector3,act:number) {
    const {landTime,landAct,heroXZ,footMotion}=this.clock
    landTime.value+=Math.min(dt,.08)
    landAct.value+=((Math.min(3,act)-1)*.5-landAct.value)*(1-Math.exp(-dt*.4))
    const speed=this.planted?Math.hypot(heroXZ.value.x-p.x,heroXZ.value.y-p.z)/Math.max(.0001,dt):0
    this.planted=true
    footMotion.value+=(Math.min(1,speed*.21)-footMotion.value)*(1-Math.exp(-dt*6))
    heroXZ.value.set(p.x,p.z)
  }
  dispose(){
    this.disposed=true
    disposeBranch(this.root)
    this.floor?.dispose()
    this.detail?.dispose()
  }
}
