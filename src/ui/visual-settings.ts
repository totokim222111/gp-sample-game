import { clamp } from '../core/math'
import { tuning } from '../data/tuning'
import { GraphicsQuality } from '../render/quality'

const key = 'courtyard.visuals.v1'
export const visualLabels = { shake: '흔들림 세기', blur: '블러 세기', effects: '전투 효과 세기', particles: '입자 수' }
export type VisualEffect = keyof typeof visualLabels
export const visualEffects = Object.keys(visualLabels) as VisualEffect[]
export const isVisualEffect = (key: string | undefined): key is VisualEffect =>
  key !== undefined && Object.hasOwn(visualLabels, key)

export class VisualSettings {
  readonly graphics: GraphicsQuality
  private saved: Partial<Record<VisualEffect, number>> = {}
  constructor(mobile = false) {
    this.graphics = new GraphicsQuality(mobile)
    try {
      const stored = JSON.parse(localStorage.getItem(key) ?? '{}')
      for (const effect of visualEffects)
        if (Number.isFinite(stored?.[effect])) this.saved[effect] = this.percent(stored[effect])
    } catch {}
  }
  private percent(value: number) {
    return clamp(Math.round(value), 0, 100)
  }
  get(effect: VisualEffect) {
    return this.saved[effect] ?? this.percent(tuning.visuals[effect])
  }
  set(effect: VisualEffect, value: number) {
    if (!Number.isFinite(value)) return
    this.saved[effect] = this.percent(value)
    try {
      localStorage.setItem(key, JSON.stringify(this.saved))
    } catch {}
  }
}
