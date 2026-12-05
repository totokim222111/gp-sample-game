import * as T from 'three'
import type { Vec } from '../core/math'
import { uploadUsed } from './buffers'
import { sunColor, sunDirection } from './sun'

export const effectTile = {
  smoke: 0, flame: 8, spark: 16, flash: 17, ripple: 18, net: 19, chip: 20,
  fireball: 21, wind: 22, glow: 23, soot: 24, oil: 25, crack: 26, trail: 27, skid: 28,
  grain: 29, dustRing: 30, shadow: 31,
} as const

const atlasUV = `
  uniform sampler2D atlas;
  uniform float atlasBias;
  vec4 texel(float tile, vec2 uv) {
    vec2 cell = vec2(mod(tile, 8.), floor(tile / 8.));
    return texture2D(atlas, (cell + mix(vec2(.026), vec2(.974), uv)) / vec2(8., 4.), atlasBias);
  }
`
const vertex = `
  attribute vec4 centerTile;
  attribute vec4 scaleAge;
  attribute vec4 rgba;
  attribute vec4 motion;
  varying vec2 tex;
  flat varying vec4 shape;
  flat varying vec4 tint;
  varying vec2 depthHeight;
  varying vec2 turn;
  uniform vec3 sunlight;
  void main() {
    float a = scaleAge.z;
    vec2 axis = vec2(cos(a), sin(a));
    vec2 size = scaleAge.xy;
    vec4 p = vec4(centerTile.xyz, 1.);
    #ifdef GROUND
      p.xz += mat2(axis.x, -axis.y, axis.y, axis.x) * (position.xy * size);
      depthHeight.y = p.y;
      p = viewMatrix * p;
    #else
      p = viewMatrix * p;
      vec2 travel = (mat3(viewMatrix) * motion.xyz).xy;
      if (dot(travel, travel) > .005 && motion.w == 2.) axis = normalize(travel);
      vec2 offset = mat2(axis.x, axis.y, -axis.y, axis.x) * (position.xy * size);
      p.xy += offset;
      depthHeight.y = centerTile.y + dot(offset, viewMatrix[1].xy);
    #endif
    depthHeight.x = -p.z;
    tex = uv;
    shape = vec4(centerTile.w, scaleAge.w, motion.w, size.x);
    tint = rgba;
    turn = (mat3(viewMatrix) * sunlight).xy;
    gl_Position = projectionMatrix * p;
  }
`
const fragment = `
  ${atlasUV}
  varying vec2 tex;
  flat varying vec4 shape;
  flat varying vec4 tint;
  varying vec2 depthHeight;
  varying vec2 turn;
  uniform sampler2D opaqueDepth;
  uniform vec2 depthSize;
  uniform vec2 clipPlanes;
  uniform bool softDepth;
  uniform vec3 sunTint;
  void main() {
    float tile = shape.x;
    float mode = shape.z;
    float frame = tile + (tile < 16. ? shape.y * 7. : 0.);
    if (tile == 8.) frame = tile + mod(shape.y, 8.);
    vec4 texelA = texel(floor(frame), tex);
    #ifndef GROUND
      if (tile < 16. && fract(frame) > .015) {
        float nextFrame = tile == 8. ? tile + mod(floor(frame)+1.-tile,8.) : ceil(frame);
        texelA = mix(texelA, texel(nextFrame, tex), fract(frame));
      }
    #endif
    float alpha = tint.a * texelA.a;
    if (alpha < .006) discard;
    vec3 c = tint.rgb * texelA.r;
    #ifdef GROUND
      if (tile == 26.) c = mix(tint.rgb*.53, vec3(.25,.17,.11), texelA.r);
    #else
      if (softDepth) {
        float z = texture2D(opaqueDepth, gl_FragCoord.xy * depthSize).r;
        float d = clipPlanes.x * clipPlanes.y / (clipPlanes.y - z * (clipPlanes.y - clipPlanes.x));
        alpha *= smoothstep(0., min(.54, .06 + shape.w * .42), d - depthHeight.x);
      } else {
        alpha *= smoothstep(.005, min(.41, .06 + shape.w * .25), depthHeight.y);
      }
      if (mode == 0.) {
        float lit = clamp(.38 + dot(tex - .5, turn)*.93, .03, .78);
        c *= vec3(.54,.59,.68) + sunTint * lit;
      } else if (mode == 1. && (tile == 8. || tile == 21.)) {
        float heat = texelA.r;
        vec3 orange = mix(vec3(.30,.016,.006),vec3(1.95,.36,.023),smoothstep(.02,.67,heat));
        c = mix(orange,vec3(4.65,2.66,.37),smoothstep(.53,1.,heat));
        if (tile == 8.) alpha *= 1.-smoothstep(.53,1.,tex.y)*.73;
      } else if (mode == 3.) {
        float fringe = smoothstep(.14,.34,texelA.a)*(1.-smoothstep(.37,.68,texelA.a));
        c = mix(vec3(.010,.007,.012),vec3(.30,.024,.035),fringe*(1.-tex.y*.73));
        alpha *= 1.-smoothstep(.45,1.,tex.y)*.62;
      } else if (mode == 4.) {
        float lit = smoothstep(.28,.81,texelA.r);
        c = mix(tint.rgb*.27,tint.rgb,lit);
      }
    #endif
    gl_FragColor = vec4(mix(c, vec3(.26,.28,.31), smoothstep(22.,105.,depthHeight.x)*.72), alpha);
    #include <colorspace_fragment>
  }
`

