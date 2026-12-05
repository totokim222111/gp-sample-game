import { expect, it } from 'vitest'
import { Game, bot } from '../src/core/game'
import { neutral } from '../src/core/input'
import { angleDelta, distance, facing, Random, vec, type Vec } from '../src/core/math'
import { type Swing } from '../src/combat/player'
import { Enemy } from '../src/entities/enemy'
import { enemies, type EnemyKind } from '../src/data/enemies'
import { tuning } from '../src/data/tuning'
import { formation, fortress } from '../src/data/stages'

function arena() {
  const g = new Game(44)
  g.director.step = () => {}
  g.columns = []
  g.objects.items = []
  g.start()
  return g
}
function actor(g: Game, kind: EnemyKind, pos = vec()) {
  const stats = enemies[kind].stats
  const e = new Enemy(g.nextId++, kind, pos, stats.hp, stats.radius)
  g.enemies.push(e)
  return e
}
function swing(g: Game, e: Enemy, attack: Swing['attack'], origin: Vec, crit = false) {
  g.player.rollCrit = () => crit
  g.player.pos = { ...origin }
  g.grid.build(g.enemies)
  const hp = e.hp
  g.strike({
    attack,
    id: g.nextId++,
    guaranteedCrit: crit,
    connected: false,
    hit: new Set(),
    origin,
    yaw: facing(origin, e.pos),
    area: { shape: 'circle', reach: 3, angle: 0, width: 0 },
  })
  return hp - e.hp
}
function steps(g: Game, ticks: number) {
  while (ticks-- > 0) g.step(neutral())
}

it.each(['light1', 'dashSmash', 'heavy1', 'heavy4'] as const)(
  '%s 정면 방패 감쇠와 경직 면제',
  (attack) => {
    const g = arena(),
      bare = arena()
    const guard = actor(g, 'shield'),
      target = actor(bare, 'shield')
    const hit = swing(g, guard, attack, vec(0, 1))
    const damage = swing(bare, target, attack, vec(1, 0))
    expect(hit).toBeCloseTo(damage * 0.2)
    expect(guard.stagger).toBe(0)
    expect(guard.vz).toBe(0)
    expect(g.events).toContainEqual({ kind: 'sound', name: 'shieldBlock' })
  },
)

it.each([
  ['heavy2', false],
  ['heavy3', false],
  ['fury', false],
  ['slam', false],
  ['toss', false],
  ['light1', true],
] as const)('%s 정면 방패 깨기, 120틱 동안 추가 피해', (attack, crit) => {
  const g = arena(),
    e = actor(g, 'shield')
  e.hp = e.maxHp = 10000
  swing(g, e, attack, vec(0, 1), crit)
  expect(e.guardUntil).toBe(120)
  expect(g.events).toContainEqual({ kind: 'sound', name: 'shieldBreak' })
  const compare = (at: number, multiplier: number) => {
    g.tick = at
    const bare = arena(),
      target = actor(bare, 'shield')
    bare.random.seed = g.random.seed
    expect(swing(g, e, 'light1', vec(0, 1))).toBeCloseTo(
      swing(bare, target, 'light1', vec(0, -1)) * multiplier,
    )
  }
  compare(119, 1.5)
  compare(120, 0.2)
})

it('옆과 뒤에서 방패가 깨지지 않고 피해가 그대로 들어간다', () => {
  for (const pos of [vec(-1, 0), vec(0, -1)]) {
    const g = arena(),
      e = actor(g, 'shield')
    expect(swing(g, e, 'light1', pos)).toBeGreaterThan(30)
    expect(e.guardUntil).toBe(0)
    expect(e.stagger).toBe(tuning.feel.lightStagger)
  }
})

