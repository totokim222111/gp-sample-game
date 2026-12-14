import { expect, it } from 'vitest'
import { Game, bot } from '../src/core/game'
import { distance, Random, vec, type Vec } from '../src/core/math'
import { neutral } from '../src/core/input'
import type { Swing } from '../src/combat/player'
import { Boss, circle } from '../src/entities/boss/boss'
import { Breaker } from '../src/entities/boss/breaker'
import { Stalker } from '../src/entities/boss/stalker'
import { Behemoth } from '../src/entities/boss/behemoth'
import { fortress } from '../src/data/stages'
import { boss, stalker, behemoth } from '../src/data/bosses'
import { emptyEquipped, emptyStats, generateEquipment } from '../src/progression/equipment'
import { createProfile, snapshotBuild } from '../src/progression/profile'

function arena<T extends Boss>(Actor: new (id: number, pos: Vec, factor: number) => T, asc = 0) {
  const g = new Game(44, { stats: emptyStats(), equipped: emptyEquipped(), skills: ['insight'] }, 0, fortress, asc)
  const b = new Actor(300, vec(), 1)
  g.columns = []
  g.player.pos = vec(0, 2)
  g.player.hp = 10000
  g.bosses.push(b)
  b.intro = 0
  function step(n = 1) {
    for (let i = 0; i < n; i++) {
      g.tick++
      g.player.tick++
      b.step(g)
    }
  }
  return { g, b, p: g.player, step }
}

function swing(pos: Vec, attack: Swing['attack'] = 'heavy4'): Swing {
  return { id: 1, attack, origin: pos, yaw: Math.PI, area: circle(4), connected: false, hit: new Set() }
}

it.each([0, 10, 20])('승천 %i의 고정소수 예고·판정·후딜·숨 고르기와 장판', (n) => {
  const r = 1 + .02 * n
  const ticks = (base: number) => Math.ceil(base * 1000 / Math.round(r * 1000))
  for (const [Actor, mode, pattern] of [
    [Breaker, 'sweep', boss.sweep], [Stalker, 'pass', stalker.pass], [Behemoth, 'bellow', behemoth.bellow],
  ] as const) {
    const { g, b, p, step } = arena<Boss>(Actor, n)
    p.pos = vec(0, 22)
    b.mode = mode
    b.tell(g)
    expect(b.tempo).toBe(r)
    step(ticks(pattern.wind) - 1)
    expect(b.state).toBe('wind')
    expect(b.age / b.wind).toBeCloseTo((ticks(pattern.wind) - 1) * r / pattern.wind)
    step()
    expect(b.state).toBe('active')
    if (mode === 'bellow') {
      const mark = b.marks[0]
      expect(mark.due - mark.start).toBe(ticks(60))
      expect(b.markProgress(mark, g.tick + 10)).toBeCloseTo(10 * r / 60)
    }
    step(ticks(pattern.active) - 1)
    expect(b.state).toBe('active')
    step()
    expect([b.state, b.rest, b.breath]).toEqual(['rest', pattern.rest, 0])
    step(ticks(pattern.rest) - 1)
    expect(b.breath).toBe(0)
    step()
    expect(b.breath).toBeGreaterThanOrEqual(30)
    expect(b.breath).toBeLessThanOrEqual(60)
    const pos = { ...b.pos }
    const yaw = b.yaw
    p.pos = vec(22, -22)
    step(ticks(b.breath) - 1)
    expect(b.breath).toBeGreaterThan(0)
    expect(b.yaw).not.toBe(yaw)
    expect(b.pos).toEqual(pos)
    step()
    expect(b.breath).toBe(0)
  }
})

it.each([0, 10, 20])('승천 %i의 돌진·스쳐 베기 재사용 대기와 걷기', (n) => {
  for (const [Actor, mode, cfg, cooldown, range] of [
    [Breaker, 'charge', boss, 600, 9], [Stalker, 'pass', stalker, 540, 8], [Behemoth, 'rush', behemoth, 480, 12],
  ] as const) {
    const { g, b, p, step } = arena<Boss>(Actor, n)
    p.pos = vec(0, range)
    b.mode = mode
    b.tell(g)
    const original = { ...b.pos }
    g.tick = b.ticks(cooldown) - 2
    b.set('chase')
    if (mode === 'pass' && n >= 5) {
      // The dagger fan is still eligible while the movement skill cools down.
      step()
      expect(b.mode).toBe('knives')
      b.set('chase')
    } else {
      step()
      expect(b.state).toBe('chase')
      expect(distance(b.pos, original)).toBeCloseTo(cfg.speed * b.tempo / 60)
    }
    g.random.next = () => 0
    step()
    expect([b.state, b.mode]).toEqual(['wind', mode])
  }
})

