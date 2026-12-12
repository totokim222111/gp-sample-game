import * as T from 'three'
import type { Game } from '../core/game'
import { offset, type Vec } from '../core/math'
import { enemies, miniRules } from '../data/enemies'
import type { Area } from '../combat/geometry'
import { uploadUsed } from './buffers'
import type { DestructionAssets } from './destruction-assets'
import type { CombatFx } from './combat-fx'
import type { FortressAssets } from './fortress'
import { ProjectileMeshes } from './projectile-meshes'

const colors = {
  warn: new T.Color(0xff5236).multiplyScalar(1.32),
  stone: new T.Color(0x858678),
  lock: new T.Color(0xff5c41),
  net: new T.Color(0xddd8c7),
  oil: new T.Color(0xfa933f),
  pike: new T.Color(0xe6b360),
  drum: new T.Color(0xe6c481),
  blast: new T.Color(0xff9a47),
}
const stamp = new T.Object3D()
const zoneVertex = `
  varying vec2 uvZone;
  void main() {
    uvZone = uv;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }
`
const fireFragment = `
  uniform float clock;
  varying vec2 uvZone;
  void main() {
    vec2 p = uvZone * 2.0 - 1.0;
    float r = length(p);
    float flicker = sin(18.0 * p.x + 4.0 * sin(9.0 * p.y) - 13.0 * clock);
    float wav = sin(20.0 * r + 3.0 * flicker - 16.0 * clock);
    vec3 tint = mix(vec3(.52,.095,.014), vec3(1.,.47,.10), .5 + .5 * wav);
    gl_FragColor = vec4(tint, (1.0-smoothstep(.8,1.,r)) * (.4+.18*flicker));
    #include <colorspace_fragment>
  }
`
const netFragment = `
  varying vec2 uvZone;
  void main() {
    vec2 p = uvZone * 2. - 1.;
    vec2 cell = abs(fract(vec2(p.x + p.y, p.x - p.y) * 5.) - .5);
    float rope = 1. - smoothstep(.035,.09,min(cell.x,cell.y));
    float edge = 1. - smoothstep(.91,1.,length(p));
    gl_FragColor = vec4(vec3(.46,.47,.44), edge * (.12+.72*rope));
    #include <colorspace_fragment>
  }
`
export class EnemyEffects {
  private pulses: T.InstancedMesh
  private rings: T.InstancedMesh
  private strips: T.InstancedMesh
  private sectors: T.InstancedMesh
  private pillars: T.InstancedMesh
  private flights: T.Group[] = []
  private payloads: T.InstancedMesh
  private nets: T.InstancedMesh
  private fires: T.InstancedMesh
  private clock = { value: 0 }
  private updatedTick = -1
  private usedBarrelModels = false
  private fx?: CombatFx
  private props?: FortressAssets
  private models?: ProjectileMeshes
  private textured = false
  private reviewMarks = true
  private blasts: { pos: Vec; radius: number; tick: number }[] = []
  constructor(private scene: T.Scene) {
    const basic = new T.MeshBasicMaterial({
      transparent: true,
      opacity: 0.77,
      depthWrite: false,
      side: T.DoubleSide,
    })
    const flat = new T.PlaneGeometry(2, 2)
    const ground = (fragmentShader: string) =>
      new T.ShaderMaterial({
        vertexShader: zoneVertex,
        fragmentShader,
        uniforms: { clock: this.clock },
        depthWrite: false,
        transparent: true,
        side: T.DoubleSide,
      })
    this.rings = this.batch(scene, new T.RingGeometry(0.92, 1, 32), basic, 512)
    const pulse = basic.clone()
    pulse.opacity = .18
    this.pulses = this.batch(scene,new T.RingGeometry(.988,1,96),pulse,128)
    this.strips = this.batch(scene, flat, basic, 512)
    this.sectors = this.batch(scene, new T.RingGeometry(0.92, 1, 28, 1, -Math.PI * 11 / 12, Math.PI * 5 / 6), basic, 64)
    this.pillars = this.batch(scene, new T.CylinderGeometry(0.42, 0.46, 2.8, 7), new T.MeshStandardMaterial({ color: 0x969784 }), 12)
    this.payloads = this.batch(scene, new T.IcosahedronGeometry(1, 0), new T.MeshBasicMaterial(), 256)
    this.rings.setColorAt(0, colors.warn)
    this.strips.setColorAt(0, colors.warn)
    this.sectors.setColorAt(0, colors.warn)
    this.pulses.setColorAt(0, colors.drum)
    this.payloads.setColorAt(0, colors.stone)
    this.nets = this.batch(scene, flat, ground(netFragment), 256)
    this.fires = this.batch(scene, flat, ground(fireFragment), 4)
  }
  showReviewMarks(visible:boolean){
    this.reviewMarks = visible
    this.fx?.warnings.setVisible(visible)
    for(const batch of [this.rings,this.strips,this.sectors,this.pulses]){
      const mat=batch.material as T.Material
      mat.visible=visible
    }
  }
  get warningCount() { return this.textured ? this.fx!.warnings.count : this.rings.count + this.strips.count + this.sectors.count }
  visibleMarks(camera: T.Camera) {
    if (this.textured) return this.fx!.warnings.visibleMarks(camera)
    const point = new T.Vector3(), matrix = new T.Matrix4()
    let count = 0
    for (const mesh of [this.rings,this.strips,this.sectors]) for (let i=0;i<mesh.count;i++) {
      mesh.getMatrixAt(i,matrix)
      point.setFromMatrixPosition(matrix).project(camera)
      if (Math.abs(point.x)<.83 && Math.abs(point.y)<.75 && Math.abs(point.z)<1) count++
    }
    return count
  }

