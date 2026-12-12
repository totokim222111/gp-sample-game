import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { fetchAsset } from './asset-fetch'
import { uploadUsed } from './buffers'

export function disposeBranch(root:T.Object3D){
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

export type DetailBatch = T.InstancedMesh<T.BufferGeometry,T.MeshStandardMaterial>
/** Each campaign model has two independently baked materials. Centre both
 * levels on the same bounds to keep the base planted during a change. */
export async function campaignModel(stem:string,id:number,count:number) {
  const payload=await fetchAsset('campaign/'+stem+id+'.glb',{gzip:false})
  const {scene}=await new GLTFLoader().parseAsync(payload,'')
  const root=new T.Group()
  root.name=stem+'-'+id
  function batch(tag:string){
    const model=scene.getObjectByName(tag)
    if(!(model instanceof T.Mesh)||!(model.material instanceof T.MeshStandardMaterial)) {
      disposeBranch(scene)
      throw new Error(root.name+' missing '+tag)
    }
    const group:DetailBatch=new T.InstancedMesh(model.geometry,model.material,count)
    group.count=0
    group.frustumCulled=false
    group.visible=false
    group.instanceMatrix.setUsage(T.DynamicDrawUsage)
    group.name=root.name+'-'+tag
    root.add(group)
    return group
  }
  const near=batch('near'),far=batch('far')
  near.geometry.computeBoundingBox()
  const bounds=near.geometry.boundingBox!
  const center=bounds.getCenter(new T.Vector3())
  const size=bounds.getSize(new T.Vector3())
  const reset=()=>near.count=far.count=0
  const upload=()=>{
    for(const b of [near,far]){
      b.visible=b.count>0
      uploadUsed(b.instanceMatrix,b.count)
      if(b.instanceColor)uploadUsed(b.instanceColor,b.count)
    }
  }
  return {near,far,root,size,center,reset,upload}
}

export type CampaignModel=Awaited<ReturnType<typeof campaignModel>>
