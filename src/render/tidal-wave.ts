import * as T from 'three'
import type { Omen } from '../combat/region-combat'
import { uploadUsed } from './buffers'

const vertex=`
  attribute vec2 state;
  varying vec3 eye;
  varying vec4 flow;
  varying vec2 local;
  void main(){
    float side=position.x*2., lane=position.y+.5, t=state.x;
    float z=lane*length(instanceMatrix[2].xyz), x=side*1.4;
    float phase=3.84*z-t*.49+sin(x*1.6+z*.72)*.85;
    float crest=.48+.34*sin(phase)+.17*sin(phase*1.48+1.4*cos(x*2.64));
    float bank=smoothstep(.48,.99,abs(side));
    float rolling=.49+.37*sin(phase*.48+x*1.74)+.12*cos(z*4.6+side*4.-t*.54);
    float swing=smoothstep(0.,5.,t)*(1.-smoothstep(10.,28.,t));
    float y=(.07+(.16+.58*bank)*rolling+.33*crest)*swing;
    float l=lane+.005*cos(phase)*swing;
    vec4 world=instanceMatrix*vec4(position.x,y,l,1.);
    vec4 view=viewMatrix*world;
    gl_Position=projectionMatrix*view;
    eye=view.xyz;
    local=vec2(side,lane);
    flow=vec4(crest,y+bank*.14,z-t*.28,state.y*swing);
  }
`
const fragment=`
  varying vec3 eye;
  varying vec4 flow;
  varying vec2 local;
  void main(){
    float x=local.x, z=flow.z;
    vec3 n=normalize(cross(dFdx(eye),dFdy(eye)));
    float edge=pow(max(0.,1.-abs(dot(normalize(eye),n))),2.);
    float a=sin(z*13.+sin(x*9.+z*1.5)*2.)+sin(z*24.6+x*32.);
    float b=sin(x*44.+z*3.4+sin(z*4.)*2.)*.5+sin(x*26.-z*3.);
    float foam=smoothstep(.64,1.15,flow.y*.62+flow.x*.52+.13*a+.16*b);
    foam=max(foam,smoothstep(.91,.995,abs(x))*.46);
    float light=dot(n,normalize(vec3(.51,.66,.71)));
    vec3 deep=mix(vec3(.008,.085,.11),vec3(.025,.45,.52),flow.x);
    vec3 water=mix(deep,vec3(.12,.48,.68),clamp(.7*edge+.32*light,0.,1.));
    vec3 color=mix(water,vec3(.89,1.14,1.27),foam);
    color+=vec3(.54,.81,.93)*smoothstep(.91,1.,light+.034*a);
    float alpha=.32+.44*foam+.075*edge;
    gl_FragColor=vec4(color,alpha*flow.w*smoothstep(0.,.055,local.y)*(1.-smoothstep(.94,1.,local.y)));
    #include <colorspace_fragment>
  }
`

export class TidalWave{
  private state=new T.InstancedBufferAttribute(new Float32Array(2*6),2).setUsage(T.DynamicDrawUsage)
  private mesh=new T.InstancedMesh(new T.PlaneGeometry(1,1,22,132),new T.ShaderMaterial({
    transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
    vertexShader:vertex,fragmentShader:fragment,
  }),6)
  private stamp=new T.Object3D()
  constructor(scene:T.Scene){
    this.mesh.geometry.setAttribute('state',this.state)
    this.mesh.frustumCulled=false
    this.mesh.name='Flood'
    this.mesh.renderOrder=7
    this.mesh.visible=false
    scene.add(this.mesh)
  }
  reset(){this.mesh.visible=false;this.mesh.count=0}
  add(mark:Omen,age:number,strength:number){
    if(age>=28 || this.mesh.count>=6)return
    const {pos,yaw,area}=mark
    const o=this.stamp
    o.position.set(pos.x,.05,pos.z)
    o.rotation.set(0,yaw,0)
    o.scale.set(area.width,1,area.reach)
    o.updateMatrix()
    this.mesh.setMatrixAt(this.mesh.count,o.matrix)
    this.state.setXY(this.mesh.count++,age,strength)
  }
  upload(){
    this.mesh.visible=this.mesh.count>0
    uploadUsed(this.mesh.instanceMatrix,this.mesh.count)
    uploadUsed(this.state,this.mesh.count)
  }
}
