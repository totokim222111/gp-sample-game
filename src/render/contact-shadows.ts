import * as T from 'three'
import type { Game } from '../core/game'
import type { Vec } from '../core/math'
import { uploadUsed } from './buffers'

/** Short soft contact shadows keep feet and heavy objects grounded on bright ice
 * and when mobile shadow maps are off. No depth texture, lighting or readback. */
export class ContactShadows {
  private mesh:T.InstancedMesh
  private pose=new T.Matrix4()
  constructor(scene:T.Scene) {
    const mat=new T.ShaderMaterial({
      transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
      vertexShader:`
        varying vec2 local;
        varying float shade;
        void main(){
          local=position.xy*2.;
          shade=instanceMatrix[1].y;
          gl_Position=projectionMatrix*viewMatrix*instanceMatrix*vec4(position.x,0.,-position.y,1.);
        }`,
      fragmentShader:`
        varying vec2 local;
        varying float shade;
        void main() {
          float r=clamp(1.-dot(local,local),0.,1.);
          gl_FragColor=vec4(.005,.007,.012,r*r*shade);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })
    this.mesh=new T.InstancedMesh(new T.PlaneGeometry(1,1),mat,460)
    this.mesh.frustumCulled=false
    this.mesh.renderOrder=-21
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.mesh.name='Contact shadows'
    this.mesh.count=0
    scene.add(this.mesh)
  }
  private stamp(p:Vec,r:number,opacity:number,prev=p,t=1){
    if(this.mesh.count===this.mesh.instanceMatrix.count||opacity<.018)return
    this.pose.makeScale(r*2.24,opacity,r*1.87)
    this.pose.setPosition(prev.x+(p.x-prev.x)*t,.009,prev.z+(p.z-prev.z)*t)
    this.mesh.setMatrixAt(this.mesh.count++,this.pose)
  }
  update(g:Game,t:number) {
    this.mesh.count=0
    const p=g.player
    this.stamp(p.pos,.99,.73,p.prev,t)
    for(const e of g.enemies) {
      if(e.hp<=0)continue
      const h=Math.max(0,e.height)
      const alpha=1/(1+2.7*h)
      this.stamp(e.pos,Math.max(.81,e.radius*1.81),.68*alpha,e.prev,t)
      if(g.stage.id===3)this.stamp(e.pos,Math.max(.53,e.radius*1.15),.88*alpha,e.prev,t)
    }
    for(const b of g.bosses)for(const part of b.bodies())this.stamp(part.pos,part.radius*1.61,.66/(1+b.height+b.elevation))
    for(const prop of g.objects.items)if(prop.alive)this.stamp(prop.pos,1.25,.94)
    for(const c of g.columns)this.stamp(c.pos,c.hp>0?2.35:1.3,.88)
    uploadUsed(this.mesh.instanceMatrix,this.mesh.count)
  }
}
