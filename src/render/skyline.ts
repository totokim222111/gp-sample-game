import * as T from 'three'

/** Cylindrical horizon, shared by the sky and shallow water. The top and the bottom
 * dissolve in the procedural cloud deck and ground fog. Overlap the seam behind play. */
export const panorama = `
uniform sampler2D ridgeMap;
uniform float ridgeBlend;
uniform vec4 ridgeUV;
uniform vec3 skyTint;
vec3 skyline(vec3 ray, vec3 fallback) {
  float u=fract(atan(-ray.x,ray.z)*.159154943-.072*ray.x+ridgeUV.x);
  float v=(asin(clamp(ray.y,-1.,1.))+ridgeUV.y)*ridgeUV.z;
  vec2 q=vec2(u*.96,clamp(v,.002,.998));
  vec2 uvx=dFdx(q),uvy=dFdy(q);
  uvx.x=clamp(uvx.x,-.01,.01);
  uvy.x=clamp(uvy.x,-.01,.01);
  vec3 vista=textureGrad(ridgeMap,q,uvx,uvy).rgb;
  if(u<.04166)vista=mix(textureGrad(ridgeMap,q+vec2(.96,0.),uvx,uvy).rgb,vista,smoothstep(0.,.04166,u));
  vec3 haze=mix(fallback,fallback*skyTint,.92);
  vec3 land=vista*(ridgeUV.w+.42*max(vista.r-.5,0.));
  float veil=.32*(1.-smoothstep(.10,.68,v));
  land=mix(land,haze,veil);
  float coverage=(1.-smoothstep(.79,1.,v))*smoothstep(-.16,.065,v);
  return mix(fallback,mix(haze,land,coverage),ridgeBlend);
}
`
const style:Record<number,[number,number,number,number,number]>={
  // image angle, horizon height, inverse sky span, luminance, overhead cloud tint
  1:[.363,.252,1.95,1.07,0xf3cdff],
  2:[.343,.101,2.13,.96,0x84ecff],
  3:[.362,.128,2.11,.93,0xbad9ff],
  4:[.359,.214,1.976,1.14,0xcb5b6a],
}
export class Skyline {
  private texture?:T.Texture
  private generation=0
  readonly uniforms={
    ridgeMap:{value:null as T.Texture|null}, ridgeBlend:{value:0},
    ridgeUV:{value:new T.Vector4()},skyTint:{value:new T.Color()},
  }
  async select(id:number) {
    const rev=++this.generation
    const u=this.uniforms
    u.ridgeBlend.value=0
    u.ridgeMap.value=null
    this.texture?.dispose()
    this.texture=undefined
    const t=await new T.TextureLoader().loadAsync(import.meta.env.BASE_URL+'assets/campaign/horizon'+id+'.webp')
    if(rev!==this.generation)return t.dispose()
    const [offset,y,k,luminance,tint]=style[id]
    t.colorSpace=T.SRGBColorSpace
    t.anisotropy=4
    this.texture=u.ridgeMap.value=t
    u.ridgeUV.value.set(offset,y,k,luminance)
    u.skyTint.value.setHex(tint)
    u.ridgeBlend.value=1
  }
}
