import * as T from 'three'
import { tuning } from '../data/tuning'
import type { Quality } from './quality'
import type { CombatFx } from './combat-fx'
import { Bloom } from './bloom'

export type BlurMode = 'fury' | 'hit' | 'dash'

export class MotionBlur {
  active = false
  private target?: T.WebGLRenderTarget
  private depthCopy?: T.WebGLRenderTarget
  private readonly projected = new T.Vector3()
  private readonly view = new T.Vector3()
  private scene = new T.Scene()
  private camera = new T.Camera()
  private size = new T.Vector2()
  private center = new T.Vector2()
  private bloom = new Bloom()
  private material = new T.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      image: { value: null },
      center: { value: this.center },
      strength: { value: 0 },
      edge: { value: 0 },
      edgeOnly: { value: false },
      rush: { value: false },
      grade: { value: 0 },
      lens: {value:0},
      pixel: { value: new T.Vector2() },
      depthImage: { value: null },
      awaken: { value: 0 },
      fxClock: { value: 0 },
      effectAtlas: { value: null },
      distortionCount: { value: 0 },
      distortions: { value: Array.from({ length: 4 }, () => new T.Vector4()) },
      bloomImage: { value: null },
      bloomStrength: { value: 0 },
    },
    vertexShader: `
      varying vec2 screenUV;
      void main() {
        screenUV = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D image;
      uniform vec2 center;
      uniform float strength;
      uniform float edge;
      uniform bool edgeOnly;
      uniform bool rush;
      uniform float grade;
      uniform float lens;
      uniform vec2 pixel;
      uniform sampler2D depthImage;
      uniform sampler2D effectAtlas, bloomImage;
      uniform float bloomStrength;
      uniform float awaken, fxClock;
      uniform vec4 distortions[4];
      uniform int distortionCount;
      varying vec2 screenUV;
      void main() {
        vec2 delta = center - screenUV;
        float amount = strength;
        if (edgeOnly) {
          vec2 fromMiddle = abs(screenUV * 2.0 - 1.0);
          amount *= smoothstep(edge, 1.0, max(fromMiddle.x, fromMiddle.y));
        }
        vec2 warped = screenUV;
        float aspect = pixel.y/pixel.x;
        for (int i=0;i<4;i++) {
          if (i >= distortionCount) break;
          vec4 fx = distortions[i];
          vec2 dir = (screenUV-fx.xy)*vec2(aspect,1.);
          if (max(abs(dir.x),abs(dir.y)) > fx.z*1.26) continue;
          float d = length(dir)/fx.z;
          if (fx.w < 0.) {
            float falloff = 1.-smoothstep(.12,1.,d);
            warped.x += sin(dir.y*195.+fxClock*17.+d*3.)*pixel.x*1.25*falloff*abs(fx.w);
          } else {
            float band = (d-1.)*12.;
            float ring = exp(-band*band);
            warped += dir * ring * (fx.w*.061) / vec2(aspect,1.);
          }
        }
        gl_FragColor = texture2D(image, warped);
        if(lens>0.){
          // Sharp character plane. Gather only background samples in a disk to
          // keep bright hair from bleeding onto the arcades in the distance.
          float z=texture2D(depthImage,screenUV).r;
          float farField=smoothstep(.972,.994,z);
          if(farField>.02){
            vec2 radius=vec2(1./aspect,1.)*lens*farField;
            vec3 sum=gl_FragColor.rgb;float weight=1.;
            vec2 axis=vec2(.866,.5);
            int count=grade<2.?6:12;
            for(int j=0;j<12;j++){
              if(j>=count)break;
              vec2 uv=screenUV+radius*axis*sqrt((float(j)+.5)/float(count));
              float w=smoothstep(.971,.981,texture2D(depthImage,uv).r);
              sum+=texture2D(image,uv).rgb*w;
              weight+=w;
              axis=mat2(-.737369,.67549,-.67549,-.737369)*axis;
            }
            gl_FragColor.rgb=mix(gl_FragColor.rgb,sum/weight,farField);
          }
        }
        if (amount > 0.0) {
          vec2 offsetUV = delta * amount;
          if (rush) {
            // Spread samples within each stratum so stone joints and railings do not echo at fixed offsets.
            vec2 cell = floor(gl_FragCoord.xy);
            float phase = fract(.754877666*cell.x+.569840296*cell.y);
            vec4 sum = vec4(0.);
            float weights = 0.;
            for (int i=0;i<12;i++) {
              float t = (float(i)+phase)/6.-1.;
              float weight = 1.-.72*t*t;
              sum += texture2D(image, warped + offsetUV*t)*weight;
              weights += weight;
            }
            gl_FragColor = mix(gl_FragColor, sum/weights, .73);
          } else {
            vec4 outer = texture2D(image, warped - offsetUV) + texture2D(image, warped + offsetUV);
            gl_FragColor = gl_FragColor * 0.64 + outer * 0.18;
          }
        }
        if (awaken > 0.) {
          vec2 p = screenUV*2.-1.;
          float d = max(abs(p.x),abs(p.y));
          if (d > .67) {
            float along = abs(p.x) > abs(p.y) ? p.y : p.x;
            float sector = abs(p.x) > abs(p.y) ? sign(p.x)*2.37 : sign(p.y)*3.13;
            float phase = fxClock*9.+sector+along*2.5;
            vec2 loc = vec2(fract(along*1.95+sector+sin(d*8.+phase)*.073),clamp((1.-d)*4.7+.26,0.,.98));
            float a = texture2D(effectAtlas, (vec2(mod(floor(phase),8.),1.)+loc)/vec2(8.,4.)).a;
            float b = texture2D(effectAtlas, (vec2(mod(floor(phase)+1.,8.),1.)+loc)/vec2(8.,4.)).a;
            a = mix(a,b,fract(phase));
            float black = smoothstep(.88,1.02,d) + a * smoothstep(.76,.995,d)*.38;
            gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(.012,.006,.010), clamp(black*.48*awaken,0.,.56));
          }
        }
        if (grade > 0.) {
          vec2 p = screenUV*2.-1.;
          float luminance=dot(gl_FragColor.rgb,vec3(.2126,.7152,.0722));
          vec3 balance=mix(vec3(.94,.985,1.055),vec3(1.045,1.,.96),smoothstep(.11,.89,luminance));
          gl_FragColor.rgb *= (1.-.054*dot(p,p))*balance*mix(.975,1.045,smoothstep(.14,.71,luminance));
          if (grade > 1.) {
            float d = texture2D(depthImage,screenUV).r;
            float occ=0.; vec3 glow=vec3(0.);
            for(int i=0;i<4;i++) {
              vec2 axis=vec2(float(i==0)-float(i==1),float(i==2)-float(i==3));
              float delta=d-texture2D(depthImage,screenUV+axis*pixel*5.).r;
              occ+=smoothstep(.00008,.0013,delta)*(1.-smoothstep(.002,.012,delta));
              vec3 sampleColor=texture2D(image,screenUV+axis*pixel*(grade>2.?8.:5.)).rgb;
              glow+=sampleColor*smoothstep(1.48,2.9,max(sampleColor.r,max(sampleColor.g,sampleColor.b)));
            }
            gl_FragColor.rgb=gl_FragColor.rgb*(1.-occ*.037)+glow*.048;
            /* HDR bloom from real highlights only, then a restrained dusk grade before the ACES curve:
               a touch more mid contrast around 18% grey, warm highlights against cool shadows. */
            gl_FragColor.rgb += texture2D(bloomImage, screenUV).rgb * bloomStrength;
            vec3 graded = .18 * pow(max(gl_FragColor.rgb, vec3(0.)) / .18, vec3(1.07));
            float gl = dot(graded, vec3(.2126,.7152,.0722));
            graded *= mix(vec3(.965,.99,1.04), vec3(1.035,1.,.95), smoothstep(.05,.6,gl));
            gl_FragColor.rgb = graded;
          }
          #include <tonemapping_fragment>
        }
        #include <colorspace_fragment>
        if (grade > 0. && !rush) gl_FragColor.rgb += (fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.;
      }
    `,
  })
  constructor() {
    const quad = new T.Mesh(new T.PlaneGeometry(2, 2), this.material)
    quad.frustumCulled = false
    this.scene.add(quad)
  }
  warm(renderer: T.WebGLRenderer, source: T.WebGLRenderTarget) {
    const previous = renderer.getRenderTarget()
    try {
      this.bloom.render(renderer, source)
      // Canvas output has its own tone-mapping and color-space program key.
      renderer.setRenderTarget(null)
      renderer.compile(this.scene, this.camera)
    } finally {
      renderer.setRenderTarget(previous)
    }
  }
  render(
    renderer: T.WebGLRenderer, scene: T.Scene, camera: T.PerspectiveCamera,
    strength: number, mode: BlurMode, yaw: number, quality?: Quality, fx?: CombatFx, title=false,
  ) {
    this.active = strength > 0
    if (!this.active && !quality && !fx) {
      renderer.render(scene, camera)
      return
    }
    const f = tuning.feel
    const scale = (this.active ? T.MathUtils.clamp(f.blurRenderScale, 0.25, 1) : 1) * (quality === 'low' && !title ? .76 : 1)
    renderer.getDrawingBufferSize(this.size)
    const width = Math.max(1, Math.round(this.size.x * scale)),
      height = Math.max(1, Math.round(this.size.y * scale))
    if (!this.target) {
      this.target = new T.WebGLRenderTarget(width, height, {type:T.HalfFloatType})
      this.target.depthTexture = new T.DepthTexture(width,height,T.UnsignedIntType)
      this.material.uniforms.depthImage.value = this.target.depthTexture
      this.material.uniforms.image.value = this.target.texture
    } else if (width !== this.target.width || height !== this.target.height) {
      this.target.setSize(width, height)
    }
    this.center.set(0.5, 0.5)
    this.material.uniforms.grade.value = quality === 'high' ? 3 : quality === 'medium' ? 2 : quality === 'low' ? 1 : 0
    this.material.uniforms.pixel.value.set(1/width,1/height)
    const u = this.material.uniforms
    u.lens.value=title?(quality==='low' ? .0038 : .0052):0
    u.awaken.value = fx?.awakeEdge ?? 0
    u.fxClock.value = fx?.clock ?? 0
    u.effectAtlas.value = fx?.atlas ?? null
    let n = 0
    if (fx) {
      camera.updateMatrixWorld()
      for (const d of fx.distortion) {
        this.projected.set(d.pos.x,d.y,d.pos.z)
        const z = -this.view.copy(this.projected).applyMatrix4(camera.matrixWorldInverse).z
        if (z <= camera.near) continue
        this.projected.project(camera)
        if (Math.max(Math.abs(this.projected.x), Math.abs(this.projected.y)) > 1.62) continue
        const age = d.age / d.life
        const radius = d.radius * (d.heat ? 1 : .29 + age*.92) * camera.projectionMatrix.elements[5] * .5 / z
        const boundedRadius = T.MathUtils.clamp(radius, .004, d.heat ? .065 : .29)
        u.distortions.value[n++].set(this.projected.x*.5+.5,this.projected.y*.5+.5,boundedRadius,
          (1-age) * fx.gain * (d.heat ? -1 : 1))
        if (n === (quality === 'low' ? 2 : 4)) break
      }
    }
    u.distortionCount.value = n
    if (mode === 'fury') {
      camera.updateMatrixWorld()
      const view = camera.matrixWorld.elements,
        x = Math.sin(yaw),
        z = Math.cos(yaw)
      this.center.x += (x * view[0] + z * view[2]) * f.blurFuryFocusX
      this.center.y += -(x * view[8] + z * view[10]) * f.blurFuryFocusY
    }
    this.material.uniforms.strength.value = strength
    this.material.uniforms.edge.value = Math.min(0.99, f.blurEdgeStart)
    this.material.uniforms.edgeOnly.value = mode === 'dash'
    this.material.uniforms.rush.value = mode === 'fury'
    renderer.setRenderTarget(this.target)
    renderer.render(scene, camera)
    let depth: T.DepthTexture | undefined
    // Destruction-only dust can use the planar courtyard fade. A depth copy
    // is needed when combat particles must also soften against actors and props.
    if (fx && quality !== 'low' && (fx.needsDepth || !this.depthCopy)) {
      if (!this.depthCopy) {
        this.depthCopy = new T.WebGLRenderTarget(width, height, { format: T.RedFormat,
          minFilter: T.NearestFilter, magFilter: T.NearestFilter })
        this.depthCopy.depthTexture = new T.DepthTexture(width, height, T.UnsignedIntType)
      } else if (width !== this.depthCopy.width || height !== this.depthCopy.height) this.depthCopy.setSize(width,height)
      renderer.initRenderTarget(this.depthCopy)
      depth = this.depthCopy.depthTexture!
      renderer.copyTextureToTexture(this.target.depthTexture!, depth)
      renderer.setRenderTarget(this.target)
    }
    if (fx && (fx.particles.count || fx.counts.decals || fx.warnings.count)) {
      fx.particles.depth(depth, camera)
      const clear = renderer.autoClear
      renderer.autoClear = false
      renderer.render(fx.scene, camera)
      renderer.autoClear = clear
    }
    const glow = quality === 'medium' || quality === 'high'
    u.bloomImage.value = glow ? this.bloom.render(renderer, this.target) : null
    u.bloomStrength.value = glow ? .75 : 0
    renderer.setRenderTarget(null)
    renderer.render(this.scene, this.camera)
  }
}
