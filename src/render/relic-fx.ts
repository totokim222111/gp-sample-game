import * as T from 'three'
import type { GameEvent } from '../core/events'
import { Random, type Vec } from '../core/math'
import { uploadUsed } from './buffers'

type Proc = Extract<GameEvent, { kind: 'relic' }>
type Trace = { event: Proc; start: number; gain: number; color: T.Color }
const capacity = 12288
const colors = {
  nova: 0xff6030, quake: 0xffc454, lightning: 0x6fdcff, ward: 0xffec8d, rush: 0xf5bc53,
  gale: 0x84ecd5, frenzy: 0xff8950, mend: 0x7bffbe,
}

/** A single, bounded ribbon batch. Lightning forks are stable between 30 Hz updates. */
export class RelicFX {
  private positions = new T.BufferAttribute(new Float32Array(capacity * 3),3).setUsage(T.DynamicDrawUsage)
  private colors = new T.BufferAttribute(new Float32Array(capacity * 3),3).setUsage(T.DynamicDrawUsage)
  private material = new T.MeshBasicMaterial({
    vertexColors:true, transparent:true, blending:T.AdditiveBlending, depthWrite:false, side:T.DoubleSide,
  })
  private mesh: T.Mesh
  private traces: Trace[] = []
  private count = 0
  private flashes: number[] = []
  constructor(scene:T.Scene) {
    const geo = new T.BufferGeometry()
    geo.setAttribute('position',this.positions)
    geo.setAttribute('color',this.colors)
    this.material.forceSinglePass = true
    this.mesh = new T.Mesh(geo,this.material)
    this.mesh.visible = false
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 8
    scene.add(this.mesh)
  }
  play(event: Proc, tick: number) {
    const tint = colors[event.key as keyof typeof colors]
    if (!tint) return
    this.flashes = this.flashes.filter(t => tick - t < 60)
    const gain = this.flashes.length >= 3 ? .32 : 1
    if (gain === 1) this.flashes.push(tick)
    if (this.traces.length >= 8) this.traces.shift()
    this.traces.push({ event, start: tick, color:new T.Color(tint), gain })
  }
  reset() { this.traces.length = this.flashes.length = 0; this.mesh.visible = false }
  private vertex(x:number, y:number, z:number, c:T.Color, gain:number) {
    this.positions.setXYZ(this.count,x,y,z)
    this.colors.setXYZ(this.count++,c.r * gain,c.g * gain,c.b * gain)
  }
  private arc(origin:Vec, end:Vec, age:number, color:T.Color, gain:number, seed:number) {
    const rng = new Random(seed + Math.floor(Math.min(age,8) / 2) * 781)
    let x = origin.x, z = origin.z, y = 1.2
    for (let i=1; i<=16 && this.count+24<=capacity; i++) {
      const t=i/16, jitter = Math.sin(t*Math.PI)
      const u=origin.x+(end.x-origin.x)*t+(rng.next()-.5)*.6*jitter
      const v=origin.z+(end.z-origin.z)*t+(rng.next()-.5)*.6*jitter
      const h=1.2+jitter*(rng.next()*.54+.25)
      const a = gain*(age < 2 ? .5 : 2.6)
      if (age > 1 || t < .55) {
        for (const width of [.034,.14]) {
          const b = width > .1 ? a*.21 : a
          this.vertex(x,y-width,z,color,b)
          this.vertex(x,y+width,z,color,b)
          this.vertex(u,h+width,v,color,b)
          this.vertex(x,y-width,z,color,b)
          this.vertex(u,h+width,v,color,b)
          this.vertex(u,h-width,v,color,b)
        }
        if (i%4===2) {
          this.vertex(x,y,z,color,a*.65)
          this.vertex(x,y+.06,z,color,a*.65)
          this.vertex(u+(rng.next()-.5)*.8,h-.56,v+(rng.next()-.5)*.8,color,0)
        }
      }
      x=u; z=v; y=h
    }
  }
  update(tick:number, strength:number) {
    if (!this.traces.length) { this.mesh.visible=false; return }
    this.count = 0
    let live = 0
    for (const trace of this.traces) {
      const {event:e, color:c, start} = trace, age = Math.max(0,tick-start)
      const u = age / (e.arcs ? 14 : 29)
      if (u >= 1) continue
      this.traces[live++] = trace
      if (strength <= 0) continue
      const a = (1-u)**1.4 * trace.gain * strength
      if (e.arcs) {
        e.arcs.forEach((end,i)=>this.arc(e.pos,end,age,c,a,start+i*183))
        continue
      }
      const size = e.radius, big = size > 2
      const r = size*(.22+.78*(1-(1-u)**4))
      const h = .065 + (big ? .04 : .8) * u
      const {x,z} = e.pos
      for (let i=0; i<64 && this.count+21 <= capacity; i++) {
        const t=i*Math.PI/32, t2=t+Math.PI/32
        const x1=Math.sin(t), z1=Math.cos(t), x2=Math.sin(t2), z2=Math.cos(t2)
        const b = a*(1.2+.65*Math.sin(i*2+start))
        for (const width of [.045, big ? .46 : .22]) {
          const s=r-width, v=width>.1?b*.6:b*2.8
          this.vertex(x+x1*r,h,z+z1*r,c,v)
          this.vertex(x+x2*r,h,z+z2*r,c,v)
          this.vertex(x+x1*s,h,z+z1*s,c,0)
          this.vertex(x+x1*s,h,z+z1*s,c,0)
          this.vertex(x+x2*r,h,z+z2*r,c,v)
          this.vertex(x+x2*s,h,z+z2*s,c,0)
        }
        if (i%3===0) {
          const top = (big?.9:1.6) * (.7+.3*Math.cos(i*52)) * Math.sin(Math.PI*u)
          this.vertex(x+x1*r,h,z+z1*r,c,b*1.5)
          this.vertex(x+x2*r,h,z+z2*r,c,b*.2)
          this.vertex(x+x2*r*1.05,h+top,z+z2*r*1.05,c,.03)
        }
      }
    }
    this.traces.length=live
    this.mesh.visible=this.count>0
    this.mesh.geometry.setDrawRange(0,this.count)
    uploadUsed(this.positions,this.count)
    uploadUsed(this.colors,this.count)
  }
}
