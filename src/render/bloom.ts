import * as T from 'three'

const quadVertex = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`

/** Thresholded HDR bloom on a dual-filter (Kawase) pyramid at half resolution.
 * Only linear radiance well above sunlit stone passes, so fire, torches, sparks,
 * crit stars and the spear-trail core glow while the paving, walls and decals stay crisp. */
export class Bloom {
  private levels: T.WebGLRenderTarget[] = []
  private scene = new T.Scene()
  private camera = new T.Camera()
  private quad: T.Mesh
  private prefilter = new T.ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: { source: { value: null }, texel: { value: new T.Vector2() }, threshold: { value: 1.6 }, knee: { value: .7 } },
    vertexShader: quadVertex,
    fragmentShader: `uniform sampler2D source; uniform vec2 texel; uniform float threshold, knee; varying vec2 vUv;
      vec3 pick(vec2 o) {
        vec3 c = texture2D(source, vUv + o * texel).rgb;
        // A degenerate normal on a single HDR texel must not propagate across the entire blur pyramid.
        if (any(isnan(c)) || any(isinf(c))) return vec3(0.);
        float m = max(c.r, max(c.g, c.b));
        /* Soft knee, then Karis weighting so single hot pixels cannot flicker into blobs. */
        float soft = clamp(m - threshold + knee, 0., 2. * knee);
        soft = soft * soft / (4. * knee + 1e-4);
        float w = max(soft, m - threshold) / max(m, 1e-4);
        return c * w / (1. + m * .25);
      }
      void main() {
        vec3 c = pick(vec2(-1., -1.)) + pick(vec2(1., -1.)) + pick(vec2(-1., 1.)) + pick(vec2(1., 1.));
        gl_FragColor = vec4(c * .25, 1.);
      }`,
  })
  private down = new T.ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: { source: { value: null }, texel: { value: new T.Vector2() } },
    vertexShader: quadVertex,
    fragmentShader: `uniform sampler2D source; uniform vec2 texel; varying vec2 vUv;
      void main() {
        vec3 c = texture2D(source, vUv).rgb * 4.;
        c += texture2D(source, vUv + vec2(-1., -1.) * texel).rgb + texture2D(source, vUv + vec2(1., -1.) * texel).rgb;
        c += texture2D(source, vUv + vec2(-1., 1.) * texel).rgb + texture2D(source, vUv + vec2(1., 1.) * texel).rgb;
        gl_FragColor = vec4(c / 8., 1.);
      }`,
  })
  private up = new T.ShaderMaterial({
    depthTest: false, depthWrite: false,
    blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor,
    uniforms: { source: { value: null }, texel: { value: new T.Vector2() }, weight: { value: 1 } },
    vertexShader: quadVertex,
    fragmentShader: `uniform sampler2D source; uniform vec2 texel; uniform float weight; varying vec2 vUv;
      void main() {
        vec3 c = texture2D(source, vUv + vec2(-2., 0.) * texel).rgb + texture2D(source, vUv + vec2(2., 0.) * texel).rgb;
        c += texture2D(source, vUv + vec2(0., -2.) * texel).rgb + texture2D(source, vUv + vec2(0., 2.) * texel).rgb;
        c += (texture2D(source, vUv + vec2(-1., -1.) * texel).rgb + texture2D(source, vUv + vec2(1., -1.) * texel).rgb
          + texture2D(source, vUv + vec2(-1., 1.) * texel).rgb + texture2D(source, vUv + vec2(1., 1.) * texel).rgb) * 2.;
        gl_FragColor = vec4(c / 12. * weight, 1.);
      }`,
  })
  constructor(private count = 5) {
    this.quad = new T.Mesh(new T.PlaneGeometry(2, 2), this.prefilter)
    this.quad.frustumCulled = false
    this.scene.add(this.quad)
  }
  get texture() { return this.levels[0]?.texture ?? null }
  private pass(renderer: T.WebGLRenderer, material: T.ShaderMaterial, source: T.Texture, target: T.WebGLRenderTarget, clear: boolean) {
    material.uniforms.source.value = source
    this.quad.material = material
    renderer.setRenderTarget(target)
    if (clear) renderer.clear(true, false, false)
    renderer.render(this.scene, this.camera)
  }
  render(renderer: T.WebGLRenderer, source: T.WebGLRenderTarget) {
    let w = Math.max(1, source.width >> 1), h = Math.max(1, source.height >> 1)
    for (let i = 0; i < this.count; i++) {
      const level = this.levels[i]
      if (!level) {
        const target = new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, depthBuffer: false })
        target.texture.generateMipmaps = false
        target.texture.minFilter = target.texture.magFilter = T.LinearFilter
        this.levels.push(target)
      } else if (level.width !== w || level.height !== h) level.setSize(w, h)
      w = Math.max(1, w >> 1); h = Math.max(1, h >> 1)
    }
    const auto = renderer.autoClear
    renderer.autoClear = false
    this.prefilter.uniforms.texel.value.set(1 / source.width, 1 / source.height)
    this.pass(renderer, this.prefilter, source.texture, this.levels[0], true)
    for (let i = 1; i < this.count; i++) {
      const from = this.levels[i - 1]
      this.down.uniforms.texel.value.set(1 / from.width, 1 / from.height)
      this.pass(renderer, this.down, from.texture, this.levels[i], true)
    }
    for (let i = this.count - 2; i >= 0; i--) {
      const from = this.levels[i + 1]
      this.up.uniforms.texel.value.set(.5 / from.width, .5 / from.height)
      this.up.uniforms.weight.value = 1
      this.pass(renderer, this.up, from.texture, this.levels[i], false)
    }
    renderer.autoClear = auto
    return this.levels[0].texture
  }
}
