import * as T from 'three'
import { uploadUsed } from './buffers'

const tmp=new T.Object3D()
const axis=new T.Vector3(0,1,0), along=new T.Vector3()
const flags = `
uniform float campaignClock, sigil;
varying float fold, phase;
varying vec2 vBanner;
`

/** One cloth batch and one crossbar batch, including the destructible pillars.
 * Clamp the top edge to the bar. Wind intensity increases toward the free hem.
 */
export class Standards {
  private readonly clock={value:0}
  private readonly sigil={value:0}
  private cloth:T.InstancedMesh
  private bars:T.InstancedMesh
  private last = ''
  constructor(root:T.Object3D) {
    const map=new T.TextureLoader().load(import.meta.env.BASE_URL+'assets/campaign/standards.webp')
    map.colorSpace=T.SRGBColorSpace
    map.anisotropy=4
    const mat=new T.MeshBasicMaterial({map, side:T.DoubleSide, alphaTest:.5})
    mat.customProgramCacheKey=()=> 'battle-standard'
    mat.onBeforeCompile=s=>{
      s.uniforms.campaignClock=this.clock
      s.uniforms.sigil=this.sigil
      s.vertexShader=flags+s.vertexShader.replace('#include <begin_vertex>',`
        vBanner=uv;
        vec3 transformed=position;
        float t=1.-uv.y;
        phase=instanceMatrix[3].x*.83+instanceMatrix[3].z*.67;
        float wave=campaignClock*2.41+phase-t*5.3;
        float bend=t*t*(.5+.4*sin(wave*.62)+.10*sin(wave*2.8));
        float a=uv.x*17.+t*3.+sin(wave*1.45)*t;
        float b=uv.x*8.+sin(wave+t*3.)*2.;
        fold=clamp(.77+.17*cos(a)+.155*cos(b)+.09*sin(wave-uv.x*5.),.40,1.3);
        transformed.z+=.04+.036*sin(a)+.024*sin(b)+t*.065+bend*.16;
        transformed.x+=.13*bend+.043*t*sin(wave);
        transformed.y+=.055*bend+.008*t*sin(a);
        vMapUv.x=(sigil+.018+vMapUv.x*.964)*.25;
      `)
      s.fragmentShader=flags+s.fragmentShader.replace('#include <map_fragment>',`
        #include <map_fragment>
        float x=vBanner.x;
        float nick=fract(sin(floor(x*52.)*62.21+floor(phase))*465.37);
        float torn=smoothstep(.89,1.,nick)*.074;
        if(vBanner.y<.09*abs(2.*x-1.)+torn+.015*nick)discard;
        float hem=1.-smoothstep(.06,.22,vBanner.y);
        diffuseColor.rgb*=fold*mix(vec3(.92,.83,.9),vec3(1.44,1.21,1.03),vBanner.y)*(1.-.26*hem);
        diffuseColor.rgb+=vec3(.016,.004,.002)*fold;
      `)
    }
    this.cloth=new T.InstancedMesh(new T.PlaneGeometry(1,1,12,16),mat,48)
    this.bars=new T.InstancedMesh(new T.CylinderGeometry(.042,.042,1,8),
      new T.MeshStandardMaterial({color:0xbd9656,roughness:.38,metalness:.78}),48)
    for(const mesh of [this.cloth,this.bars]) {
      mesh.count=0
      mesh.frustumCulled=false
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
      root.add(mesh)
    }
  }
  private hang(x:number,top:number,z:number,yaw:number,w:number,h:number) {
    tmp.position.set(x,top-h/2,z)
    tmp.rotation.set(0,yaw,0)
    tmp.scale.set(w,h,w)
    tmp.updateMatrix()
    this.cloth.setMatrixAt(this.cloth.count++,tmp.matrix)
    tmp.position.y=top
    tmp.quaternion.setFromUnitVectors(axis,along.set(Math.cos(yaw),0,-Math.sin(yaw)))
    tmp.scale.set(w*.75,w*1.2,w*.75)
    tmp.updateMatrix()
    this.bars.setMatrixAt(this.bars.count++,tmp.matrix)
  }
  update(dt:number,id:number,columns:T.Object3D[]){
    this.clock.value+=dt
    let state=id+'/'
    for(const c of columns)state+=c.visible?Math.round(c.position.y*100)+',':'-'
    if(state===this.last)return
    this.last=state
    this.sigil.value=id-1
    this.cloth.count=this.bars.count=0
    for(const [i,c] of columns.entries()) {
      if(!c.visible || i===3 || i===8) continue
      const {x,y,z}=c.position
      const yaw=Math.atan2(-x,-z)
      this.hang(x+Math.sin(yaw)*1.075,4.58+y,z+Math.cos(yaw)*1.075,yaw,1.21,2.76)
    }
    if(id===1){
      for(const n of [3,9,15,21,27,33,39,45,51,57,63,69]){
        const angle=n*Math.PI/36
        this.hang(Math.sin(angle)*46.76,8.41,Math.cos(angle)*46.76,angle+Math.PI,2.84,6.3)
      }
    }
    uploadUsed(this.cloth.instanceMatrix,this.cloth.count)
    uploadUsed(this.bars.instanceMatrix,this.bars.count)
  }
}
