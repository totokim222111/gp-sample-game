import * as T from 'three'
import { Random } from '../core/math'
import type { Quality } from './quality'

/** An unbroken camera-relative volume. World-space paths wrap only at the edges of the storm.
 * All snow, embers, mist droplets and fireflies share a single instanced draw.
 */
export class Weather {
  private clock={value:0}
  private region={value:1}
  private intensity={value:0}
  private eye={value:new T.Vector3()}
  private geometry=new T.InstancedBufferGeometry()
  private field:T.Mesh
  constructor(root:T.Scene) {
    const rng=new Random(90537),seed=new Float32Array(1100*4)
    for(let i=0;i<seed.length;i++)seed[i]=rng.next()
    const plane=new T.PlaneGeometry()
    this.geometry.index=plane.index
    this.geometry.setAttribute('position',plane.getAttribute('position'))
    this.geometry.setAttribute('uv',plane.getAttribute('uv'))
    this.geometry.setAttribute('seed',new T.InstancedBufferAttribute(seed,4))
    const material=new T.ShaderMaterial({
      uniforms:{clock:this.clock,region:this.region,intensity:this.intensity,eye:this.eye},
      depthWrite:false,transparent:true,
      vertexShader:`
        attribute vec4 seed;
        uniform float clock,region,intensity;
        uniform vec3 eye;
        varying vec4 tint;
        varying vec2 mote;
        void main(){
          mote=uv*2.-1.;
          float r=seed.w;
          bool snow=region==3.;
          bool water=region==2.;
          float spark=step(.39,r);
          vec3 speed=snow?vec3(2.1+1.7*intensity,-1.2-r*.98,.35):water?vec3(-.25,.32+r*.55,.32):vec3(-.65-r*1.3,.49+r*.42,.16);
          float t=clock+seed.x*53.;
          vec3 p=vec3(seed.xyz)*vec3(32.,10.,32.)+speed*t;
          p.x+=.38*sin(1.85*t+seed.y*23.);
          p.z+=.42*cos(1.62*t);
          p.y+=.16*sin(3.*t);
          vec3 s=vec3(32.,10.,32.);
          vec3 d=mod(p-eye+s*.5,s)-s*.5;
          vec3 w=eye+d;
          float a=smoothstep(0.,.12,w.y)*(1.-smoothstep(.74,.995,max(length(d.xz)/16.,abs(d.y)/5.)));
          vec4 view=modelViewMatrix*vec4(w,1.);
          float visible=a*smoothstep(1.6,4.,-view.z);
          vec2 drift=(mat3(viewMatrix)*speed).xy;
          vec2 dir=normalize(drift+vec2(.001));
          vec2 dims=vec2(.028+r*.04,snow?.045+r*.056:.045+r*.089);
          if(water)dims=vec2(.045+r*.061);
          view.xy+=mat2(dir.y,-dir.x,dir.x,dir.y)*(dims*position.xy);
          float glint=.6+.4*sin(3.*t+seed.y*6.);
          tint=vec4(mix(vec3(.39,.25,.15),vec3(4.9,1.12,.17)*(.58+glint*.42),spark),visible*(.45+glint*.42));
          if(snow)tint=vec4(vec3(1.24,1.51,1.87),visible*(.55+.26*glint));
          if(water)tint=vec4(vec3(.2,2.9,2.15),visible*glint*.91);
          gl_Position=projectionMatrix*view;
        }
      `,
      fragmentShader:`
        varying vec4 tint;
        varying vec2 mote;
        void main(){
          float d=dot(mote,mote);
          float mask=(1.-smoothstep(.0,.97,d))*(.96-.6*d);
          if(mask*tint.w<.015)discard;
          gl_FragColor=vec4(tint.rgb,mask*tint.w);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    })
    this.field=new T.Mesh(this.geometry,material)
    this.field.frustumCulled=false
    this.field.name='Battlefield weather'
    this.field.renderOrder=2
    root.add(this.field)
  }
  update(dt:number,cam:T.Camera,id:number,act:number,tier:Quality,amount:number){
    this.clock.value+=Math.min(dt,.1)
    this.eye.value.copy(cam.position)
    this.region.value=id
    this.intensity.value+=(Math.min(act-1,2)*.5-this.intensity.value)*(1-Math.exp(-dt*1.7))
    const base=[0,310,310,910,620][id]??270
    const density=(tier==='low'?.5:tier==='medium'?.8:1)*amount
    this.geometry.instanceCount=Math.min(1100,Math.round(density*base*(1+.26*this.intensity.value)))
    this.field.visible=this.geometry.instanceCount>0
  }
}