  private warning(pos: Vec, yaw: number, area: Area, progress: number, color = colors.warn) {
    const { reach, width, shape, angle } = area
    if (shape === 'circle') {
      this.ground(this.rings, pos, reach, reach, 0.055, 0, color)
      const r = reach * Math.max(0.06, progress)
      this.ground(this.rings, pos, r, r, 0.057, 0, color)
    } else if (shape === 'sector') {
      this.ground(this.sectors, pos, reach, reach, 0.055, yaw, color)
      for (const side of [-1, 1]) {
        const edge = yaw + side * angle * Math.PI / 360
        this.ground(this.strips, offset(pos, edge, reach / 2), 0.045, reach / 2, 0.055, edge, color)
      }
    } else {
      const center = offset(pos, yaw, reach / 2)
      for (const side of [-1, 1])
        this.ground(this.strips, offset(center, yaw + Math.PI / 2, side * width / 2), 0.061, reach / 2, 0.055, yaw, color)
      this.ground(this.strips, offset(pos, yaw, reach), width / 2, 0.061, 0.055, yaw, color)
    }
  }

  private batch(scene: T.Scene, geometry: T.BufferGeometry, material: T.Material, capacity: number) {
    const m = new T.InstancedMesh(geometry, material, capacity)
    m.instanceMatrix.setUsage(T.DynamicDrawUsage)
    m.count = 0
    m.visible = false
    m.frustumCulled = false
    scene.add(m)
    return m
  }

  blast(pos: Vec, radius: number, tick: number) {
    this.blasts.push({ pos, radius, tick })
    this.updatedTick = -1
  }
  reset() {
    this.blasts.length = 0
    this.updatedTick = -1
  }
  get pillarFlights() { return this.pillars.count+this.flights.filter(o=>o.visible).length }

