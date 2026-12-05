export const tickUnit = 1000
export const fixedRate = (rate: number) => Math.round(tickUnit * rate)

export class ImpactClock {
  stop = 0
  slow = 0
  rate = tickUnit
  private startedAt = -1
  private updatedAt = -1
  get nextRate() { return this.stop ? 0 : this.slow ? tickUnit / 2 : tickUnit }
  speedAt(tick: number) { return this.updatedAt === tick ? this.rate / tickUnit : 1 }

  hold(stop: number, slow: number, tick: number) {
    const current = this.stop + this.slow
    if (!stop && !slow || stop < this.stop || stop === this.stop && stop + slow < current) return
    this.stop = stop
    this.slow = Math.max(slow, this.slow)
    this.rate = stop ? 0 : tickUnit / 2
    this.startedAt = tick
    this.updatedAt = tick
  }

  step(tick: number) {
    this.rate = this.nextRate
    this.updatedAt = tick
    if (tick !== this.startedAt) {
      if (this.stop) this.stop--
      else if (this.slow) this.slow--
    }
    return this.rate
  }

  clear() {
    this.stop = this.slow = 0
    this.rate = tickUnit
    this.startedAt = -1
  }
}
