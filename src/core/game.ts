import { major,opponents,type Match,type Practice } from '../combat/practice'
import { RegionCombat } from '../combat/region-combat'
import { SpiritCombat } from '../combat/spirits'
import { RelicCombat } from '../combat/relics'
import { approachPoint } from '../combat/objective'
import { skillRules } from '../data/skills'
import { EnemyCombat } from '../combat/enemy-combat'
import { MiniCombat } from '../combat/mini-combat'
import { Director, rangedLimit, rangedReplacement, spawnPoint, type WaveSpawn } from '../director/director'
import { Player, damage, type Swing } from '../combat/player'
import { eliteStagger, impactPoise, impactShake, impactStagger, impactStop, releaseTicks, targetWeight } from '../combat/impact'
import { Grid, overlaps, type Area } from '../combat/geometry'
import { Enemy } from '../entities/enemy'
import { tuning } from '../data/tuning'
import { Random, angleDelta, clamp, constrain, distance, facing, offset, vec, type Vec } from './math'
import type { GameEvent } from './events'
import type { Input } from './input'
import { enemies, enemyKinds, miniRules, spawnSize, type EnemyKind } from '../data/enemies'
import { bossTypes, formation, fortress, modifiers, type StageDefinition } from '../data/stages'
import { claimClear, createProfile, recordScore, settle, snapshotBuild, type Profile } from '../progression/profile'
import { Score } from '../progression/score'
import { record, RunProgress } from '../progression/run'
import { Shot, contactDistance } from '../entities/projectiles'
import { makeColumns, recoverySpawn, slide, walkable } from '../world/obstacles'
import { Objects } from '../world/objects'
import { generateEquipment, type Build, type Equipment } from '../progression/equipment'
import type { Rarity } from '../data/upgrades'
import { Boss } from '../entities/boss/boss'
import { bossPopulation, encounterRules, type BossId, type BossPopulation } from '../data/bosses'
import { furyYaw } from '../combat/movement'
import { MutationCombat } from '../combat/mutations'
import { isSmash } from '../data/moves'
import type { FrameProfile } from './frame-profile'
export type Phase = 'start' | 'prepare' | 'play' | 'paused' | 'settings' | 'result'
export class Game {
  random: Random
  player: Player
  enemies: Enemy[] = []
  grid = new Grid<Enemy>()
  director: Director
  readonly rules: ReturnType<typeof modifiers>
  readonly roster: ReturnType<typeof formation>
  readonly score: Score
  readonly progress: RunProgress
  events: GameEvent[] = []
  private rewarded = new WeakSet<Swing>()
  private pendingShakes = new Map<Swing, Extract<GameEvent, { kind: 'shake' }>>()
  phase: Phase = 'start'
  tick = 0
  kills = 0
  maxHit = 0
  bossKills = 0
  act = 1
  clearedAt: number | null = null
  get cleared() {
    return this.clearedAt !== null
  }
  clearReward?: ReturnType<typeof claimClear>
  scoreRecord?: { stageBest: boolean; overallBest: boolean }
  private bankedXp = 0
  private bankedLoot = 0
  private bankedScore = 0
  private bests = { stageBest: false, overallBest: false }
  private rosterRandom: Random
  get ascension() { return this.rules.ascension }
  private xpFraction = 0
  god = false
  /** The optional lock is input, independent from the render pose. */
  focused?: Enemy
  cameraYaw = 0
  visible?: (p: Vec) => boolean
  rangedVisible?: (p: Vec) => boolean
  canAimAt(pos: Vec) {
    return !tuning.ranged.checkVisibility || (this.rangedVisible?.(pos) ?? true)
  }
  timing?: FrameProfile
  nextId = 1
  bosses: Boss[] = []
  get boss() {
    return this.bosses[0] ?? null
  }
  xpGained = 0
  loot: Equipment[] = []
  groundLoot: { id: number; pos: Vec; item: Equipment }[] = []
  private lootRandom: Random
  private skipEncounter = false
  private pendingBoss?: BossId
  private bossSpawns?: BossPopulation
  private cleanupSamples = new Map<Enemy, { pos: Vec; since: number }>()
  private nextCleanupCheck = 0
  private dead = new WeakSet<Enemy>()
  get normalEnemies() {
    return this.enemies.filter((e) => e.hp > 0 && e.countsForGate)
  }
  spawnBoss(type?: BossId) {
    if (this.phase === 'result' || (type !== undefined && !Object.hasOwn(bossTypes, type))) return false
    if (!this.boss) this.beginEncounter(type)
    else if (type && !this.bosses.some((b) => b.type === type)) this.createBoss(type, this.bosses.length)
    else return false
    return !!this.boss
  }
  skipBossPhase() {
    for (const b of this.bosses) {
      if (b.second) continue
      b.intro = 0
      b.hp = Math.min(b.hp, b.maxHp * tuning.boss.second.threshold)
      b.enterSecond(this)
    }
  }
  private createBoss(type: BossId, slot: number) {
    const pos = offset(this.player.pos, this.cameraYaw + slot * 0.85, 11)
    constrain(pos, 42)
    const Actor = bossTypes[type]
    const boss = new Actor(this.nextId++, pos, this.rules.hp, this.rules.damage, this.tick)
    boss.prevYaw = boss.yaw = facing(pos, this.player.pos)
    this.bosses.push(boss)
  }
  skipToBoss() {
    if (this.phase !== 'play' || this.boss) return false
    this.skipEncounter = true
    return true
  }
  skipAct() {
    if (this.phase !== 'play' || this.act >= 3) return
    this.bosses.length = 0
    this.dismissGateMini()
    this.dismissBossAdds()
    this.act++
    this.resetProgress()
  }
  private resetProgress() {
    this.progress.reset(this.ascension)
    this.skipEncounter = false
    this.pendingBoss = undefined
    this.bossSpawns = undefined
    this.cleanupSamples.clear()
  }
  private dismissGateMini() {
    const mini = this.progress.mini
    if (!mini) return
    mini.hp = 0
    for (const e of this.enemies) if (e.owner === mini) e.hp = 0
    this.progress.mini = undefined
  }
  private chooseBoss() {
    const pool = this.roster.bosses
    const index = (this.act - 1) % pool.length
    return pool[index]
  }
  private beginEncounter(requested?: BossId) {
    const pool = this.roster.bosses
    const first = requested ?? this.pendingBoss ?? this.chooseBoss()
    if (!first) return
    const rules = encounterRules(first)
    this.dismissGateMini()
    this.skipEncounter = false
    this.pendingBoss = undefined
    this.bossSpawns = bossPopulation(first, this.act === 3)
    this.progress.phase = 'boss'
    this.cleanupSamples.clear()
    this.director.beginBossPhase()
    // A forced cut to the boss must not strand the player in a stun from the last gate.
    if(this.player.hp>0&&(this.player.state==='flinch'||this.player.state==='down')){
      this.player.impactClock.clear()
      this.player.set('idle')
    }
    if (this.bossSpawns) this.dismissCrowd(this.bossSpawns.cap)
    this.createBoss(first, 0)
    if (this.act === 3 && this.ascension >= (rules.twinFinalFrom ?? Infinity)) {
      const other = pool[(pool.indexOf(first) + 1) % pool.length]
      if (other && other !== first) this.createBoss(other, 1)
    }
    if (this.ascension >= (rules.escortFrom ?? Infinity)) this.addEscort()
  }
  /** A boss walks in on a thinned field: everyone past the nearest `keep` grunts breaks and runs. */
  private dismissCrowd(keep: number) {
    const crowd = this.normalEnemies
      .map((e) => ({ e, d: distance(e.pos, this.player.pos) }))
      .sort((a, b) => a.d - b.d || a.e.id - b.e.id)
    for(const {e,d} of crowd.slice(0,keep)){
      if(d>7.5)break
      // Clear simultaneous windups around the hero when the camera cuts away.
      e.staggerAttack(27)
      if(d<3.4){
        const dir=d<.001?this.player.yaw:facing(this.player.pos,e.pos)
        e.vx+=.27*Math.sin(dir)
        e.vz+=.27*Math.cos(dir)
      }
    }
    for (const { e } of crowd.slice(keep)) {
      e.cancelAttack()
      e.fleeing = 300
    }
  }
  private addEscort() {
    const kind = this.director.chooseMini(this.act)
    if (!kind) return
    const pos = offset(this.bosses.at(-1)!.pos, this.cameraYaw + Math.PI / 2, 3)
    constrain(pos, 42)
    const index = this.enemies.length
    if (!this.spawnBossAdd(kind, 1, pos)) return
    this.director.recordMini(kind)
    this.minis.escort(this.enemies[index], pos)
  }
  spawnBossAdd(kind: EnemyKind, count: number, pos?: Vec) {
    const start = this.enemies.length
    if (!this.spawn(kind, count, true, undefined, Infinity, pos)) return false
    for (let i = start; i < this.enemies.length; i++) this.enemies[i].bossSummon = true
    return true
  }
  private dismissBossAdds() {
    for (const e of this.enemies)
      if (e.bossSummon || e.owner?.bossSummon) e.hp = 0
  }
  private advanceProgress() {
    if (this.phase !== 'play' || this.boss || this.practice) return
    const progress = this.progress
    if (this.skipEncounter) {
      this.skipEncounter = false
      this.beginEncounter()
      return
    }
    if (progress.phase === 'minis') {
      if (progress.remaining > 0 || progress.mini || this.tick < progress.nextMiniAt) return
      const kind = this.director.chooseMini(this.act)
      const index = this.enemies.length
      const point = approachPoint(this.player.pos, this.cameraYaw, this.nextId % 2 ? 1 : -1, this.standing)
      if (kind && this.spawn(kind, 1, true, undefined, Infinity, point)) {
        this.director.recordMini(kind)
        progress.miniSpawned(this.enemies[index], this.tick)
      }
      return
    }
    if (progress.phase === 'final' && progress.remaining <= 0) {
      const selected = this.chooseBoss()
      if (!selected) return
      if (bossPopulation(selected, this.act === 3).duel) {
        this.pendingBoss = selected
        progress.phase = 'cleanup'
        this.director.beginBossPhase()
        this.nextCleanupCheck = this.tick
      } else this.beginEncounter(selected)
    }
    if (progress.phase === 'cleanup') {
      const remaining = this.normalEnemies
      if (!remaining.length) this.beginEncounter()
      else if (this.tick >= this.nextCleanupCheck) this.rescueStragglers(remaining)
    }
  }
  private rescueStragglers(remaining: Enemy[]) {
    this.nextCleanupCheck = this.tick + 30
    const standing = this.standing
    for (const e of remaining) {
      const sample = this.cleanupSamples.get(e)
      const invalid = !walkable(e.pos, e.radius, standing)
      const blocked = sample && this.tick - sample.since >= 180 &&
        distance(e.pos, this.player.pos) > 4 &&
        standing.some((obstacle) => Number.isFinite(
          contactDistance(e.pos, this.player.pos, obstacle.pos, obstacle.radius + e.radius),
        ))
      if (!sample || distance(sample.pos, e.pos) > 0.75) {
        this.cleanupSamples.set(e, { pos: { ...e.pos }, since: this.tick })
        if (!invalid) continue
      }
      if ((!invalid && !blocked) || this.visible?.(e.pos)) continue
      const pos = recoverySpawn(this.player.pos, this.cameraYaw, e.radius, standing, this.visible)
      if (!pos) continue
      e.pos = pos
      e.prev = { ...pos }
      e.vx = e.vz = e.vy = e.height = 0
      this.enemyCombat.interruptRangedAim(e)
      e.formation = undefined
      e.set('chase')
      this.cleanupSamples.set(e, { pos: { ...pos }, since: this.tick })
    }
  }
  columns: ReturnType<typeof makeColumns>
  shots: Shot[] = []
  fallen: { enemy: Enemy; wait: number; yaw: number }[] = []
  private flying: { pos: Vec; yaw: number; speed: number; age: number; hit: Set<number> }[] = []
  objects: Objects
  enemyCombat = new EnemyCombat(this)
  minis = new MiniCombat(this)
  relics = new RelicCombat(this)
  spirits = new SpiritCombat(this)
  regions = new RegionCombat(this)
  readonly mutations: MutationCombat
  private waveOrigin?: { tick: number; pos: Vec }
  get standing() {
    return this.columns.filter((c) => c.hp > 0)
  }
  constructor(
    public seed = 1,
    build?: Build,
    round = 0,
    readonly stage: StageDefinition = fortress,
    readonly startAscension = 0,
    private profile: Profile = createProfile(),
  ) {
    this.columns = makeColumns(stage.id)
    this.rules = modifiers(stage.id, startAscension)
    this.mutations = new MutationCombat(this,seed ^ Math.imul(round,0x51fab67))
    this.rosterRandom = new Random(seed ^ Math.imul(round + 1, 0x85ebca6b))
    this.roster = formation(stage, this.rosterRandom)
    this.director = new Director(this.rosterRandom, this.roster, this.rules)
    this.progress = new RunProgress(new Random(seed ^ Math.imul(round + 1, 0x9e3779b1)), startAscension)
    this.score = new Score(this.rules)
    this.random = new Random(seed)
    this.lootRandom = new Random(seed ^ 0x4e71790d ^ Math.imul(round, 0x9e3779b1))
    this.player = new Player(
      this.random,
      {
        relic: key => this.relics.announce(key),
        hurt: (grade) => {
          this.score.hurt(grade, !!this.boss)
          for (const b of this.bosses) b.hitTaken = true
        },
        awaken: () => this.awakenPush(),
        strike: (s) => this.strike(s),
        sound: (name) => this.events.push({ kind: 'sound', name }),
        use: () => this.objects.beginLift(),
        lift: () => this.objects.lift(),
        drop: () => this.objects.drop(),
        propAttack: (s) => this.objects.attack(s),
        advance: (from, yaw, length, fury) => {
          const timing = this.timing
          const start = timing && performance.now()
          const result = this.advancePlayer(from, yaw, length, fury)
          if (timing) timing.measure('collision', start!)
          return result
        },
        aimReply: heading => {
          let target:Enemy|undefined, best=Infinity
          const pos=this.player.pos
          for(const actor of this.grid.near(pos,7.2)){
            if(actor.hp<=0)continue
            const d=distance(pos,actor.pos)
            if(d>7.2)continue
            const yaw=facing(pos,actor.pos), delta=Math.abs(angleDelta(heading,yaw))
            const locked=actor===this.focused
            if(!locked && delta>1.32)continue
            const keeper=actor.kind==='boss' || actor.definition?.role==='mini'
            const rank=d+delta*3-(locked?20:keeper?6:0)
            if(rank<best){best=rank;target=actor}
          }
          if(!target)return
          return {yaw:facing(pos,target.pos),travel:Math.min(3.9,Math.max(0,distance(pos,target.pos)-1.64))}
        },
        aimStrike: () => {
          const target = this.focused
          if (target && target.hp>0) return facing(this.player.pos, target.pos)
        },
        aimFury: (look, move) => {
          const targets = Array.from(this.grid.near(this.player.pos, tuning.player.furyAimRange))
            .filter((actor) => actor.hp > 0)
            .map((actor) => ({ pos: actor.pos, boss: actor.kind === 'boss' }))
          return furyYaw(
            this.player.pos,
            look,
            move,
            targets,
            tuning.player.furyAimRange,
            tuning.player.furyAimAngle,
          )
        },
      },
      build ?? snapshotBuild(profile),
    )
    this.objects = new Objects(this)
  }
  start() {
    if (this.phase === 'start') this.phase = 'play'
  }
  practice?: Practice
  beginPractice({id,opponent,eased}:Match) {
    if(this.phase!=='start'||this.practice||this.ascension||this.stage.id!==id||!opponents.includes(opponent))return false
    const boss=major(opponent)
    // The optional rehearsal scales the opponent, leaving the equipped build,
    // stamina costs, timings, attack shapes and parry windows intact.
    if(eased){
      this.rules.hp=boss ? .45 : .8
      this.rules.damage=.5
    }
    if(boss)this.beginEncounter(opponent)
    else {
      const point=approachPoint(this.player.pos,0,1,this.standing)
      if(!point||!this.spawn(opponent,1,true,undefined,Infinity,point))return false
      this.progress.mini=this.enemies[0]
    }
    const target=this.boss??this.progress.mini
    if(!target)return false
    this.practice={id,opponent,eased,target}
    return true
  }
  rollLoot(minimum: Rarity = 0) {
    return generateEquipment(this.lootRandom, this.bossKills, minimum, this.rules.tier, this.ascension, this.player.blade?'gem':'gp')
  }
  dropLoot(pos: Vec, chance: number, minimum: Rarity = 0) {
    if (this.practice || (chance < 1 && this.lootRandom.next() >= chance)) return
    this.groundLoot.push({
      id: this.nextId++,
      pos: { ...pos },
      item: this.rollLoot(minimum),
    })
  }
  secureLoot() {
    for (const drop of this.groundLoot) this.loot.push(drop.item)
    this.groundLoot.length = 0
  }
  private collectLoot() {
    this.groundLoot = this.groundLoot.filter((drop) => {
      if (distance(drop.pos, this.player.pos) >= 1.3) return true
      this.loot.push(drop.item)
      this.events.push({ kind: 'loot', item: drop.item }, { kind: 'sound', name: 'loot' })
      return false
    })
  }
  counts() {
    const counts = {} as Record<EnemyKind, number>
    for (const kind of enemyKinds) counts[kind] = 0
    for (const e of this.enemies) if (e.kind !== 'boss' && e.hp > 0) counts[e.kind]++
    return counts
  }
  spawn(requested: EnemyKind, count = 1, manual = true, placement?: WaveSpawn, room = Infinity, at?: Vec) {
    if (!Object.hasOwn(enemies, requested) || requested === 'hound' || requested === 'mortar') return false
    const requestedDefinition = enemies[requested]
    const alive =
      requestedDefinition.maxAlive === undefined
        ? 0
        : this.enemies.filter((e) => e.kind === requested && e.hp > 0).length
    room = Math.min(room, (requestedDefinition.maxAlive ?? Infinity) - alive)
    let rangedRoom = requestedDefinition.ranged
      ? rangedLimit(this.act, this.ascension) - this.enemies.filter((e) => e.hp > 0 && e.definition?.ranged).length
      : Infinity
    const base = this.enemies.length
    for (let i = 0; i < Math.min(500, count) && room > 0; i++) {
      const kind = rangedRoom > 0 ? requested : rangedReplacement(this.roster.acts[this.act - 1].normals)
      const definition = enemies[kind], move = definition.movement
      let size = 1
      const companions = spawnSize(kind) - 1
      if (room < 1 + companions) break
      if (move.kind === 'formation') {
        if (room < move.min) break
        size = Math.min(room, move.min + Math.floor(this.random.next() * (move.max - move.min + 1)))
      }
      let pos: Vec | null
      if (placement) {
        const { deployment, angle, index, slot, waveTick } = placement
        if (this.waveOrigin?.tick !== waveTick)
          this.waveOrigin = { tick: waveTick, pos: { ...this.player.pos } }
        const bearing = deployment === 'surround' ? angle + index * 2.39996 : angle
        const support = deployment === 'screen' && (placement.screenBack ?? requestedDefinition.ranged)
        const radius = deployment === 'screen' ? (support ? 19 : 15) : 23
        pos = offset(this.waveOrigin.pos, bearing, radius)
        let lateral = 0
        if (deployment === 'line') lateral = (slot - 1) * 7.5
        if (deployment === 'screen')
          lateral = support
            ? (Math.floor(slot / 2) - 1.5) * 2.2 + (slot % 2 ? 0.52 : -0.52)
            : (slot - 1.5) * 2.2
        if (deployment === 'column') lateral = ((slot % 4) - 1.5) * 1.5
        pos = offset(pos, bearing + Math.PI / 2, lateral)
        constrain(pos, 41)
      } else if (at) pos = { ...at }
      else {
        pos = spawnPoint(this.player.pos, this.cameraYaw, this.random, this.visible)
        if (!pos && manual) {
          pos = offset(this.player.pos, this.random.next() * Math.PI * 2, tuning.director.spawnMin)
          constrain(pos, 41)
        }
      }
      if (!pos) break
      const yaw = facing(pos, this.player.pos)
      const members: Enemy[] = []
      for (let n = 0; n < size; n++) {
        const point =
          move.kind === 'formation'
            ? offset(pos, yaw + Math.PI / 2, (n - (size - 1) / 2) * move.spacing)
            : pos
        constrain(point)
        const stats = definition.stats
        const e = new Enemy(
          this.nextId++,
          kind,
          point,
          stats.hp * this.rules.hp,
          stats.radius,
        )
        this.mutations.roll(e)
        e.yaw = yaw
        e.cool = move.kind === 'formation' ? n * move.stagger : Math.floor(this.random.next() * 25)
        if (placement && definition.attacks[0]?.charge) e.attackNotBefore = this.tick + 30
        members.push(e)
        this.enemies.push(e)
        this.minis.attach(e)
      }
      if (move.kind === 'formation') this.enemyCombat.addFormation(members, pos, yaw, move.spacing)
      if (definition.ranged) rangedRoom -= size
      room -= size + companions
    }
    return this.enemies.length !== base
  }
  private advancePlayer(from: Vec, yaw: number, length: number, fury: boolean) {
    let allowed = length
    const to = offset(from, yaw, length)
    const stopAt = (center: Vec, radius: number) => {
      const x = center.x - from.x,
        z = center.z - from.z
      const ahead = x * Math.sin(yaw) + z * Math.cos(yaw)
      if (ahead <= 0) return
      allowed = Math.min(allowed, contactDistance(from, to, center, radius + 0.34))
    }
    for (const column of this.columns) if (column.hp > 0) stopAt(column.pos, column.radius)
    if (fury || allowed <= 0) return allowed
    const neighbors = Array.from(this.grid.near(from, length + (this.boss ? 3.2 : 2)))
    for (const actor of neighbors) {
      if (actor.hp <= 0) continue
      if (actor instanceof Boss) {
        if (actor.blocksPlayer) for (const part of actor.bodies()) stopAt(part.pos, part.radius)
      } else if (actor.kind === 'boss' || enemies[actor.kind].role === 'mini') stopAt(actor.pos, actor.radius)
    }
    const end = offset(from, yaw, allowed)
    for (const actor of neighbors) {
      if (
        !actor.canBePushedAside ||
        actor.hp <= 0 ||
        !Number.isFinite(contactDistance(from, end, actor.pos, actor.radius + 0.34))
      )
        continue
      const side = (actor.pos.x - from.x) * Math.cos(yaw) - (actor.pos.z - from.z) * Math.sin(yaw)
      const direction = yaw + (side >= 0 ? Math.PI / 2 : -Math.PI / 2)
      const push = Math.max(0, actor.radius + 0.35 - Math.abs(side))
      actor.pos = offset(actor.pos, direction, push)
      actor.vx = Math.sin(direction) * tuning.feel.push
      actor.vz = Math.cos(direction) * tuning.feel.push
    }
    return allowed
  }
  private awakenPush() {
    const origin = this.player.pos
    const standing = this.standing
    for (const e of this.grid.near(origin, skillRules.awakenPush)) {
      if (e.hp <= 0 || e.hasMutation('iron') || distance(origin, e.pos) > skillRules.awakenPush) continue
      const yaw = distance(origin, e.pos) < 1e-6 ? this.player.yaw : facing(origin, e.pos)
      if (e.definition?.role === 'normal') {
        e.flinch(Math.max(e.stagger, 14))
        e.vx += Math.sin(yaw) * 0.45
        e.vz += Math.cos(yaw) * 0.45
      } else {
        this.enemyCombat.interruptRangedAim(e)
        e.pos = offset(e.pos, yaw, 1.2)
        slide(e.pos, e.radius, standing)
      }
    }
  }
  strike(s: Swing) {
    const timing = this.timing
    const start = timing && performance.now()
    this.objects.hit(s)
    const p = this.player,
      f = tuning.feel,
      m = p.timing(s.attack)
    const contacts: { enemy: Enemy; crit: boolean; broken?: boolean }[] = []
    for (const e of this.grid.near(s.origin, Math.max(s.area.reach, s.area.width) + (this.boss ? 3.2 : 2))) {
      if (e.hp <= 0 || s.hit.has(e.id)) continue
      if (e instanceof Boss ? !e.touches(s) : !overlaps(s.origin, s.yaw, s.area, e.pos, e.radius)) continue
      s.hit.add(e.id)
      if (e instanceof Boss && e.deflect(this, s)) continue
      contacts.push({ enemy: e, crit: p.rollCrit(s) })
    }
    if (contacts.length) {
      const crit = contacts.some((hit) => hit.crit)
      const criticalCue = crit && !s.critical
      const first = !s.connected
      // A blocked greatsword swing can spark on the shield, but earns no health.
      if(!p.blade)p.connect(s, crit)
      if (first && p.blade && isSmash(s.attack))
        this.events.push({ kind:'sound', name:s.attack==='dashSmash'?'bodyCheck':s.attack==='heavy1'?'cleave':'sunder' })
      if (first) {
        if (s.attack === 'fury' || !crit)
          this.events.push({ kind: 'sound', name: s.attack === 'fury' ? 'fury' : 'hit' })
      }
      const sweep = s.attack === 'heavy2' || s.attack === 'spinFinish'
      if ((first && sweep) || (criticalCue && isSmash(s.attack) && !sweep))
        this.events.push({ kind: 'blur' })
      if (criticalCue) this.events.push({ kind: 'sound', name: 'crit' })
    }
    const firstFallen = this.fallen.length
    let firstHit: Enemy | undefined, critical: Enemy | undefined, connected = 0
    for (const contact of contacts) {
      const { enemy: e, crit } = contact
      const wasGroggy = e.poise.groggy > 0
      const bonus =
        (e.poise.groggy
          ? (1 + tuning.player.groggyBonus) * (1 + p.bonus('execute')) *
            // The figure-eight is the tool for a staggered target, not the default boss DPS.
            (s.attack === 'heavy3' ? 1 + tuning.player.eightGroggy : 1)
          : 1) *
        (s.attack === 'fury' ? 1 + p.bonus('fury') :
          p.blade?.empowered && (s.attack==='heavy1'||s.attack==='heavy2') ? 1+p.bonus('reprisal') : 1)
      const source =
        s.attack === 'toss'
          ? offset(s.origin, s.yaw + Math.PI, 1)
          : s.attack === 'slam'
            ? p.pos
            : s.origin
      const reaction = this.enemyCombat.playerHit(e, s, source, crit)
      const n = damage(
        p.attributes.attack,
        s.power ?? m.power,
        crit ? p.attributes.critMultiplier : 1,
        this.random.next(),
        bonus * reaction.factor * this.relics.multiplier(e) * e.incoming,
      )
      if (this.enemyCombat.blockTower(e, s, source, n)) continue
      if(!this.practice && s.counter && !firstHit && !this.rewarded.has(s)){
        this.rewarded.add(s)
        this.progress.reward(this.tick,'counter')
      }
      if(p.blade)p.connect(s,crit)
      firstHit ??= e
      if (crit) critical ??= e
      connected++
      this.maxHit = Math.max(n, this.maxHit)
      e.flash = f.flash
      this.events.push({
        kind: 'hit',
        pos: { ...e.pos },
        value: n,
        crit,
        attack: s.attack,
        id: e.id,
      })
      const cfg = e instanceof Boss ? e.stats : e.definition?.stats
      const poise = impactPoise(m.poise, crit)*(s.counter?2:1) * (1 + (p.attributes.powers.shatter ?? 0))
      const yaw = distance(source, e.pos) < 1e-6 ? s.yaw : facing(source, e.pos)
      const target = e.impactTarget
      if (cfg && target !== 'normal') {
        e.recoil = target === 'boss' ? 16 : 12
        e.recoilYaw = yaw
        const armored = e.hasArmor(this.tick)
        contact.broken = armored && e.breakArmor(poise, this.tick)
        const groggy = e.poise.add(poise, cfg.poise, cfg.groggy, this.tick)
        if (contact.broken) {
          this.events.push({ kind: 'armorBreak', pos: { ...e.pos }, yaw,
            height: e instanceof Boss ? e.stats.height * .59 : 1.55, id: e.id },
            { kind: 'sound', name: 'shieldBreak' })
        }
        const canStagger = !armored && !wasGroggy && !e.stagger && this.tick >= e.staggerImmuneUntil
        const stagger = contact.broken ? (target === 'boss' ? 40 : 30)
          : canStagger ? eliteStagger(target, s.attack, crit) : 0
        if (groggy || stagger) {
          if (e.kind === 'gunner') this.minis.interruptSalvo(e)
          if (groggy) {
            e.cancelAttack()
            e.stagger = 0
          } else e.staggerAttack(stagger)
        }
        if(e.channel)this.regions.hit(e,poise)
      } else if (cfg) {
        if (e.poise.add(poise, cfg.poise, cfg.groggy, this.tick)) e.set('rest')
        if (e.kind !== 'mortar' && reaction.push && !e.hasMutation('iron')) {
          if (reaction.flinch) e.flinch(impactStagger(s.attack, crit))
          const launch = reaction.launch && ['heavy2', 'fury', 'slam', 'toss'].includes(s.attack)
          const speed = launch ? f.launch : f.push
          e.vx = Math.sin(yaw) * speed
          e.vz = Math.cos(yaw) * speed
          if (launch) e.vy = f.lift
        }
      }
      e.lastWound=this.tick
      e.hp -= n
      if (e.hp <= 0) this.kill(e, s, wasGroggy)
    }
    if (firstHit) this.relics.connect(s, firstHit, critical, connected)
    if (contacts.length) this.swingImpact(s, contacts)
    for (let i = firstFallen; i < this.fallen.length; i++) {
      const fallen = this.fallen[i]
      fallen.wait = Math.max(1, fallen.enemy.stop)
    }
    if (timing) timing.measure('collision', start!)
  }
  private swingImpact(s: Swing, contacts: { enemy: Enemy; broken?: boolean }[]) {
    const first = !s.impact
    const impact = s.impact ??= { target: 'normal', broken: false, stop: 0, shook: false, actors: new Set() }
    const priorTarget = impact.target
    let breakStop = 0
    for (const { enemy, broken } of contacts) {
      impact.actors.add(enemy)
      if (targetWeight[enemy.impactTarget] > targetWeight[impact.target]) {
        impact.target = enemy.impactTarget
        impact.broken = false
      }
      if (broken) breakStop = Math.max(breakStop, impactStop('fury', false, this.player.attackRate, enemy.impactTarget))
    }
    impact.broken ||= contacts.some(hit => hit.broken && hit.enemy.impactTarget === impact.target)
    const weight = this.player.blade ? (s.attack==='heavy2'||s.attack==='spinFinish'?5:
      s.attack==='heavy1'?3:s.attack==='dashSmash'?2:0) : 0
    const stop = Math.max(breakStop, Math.round(weight/Math.sqrt(this.player.attackRate)), impactStop(impact.broken ? 'fury' : s.attack,
      !impact.broken && !!s.critical, this.player.attackRate, impact.target))
    const shake = Math.max(impactShake(s.attack, !!s.critical), breakStop ? tuning.feel.shakeCrit : 0)
    if (!impact.shook && (shake || s.attack === 'fury')) {
      const pending = this.pendingShakes.get(s)
      if (pending) pending.amount = Math.max(pending.amount, shake)
      else this.pendingShakes.set(s, { kind: 'shake', amount: shake, zoom: s.attack === 'fury' })
    }
    if (!stop) return
    if (impact.start === undefined) impact.start = this.tick
    const elapsed = this.tick - impact.start
    // A later contact can extend the original window. It never gets a second full pause.
    const changed = first || stop > impact.stop || priorTarget !== impact.target
    if (changed) impact.stop = Math.max(impact.stop, stop)
    const hold = Math.max(0, impact.stop - elapsed)
    const slow = Math.max(0, releaseTicks(impact.stop) - Math.max(0, elapsed - impact.stop))
    if (changed) this.player.impactClock.hold(hold, slow, this.tick)
    if (changed) {
      for (const enemy of impact.actors) enemy.impactClock.hold(hold, slow, this.tick)
    } else {
      for (const { enemy } of contacts) enemy.impactClock.hold(hold, slow, this.tick)
    }
  }
  private releaseImpactShakes() {
    for (const [s, event] of this.pendingShakes) {
      const impact = s.impact!
      if (impact.start !== undefined && this.tick < impact.start + impact.stop) continue
      this.pendingShakes.delete(s)
      impact.shook = true
      this.events.push(event)
    }
  }
  private rally(fraction: number) {
    const p=this.player
    if(p.hp<=0)return
    p.hp=Math.min(p.maxHp,p.hp+p.maxHp*fraction*Math.max(.25,1-this.ascension*.05))
  }
  private gainXp(base: number) {
    if(this.practice)return
    this.xpFraction += base * this.rules.xp
    const whole = Math.floor(this.xpFraction + 1e-9)
    this.xpGained += whole
    this.xpFraction -= whole
  }
  kill(e: Enemy, s?: Swing, wasGroggy = e.poise.groggy > 0, ignited = false) {
    if (this.dead.has(e)) return
    this.dead.add(e)
    e.hp = 0
    if (this.practice?.target===e) {
      this.practice.won=this.tick
      this.player.immuneUntil=Infinity
    }
    if(this.regions.owner===e)this.regions.interrupt()
    if (this.minis.onDeath(e)) return
    this.kills++
    if (s) this.relics.takedown()
    if (!this.practice&&e.countsForGate) this.progress.normalDeath(this.tick,s)
    const firstKeeper = this.progress.mini === e && this.progress.defeated === 0
    if (this.progress.mini === e && !this.practice) {
      this.player.restoreBreath(this.player.maxStamina*.35)
      this.rally(.2)
    }
    if(!this.practice)this.progress.miniDefeated(e, this.tick)
    else if(this.progress.mini===e)this.progress.mini=undefined
    if (e.kind !== 'boss') {
      const def = e.definition!
      if (def.stats.score) this.score.kill(def.stats.score * (e.elite ? 5 : 1), s, def.role === 'mini' && wasGroggy)
      this.gainXp(def.stats.xp)
      if (e.spirit===1) {
        this.spirits.caught=true
        this.dropLoot(e.pos,1,2)
      } else if (firstKeeper) this.dropLoot(e.pos, 1, 1)
      else if (def.drop) this.dropLoot(e.pos, tuning.growth[def.drop] * (e.elite ? 10 : 1))
      if (e.elite) this.mutations.split(e)
      if (def.role === 'mini') this.objects.maybeDrop(e.pos)
    } else if (e instanceof Boss && this.bosses.includes(e)) {
      this.score.kill(5000, s, false, {
        clean: !e.hitTaken,
        fast: this.tick - e.spawnedAt <= 90 * 60,
      })
      this.bosses.splice(this.bosses.indexOf(e), 1)
      this.bossKills++
      this.events.push({ kind: 'bossDeath' })
      this.objects.maybeDrop(e.pos, true)
      this.columns = makeColumns(this.stage.id)
      this.objects.repair()
      this.gainXp(tuning.growth.bossXp)
      this.dropLoot(offset(e.pos, 0, 0.45), 1, 1)
      this.dropLoot(offset(e.pos, Math.PI, 0.45), 1, 1)
      if (!this.boss && !this.practice) {
        this.dismissBossAdds()
        this.rally(.35)
        if (this.act === 3) this.breakthrough()
        else {
          this.act++
          this.resetProgress()
          this.spirits.prize()
        }
      }
    }
    if (e.spirit) {
      this.events.push({kind:'spirit',id:e.spirit,pos:{...e.pos},radius:.92})
      return
    }
    if (!ignited && !this.enemyCombat.onDeath(e)) {
      const yaw = s ? facing(s.origin, e.pos) : e.yaw
      this.fallen.push({ enemy: e, wait: Math.max(1, e.stop), yaw })
    }
  }
  // Bank only the new segment. Keep the full run's loot and XP for the
  // results screen, including the clear prizes already stored by claimClear.
  private bankProgress() {
    this.secureLoot()
    settle(this.profile, this.xpGained - this.bankedXp, this.loot.slice(this.bankedLoot), record(this))
    this.bankedXp = this.xpGained
    this.bankedLoot = this.loot.length
    const total = this.score.total
    if (total > this.bankedScore) {
      const best = recordScore(this.profile, this.stage.id, this.ascension, total - this.bankedScore, total)
      this.bests.stageBest ||= best.stageBest
      this.bests.overallBest ||= best.overallBest
      this.bankedScore = total
    }
  }
  finish() {
    if (this.practice || this.scoreRecord || this.phase !== 'result') return
    this.bankProgress()
    this.scoreRecord = this.bests
  }
  private breakthrough() {
    const n = this.ascension
    this.score.breakthrough(this.tick - (this.clearedAt ?? 0))
    this.clearedAt = this.tick
    this.bankProgress()
    this.clearReward = claimClear(this.profile, this.stage.id, n, grade => this.rollLoot(grade))
    this.loot.push(...this.clearReward.rewards)
    this.bankedLoot = this.loot.length
    this.events.push({ kind: 'breakthrough' })
    if (n === 0) {
      this.phase = 'result'
      return
    }

    // Director and score share these objects. Keep this fight's hero, combo,
    // clock and accumulated rewards while dealing a new three-boss roster.
    Object.assign(this.rules, modifiers(this.stage.id, n + 1))
    Object.assign(this.roster, formation(this.stage, this.rosterRandom))
    this.act = 1
    this.resetProgress()
  }
  step(input: Input) {
    if (this.phase !== 'play') return
    this.events.length = 0
    this.tick++
    this.stepFallen()
    this.advanceProgress()
    this.spirits.expire()
    // Only protect ticks that actually show the entrance camera. A skipped introduction
    // does not grant a free invulnerability window against the first real attack.
    if(this.bosses.some(b=>b.intro>0))this.player.immuneUntil=Math.max(this.player.immuneUntil,this.player.tick+2)
    this.score.step(!!this.boss)
    if (!this.practice && this.progress.phase !== 'cleanup') {
      // Once the next gate is paid for, keep a small guard instead of feeding an endless mob.
      const waiting = this.progress.mini && (this.progress.defeated === 2 || this.progress.remaining <= 0)
      const population = this.bossSpawns ?? (waiting ? { rate: .22, cap: 16, duel: false } : false)
      const opening = this.tick === 1 && !population && !this.enemies.length && this.director.credit >= 6
      let vanguard = 0
      this.director.step(this.tick, this.counts(), population, this.act, (k, room, placement) => {
        const before = this.enemies.length
        // Place a front rank at deployment. All later arrivals stay off camera.
        let at:Vec|undefined
        if (opening && !placement && vanguard < 6 && k === 'grunt') {
          const row = Math.floor(vanguard/2)
          const gap = (vanguard%2 ? -1 : 1) * [.14,.32,.47][row]
          const pos = offset(this.player.pos, this.cameraYaw + gap, 6.4 + row*1.35)
          if (walkable(pos, .58, this.standing)) at = pos
          vanguard++
        }
        this.spawn(k, 1, false, placement, room, at)
        // Let a first-time player find the controls before the front rank can strike.
        const fresh=this.enemies[before]
        if (at && fresh) fresh.attackNotBefore = 144
        if (fresh && !placement) this.spirits.enlist(fresh,at?vanguard:0)
        return this.enemies.length - before
      }, population && population.rate ? this.normalEnemies.length : undefined)
    }
    const timing = this.timing
    let collisionStart = timing && performance.now()
    this.grid.build(this.boss ? [...this.enemies, ...this.bosses] : this.enemies)
    if (timing) timing.measure('collision', collisionStart!)
    this.enemyCombat.prepare()
    this.mutations.prepare()
    this.player.step(input, this.cameraYaw)
    const standing = this.standing
    collisionStart = timing && performance.now()
    slide(this.player.pos, 0.34, standing)
    if (timing) timing.measure('collision', collisionStart!)
    let attackers = this.enemies.reduce(
      (n, e) =>
        n +
        Number(
          e.kind !== 'boss' &&
            enemies[e.kind].role === 'normal' && e.hp > 0 &&
            (e.state === 'wind' || e.state === 'active'),
        ),
      0,
    )
    let rangedAttackers = this.enemies.reduce((n, e) => n + Number(e.hp > 0 && e.aimingRanged), 0)
    // Leave the foreground to the keeper. The escort can encircle and reposition
    // while it waits for a free attack slot. Never interrupt a tell in progress.
    const pace=this.boss ? 1+Math.min(2,this.act-1) : this.progress.mini ? 3 : Infinity
    const slots=Math.min(tuning.director.attackers,pace+Math.floor(this.ascension/3))+this.rules.extraAttackers
    const r = tuning.ranged
    const rangedSlots = Math.floor(r.attackSlots + (this.ascension >= r.extraSlotAscension ? r.extraAttackSlots : 0))
    for (const e of this.enemies) {
      if (e.hp <= 0) continue
      const previous = e.state
      const wasAiming = e.aimingRanged
      this.stepEnemy(e, attackers < slots, standing, rangedAttackers < rangedSlots)
      rangedAttackers += Number(e.aimingRanged) - Number(wasAiming)
      collisionStart = timing && performance.now()
      if (e.kind !== 'mortar' && !e.usesRangedRules) slide(e.pos, e.radius, standing)
      if (e.kind !== 'boss' && enemies[e.kind].role === 'mini' && !this.player.furyRushing)
        slide(this.player.pos, 0.34, [e])
      if (timing) timing.measure('collision', collisionStart!)
      if (
        e.kind !== 'boss' &&
        enemies[e.kind].role === 'normal' &&
        previous !== 'wind' && previous !== 'active' &&
        e.state === 'wind'
      )
        attackers++
    }
    for (const shot of this.shots)
      shot.step(this.player.pos, standing, () => this.player.hurt(shot.damage, shot.grade, this.god))
    this.shots = this.shots.filter((s) => !s.dead)
    this.objects.step()
    this.minis.stepProjectiles(standing)
    this.enemyCombat.stepGround(standing)
    this.enemies = this.enemies.filter((e) => e.hp > 0)
    for (const b of this.bosses) {
      b.step(this)
      slide(b.pos, b.radius, standing)
      if (!this.player.furyRushing && b.blocksPlayer) slide(this.player.pos, 0.34, b.bodies())
    }
    this.regions.step()
    this.releaseImpactShakes()
    if (this.player.hp<=0 || (this.practice?.won!==undefined && this.tick-this.practice.won>=48))
      this.phase='result'
    else {
      this.advanceProgress()
      if (this.groundLoot.length) this.collectLoot()
    }
  }
  private stepEnemyMotion(e: Enemy) {
    if (e.height > 0 || e.vy > 0) {
      e.height = Math.max(0, e.height + e.vy)
      e.vy -= tuning.feel.gravity
      this.bumpAirborne(e)
    }
    e.pos.x += e.vx
    e.pos.z += e.vz
    e.vx *= e.height > 0 ? 0.97 : 0.7
    e.vz *= e.height > 0 ? 0.97 : 0.7
    constrain(e.pos)
  }