  private ground(
    mesh: T.InstancedMesh,
    pos: Vec,
    x: number,
    z: number,
    y: number,
    yaw = 0,
    color?: T.Color,
  ) {
    if (this.textured) return
    if (mesh.count >= mesh.instanceMatrix.count) return
    stamp.position.set(pos.x, y, pos.z)
    stamp.rotation.set(-Math.PI / 2, 0, yaw, 'YXZ')
    stamp.scale.set(x, z, 1)
    stamp.updateMatrix()
    mesh.setMatrixAt(mesh.count, stamp.matrix)
    if (color) mesh.setColorAt(mesh.count, color)
    mesh.count++
  }

  useCombatFx(fx: CombatFx, props: FortressAssets) {
    this.fx = fx
    this.props = props
    this.models = new ProjectileMeshes(this.scene, props)
    fx.warnings.setVisible(this.reviewMarks)
  }

  update(game: Game, modelBarrels: boolean, destruction: DestructionAssets | undefined, inspect: boolean, alpha: number) {
    // Telegraph poses and thrown pillars use simulation ticks. Reuse the
    // instance buffers between ticks while the camera renders interpolated frames.
    const textured = this.fx?.enabled === true
    if (!inspect && this.updatedTick===game.tick && this.usedBarrelModels===modelBarrels &&
        this.textured === textured && !(textured && game.shots.length)) return false
    this.textured = textured
    const models = textured ? this.models : undefined
    this.models?.begin()
    this.updatedTick = game.tick
    this.usedBarrelModels = modelBarrels
    const batches = [this.pulses,this.rings, this.strips, this.sectors, this.pillars, this.payloads, this.nets, this.fires]
    for (const mesh of batches) mesh.count = 0
    let flights = 0
    this.clock.value = game.tick / 60
    for (const z of game.enemyCombat.zones) {
      this.ground(z.type === 'net' ? this.nets : this.fires, z.pos, z.radius, z.radius, 0.028)
    }
    for (const b of game.bosses) {
      if (b.state === 'wind' && !b.poise.groggy) {
        const area = b.area(), t = b.age / Math.max(1, b.wind)
        if (area.shape === 'box' || area.shape === 'circle') this.warning(b.attackOrigin, b.attackYaw, area, t)
        if (b.mode === 'pillar' && b.target && t >= 0.67 && flights < this.pillars.instanceMatrix.count) {
          const a = (t - 0.67) / 0.33
          stamp.position.set(T.MathUtils.lerp(b.pos.x, b.target.x, a), 3.8 * (1 - a) + 15 * a * (1 - a), T.MathUtils.lerp(b.pos.z, b.target.z, a))
          stamp.rotation.set(a * 6, b.yaw, 0)
          stamp.scale.setScalar(1)
          if (destruction || (textured && this.props)) {
            let model = this.flights[flights]
            if (!model) {
              model = this.flights[flights] = new T.Group()
              const stone = destruction?.model('carry-pillar-1',true) ?? this.props!.model('rock')
              stone.position.y = -.49
              model.add(stone)
              this.scene.add(model)
            }
            model.visible = true
            model.position.copy(stamp.position)
            model.rotation.copy(stamp.rotation)
            model.scale.setScalar(1.55)
          } else {
            stamp.updateMatrix()
            this.pillars.setMatrixAt(this.pillars.count++, stamp.matrix)
          }
          flights++
        }
      }
      for (const mark of b.marks) {
        const progress = b.markProgress(mark, game.tick)
        const remaining = mark.wind * (1 - progress)
        if (mark.kind === 'crack') {
          this.ground(this.strips, offset(mark.pos, mark.yaw, mark.area.reach / 2), 0.1 + 0.25 / (1 + remaining / 12),
            mark.area.reach / 2, 0.066, mark.yaw, remaining < 16 ? colors.oil : colors.warn)
          continue
        }
        const t = progress
        this.warning(mark.pos, 0, mark.area, t)
        if (this.payloads.count >= this.payloads.instanceMatrix.count) continue
        const angle = Math.atan2(mark.pos.x, mark.pos.z)
        stamp.position.set(T.MathUtils.lerp(44 * Math.sin(angle), mark.pos.x, t),
          7 * (1 - t) + 24 * t * (1 - t), T.MathUtils.lerp(44 * Math.cos(angle), mark.pos.z, t))
        stamp.rotation.set(t * 4, angle, t)
        stamp.scale.set(0.65, 0.75, 0.57)
        stamp.updateMatrix()
        if (models) models.draw('rock', stamp.position, stamp.rotation, 1.28)
        else {
          this.payloads.setMatrixAt(this.payloads.count, stamp.matrix)
          this.payloads.setColorAt(this.payloads.count++, colors.stone)
        }
      }
    }
    const shell = enemies.gunner.attacks[0]
    for (const salvo of game.minis.salvos.values()) {
      for (const mark of salvo.marks) {
        const t = 1 - (mark.landsAt - game.tick) / shell.wind
        this.warning(mark.pos, 0, shell.area, t, t > 0.85 ? colors.lock : colors.oil)
        if (t < 0.43 || this.payloads.count >= this.payloads.instanceMatrix.count) continue
        const arc = (t - 0.43) / 0.57
        stamp.position.set(
          T.MathUtils.lerp(mark.origin.x, mark.pos.x, arc),
          0.95 * (1 - arc) + 40 * arc * (1 - arc),
          T.MathUtils.lerp(mark.origin.z, mark.pos.z, arc),
        )
        stamp.rotation.set(arc * 8, 0, 0)
        stamp.scale.setScalar(0.24)
        stamp.updateMatrix()
        if (models) models.draw('shell', stamp.position, stamp.rotation, 1.18)
        else {
          this.payloads.setMatrixAt(this.payloads.count, stamp.matrix)
          this.payloads.setColorAt(this.payloads.count++, colors.oil)
        }
      }
    }
    for (const b of game.minis.barrels) {
      this.ground(this.rings, b.pos, miniRules.gunner.blastRadius, miniRules.gunner.blastRadius, 0.055, 0, colors.warn)
      if (modelBarrels) continue
      if (this.payloads.count >= this.payloads.instanceMatrix.count) break
      stamp.position.set(b.pos.x, 0.34, b.pos.z)
      stamp.rotation.set(b.left * 3, b.yaw, 0, 'YXZ')
      stamp.scale.set(0.37, 0.37, 0.44)
      stamp.updateMatrix()
      if (models) models.draw('barrel', stamp.position, stamp.rotation, .81)
      else {
        this.payloads.setMatrixAt(this.payloads.count, stamp.matrix)
        this.payloads.setColorAt(this.payloads.count++, colors.blast)
      }
    }
    for (const e of game.enemies) {
      const aura = e.definition?.traits.find((t) => t.kind === 'aura')
      if (aura && game.enemyCombat.isPlaying(e)) {
        this.ground(this.pulses, e.pos, aura.radius, aura.radius, 0.035, 0, colors.drum)
      }
      if (e.kind === 'hound' && game.minis.ordered(e)) {
        this.warning(e.pos, e.yaw, enemies.hound.attacks[0].area, e.owner!.age / e.owner!.wind, colors.lock)
        continue
      }
      if (e.kind === 'mace' && e.attackIndex === 0 && e.state === 'active' && !e.followUp && e.age >= e.active) {
        this.warning(e.pos, e.yaw, enemies.mace.attacks[0].area, (e.age - e.active) / miniRules.mace.sweepGap)
      }
      if (e.state !== 'wind') continue
      const attack = e.attack
      if (!attack) continue
      const t = Math.min(1, e.age / e.wind)
      if (e.rangedMelee) {
        this.warning(e.pos, e.yaw, attack.area, t)
      } else if (e.kind === 'hound' || (e.definition?.role === 'mini' && e.kind !== 'armored')) {
        if (!((e.kind === 'gunner' && e.attackIndex === 0) || (e.kind === 'houndmaster' && e.attackIndex === 1)))
          this.warning(e.pos, e.yaw, attack.area, t, t > 0.85 ? colors.lock : colors.warn)
      } else if (attack.zone && e.target) {
        const color = attack.zone.type === 'net' ? colors.net : colors.oil
        const radius = attack.zone.radius
        this.ground(this.rings, e.target, radius, radius, 0.052, 0, color)
        this.ground(
          this.rings,
          e.target,
          radius * Math.max(0.05, t),
          radius * Math.max(0.05, t),
          0.055,
          0,
          color,
        )
        const arc = Math.max(0, (t - 0.45) / 0.55)
        if (arc > 0 && this.payloads.count < this.payloads.instanceMatrix.count) {
          stamp.position.set(
            T.MathUtils.lerp(e.pos.x, e.target.x, arc),
            1.25 * (1 - arc) + 8 * arc * (1 - arc),
            T.MathUtils.lerp(e.pos.z, e.target.z, arc),
          )
          stamp.rotation.set(arc * 5, 0, 0)
          stamp.scale.setScalar(0.24)
          stamp.updateMatrix()
          if (models) {
            if (attack.zone.type === 'fire') models.draw('jar', stamp.position, stamp.rotation, .63)
          } else {
            this.payloads.setMatrixAt(this.payloads.count, stamp.matrix)
            this.payloads.setColorAt(this.payloads.count++, color)
          }
        }
      } else if (attack.charge || e.formation !== undefined || e.kind === 'pike') {
        const locked = attack.charge && e.age >= e.wind - attack.charge.lock
        const { reach, width } = attack.area
        const center = offset(e.pos, e.yaw, reach / 2)
        const color = attack.charge ? (locked ? colors.lock : colors.warn) : colors.pike
        for (const side of [-1, 1])
          this.ground(
            this.strips,
            offset(center, e.yaw + Math.PI / 2, (side * width) / 2),
            locked ? 0.082 : 0.04,
            reach / 2,
            0.053,
            e.yaw,
            color,
          )
        if (locked)
          this.ground(this.strips, offset(e.pos, e.yaw, reach), width / 2, 0.12, 0.054, e.yaw, color)
      } else if (attack.ignite) {
        const r = attack.ignite.radius
        this.ground(this.rings, e.pos, r, r, 0.049, 0, colors.warn)
      }
    }
    for (const { enemy, until, blast, warning = 45 } of game.enemyCombat.fuses) {
      if (until - game.tick <= warning)
        this.ground(this.rings, enemy.pos, blast.radius, blast.radius, 0.052, 0, colors.warn)
    }
    this.blasts = this.blasts.filter((b) => game.tick - b.tick < 20)
    for (const b of this.blasts) {
      const r = b.radius * (0.25 + (0.75 * (game.tick - b.tick)) / 20)
      this.ground(this.rings, b.pos, r, r, 0.075, 0, colors.blast)
    }
    if (models) for (const shot of game.shots) {
      const kind = shot.visual
      stamp.position.set(T.MathUtils.lerp(shot.prev.x, shot.pos.x, alpha), 1.08, T.MathUtils.lerp(shot.prev.z, shot.pos.z, alpha))
      stamp.rotation.set(Math.sin(shot.travel*.85)*.21, shot.yaw, shot.travel*(kind === 'spear' ? 1.9 : 5.2), 'YXZ')
      models.draw(kind, stamp.position, stamp.rotation, kind === 'knife' ? 1.24 : 1)
    }
    this.models?.finish()
    for (const mesh of batches) {
      mesh.visible = mesh.count > 0
      uploadUsed(mesh.instanceMatrix, mesh.count)
      if (mesh.instanceColor) uploadUsed(mesh.instanceColor, mesh.count)
    }
    let movingShadow = Boolean(destruction && flights)
    for (let i=flights;i<this.flights.length;i++) {
      movingShadow ||= this.flights[i].visible
      this.flights[i].visible = false
    }
    return movingShadow
  }
}
