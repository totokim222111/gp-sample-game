import { expect, it } from 'vitest'
import { bot, Game } from '../src/core/game'
import { neutral } from '../src/core/input'
import { distance, facing, vec, type Vec } from '../src/core/math'
import { enemies, miniNames } from '../src/data/enemies'
import { tuning } from '../src/data/tuning'
import { fortress } from '../src/data/stages'
import { createProfile } from '../src/progression/profile'
import { Enemy } from '../src/entities/enemy'
import type { Swing } from '../src/combat/player'

function arena(ascension = 0) {
  const profile = createProfile()
  profile.level = 10
  const g = new Game(44, undefined, 0, fortress, ascension, profile)
  g.director.step = () => {}
  g.columns = []
  g.objects.items = []
  g.start()
  g.player.hp = 10000
  return g
}

function spawn(g: Game, kind: keyof typeof miniNames, pos = vec()) {
  const index = g.enemies.length
  expect(g.spawn(kind)).toBe(true)
  const e = g.enemies[index]
  g.minis.escort(e, pos)
  e.cool = e.yaw = 0
  return e
}

function steps(g: Game, n: number) {
  for (let i = 0; i < n; i++) g.step(neutral())
}

function hit(g: Game, e: Enemy, source: Vec, attack: Swing['attack'] = 'light1', power = 1) {
  g.random.next = () => 0.5
  g.player.rollCrit = () => false
  g.player.pos = { ...source }
  g.grid.build(g.enemies)
  g.strike({
    id: g.nextId++, attack, power, origin: source, yaw: facing(source, e.pos),
    connected: false, hit: new Set(),
    area: { shape: 'circle', reach: 3, width: 0, angle: 0 },
  })
}

function readyPattern(g: Game, e: Enemy, index: number, pos: Vec) {
  e.pattern = index
  g.player.pos = pos
  steps(g, 1)
  expect(e.state).toBe('wind')
}

it('철퇴 휩쓸기의 예고 66틱, 8틱 판정 둘, 사이 30틱, 틈 40틱', () => {
  const g = arena(), e = spawn(g, 'mace')
  readyPattern(g, e, 0, vec(0, 5))
  steps(g, 65)
  expect([e.state, g.player.hp]).toEqual(['wind', 10000])
  steps(g, 1)
  expect([e.state, g.player.hp, g.player.state]).toEqual(['active', 9800, 'down'])
  g.player.set('idle')
  g.player.pos = vec(0, 3)
  steps(g, 37)
  expect([e.followUp, g.player.hp]).toEqual([false, 9800])
  steps(g, 1)
  expect([e.age, e.followUp, g.player.hp]).toEqual([0, true, 9600])
  steps(g, 7)
  expect([e.state, e.age]).toEqual(['active', 7])
  steps(g, 1)
  expect([e.state, e.cool]).toEqual(['rest', 40])
  steps(g, 39)
  expect(e.state).toBe('rest')
  steps(g, 1)
  expect(e.state).toBe('wind')
})

it('철퇴 내려찍기는 폭 1.6m를 피할 수 있고 박히면 90틱 멈춘다', () => {
  const g = arena(), e = spawn(g, 'mace')
  readyPattern(g, e, 1, vec(0, 5.5))
  g.player.pos.x = 1.25
  steps(g, 47)
  expect(e.state).toBe('wind')
  steps(g, 1)
  expect([e.state, g.player.hp]).toEqual(['active', 10000])
  steps(g, 1)
  expect([e.state, e.cool]).toEqual(['rest', 90])
  const hp = e.hp
  hit(g, e, vec(0, 2))
  expect(e.hp).toBe(hp - g.player.attributes.attack)
  e.impactClock.clear()
  steps(g, 89)
  expect([e.state, e.pos]).toEqual(['rest', vec()])
  steps(g, 1)
  expect(e.state).toBe('wind')

  const direct = arena(), mace = spawn(direct, 'mace')
  readyPattern(direct, mace, 1, vec(0, 6))
  steps(direct, 48)
  expect([direct.player.hp, direct.player.state]).toEqual([9760, 'down'])
})

