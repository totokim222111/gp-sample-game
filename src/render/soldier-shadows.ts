import * as T from 'three'
import { sunDirection } from './sun'

/** Courtyard-wide visibility mask for the ordinary soldiers' sun shadows.
 * One instanced draw per frame writes long, soft dusk shadows into a top-down
 * 1024² mask (10 cm texels over the 104 m paving) with MIN blending, so overlaps never
 * double-darken. The paving multiplies only its direct-sun term by min(mask, live shadow map),
 * so the shadows vanish inside baked wall shade and never stack on hero or boss shadows. */
export const soldierShade = { value: null as T.Texture | null }
export const soldierShadeOn = { value: 0 }

const extent = 52
const capacity = 1100
// Horizontal shadow direction (away from the sun) and metres of shadow per metre of height.
const away = new T.Vector2(-sunDirection.x, -sunDirection.z).normalize()
const run = Math.hypot(sunDirection.x, sunDirection.z) / sunDirection.y

const vertexShader = `
attribute vec4 shadeA; /* x, z, height above ground, lying 0..1 */
attribute vec4 shadeB; /* body axis x, z, stature, strength */
uniform vec2 away; uniform float run;
varying vec2 local; varying float strength, lying;
void main() {
  local = position.xy + .5;            /* u along 0..1, v across 0..1 */
  lying = shadeA.w; strength = shadeB.w;
  float h = shadeA.z;
  vec2 foot = shadeA.xy + away * h * run;
  vec2 dir = away, side = vec2(-away.y, away.x);
  float len = shadeB.z * run * .82, back = .30, width = .30;
  if (lying > .5) { dir = shadeB.xy; side = vec2(-dir.y, dir.x); len = 1.05; back = 1.05; width = .34; }
  vec2 p = foot + dir * mix(-back, len, local.x) + side * (local.y - .5) * 2. * width * (1. + 1.6 * local.x * (1. - lying));
  gl_Position = vec4(p / ${extent.toFixed(1)}, 0., 1.);
}`

const fragmentShader = `
varying vec2 local; varying float strength, lying;
void main() {
  float v = (local.y - .5) * 2.;
  float along;
  if (lying > .5) {
    along = 1. - smoothstep(.55, 1., abs(local.x * 2. - 1.));
  } else {
    float u = local.x * 1.0 / 1.0;
    /* Strongest at the feet, softening and fading towards the head's far end. */
    along = smoothstep(0., .06, u) * pow(max(0., 1. - u), 1.35);
    float body = 1. - smoothstep(.0, 1., abs(v) / (.55 + .45 * u));
    along *= body;
  }
  float across = exp(-v * v * 3.2);
  float shade = clamp(strength * along * across, 0., .95);
  gl_FragColor = vec4(vec3(1. - shade), 1.);
}`

export class SoldierShadows {
  /** The stage draws the mask right before the scene, inside the frame's draw-call accounting. */
  static active?: SoldierShadows
  enabled = true
  private target = new T.WebGLRenderTarget(1024, 1024, { depthBuffer: false })
  private scene = new T.Scene()
  private camera = new T.Camera()
  private a = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(T.DynamicDrawUsage)
  private b = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(T.DynamicDrawUsage)
  private mesh: T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>
  private count = 0
  private clear = new T.Color()
  constructor() {
    const plane = new T.PlaneGeometry(1, 1)
    const geo = new T.InstancedBufferGeometry()
    geo.index = plane.index
    geo.setAttribute('position', plane.getAttribute('position'))
    geo.setAttribute('shadeA', this.a)
    geo.setAttribute('shadeB', this.b)
    this.mesh = new T.Mesh(geo, new T.ShaderMaterial({
      vertexShader, fragmentShader, depthTest: false, depthWrite: false,
      uniforms: { away: { value: away }, run: { value: run } },
      blending: T.CustomBlending, blendEquation: T.MinEquation,
    }))
    this.mesh.frustumCulled = false
    this.scene.add(this.mesh)
    this.target.texture.generateMipmaps = false
    this.target.texture.minFilter = this.target.texture.magFilter = T.LinearFilter
    soldierShade.value = this.target.texture
    SoldierShadows.active = this
  }
  begin() { this.count = 0 }
  warm(renderer: T.WebGLRenderer) {
    const previous = renderer.getRenderTarget()
    const count = this.mesh.geometry.instanceCount
    try {
      renderer.setRenderTarget(this.target)
      renderer.compile(this.scene, this.camera)
      this.mesh.geometry.instanceCount = 0
      renderer.render(this.scene, this.camera)
    } finally {
      this.mesh.geometry.instanceCount = count
      renderer.setRenderTarget(previous)
    }
  }
  /** A standing or launched soldier: shadow from the feet, offset and fading with height. */
  standing(x: number, z: number, height: number, stature: number) {
    if (!this.enabled || this.count >= capacity) return
    const i = this.count++
    this.a.setXYZW(i, x, z, height, 0)
    this.b.setXYZW(i, 0, 0, stature, .80 * Math.exp(-height * .45))
  }
  /** A body on the ground or tumbling: a short blob along the torso, fading with height. */
  lying(x: number, z: number, height: number, axisX: number, axisZ: number, fade: number) {
    if (!this.enabled || this.count >= capacity) return
    const l = Math.hypot(axisX, axisZ)
    if (l < .3) { this.standing(x, z, height, 1.2); this.b.setW(this.count - 1, .7 * fade * Math.exp(-height * .45)); return }
    const i = this.count++
    this.a.setXYZW(i, x, z, height, 1)
    this.b.setXYZW(i, axisX / l, axisZ / l, 1, .62 * fade * Math.exp(-height * .7))
  }
  render(renderer: T.WebGLRenderer) {
    soldierShadeOn.value = this.enabled ? 1 : 0
    if (!this.enabled) return
    const previous = renderer.getRenderTarget(), alpha = renderer.getClearAlpha(), auto = renderer.autoClear
    renderer.getClearColor(this.clear)
    renderer.setRenderTarget(this.target)
    renderer.setClearColor(0xffffff, 1)
    renderer.clear(true, false, false)
    if (this.count) {
      this.mesh.geometry.instanceCount = this.count
      this.a.clearUpdateRanges(); this.a.addUpdateRange(0, this.count * 4); this.a.needsUpdate = true
      this.b.clearUpdateRanges(); this.b.addUpdateRange(0, this.count * 4); this.b.needsUpdate = true
      renderer.autoClear = false
      renderer.render(this.scene, this.camera)
    }
    renderer.autoClear = auto
    renderer.setClearColor(this.clear, alpha)
    renderer.setRenderTarget(previous)
  }
}
