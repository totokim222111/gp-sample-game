import * as T from 'three'
import { Random } from '../core/math'
import { stagePillars } from '../world/layout'

/** Fixed, wind-flexed branch fans. All points are in world space. Even on the
 * closest camera a plant keeps its orientation when the player circles it. */
class Grove {
  p:number[]=[]
  uv:number[]=[]
  colors:number[]=[]
  weight:number[]=[]
  indices:number[]=[]
  constructor(readonly dice:Random){}
  frond(image:number,x:number,y:number,z:number,yaw:number,width:number,reach:number,height:number,
    shade:number,bend:number) {
    const i=this.p.length/3
    const u=(image%2)*.5,v=image<2?.5:0
    const s=Math.sin(yaw),c=Math.cos(yaw)
    for(let h=0;h<3;h++){
      const t=h*.5
      for(let l=0;l<2;l++){
        const side=(l-.5)*width*(.88+.12*t),dist=reach*t
        this.p.push(x+c*side+s*dist,y+height*t+(h===1?bend:0),z-s*side+c*dist)
        this.uv.push(u+.008+l*.484,v+.008+(image===1?1-t:t)*.484)
        this.weight.push(t*Math.min(1,width*.43))
        const light=(.53+.47*t)*shade
        const warm=image===0,white=image===2
        this.colors.push(light*(warm?.29:white?.77:.48),light*(warm?.155:white?.83:.55),light*(white?.98:warm?.071:.5))
      }
    }
    this.indices.push(i,i+1,i+2,i+2,i+1,i+3,i+2,i+3,i+4,i+4,i+3,i+5)
  }
  pad(x:number,y:number,z:number,size:number,image=3,n=4){
    const theta=this.dice.next()*6.28
    for(let i=0;i<n;i++){
      const w=size*(.73+this.dice.next()*.73)
      this.frond(image,x,y,z,theta+i*2.399,w,.19*w,w*(image?.66:.91),.48+this.dice.next()*.43,.08*w)
    }
  }
  tree(x:number,z:number,height:number) {
    const phi=this.dice.next()*6.28
    const width=(.17+this.dice.next()*.095)*height
    const sway=this.dice.next()*.06*height
    const crownScale=.77+.24*this.dice.next()
    // A tapered trunk centred on the bent whorls. The darkest woody part of the atlas
    // is solid at this coordinate and keeps the trunk continuous when mipmapped.
    for(let k=0;k<5;k++){
      const a=k*Math.PI*.4,b=(k+1)*Math.PI*.4
      const start=this.p.length/3
      for(let j=0;j<2;j++)for(const theta of [a,b]){
        const r=(j?.004:.026)*height
        this.p.push(x+j*sway+r*Math.sin(theta),j*height-.65,z+r*Math.cos(theta))
        this.uv.push(.246,.032)
        this.colors.push(.16,.156,.153)
        this.weight.push(0)
      }
      this.indices.push(start,start+1,start+2,start+1,start+2,start+3)
    }
    const rings=height>7?14:10
    for(let i=0;i<rings;i++){
      const layer=(i+.16*this.dice.next())/rings
      const r=width*(1-layer*.84),a=phi+i*2.4
      const branches=layer>.72?5:7
      const y=(.11+.88*layer)*height-.57
      for(let b=0;b<branches;b++){
        const t=a+b*6.283/branches
        const w=r*(.84+this.dice.next()*.33)
        this.frond(2,x+sway*layer,y,z,t,w*1.41,w*(.84+this.dice.next()*.25),-w*.3-height*(.043+.07*this.dice.next())*(.98-layer*.5),
          .26+layer*.31+this.dice.next()*.25,w*.16)
      }
    }
    for(let i=0;i<5;i++)this.frond(2,x+sway,height*.79-.65,z,phi+1.26*i,width*.79*crownScale,width*.32,height*.232,.68,0)
  }
  build(material:T.Material){
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(this.p,3))
    g.setAttribute('uv',new T.Float32BufferAttribute(this.uv,2))
    g.setAttribute('color',new T.Float32BufferAttribute(this.colors,3))
    g.setAttribute('flex',new T.Float32BufferAttribute(this.weight,1))
    g.setIndex(this.indices)
    g.computeBoundingSphere()
    const plants=new T.Mesh(g,material)
    plants.matrixAutoUpdate=false
    plants.name='Understory'
    return plants
  }
}

