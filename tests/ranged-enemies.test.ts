import { expect, it } from 'vitest'
import { Game, bot } from '../src/core/game'
import { neutral } from '../src/core/input'
import { distance, offset, vec } from '../src/core/math'
import { Enemy } from '../src/entities/enemy'
import { enemies } from '../src/data/enemies'
import { fortress } from '../src/data/stages'
import { tuning } from '../src/data/tuning'

const kinds = ['thrower', 'net', 'oil'] as const
const aimRange = { thrower: 13, net: 10, oil: 11 }

function arena(ascension = 0) {
  const g = new Game(44, undefined, 0, fortress, ascension)
  g.director.step = () => {}
  g.columns = []
  g.objects.items = []
  g.start()
  return g
}

function add(g: Game, kind: (typeof kinds)[number], pos = vec(0, aimRange[kind])) {
  const e = new Enemy(g.nextId++, kind, pos, 2000)
  g.enemies.push(e)
  return e
}

function steps(g: Game, ticks: number) {
  for (let i = 0; i < ticks; i++) g.step(neutral())
}

function rangedCount(g: Game) {
  const counts = g.counts()
  return kinds.reduce((sum, kind) => sum + counts[kind], 0)
}

function hit(g: Game, e: Enemy, attack: 'light1' | 'heavy1' = 'light1') {
  g.random.next = () => 0.5
  g.player.rollCrit = () => false
  g.grid.build(g.enemies)
  const hp = e.hp
  g.strike({
    attack, power: 1, id: g.nextId++, hit: new Set(), connected: false,
    yaw: 0, origin: { ...e.pos }, area: { shape: 'circle', reach: 1, width: 0, angle: 0 },
  })
  return hp - e.hp
}

it.each([
  [1, 0, 3], [2, 0, 5], [3, 0, 6], [4, 0, 6],
  [1, 4, 3], [1, 5, 4], [2, 9, 6], [3, 10, 8], [4, 20, 8],
])('%d막 승천 %d의 합산 상한은 %d, 초과 스폰은 근접몹으로 대체', (act, ascension, cap) => {
  const g = new Game(44, undefined, 0, fortress, ascension)
  const roster = g.roster.acts[act - 1]
  roster.normals = [...kinds]
  roster.minis = []
  g.start()
  g.act = act
  g.director.credit = cap + 2
  steps(g, 1)
  expect(rangedCount(g)).toBe(cap)
  expect(g.counts().grunt).toBe(2)

  roster.normals.push('shield')
  g.spawn('oil', 2)
  expect(rangedCount(g)).toBe(cap)
  expect(g.counts().shield).toBe(2)
  g.enemies.find((e) => e.usesRangedRules)!.hp = 0
  g.spawn('net')
  expect(rangedCount(g)).toBe(cap)
  expect(g.counts().shield).toBe(2)
})

it.each([
  ['screen', 'thrower', 9, 1], ['column', 'oil', 8, 0],
] as const)('파상 공세 %s에서 원거리 초과분을 같은 자리에 방패병으로 배치', (deployment, kind, waveSize, free) => {
  const assault = fortress.assaults.find((w) => w.deployment === deployment && w.groups.some((group) => group.kind === kind))!
  const g = new Game(44, undefined, 0, { ...fortress, assaults: [assault] }, 10)
  g.start()
  g.god = true
  g.act = 3
  g.roster.acts[2].assaults = [assault]
  g.roster.acts[2].normals.push('shield')
  g.director.credit = -1000
  for (let i = 0; i < 8 - free; i++) add(g, 'net', vec(0, -14)).stagger = 1000
  const before = g.enemies.length
  for (let t = 3000; t < 3900; t++) {
    g.director.step(t, g.counts(), false, g.act, (spawnKind, room, placement) => {
      const count = g.enemies.length
      g.spawn(spawnKind, 1, false, placement, room)
      return g.enemies.length - count
    })
  }
  const spawned = g.enemies.slice(before)
  expect(spawned).toHaveLength(waveSize)
  expect(spawned.filter((e) => e.kind === kind)).toHaveLength(free)
  expect(spawned.filter((e) => e.kind === 'shield')).toHaveLength(deployment === 'screen' ? 8 : 2)
  expect(rangedCount(g)).toBe(8)
})