it('도약은 9m를 넘겨야 하며 10초 대기 중에는 접근한다', () => {
  const { g, b, p, step } = arena(Stalker)
  b.mode = 'pass'
  b.tell(g)
  b.set('chase')
  p.pos = vec(0, 9)
  step()
  expect(b.state).toBe('chase')
  p.pos = vec(0, b.pos.z + 9.01)
  step()
  expect([b.state, b.mode]).toEqual(['wind', 'leap'])
  const leapAt = g.tick
  b.mode = 'pass'
  g.tick = leapAt + 510
  b.tell(g)
  g.tick = leapAt + 598
  b.set('chase')
  step()
  expect(b.state).toBe('chase')
  p.pos.z = b.pos.z + 10
  step()
  expect([b.state, b.mode]).toEqual(['wind', 'leap'])
})

it.each([
  ['cuts', false, [36, 24, 24], [150, 150, 150], 60],
  ['feint', false, [36, 24, 56], [150, 150, 220], 64],
  ['cuts', true, [36, 24, 24, 24, 24], [150, 150, 150, 150, 150], 60],
] as const)('추적자 %s 2국면 %s의 베기 박자·피해·틈', (mode, second, winds, damages, rest) => {
  const { g, b, p, step } = arena(Stalker)
  b.second = second
  b.mode = mode
  b.tell(g)
  for (const [i, wind] of winds.entries()) {
    const hp = p.hp
    expect([b.wind, b.active, b.area().angle, b.area().reach]).toEqual([wind, 1, 120, 3.5])
    step(wind - 1)
    expect(p.hp).toBe(hp)
    step()
    expect(hp - p.hp).toBe(damages[i])
    expect(p.state).toBe(damages[i] === 220 ? 'down' : 'flinch')
    step()
  }
  expect([b.state, b.rest]).toEqual(['rest', rest])
  step(rest - 1)
  expect(b.state).toBe('rest')
  step()
  expect(b.breath).toBeGreaterThanOrEqual(30)
  expect(b.age).toBe(0)
})

it('관통은 14m를 지나 등을 보이며 2국면은 같은 지점을 직교해 가른다', () => {
  for (const second of [false, true]) {
    const { g, b, p, step } = arena(Stalker)
    b.second = second
    b.mode = 'pass'
    p.pos = vec(0, 7)
    b.tell(g)
    step(43)
    expect(b.pos).toEqual(vec())
    step(12)
    expect(b.pos).toEqual(vec(0, 14))
    expect(b.blocksPlayer).toBe(false)
    expect(10000 - p.hp).toBe(240)
    step()
    if (second) {
      expect(b.state).toBe('wind')
      expect(b.attackYaw).toBeCloseTo(Math.PI / 2)
      expect(b.attackOrigin.x).toBeCloseTo(-7)
      step(56)
      expect(b.pos.x).toBeCloseTo(7)
      expect(b.pos.z).toBeCloseTo(7)
    }
    expect([b.state, b.rest]).toEqual(['rest', 70])
  }
})

it('도약은 예고한 위치에 착지하고 단검 5개에 승천 템포를 적용한다', () => {
  const { g, b, p, step } = arena(Stalker, 5)
  p.pos = vec(0, 11)
  b.mode = 'leap'
  b.tell(g)
  step(42)
  expect(b.elevation).toBeCloseTo(3.5, 1)
  step(b.ticks(b.wind) - 43)
  expect(p.hp).toBe(10000)
  step(2)
  expect([b.rest, p.hp, p.state]).toEqual([70, 9720, 'down'])
  b.mode = 'knives'
  b.tell(g)
  step(b.ticks(b.wind) - 1)
  expect(g.shots).toHaveLength(0)
  step(2)
  expect(b.rest).toBe(50)
  expect(g.shots).toHaveLength(5)
  expect(new Set(g.shots.map(s => s.yaw)).size).toBe(5)
  expect(g.shots.every(s => s.speed === 22 && s.damage === 90 && s.grade === 'medium')).toBe(true)
})