it('돌진은 마지막 12틱 방향 고정, 기둥·벽·중간보스 충돌 시 90틱 기절', () => {
  const g = arena(),
    e = actor(g, 'charger')
  g.player.pos = vec(0, 10)
  steps(g, 1)
  expect([e.state, e.wind]).toEqual(['wind', 54])
  g.player.pos = vec(8, 6)
  steps(g, 41)
  const yaw = e.yaw
  expect(yaw).toBeCloseTo(facing(e.pos, g.player.pos))
  g.player.pos = vec(-8, 6)
  g.columns = [{ pos: vec(1.6, 1.2), radius: 0.9, hp: 600 }]
  steps(g, 13)
  expect(e.yaw).toBe(yaw)
  expect(e.state).toBe('active')
  steps(g, 10)
  expect(e.stagger).toBeGreaterThan(80)
  for (const blocker of ['wall', 'armored'] as const) {
    const a = arena(),
      runner = actor(a, 'charger', blocker === 'wall' ? vec(0, 44.55) : vec())
    if (blocker === 'armored') actor(a, blocker, vec(0, 1.1))
    a.grid.build(a.enemies)
    runner.set('active')
    runner.chargeLeft = 14
    a.stepEnemy(runner, true)
    expect(runner.stagger).toBe(90)
  }
})

it('돌격 중 잡몹은 옆으로 밀려나고 주인공에게 중 110이 적용된다', () => {
  const g = arena(),
    e = actor(g, 'charger')
  const other = actor(g, 'grunt', vec(0.4, 0.4))
  g.player.pos = vec(0, 1)
  other.cool = 999
  e.set('active')
  e.chargeLeft = 14
  steps(g, 60)
  expect(other.pos.x).toBeGreaterThan(0.4)
  expect(e.pos.z).toBeCloseTo(14)
  expect(g.player.hp).toBe(890)
  expect(e.cool).toBe(240)
})

it('화약병은 72틱 점화 뒤 폭발해 주인공·적에게 각각 260·400', () => {
  const g = arena(),
    e = actor(g, 'powder', vec(0, 1))
  const other = actor(g, 'berserker', vec(2, 1))
  other.stagger = 200
  steps(g, 72)
  expect(e.hp).toBe(150)
  steps(g, 1)
  expect(e.hp).toBe(0)
  expect(other.hp).toBe(250)
  expect(g.player.hp).toBe(740)
  expect(g.enemyCombat.fuses).toHaveLength(0)
  expect(g.events.find((ev) => ev.kind === 'blast')).toMatchObject({ pos: e.pos, radius: 3.5 })
})

it('화약병은 사망 120틱 뒤 실제 착지 위치에서 폭발한다', () => {
  const g = arena(),
    e = actor(g, 'powder', vec(0, 1))
  const home = { ...e.pos }
  swing(g, e, 'heavy2', vec(0, -1))
  expect(g.enemyCombat.fuses).toHaveLength(1)
  steps(g, 119)
  expect(g.events.some((ev) => ev.kind === 'blast')).toBe(false)
  expect(distance(home, e.pos)).toBeGreaterThan(3)
  expect(e.height).toBe(0)
  const landed = { ...e.pos }
  steps(g, 1)
  expect(g.events.find((ev) => ev.kind === 'blast')).toMatchObject({
    pos: { x: landed.x, z: expect.closeTo(landed.z, 8) },
  })
  expect(g.enemyCombat.fuses).toHaveLength(0)
})

it('불 장판은 적·플레이어에게 지속 피해를 주고 화약병과 시체를 즉시 폭발시킨다', () => {
  const g = arena()
  g.player.pos = vec(0, 2.9)
  const fire = enemies.oil.attacks[0].zone!
  g.enemyCombat.addZone(fire, vec())
  const target = actor(g, 'armored', vec(2.9, 0))
  target.stagger = 100
  steps(g, 60)
  expect(target.hp).toBeCloseTo(2560)
  expect(g.player.hp).toBeCloseTo(940)
  const first = actor(g, 'powder')
  const corpse = actor(g, 'powder', vec(0, 1))
  swing(g, corpse, 'heavy2', vec(0, 3.5))
  // The explosion must not count a dead powder twice when both overlap the same pool.
  steps(g, 1)
  expect(first.hp).toBe(0)
  expect(g.kills).toBe(2)
  expect(g.events.filter((ev) => ev.kind === 'blast')).toHaveLength(2)
  expect(g.enemyCombat.fuses).toHaveLength(0)
})