export class Garden {
  private time={value:0}
  private actor={value:new T.Vector2()}
  private mat:T.MeshBasicMaterial
  private plants:T.Mesh[]=[]
  private region=0
  constructor(private scene:T.Scene){
    const texture=new T.TextureLoader().load(import.meta.env.BASE_URL+'assets/campaign/plants.webp')
    texture.colorSpace=T.SRGBColorSpace
    texture.anisotropy=4
    this.mat=new T.MeshBasicMaterial({map:texture,vertexColors:true,side:T.DoubleSide,
      alphaTest:.375,alphaToCoverage:true})
    this.mat.onBeforeCompile=s=>{
      s.uniforms.gust=this.time
      s.uniforms.actorXZ=this.actor
      s.vertexShader='uniform float gust; uniform vec2 actorXZ; attribute float flex;\n'+s.vertexShader
        .replace('#include <begin_vertex>',`#include <begin_vertex>
          float t=gust*2.+.7*position.x+.32*position.z;
          float wind=.11*sin(t)*sin(gust*.64)+.046*sin(t*1.68);
          vec2 dist=position.xz-actorXZ;
          float impact=1.-smoothstep(.01,1.04,dot(dist,dist));
          transformed.xz+=flex*(vec2(wind,-wind*.43)+1.24*dist*impact);
          transformed.y-=flex*impact*.49;
        `)
    }
    this.mat.customProgramCacheKey=()=> 'understory'
  }
  select(id:number) {
    if(id===this.region)return
    this.region=id
    for(const g of this.plants){g.removeFromParent();g.geometry.dispose()}
    this.plants.length=0
    if(id===4)return
    const rng=new Random(413+id)
    const f=()=>rng.next()
    const wet=id===2,snow=id===3
    for(let n=0;n<8;n++){
      const b=new Grove(rng)
      const arc=(2*Math.PI)/8
      for(let j=0;j<12;j++) {
        const a=(n+(j+.4*f())/12)*arc,s=Math.sin(a),c=Math.cos(a)
        const r=43.8+1.1*f()
        if(!snow)b.pad(r*s,-.058,r*c,.38+f()*.69,wet?3:0)
        if(wet&&j%2===0){
          const drop=1.7+f()*3.45
          if(Math.min(a,Math.PI*2-a)>.48)b.frond(1,s*49.25,13.24,c*49.25,a,3.18+3*f(),-.7,-drop,.67,.23)
        }
        if(snow&&a>.37&&a<5.92){
          const d=49.9+f()*8
          b.tree(s*d,c*d,4.9+f()*11.6)
        }
      }
      if(!snow)for(let j=0;j<18;j++) {
        const a=(n+f())*arc
        let x=Math.sin(a)*(24+f()*19),z=Math.cos(a)*(24+f()*19)
        if(wet){
          x=(9.07+f()*2.23)*(n%2?1:-1)
          z=(f()-.5)*72
        }
        const scale=(wet?.22:.14)+f()*(wet?.53:.25)
        b.pad(x,-.046,z,scale,wet?3:0,3)
        if(j%2===0)b.pad(x+.43*scale,-.04,z-.38*scale,scale*.65,0,2)
      }
      for(const [i,p] of stagePillars(id).entries())if(i%8===n){
        if(!snow)for(let k=0;k<7;k++) {
          const a=f()*6.283
          b.pad(p.x+1.14*Math.sin(a),-.065,p.z+1.14*Math.cos(a),.26+.36*f(),wet?3:0)
        }
      }
      const g=b.build(this.mat)
      this.plants.push(g)
      this.scene.add(g)
    }
  }
  step(dt:number,p:T.Vector3) {
    this.time.value+=Math.min(.08,dt)
    this.actor.value.set(p.x,p.z)
  }
}
