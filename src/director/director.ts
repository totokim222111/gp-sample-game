import { tuning } from '../data/tuning'
import { distance, offset, Random, vec, type Vec } from '../core/math'
import type { Assault, formation, modifiers } from '../data/stages'
import type { BossPopulation } from '../data/bosses'
import { enemies, enemyKinds, spawnSize, type EnemyKind } from '../data/enemies'
export function rangedLimit(act: number, ascension: number) {
  const r = tuning.ranged
  const base = act === 1 ? r.act1Cap : act === 2 ? r.act2Cap : r.act3Cap
  const bonus = r.ascensionCapStep > 0 ? Math.floor(ascension / r.ascensionCapStep) : 0
  return Math.floor(base + Math.min(r.ascensionCapBonus, bonus))
}
export function rangedReplacement(normals: readonly EnemyKind[]): EnemyKind {
  return normals.includes('shield') ? 'shield' : 'grunt'
}
export function population(sec: number, ascension = 0) {
  const d = tuning.director
  return Math.min(d.cap, Math.floor(d.initial + 5 * ascension + d.growth * sec))
}
export function spawnPoint(p: Vec, yaw: number, rng: Random, visible?: (p: Vec) => boolean) {
  const d = tuning.director
  for (let n = 0; n < 80; n++) {
    const a = yaw + (rng.next() * 2 - 1) * Math.PI,
      q = offset(p, a, d.spawnMin + (d.spawnMax - d.spawnMin) * rng.next())
    if (distance(vec(), q) < 44 && !(visible ? visible(q) : Math.cos(a - yaw) > 0.52)) return q
  }
  // Against the wall the inward arc can be entirely visible. Defer this spawn.
  return null
}
export interface WaveSpawn {
  deployment: Assault['deployment']
  angle: number
  index: number
  slot: number
  waveTick: number
  screenBack?: boolean
}
interface WaveUnit {
  kind: EnemyKind
  placement: WaveSpawn
}
export class Director {
  credit: number
  private waveCredit = 0
  private waveName = ''
  assault?: { name:string; angle:number; tick:number; surround:boolean }
  private waveSize = 0
  private waveStart = 0
  private waveQueue: WaveUnit[][] = []
  private lastMini?: EnemyKind
  constructor(
    private random: Random,
    private roster: ReturnType<typeof formation>,
    private rules: ReturnType<typeof modifiers>,
    private ascension: number,
  ) {
    this.credit = population(0, ascension)
  }
  private miniCandidates(act: number) {
    const candidates = this.roster.acts[act - 1].minis
    return candidates.length > 1 ? candidates.filter((k) => k !== this.lastMini) : candidates
  }

  chooseMini(act: number) {
    const pool = this.miniCandidates(act)
    return pool.length ? pool[Math.floor(this.random.next() * pool.length)] : undefined
  }

  recordMini(kind: EnemyKind) {
    this.lastMini = kind
  }

  beginBossPhase() {
    this.waveQueue.length = 0
    this.assault = undefined
    this.credit = 0
  }