it('그물 반경·기간, 절반 이동·대시 금지·구르기 탈출', () => {
  const g = arena(),
    zone = enemies.net.attacks[0].zone!
  const netted = arena(),
    free = arena()
  netted.enemyCombat.addZone(zone, vec())
  netted.player.set('dashSmash')
  free.player.set('dashSmash')
  steps(netted, 10)
  steps(free, 10)
  expect(netted.player.pos.z).toBeCloseTo(free.player.pos.z * 0.5)
  expect(free.player.pos.z).toBeGreaterThan(1)
  g.enemyCombat.addZone(zone, vec())
  g.step({ ...neutral(), move: vec(0, 1), dash: true })
  expect(g.player.state).toBe('walk')
  expect(g.player.pos.z).toBeCloseTo(tuning.player.speed / 120)
  g.step({ ...neutral(), move: vec(0, 1), pressed: ['roll'] })
  expect(g.player.state).toBe('roll')
  for (let i = 0; i < 40; i++) g.step({ ...neutral(), move: vec(0, 1) })
  expect(g.player.netted).toBe(false)
  expect(g.player.pos.z).toBeGreaterThan(zone.radius)
  steps(g, 180 - g.tick)
  expect(g.enemyCombat.zones).toHaveLength(0)
})

it.each(['net', 'oil'] as const)('%s 목표 원은 발사 전에 고정되고 정확한 틱에 착탄한다', (kind) => {
  const g = arena(),
    e = actor(g, kind, vec(0, 9))
  steps(g, 1)
  expect(e.target).toEqual(vec())
  g.player.pos = vec(5, 0)
  steps(g, e.wind - 1)
  expect(g.enemyCombat.zones).toHaveLength(0)
  steps(g, 1)
  expect(g.enemyCombat.zones[0].pos).toEqual(vec())
  expect(g.enemyCombat.zones[0].until - g.tick).toBe(kind === 'net' ? 180 : 360)
})

it('북 오라는 30%이고 겹치지 않으며 피격 60틱 정지, 사망 시 30틱 주변 경직', () => {
  const g = arena(),
    d1 = actor(g, 'drummer', vec(0, 4)),
    d2 = actor(g, 'drummer', vec(0, -4))
  const ally = actor(g, 'grunt', vec(3, 0))
  const far = actor(g, 'grunt', vec(30, 0))
  g.grid.build(g.enemies)
  g.enemyCombat.prepare()
  expect(ally.auraBoost).toBeCloseTo(0.3)
  expect(far.auraBoost).toBe(0)
  const start = { ...ally.pos }
  const elapsed = Array.from({ length: 10 }, () => ally.actionTicks()).reduce((a, b) => a + b, 0)
  expect(elapsed).toBe(13)
  g.walkEnemy(ally, 0, 3.4)
  expect(distance(start, ally.pos)).toBeCloseTo((3.4 * 1.3) / 60)
  swing(g, d1, 'light1', vec(0, 5))
  swing(g, d2, 'light1', vec(0, -5))
  expect(d1.auraUntil).toBe(60)
  d1.stagger = d2.stagger = d1.stop = d2.stop = 0
  for (const [tick, buff] of [
    [59, 0],
    [60, 0.3],
  ]) {
    g.tick = tick
    g.enemyCombat.prepare()
    expect(ally.auraBoost).toBeCloseTo(buff)
  }
  g.kill(d1)
  expect(ally.stagger).toBe(30)
  expect(far.stagger).toBe(0)
})

