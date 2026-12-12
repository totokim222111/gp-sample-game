import * as T from 'three'
import { Random } from '../core/math'
import type { LandClock } from './causeway'

type V=[number,number,number]
const tau=Math.PI*2
const tint=new T.Color()

/** Local x is tangent to the courtyard, z faces outward. Static faces are
 * collected into sector buffers, with vertex AO and a separate emission channel. */
class Masonry {
  private points:number[]=[]
  private colors:number[]=[]
  private emissive:number[]=[]
  private indices:number[]=[]
  private sin=0
  private cos=1
  private radius=0
  private rng:Random
  random=()=>this.rng.next()
  constructor(seed:number) {this.rng=new Random(seed)}
  align(a:number,r:number){this.sin=Math.sin(a);this.cos=Math.cos(a);this.radius=r}
  position([x,y,z]:V):V {
    const r=this.radius+z
    return [x*this.cos+r*this.sin,y,-x*this.sin+r*this.cos]
  }
  private vertex(v:V,k:number=1,light=0) {
    const [x,y,z]=this.position(v)
    this.points.push(x,y,z)
    const shade=k*(.66+.34*Math.min(1,Math.max(0,(y+.1)*.57)))
    this.colors.push(tint.r*shade,tint.g*shade,tint.b*shade)
    this.emissive.push(light)
  }
  plane(a:V,b:V,c:V,d:V,color:number,k=1,light=0,foot=1){
    const i=this.points.length/3
    tint.setHex(color)
    this.vertex(a,k*foot,light);this.vertex(b,k*foot,light);this.vertex(c,k,light);this.vertex(d,k,light)
    this.indices.push(i,i+1,i+2,i,i+2,i+3)
  }
  // Four bevelled corners rather than perpendicular unlit edges.
  block(x:number,y:number,z:number,w:number,h:number,d:number,color:number,taper=1,bevel=0,light=0) {
    const a=w/2,b=d/2,c=Math.min(bevel,a*.82,b*.82)
    const rim=c>0?[[-a+c,-b],[a-c,-b],[a,-b+c],[a,b-c],[a-c,b],[-a+c,b],[-a,b-c],[-a,-b+c]]:
      [[-a,-b],[a,-b],[a,b],[-a,b]]
    const corner=(i:number,top:boolean):V=>{
      const r=rim[i%rim.length],k=top?taper:1
      return [x+r[0]*k,y+(top?h:0),z+r[1]*k]
    }
    const shade=.91+this.random()*.14
    for(let i=0;i<rim.length;i++)this.plane(corner(i+1,false),corner(i,false),corner(i,true),corner(i+1,true),
      color,shade*(bevel&&i%2?.87:1),light,.78)
    // Close roofs, undersides and ledges.
    for(const top of [true,false]) {
      const j=this.points.length/3
      for(let i=0;i<rim.length;i++)this.vertex(corner(i,top),top?1.15:.39,light)
      for(let i=1;i<rim.length-1;i++){
        if(top)this.indices.push(j,j+i+1,j+i)
        else this.indices.push(j,j+i,j+i+1)
      }
    }
  }
  stone(x:number,y:number,z:number,r:number,h:number,color:number,snow:boolean,lean=0,detail=7) {
    const off=this.random()*tau, turn=this.random()*.28
    const axial=.54+.56*this.random()
    const corners=Array.from({length:detail},(_,i)=>{
      const a=off+tau*(i+.29*this.random())/detail
      return [Math.cos(a),Math.sin(a),.76+.41*this.random()]
    })
    const ring=(level:number,radius:number):V[]=>corners.map(([u,v,m])=>{
      const k=r*radius*m*(.81+this.random()*.28)
      return [x+(u+turn*v*level)*k+lean*level,
        y+h*(level+.12*this.random()),z+(v-turn*u*level)*k*axial]
    })
    const foot=ring(-.14,1.06),mid=ring(.48,.88),head=ring(.91,.59)
    const top:V=[x+lean,y+h*1.05,z]
    for(let i=0;i<detail;i++) {
      const j=(i+1)%detail
      this.plane(foot[j],foot[i],mid[i],mid[j],color,.78+this.random()*.3,0,.5)
      this.plane(mid[j],mid[i],head[i],head[j],color,.8+this.random()*.38)
      this.plane(head[j],head[i],top,top,snow?0xe9f3ff:color,1.21)
    }
  }
  arch(x:number,y:number,z:number,r:number,d:number,w:number,stone:number,trim:number,segments=15) {
    const rim=(a:number,outer:boolean,back:boolean):V=>
      [x+(r+(outer?w:0))*Math.cos(a),y+(r+(outer?w:0))*Math.sin(a),z+(back?.5:-.5)*d]
    for(let i=0;i<segments;i++){
      const f=Math.PI/segments
      const a=i*f+.0015,b=(i+1)*f-.0015
      const key=i===(segments-1)/2
      for(const back of [false,true])this.plane(rim(a,false,back),rim(b,false,back),rim(b,true,back),
        rim(a,true,back),key?trim:stone,.85+.25*this.random())
      for(const outer of [true,false])this.plane(rim(a,outer,false),rim(a,outer,true),rim(b,outer,true),
        rim(b,outer,false),stone,outer?.98:.5)
    }
  }
  finish(m:T.Material) {
    const geo=new T.BufferGeometry()
    geo.setAttribute('position',new T.Float32BufferAttribute(this.points,3))
    geo.setAttribute('color',new T.Float32BufferAttribute(this.colors,3))
    geo.setAttribute('radiance',new T.Float32BufferAttribute(this.emissive,1))
    geo.setIndex(this.indices)
    geo.computeVertexNormals()
    geo.computeBoundingSphere()
    const body=new T.Mesh(geo,m)
    body.matrixAutoUpdate=false
    body.name='Outer ward'
    return body
  }
}

