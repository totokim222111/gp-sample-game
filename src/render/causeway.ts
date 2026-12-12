import * as T from 'three'
import { soldierShade, soldierShadeOn } from './soldier-shadows'
import { panorama, type Skyline } from './skyline'

export type LandClock={
  landTime:{value:number}
  landAct:{value:number}
  heroXZ:{value:T.Vector2}
  footMotion:{value:number}
}

const sampling=`
uniform sampler2D soldierShade;
uniform float soldierShadeOn;
uniform sampler2D shale;
uniform sampler2D grain;
uniform float landTime,landAct,footMotion;
uniform vec2 heroXZ;
varying vec2 paveXZ;
float landHash(vec2 p) {
  vec3 s=fract(vec3(p.xyx)*.1031);
  s+=dot(s,s.yzx+33.33);
  return fract((s.x+s.y)*s.z);
}
float landNoise(vec2 p){
  vec2 i=floor(p),f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(landHash(i),landHash(i+vec2(1,0)),f.x),
             mix(landHash(i+vec2(0,1)),landHash(i+1.),f.x),f.y);
}
float hairline(float distanceToEdge,float width){
  float aa=max(.001,fwidth(distanceToEdge)*.62);
  return 1.-smoothstep(width-aa,width+aa,abs(distanceToEdge));
}
`

const base=`
 vec2 p=paveXZ;
 vec2 t=p*.162;
 vec2 alt=mat2(.89,.456,-.456,.89)*p*.061+vec2(.45,.16);
 float mask=landNoise(p*.093);
 vec3 block=texture2D(shale,t).rgb;
 vec3 strand=texture2D(shale,alt).rgb;
 vec3 slope=texture2D(grain,t).xyz;
 vec3 masonry=mix(block,strand,.09+.34*smoothstep(.25,.81,mask));
 float r=length(p), phi=atan(p.y,p.x+.000001);
 float edge=smoothstep(39.,46.,r);
 vec2 hero=p-heroXZ;
 vec2 grad=(slope.xy-.5)*1.04;
 float gloss=.85;
 vec3 glow=vec3(0.);
 float weathering=smoothstep(.08,.36,slope.z);
 float drift=mask*.55+landNoise(p*.21)*.25+landNoise(p*.44)*.20;
 vec3 viewDir=normalize(cameraPosition-vec3(p.x,0.,p.y));
`
const sluice=`
 // The dry serpentine causeway sits slightly above two broad flooded channels.
 float causeway=abs(p.x)-2.38;
 float steps=abs(abs(p.x)-10.2)-1.65;
 float joints=min(abs(p.y),abs(abs(p.y)-19.5))-1.42;
 float road=min(min(causeway,steps),joints);
 float shallow=road+drift*2.03-1.07+.47*landAct+.22*(landNoise(p*1.27)-.5);
 float flood=smoothstep(-.035,.12,shallow);
 float rim=hairline(road+.19,.034)+hairline(road+.29,.013);
 vec3 brass=vec3(.43,.225,.055);
 masonry=mix(masonry*vec3(1.12,.94,.93),brass,.74*min(1.,rim)*weathering);
 float dist=max(.02,length(hero));
 float train=dist*12.-landTime*13.;
 float wake=footMotion*exp(-1.15*dist)*sin(train)*smoothstep(.0,.35,dist);
 vec2 flow0=p*vec2(.13,.29)+vec2(sin(.7*landTime+p.y*.7)*.023,-.27*landTime);
 vec2 flow1=mat2(.96,.28,-.28,.96)*p*.2+vec2(.12,.07)*landTime;
 vec2 current=(texture2D(grain,flow0).xy+texture2D(grain,flow1).yx-1.)*.26;
 current+=vec2(sin(p.y*5.+landTime*3.+drift*14.),sin(p.x*5.-landTime*2.+p.y*7.))*.022;
 current+=wake*hero/dist*.54;
 float swell=landNoise(flow0*2.4+current)*.48+.55*landNoise(flow1*3.+current);
 float lip=1.-smoothstep(.015,.155,abs(shallow));
 float depth=1.-smoothstep(.0,.32,max(0.,shallow));
 float streak=landNoise(p*vec2(2.4,1.4)+flow1);
 float foam=(1.-smoothstep(.03,.44*max(.23,streak),shallow))*smoothstep(.59,.77,swell+.18*streak+.13*slope.z);
 masonry*=1.-.43*lip;
 vec3 reflectDir=reflect(-viewDir,normalize(vec3(current.x,1.,current.y)));
 float grazing=1.-abs(dot(viewDir,normalize(vec3(current.x,1.,current.y))));
 vec3 spec=skyline(reflectDir,vec3(.18,.41,.54));
 float weight=pow(max(0.,grazing),3.);
 vec3 water=mix(masonry*vec3(.24,.54,.69),vec3(.004,.081,.098),.57);
 glow+=flood*(spec*(.07+weight*.32)+vec3(.001,.033,.054)*(swell+.23)+vec3(.23,.41,.42)*(foam+.78*abs(wake)));
 float caustic=1.-smoothstep(.01,.05,abs(swell-.57));
 glow+=vec3(.066,.13,.096)*caustic*flood*weathering;
 glow*=1.-.61*depth;
 grad=mix(grad*.85,current,flood);
 masonry=mix(masonry,water+vec3(.013,.086,.073)*foam,flood);
 gloss=mix(.67,.3,flood)+.08*lip;
`
const pass=`
 float fracture=landNoise(p*.69+grad*.1);
 float wind=landNoise(p*vec2(.57,.119)+fracture*.22);
 float snowField=drift*.73+wind*.13+fracture*.14;
 float snow=smoothstep(.37,.6,snowField+edge*.19+landAct*.052);
 float sapphire=1.-snow;
 float crack=pow(max(0.,min(1.,dot(block,vec3(.56,.38,.06)))),2.);
 vec3 ice=masonry*vec3(.23,.52,.76)+vec3(.012,.035,.073);
 vec3 deck=mix(ice,vec3(.35,.46,.57)*(.78+.2*wind)+masonry*.2,snow);
 vec3 wall=reflect(-viewDir,normalize(vec3(grad.x*.22,1.,grad.y*.22)));
 vec3 frost=skyline(wall,vec3(.27,.42,.57));
 float glaze=.08+.42*pow(1.-viewDir.y,4.);
 glow+=glaze*frost*sapphire+vec3(.09,.23,.34)*crack*sapphire;
 float sigil=hairline(r-4.72,.04)+hairline(r-5.01,.014);
 sigil+=hairline(r-4.4-.4*abs(fract(phi*1.90986)-.5),.023)*step(4.1,r);
 glow+=vec3(.12,.36,.57)*sigil*(1.-snow*.7);
 grad*=.39+.67*snow;
 masonry=deck;
 gloss=mix(.34,.91,snow);
`
const caldera=`
 float split=abs(fract(phi*1.59155+.5)-.5)*r*.6283;
 float seal=min(abs(r-6.),abs(r-11.6));
 float core=abs(r-25.86);
 float rivet=min(min(seal,core),split+max(5.93-r,0.));
 float ring=hairline(rivet-.235,.032)+hairline(rivet-.33,.026)+hairline(rivet-.41,.013);
 float breaks=smoothstep(.2,.72,drift);
 float trench=hairline(rivet,.044+landAct*.022)*(.27+.73*breaks);
 float heat=landNoise(p*1.97+vec2(.09,.24)*landTime);
 float cinder=landNoise(p*.45-vec2(.03,.31)*landTime);
 float ash=smoothstep(.38,.65,drift+.22*heat);
 float bright=smoothstep(.013,.19,block.r-block.g*1.46);
 float vein=bright*(.19+ash*.81)+trench*(.15+.85*heat);
 float col=(.27+.69*cinder+.16*sin(landTime*3.4+r))*vein;
 vec3 iron=mix(masonry*vec3(1.38,1.14,1.09),vec3(.5,.223,.062),min(1.,ring)*(.11+.19*slope.z));
 masonry=mix(iron,iron*.48,clamp(vein,.0,1.));
 glow+=vec3(.20,.006,.001)*exp(-2.5*rivet)*ash;
 glow+=(vec3(1.45,.095,.006)+vec3(.92,.68,.02)*col)*col;
 glow+=vec3(.023,.001,.002)*ash;
 gloss=.76-.14*ash;
`

