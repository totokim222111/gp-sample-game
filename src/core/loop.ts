export class FixedLoop {
  private remainder = 0
  steps = 0
  advance(seconds: number, step: () => void, speed = 1) {
    this.steps = 0
    this.remainder = Math.min(4 / 60, this.remainder + Math.max(0, seconds) * speed)
    while (this.remainder + 1e-10 >= 1 / 60) {
      this.remainder -= 1 / 60
      this.steps++
      step()
    }
    return Math.max(0, this.remainder * 60)
  }
}
