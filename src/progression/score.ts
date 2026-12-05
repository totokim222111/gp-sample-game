import type { Grade, Swing } from '../combat/player'
import type { modifiers } from '../data/stages'

export class Score {
  chain = 0
  remaining = 0
  kills = 0
  technique = 0
  clear = 0
  private swings = new WeakMap<Swing, number>()
  constructor(readonly rules: ReturnType<typeof modifiers>) {}
  get chainFactor() {
    return Math.min(4, 1 + this.chain / 100)
  }
  get total() {
    return Math.round(this.kills + this.technique + this.clear)
  }
  step(boss: boolean) {
    if (!boss && this.remaining > 0 && --this.remaining === 0) this.chain = 0
  }
  hurt(grade: Grade, boss: boolean) {
    if (!boss && grade !== 'weak') this.chain = Math.floor(this.chain / 2)
  }
  scaled(points: number, overtime: boolean) {
    return points * this.rules.ascensionScore * this.rules.stageScore * (overtime ? 1.5 : 1)
  }
  kill(
    base: number,
    swing: Swing | undefined,
    overtime: boolean,
    groggyMini: boolean,
    boss?: { clean: boolean; fast: boolean },
  ) {
    this.chain++
    this.remaining = 240
    const points = this.scaled(base * this.chainFactor, overtime)
    this.kills += points
    if (swing?.attack === 'fury') this.technique += points * 0.5
    if (swing?.attack === 'slam' || swing?.attack === 'toss') this.technique += points
    const count = swing ? (this.swings.get(swing) ?? 0) + 1 : 0
    if (swing) this.swings.set(swing, count)
    const fixed =
      (count === 10 ? 200 : 0) +
      (groggyMini ? 300 : 0) +
      (boss?.clean ? 3000 : 0) +
      (boss?.fast ? 2000 : 0)
    this.technique += this.scaled(fixed, overtime)
  }
  breakthrough(tick: number) {
    this.clear = this.scaled(10000 + Math.max(0, 900 - Math.ceil(tick / 60)) * 20, false)
  }
}