it.each([[0, 2], [9, 2], [10, 3]])('승천 %d의 원거리 순서표는 %d자리이고 포격 기술자는 별도', (ascension, slots) => {
  const g = arena(ascension)
  g.god = true
  g.spawn('gunner')
  const gunner = g.enemies[0]
  g.minis.escort(gunner, vec(9, 0))
  steps(g, 90)
  for (let i = 0; i < 4; i++) {
    const kind = kinds[i % kinds.length]
    add(g, kind, offset(vec(), Math.PI / 4 * i, aimRange[kind]))
  }
  steps(g, 1)
  expect(g.minis.salvos.has(gunner)).toBe(true)
  expect(g.enemies.filter((e) => e.aimingRanged)).toHaveLength(slots)
  const waiting = g.enemies.find((e) => e.definition?.ranged && !e.aimingRanged)!
  const inSlot = g.enemies.find((e) => e.aimingRanged)!
  hit(g, inSlot)
  steps(g, 1)
  expect(waiting.state).toBe('wind')
  expect(g.enemies.filter((e) => e.aimingRanged)).toHaveLength(slots)
})

it.each(kinds)('%s는 조준·투척 및 투척 후 30틱 동안 정지하고 종류별 쉬는 시간을 지킨다', (kind) => {
  const g = arena()
  g.god = true
  const e = add(g, kind)
  const attack = enemies[kind].attacks[0]
  const begin = { ...e.pos }
  steps(g, 1)
  expect(e.state).toBe('wind')
  for (let i = 0; i < attack.wind; i++) {
    steps(g, 1)
    expect(e.pos).toEqual(begin)
  }
  expect(e.state).toBe('active')
  expect(g.shots.length + g.enemyCombat.zones.length).toBe(1)
  g.player.pos.z = -10
  for (let i = 0; i < 30; i++) {
    steps(g, 1)
    expect(e.pos).toEqual(begin)
  }
  steps(g, 1)
  expect(e.pos.z).toBeLessThan(begin.z)
  g.player.pos = vec()
  e.pos = begin
  steps(g, attack.cool - 32)
  expect(e.state).toBe('chase')
  steps(g, 1)
  expect(e.state).toBe('wind')
})

it.each(kinds)('%s의 조준은 첫 피격에 취소되고 예정된 투척이 나가지 않는다', (kind) => {
  const g = arena()
  const e = add(g, kind)
  steps(g, enemies[kind].attacks[0].wind)
  expect(e.state).toBe('wind')
  expect(hit(g, e)).toBeGreaterThan(0)
  expect(e.state).toBe('chase')
  expect(e.target).toBeUndefined()
  steps(g, 1)
  expect(g.shots.length + g.enemyCombat.zones.length).toBe(0)
})

it('후퇴는 승천 20에서도 초속 2m, 5m 이후 3초 동안 멈춘다', () => {
  const g = arena(20), e = add(g, 'thrower', vec(0, 6))
  steps(g, 60)
  expect(e.pos.z).toBeCloseTo(8, 9)
  steps(g, 90)
  expect(e.pos.z).toBeCloseTo(11, 9)
  steps(g, 179)
  expect(e.pos.z).toBeCloseTo(11, 9)
  steps(g, 1)
  expect(e.pos.z).toBeCloseTo(11 + 2 / 60, 9)
})