it('사슬은 승천 5에서 열리고 적중 시 당긴 뒤 24틱 예고하고 두 번 휩쓸며 빗나가면 50틱 쉰다', () => {
  const base = arena(4), low = spawn(base, 'mace')
  readyPattern(base, low, 2, vec(0, 4))
  expect(low.attackIndex).toBe(0)
  const g = arena(5), e = spawn(g, 'mace')
  readyPattern(g, e, 2, vec(0, 9))
  steps(g, 39)
  expect([e.attackIndex, e.state, g.player.hp]).toEqual([2, 'wind', 10000])
  steps(g, 1)
  expect(distance(e.pos, g.player.pos)).toBeCloseTo(2)
  // The pull only deals its own 80 (medium ×1.5 at ascension 5 = 120); the spin is announced for 24 ticks.
  expect([e.attackIndex, e.state, e.wind, e.active, g.player.hp]).toEqual([0, 'wind', 24, 8, 9880])
  steps(g, 24)
  expect([e.state, g.player.hp]).toEqual(['active', 9580])
  steps(g, 38)
  expect(e.followUp).toBe(true)

  const miss = arena(5), other = spawn(miss, 'mace')
  readyPattern(miss, other, 2, vec(0, 9))
  miss.player.pos.x = 1
  steps(miss, 41)
  expect([other.state, other.cool, miss.player.hp, miss.player.pos]).toEqual(['rest', 50, 10000, vec(1, 9)])
})

it('사냥개는 18틱 후 4m를 물고 90틱 감속하며 기물 공격에 뜬다', () => {
  const g = arena(), master = spawn(g, 'houndmaster', vec(0, -18))
  const dogs = g.enemies.filter((e) => e.owner === master)
  expect(dogs.map((dog) => dog.hp)).toEqual([350, 350, 350])
  const [dog] = dogs
  dog.pos = vec()
  for (const e of dogs.slice(1)) e.stagger = 200
  g.player.pos = vec(0, 4)
  steps(g, 18)
  expect([dog.state, g.player.hp]).toEqual(['wind', 10000])
  steps(g, 1)
  expect([dog.state, g.player.hp, g.player.moveSlowUntil - g.player.tick]).toEqual(['active', 9940, 90])
  steps(g, 12)
  expect([dog.state, dog.cool]).toEqual(['rest', 45])
  expect(dog.pos.z).toBeCloseTo(4)
  const x = g.player.pos.x
  g.step({ ...neutral(), move: vec(1, 0) })
  expect(g.player.pos.x - x).toBeCloseTo(tuning.player.speed * 0.7 / 60)
  hit(g, dog, vec(0, 3), 'slam')
  expect(dog.vy).toBeGreaterThan(0)
  g.player.moveSlowUntil = g.player.tick + 1
  g.player.impactClock.clear()
  const after = g.player.pos.x
  g.step({ ...neutral(), move: vec(1, 0) })
  expect(g.player.pos.x - after).toBeCloseTo(tuning.player.speed / 60)
})

it('물어!의 48틱 예고 뒤 사냥개 셋의 중 90이 한 틱에 들어가고 60틱 동안 쉰다', () => {
  const g = arena(), master = spawn(g, 'houndmaster')
  const dogs = g.enemies.filter((e) => e.owner === master)
  dogs.forEach((dog, i) => {
    dog.pos = vec(i - 1, 2)
    dog.stagger = 48
  })
  readyPattern(g, master, 1, vec(0, 4))
  expect(g.events).toContainEqual({ kind: 'sound', name: 'houndWhistle' })
  steps(g, 47)
  expect(dogs.every((e) => g.minis.ordered(e))).toBe(true)
  expect(g.player.hp).toBe(10000)
  steps(g, 1)
  expect(dogs.map((e) => [e.state, e.age])).toEqual(Array(3).fill(['active', 0]))
  expect([g.player.hp, g.player.state]).toEqual([9730, 'flinch'])
  expect(g.events.filter((event) => event.kind === 'sound' && event.name === 'houndLeap')).toHaveLength(3)
  steps(g, 12)
  expect(dogs.map((e) => [e.state, e.cool])).toEqual(Array(3).fill(['rest', 60]))
})

it('채찍은 36틱 예고 후 중 130, 일반 30틱 틈, 광분 2타와 40틱 틈, 이동 30% 증가', () => {
  for (const enrage of [false, true]) {
    const g = arena(), master = spawn(g, 'houndmaster')
    for (const dog of g.enemies.filter((e) => e.owner === master)) {
      if (enrage) g.kill(dog)
      else dog.stagger = 300
    }
    g.player.pos = vec(0, 16)
    steps(g, 1)
    expect(master.enrage).toBe(enrage)
    expect(master.pos.z).toBeCloseTo(3 * (enrage ? 1.3 : 1) / 60)
    readyPattern(g, master, 0, vec(0, 6))
    steps(g, 35)
    expect(g.player.hp).toBe(10000)
    steps(g, 1)
    expect([g.player.hp, g.player.state]).toEqual([9870, 'flinch'])
    steps(g, 1)
    if (enrage) {
      expect([master.state, master.wind]).toEqual(['wind', 18])
      steps(g, 18)
      expect(g.player.hp).toBe(9740)
      steps(g, 1)
    }
    expect([master.state, master.cool]).toEqual(['rest', enrage ? 40 : 30])
  }
})