it('베기 두 시작의 빈도와 연속 제한, 거리와 승천 5 단검 조건', () => {
  for (const asc of [4, 5]) {
    const { b, p, step } = arena(Stalker, asc)
    const choices: string[] = []
    for (let i = 0; i < 900; i++) {
      b.set('chase')
      step()
      choices.push(b.mode)
      if (i >= 2) expect(new Set(choices.slice(-3)).size).toBeGreaterThan(1)
    }
    const count = (s: string) => choices.filter(x => x === s).length
    expect(count('cuts') / count('feint')).toBeGreaterThan(0.85)
    expect(count('cuts') / count('feint')).toBeLessThan(1.18)
    p.pos = vec(0, 20)
    b.set('chase')
    step()
    expect(b.state).toBe('chase')
    expect(distance(b.pos, vec())).toBeCloseTo(3.8 * b.tempo / 60)
    p.pos.z = 10
    for (let i = 0; i < 30; i++) {
      b.set('chase')
      step()
      if (b.state === 'wind') {
        expect(['pass', 'leap', 'knives']).toContain(b.mode)
        if (b.mode === 'knives') expect(asc).toBe(5)
      }
    }
  }
})

it('받아넘기기는 정면에서 실제로 맞은 뒤 연속 90틱이 필요하며 끊으면 50틱 빈다', () => {
  for (const interrupted of ['rear', 'release', 'range', 'light', 'none']) {
    const { g, b, p, step } = arena(Stalker)
    b.set('rest')
    b.rest = 1000
    p.set('heavy4')
    p.yaw = Math.PI
    const s = swing(p.pos, interrupted === 'light' ? 'light1' : 'heavy4')
    p.swing = s
    g.grid.build([b])
    g.strike(s)
    expect(s.connected).toBe(true)
    step(48)
    if (interrupted === 'rear') p.pos = vec(0, -2)
    if (interrupted === 'range') p.pos = vec(0, 14)
    if (interrupted === 'release') p.set('idle')
    step()
    p.pos = vec(0, 2)
    p.state = 'heavy4'
    step(39)
    expect(b.guarding).toBe(false)
    expect(b.state).toBe('rest')
    b.set('chase')
    step()
    expect(b.guarding).toBe(interrupted === 'none')
    if (b.guarding) {
      const pos = { ...b.pos }
      step(29)
      expect(b.guarding).toBe(true)
      expect(distance(b.pos, pos)).toBeGreaterThan(0.8)
      step()
      expect([b.state, b.rest]).toEqual(['rest', 50])
    }
  }
})

it('선풍을 계속 누르면 90틱 이후 다음 행동에서 받아넘기고 타격을 흘린다', () => {
  const { g, b, p } = arena(Stalker)
  g.start()
  g.director.step = () => {}
  b.set('rest')
  b.rest = 100
  p.yaw = Math.PI
  p.set('heavy4')
  let firstHit = 0, ready = 0, parried = false
  for (let i = 0; i < 240 && !parried; i++) {
    const hp = b.hp
    g.step({ ...neutral(), held: true })
    if (!firstHit && b.hp < hp) firstHit = g.tick
    if (!ready && b.guarding) ready = g.tick
    if (g.events.some(e => e.kind === 'sound' && e.name === 'parry')) {
      expect(b.hp).toBe(hp)
      expect([b.mode, b.state]).toEqual(['pass', 'active'])
      parried = true
    }
  }
  expect(ready - firstHit + 1).toBeGreaterThanOrEqual(90)
  expect(parried).toBe(true)
})

it.each([9, 10])('받아넘기기 중 실제 타격을 흘리고 승천 %i의 반격을 끝낸다', asc => {
  const { g, b, p, step } = arena(Stalker, asc)
  b.mode = 'parry'
  b.tell(g)
  const s = swing(p.pos, 'heavy2')
  g.grid.build([b])
  g.strike(s)
  expect([s.connected, b.hp, b.poise.value]).toEqual([false, 20000, 0])
  expect(g.events).toContainEqual({ kind: 'sound', name: 'parry' })
  step(1 + b.ticks(b.active))
  expect(p.hp).toBe(9760)
  if (asc === 9) expect([b.state, b.rest]).toEqual(['rest', 70])
  else {
    expect([b.mode, b.state]).toEqual(['leap', 'wind'])
    p.set('idle')
    step(b.ticks(b.wind) + b.ticks(b.active))
    expect([b.rest, p.hp]).toEqual([60, 9480])
  }
})

