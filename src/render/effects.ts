import * as T from 'three'
import type { Stage } from './stage'
import type { Game } from '../core/game'
import type { GameEvent } from '../core/events'
import { isAttack, type Action } from '../data/moves'
import { tuning } from '../data/tuning'
import type { Area } from '../combat/geometry'
import type { Vec } from '../core/math'
import { distance } from '../core/math'
import { LancerSkin } from './lancer-skin'
import { Lancer, type SpearSkin } from './model'
import type { FrameProfile } from '../core/frame-profile'
import { uploadUsed } from './buffers'
import type { CombatFx } from './combat-fx'
import type { Enemy } from '../entities/enemy'
const maxTrail = 96
const subdivisions = 4
type TrailEnd = { tip: T.Vector3; base: T.Vector3 }
type TrailSample = { ends: TrailEnd[]; tick: number }

function curve(a: T.Vector3, b: T.Vector3, c: T.Vector3, d: T.Vector3, t: number, out: T.Vector3) {
  const tt = t * t, ttt = tt * t
  return out.copy(b).multiplyScalar(1 + 1.5 * ttt - 2.5 * tt)
    .addScaledVector(a, -.5 * ttt + tt - .5 * t)
    .addScaledVector(c, -1.5 * ttt + 2 * tt + .5 * t)
    .addScaledVector(d, .5 * ttt - .5 * tt)
}

