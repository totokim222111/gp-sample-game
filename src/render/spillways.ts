import * as T from 'three'
import type { LandClock } from './causeway'

/** World-space spillways. The water separates from the lip with horizontal
 * momentum and accelerates down, so the streaks stretch towards the foot. */
export function spillways(root:T.Group,id:number,clock:LandClock){
  if(id===3)return
  const wet=id===2
  const points:number[]=[],uv:number[]=[],triangles:number[]=[],keys:number[]=[]
  const plume=(angle:number,radius:number,top:number,width:number,seed:number,travel:number)=>{
    const c=Math.cos(angle),s=Math.sin(angle)
    const offset=points.length/3
    for(let j=0;j<=18;j++)for(let i=0;i<=10;i++){
      const u=i/10,t=j/18,w=(u-.5)*width*(1+t*t*.19)
      const r=radius-travel*t+Math.sin(u*26+seed)*.071*(1+t)
      points.push(s*r+c*w,top-(top+.34)*t*t,c*r-s*w)
      uv.push(u,t);keys.push(seed)
      const k=offset+j*11+i
      if(i<10&&j<18)triangles.push(k,k+1,k+11,k+1,k+11,k+12)
    }
  }
  for(let i=4;i<22;i+=3){
    const a=i*Math.PI/12
    plume(a,49.64,wet?13.23:11.29,wet?2.33:1.52,i+.56,wet?3.8:2.1)
  }
  // The large frontal wheel and furnace spill from deep recesses on either side.
  for(const side of [-1,1]){
    const a=(wet?.26:.294)*side
    plume(a,52.6,wet?10.5:7.6,wet?2.75:1.98,side*7,6.65)
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(points,3))
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geo.setAttribute('seed',new T.Float32BufferAttribute(keys,1))
  geo.setIndex(triangles)
  const m=new T.ShaderMaterial({
    uniforms:{...clock,melt:{value:wet?0:1}},
    side:T.DoubleSide,depthWrite:false,transparent:true,forceSinglePass:true,
    vertexShader:`
      attribute float seed;
      varying vec2 flow;
      varying float key;
      uniform float landTime;
      void main() {
        flow=uv;
        key=seed;
        vec3 q=position;
        q.xz+=.064*uv.y*cos(vec2(uv.x*18.,uv.x*22.)+seed+uv.y*21.-landTime*13.);
        gl_Position=projectionMatrix*viewMatrix*vec4(q,1.);
      }
    `,
    fragmentShader:`
      varying vec2 flow;
      varying float key;
      uniform float landTime,landAct,melt;
      float hash(vec2 p){
        vec3 a=fract(p.xyx*.1031);
        a+=dot(a,a.zyx+33.33);
        return fract((a.x+a.y)*a.z);
      }
      float rand(vec2 p){
        vec2 b=floor(p),f=fract(p);
        f=f*f*(3.-f*2.);
        return mix(mix(hash(b),hash(b+vec2(1,0)),f.x),mix(hash(b+vec2(0,1)),hash(b+1.),f.x),f.y);
      }
      void main(){
        vec2 p=vec2(flow.x+key,flow.y-landTime*mix(.476,.215,melt));
        float eddy=rand(p*vec2(8.,13.));
        float froth=rand(p*vec2(15.,50.));
        float silk=rand(p*vec2(39.,4.)+eddy*.62);
        float stream=rand(p*vec2(6.,1.9));
        float wet=silk*.46+eddy*.18+stream*.28+froth*.08;
        float ridge=smoothstep(.027,.073,min(flow.x,1.-flow.x)-.21*(stream-.32));
        float opacity=smoothstep(.13,.58,wet)*(.69+.18*landAct)*ridge;
        vec3 aqua=mix(vec3(.032,.32,.4),vec3(.77,1.,1.08),smoothstep(.26,.75,wet));
        vec3 lava=vec3(1.44,.084,.003)*(wet+.17)+vec3(1.91,.87,.05)*smoothstep(.4,.86,wet);
        vec3 c=mix(aqua,lava,melt);
        float edge=smoothstep(.0,.092,flow.y)*(1.-smoothstep(.94,1.,flow.y));
        gl_FragColor=vec4(c,clamp(opacity*edge,0.,1.));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const sheet=new T.Mesh(geo,m)
  sheet.renderOrder=1
  sheet.name=wet?'Falling water':'Slag runoff'
  root.add(sheet)
}

/** Low banks of spray or drifting snow hug the rim. They never approach the combat circle. */
export function groundFog(root:T.Group,id:number,clock:LandClock) {
  const geo=new T.InstancedBufferGeometry()
  const quad=new T.PlaneGeometry(1,1)
  geo.setAttribute('position',quad.getAttribute('position'))
  geo.setAttribute('uv',quad.getAttribute('uv'))
  geo.setIndex(quad.getIndex())
  geo.instanceCount=id===4?66:44
  const material=new T.ShaderMaterial({
    uniforms:{...clock,biome:{value:id},haze:{value:new T.Color(id===2?0x91deeb:id===3?0xe1edff:0xf36b27)}},
    depthWrite:false,transparent:true,
    vertexShader:`
      uniform float landTime,biome;
      varying vec2 q;
      varying float fade;
      varying float key;
      void main(){
        float i=float(gl_InstanceID);
        float life=fract(i*.28893+landTime*(.12+.05*sin(i)));
        float a=i*2.399+life*.081;
        float w=8.+life*9.;
        float h=biome>3.?7.:biome>2.?2.4:4.3;
        vec3 at=vec3(sin(a)*47.2,.51+life*life*h,cos(a)*47.2);
        vec4 p=viewMatrix*vec4(at,1.);
        p.xy+=position.xy*vec2(w,h*1.69);
        gl_Position=projectionMatrix*p;
        q=uv*2.-1.;
        fade=sin(life*3.14159);
        key=i;
      }`,
    fragmentShader:`
      uniform vec3 haze;
      uniform float landAct,landTime;
      varying vec2 q;
      varying float fade;
      varying float key;
      void main(){
        float clumps=sin(q.x*9.+key)*cos(q.y*6.+landTime*.81+key)*.21;
        float f=clamp(1.-dot(q,q),0.,1.);
        gl_FragColor=vec4(haze,f*f*fade*(.21+.082*landAct)*(1.+clumps));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  const mist=new T.Mesh(geo,material)
  mist.name='Spray, snow and cinders'
  mist.frustumCulled=false
  mist.renderOrder=2
  root.add(mist)
}