function stonework(id:number,stone:T.Texture,clock:LandClock){
  const m=new T.MeshStandardMaterial({vertexColors:true,roughness:.84,side:T.DoubleSide,envMapIntensity:.44})
  const glow=new T.Color(id===2?0x3ffdeb:id===3?0xffbe67:0xff480c)
  m.customProgramCacheKey=()=> 'rimstone'
  m.onBeforeCompile=s=>{
    Object.assign(s.uniforms,{cutStone:{value:stone},wick:{value:glow},...clock})
    s.vertexShader='attribute float radiance; varying vec3 ridgePos; varying vec3 ridgeNormal; varying float lamp;\n'+s.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\nridgePos=position;ridgeNormal=normal;lamp=radiance;')
    s.fragmentShader=`
      uniform sampler2D cutStone;
      varying vec3 ridgePos;
      varying vec3 ridgeNormal;
      uniform vec3 wick;
      uniform float landTime;
      varying float lamp;
    `+s.fragmentShader
      .replace('#include <map_fragment>',`
        vec3 n=abs(ridgeNormal);
        vec2 stoneUV=n.y>.65?ridgePos.xz:n.x>n.z?ridgePos.zy:ridgePos.xy;
        vec3 grit=texture2D(cutStone,stoneUV*.158).rgb;
        float scuff=dot(vec3(.265,.64,.095),grit);
        diffuseColor.rgb*=.6+.91*sqrt(scuff)+.11*grit;
      `)
      .replace('#include <emissivemap_fragment>',`
        float flicker=.9+.16*sin(landTime*6.7+ridgePos.x+ridgePos.z);
        totalEmissiveRadiance+=wick*lamp*flicker;
      `)
  }
  return m
}

const colors=[
  [0x384947,0x687667,0xb19654,0x364f45],
  [0x67758a,0xb9cdeb,0xc89a63,0x647691],
  [0x352d3a,0x52403e,0xaf6738,0x342b32],
]
function buttress(b:Masonry,id:number,top:number,s:number){
  const [stone,cap,gold]=colors[id-2],snow=id===3
  const n=s*1.34
  b.block(0,-.8,0,n*1.8,2.12,n*1.6,stone,.83,.24)
  b.block(0,1.1,0,n*1.51,.36,n*1.38,cap,.98,.12)
  b.block(0,1.45,0,n*1.18,top-1.65,n,stone,.83,.16)
  for(const f of [.31,.74,1])b.block(0,top*f-.34,0,n*1.28,.27,n*1.15,f===.74?gold:cap,.96,.08)
  b.block(0,top-.08,0,n*1.55,.46,n*1.36,stone,1,.16)
  b.block(0,top+.32,0,n*1.59,snow?.29:.14,n*1.4,snow?0xe9f4ff:cap,.88,.2)
  b.block(0,top*.49,-n*.46,.32,top*.16,.18,gold,1,0,1.66)
}
function spire(b:Masonry,id:number,h:number,w:number){
  const [stone,cap,gold]=colors[id-2],snow=id===3
  b.block(0,-4,0,w,h+4,w,stone,.87,w*.16)
  for(let j=0;j<3;j++) {
    const y=h*(.37+.25*j)
    b.block(0,y,0,w*1.04,.44,w*1.04,cap,1.08,.15)
    for(const s of [-1,0,1])b.block(w*s*.19,y+.7,-w*.48,w*.055,h*.11,.21,gold,.69,0,1.35+j*.57)
  }
  b.block(0,h,0,w*1.23,1,w*1.23,stone,.94,w*.1)
  b.block(0,h+1,0,w*1.36,h*.39,w*1.36,snow?0xb0c9dd:0x261e2c,.028,w*.16)
  b.block(0,h*1.39+.7,0,.19,h*.083,.19,gold,.13)
  for(const i of [-1,1]) {
    b.block(i*w*.43,1,-w*.45,w*.22,h*.96,w*.2,stone,.74,.07)
    b.block(i*w*.43,h*.96,-w*.45,w*.27,h*.19,w*.27,snow?0xd3e1f2:stone,.05,.12)
  }
}

