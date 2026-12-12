import * as T from 'three'
import { uploadUsed } from './buffers'
import type { Enemy } from '../entities/enemy'
import { spirits } from '../data/apparitions'

/** A narrowing helix flows out of each spirit. Three camera-facing silk strips
 * share a single draw call with the rest of the pack, even during a charge. */
export class Manes {
  private geo=new T.InstancedBufferGeometry()
  private point=this.attribute('anchor')
  private spin=this.attribute('motion')
  private color=this.attribute('ink')
  private mesh:T.Mesh<T.InstancedBufferGeometry,T.ShaderMaterial>
  private attribute(name:string){
    const a=new T.InstancedBufferAttribute(new Float32Array(4*64),4).setUsage(T.DynamicDrawUsage)
    this.geo.setAttribute(name,a)
    return a
  }
  constructor(scene:T.Scene){
    const v:number[]=[],indices:number[]=[]
    for(let h=0;h<3;h++)for(let j=0;j<=16;j++){
      const i=v.length/3
      v.push(j/16,-1,h,j/16,1,h)
      if(j<16)indices.push(i,i+1,i+2,i+2,i+1,i+3)
    }
    this.geo.setIndex(indices)
    this.geo.setAttribute('position',new T.Float32BufferAttribute(v,3))
    this.geo.instanceCount=0
    this.mesh=new T.Mesh(this.geo,new T.ShaderMaterial({
      transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
      blending:T.AdditiveBlending,
      vertexShader:`
        attribute vec4 anchor, motion, ink;
        varying vec4 tint;
        varying vec2 local;
        void main(){
          float t=position.x, side=position.y, lane=position.z;
          vec3 ahead=vec3(motion.x,0.,motion.y);
          vec3 right=vec3(motion.y,0.,-motion.x);
          float phase=motion.z+2.0944*lane-t*5.6;
          vec3 curl=right*cos(phase)+vec3(0.,sin(phase),0.);
          vec3 center=anchor.xyz+curl*(.52+.19*sin(t*3.14159)-.38*t)
            -ahead*(t*motion.w+.13)+vec3(0.,(.43+.23*sin(phase*1.5))*t*t,0.);
          vec4 cameraPos=viewMatrix*vec4(center,1.);
          vec2 across=(viewMatrix*vec4(curl*.65+right*.39,0.)).xy;
          cameraPos.xy+=normalize(across+vec2(.0005))*side*(.13+.065*lane+.09*anchor.w)*(1.-.78*t);
          gl_Position=projectionMatrix*cameraPos;
          tint=ink;
          local=vec2(t,side);
        }`,
      fragmentShader:`
        varying vec4 tint;
        varying vec2 local;
        void main(){
          float a=max(0.,1.-abs(local.y));
          float line=a*a*.64+.8*pow(a,9.);
          float trail=smoothstep(0.,.14,local.x)*(1.-smoothstep(.26,1.,local.x));
          gl_FragColor=vec4(tint.rgb,tint.a*line*trail);
          #include <colorspace_fragment>
        }`,
    }))
    this.mesh.frustumCulled=false
    this.mesh.visible=false
    this.mesh.renderOrder=6
    scene.add(this.mesh)
  }
  reset(){this.geo.instanceCount=0}
  add(e:Enemy,pos:T.Vector3,wind:number){
    if(!e.spirit || this.geo.instanceCount>=64)return
    const i=this.geo.instanceCount++,s=spirits[e.spirit]
    const tint=base.setHex(s.tint)
    const rush=e.state==='active'||(e.spirit===3&&wind>.66)
    this.point.setXYZW(i,pos.x,pos.y,pos.z,wind)
    this.spin.setXYZW(i,Math.sin(e.yaw),Math.cos(e.yaw),e.motionClock*.076+e.id,(rush?3.9:1.88)+wind*.34)
    this.color.setXYZW(i,tint.r*1.75,tint.g*1.75,tint.b*1.75,.48+wind*.33)
  }
  upload(){
    const count=this.geo.instanceCount
    this.mesh.visible=count>0
    if(count)for(const a of [this.point,this.spin,this.color])uploadUsed(a,count)
  }
}
const base=new T.Color()