export class EffectBatch {
  readonly mesh: T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>
  private attributes: T.InstancedBufferAttribute[]
  count = 0
  constructor(scene: T.Scene, atlas: T.Texture, readonly capacity: number, ground: boolean) {
    const plane = new T.PlaneGeometry()
    const geometry = new T.InstancedBufferGeometry()
    geometry.index = plane.index
    geometry.attributes = plane.attributes
    this.attributes = ['centerTile', 'scaleAge', 'rgba', 'motion'].map(name => {
      const a = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(T.DynamicDrawUsage)
      geometry.setAttribute(name, a)
      return a
    })
    this.mesh = new T.Mesh(geometry, new T.ShaderMaterial({
      vertexShader: vertex, fragmentShader: fragment, defines: ground ? { GROUND: 1 } : {},
      transparent: true, depthWrite: false, side: T.DoubleSide,
      uniforms: { atlas: { value: atlas }, atlasBias: { value: 0 }, sunlight: { value: sunDirection },
        sunTint: { value: sunColor }, opaqueDepth: { value: null }, softDepth: { value: false },
        depthSize: { value: new T.Vector2() }, clipPlanes: { value: new T.Vector2() } },
    }))
    this.mesh.renderOrder = ground ? 1 : 6
    this.mesh.frustumCulled = false
    this.mesh.visible = false
    scene.add(this.mesh)
  }
  add(pos: Vec, y: number, tile: number, width: number, height: number, turn: number,
    age: number, color: T.Color, alpha: number, mode = 0, vx = 0, vy = 0, vz = 0) {
    const i = this.count
    if (i >= this.capacity) return
    this.attributes[0].setXYZW(i, pos.x, y, pos.z, tile)
    this.attributes[1].setXYZW(i, width, height, turn, age)
    this.attributes[2].setXYZW(i, color.r, color.g, color.b, alpha)
    this.attributes[3].setXYZW(i, vx, vy, vz, mode)
    this.count++
  }
  upload(bias: number) {
    this.mesh.material.uniforms.atlasBias.value = bias
    this.mesh.geometry.instanceCount = this.count
    this.mesh.visible = this.count > 0
    if (this.count) for (const attribute of this.attributes) uploadUsed(attribute, this.count)
  }
  depth(texture: T.DepthTexture | undefined, camera: T.PerspectiveCamera) {
    const u = this.mesh.material.uniforms
    u.softDepth.value = !!texture
    u.opaqueDepth.value = texture ?? null
    if (texture) u.depthSize.value.set(1 / (texture.image.width ?? 1), 1 / (texture.image.height ?? 1))
    u.clipPlanes.value.set(camera.near, camera.far)
  }
}
