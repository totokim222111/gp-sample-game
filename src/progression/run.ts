import type { Game } from '../core/game'
import type { Enemy } from '../entities/enemy'
import type { Random } from '../core/math'

export class RunProgress {
  phase: 'minis' | 'final' | 'cleanup' | 'boss' = 'minis'
  private ordinaryKills = 0
  private target = 0
  private gateStart = 0
  defeated = 0
  mini?: Enemy
  nextMiniAt = 0
  notice?: { text: string; until: number }

  constructor(private random: Random, private ascension: number) {
    this.reset(false)
  }

  get gateProgress() {
    return Math.min(1, Math.max(0, (this.ordinaryKills-this.gateStart) / Math.max(1,this.target-this.gateStart)))
  }

  get remaining() {
    return this.target - this.ordinaryKills
  }

  private gate(overtime: boolean) {
    const min = this.ascension >= 3 && !overtime ? 40 : 50
    return min + Math.floor(this.random.next() * (min + 1))
  }

  reset(overtime: boolean) {
    this.phase = 'minis'
    this.gateStart = this.ordinaryKills
    this.target = this.ordinaryKills + this.gate(overtime)
    this.defeated = 0
    this.mini = undefined
    this.nextMiniAt = 0
    this.notice = undefined
  }

  normalDeath(tick: number) {
    this.ordinaryKills++
    if (this.phase !== 'minis' && this.phase !== 'final') return
    if (this.remaining === 0) this.announce(tick)
  }

  miniSpawned(enemy: Enemy, overtime: boolean, tick: number) {
    this.mini = enemy
    if (this.defeated >= 2) return
    this.gateStart = this.target
    this.target += this.gate(overtime)
    if (this.remaining <= 0) this.announce(tick)
  }

  miniDefeated(enemy: Enemy, tick: number) {
    if (this.mini !== enemy) return
    this.mini = undefined
    if (++this.defeated === 3) {
      this.phase = 'final'
      this.gateStart = this.ordinaryKills
      this.target = this.ordinaryKills + 50
    } else this.nextMiniAt = tick + 3 * 60
  }

  private announce(tick: number) {
    this.notice = {
      text: this.phase === 'final' ? '보스 문 돌파' : '중간보스 문 돌파',
      until: tick + 120,
    }
  }
}

export interface RunRecord {
  time: number
  kills: number
  bosses: number
  hit: number
  spin: number
}
export function record(g: Game): RunRecord {
  return {
    time: Math.floor(g.tick / 60),
    kills: g.kills,
    bosses: g.bossKills,
    hit: Math.round(g.maxHit),
    spin: g.player.lastSpin / 60,
  }
}
export function best(a: RunRecord, b: Partial<RunRecord>): RunRecord {
  const out = { ...a }
  for (const k of Object.keys(a) as (keyof RunRecord)[]) {
    const previous = Number(b[k])
    if (Number.isFinite(previous)) out[k] = Math.max(a[k], previous)
  }
  return out
}