it('벽과 기둥이 바로 뒤에 있으면 후퇴가 멈춘다', () => {
  const wall = arena(), atWall = add(wall, 'thrower', vec(0, 44.45))
  wall.player.pos = vec(0, 38)
  steps(wall, 20)
  expect(atWall.pos.z).toBeCloseTo(44.5, 9)
  const pillar = arena(), atPillar = add(pillar, 'thrower', vec(0, 6))
  pillar.columns = [{ pos: vec(0, 7.4), radius: 0.94, hp: 100 }]
  steps(pillar, 20)
  expect(distance(atPillar.pos, pillar.columns[0].pos)).toBeCloseTo(atPillar.radius + 0.94, 9)
  expect(atWall.retreatCooldown).toBeGreaterThan(0)
  expect(atPillar.retreatCooldown).toBeGreaterThan(0)
})

it('4m 안에서 원거리 공격을 취소하고 받는 피해가 20% 증가한다', () => {
  const g = arena(), e = add(g, 'thrower')
  steps(g, 1)
  expect(e.state).toBe('wind')
  g.player.pos = vec(0, 9)
  steps(g, 1)
  expect([e.state, e.cowering, e.pos.z]).toEqual(['chase', true, 13])
  const close = hit(g, e)
  g.player.pos.z = 8.999
  expect(close).toBeCloseTo(hit(g, e) * 1.2, 9)
})

it('움츠린 적은 1.5m에서 30틱 예고 뒤 약 30의 앞쪽 공격만 쓴다', () => {
  const g = arena(), e = add(g, 'net', vec(0, 1.501))
  steps(g, 1)
  expect([e.state, e.cowering]).toEqual(['chase', true])
  g.player.pos = vec(0, 0.001)
  steps(g, 1)
  expect([e.state, e.wind, e.attack?.grade, e.attack?.area.reach]).toEqual(['wind', 30, 'weak', 1.5])
  steps(g, 29)
  expect(g.player.hp).toBe(g.player.maxHp)
  steps(g, 1)
  expect(g.player.hp).toBe(g.player.maxHp - 30)
  expect(g.enemyCombat.zones).toHaveLength(0)
})

it('카메라 시야를 벗어난 일반몹과 포격 기술자는 조준을 시작하지 않는다', () => {
  const g = arena(), e = add(g, 'thrower')
  g.spawn('gunner')
  g.minis.escort(g.enemies[1], vec(9, 0))
  g.rangedVisible = () => false
  steps(g, 100)
  expect(e.state).toBe('chase')
  expect(g.minis.salvos.size).toBe(0)
  g.rangedVisible = () => true
  steps(g, 1)
  expect(e.state).toBe('wind')
  expect(g.minis.salvos.size).toBe(1)
  hit(g, g.enemies[1], 'heavy1')
  steps(g, 60)
  expect(g.minis.salvos.get(g.enemies[1])?.fired).toBe(1)

  const previous = tuning.ranged.checkVisibility
  tuning.ranged.checkVisibility = false
  try {
    const headless = arena()
    headless.rangedVisible = () => false
    const actor = add(headless, 'thrower')
    steps(headless, 1)
    expect(actor.state).toBe('wind')
  } finally {
    tuning.ranged.checkVisibility = previous
  }
})

it('3막·승천 10의 화면 없는 전투 7200틱 동안 원거리 8마리와 조준 3마리를 넘지 않는다', () => {
  const g = new Game(44, undefined, 0, fortress, 10)
  g.act = 3
  g.god = true
  g.start()
  for (let i = 0; i < 8; i++) {
    const kind = kinds[i % kinds.length]
    add(g, kind, offset(vec(), Math.PI / 4 * i, aimRange[kind]))
  }
  let maxRanged = 0, maxAiming = 0
  for (let i = 0; i < 7200; i++) {
    g.step(bot(g))
    maxRanged = Math.max(maxRanged, rangedCount(g))
    maxAiming = Math.max(maxAiming, g.enemies.filter((e) => e.hp > 0 && e.aimingRanged).length)
  }
  expect([g.tick, g.phase, maxRanged, maxAiming]).toEqual([7200, 'play', 8, 3])
}, 20000)