it.each([
  ['horn', 40, 260, 55, 'down'], ['kick', 36, 180, 50, 'flinch'], ['bellow', 50, 100, 60, 'flinch'],
] as const)('거수 %s의 방향·예고·피해·틈', (mode, wind, damage, rest, state) => {
  const { g, b, p, step } = arena(Behemoth)
  b.mode = mode
  b.yaw = Math.PI / 2
  p.pos = vec(mode === 'kick' ? -3 : 3, 0)
  b.tell(g)
  step(wind - 1)
  expect(p.hp).toBe(10000)
  step()
  expect([p.hp, p.state]).toEqual([10000 - damage, state])
  step()
  expect([b.state, b.rest]).toEqual(['rest', rest])
  if (mode === 'horn') {
    step(17)
    expect(p.launchHeight).toBeCloseTo(2.3)
  }
  if (mode === 'bellow') {
    expect(p.moveSlowUntil).toBe(140)
    expect(p.pos.x).toBeCloseTo(6)
    expect(b.marks).toHaveLength(6)
    expect(b.marks.every(m => m.area.reach === 2.5 && m.due === 110)).toBe(true)
    step(58)
    expect(p.hp).toBe(9900)
    step()
    expect(p.hp).toBe(9680)
    expect(b.marks).toHaveLength(0)
  }
})

it('거수 길이 6m의 몸통과 뒷발 부채꼴은 몸 방향을 따른다', () => {
  const { g, b, p, step } = arena(Behemoth)
  b.yaw = Math.PI / 2
  b.mode = 'kick'
  p.pos = vec(3, 0)
  b.tell(g)
  step(36)
  expect(p.hp).toBe(10000)
  const s = { ...swing(vec(2.99, 0)), area: circle(0.01) }
  expect(b.touches(s)).toBe(true)
  b.yaw = 0
  expect(b.touches(s)).toBe(false)
  expect(b.bodies().at(-1)!.pos.z + b.radius).toBe(3)
})

it('3연 짓밟기는 이동하는 상대를 쫓고 각 착지 뒤 한 번만 강 200을 준다', () => {
  const { g, b, p, step } = arena(Behemoth)
  p.pos = vec(0, 4)
  b.mode = 'stomp'
  b.tell(g)
  for (const wind of [36, 28, 28]) {
    const hp = p.hp
    expect(b.wind).toBe(wind)
    step(wind - 1)
    expect(p.hp).toBe(hp)
    step(2)
    expect([hp - p.hp, p.state]).toEqual([200, 'down'])
    p.pos.x += 1
    p.set('idle')
  }
  expect(b.pos.z).toBeGreaterThan(0)
  expect(b.yaw).toBeGreaterThan(0)
  expect(b.rest).toBe(65)
})

it('거수 돌진은 기둥에 닿으면 150틱 그로기와 토막 둘, 벽에 닿으면 미끄러진다', () => {
  const { g, b, p, step } = arena(Behemoth)
  p.pos = vec(0, 10)
  b.mode = 'rush'
  g.columns = [{ pos: vec(0, 8), radius: 0.94, hp: 999 }]
  b.tell(g)
  step(59)
  expect(b.pos).toEqual(vec())
  while (!b.poise.groggy && g.tick < 110) step()
  expect([b.poise.groggy, g.columns[0].hp, p.hp]).toEqual([150, 0, 10000])
  expect(g.objects.items.filter(x => x.kind === 'fragment')).toHaveLength(2)
  step(150)
  b.pos = vec(0, 39)
  p.pos = vec(0, 44)
  b.tell(g)
  step(65)
  expect(b.rest).toBe(80)
  expect(b.poise.groggy).toBe(0)
  const x = b.pos.x
  step(5)
  expect(Math.abs(b.pos.x - x)).toBeGreaterThan(0.2)
})

it('승천 5부터 균열은 기본 120틱 후 폭발하며 승천 10부터만 돌진이 중간에 딱 한 번 꺾인다', () => {
  for (const asc of [4, 5, 9, 10]) {
    const { g, b, p, step } = arena(Behemoth, asc)
    p.pos = vec(0, 8)
    b.tell(g)
    step(b.ticks(b.wind) + b.ticks(b.active / 2) - 1)
    expect(p.hp).toBe(9680)
    expect(b.yaw).toBe(0)
    p.pos = vec(15, 15)
    step()
    expect(b.yaw > 0.2).toBe(asc >= 10)
    const bend = b.yaw
    p.pos = vec(-20, 0)
    step(24)
    expect(b.yaw).toBe(bend)
    expect(b.rest).toBe(80)
    expect(b.marks.length > 0).toBe(asc >= 5)
    if (asc < 5) continue
    const mark = b.marks[0]
    expect(mark.due - mark.start).toBe(b.ticks(120))
    p.set('idle')
    p.pos = vec(0, 1)
    g.tick = mark.due - 1
    b.stepGround(g)
    expect(p.hp).toBe(9680)
    g.tick++
    b.stepGround(g)
    expect([p.hp, p.state]).toEqual([9480, 'down'])
  }
})