it('조련사 사망 시 개는 예고를 취소하고 달아나며 처치로 집계되지 않는다', () => {
  const g = arena(), master = spawn(g, 'houndmaster', vec(7, 7))
  const dogs = g.enemies.filter((e) => e.owner === master)
  const before = dogs.map((e) => distance(vec(), e.pos))
  g.kill(master)
  steps(g, 30)
  expect(dogs.every((e, i) => e.state === 'chase' && distance(vec(), e.pos) > before[i])).toBe(true)
  steps(g, 240)
  expect([g.counts().hound, g.kills, g.player.hp]).toEqual([0, 1, 10000])
})

it.each(['slam', 'toss'] as const)('탑방패 정면 180°와 %s 3배, 파괴 200틱 즉시 그로기', (prop) => {
  const g = arena(), e = spawn(g, 'tower')
  const attack = g.player.attributes.attack
  hit(g, e, vec(1, 0))
  expect([e.hp, e.shieldHp, e.poise.value]).toEqual([3000, 800 - attack, 0])
  hit(g, e, vec(0, -1))
  expect([e.hp, e.shieldHp]).toEqual([3000 - attack, 800 - attack])
  hit(g, e, vec(0, 2), prop)
  expect(e.shieldHp).toBeCloseTo(800 - attack * 4)
  hit(g, e, vec(0, 2), prop, 2)
  expect([e.shieldHp, e.poise.groggy, e.state]).toEqual([0, 200, 'rest'])
  expect(g.events).toContainEqual({ kind: 'sound', name: 'shieldBreak' })
  hit(g, e, vec(0, 2))
  expect(e.hp).toBeCloseTo(3000 - attack * 2.3)
})

it.each(['기둥', '벽'])('방패 돌진은 48틱 후 10m 선을 달리며 %s 충돌 시 내구도 −300과 그로기 120틱', (obstacle) => {
  const g = arena(), e = spawn(g, 'tower', obstacle === '벽' ? vec(0, 42) : vec())
  readyPattern(g, e, 0, vec(0, obstacle === '벽' ? 44 : 8))
  if (obstacle === '기둥') g.columns = [{ pos: vec(0, 2.8), hp: 500, radius: 0.94 }]
  steps(g, 47)
  expect([e.state, e.shieldHp]).toEqual(['wind', 800])
  while (!e.poise.groggy && e.pos.z < 44.9 && g.tick < 80) steps(g, 1)
  expect([e.poise.groggy, e.shieldHp]).toEqual([120, 500])
})

it('장애물 없는 돌진은 강 220과 40틱 틈, 내려찍기는 150°와 45틱 틈, 밀기와 찌르기는 24+30틱', () => {
  const charge = arena(), runner = spawn(charge, 'tower')
  readyPattern(charge, runner, 0, vec(1.25, 3))
  steps(charge, 81)
  expect([charge.player.hp, runner.state, runner.cool, runner.shieldHp]).toEqual([9780, 'rest', 40, 800])
  expect(distance(vec(), runner.pos)).toBeCloseTo(10)

  const g = arena(), e = spawn(g, 'tower')
  readyPattern(g, e, 1, vec(0, 5))
  steps(g, 39)
  expect(g.player.hp).toBe(10000)
  steps(g, 1)
  expect([g.player.hp, g.player.state]).toEqual([9850, 'flinch'])
  steps(g, 1)
  expect(e.cool).toBe(45)
  steps(g, 44)
  expect(e.state).toBe('rest')
  g.player.pos = vec(0, 2)
  steps(g, 1)
  expect([e.attackIndex, e.wind]).toEqual([2, 24])
  steps(g, 24)
  expect([g.player.hp, e.attackIndex, e.wind]).toEqual([9740, 3, 30])
  expect(g.player.pos.z).toBeCloseTo(3)
  steps(g, 30)
  expect([g.player.hp, g.player.state]).toEqual([9540, 'down'])
  steps(g, 1)
  expect(e.cool).toBe(50)

  const flank = arena(), guard = spawn(flank, 'tower')
  readyPattern(flank, guard, 1, vec(0, 4))
  flank.player.pos = vec(4, 0)
  steps(flank, 40)
  expect(flank.player.hp).toBe(10000)
})

