import * as T from 'three'
import { TidalWave } from './tidal-wave'
import type { Game } from '../core/game'
import { offset, type Vec } from '../core/math'
import { uploadUsed } from './buffers'

const vertex=`
  attribute vec4 signature;
  varying vec3 location;
  varying vec3 eye;
  flat varying vec4 effect;
  void main(){
    effect=signature;
    location=position;
    if(signature.x==4.){
      float bend=sin(location.z*5.+location.x*2.+signature.w);
      location.x+=.24*bend;
      location.z+=.31*cos(location.x*3.+signature.w);
      location.y*=.84+.24*bend;
    }
    vec4 p=instanceMatrix*vec4(location,1.);
    vec4 cameraSpace=viewMatrix*p;
    eye=cameraSpace.xyz;
    gl_Position=projectionMatrix*cameraSpace;
  }
`
const fragment=`
  varying vec3 location;
  varying vec3 eye;
  flat varying vec4 effect;
  void main(){
    vec3 N=normalize(cross(dFdx(eye),dFdy(eye)));
    float h=clamp(location.y,0.,1.);
    float rim=pow(max(0.,1.-abs(dot(N,normalize(eye)))),2.);
    float lit=max(dot(N,normalize(vec3(-.51,.57,.63))),0.);
    float facet=dot(N,vec3(.18,.13,.34));
    float glow=effect.z;
    vec3 col;
    float opacity=1.;
    if(effect.x==3.){
      col=mix(vec3(.019,.096,.32),vec3(.21,.82,1.46),.46*lit+.34*rim+.42*h+facet*.38);
      col+=vec3(.66,.9,1.)*(smoothstep(.78,.99,h)+.57*rim+pow(lit,14.));
      float vein=1.-smoothstep(.01,.052,abs(sin(location.x*4.1+location.z*8.7+sin(h*11.)*.3+h*2.7)));
      col+=vein*vec3(.26,.42,.45);
      opacity=.76;
    } else if(effect.x==2.){
      float foam=smoothstep(.61,.96,h+facet*.43);
      col=mix(vec3(.018,.29,.4),vec3(.37,1.28,1.77),rim+foam);
      col+=vec3(.58,1.,1.)*lit*lit;
      opacity=.38+rim*.47+foam*.29;
    } else {
      float slag=sin(location.z*9.+location.x*4.1+h*8.+effect.w)+.21*sin(h*29.+location.z*19.);
      float seam=1.-smoothstep(.015,.19,abs(slag+facet));
      float lava=clamp(.49-h*1.14+.86*seam,0.,1.);
      col=vec3(.042,.019,.016)*(.57+lit)+vec3(1.51,.12,.013)*lava;
      col+=vec3(1.0,.52,.01)*pow(lava,6.)+vec3(.29,.08,.024)*rim;
    }
    col*=.79+glow*.47;
    gl_FragColor=vec4(col,opacity*effect.y);
    #include <colorspace_fragment>
  }
`

function spire(){
  const verts:number[]=[],faces:number[]=[]
  for(let j=0;j<3;j++){
    for(let k=0;k<6;k++){
      const angle=k*Math.PI/3+j*.08
      const r=j===2?.055:j===1?.94:.77
      verts.push(r*Math.sin(angle)+(j===2?.34:0),j===2?1:j===1?.57+.12*Math.sin(k*5.2):-.07,r*Math.cos(angle))
      if(!j)continue
      const a=j*6+k,b=j*6+(k+1)%6
      faces.push(a-6,b-6,a,b-6,b,a)
    }
  }
  faces.push(12,13,14,12,14,15,12,15,16,12,16,17)
  const geo=new T.BufferGeometry()
  geo.setIndex(faces)
  geo.setAttribute('position',new T.Float32BufferAttribute(verts,3))
  return geo
}

const stamp=new T.Object3D()
const cap=192
/** One draw for all erupting facets, sized from the same circles, rings and
 * jets that were telegraphed. Damage happens once at eruption, never on fade. */
export class RealmFx {
  private waves:TidalWave
  private signature=new T.InstancedBufferAttribute(new Float32Array(cap*4),4).setUsage(T.DynamicDrawUsage)
  private mesh=new T.InstancedMesh(spire(),new T.ShaderMaterial({vertexShader:vertex,fragmentShader:fragment,
    transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true}),cap)
  constructor(scene:T.Scene){
    this.waves=new TidalWave(scene)
    this.mesh.geometry.setAttribute('signature',this.signature)
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.mesh.frustumCulled=false
    this.mesh.name='Elemental eruptions'
    this.mesh.renderOrder=8
    this.mesh.count=0
    this.mesh.visible=false
    scene.add(this.mesh)
  }
  private add(p:Vec,y:number,k:number,width:number,height:number,tilt:number,realm:number,alpha:number,glow:number){
    const m=this.mesh
    if(m.count>=cap||height<=.012 || alpha<.01)return
    stamp.position.set(p.x,y,p.z)
    stamp.scale.set(width,height,width*.82)
    stamp.rotation.set(tilt,k,0,'YXZ')
    stamp.updateMatrix()
    this.signature.setXYZW(m.count,realm,alpha,glow,k)
    m.setMatrixAt(m.count++,stamp.matrix)
  }
  update(g:Game,alpha:number,strength:number,low:boolean){
    this.mesh.count=0
    this.mesh.visible=false
    this.waves.reset()
    const region=g.regions,actor=region.owner
    if(!strength || (!actor && !region.after.length))return
    const intensity=Math.min(1,strength)
    if(actor && region.marks.length){
      const r=actor.radius+.74,t=region.progress
      const h=actor.kind==='boss'?2.15:1.39
      for(let k=0;k<6;k++){
        const a=k*Math.PI/3+(g.tick+alpha)*.032
        this.add(offset(actor.pos,a,r),h+.14*Math.cos(a*2)+t*.42,a,.09+.05*t,.31+.21*t,-.29,g.stage.id,intensity*.86,t)
      }
    }
    for(const m of region.after){
      const age=g.tick+alpha-m.born
      const {area,realm,pos}=m
      if(area.shape==='box'){this.waves.add(m,age,intensity);continue}
      const ring=area.shape==='ring'
      const count=Math.ceil((ring?area.reach*7:area.reach*(realm===4?6:8))*(low?.61:1))
      for(let i=0;i<count;i++){
        const random=(i*.618034+.072)%1
        const a=i*2.399963, reach=area.reach
        const along=i/count
        const radius=ring?reach-area.width*(.17+.67*random):Math.sqrt(along)*reach*.91
        const p=offset(pos,a,radius)
        const progress=age-4.5*random
        const life=realm===3?35:23
        if(progress<=0||progress>=life)continue
        const up=Math.min(1,progress/(realm===3?6:4))
        const tail=1-Math.max(0,(progress/life-.36)/.64)**2
        const height=(realm===3?1.36:1.05)*(.38+random)*up*tail
        this.add(p,0,a,(.18+random*.22)*(low?1.25:1)*tail,height,.05+.45*random,realm,
          intensity*tail,1-up+.37*tail)
      }
    }
    this.waves.upload()
    const n=this.mesh.count
    this.mesh.visible=n>0
    uploadUsed(this.signature,n)
    uploadUsed(this.mesh.instanceMatrix,n)
  }
}