it('거수 2국면의 48틱 3연 돌진과 120틱 틈', () => {
  const { g, b, p, step } = arena(Behemoth)
  b.second = true
  b.tell(g)
  for (let i = 0; i < 3; i++) {
    expect([b.combo, b.wind, b.active]).toEqual([i, 48, 48])
    p.pos.z = i % 2 ? 16 : 3
    step(96)
  }
  expect([b.state, b.rest]).toEqual(['rest', 120])
})

it.each([
  ['sweep', [48], [8], [260], 50],
  ['slam', [60], [6], [340], 60],
  ['triple', [40, 30, 66], [8, 8, 6], [220, 220, 300], 70],
  ['charge', [54], [30], [300], 60],
] as const)('파쇄자 %s의 실제 예고·판정·강 피해·틈', (mode, winds, active, damages, rest) => {
  const { g, b, p, step } = arena(Breaker)
  b.mode = mode
  b.tell(g)
  for (const [i, wind] of winds.entries()) {
    const hp = p.hp
    expect([b.wind, b.active]).toEqual([wind, active[i]])
    step(wind - 1)
    expect(p.hp).toBe(hp)
    step()
    expect([hp - p.hp, p.state]).toEqual([damages[i], 'down'])
    p.set('idle') // measure every swing on its own; a real knockdown is immune to the rest (next test)
    step(active[i])
  }
  expect([b.state, b.rest]).toEqual(['rest', rest])
})

it('넘어진 주인공은 3연타의 나머지를 맞지 않는다', () => {
  const { g, b, p, step } = arena(Breaker)
  b.mode = 'triple'
  b.tell(g)
  const hp = p.hp
  step(40)
  expect([hp - p.hp, p.state]).toEqual([220, 'down'])
  step(8 + 30)
  expect([hp - p.hp, p.state]).toEqual([220, 'down'])
})

it('직선 관통의 시작점 뒤에는 피해가 닿지 않는다', () => {
  for (const Actor of [Stalker, Behemoth] as const) {
    const { g, b, p, step } = arena<Boss>(Actor)
    b.mode = b.type === 'stalker' ? 'pass' : 'rush'
    b.tell(g)
    p.pos.z = b.attackOrigin.z - 0.75
    step(b.wind + b.active)
    expect(p.hp).toBe(10000)
  }
})

it('파쇄자의 승천 5 충격파와 승천 10의 2국면 돌기둥·토막·강 320', () => {
  for (const asc of [4, 5, 9, 10]) {
    const { g, b, p, step } = arena(Breaker, asc)
    b.mode = 'triple'
    b.combo = 2
    b.tell(g)
    step(66)
    expect(b.waves.length).toBe(Number(asc >= 5))
    for (const second of [false, true]) {
      b.second = second
      b.sequence = 3
      b.set('chase')
      step()
      if (second && asc >= 10) expect(b.mode).toBe('pillar')
      else expect(b.mode).not.toBe('pillar')
    }
    if (asc >= 10) {
      b.waves = []
      p.set('idle')
      p.hp = 10000
      step(b.ticks(b.wind) - 1)
      expect(p.hp).toBe(10000)
      step(1 + b.ticks(b.active))
      expect([p.hp, p.state, b.rest]).toEqual([9680, 'down', 60])
      expect(g.objects.items.filter(o => o.kind === 'fragment')).toHaveLength(2)
    }
  }
})

it('칼·뿔·투사체·지연 착탄·돌기둥 모두 구르기의 실제 무적 겹침으로 간파된다', () => {
  for (const attack of ['cuts', 'horn', 'knives', 'rock', 'crack', 'pillar'] as const) {
    const { g, p } = arena(Stalker, 10)
    const b = attack === 'pillar' ? new Breaker(1, vec(), 1) :
      ['horn', 'rock', 'crack'].includes(attack) ? new Behemoth(1, vec(), 1) : new Stalker(1, vec(), 1)
    p.set('roll')
    p.tick = 200
    p.age = 5
    if (attack === 'rock' || attack === 'crack') {
      b.marks.push({ kind: attack, yaw: 0, area: circle(2.5), pos: { ...p.pos }, start: g.tick, wind: 1, due: g.tick, damage: 220 })
      b.stepGround(g)
    } else {
      b.mode = attack
      b.tell(g)
      b.set('active')
      b.impact(g)
      if (attack === 'knives') {
        for (let i = 0; i < 8; i++) for (const s of g.shots) {
          if (!s.dead) s.step(p.pos, [], () => p.hurt(s.damage, s.grade))
        }
      }
    }
    expect([p.hp, p.insightUntil - p.tick], attack).toEqual([10000, 60])
  }
})