  step(
    tick: number,
    counts: Record<EnemyKind, number>,
    boss: false | BossPopulation,
    act: number,
    spawn: (kind: EnemyKind, room: number, placement?: WaveSpawn) => number,
    normalAlive?: number,
  ) {
    if (boss && !boss.rate) return
    const d = tuning.director
    const sec = tick / 60
    const limit = population(sec, this.ascension)
    const roster = this.roster.acts[act - 1]
    const rangedCap = rangedLimit(act, this.ascension)
    const replacement = rangedReplacement(roster.normals)
    const period = Math.max(1, Math.round((d.wavePeriod - this.rules.waveIntervalReduction) * 60))
    const duration = Math.max(1, d.waveLength * 60)
    if (!boss && tick % period === 0 && roster.assaults.length) {
      const wave = roster.assaults[Math.floor(this.random.next() * roster.assaults.length)]
      const angle = this.random.next() * Math.PI * 2
      let index = 0
      const units = wave.groups.flatMap((group): WaveUnit[] => {
        const kind = group.kind as EnemyKind
        const screenBack = wave.deployment === 'screen' && !!enemies[kind].ranged
        return Array.from({ length: group.count }, (_, slot) => ({
          kind,
          placement: { deployment: wave.deployment, angle, index: index++, slot, waveTick: tick, screenBack },
        }))
      })
      if (wave.deployment === 'screen') {
        const fronts = units.filter((unit) => enemies[unit.kind].movement.kind === 'screenRanged')
        const backs = units.filter((unit) => enemies[unit.kind].ranged)
        const perFront = Math.ceil(backs.length / fronts.length)
        this.waveQueue = fronts.map((front, i) => [front, ...backs.slice(i * perFront, (i + 1) * perFront)]).reverse()
      } else this.waveQueue = units.map((unit) => [unit]).reverse()
      this.waveName = wave.name
      this.waveSize = this.waveQueue.length
      this.waveStart = tick
      this.waveCredit = 0
    }
    let total = 0
    let normals = 0
    let ranged = 0
    for (const kind of enemyKinds) {
      // A living gunner reserves space for its mortar, even when it has to rebuild it.
      if (kind !== 'mortar') total += counts[kind] * (kind === 'gunner' ? spawnSize(kind) : 1)
      if (kind !== 'mortar' && enemies[kind].role === 'normal') normals += counts[kind]
      if (enemies[kind].ranged) ranged += counts[kind]
    }
    const cap = boss ? Math.min(limit, total + Math.max(0, boss.cap - (normalAlive ?? normals))) : limit
    if (tick - this.waveStart >= duration) this.waveQueue.length = 0
    if (!boss && this.waveQueue.length) {
      this.waveCredit += this.waveSize / duration
      while (this.waveCredit + 1e-8 >= 1 && total < d.cap && this.waveQueue.length) {
        const group = this.waveQueue[this.waveQueue.length - 1]
        if (group.length > d.cap - total) break
        while (group.length) {
          const unit = group[0]
          const { placement } = unit
          const kind = ranged >= rangedCap && enemies[unit.kind].ranged ? replacement : unit.kind
          const max = enemies[kind].maxAlive ?? Infinity
          const size = counts[kind] < max ? spawn(kind, d.cap - total, placement) : 0
          if (!size && counts[kind] < max) break
          if (size && (this.assault?.tick ?? -1) < this.waveStart)
            this.assault = { name:this.waveName, angle:placement.angle, tick, surround:placement.deployment==='surround' }
          counts[kind] += size
          total += size
          if (enemies[kind].ranged) ranged += size
          group.shift()
        }
        if (group.length) break
        this.waveCredit--
        this.waveQueue.pop()
      }
    }
    this.credit = Math.min(
      boss ? 1 : Math.max(1, population(0, this.ascension)),
      this.credit + (d.spawnRate / 60) * (boss ? boss.rate : 1),
    )
    while (this.credit + 1e-8 >= 1 && total < cap) {
      const available = (k: EnemyKind) => {
        const { maxAlive, movement } = enemies[k]
        return (
          counts[k] < (maxAlive ?? Infinity) &&
          (movement.kind !== 'formation' || cap - total >= movement.min)
        )
      }
      const pool = roster.normals.filter(
        (k) => available(k) && (sec >= d.rangedStart || !enemies[k].ranged),
      )
      let choice = this.random.next() * pool.reduce((n, k) => n + enemies[k].weight, 0)
      let kind = pool.find((k) => (choice -= enemies[k].weight) < 0)
      if (!kind) break
      if (ranged >= rangedCap && enemies[kind].ranged) kind = replacement
      const size = spawn(kind, cap - total)
      if (!size) break
      counts[kind] += size
      if (enemies[kind].ranged) ranged += size
      total += size
      this.credit -= size
    }
  }
}