it('광전사는 평타와 선풍에 움찔하지 않고, 강타에는 움찔하되 뜨지 않는다', () => {
  for (const [attack, crit, flinch] of [
    ['light1', false, false],
    ['heavy4', false, false],
    ['heavy2', false, true],
    ['heavy4', true, true],
    ['fury', false, true],
  ] as const) {
    const g = arena(),
      e = actor(g, 'berserker')
    swing(g, e, attack, vec(0, 1), crit)
    expect(e.stagger > 0).toBe(flinch)
    expect(e.vy).toBe(0)
    expect(e.vz).toBeLessThan(0)
  }
  const g = arena(),
    e = actor(g, 'berserker', vec(0, 8))
  e.hp = 259
  steps(g, 1)
  expect(e.enrage).toBe(true)
  expect(e.pos.z).toBeCloseTo(8 - 5 / 60)
  g.player.pos = vec(0, 6)
  steps(g, 1)
  expect(e.wind).toBe(18)
  steps(g, 18)
  expect(g.player.hp).toBe(900)
  steps(g, 6)
  expect(e.wind).toBe(14)
  steps(g, 14)
  expect(g.player.hp).toBe(800)
})

it('장창 대열은 간격 유지·초당 60도 회전·시차 공격·2명 해체', () => {
  const g = arena()
  expect(g.spawn('pike', 1, true, undefined, 3)).toBe(true)
  const [a, b, c] = g.enemies
  const group = g.enemyCombat.formationOf(a)!
  expect(distance(a.pos, b.pos)).toBeCloseTo(1.5)
  expect(distance(b.pos, c.pos)).toBeCloseTo(1.5)
  const yaw = group.yaw
  g.player.pos = vec(-group.center.x, 40)
  steps(g, 1)
  expect(Math.abs(angleDelta(group.yaw, yaw))).toBeLessThanOrEqual(Math.PI / 180 + 1e-7)
  g.player.pos = {
    x: group.center.x + Math.sin(group.yaw) * 3.5,
    z: group.center.z + Math.cos(group.yaw) * 3.5,
  }
  const started: number[] = []
  for (let i = 0; i < 80; i++) {
    const before = g.enemies.filter((e) => e.state === 'chase')
    steps(g, 1)
    for (const e of before) if (e.state === 'wind') started.push(g.tick)
  }
  expect(started).toHaveLength(3)
  expect(started[1] - started[0]).toBeGreaterThanOrEqual(12)
  expect(started[2] - started[1]).toBeGreaterThanOrEqual(12)
  g.kill(a)
  steps(g, 1)
  expect(b.formation).toBeUndefined()
  expect(c.formation).toBeUndefined()
})

it('장창병은 측면·후면 피격 피해 +30%', () => {
  for (const flank of [vec(1, 0), vec(0, -1)]) {
    const g = arena(),
      base = arena()
    const front = swing(base, actor(base, 'pike'), 'light1', vec(0, 1))
    expect(swing(g, actor(g, 'pike'), 'light1', flank)).toBeCloseTo(front * 1.3)
  }
})

it('동시에 불 장판 4개와 북잡이 2체만 허용한다', () => {
  const g = arena()
  for (let i = 0; i < 4; i++)
    expect(g.enemyCombat.addZone(enemies.oil.attacks[0].zone!, vec(i, 0))).toBe(true)
  expect(g.enemyCombat.addZone(enemies.oil.attacks[0].zone!, vec())).toBe(false)
  expect(g.spawn('drummer', 4)).toBe(true)
  expect(g.counts().drummer).toBe(2)
  expect(g.spawn('drummer', 1)).toBe(false)
  g.kill(g.enemies[0])
  expect(g.spawn('drummer', 1)).toBe(true)
  expect(g.counts().drummer).toBe(2)
})