export class Effects {
  shake = 0
  zoom = 0
  blurUntil = 0
  debug = false
  private lastTick = -1
  private lastAttack = ''
  private lastAge = -1
  private trail: T.Mesh<T.BufferGeometry, T.Material>
  private trailClock = 0
  private trailLife = 0
  private trailAttack: Action = 'idle'
  private gain = 1
  private modern?: T.ShaderMaterial
  private legacy: T.MeshBasicMaterial
  private ribbonUV = new Float32Array(maxTrail * subdivisions * 24)
  private history: TrailSample[] = []
  private vertices = new Float32Array(maxTrail * subdivisions * 36)
  private trailColors = new Float32Array(maxTrail * subdivisions * 48)
  private pair = Array.from({ length: 2 }, () => ({ tip: new T.Vector3(), base: new T.Vector3() }))
  private written = 0
  private furyHits: { event: Extract<GameEvent, { kind: 'hit' }>; owner?: Enemy }[] = []
  private rushPath: { pos: Vec; age: number; yaw: number }[] = []
  private rushFade = 0
  private rushRibbon = new T.Mesh(
    new T.BoxGeometry(1, 0.06, 1),
    new T.MeshBasicMaterial({ color: 0xffd18b, transparent: true, opacity: 0, depthWrite: false }),
  )
  private afterimages: { model: SpearSkin; material: T.MeshStandardMaterial; sampledAge?: number }[]
  private afterimageSamples = 0
  private afterimageMs = 0
  private afterimageSource?: LancerSkin
  private proj = new T.Vector3()
  private numbers: { el: HTMLElement; pos: Vec; life: number; owner?: Enemy }[] = []
  showReviewMarks(visible:boolean){this.guides.visible=visible}
  private guides: T.LineSegments
  private lines = new Float32Array(16384 * 3)
  private cursor = 0
  private sparks: {
    x: number
    y: number
    z: number
    intensity: number
    vx: number
    vy: number
    vz: number
    life: number
    owner?: Enemy
  }[] = []
  private heldShake = 0
  private heldZoom = false
  private sparkMesh: T.LineSegments
  private streakTints = new Float32Array(128 * 6)
  private streaks = new Float32Array(128 * 6)
  private marker: T.Line
  constructor(private stage: Stage, private touchDevice = false, private measureAfterimages = false) {
    this.rushRibbon.visible = false
    stage.scene.add(this.rushRibbon)
    this.afterimages = Array.from({ length: touchDevice ? 2 : 3 }, () => {
      const model = new Lancer()
      const material = new T.MeshStandardMaterial({
        color: 0xc7d6f2,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
      })
      model.root.traverse((object) => {
        if (!(object instanceof T.Mesh)) return
        object.material.dispose()
        object.material = material
        object.castShadow = false
      })
      model.root.visible = false
      stage.scene.add(model.root)
      return { model, material }
    })
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.BufferAttribute(this.vertices, 3).setUsage(T.DynamicDrawUsage))
    geo.setAttribute('color', new T.BufferAttribute(this.trailColors, 4).setUsage(T.DynamicDrawUsage))
    geo.setAttribute('uv', new T.BufferAttribute(this.ribbonUV, 2).setUsage(T.DynamicDrawUsage))
    geo.setDrawRange(0, 0)
    this.legacy = new T.MeshBasicMaterial({
        color: 0xffe3a9,
        side: T.DoubleSide,
        transparent: true,
        opacity: 0.78,
        vertexColors: true,
        depthWrite: false,
      })
    this.trail = new T.Mesh(geo, this.legacy)
    this.trail.renderOrder = 5
    this.trail.frustumCulled = false
    stage.scene.add(this.trail)
    const guideGeo = new T.BufferGeometry()
    guideGeo.setAttribute('position', new T.BufferAttribute(this.lines, 3).setUsage(T.DynamicDrawUsage))
    guideGeo.setDrawRange(0, 0)
    this.guides = new T.LineSegments(
      guideGeo,
      new T.LineBasicMaterial({ color: 0xd75c36, transparent: true, opacity: 0.86 }),
    )
    this.guides.frustumCulled = false
    stage.scene.add(this.guides)
    const sparks = new T.BufferGeometry()
    sparks.setAttribute('position', new T.BufferAttribute(this.streaks, 3).setUsage(T.DynamicDrawUsage))
    sparks.setAttribute('color',new T.BufferAttribute(this.streakTints,3).setUsage(T.DynamicDrawUsage))
    sparks.setDrawRange(0, 0)
    this.sparkMesh = new T.LineSegments(sparks, new T.LineBasicMaterial({vertexColors:true}))
    this.sparkMesh.frustumCulled = false
    stage.scene.add(this.sparkMesh)
    const points = Array.from(
      { length: 41 },
      (_, i) =>
        new T.Vector3(Math.sin((i * Math.PI) / 20) * 0.48, 0.024, Math.cos((i * Math.PI) / 20) * 0.48),
    )
    this.marker = new T.Line(
      new T.BufferGeometry().setFromPoints(points),
      new T.LineBasicMaterial({ color: 0xded9b7, transparent: true, opacity: 0.75 }),
    )
    stage.scene.add(this.marker)
  }
  loadHero() {
    const hero=this.stage.hero
    if (!(hero instanceof LancerSkin) || this.afterimageSource === hero) return
    for (const image of this.afterimages) {
      const previous=image.model
      this.stage.scene.remove(previous.root)
      const next=hero.ghost(image.material)
      if (previous instanceof LancerSkin) {
        next.copyPoseFrom(previous)
        const skeletons = new Set<T.Skeleton>()
        previous.root.traverse(o=>{if(o instanceof T.SkinnedMesh) skeletons.add(o.skeleton)})
        for (const skeleton of skeletons) skeleton.dispose()
      } else {
        previous.root.traverse(o=>{if(o instanceof T.Mesh) o.geometry.dispose()})
        next.root.visible=false
      }
      image.model=next
      image.sampledAge=undefined
      this.stage.scene.add(next.root)
    }
    this.afterimageSource=hero
  }
  get ghostRoots() { return this.afterimages.map(({ model }) => model.root) }
  get ghostStats() {
    return { visible: this.afterimages.filter(({model}) => model.root.visible).length,
      samples: this.afterimageSamples, ms: this.afterimageMs }
  }
  useCombatFx() {
    this.modern = new T.ShaderMaterial({
      side: T.DoubleSide, transparent: true, depthWrite: false,
      // Premultiplied: the HDR core adds light, the soft body only slightly veils what is behind.
      blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor,
      uniforms: { awakened: { value: 0 }, blade: { value: 0 }, gain: { value: 1 } },
      vertexShader: `attribute vec4 color; varying vec2 ribbon; varying float fade;
        void main(){ ribbon=uv; fade=color.a; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `uniform float awakened,gain,blade; varying vec2 ribbon; varying float fade;
        void main(){
          /* Tapering band: wide and hot at the blade, a thin cool wisp at the tail. */
          float width = mix(.10,.42,fade);
          float d = (ribbon.y-.70)/width;
          float body = exp(-d*d*1.6)*smoothstep(0.,.12,ribbon.y);
          float core = exp(-d*d*70.)*fade*fade;
          vec3 cool = vec3(.10,.20,.52), warm = vec3(1.10,.50,.14);
          vec3 steel = mix(cool,warm,fade*exp(-d*d*.9))*body*.55 + vec3(4.2,3.4,2.4)*core;
          vec3 ash = mix(vec3(.05,.01,.02),vec3(.95,.07,.09),fade)*body + vec3(2.2,.35,.18)*core;
          float trace = smoothstep(.1,.84,fade);
          float arc1 = exp(-1200.*pow(abs(ribbon.y-.91+.04*fade),2.));
          float arc2 = exp(-900.*pow(abs(ribbon.y-.40-.13*fade),2.));
          vec3 sky=mix(vec3(.02,.12,.68),vec3(.07,.87,1.4),fade)*body*.86
            +vec3(2.9,4.1,5.1)*core+vec3(4.6,2.65,.7)*arc1+vec3(.32,.87,1.1)*arc2;
          vec3 edge=mix(steel+vec3(2.2,1.3,.42)*arc1*fade,sky,blade);
          gl_FragColor = vec4(mix(edge,ash,awakened),1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          float a = clamp(body*(.18+.42*fade)+core+(.65*arc1+.32*arc2)*trace,0.,1.)*gain;
          gl_FragColor = vec4(gl_FragColor.rgb*a, a*.32);
        }`,
    })
    this.trail.material = this.modern
  }
  showForWarmup(group: T.Group) {
    group.add(new T.Mesh(this.trail.geometry, this.legacy))
  }
  configure(fx: CombatFx | undefined, strength: number) {
    this.gain = fx?.enabled ? strength : 1
    this.trail.material = fx?.enabled && this.modern ? this.modern : this.legacy
    this.trail.visible = !fx?.enabled || strength > 0
    if (this.modern) this.modern.uniforms.gain.value = strength
    this.afterimages.forEach(({ model, material }, i) => {
      if (model.root.visible) material.opacity = this.gain * (.24 - i * .045) * (this.rushFade / 20)
    })
  }
  event(e: GameEvent, tick: number, fx?: CombatFx, owner?: Enemy, stopped = false) {
    if (e.kind === 'shake') {
      this.heldShake += e.amount
      this.heldZoom ||= !!e.zoom
      if (!stopped) this.releaseShake()
    }
    if (e.kind === 'blur') this.blurUntil = tick + tuning.feel.blurHitTicks
    if (!fx && (e.kind === 'hit' || e.kind === 'armorBreak')) {
      const armor = e.kind === 'armorBreak'
      const count = armor ? 18 : e.attack === 'fury' ? 10 : e.crit ? 7 : 3
      for (let i = 0; i < count && this.sparks.length < 128; i++) {
        const a = e.id * 1.7 + i * 2.4 + (armor ? e.yaw : e.value),
          velocity = armor ? 7.3 : e.attack === 'fury' ? 6.2 : 3.8
        this.sparks.push({
          x: e.pos.x + (armor ? .5 * Math.sin(a) : 0),
          y: armor ? e.height + .24 * Math.cos(a) : 1.02,
          z: e.pos.z + (armor ? .5 * Math.cos(a) : 0),
          intensity: armor ? -1.6 : e.attack === 'fury' ? 3.5 : e.crit ? 2.8 : 1,
          vx: Math.sin(a) * velocity,
          vy: 1 + (i % 4) * 0.88,
          vz: Math.cos(a) * velocity,
          life: 0.11 + (i % 4) * 0.024,
          owner,
        })
      }
    }
    if (e.kind === 'hit') {
      owner ??= fx?.actor(e.id)
      if (e.attack === 'fury') this.furyHits.push({ event: e, owner })
      else this.number(e, owner)
    }
  }
  releaseShake() {
    this.shake = Math.min(1, this.shake + this.heldShake)
    if (this.heldZoom) this.zoom = tuning.feel.furyZoom
    this.heldShake = 0
    this.heldZoom = false
  }
  private number(e: Extract<GameEvent, { kind: 'hit' }>, owner?: Enemy) {
    if (this.numbers.length >= 90 && e.attack !== 'fury') return
    const el = document.createElement('span')
    el.className = 'damage' + (e.crit ? ' crit' : '') + (e.attack === 'fury' ? ' fury' : '')
    el.textContent = String(Math.round(e.value))
    document.body.append(el)
    this.numbers.push({ el, pos: e.pos, life: 0, owner })
  }
  reset() {
    this.history = []
    this.sparks = []
    this.furyHits = []
    this.rushPath = []
    this.rushFade = 0
    this.rushRibbon.visible = false
    for (const image of this.afterimages) {
      image.model.root.visible = false
      image.sampledAge = undefined
    }
    this.lastTick = -1
    this.lastAttack = ''
    this.lastAge = -1
    this.trailClock = this.trailLife = 0
    this.trailAttack = 'idle'
    this.trail.geometry.setDrawRange(0, 0)
    for (const n of this.numbers) n.el.remove()
    this.numbers = []
    this.zoom = this.shake = this.blurUntil = 0
    this.heldShake = 0
    this.heldZoom = false
  }
  trace(g: Game, samplePose: (alpha: number) => void, speed: number, fx: CombatFx | undefined, alreadySampled: boolean) {
    const p = g.player
    if (this.lastTick === g.tick) return
    this.lastTick = g.tick
    for (const number of this.numbers) number.life += number.owner?.impactClock.speedAt(g.tick) ?? 1
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const k = this.sparks[i]
      const dt = (k.owner?.impactClock.speedAt(g.tick) ?? 1) / 60
      k.life -= dt
      if (k.life <= 0) { this.sparks.splice(i, 1); continue }
      k.x += k.vx * dt
      k.y += k.vy * dt
      k.z += k.vz * dt
      k.vy -= 8 * dt
    }
    if (!speed) return
    const textured = !!fx
    const rate = p.attackRate * speed
    const clock = this.trailClock += rate
    this.traceRush(g, textured, rate)
    const propAttack=this.stage.hero instanceof LancerSkin && (p.state==='slam'||p.state==='toss')
    const spin = p.state === 'heavy2' || p.state === 'heavy3' || p.state === 'heavy4' || p.state === 'spinFinish'
    const light = p.state.startsWith('light')
    const carryWhirlwind = textured && p.state === 'fury' && this.trailAttack === 'heavy4' && this.history.length > 1
    const cutting=!p.blade || !isAttack(p.state) || p.age<=p.timing(p.state).wind+p.timing(p.state).active+1
    if (cutting && isAttack(p.state) && !propAttack && !carryWhirlwind && p.age >= Math.max(0, p.timing(p.state).wind - (textured && spin ? 8 : 3))) {
      if (this.lastAttack !== p.state || p.age < this.lastAge) this.history = []
      if (p.age !== this.lastAge || this.lastAttack !== p.state) {
        const samples = this.history.length
          ? Math.max(Math.ceil(rate), textured && p.state === 'heavy2' && this.stage.hero instanceof LancerSkin ? 3 : 1)
          : 1
        for (let i = 1; i <= samples; i++) {
          const alpha = i / samples
          if (samples > 1 || !alreadySampled) samplePose(alpha)
          const ends = ([1, -1] as const).map((end) => {
            const tip = new T.Vector3(), base = new T.Vector3()
            this.stage.hero.sampleTrail(tip, base, end)
            if (p.state === 'spinFinish' && !(this.stage.hero instanceof LancerSkin)) {
              tip.x = p.pos.x + (tip.x - p.pos.x) * 1.7
              tip.z = p.pos.z + (tip.z - p.pos.z) * 1.7
            }
            base.lerp(tip, p.blade ? light?.51:.06 : textured ? light ? .66 : .14 : .68)
            return { tip, base }
          })
          this.history.push({ ends, tick: clock - (1 - alpha) * rate })
        }
        this.trailAttack = p.state
        this.trailLife = textured ? (p.state === 'heavy4' ? 41 : p.state === 'heavy2' ? 26 : p.state === 'heavy3' ?
          Math.max(42, tuning.feel.eightTrailTicks) : light ? 6 : 19) :
          p.state === 'heavy3' ? tuning.feel.eightTrailTicks : tuning.feel.trailTicks
      }
    }
    this.lastAttack = p.state
    this.lastAge = p.age
    const lifetime = this.trailLife
    while (
      this.history.length &&
      (this.history[0].tick < clock - lifetime || this.history.length > maxTrail)
    )
      this.history.shift()
    this.written = 0
    const rounded = this.trailAttack === 'heavy2' || this.trailAttack === 'heavy3' || this.trailAttack === 'heavy4' || this.trailAttack === 'spinFinish'
    if (this.modern) {
      this.modern.uniforms.awakened.value = Number(p.awakened)
      this.modern.uniforms.blade.value = Number(!!p.blade)
    }
    for (let i = 1; i < this.history.length; i++) {
      const a = this.history[i - 1], b = this.history[i]
      const prev = this.history[i - 2] ?? a, next = this.history[i + 1] ?? b
      const segments = textured && rounded ? (this.trailAttack === 'heavy2' ? 2 : subdivisions) : 1
      for (let end = 0; end < (p.blade?1:2); end++) {
        for (let s = 0; s < segments; s++) {
          const first = s / segments, last = (s + 1) / segments
          const at = T.MathUtils.lerp(a.tick, b.tick, first), bt = T.MathUtils.lerp(a.tick, b.tick, last)
          const ap = Math.max(0, 1 - (clock - at) / Math.max(1, lifetime))
          const bp = Math.max(0, 1 - (clock - bt) / Math.max(1, lifetime))
          const [start, finish] = this.pair
          if (segments > 1) {
            for (const edge of ['tip', 'base'] as const) {
              const aa = prev.ends[end][edge], bb = a.ends[end][edge], cc = b.ends[end][edge], dd = next.ends[end][edge]
              curve(aa, bb, cc, dd, first, start[edge])
              curve(aa, bb, cc, dd, last, finish[edge])
            }
          } else {
            start.tip.copy(a.ends[end].tip); start.base.copy(a.ends[end].base)
            finish.tip.copy(b.ends[end].tip); finish.base.copy(b.ends[end].base)
          }
          if (textured) {
            start.base.lerp(start.tip, (1 - ap) * .92)
            finish.base.lerp(finish.tip, (1 - bp) * .92)
            if (this.trailAttack === 'heavy4') {
              start.tip.y += (1 - ap) * .65; start.base.y += (1 - ap) * .65
              finish.tip.y += (1 - bp) * .65; finish.base.y += (1 - bp) * .65
            }
          }
          const exponent = p.blade?1.16:rounded ? 1.7 : 2.4
          const af = textured ? ap ** exponent : ap
          const bf = textured ? bp ** exponent : bp
          this.vertex(start.tip, at, af, true, textured, p.awakened)
          this.vertex(start.base, at, af, false, textured, p.awakened)
          this.vertex(finish.tip, bt, bf, true, textured, p.awakened)
          this.vertex(finish.tip, bt, bf, true, textured, p.awakened)
          this.vertex(start.base, at, af, false, textured, p.awakened)
          this.vertex(finish.base, bt, bf, false, textured, p.awakened)
        }
      }
    }
    this.trail.geometry.setDrawRange(0, this.written)
    uploadUsed(this.trail.geometry.attributes.position as T.BufferAttribute, this.written)
    uploadUsed(this.trail.geometry.attributes.color as T.BufferAttribute, this.written)
    if (textured) uploadUsed(this.trail.geometry.attributes.uv as T.BufferAttribute, this.written)
  }
  private vertex(v: T.Vector3, at: number, fade: number, edge: boolean, textured: boolean, awakened: boolean) {
    const i = this.written++
    v.toArray(this.vertices, i * 3)
    this.ribbonUV[i * 2] = at
    this.ribbonUV[i * 2 + 1] = Number(edge)
    const c = i * 4
    this.trailColors[c] = textured ? 1 : awakened ? .37 : .90
    this.trailColors[c + 1] = textured ? 1 : awakened ? .014 : .81
    this.trailColors[c + 2] = textured ? 1 : awakened ? .024 : .62
    this.trailColors[c + 3] = textured || awakened ? fade : fade*fade*(edge ? .87 : .035)
  }
  trailPoints() {
    const out: number[][][] = [], pos = new T.Vector3()
    for (let i = 0; i < this.history.length - 1; i++) {
      const a = this.history[i], b = this.history[i + 1], prev = this.history[i - 1] ?? a, next = this.history[i + 2] ?? b
      for (let j = 0; j < subdivisions; j++) out.push(a.ends.map((e,k) =>
        curve(prev.ends[k].tip, e.tip, b.ends[k].tip, next.ends[k].tip, j / subdivisions, pos).toArray()))
    }
    if (this.history.length) out.push(this.history.at(-1)!.ends.map(e => e.tip.toArray()))
    return out
  }
  private traceRush(g: Game, textured: boolean, rate: number) {
    const p = g.player
    if (!p.furyRushing && !this.rushFade && !this.furyHits.length) return
    if (p.furyRushing) {
      if (p.swingTick === p.tick) {
        this.rushPath = [{ pos: p.prev, age: p.timing('fury').wind, yaw: p.yaw }]
        for (const image of this.afterimages) image.sampledAge = undefined
      }
      if (distance(p.prev, p.pos) > 0.01)
        this.rushPath.push({ pos: p.pos, age: p.poseAge('fury', p.age), yaw: p.yaw })
      this.rushFade = 20
    } else {
      for (const { event, owner } of this.furyHits) this.number(event, owner)
      this.furyHits.length = 0
      this.rushFade = Math.max(0, this.rushFade - rate)
    }
    const first = this.rushPath[0],
      last = this.rushPath.at(-1)
    const drawn = this.rushFade > 0 && first && last && first !== last
    this.rushRibbon.visible = !!drawn && !textured
    if (drawn && !textured) {
      this.rushRibbon.position.set((first.pos.x + last.pos.x) / 2, 0.055, (first.pos.z + last.pos.z) / 2)
      this.rushRibbon.rotation.y = last.yaw
      this.rushRibbon.scale.set(
        tuning.moves.fury.width * p.rangeFactor * 0.78,
        1,
        distance(first.pos, last.pos),
      )
      this.rushRibbon.material.color.setHex(p.awakened ? 0x60141b : 0xffd18b)
      this.rushRibbon.material.opacity = (0.25 * this.rushFade) / 20
    }
    this.afterimages.forEach((image, i) => {
      const { model, material } = image
      const prior = this.rushPath.at(-3 - i * 2)
      model.root.visible = !!(drawn && prior)
      if (!model.root.visible || !prior) return
      model.root.position.set(prior.pos.x, 0, prior.pos.z)
      model.root.rotation.set(0, prior.yaw, 0)
      material.opacity = this.gain * (0.24 - i * 0.045) * (this.rushFade / 20)
      // Cool steel-white, not a warm tan: a flat skin-tone silhouette of the heroine read as a bare figure.
      if (textured) material.color.setHex(p.awakened ? 0x582734 : 0xb9c9e6)
      else material.color.setHex(0xc7d6f2)
      if (this.touchDevice && image.sampledAge === prior.age) return
      const start = this.measureAfterimages ? performance.now() : 0
      model.pose({ action: 'fury', age: prior.age, stride: g.tick, fury: false })
      image.sampledAge = prior.age
      if (this.measureAfterimages) {
        this.afterimageSamples++
        this.afterimageMs += performance.now() - start
      }
    })
    if (!this.rushFade) this.rushPath.length = 0
  }
  line(x: number, z: number, xx: number, zz: number) {
    if (this.cursor + 6 > this.lines.length) return
    this.lines.set([x, 0.042, z, xx, 0.042, zz], this.cursor)
    this.cursor += 6
  }
  area(pos: Vec, yaw: number, a: Area) {
    const pt = (x: number, z: number) => ({
      x: pos.x + x * Math.cos(yaw) + z * Math.sin(yaw),
      z: pos.z - x * Math.sin(yaw) + z * Math.cos(yaw),
    })
    const segment = (p: Vec, q: Vec) => this.line(p.x, p.z, q.x, q.z)
    if (a.shape === 'box') {
      const w = a.width / 2,
        pts = [pt(-w, 0), pt(w, 0), pt(w, a.reach), pt(-w, a.reach)]
      pts.forEach((p, i) => segment(p, pts[(i + 1) % 4]))
      return
    }
    const angle = ((a.shape === 'sector' ? a.angle : 360) * Math.PI) / 180
    for (const r of a.shape === 'ring' ? [a.reach, Math.max(0, a.reach - a.width)] : [a.reach]) {
      let prev = pt(-Math.sin(angle / 2) * r, Math.cos(angle / 2) * r)
      if (a.shape === 'sector') segment(pos, prev)
      for (let i = 1; i <= 48; i++) {
        const t = angle * (i / 48 - 0.5),
          next = pt(Math.sin(t) * r, Math.cos(t) * r)
        segment(prev, next)
        prev = next
      }
      if (a.shape === 'sector') segment(prev, pos)
    }
  }
  update(g: Game, dt: number, textured: boolean, timing?: FrameProfile) {
    this.marker.visible = !textured && g.phase !== 'start'
    this.marker.position.copy(this.stage.hero.root.position)
    let written = 0
    const particlesStart = timing && performance.now()
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const k = this.sparks[i]
      this.streaks.set(
        [k.x, k.y, k.z, k.x - k.vx * 0.034, k.y - k.vy * 0.034, k.z - k.vz * 0.034],
        written,
      )
      const hot=k.intensity
      this.streakTints.set(hot < 0 ? [1.05,1.31,1.45,.32,.43,.51] :
        [hot,.69*hot,.35*hot,.43*hot,.17*hot,.042*hot],written)
      written += 6
    }
    this.sparkMesh.visible = !textured && written > 0
    this.sparkMesh.geometry.setDrawRange(0, written / 3)
    uploadUsed(this.sparkMesh.geometry.attributes.position as T.BufferAttribute, written / 3)
    uploadUsed(this.sparkMesh.geometry.attributes.color as T.BufferAttribute,written / 3)
    if (timing) timing.measure('particles', particlesStart!)
    this.shake *= Math.exp(-tuning.feel.shakeDecay * dt)
    this.zoom *= Math.exp(-11 * dt)
    const hudStart = timing && performance.now()
    for (let i = this.numbers.length - 1; i >= 0; i--) {
      const n = this.numbers[i]
      const age = n.life / Math.max(1, tuning.feel.numberTicks)
      if (age >= 1) {
        n.el.remove()
        this.numbers.splice(i, 1)
        continue
      }
      this.proj.set(n.pos.x, 1.52 + 1.9 * age - age * age, n.pos.z).project(this.stage.camera)
      n.el.style.display = this.proj.z > 1 ? 'none' : ''
      n.el.style.opacity = String(Math.min(1, (1 - age) * 3))
      n.el.style.transform = `translate(${(this.proj.x * 0.5 + 0.5) * innerWidth}px,${(0.5 - this.proj.y * 0.5) * innerHeight}px) scale(${tuning.feel.numberScale * (1 + 0.24 * Math.exp(-age * 8))})`
    }
    if (timing) timing.measure('hud', hudStart!)
    const sceneStart = timing && performance.now()
    this.cursor = 0
    if (!textured) for (const m of g.regions.marks) this.area(m.pos,m.yaw,m.area)
    if (!textured) for (const e of g.enemies)
      if ((e.state === 'wind' || e.state === 'active') && e.attack)
        this.area(e.target ?? e.pos, e.yaw, g.enemyArea(e))
    if (!textured) for (const b of g.bosses) {
      if ((b.state === 'wind' || b.state === 'active') && !b.poise.groggy)
        this.area(b.attackOrigin, b.attackYaw, b.area())
      for (const mark of b.marks) this.area(mark.pos, mark.yaw, mark.area)
      for (const w of b.waves)
        if (w.wait === 0)
          this.area(w.pos, 0, {
            shape: 'ring',
            reach: w.radius,
            width: tuning.boss.slam.ringWidth,
            angle: 360,
          })
    }
    if (this.debug && isAttack(g.player.state)) {
      const s = g.player.swing
      this.area(s?.origin ?? g.player.pos, g.player.yaw, s?.area ?? tuning.moves[g.player.state])
    }
    this.guides.geometry.setDrawRange(0, this.cursor / 3)
    uploadUsed(this.guides.geometry.attributes.position as T.BufferAttribute, this.cursor / 3)
    if (timing) timing.measure('scene', sceneStart!)
  }
}
