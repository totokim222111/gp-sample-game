import * as T from 'three'
import { Random } from '../core/math'

/** Camera-facing flame, smoke and cinder quads share a single transparent draw. */
export class Atmosphere {
  private time = {value:0}
  private particles: T.Mesh
  private gate = new T.PointLight(0xff792d,45,24,2)
  private torch = new T.PointLight(0xff913c,12,9,2)
  private torches: T.Vector3[] = []
  constructor(scene: T.Scene) {
    const rng = new Random(716)
    const offsets: number[] = [], params: number[] = []
    const add = (x:number,y:number,z:number,type:number,size:number) => {
      offsets.push(x,y,z)
      params.push(type,size,rng.next(),rng.next())
    }
    for (const i of [0,9,21,31,42,50,58,68]) {
      const a = i*Math.PI/36, x=Math.cos(a)*46.70, z=-Math.sin(a)*46.70
      this.torches.push(new T.Vector3(x,4.43,z))
      for(let j=0;j<3;j++) add(x+j*.075,4.44,z,0,.68+j*.13)
      for(let j=0;j<3;j++) add(x,5,z,1,.9)
    }
    for(let i=0;i<47;i++) {
      const x=(rng.next()-.5)*10, z=50+rng.next()*8
      add(x,.05,z,0,.80+rng.next()*3.4)
    }
    for (const [x,z] of [[-14,63],[19,70]]) {
      for(let i=0;i<8;i++) add(x+(rng.next()-.5)*4,9+rng.next()*2,z,0,2.1+rng.next()*1.9)
      for(let i=0;i<12;i++) add(x,10,z,1,5+rng.next()*3)
    }
    for(let i=0;i<68;i++) add((rng.next()-.5)*9,.8,49+rng.next()*7,4,.024+rng.next()*.041)
    for(let i=0;i<32;i++) add((rng.next()-.5)*5,1.2,53+rng.next()*7,1,4+rng.next()*5)
    for(let i=0;i<12;i++) add(46,5,-29,1,5.8)
    for(let i=0;i<3;i++) add(-3+i*2,3.7,46+i*.4,3,4)
    for(let i=0;i<155;i++) add((rng.next()-.5)*80,rng.next()*8,(rng.next()-.5)*80,2,.013+rng.next()*.032)
    const plane = new T.PlaneGeometry()
    const geo=new T.InstancedBufferGeometry()
    geo.index=plane.index
    geo.attributes.position=plane.attributes.position
    geo.attributes.uv=plane.attributes.uv
    // A shorter instance range must still include torchlight, gate smoke and airborne dust.
    const origins:number[] = [], attributes:number[] = []
    for(let pass=0;pass<4;pass++) for(let i=pass;i<params.length/4;i+=4) {
      origins.push(...offsets.slice(i*3,i*3+3))
      attributes.push(...params.slice(i*4,i*4+4))
    }
    geo.setAttribute('origin',new T.InstancedBufferAttribute(new Float32Array(origins),3))
    geo.setAttribute('params',new T.InstancedBufferAttribute(new Float32Array(attributes),4))
    geo.instanceCount=params.length/4
    const mat=new T.ShaderMaterial({
      transparent:true,depthWrite:false,uniforms:{clock:this.time},
      vertexShader:`attribute vec3 origin; attribute vec4 params;
        uniform float clock; varying vec2 vUv; varying vec4 vP;
        void main(){
          vUv=uv; vP=params; vec3 pos=origin; float s=params.y;
          float phase=6.283*params.z; vec2 size=vec2(s);
          if(params.x<.5){size=vec2(1.05*s,s*(1.14+.095*sin(clock*4.1+phase)));pos.y+=size.y*.47;}
          else if(params.x>3.5){float t=fract(clock*(.21+.12*params.w)+params.z);
            pos.y+=t*(2.1+params.w*6.); pos.x+=1.9*t*t+.45*sin(phase+t*7.);
            pos.z+=.41*cos(t*6.+phase);size=vec2(s,s*(1.5+2.*t));vP.w=sin(t*3.14159);}
          else if(params.x<1.5){float t=fract(clock*.085+params.z);pos.y+=t*s*3.;pos.x+=t*t*s*1.35+.18*s*sin(t*7.+phase);size*=.46+t*1.35;vP.w=t;}
          else if(params.x<2.5){pos.x+=2.*sin(clock*.21+phase);pos.y+=sin(clock*.4+phase);pos.z+=cos(clock*.28+phase);}
          else {size=vec2(s*.52,s*2.4);pos.x-=1.7;}
          vec4 view=modelViewMatrix*vec4(pos,1.);
          view.xy+=position.xy*size;
          if(params.x>2.5 && params.x<3.5)view.x-=position.y*2.1;
          gl_Position=projectionMatrix*view;
        }`,
      fragmentShader:`uniform float clock; varying vec2 vUv; varying vec4 vP;
        float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
        float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
          return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
        float billow(vec2 p){return .57*noise(p)+.29*noise(p*2.07+11.2)+.14*noise(p*4.21-8.4);}
        void main(){
          vec2 p=vUv*2.-1.;float a;vec3 color;
          if(vP.x<.5){
            float t=clock*(1.35+.42*vP.w);
            vec2 flow=vec2(p.x*2.6+vP.z*57.,vUv.y*3.6-t);
            float eddy=billow(flow);
            flow.x+=(eddy-.5)*2.8 + vUv.y*(.55*sin(t+vP.z*9.)+.39);
            float plume=billow(flow*1.64+vec2(7.,-t*.48));
            float edge=abs(p.x+.19*sin(vUv.y*5.-t+vP.z*15.)*vUv.y);
            float fuel=.81-.74*vUv.y-edge*(.79+.46*vUv.y)+.92*(plume-.45);
            a=smoothstep(.045,.36,fuel)*smoothstep(0.,.14,vUv.y)*(1.-smoothstep(.79,1.,vUv.y))
              *(1.-smoothstep(.72,.99,abs(p.x)));
            float core=smoothstep(.22,.84,fuel+.20*eddy);
            color=mix(vec3(1.28,.085,.008),vec3(4.8,1.18,.085),core);
            color=mix(color,vec3(5.2,2.85,.87),smoothstep(.57,.94,fuel)*(1.-vUv.y));
          }else if(vP.x<1.5){
            float n=billow(vUv*4.9+vec2(vP.z*39.,clock*.16));
            float density=(1.-smoothstep(.08,.91,length(p)+(n-.5)*.85))*sin(vP.w*3.14159);
            a=.49*density;
            color=mix(vec3(.045,.041,.040),vec3(.24,.22,.21),n+.12*p.y);
          }else if(vP.x<2.5){a=(1.-smoothstep(.2,1.,length(p)))*.61;color=mix(vec3(.53,.46,.37),vec3(1.8,.49,.11),step(.91,vP.z));}
          else if(vP.x>3.5){a=(1.-smoothstep(.1,.93,length(p)))*vP.w;color=vec3(3.3,1.0,.13);}
          else {a=(1.-smoothstep(.0,1.,abs(p.x)))*(1.-p.y*p.y)*.052;color=vec3(1.9,.91,.33);}
          if(a<.008)discard;
          gl_FragColor=vec4(color,a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })
    this.particles=new T.Mesh(geo,mat)
    this.particles.frustumCulled=false
    this.gate.position.set(0,2.6,45.5)
    scene.add(this.particles,this.gate,this.torch)
  }
  setActive(active:boolean) {
    // Keep the same light count so switching maps does not recompile every actor material.
    this.particles.visible=active
    if(!active)this.torch.intensity=this.gate.intensity=0
  }
  update(dt:number,player:T.Vector3,quality:string) {
    this.time.value+=dt
    this.gate.intensity=82+9*Math.sin(this.time.value*7.1)+5*Math.sin(this.time.value*13.7)
    let nearest=this.torches[0]
    for(const p of this.torches) if(p.distanceToSquared(player)<nearest.distanceToSquared(player)) nearest=p
    this.torch.position.copy(nearest)
    this.torch.intensity=14+3*Math.sin(this.time.value*9)
    const geo=this.particles.geometry as T.InstancedBufferGeometry
    geo.instanceCount=quality==='low'?232:quality==='medium'?298:geo.attributes.origin.count
  }
}