it('박격포 설치 90틱, 파괴 시 당황 60틱과 재설치 180틱', () => {
  const g = arena(), e = spawn(g, 'gunner')
  g.player.pos = vec(0, 8)
  steps(g, 89)
  expect(g.counts().mortar).toBe(0)
  steps(g, 1)
  const mortar = g.enemies.find((actor) => actor.owner === e)!
  expect(mortar.hp).toBe(600)
  hit(g, mortar, vec(mortar.pos.x + 1, mortar.pos.z), 'slam', 7)
  expect(g.counts().mortar).toBe(0)
  expect(g.events).toContainEqual({ kind: 'sound', name: 'mortarBreak' })
  steps(g, 59)
  expect(g.minis.gunnerSetup(e)?.panic).toBe(true)
  steps(g, 1)
  expect(g.minis.gunnerSetup(e)).toEqual({ panic: false, progress: 0 })
  steps(g, 179)
  expect(g.counts().mortar).toBe(0)
  steps(g, 1)
  expect(g.counts().mortar).toBe(1)
  expect(g.enemies.find((actor) => actor.owner === e)?.id).not.toBe(mortar.id)
})

it('포격은 주인공 위치를 30틱마다 세 번 저장해 78틱 후 착탄하고 적을 400 피해와 함께 날린다', () => {
  const g = arena(), e = spawn(g, 'gunner')
  g.player.pos = vec(0, 9)
  steps(g, 91)
  const salvo = g.minis.salvos.get(e)!
  expect([e.wind, salvo.marks[0].pos, salvo.marks[0].landsAt]).toEqual([78, vec(0, 9), 169])
  const grunt = new Enemy(g.nextId++, 'grunt', vec(0, 10.1), 1000)
  grunt.stagger = 999
  g.enemies.push(grunt)
  steps(g, 29)
  expect(salvo.marks).toHaveLength(1)
  g.player.pos = vec(7, 9)
  steps(g, 30)
  g.player.pos = vec(14, 9)
  steps(g, 1)
  expect(salvo.marks.map((m) => [m.pos.x, m.landsAt])).toEqual([[0, 169], [7, 199], [14, 229]])
  g.player.pos = vec(0, 9)
  steps(g, 17)
  expect([g.player.hp, grunt.hp]).toEqual([10000, 1000])
  steps(g, 1)
  expect([g.player.hp, g.player.state, grunt.hp]).toEqual([9760, 'down', 600])
  expect(grunt.vy).toBeGreaterThan(0)
  steps(g, 1)
  expect(grunt.height).toBeGreaterThan(0)
  steps(g, 59)
  expect(g.minis.salvos.has(e)).toBe(false)
  steps(g, 149)
  expect(g.minis.salvos.has(e)).toBe(false)
  steps(g, 1)
  expect(g.minis.salvos.has(e)).toBe(true)
})

it('5m 경계에서 화약통은 30틱 신호, 강 200 폭발과 투척 후 30틱 정지를 낸다', () => {
  const g = arena(), e = spawn(g, 'gunner')
  g.player.pos = vec(0, 5)
  steps(g, 91)
  expect([e.state, e.attackIndex, e.wind]).toEqual(['wind', 1, 30])
  steps(g, 29)
  expect(g.minis.barrels).toHaveLength(0)
  steps(g, 1)
  expect(g.minis.barrels[0].left).toBeCloseTo(8 - 14 / 60)
  for (let i = 0; i < 30; i++) {
    steps(g, 1)
    expect(e.pos).toEqual(vec())
  }
  expect([g.player.hp, g.player.state, g.minis.barrels.length]).toEqual([9800, 'down', 0])
  const far = arena(), other = spawn(far, 'gunner')
  far.player.pos = vec(0, 5.01)
  steps(far, 91)
  expect(other.attackIndex).toBe(0)
})

it.each(['mace', 'houndmaster', 'tower', 'gunner'] as const)('%s 처치 점수·그로기 보너스·경험치·장비', (kind) => {
  const g = arena(), e = spawn(g, kind)
  e.hp = 1
  e.poise.groggy = 12
  const drops: number[] = []
  const drop = g.dropLoot.bind(g)
  g.dropLoot = (pos, chance) => {
    drops.push(chance)
    drop(pos, 1)
  }
  hit(g, e, vec(0, -1))
  expect([g.score.kills, g.score.technique, g.xpGained]).toEqual([505, 300, enemies[kind].stats.xp])
  expect(drops).toEqual([0.12])
  expect(g.groundLoot).toHaveLength(1)
})

