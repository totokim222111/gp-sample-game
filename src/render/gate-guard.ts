import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

/** The gate sentinels face the courtyard. Geometry is shared by the matching pair. */
export async function gateGuard(root:T.Group) {
  const asset = await new GLTFLoader().loadAsync(import.meta.env.BASE_URL+'assets/campaign/mark1.glb')
  const guard = asset.scene.getObjectByName('near')
  if(!(guard instanceof T.Mesh))throw Error('Missing gate sentinels')
  const box=new T.Box3().setFromObject(guard)
  const size=box.getSize(new T.Vector3()), pivot=box.getCenter(new T.Vector3())
  const armor=guard.material as T.MeshStandardMaterial
  armor.roughness=.76
  armor.metalness=.25
  armor.envMapIntensity=.91
  armor.color.setRGB(1.32,1.21,1.09)
  armor.emissiveMap=armor.map
  armor.emissive.setRGB(.105,.044,.02)
  const pair=new T.InstancedMesh(guard.geometry,armor,2)
  pair.name='Gate sentinels'
  const plinth = new T.InstancedMesh(new T.CylinderGeometry(1,1.085,1,12),
    new T.MeshStandardMaterial({color:0x403331,roughness:.88}),2)
  for(const [i,side] of [-1,1].entries()) {
    const scale=9.9/size.y
    plinth.setMatrixAt(i,new T.Matrix4().makeRotationY(Math.PI+side*.19)
      .scale(new T.Vector3(4.44,.7,1.72)).setPosition(8.6*side,.31,45.9))
    const pose=new T.Matrix4().makeRotationY(Math.PI+side*.19)
      .scale(new T.Vector3(scale,scale,scale*.52))
      .setPosition(8.6*side,.44,45.75)
      .multiply(new T.Matrix4().makeTranslation(-pivot.x,-box.min.y,-pivot.z))
    pair.setMatrixAt(i,pose)
  }
  root.add(pair,plinth)
}
