import * as T from 'three'
import type { Game } from '../core/game'
import { Random, offset, type Vec } from '../core/math'
import type { FractureSkin } from '../world/objects'
import type { Quality } from './quality'
import { uploadUsed } from './buffers'
import { sunColor, sunDirection } from './sun'
import type { CombatFx } from './combat-fx'

const profile = {
  low: { puffs: 3, chips: 6, pieces: 4, bodies: 64 },
  medium: { puffs: 6, chips: 12, pieces: 7, bodies: 120 },
  high: { puffs: 9, chips: 19, pieces: 14, bodies: 120 },
}
export const destructionBudget = (quality: Quality) => profile[quality]
const wood = { cloud: 0x766659, pieces: [0xa57748, 0xd1a775, 0x7c5232] }
const stone = { cloud: 0x82817b, pieces: [0x898b82, 0xaeb0a0, 0xc3bda7] }
const clay = { cloud: 0x826e64, pieces: [0xc28058, 0x956953, 0xb3a098] }
const woody = (kind: FractureSkin) => kind === 'crate' || kind === 'barrel' || kind === 'fence' || kind === 'cart'
const quadVertex = `
  attribute vec4 particle;
  varying vec2 atlasUv;
  varying vec2 lateUv;
  varying vec3 tint;
  varying float strength;
  varying float depth;
  varying float height;
  varying float expansion;
  uniform vec3 dustSun;
  uniform vec3 dustLight;
  void main() {
    vec2 tex = clamp(uv, .012, .988);
    float tile = floor(particle.y);
    expansion = fract(particle.y) * 2.;
    atlasUv = vec2((tile + tex.x) * .125, tex.y);
    lateUv = atlasUv + vec2(.375,0.);
    vec4 center;
    #ifdef DUST
      vec4 world = modelMatrix * instanceMatrix * vec4(0.,0.,0.,1.);
      center = viewMatrix * world;
      mat2 turn = mat2(cos(particle.z), sin(particle.z), -sin(particle.z), cos(particle.z));
      vec2 delta = turn * (position.xy * vec2(1.,.87)) * particle.w;
      center.xy += delta;
      height = world.y + dot(delta,viewMatrix[1].xy);
      vec3 light = mat3(viewMatrix) * dustSun;
      vec2 lobe = turn * (uv - .5) * 1.55;
      float lit = clamp(.32 + dot(lobe, light.xy), .06, .79);
      tint = instanceColor * (vec3(.48,.51,.57) + dustLight * lit);
    #else
      center = modelViewMatrix * instanceMatrix * vec4(position,1.);
      height = 0.;
      tint = instanceColor;
    #endif
    strength = particle.x;
    depth = -center.z;
    gl_Position = projectionMatrix * center;
  }
`
const quadFragment = `
  varying vec2 atlasUv;
  varying vec2 lateUv;
  varying vec3 tint;
  varying float strength;
  varying float depth;
  varying float height;
  varying float expansion;
  uniform sampler2D atlas;
  void main() {
    vec4 mask = texture2D(atlas, atlasUv);
    #ifdef DUST
      mask = mix(mask, texture2D(atlas,lateUv), expansion);
      // The walkable courtyard is planar. Compute distance to its intersection
      // along the view ray, avoiding a depth copy and framebuffer feedback.
      float incidence = clamp((cameraPosition.y-height)/max(depth,.1),.22,1.);
      mask.a *= smoothstep(.025,.44,height/incidence);
    #endif
    float a = mask.a * strength;
    if (a < .008) discard;
    gl_FragColor = vec4(mix(tint*mask.r, vec3(.28,.31,.36), 1.-exp(-depth*.0068)), a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`
type Puff = { pos: Vec; yaw: number; height: number; size: number; speed: number; start: number; life: number;
  color: number; tile: number; lift: number; spin: number; turn: number; opacity: number; playerImpact: boolean }
type Chip = { pos: Vec; height: number; vx: number; vy: number; vz: number; spin: number; scale: number; start: number;
  life: number; color: number; strip: boolean; playerImpact: boolean }
type Scatter = { pos: Vec; slot?: number; column?: number; yaw: number; size: number; start: number; color: number; tile: number }