it.each(['mace', 'command', 'tower', 'shell', 'barrel'] as const)('%s 판정과 구르기 무적이 겹치면 간파', (which) => {
  const g = arena()
  const kind = which === 'command' ? 'houndmaster' : which === 'shell' || which === 'barrel' ? 'gunner' : which
  const e = spawn(g, kind)
  const p = g.player
  p.pos = vec(0, 3)
  if (which === 'shell') {
    p.pos = vec(0, 9)
    steps(g, 168)
  } else if (which === 'barrel') {
    p.pos = vec(0, 5)
    steps(g, 138)
    p.yaw = Math.PI
  } else {
    if (which === 'command') {
      for (const dog of g.enemies.filter((d) => d.owner === e)) {
        dog.pos = vec(dog.pos.x, 2)
        dog.stagger = 100
      }
    }
    readyPattern(g, e, which === 'mace' ? 0 : 1, vec(0, 3))
    steps(g, e.wind - 1)
  }
  p.set('roll')
  p.age = tuning.player.invStart + 1
  steps(g, 1)
  expect(p.hp).toBe(10000)
  expect(p.insightUntil - p.tick).toBe(60)
})

it('막 후보는 각 두 종이고 성공한 소환만 연속 금지 기록에 남는다', () => {
  const g = new Game(16)
  expect(g.roster.acts.every((a) => new Set(a.minis).size === 2)).toBe(true)
  g.roster.acts[0].minis = ['mace', 'houndmaster']
  g.roster.acts[1].minis = ['mace', 'tower']
  g.director.recordMini('houndmaster')
  expect(g.director.chooseMini(1)).toBe('mace')
  expect(g.director.chooseMini(1)).toBe('mace')
  g.director.recordMini('mace')
  expect(g.director.chooseMini(1)).toBe('houndmaster')
  expect(g.director.chooseMini(2)).toBe('tower')
})

it.each(['mace', 'houndmaster', 'tower', 'gunner'] as const)('승천 10의 보스가 %s 동반 입장', (kind) => {
  const g = arena(10)
  g.roster.acts[0].minis = [kind, 'armored']
  g.director.recordMini('armored')
  g.spawnBoss()
  const escort = g.enemies.find((e) => e.kind === kind)!
  expect(g.enemies.filter((e) => e.definition?.role === 'mini')).toEqual([escort])
  expect(distance(escort.pos, g.boss!.pos)).toBeCloseTo(3)
  if (kind === 'houndmaster') expect(g.enemies.filter((e) => e.owner === escort)).toHaveLength(3)
})

it('가득 찬 요새의 기존 졸개를 유지하며 조련사와 사냥개를 보스 소환물로 취급한다', () => {
  const g = arena(10)
  g.roster.acts[0].minis = ['mace', 'houndmaster']
  g.director.recordMini('mace')
  g.spawn('grunt', tuning.director.cap)
  g.spawnBoss()
  expect(g.enemies).toHaveLength(tuning.director.cap + 4)
  expect(g.counts()).toMatchObject({ grunt: tuning.director.cap, houndmaster: 1, hound: 3 })
  expect(g.enemies.filter((e) => e.bossSummon)).toHaveLength(4)
})

it('박격포가 아직 설치 중이어도 감독은 140개체 상한에 그 자리를 포함한다', () => {
  const g = new Game(4)
  g.roster.acts[2].minis = ['gunner', 'armored']
  g.director.recordMini('armored')
  const counts = g.counts()
  counts.grunt = tuning.director.cap - 2
  counts.gunner = 1
  g.director.step(400 * 60 + 2, counts, false, 3, () => {
    throw new Error('예약한 박격포 자리에 적을 소환함')
  })
})

it('네 중간보스가 나오는 편성의 화면 없는 자동 전투 7200틱', () => {
  const g = new Game(120, undefined, 0, fortress, 5)
  g.god = true
  g.start()
  g.tick = 4500
  g.roster.acts[0].minis = ['mace', 'houndmaster']
  g.roster.acts[2].minis = ['tower', 'gunner']
  g.visible = () => false
  const seen = new Set()
  for (let i = 0; i < 7200; i++) {
    if (i === 0) {
      g.spawn('mace')
      g.spawn('houndmaster')
    }
    if (i === 2400) {
      g.act = 3
      g.spawn('tower')
      g.spawn('gunner')
    }
    g.step(bot(g))
    for (const e of g.enemies) {
      if (!Number.isFinite(e.pos.x + e.pos.z + e.hp)) throw new Error('적 상태에 유한하지 않은 값')
      if (e.definition?.role === 'mini') seen.add(e.kind)
    }
  }
  expect(seen).toEqual(new Set(['mace', 'houndmaster', 'tower', 'gunner']))
  expect([g.tick, g.phase]).toEqual([11700, 'play'])
}, 30000)