it('여섯 파상 공세는 요구 종을 모두 편성했을 때만 등장하며 지정된 수와 배치를 쓴다', () => {
  const full = formation(fortress, new Random(9)).acts[3]
  expect(full.assaults.map((w) => w.name)).toEqual([
    '포위',
    '창벽 전진',
    '궁수 진형',
    '돌격대',
    '폭파조',
    '북소리 진군',
  ])
  for (const wave of fortress.assaults) {
    for (const req of wave.groups) {
      const stage = { ...fortress, normals: fortress.normals.filter((k) => k !== req.kind) }
      expect(formation(stage, new Random(5)).acts[3].assaults).not.toContain(wave)
    }
    const g = new Game(44, undefined, 0, { ...fortress, assaults: [wave] })
    let spawned = 0
    const types: Record<string, number> = {}
    const angles = new Set<number>()
    g.director.credit = -1000
    for (let t = 3600; t < 4500; t++) {
      g.director.step(t, g.counts(), false, 4, (kind, _room, placement) => {
        expect(placement?.deployment).toBe(wave.deployment)
        angles.add(placement!.angle)
        types[kind] = (types[kind] ?? 0) + 1
        spawned++
        return kind === 'pike' ? 3 : 1
      })
    }
    expect(spawned).toBe(wave.groups.reduce((n, g) => n + g.count, 0))
    expect(angles.size).toBe(1)
    for (const group of wave.groups) expect(types[group.kind]).toBe(group.count)
  }
})

it('연장전 전체 일반몹 편성에서 무적 자동 조작 7200틱', () => {
  const g = new Game(29)
  g.god = true
  g.start()
  g.act = 4
  g.clearedAt = 0
  const types = g.roster.acts[3].normals
  expect(types).toHaveLength(10)
  for (const type of types) g.spawn(type, 1)
  const seen = new Set<EnemyKind>(types.filter((k) => g.counts()[k] > 0))
  while (g.tick < 7200) {
    g.step(bot(g))
    expect(Number.isFinite(g.player.pos.x)).toBe(true)
    for (const k of types) if (g.enemies.some((e) => e.kind === k)) seen.add(k)
  }
  expect(g.phase).toBe('play')
  expect(seen.size).toBe(10)
  expect(g.kills).toBeGreaterThan(0)
})

it('방패병은 원거리 아군 앞을 지키고 방패 공격으로 50 피해와 1m 밀치기', () => {
  const g = arena()
  const guard = actor(g, 'shield', vec(4, 11))
  const thrower = actor(g, 'thrower', vec(0, 12))
  thrower.stagger = 200
  steps(g, 110)
  const protectedSpot = vec(0, 9.8)
  expect(distance(guard.pos, protectedSpot)).toBeLessThan(1)
  g.player.pos = { x: guard.pos.x, z: guard.pos.z - 1.5 }
  const z = g.player.pos.z
  steps(g, 31)
  expect(g.player.hp).toBe(950)
  expect(g.player.pos.z).toBeCloseTo(z - 1)
})

it('궁수 공세는 방패병 4명과 뒤따르는 투척병 5명을 묶어서 내보낸다', () => {
  const wave = fortress.assaults.find((w) => w.deployment === 'screen')!
  const g = new Game(7, undefined, 0, { ...fortress, assaults: [wave] })
  g.act = 4
  g.director.credit = -1000
  const batches = new Map<number, Enemy[]>()
  for (let t = 3600; t < 4500; t++) {
    g.tick = t
    g.director.step(t, g.counts(), false, g.act, (k, room, placement) => {
      const before = g.enemies.length
      g.spawn(k, 1, false, placement, room)
      const batch = batches.get(t) ?? []
      batch.push(...g.enemies.slice(before))
      batches.set(t, batch)
      return g.enemies.length - before
    })
  }
  expect(batches.size).toBe(4)
  expect(g.counts()).toMatchObject({ shield: 4, thrower: 5 })
  expect([...batches.values()].map((batch) => batch.length)).toEqual([3, 3, 2, 1])
  for (const [shield, ...throwers] of batches.values()) {
    expect(shield.kind).toBe('shield')
    expect(throwers.every((e) => e.kind === 'thrower')).toBe(true)
    expect(
      throwers.every((e) => distance(e.pos, g.player.pos) > distance(shield.pos, g.player.pos)),
    ).toBe(true)
  }
})