/** A single shadow-receiving opaque surface. No translucent decal competes with threat markers. */
export function causeway(id:number,albedo:T.Texture,detail:T.Texture,clock:LandClock,sky:Skyline){
  const biome=[sluice,pass,caldera][id-2]
  const m=new T.MeshStandardMaterial({roughness:.94,metalness:.09,envMapIntensity:.31})
  m.onBeforeCompile=(s)=>{
    Object.assign(s.uniforms,{soldierShade,soldierShadeOn,shale:{value:albedo},grain:{value:detail}},clock,sky.uniforms)
    s.vertexShader='varying vec2 paveXZ;\n'+s.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\npaveXZ=position.xz;')
    s.fragmentShader=panorama+sampling+s.fragmentShader
      .replace('#include <map_fragment>',base+biome+`
        float depthShade=.71+.39*mask;
        float armyShade=soldierShadeOn>.5?texture2D(soldierShade,p/104.+.5).r:1.;
        diffuseColor.rgb=masonry*depthShade*(1.-edge*.28)*mix(.47,1.,armyShade);
        glow*=mix(.61,1.,armyShade);
      `)
      .replace('#include <roughnessmap_fragment>','float roughnessFactor=gloss;')
      .replace('#include <normal_fragment_maps>',`
        vec3 adjusted=normalize(vec3(grad.x,1.,-grad.y));
        normal=normalize(mat3(viewMatrix)*adjusted);
      `)
      .replace('#include <emissivemap_fragment>','totalEmissiveRadiance+=glow;')
      .replace('#include <lights_fragment_end>',`
        #include <lights_fragment_end>
        // Limit the reflected sun to an amber glint, preserving enemy warning colours.
        vec3 flare=reflectedLight.directSpecular;
        reflectedLight.directSpecular=flare/(1.+max(max(flare.r,flare.g),flare.b)*1.47);
      `)
  }
  m.customProgramCacheKey=()=> 'land/'+id
  const geo=new T.CircleGeometry(47.1,160).rotateX(-Math.PI/2)
  const mesh=new T.Mesh(geo,m)
  mesh.receiveShadow=true
  mesh.name='Causeway'
  return mesh
}
