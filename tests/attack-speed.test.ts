import { expect, it } from 'vitest'
import { Player, type Swing } from '../src/combat/player'
import { impactStop } from '../src/combat/impact'
import { neutral } from '../src/core/input'
import { Random, vec } from '../src/core/math'
import { continuous, moves, type Attack } from '../src/data/moves'
import { tuning } from '../src/data/tuning'
import { generateEquipment, slotKeys, slotKind } from '../src/progression/equipment'
import { createProfile, snapshotBuild } from '../src/progression/profile'
import { loadProfile } from '../src/progression/save'

const attacks = Object.keys(moves) as Attack[]
const step = (p: Player, ticks: number, held = true) => {
  for (let i = 0; i < ticks; i++) p.step({ ...neutral(), held })
}

function fighter(speed: number, record?: (p: Player, s: Swing) => void) {
  const p = new Player(new Random(817), {
    strike: (s) => record?.(p, s),
    propAttack: (s) => { if (s.attack === 'toss') record?.(p, s) },
  })
  p.attributes.attackSpeed = speed
  return p
}

it.each([0, 50, 100, 150])('공격속도 +%i%%의 모든 타격·연계·종료 시점', (speed) => {
  const rate = Math.round(1000 * (1 + speed / 100))
  const ticks = (n: number) => Math.ceil(n * 1000 / rate)
  for (const a of attacks) {
    const strikes = new Set<number>()
    const p = fighter(speed, (p) => strikes.add(p.tick))
    const m = moves[a]
    p.set(a)
    step(p, ticks(m.wind) - 1)
    expect(strikes.size, a).toBe(0)
    step(p, 1)
    expect([...strikes], a).toEqual([ticks(m.wind)])
    if (continuous(a)) {
      step(p, ticks(m.wind + 3 * m.interval) - p.tick)
      expect([...strikes], a).toEqual([0, 1, 2, 3].map(i => ticks(m.wind + i * m.interval)))
      p.step(neutral())
      expect(p.state).toBe('recover')
      step(p, ticks(m.recovery) - 1, false)
      expect(p.state).toBe('recover')
      step(p, 1, false)
      expect(p.state).toBe('idle')
    } else {
      const end = ticks(m.link)
      step(p, end - p.tick - 1)
      expect(p.state).toBe(a)
      p.step({ ...neutral(), pressed: ['roll'] })
      expect(p.state, a).toBe('roll')

      const uncanceled = fighter(speed)
      uncanceled.set(a)
      step(uncanceled, ticks(m.wind + m.active + m.recovery) - 1)
      expect(uncanceled.state).toBe(a)
      step(uncanceled, 1)
      expect(uncanceled.state).toBe('idle')
      if (a.startsWith('light')) expect(uncanceled.pos.z).toBeCloseTo(m.distance)
    }
  }
})

it.each([0, 50, 100, 150])('공격속도 +%i%%의 강4 이동, 강3 이동·회전과 절반만 느는 소모', (speed) => {
  const r = 1 + speed / 100
  for (const a of ['heavy3', 'heavy4'] as const) {
    const p = fighter(speed)
    p.set(a)
    step(p, Math.ceil(moves[a].wind / r))
    const stamina = p.stamina
    const before = { ...p.pos }
    p.step({ ...neutral(), held: true, move: vec(1, 0) })
    expect(Math.hypot(p.pos.x - before.x, p.pos.z - before.z)).toBeCloseTo((a === 'heavy3' ? 1.2 : 2.9) * r / 60)
    expect(p.stamina).toBeCloseTo(stamina - moves[a].drain / 60 * (1 + (r - 1) / 2))
    if (a === 'heavy3') expect(p.yaw).toBeCloseTo(Math.PI / 120 * r)
  }
  for (const [a, crit, base] of [
    ['light1', false, 0], ['heavy1', false, 0], ['heavy2', false, 0], ['heavy3', false, 0],
    ['heavy4', false, 0], ['heavy4', true, 3], ['fury', false, 4], ['slam', false, 6],
  ] as const) {
    expect(impactStop(a, crit, r)).toBe(Math.round(base / Math.sqrt(r)))
  }
})

it('공격속도 장비 등급과 승천 0·10·20의 범위 및 저장 호환', () => {
  const rng = new Random(817)
  for (const [n, minHero, maxHero, minLegend, maxLegend] of [
    [0, .03, .06, .05, .10], [10, .06, .12, .10, .20], [20, .09, .18, .15, .30],
  ]) {
    const seen = new Set<number>()
    for (let i = 0; i < 1200; i++) {
      const item = generateEquipment(rng, i % 8, 0, 3, n)
      expect(item.ascension).toBe(n)
      const bonus = item.options.find(o => o.key === 'attackSpeed')
      if (!bonus) continue
      expect(item.rarity).toBeGreaterThanOrEqual(2)
      expect(bonus.value).toBeGreaterThanOrEqual(item.rarity === 2 ? minHero : minLegend)
      expect(bonus.value).toBeLessThanOrEqual(item.rarity === 2 ? maxHero : maxLegend)
      seen.add(item.rarity)
    }
    expect(seen).toEqual(new Set([2, 3]))
  }
  const profile = createProfile()
  profile.inventory = [
    { id: 1, kind: 'spear', tier: 0, rarity: 1, attack: 0, hp: 0, reduction: 0, options: [] },
    { id: 2, kind: 'armor', tier: 0, rarity: 3, ascension: 20, attack: 0, hp: 0, reduction: 0,
      options: [{ key: 'attackSpeed', value: .30 }] },
  ]
  profile.nextId = 3
  const reloaded = loadProfile({ getItem: () => JSON.stringify(profile), setItem: () => {} })
  expect(reloaded.inventory.map(i => i.ascension)).toEqual([0, 20])
})

it('장비를 합산하고 디버그 값을 더해도 공격속도는 +150%까지', () => {
  const profile = createProfile()
  for (const [i, slot] of slotKeys.entries()) {
    profile.equipped[slot] = { id: i + 1, tier: 0, ascension: 20, rarity: 3, kind: slotKind[slot],
      attack: 0, hp: 0, reduction: 0, options: [{ key: 'attackSpeed', value: .3 }] }
  }
  const p = new Player(undefined, {}, snapshotBuild(profile))
  expect(p.attributes.attackSpeed).toBe(120)
  const saved = tuning.player.attackSpeed
  try {
    tuning.player.attackSpeed = 100
    p.refreshAttributes()
    expect(p.attributes.attackSpeed).toBe(150)
    expect(p.attackRate).toBe(2.5)
  } finally {
    tuning.player.attackSpeed = saved
  }
})

it('고정소수 전투는 같은 입력과 시드에 같은 시점·위치·타격을 재현한다', () => {
  function replay() {
    const state: unknown[] = []
    const p = fighter(73.2, (p, s) => {
      if (!s.connected) {
        const crit = p.rollCrit(s)
        state.push([s.attack, p.tick, p.age, s.origin, s.yaw, crit])
        p.connect(s, crit)
      }
    })
    p.set('heavy4')
    for (let i = 0; i < 230; i++) {
      p.step({ ...neutral(), held: i < 70, move: vec(0, 1), pressed: i % 20 === 0 ? ['light'] : [] })
      state.push([p.state, p.age, p.pos, p.stamina, p.stop])
    }
    return state
  }
  expect(replay()).toEqual(replay())
})