  stepEnemy(e: Enemy, slot: boolean, standing = this.standing, rangedSlot = slot) {
    const cfg = e.definition
    if (!cfg) return
    e.prev = { ...e.pos }
    if (e.fleeing > 0) {
      const gap = distance(e.pos, this.player.pos)
      this.walkEnemy(e, facing(this.player.pos, e.pos), cfg.stats.speed * 1.8)
      // Gone once out of the fight or out of time; no kill credit, no loot.
      if (--e.fleeing === 0 || gap > 30) e.hp = 0
      return
    }
    const rate = e.stepImpact(this.tick)
    if (!rate) return
    if (e.kind === 'mortar') return
    const groggy = e.poise.groggy > 0
    e.poise.step(this.tick, rate)
    const stagger = e.stepStagger(this.tick, rate)
    if (!e.wholeMotionTick(rate)) return
    const ranged = e.usesRangedRules
    const recovering = ranged && e.rangedRecovery > 0
    const rangedTicks = ranged && e.hasMutation('swift') ? e.actionTicks(false) : 1
    if (ranged) {
      e.cowering = distance(e.pos, this.player.pos) <= tuning.ranged.cowerRange
      e.retreatCooldown = Math.max(0, e.retreatCooldown - 1)
      e.rangedMeleeCool = Math.max(0, e.rangedMeleeCool - rangedTicks)
      e.cool = Math.max(0, e.cool - rangedTicks)
      if (recovering) {
        e.rangedRecovery=Math.max(0,e.rangedRecovery-rangedTicks)
        if (e.state === 'active') e.set('rest')
      }
    }
    if (!ranged || stagger || e.height > 0 || e.vy > 0) {
      this.stepEnemyMotion(e)
      if (ranged) {
        if (e.retreatDistance > 0) this.enemyCombat.endRetreat(e)
        slide(e.pos, e.radius, standing)
      }
    } else if (ranged) {
      e.vx = e.vz = 0
      if (!recovering && e.state === 'chase') slide(e.pos, e.radius, standing)
    }
    if (groggy || stagger || e.height > 0 || e.channel) return
    const advanced = e.kind === 'hound' || (cfg.role === 'mini' && e.kind !== 'armored')
    const elapsed = ranged && e.hasMutation('swift') ? rangedTicks :
      advanced || e.rangedMelee ? e.actionTicks(false) : e.actionTicks()
    e.age += elapsed
    if (!ranged) e.cool = Math.max(0, e.cool - elapsed)
    const target = this.player.pos,
      d = distance(e.pos, target),
      a = facing(e.pos, target)
    if(e.spirit) {
      this.spirits.step(e,a,d,slot,standing)
      return
    }
    if (ranged) {
      e.cowering = d <= tuning.ranged.cowerRange
      if (recovering || e.pos.x !== e.prev.x || e.pos.z !== e.prev.z) return
      const settingUp = e.kind === 'gunner' && this.minis.prepareMortar(e, a, standing)
      if (settingUp || this.enemyCombat.stepCower(e, a, d, advanced || slot)) return
      if (!advanced) {
        this.enemyCombat.stepRanged(e, a, d, slot && rangedSlot, standing)
        return
      }
    }
    if (advanced && this.minis.step(e, a, d, slot, standing)) return
    const rage = cfg.traits.find((t) => t.kind === 'enrage')
    e.enrage = !!rage && e.hp < e.maxHp * rage.threshold
    const speed = e.enrage ? rage!.speed : cfg.stats.speed
    const move = cfg.movement,
      group = this.enemyCombat.formationOf(e)
    if (e.state === 'chase') {
      const attack = cfg.attacks[e.pattern % cfg.attacks.length]
      const reach = attack?.reach ?? attack?.area.reach ?? 0
      const min = move.kind === 'keepDistance' ? move.minRange : (attack?.minRange ?? 0)
      e.yaw = group?.yaw ?? a
      if (d < min) this.walkEnemy(e, a + Math.PI, speed)
      else if (
        attack &&
        d <= reach + (attack.reach || attack.charge ? 0 : 0.25) &&
        !e.cool &&
        (cfg.role === 'mini' || slot) &&
        this.tick >= Math.max(e.attackNotBefore, group?.nextAttack ?? 0) &&
        (!group || Math.abs(angleDelta(group.yaw, a)) <= Math.PI / 6)
      ) {
        e.attackIndex = e.pattern++ % cfg.attacks.length
        e.followUp = false
        e.wind = e.enrage ? rage!.wind : attack.wind
        e.active = attack.active
        e.yaw = a
        e.set('wind')
        if (attack.zone) e.target = { ...target }
        if (attack.ignite) this.events.push({ kind: 'sound', name: 'fuse' })
        if (group && move.kind === 'formation') group.nextAttack = this.tick + move.stagger
      } else {
        this.moveInChase(e, a, d, speed, reach)
      }
      this.separate(e)
      return
    }
    const attack = cfg.attacks[e.attackIndex]
    if (!attack) return
    if (e.state === 'wind') {
      if (attack.charge && e.age < e.wind - attack.charge.lock) e.yaw = a
      if (e.age < e.wind) return
      e.set('active')
      if (attack.charge) {
        e.chargeLeft = attack.area.reach
        e.chargeHits.clear()
        this.events.push({ kind: 'sound', name: 'chargeStep' })
      }
      this.enemyHit(e)
    } else if (e.state === 'active') {
      if (attack.charge) this.enemyCombat.charge(e, attack, standing)
      else if (e.age < e.active) this.enemyHit(e)
      else if (attack.followUp && !e.followUp) {
        e.followUp = true
        e.yaw = a
        e.wind = attack.followUp
        e.set('wind')
      } else {
        e.set('rest')
        e.cool = attack.cool
      }
    } else if (e.age >= 12) e.set('chase')
  }