export class DestructionEffects {
  private clouds: T.InstancedMesh
  private marks: T.InstancedMesh
  private chips: T.InstancedMesh
  private rng = new Random(487)
  private puffs: Puff[] = []
  private flecks: Chip[] = []
  private scatters: Scatter[] = []
  private dummy = new T.Object3D()
  private tint = new T.Color()
  private liveSlots = new Set<number>()
  private marksDirty = false
  private marksFading = false
  constructor(private layer: T.Object3D, mask: T.Texture) {
    const shader = (dust: boolean) => new T.ShaderMaterial({
      vertexShader: quadVertex, fragmentShader: quadFragment, transparent: true,
      blending: T.NormalBlending, defines: dust ? { DUST:1 } : {},
      depthWrite: false, side: T.DoubleSide, fog: false,
      uniforms: { atlas:{value:mask}, dustSun:{value:sunDirection}, dustLight:{value:sunColor} },
    })
    this.clouds = this.batch(new T.PlaneGeometry(), shader(true), 128)
    this.clouds.renderOrder = 6
    this.marks = this.batch(new T.PlaneGeometry(), shader(false), 64)
    this.marks.renderOrder = 1
    for (const mesh of [this.clouds,this.marks])
      mesh.geometry.setAttribute('particle', new T.InstancedBufferAttribute(new Float32Array(mesh.instanceMatrix.count*4),4)
        .setUsage(T.DynamicDrawUsage))
    this.chips = this.batch(new T.TetrahedronGeometry(1), new T.MeshLambertMaterial(), 256)
  }
  private batch(geometry: T.BufferGeometry, material: T.Material, max: number) {
    const mesh = new T.InstancedMesh(geometry,material,max)
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(max*3),3).setUsage(T.DynamicDrawUsage)
    mesh.count = 0
    mesh.matrixAutoUpdate = false
    mesh.frustumCulled = false
    return mesh
  }
  get counts() { return {dust:this.puffs.length, chips:this.flecks.length, decals:this.scatters.length} }
  showForWarmup() {
    this.quad(this.clouds,0,.5,0,1,0,0,.5,0xaaa9a5)
    this.quad(this.marks,0,.025,0,1.5,0,7,.5,0x807c72)
    this.dummy.position.set(0,.35,0)
    this.dummy.rotation.set(0,0,0)
    this.dummy.scale.setScalar(.06)
    this.dummy.updateMatrix()
    this.chips.setMatrixAt(0,this.dummy.matrix)
    this.chips.setColorAt(0,this.tint.setHex(0x898b82))
    this.chips.count = 1
    this.layer.add(this.clouds,this.marks,this.chips)
  }
  clear() {
    this.rng.seed = 487
    this.puffs.length = this.flecks.length = this.scatters.length = 0
    this.marksDirty = this.marksFading = false
    this.clouds.count = this.chips.count = this.marks.count = 0
    this.layer.remove(this.clouds,this.chips,this.marks)
  }
  burst(kind: FractureSkin, pos: Vec, yaw: number, tick: number, quality: Quality,
    slot?: number, phase: 'break' | 'chip' | 'land' | 'impact' | 'restore' = 'break', column?: number,
    height?: number, playerClock?: number) {
    const r = () => this.rng.next(), count = profile[quality]
    const start = playerClock ?? tick, playerImpact = playerClock !== undefined
    const palette = kind === 'jar' ? clay : woody(kind) ? wood : stone
    const pillar = kind === 'pillar', land = phase === 'land', restore = phase === 'restore', chip = phase === 'chip'
    const impact = phase === 'impact'
    const dust = chip || impact ? Math.ceil(count.puffs*.45) : (land ? count.puffs*2 : count.puffs)
    for (let i=0;i<dust;i++) {
      const a = yaw+(r()-.5)*(pillar ? Math.PI*2 : 4.8)
      const plume = land && i%2===0
      const size = (.89+r()*.82)*(plume ? 1.64 : pillar ? 1.22 : 1)
      this.puffs.push({
        pos:offset(pos,a,r()*(plume ? .85 : pillar ? 1.05 : .67)), yaw:a,
        height: height===undefined ? .29+r()*(plume ? .93 : .45) : height+(r()-.5)*.38,
        size:chip ? size*.64 : size, speed:(.94+r()*1.30)*(land && !plume ? 2.15 : 1),
        lift:plume ? 1.7+r()*2.25 : chip ? .23 : .55+r()*.72,
        life:(33+r()*21)*(land ? 1.36 : 1), start, playerImpact, color:palette.cloud,
        tile:Math.floor(r()*3), spin:(r()-.5)*2.3, turn:r()*Math.PI*2,
        opacity:plume ? .92 : impact ? .49 : .72+r()*.17,
      })
    }
    if (!restore) for (let i=0;i<(chip || impact ? Math.ceil(count.chips*.45) : count.chips);i++) {
      const a=yaw+(r()-.5)*(pillar ? 4.8 : 3.2), speed=1.75+r()*3.1
      const metal = kind === 'barrel' && i%4===0
      this.flecks.push({
        pos:offset(pos,a,r()*.36), height:height ?? (.2+r()*(pillar ? .9 : .7)),
        vx:Math.sin(a)*speed, vy:1.75+r()*3.2, vz:Math.cos(a)*speed,
        spin:(r()-.5)*13, scale:.023+r()*.048, start, playerImpact, life:22+r()*22,
        color:metal ? 0x80746a : palette.pieces[i%3], strip:metal || woody(kind),
      })
    }
    if (phase === 'break') {
      if (this.scatters.length >= this.marks.instanceMatrix.count) this.scatters.shift()
      this.scatters.push({pos,yaw,slot,column, start:tick, size:pillar ? 4.3 : 2.25,
        color:woody(kind) ? 0x635544 : 0x807c72, tile:woody(kind) ? 6 : 7})
      this.marksDirty = true
    }
    if (this.puffs.length > this.clouds.instanceMatrix.count)
      this.puffs.splice(0,this.puffs.length-this.clouds.instanceMatrix.count)
    if (this.flecks.length > this.chips.instanceMatrix.count)
      this.flecks.splice(0,this.flecks.length-this.chips.instanceMatrix.count)
  }
  private quad(mesh: T.InstancedMesh, x: number, y: number, z: number, size: number, a: number, tile: number, fade: number, color: number) {
    const dummy = this.dummy, i = mesh.count++
    const ground = mesh === this.marks
    dummy.position.set(x,y,z)
    dummy.rotation.set(ground ? -Math.PI/2 : 0,0,ground ? a : 0,'YXZ')
    dummy.scale.setScalar(ground ? size : 1)
    dummy.updateMatrix()
    mesh.setMatrixAt(i,dummy.matrix)
    mesh.setColorAt(i,this.tint.setHex(color))
    mesh.geometry.getAttribute('particle').setXYZW(i,fade,tile,a,size)
  }
  update(game: Game, alpha: number, combat: CombatFx | undefined, playerClock: number) {
    if (!this.puffs.length && !this.flecks.length && !this.scatters.length &&
      !this.clouds.count && !this.chips.count && !this.marks.count) return
    const tick = game.tick + alpha
    const dummy = this.dummy
    this.clouds.count = this.chips.count = 0
    for (let i=this.puffs.length-1;i>=0;i--) {
      const p = this.puffs[i], age = Math.max(0,(p.playerImpact ? playerClock : tick)-p.start), t = age/p.life
      if (t>=1) { this.puffs.splice(i,1); continue }
      const drift = p.speed*t*(2-t), x = p.pos.x+Math.sin(p.yaw)*drift, z = p.pos.z+Math.cos(p.yaw)*drift
      const y = Math.max(.09,p.height+p.lift*Math.sin(Math.PI*.87*t)-.66*t*t)
      const opacity = p.opacity*T.MathUtils.smoothstep(t,0,.12)*(1-T.MathUtils.smoothstep(t,.22,1))
      const size = p.size*(.68+.88*t), turn = p.turn+t*p.spin
      if (combat) combat.sharedDust({ x, z }, y, size, turn, t, p.color, opacity)
      else this.quad(this.clouds,x,y,z,size,turn,p.tile+t*.5,opacity,p.color)
    }
    for (let i=this.flecks.length-1;i>=0;i--) {
      const p = this.flecks[i], age = Math.max(0,(p.playerImpact ? playerClock : tick)-p.start)
      if (age>=p.life) { this.flecks.splice(i,1); continue }
      const t=age/60
      dummy.position.set(p.pos.x+t*p.vx,Math.max(.055,p.height+t*p.vy-13*t*t),p.pos.z+t*p.vz)
      dummy.rotation.set(t*p.spin,t*p.spin*.7,p.spin+t*4)
      const s = p.scale * Math.min(1,(p.life-age)/8)
      if (combat) {
        combat.sharedChip({ x: dummy.position.x, z: dummy.position.z }, dummy.position.y, s, dummy.rotation.z, p.color, p.strip)
        continue
      }
      dummy.scale.set(s*(p.strip ? 2.6 : 1.2),s*.67,s)
      dummy.updateMatrix()
      const count = this.chips.count++
      this.chips.setMatrixAt(count,dummy.matrix)
      this.chips.setColorAt(count,this.tint.setHex(p.color))
    }
    let fading = false
    if (this.scatters.length) {
      this.liveSlots.clear()
      for (const o of game.objects.items) if (o.alive && o.slot >= 0) this.liveSlots.add(o.slot)
      for (let i=this.scatters.length-1;i>=0;i--) {
        const p = this.scatters[i], age = Math.max(0,tick-p.start)
        if (age>=900 || (p.slot !== undefined && this.liveSlots.has(p.slot)) ||
          (p.column !== undefined && game.columns[p.column]?.hp>0)) {
          this.scatters.splice(i,1)
          this.marksDirty = true
          continue
        }
        fading ||= age > 730
      }
    }
    const uploadMarks = this.marksDirty || fading || this.marksFading
    if (uploadMarks) {
      this.marks.count = 0
      for (let i=this.scatters.length-1;i>=0;i--) {
        const p = this.scatters[i], fade = Math.min(1,(900-Math.max(0,tick-p.start))/170)
        this.quad(this.marks,p.pos.x,.024,p.pos.z,p.size,p.yaw,p.tile,.53*fade,p.color)
      }
      this.marksDirty = false
    }
    this.marksFading = fading
    for (const mesh of [this.clouds,this.marks,this.chips]) {
      if (mesh === this.marks && !uploadMarks) continue
      if (!mesh.count) {
        if (mesh.parent) mesh.removeFromParent()
        continue
      }
      if (!mesh.parent) this.layer.add(mesh)
      uploadUsed(mesh.instanceMatrix,mesh.count)
      uploadUsed(mesh.instanceColor!,mesh.count)
      const attr = mesh.geometry.getAttribute('particle') as T.InstancedBufferAttribute | undefined
      if (attr) uploadUsed(attr,mesh.count)
    }
  }
}