export function outerWard(root:T.Group,id:number,stone:T.Texture,clock:LandClock) {
  const m=stonework(id,stone,clock)
  const [rock,cap,gold,basalt]=colors[id-2]
  const wet=id===2,snow=id===3
  for(let i=0;i<8;i++) {
    const b=new Masonry(57113+id*136+i)
    if(!i){
      // Tie the large scene landmark to the stone rim. Receding flanks frame its silhouette.
      b.align(0,51)
      b.block(0,-5,1,38,5.2,10,rock,.96,.45)
      for(let j=0;j<6;j++)b.block(0,j*.185, -3+j*.46,19.6-j*.59,.205,2.11,cap,1,.045)
      for(const s of [-1,1]){
        b.align(s*.387,51)
        buttress(b,id,snow?6.4:wet?11.65:8.7,2.92)
        b.align(s*(wet?.26:.294),52.8)
        if(!snow){
          b.block(0,-1.5,.48,4.56,wet?11.77:8.87,3.15,rock,.92,.17)
          b.block(0,wet?10.07:7.17,-.07,5,.45,3.95,cap,1,.21)
          b.arch(0,wet?9.55:6.65,-1.28,1.63,1.27,.4,rock,gold,17)
        }
      }
    }
    for(let j=0;j<9;j++){
      const k=i*9+j,a=k*tau/72
      const gap=Math.min(k,72-k)
      b.align(a,46.37)
      b.block(0,-1.12,0,4.11,1.41,2.75,rock)
      b.block(0,.21,0,4.14,.25,2.84,cap,.95)
      if(k%3!==0&&gap>3) {
        b.block(0,.4,0,4.08,.64,1.07,rock)
        b.block(0,.98,0,4.11,.18,1.41,snow?0xdce8fc:cap)
      }
      if(k%3===0&&gap>3)buttress(b,id,2.13,.66)
      for(let n=0;n<4;n++){
        b.align(a+(b.random()-.5)*.09,48+7*b.random())
        b.stone(0,-.55,0,.5+b.random()*1.7,.76+(gap>4?3.3:1.2)*b.random(),basalt,snow)
      }
      if(gap<=4){
        if(k===69&&!snow) {
          b.align(a,51.4)
          buttress(b,id,wet?12.3:10.4,1.96)
        }
        continue
      }
      const range=.43+.48*Math.sin(a*5+.2)
      b.align(a,61+b.random()*10)
      b.stone(0,-9,0,7.3,10+range*(snow?16:9)+b.random()*6,basalt,snow,(b.random()-.5)*5)
      if(snow) {
        if(k%12===0||k===5||k===67) {
          b.align(a,55)
          spire(b,id,k%12===0?13:9,3.45)
        }
      } else if(wet) {
        if(k%4===0&&k%12!==0) {
          b.align(a,53)
          buttress(b,id,7+b.random()*9,1.95)
        }
        for(let n=0;n<5;n++){
          b.align(a+.022*(n-2),51+9*b.random())
          b.stone(0,.9+b.random()*2.4,0,1+b.random()*3.3,1+b.random()*3.4,n%2?0x265641:0x366337,false,.3,6)
        }
      } else {
        b.align(a,55+b.random()*6)
        if(k%4===0||k===5||k===67)spire(b,id,12+b.random()*12,4+b.random()*4)
        else if(k%3===0)buttress(b,id,6+b.random()*4,2.8)
        b.align(a,68+b.random()*12)
        if(k%2===0)spire(b,id,9+b.random()*16,3+b.random()*3)
      }
      if((wet||!snow)&&k%3===0) {
        const h=wet?6.5:4.6
        b.align(a,51.4)
        buttress(b,id,h+5.8,1.96)
        b.align(a+tau/48,51)
        b.arch(0,h,0,5.16,2.24,.96,rock,gold)
        b.block(0,h+5.95,0,13.62,.58,2.35,rock)
        b.block(0,h+6.49,0,13.63,.31,2.55,cap)
        if(wet) {
          for(let n=0;n<11;n++){
            const x=6.1*(b.random()*2-1)
            b.block(x,h+6.5,-1.21,.25+b.random()*.49,-1.5-b.random()*3.1,.33,0x315436,.08)
          }
        }
      }
    }
    root.add(b.finish(m))
  }
}
