import * as T from 'three'
import type { Game } from '../core/game'
import { keeperName } from '../data/realms'
import { miniNames, miniRules } from '../data/enemies'

type MiniKind = keyof typeof miniNames
const vertexShader = `
  varying vec2 uvLabel;
  uniform float lift, scaleLabel;
  void main() {
    uvLabel = uv;
    vec4 view = modelViewMatrix * vec4(0., 0., 0., 1.);
    view.xy += position.xy * scaleLabel;
    view.y += lift;
    gl_Position = projectionMatrix * view;
  }
`
const fragmentShader = `
  uniform sampler2D title;
  uniform vec3 meters;
  varying vec2 uvLabel;
  void main() {
    vec2 p = uvLabel;
    float x = (p.x - .17) / .66;
    vec4 ink = texture2D(title, p);
    if (x >= 0. && x <= 1.) {
      float fill = -1.;
      vec3 tint;
      if (p.y > .33 && p.y < .44) {
        fill = meters.x;
        tint = vec3(.66, .09, .06);
      } else if (p.y > .19 && p.y < .27) {
        fill = meters.y;
        tint = vec3(.19, .63, .73);
      } else if (meters.z > 0. && p.y > .07 && p.y < .13) {
        fill = meters.z;
        tint = vec3(.91, .65, .22);
      }
      if (fill >= 0.) ink = vec4(x < fill ? tint : vec3(.039, .032, .027), .95);
    }
    if (ink.a < .025) discard;
    gl_FragColor = ink;
    #include <colorspace_fragment>
  }
`
const headHeight: Record<MiniKind, number> = {
  armored: 2.4,
  mace: 2.68,
  houndmaster: 2.39,
  tower: 3.2, // Clear the raised shield so both gauges and durability stay visible.
  gunner: 2.2,
}
const labelWidth = 2.0
const labelHeight = 0.69
type Label = T.Mesh<T.PlaneGeometry, T.ShaderMaterial>
type LabelRect = { label: Label; x: number; y: number; depth: number; w: number; h: number }

export class MiniLabels {
  private plane = new T.PlaneGeometry(labelWidth, labelHeight)
  private labels: Label[] = []
  private rects: LabelRect[] = []
  private view = new T.Vector3()
  private textures = new Map<string, T.CanvasTexture>()
  constructor(private scene: T.Scene) {}
  warm(renderer: T.WebGLRenderer) {
    const label = this.label(0)
    label.visible = false
    for (const kind of Object.keys(miniNames) as MiniKind[]) renderer.initTexture(this.title(kind))
  }

  private title(kind: MiniKind,region=1) {
    const title=keeperName(region,kind)
    let texture = this.textures.get(title)
    if (!texture) {
      const canvas = document.createElement('canvas')
      // Twice the texels on a smaller plate: the old 256px title was blown up until it pixelated.
      canvas.width = 512
      canvas.height = 176
      const ctx = canvas.getContext('2d')!
      ctx.font = '700 48px Citadel, sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.lineJoin = 'round'
      ctx.lineWidth = 10
      ctx.strokeStyle = '#191713'
      ctx.fillStyle = '#ffe3ae'
      ctx.strokeText(title, 256, 46,476)
      ctx.fillText(title, 256, 46,476)
      texture = new T.CanvasTexture(canvas)
      texture.colorSpace = T.SRGBColorSpace
      this.textures.set(title, texture)
    }
    return texture
  }

  private label(i: number) {
    let label = this.labels[i]
    if (!label) {
      label = new T.Mesh(this.plane, new T.ShaderMaterial({
        vertexShader, fragmentShader, transparent: true, depthWrite: false,
        uniforms: { title: { value: null }, meters: { value: new T.Vector3() }, lift: { value: 0 }, scaleLabel:{value:1} },
      }))
      this.labels.push(label)
      this.scene.add(label)
    }
    return label
  }

  update(game: Game, alpha: number) {
    let count = 0
    for (const e of game.enemies) {
      if (e.definition?.role !== 'mini' || e.hp <= 0) continue
      const kind = e.kind as MiniKind, stats = e.definition.stats
      const label = this.label(count++)
      label.visible = true
      label.position.set(
        T.MathUtils.lerp(e.prev.x, e.pos.x, alpha),
        e.height + headHeight[kind] * (e.poise.groggy ? 0.76 : 1) + 0.42,
        T.MathUtils.lerp(e.prev.z, e.pos.z, alpha),
      )
      label.material.uniforms.title.value = this.title(kind,game.stage.id)
      label.material.uniforms.meters.value.set(
        e.hp / e.maxHp, e.poise.groggy ? 1 : e.poise.value / stats.poise, e.shieldHp / miniRules.tower.shieldHp,
      )
    }
    for (let i = count; i < this.labels.length; i++) this.labels[i].visible = false
  }

  layout(camera: T.PerspectiveCamera) {
    let count = 0
    for (const label of this.labels) {
      if (!label.visible) continue
      label.material.uniforms.lift.value = 0
      count++
    }
    if (!count) return
    camera.updateMatrixWorld()
    const sx = camera.projectionMatrix.elements[0], sy = camera.projectionMatrix.elements[5]
    let visible = 0
    for (const label of this.labels) {
      if (!label.visible) continue
      const p = this.view.copy(label.position).applyMatrix4(camera.matrixWorldInverse)
      const depth = -p.z
      if (depth <= camera.near) continue
      const x = p.x * sx / depth, y = p.y * sy / depth
      const scale=T.MathUtils.clamp(2*depth*(innerHeight<560?108:134)/(innerHeight*sy*labelWidth),.78,2.6)
      label.material.uniforms.scaleLabel.value=scale
      if(count<2) {
        // Keep distant nameplates below the top row of touch controls.
        if(innerHeight<560 && y>0 && y<1) {
          const cap=1-132/innerHeight-.43*labelHeight*sy*scale/depth
          label.material.uniforms.lift.value=T.MathUtils.clamp((cap-y)*depth/sy,-1.35,0)
        }
        return
      }
      const w = 0.43 * labelWidth * sx * scale / depth, h = 0.44 * labelHeight * sy * scale / depth
      if (Math.abs(x) > 1 + w || Math.abs(y) > 1 + h) continue
      const r = this.rects[visible]
      if (r) {
        r.label = label
        r.x = x
        r.y = y
        r.depth = depth
        r.w = w
        r.h = h
      } else this.rects[visible] = { label, x, y, depth, w, h }
      visible++
    }
    this.rects.length = visible
    this.rects.sort((a, b) => a.depth - b.depth)
    for (let i = 1; i < visible; i++) {
      const rect = this.rects[i], start = rect.y
      for (let j = 0; j < i; j++) {
        const placed = this.rects[j], gap = placed.h + rect.h + 0.007
        if (Math.abs(rect.x - placed.x) >= rect.w + placed.w || rect.y >= placed.y + gap || rect.y <= placed.y - gap)
          continue
        rect.y = placed.y + gap
        j = -1
      }
      rect.label.material.uniforms.lift.value = (rect.y - start) * rect.depth / sy
    }
  }
}
