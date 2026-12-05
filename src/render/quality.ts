export const qualities = ['low','medium','high'] as const
export type Quality = typeof qualities[number]
export const effectQuality = {
  low: { capacity: 180, density: .55, atlasBias: 1.3 },
  medium: { capacity: 384, density: 1, atlasBias: .35 },
  high: { capacity: 640, density: 1.36, atlasBias: 0 },
}
const key = 'courtyard.graphics.v1'
export class GraphicsQuality {
  selected: Quality
  effective: Quality
  auto = true
  private elapsed = 0
  private frames = 0
  private slowWindows = 0
  constructor(private readonly mobile = false) {
    this.selected = this.effective = mobile ? 'low' : 'medium'
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? '{}')
      if (qualities.includes(saved.quality)) this.selected = this.effective = saved.quality
      if (typeof saved.auto === 'boolean') this.auto = saved.auto
    } catch {}
  }
  /** Phones keep 1.5 device pixels per CSS pixel so the hero stays crisp; only a still-slow low tier drops to 1. */
  private mobileRatio = 1.5
  get pixelRatioLimit() { return this.mobile && this.effective === 'low' ? this.mobileRatio : 1.5 }
  get liveShadows() { return !this.mobile || this.effective !== 'low' }
  set(selected: Quality, auto: boolean) {
    if (!qualities.includes(selected)) return
    this.selected = this.effective = selected
    this.auto = auto
    this.mobileRatio = 1.5
    this.reset()
    try { localStorage.setItem(key,JSON.stringify({quality:selected,auto})) } catch {}
  }
  private reset() { this.frames = this.elapsed = this.slowWindows = 0 }
  sample(dt: number, playing: boolean) {
    if (!this.auto || !playing || document.hidden || dt > .25) { this.reset(); return }
    this.elapsed += dt
    this.frames++
    if (this.elapsed < 1.5) return
    this.slowWindows = this.frames/this.elapsed < 48 ? this.slowWindows+1 : 0
    this.frames = this.elapsed = 0
    if (this.slowWindows >= 3) {
      if (this.effective === 'low' && this.mobile) this.mobileRatio = 1
      this.effective = qualities[Math.max(0,qualities.indexOf(this.effective)-1)]
      this.reset()
    }
  }
}
