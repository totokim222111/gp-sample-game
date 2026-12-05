import { tuning } from '../data/tuning'
export class Poise {
  value = 0
  groggy = 0
  lastHit = 0
  add(amount: number, max: number, duration: number, tick: number) {
    this.lastHit = tick
    if (!max || this.groggy) return false
    this.value += amount
    if (this.value < max) return false
    this.value = 0
    this.groggy = duration
    return true
  }
  step(tick: number, rate = 1) {
    if (this.groggy) this.groggy = Math.max(0, this.groggy - rate)
    else if (tick - this.lastHit >= tuning.player.poiseDelay)
      this.value = Math.max(0, this.value - tuning.player.poiseDecay * rate / 60)
  }
}