it('보스별 체력 절반·경직·처치 점수·경험치·희귀 장비 둘·마지막 일격', () => {
  for (const [type, poise, groggy] of [['breaker', 600, 240], ['stalker', 500, 180], ['behemoth', 700, 200]] as const) {
    const g = new Game()
    g.spawnBoss(type)
    const b = g.boss!
    b.intro = 0
    b.hp = b.maxHp / 2 + 1
    b.step(g)
    expect(b.second).toBe(false)
    b.hp--
    g.player.pos = vec(40, 40)
    while (b.state !== 'chase' && !b.breath) b.step(g)
    while (b.breath) b.step(g)
    b.step(g)
    expect(b.second).toBe(true)
    b.poise.value = poise - 1
    g.grid.build([b])
    g.strike(swing(b.pos, 'heavy1'))
    expect(b.poise.groggy).toBe(groggy)
    g.kill(b)
    expect([g.xpGained, g.score.technique, g.score.kills]).toEqual([300, 5000, 5050])
    expect(g.groundLoot).toHaveLength(2)
    expect(g.groundLoot.every(d => d.item.rarity >= 1)).toBe(true)
    expect(g.events).toContainEqual({ kind: 'bossDeath' })
  }
})

it('승천마다 세 보스를 한 번씩 다시 추첨하고 현재 승천 배율을 쓴다', () => {
  const orders = new Set<string>()
  for (let seed = 0; seed < 40; seed++) orders.add(new Game(seed).roster.bosses.join())
  expect(orders.size).toBe(6)
  const g = new Game(63, undefined, 0, fortress, 1)
  g.start()
  const rounds = new Set<string>()
  for (let i = 0; i < 21; i++) {
    g.skipToBoss()
    g.step(neutral())
    const b = g.boss!
    expect(g.ascension).toBe(Math.floor(i/3) + 1)
    expect(b.type).toBe(g.roster.bosses[i%3])
    expect(b.maxHp).toBeCloseTo(b.stats.hp * (1 + .18 * g.ascension))
    expect(b.damageFactor).toBeCloseTo(1 + .1 * g.ascension)
    if (i%3 === 0) {
      expect(new Set(g.roster.bosses).size).toBe(3)
      rounds.add(g.roster.bosses.join())
    }
    g.kill(b)
  }
  expect(rounds.size).toBeGreaterThan(1)
})

it.each([0, 10])('무적 자동 조작이 승천 %i 요새 세 보스를 직접 처치해 돌파한다', asc => {
  const p = createProfile()
  p.level = 35
  Object.assign(p.stats, { strength: 45, endurance: 25, technique: 15 })
  // Equip rewards available before this difficulty, using the ordinary loot generator.
  const rng = new Random(77)
  while (!p.equipped.spear || !p.equipped.armor || !p.equipped.accessory1) {
    const item = generateEquipment(rng, 3, 1, Math.max(0, asc - 1))
    const slot = item.kind === 'accessory' ? 'accessory1' : item.kind==='armor'?'armor':'spear'
    p.equipped[slot] ??= { ...item, id: p.nextId++ }
  }
  const g = new Game(44, snapshotBuild(p), 0, fortress, asc, p)
  g.god = true
  g.start()
  const fought = []
  for (let act = 1; act <= 3; act++) {
    g.skipToBoss()
    g.step(bot(g))
    fought.push(g.boss!.type)
    for (let n = 0; g.phase === 'play' && g.act === act && n < 96000; n++) g.step(bot(g))
    expect(g.act, '막 ' + act + ' 보스 ' + g.boss?.type + ' 체력 ' + g.boss?.hp).toBe(act < 3 ? act + 1 : asc ? 1 : 3)
  }
  expect(new Set(fought).size).toBe(3)
  expect([g.cleared, g.bossKills, g.phase, g.ascension]).toEqual([true, 3, asc ? 'play' : 'result', asc ? asc + 1 : 0])
}, 120000)