  private moveInChase(e: Enemy, yaw: number, d: number, speed: number, reach: number) {
    const move = e.definition!.movement
    if (move.kind === 'formation') {
      const group = this.enemyCombat.formationOf(e)
      if (group) {
        const slot = offset(group.center, group.yaw + Math.PI / 2, e.formationOffset)
        const gap = distance(e.pos, slot)
        if (gap > 0.05) this.walkEnemy(e, facing(e.pos, slot), Math.min(speed, gap * 60))
        return
      }
    }
    if (move.kind === 'screenRanged') {
      let closest = move.search,
        ally: Enemy | undefined
      for (const other of this.grid.near(e.pos, move.search)) {
        if (!other.definition?.ranged || other.hp <= 0) continue
        const gap = distance(e.pos, other.pos)
        if (gap < closest) {
          closest = gap
          ally = other
        }
      }
      if (ally) {
        const point = offset(ally.pos, facing(ally.pos, this.player.pos), move.lead)
        if (distance(e.pos, point) > 0.4) this.walkEnemy(e, facing(e.pos, point), speed)
        return
      }
    }
    if (d > (move.kind === 'keepDistance' ? (move.maxRange ?? reach) : reach * 0.83))
      this.walkEnemy(e, yaw, speed)
  }

  bumpAirborne(e: Enemy) {
    for (const other of this.grid.near(e.pos, 1))
      if (other !== e && other.hp > 0 && other.canBePushedAside && distance(other.pos, e.pos) < 0.8)
        other.flinch(Math.max(other.stagger, tuning.feel.stagger))
  }

