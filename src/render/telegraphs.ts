import * as T from 'three'
import { enemies, miniRules } from '../data/enemies'
import { tuning } from '../data/tuning'
import type { Area } from '../combat/geometry'
import type { Game } from '../core/game'
import { offset, type Vec } from '../core/math'
import { uploadUsed } from './buffers'

export const warningColors = {
  tide:new T.Color(0x37f3e3), frost:new T.Color(0x664cff), flame:new T.Color(0xff9233),
  danger: new T.Color(0xd44b2c), locked: new T.Color(0xec5133), net: new T.Color(0xb7a98d),
  oil: new T.Color(0xdc8539), pike: new T.Color(0xd9a76c), rock: new T.Color(0xd44b2c),
}
type Tint = keyof typeof warningColors
export type Warning = { pos: Vec; yaw: number; area: Area; progress: number; tint: Tint; active: boolean }
const circle = (reach: number): Area => ({ shape: 'circle', reach, width: 0, angle: 360 })

export function combatWarnings(g: Game, visit: (w: Warning) => void) {
  const add = (pos: Vec, yaw: number, area: Area, progress: number, tint: Tint = 'danger', active = false) =>
    visit({ pos, yaw, area, progress: Math.min(1, Math.max(0, progress)), tint, active })
  for (const e of g.enemies) {
    const attack = e.attack
    if (e.kind === 'hound' && g.minis.ordered(e)) {
      add(e.pos, e.yaw, enemies.hound.attacks[0].area, e.owner!.poseAge / e.owner!.wind, 'locked')
      continue
    }
    if (!attack || (e.state !== 'wind' && e.state !== 'active')) continue
    if (e.kind === 'mace' && e.attackIndex === 0 && e.state === 'active' && !e.followUp && e.age >= e.active) {
      add(e.pos, e.yaw, enemies.mace.attacks[0].area, (e.poseAge - e.active) / miniRules.mace.sweepGap)
      continue
    }
    const active = e.state === 'active', progress = active ? 1 : e.poseAge / e.wind
    const locked = attack.charge ? e.age >= e.wind - attack.charge.lock :
      (e.definition?.role === 'mini' || e.kind === 'hound') && e.kind !== 'armored' && progress > .85
    const tint = attack.zone ? (attack.zone.type === 'net' ? 'net' : 'oil')
      : locked ? 'locked' : e.kind === 'pike' || e.formation !== undefined ? 'pike' : 'danger'
    const base = e.spirit===2 && active ? {...g.enemyArea(e),reach:Math.max(0,e.chargeLeft)} : g.enemyArea(e)
    const radius = attack.zone && e.target ? attack.zone.radius : attack.ignite?.radius
    const area = radius === undefined || radius === base.reach ? base : { ...base, shape: 'circle' as const, reach: radius }
    add(e.target ?? e.pos, e.yaw, area, progress, tint, active)
  }
  for (const b of g.bosses) {
    if ((b.state === 'wind' || b.state === 'active') && !b.poise.groggy)
      add(b.attackOrigin, b.attackYaw, b.area(), b.state === 'active' ? 1 : b.age / Math.max(1, b.wind), 'danger', b.state === 'active')
    for (const mark of b.marks) {
      const progress = b.markProgress(mark, g.tick)
      add(mark.pos, mark.yaw, mark.area, progress, mark.kind === 'rock' ? 'rock' : mark.wind * (1 - progress) < 16 ? 'oil' : 'danger')
    }
    for (const w of b.waves) if (w.wait === 0)
      add(w.pos, 0, { shape: 'ring', reach: w.radius, width: tuning.boss.slam.ringWidth, angle: 360 }, 1, 'danger', true)
  }
  for(const mark of g.regions.marks){
    const t=g.regions.progressOf(mark)
    add(mark.pos,mark.yaw,mark.area,t,t>.83?'locked':mark.realm===2?'tide':mark.realm===3?'frost':'flame')
  }
  const shell = enemies.gunner.attacks[0]
  for (const salvo of g.minis.salvos.values()) for (const mark of salvo.marks) {
    const progress = 1 - (mark.landsAt - g.tick) / shell.wind
    add(mark.pos, 0, shell.area, progress, progress > .85 ? 'locked' : 'oil')
  }
  for (const b of g.minis.barrels) add(b.pos, 0, circle(miniRules.gunner.blastRadius), 1 - b.left / enemies.gunner.attacks[1].area.reach)
  for (const { enemy, until, blast, warning = 45 } of g.enemyCombat.fuses) if (until - g.tick <= warning)
    add(enemy.pos, 0, circle(blast.radius), 1 - (until - g.tick) / warning)
}

const vertex = `
  attribute vec4 footprint;
  attribute vec4 placement;
  attribute vec4 ink;
  attribute float kind;
  varying vec2 local;
  varying vec2 world;
  flat varying vec4 shape;
  flat varying vec4 tint;
  flat varying float type;
  void main() {
    shape = footprint;
    type = kind;
    tint = ink;
    vec2 halfSize = kind == 3. ? vec2(footprint.y, footprint.x)*.5 : vec2(footprint.x);
    local = position.xy * 2. * halfSize;
    if (kind == 3.) local.y += halfSize.y;
    float s = sin(placement.z), c = cos(placement.z);
    world = placement.xy + mat2(c, -s, s, c)*local;
    gl_Position = projectionMatrix * viewMatrix * vec4(world.x, placement.w, world.y, 1.);
  }
`
const fragment = `
  uniform sampler2D atlas;
  uniform float bias;
  varying vec2 local;
  varying vec2 world;
  flat varying vec4 shape;
  flat varying vec4 tint;
  flat varying float type;
  void main() {
    float radius = length(local);
    float inside = shape.x - radius;
    float fill = radius / max(.001,shape.x);
    if (type == 1.) {
      float edge = sin(shape.z) * local.y - cos(shape.z)*abs(local.x);
      if (shape.z < 1.5707 && dot(vec2(sin(shape.z),cos(shape.z)),vec2(abs(local.x),local.y)) < 0.) edge = -radius;
      inside = min(inside, edge);
    } else if (type == 2.) {
      inside = min(inside, radius - max(0.,shape.x-shape.y));
    } else if (type == 3.) {
      inside = min(shape.y*.5-abs(local.x), min(local.y,shape.x-local.y));
      fill = local.y / max(.001,shape.x);
    }
    if (inside < 0.) discard;
    float grain = texture2D(atlas, (vec2(5.,3.) + mix(vec2(.06), vec2(.94), fract(world*.38))) / vec2(8.,4.), bias).a;
    float blur = clamp(shape.x*.022,.032,.10);
    float edge = (1.-smoothstep(blur*.76,blur*2.15,inside))*smoothstep(0.,blur*.32,inside);
    float interior = smoothstep(0.,blur,inside);
    float spread = (1.-smoothstep(shape.w,shape.w+.054,fill))*interior;
    float ready = smoothstep(.80,1.,shape.w);
    float front = exp(-abs(fill-shape.w)*52.)*interior*(1.-ready);
    float alpha = edge*(.56+.23*ready) + interior*.014 + (spread*.095 + front*.094)*(.69+.44*grain);
    vec3 inkColor = tint.rgb * (.74+.15*grain + edge*(.36+.83*ready));
    if (tint.a > .5) { alpha = edge*.70+spread*.049; inkColor *= 1.+edge*.33; }
    gl_FragColor = vec4(inkColor, alpha);
    #include <colorspace_fragment>
  }
`

export class Telegraphs {
  private readonly geometry = new T.InstancedBufferGeometry()
  private readonly capacity = 768
  private readonly place = this.attribute('placement', 4)
  private readonly area = this.attribute('footprint', 4)
  private readonly color = this.attribute('ink', 4)
  private readonly type = this.attribute('kind', 1)
  private readonly mesh: T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>
  private tick = -1
  private visible = true
  get count() { return this.geometry.instanceCount }
  constructor(scene: T.Scene, atlas: T.Texture) {
    const plane = new T.PlaneGeometry()
    this.geometry.index = plane.index
    this.geometry.setAttribute('position', plane.attributes.position)
    this.geometry.instanceCount = 0
    this.mesh = new T.Mesh(this.geometry, new T.ShaderMaterial({
      vertexShader: vertex, fragmentShader: fragment, transparent: true, depthWrite: false, side: T.DoubleSide,
      uniforms: { atlas: { value: atlas }, bias: { value: 0 } },
    }))
    this.mesh.frustumCulled = false
    this.mesh.visible = false
    this.mesh.renderOrder = 14
    scene.add(this.mesh)
  }
  private attribute(name: string, width: number) {
    const a = new T.InstancedBufferAttribute(new Float32Array(this.capacity * width), width).setUsage(T.DynamicDrawUsage)
    this.geometry.setAttribute(name, a)
    return a
  }
  setVisible(visible: boolean) { this.visible = visible; this.mesh.visible = visible && this.count > 0 }
  warmDrawing(enabled: boolean) {
    this.geometry.instanceCount = enabled ? 1 : 0
    this.mesh.visible = enabled
  }
  reset() { this.tick = -1 }
  update(g: Game, bias: number, force: boolean) {
    this.mesh.material.uniforms.bias.value = bias
    if (!force && this.tick === g.tick) return
    this.tick = g.tick
    this.geometry.instanceCount = 0
    combatWarnings(g, ({ pos, yaw, area, progress, tint, active }) => {
      const i = this.count
      if (i >= this.capacity || area.reach <= 0) return
      const kind = area.shape === 'circle' ? 0 : area.shape === 'sector' ? 1 : area.shape === 'ring' ? 2 : 3
      const c = warningColors[tint]
      this.place.setXYZW(i, pos.x, pos.z, yaw, .055)
      this.area.setXYZW(i, area.reach, area.width, area.angle * Math.PI / 360, progress)
      this.color.setXYZW(i, c.r, c.g, c.b, Number(active))
      this.type.setX(i, kind)
      this.geometry.instanceCount++
    })
    this.setVisible(this.visible)
    if (this.count) for (const a of [this.place, this.area, this.color, this.type]) uploadUsed(a, this.count)
  }
  visibleMarks(camera: T.Camera) {
    const point = new T.Vector3()
    let count = 0
    for (let i = 0; i < this.count; i++) {
      const pos = { x: this.place.getX(i), z: this.place.getY(i) }
      const center = this.type.getX(i) === 3 ? offset(pos, this.place.getZ(i), this.area.getX(i) / 2) : pos
      point.set(center.x, .055, center.z).project(camera)
      if (Math.abs(point.x) < .83 && Math.abs(point.y) < .75 && Math.abs(point.z) < 1) count++
    }
    return count
  }
}