  enemyArea(e: Enemy): Area {
    return e.attack!.area
  }
  enemyHit(e: Enemy) {
    const attack = e.attack!
    const damage = attack.damage * this.rules.damage
    if (attack.charge) return
    if (attack.ignite) {
      this.enemyCombat.ignite(e, attack.ignite)
      return
    }
    if (attack.zone) {
      if (!e.dealt && e.target) {
        if (distance(e.target, this.player.pos) <= attack.zone.radius) this.player.readEvade()
        this.enemyCombat.addZone(attack.zone, e.target)
      }
      e.dealt = true
      return
    }
    if (attack.breaksColumns && e.age === 0)
      this.columns.forEach((c, i) => {
        if (c.hp > 0 && overlaps(e.pos, e.yaw, attack.area, c.pos, c.radius))
          this.objects.column(i, damage, e.yaw)
      })
    if (e.dealt) return
    if (attack.shotSpeed) {
      this.shots.push(new Shot({ ...e.pos }, e.yaw, attack.shotSpeed, damage, attack.grade))
      e.dealt = true
      return
    }
    const start = this.timing && performance.now()
    const contact = overlaps(e.pos, e.yaw, attack.area, this.player.pos, 0.32)
    this.timing?.measure('collision', start!)
    if (contact) {
      e.dealt = this.player.hurt(damage, attack.grade, this.god)
      if (e.dealt && !this.player.absorbing && attack.push) this.player.pos = offset(this.player.pos, e.yaw, attack.push)
    }
  }
  walkEnemy(e: Enemy, a: number, speed: number) {
    const rate = e instanceof Boss ? e.actionTempo : this.rules.speed * (1 + e.auraBoost) * e.stride
    e.pos = offset(e.pos, a, (speed * rate) / 60)
    constrain(e.pos)
  }
  private stepFallen() {
    this.fallen = this.fallen.filter((f) => {
      f.enemy.stepImpact(this.tick)
      if (--f.wait > 0) return true
      this.events.push({
        kind: 'burst',
        pos: { ...f.enemy.pos },
        yaw: f.yaw,
        material: 'body',
        actor: f.enemy.kind,
      })
      this.flying.push({
        pos: { ...f.enemy.pos },
        yaw: f.yaw,
        speed: tuning.feel.launch * 30,
        age: 0,
        hit: new Set(),
      })
      return false
    })
    this.flying = this.flying.filter((f) => {
      const next = offset(f.pos, f.yaw, f.speed / 60)
      for (const e of this.grid.near(next, 1.5))
        if (
          e.hp > 0 &&
          e.canBePushedAside &&
          !f.hit.has(e.id) &&
          Number.isFinite(contactDistance(f.pos, next, e.pos, e.radius + 0.29))
        ) {
          f.hit.add(e.id)
          e.flinch(Math.max(e.stagger, tuning.feel.stagger))
        }
      f.pos = next
      return ++f.age < tuning.feel.corpseFlight
    })
  }
  separate(e: Enemy) {
    const timing = this.timing
    const start = timing && performance.now()
    for (const other of this.grid.near(e.pos, 1.7)) {
      if (other === e || other.hp <= 0) continue
      const dx = e.pos.x - other.pos.x,
        dz = e.pos.z - other.pos.z,
        min = e.radius + other.radius
      if (Math.abs(dx) >= min || Math.abs(dz) >= min) continue
      const d = Math.hypot(dx, dz)
      if (d > 0 && d < min) {
        const n = ((min - d) * 0.22) / d
        e.pos.x += dx * n
        e.pos.z += dz * n
      }
    }
    if (timing) timing.measure('collision', start!)
  }
}
export function bot(g: Game): Input {
  const p = g.player,
    pressed: Input['pressed'] = [],
    out: Input = { move: vec(), pressed, held: false }
  let near: Enemy | undefined,
    min = Infinity,
    threat = false
  for (const e of g.boss ? [...g.enemies, ...g.bosses] : g.enemies) {
    if (e.hp <= 0 || (e.kind === 'hound' && e.owner && e.owner.hp <= 0)) continue
    const d = distance(p.pos, e.pos)
    if ((!g.boss || e.kind === 'boss') && d < min) {
      min = d
      near = e
    }
    const area = e instanceof Boss ? e.area() : e.attack?.area
    const command = e.kind === 'houndmaster' && e.attackIndex === 1
    const volley = e.kind === 'gunner' && e.attackIndex === 0 && !e.rangedMelee
    if (e.kind === 'mace' && e.attackIndex === 0 && e.state === 'active' &&
        !e.followUp && e.active + miniRules.mace.sweepGap - e.age <= 5 && d <= 5.32)
      threat = true
    if (e.kind === 'hound' && g.minis.ordered(e) && e.owner!.wind - e.owner!.age <= 5 && d <= 4.32)
      threat = true
    if (
      area && !command && !volley &&
      e.state === 'wind' &&
      e.wind - e.age <= 5 &&
      overlaps(e instanceof Boss ? e.attackOrigin : e.target ?? e.pos, e instanceof Boss ? e.attackYaw : e.yaw, area, p.pos, 0.38)
    )
      threat = true
  }
  if (!g.boss && g.spirits.treasure?.hp) {
    near=g.spirits.treasure
    min=distance(p.pos,near.pos)
  }
  if (!g.boss && g.progress.mini && g.progress.mini.hp > 0) {
    near = g.progress.mini
    min = distance(p.pos, near.pos)
  }
  const boss = g.boss?.id
  if (boss !== botBoss.get(g)) {
    botBoss.set(g, boss)
    if (boss !== undefined && p.has('awaken') && p.awakenCooldownSec === 0) pressed.push('awaken')
  }
  if (p.has('blood') && p.stamina <= 1e-8 && p.hp > p.maxHp * 0.5 && p.tick >= p.bloodUntil) {
    pressed.push('light', 'heavy')
    out.held = p.state === 'heavy3' || p.state === 'heavy4'
    return out
  }
  if (!near) return out
  if (g.minis.threatensPlayer() || g.regions.threatens()) threat = true
  for (const s of g.shots)
    if (Number.isFinite(contactDistance(s.pos, offset(s.pos, s.yaw, s.speed * 0.13), p.pos, 0.42)))
      threat = true
  if (
    g.bosses.some((b) =>
      b.marks.some((m) => m.due - g.tick <= 6 && overlaps(m.pos, m.yaw, m.area, p.pos, 0.32)) ||
      b.waves.some((w) => w.wait === 0 && Math.abs(distance(w.pos, p.pos) - w.radius) < 1.15),
    )
  )
    threat = true
  const a = facing(p.pos, near.pos)
  out.move = vec(Math.sin(a), Math.cos(a))
  if (p.blade) {
    if ((threat || p.netted) && !p.bladePair && p.state!=='roll') pressed.push('roll')
    else if (p.hp<p.maxHp*.52 && p.potions[0] && (p.state==='walk'||p.state==='idle')) pressed.push('p1')
    else if(p.bladeLink || p.furyWindowOpen) pressed.push('heavy')
    else if(!p.bladePair && min<5.3) {
      if(p.state==='heavy1') out.held=true
      else if (p.state==='walk'||p.state==='idle') pressed.push(p.hp>p.maxHp*.25&&min>1.35?'roll':'light')
      else if(p.state.startsWith('light'))pressed.push(p.chain>=2?'heavy':'light')
    }
    return out
  }
  if (p.counterReady && min<7.2) {
    if(!botHeld.get(g))pressed.push('heavy')
    botHeld.set(g,!botHeld.get(g))
    out.held=!!pressed.length
    return out
  }
  if ((threat || p.netted) && p.stamina >= p.rollCost && p.state !== 'roll') {
    pressed.push('roll')
    out.move = vec(Math.cos(a), -Math.sin(a))
    botHeld.set(g, false)
    return out
  }
  if (p.hp < p.maxHp * 0.55 && p.potions[0]) pressed.push('p1')
  const wasHeld = botHeld.get(g)
  const spin = tuning.moves.heavy4,
    light4 = p.timing('light4')
  if (
    p.rollSlashWindow &&
    p.stamina >= tuning.moves.heavy2.cost * p.staminaFactor &&
    min < 5 &&
    !wasHeld &&
    !p.furyWindowOpen
  ) {
    pressed.push('heavy')
    out.held = true
  } else if (p.state === 'light4') {
    if (
      p.age + p.actionRate >= Math.max(light4.wind + light4.active, light4.link) &&
      p.tick + 1 >= p.exhaustUntil &&
      p.stamina >= spin.cost * p.staminaFactor
    ) {
      pressed.push('heavy')
      out.held = true
    } else if (min < 4.6 && p.stamina < spin.cost * p.staminaFactor) pressed.push('light')
  } else if (p.state === 'fury') {
    out.held = p.stamina > p.rollCost + 9
  } else if (p.furyWindowOpen) {
    if (!wasHeld) {
      pressed.push('heavy')
      out.held = true
    }
  } else if (
    p.state === 'heavy2' &&
    p.has('sweepChain') &&
    p.sweepStage < 3 &&
    p.age >= p.timing('heavy2').wind + p.timing('heavy2').active &&
    min < 4.6
  ) {
    if (!wasHeld) pressed.push('heavy')
    out.held = !wasHeld
  } else if (p.state === 'heavy4' || p.state === 'heavy3') {
    const spinTiming = p.timing('heavy4')
    const finish =
      p.state === 'heavy4' &&
      p.has('spinFinish') &&
      p.age >= spinTiming.wind + skillRules.finishTurns * spinTiming.interval
    out.held = !finish && p.stamina > p.rollCost + 1
  } else if (p.state === 'walk' && p.chain === 0 && min < 5.3 && min > 3) {
    if (!wasHeld) pressed.push('heavy')
    out.held = true
  } else if (min < 4.6) {
    if (p.chain === 4 && p.stamina >= spin.cost && p.state !== 'roll') {
      if (!wasHeld) pressed.push('heavy')
      out.held = true
    } else pressed.push('light')
  }
  botHeld.set(g, out.held)
  if (min < 1.35 && (p.state === 'idle' || p.state === 'walk') && Math.abs(angleDelta(p.yaw, a)) < 0.3)
    out.move = vec()
  return out
}
const botHeld = new WeakMap<Game, boolean>()
const botBoss = new WeakMap<Game, number | undefined>()
