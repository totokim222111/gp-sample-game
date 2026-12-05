import { expect, it } from 'vitest'
import { eliteStagger, impactStop, releaseTicks, type ImpactTarget } from '../src/combat/impact'
import { Player, type Swing } from '../src/combat/player'
import { Game } from '../src/core/game'
import { neutral } from '../src/core/input'
import { vec } from '../src/core/math'
import { Behemoth } from '../src/entities/boss/behemoth'
import { Breaker } from '../src/entities/boss/breaker'
import { Stalker } from '../src/entities/boss/stalker'
import { Enemy } from '../src/entities/enemy'
import { combatWarnings } from '../src/render/telegraphs'
import { enemies } from '../src/data/enemies'
import { moves } from '../src/data/moves'

const attacks = ['light1', 'heavy1', 'heavy2', 'heavy3', 'heavy4', 'light1', 'heavy2', 'fury', 'slam'] as const
it.each<[ImpactTarget, number[]]>([
  ['normal', [0, 0, 0, 0, 0, 2, 3, 4, 6]],
  ['mini', [3, 5, 7, 5, 2, 6, 10, 10, 10]],
  ['boss', [4, 7, 10, 7, 3, 8, 14, 13, 13]],
])('%s 멈춤 표, √r 감쇠와 합계 상한', (target, base) => {
  for (const rate of [1, 1.35, 2]) {
    attacks.forEach((attack, i) => {
      const stop = impactStop(attack, i === 5 || i === 6, rate, target)
      expect(stop).toBe(Math.min(11, Math.round(base[i] / Math.sqrt(rate))))
      expect(stop + releaseTicks(stop)).toBeLessThanOrEqual(16)
    })
  }
  expect(impactStop('dashSmash', false, 1, target)).toBe(impactStop('heavy1', false, 1, target))
  expect(impactStop('spinFinish', true, 1, target)).toBe(impactStop('heavy2', true, 1, target))
  expect(impactStop('toss', false, 1, target)).toBe(impactStop('slam', false, 1, target))
})

function arena(ascension = 0) {
  const g = new Game(817, undefined, 0, undefined, ascension)
  g.director.step = () => {}
  g.objects.items = []
  g.columns = []
  g.god = true
  g.start()
  return g
}

function swing(attack: Swing['attack']): Swing {
  return { id: 1, attack, hit: new Set(), connected: false, yaw: 0, origin: vec(),
    area: { shape: 'circle', reach: 3, width: 0, angle: 360 } }
}

function hit(g: Game, s: Swing, crit = false) {
  g.player.rollCrit = () => crit
  g.grid.build([...g.enemies, ...g.bosses])
  g.strike(s)
}

const step = (g: Game, ticks: number) => { for (let i = 0; i < ticks; i++) g.step(neutral()) }

it('일반몹만 맞는 선풍은 크리 때만 걸리고, 보스가 함께 맞으면 한 번의 보스 멈춤을 공유한다', () => {
  const g = arena()
  const grunt = new Enemy(101, 'grunt', vec(0, 1), 5000)
  const boss = new Breaker(102, vec(0, 2.8), 1)
  g.enemies.push(grunt)
  hit(g, swing('heavy4'))
  expect([g.player.stop, grunt.stop, grunt.stagger]).toEqual([0, 0, 10])
  hit(g, swing('heavy4'), true)
  expect([g.player.stop, grunt.stop, grunt.stagger]).toEqual([3, 3, 30])
  g.player.impactClock.clear()
  grunt.impactClock.clear()
  g.bosses.push(boss)
  const mixed = swing('heavy4')
  hit(g, mixed)
  expect([g.player.stop, grunt.stop, boss.stop]).toEqual([3, 3, 3])
  expect([g.player.impactClock.slow, grunt.impactClock.slow, boss.impactClock.slow]).toEqual([1, 1, 1])
  step(g, 1)
  hit(g, mixed)
  expect([g.player.stop, grunt.stop, boss.stop]).toEqual([2, 2, 2])
})

it('같은 판정 창에 늦게 들어온 보스는 원래 멈춤의 남은 틱만 적용한다', () => {
  const g = arena()
  const mini = new Enemy(101, 'houndmaster', vec(0, 1.4), 10000)
  g.enemies.push(mini)
  const s = swing('light1')
  hit(g, s)
  expect(g.player.stop).toBe(3)
  step(g, 2)
  g.bosses.push(new Breaker(102, vec(0, 3), 1))
  hit(g, s)
  expect([g.player.stop, mini.stop, g.boss!.stop, s.impact!.start]).toEqual([2, 2, 2, 0])
})

it('휘두름 멈춤과 절반 속도는 주인공 공격속도와 보스 템포에 동시에 반영된다', () => {
  const g = arena(20), p = g.player
  const b = new Stalker(101, vec(0, 2), 1)
  g.bosses.push(b)
  b.intro = 0
  b.mode = 'cuts'
  b.tell(g)
  p.attributes.attackSpeed = 100
  p.set('heavy1')
  hit(g, swing('light1'))
  const stop = impactStop('light1', false, 2, 'boss')
  step(g, stop)
  expect([p.age, b.age]).toEqual([0, 0])
  step(g, 1)
  expect([p.age, b.age]).toEqual([1, .7])
  step(g, 1)
  expect([p.age, b.age]).toEqual([3, 2.1])
})

it('중간보스의 움찔은 예고를 보존하고 강2 경직은 예고를 지운 뒤 60틱 면역을 준다', () => {
  const g = arena()
  const e = new Enemy(101, 'houndmaster', vec(0, 2), 10000)
  g.enemies.push(e)
  e.wind = 50
  e.set('wind')
  e.age = 10
  hit(g, swing('light1'))
  expect([e.state, e.age, e.stagger, e.recoil, e.flash]).toEqual(['wind', 10, 0, 12, 3])
  hit(g, swing('heavy2'))
  expect([e.state, e.stagger]).toEqual(['chase', 14])
  const marks: unknown[] = []
  combatWarnings(g, mark => marks.push(mark))
  expect(marks).toHaveLength(0)
  e.impactClock.clear()
  step(g, 14)
  expect(e.stagger).toBe(0)
  const end = g.tick
  g.tick = end + 60
  hit(g, swing('heavy2'))
  expect(e.stagger).toBe(0)
  g.tick++
  hit(g, swing('heavy2'))
  expect(e.stagger).toBe(14)
})

it('보스 강2는 움찔, 크리 강2는 경직으로 이미 예고된 장판까지 취소한다', () => {
  const g = arena()
  const b = new Behemoth(101, vec(0, 2.5), 1)
  g.bosses.push(b)
  b.intro = 0
  b.mode = 'horn'
  b.tell(g)
  b.marks.push({ kind: 'rock', yaw: 0, pos: vec(4, 2), area: { shape: 'circle', reach: 2, width: 0, angle: 360 },
    start: 0, due: 40, wind: 40, damage: 220 })
  hit(g, swing('heavy2'))
  expect([b.state, b.stagger, b.recoil, b.marks.length]).toEqual(['wind', 0, 16, 1])
  expect(b.poise.value).toBe(35)
  hit(g, swing('heavy2'), true)
  expect(b.poise.value).toBe(87.5)
  expect([b.state, b.stagger, b.marks.length]).toEqual(['chase', 16, 0])
  expect(eliteStagger('boss', 'light1', true)).toBe(0)
  expect(eliteStagger('boss', 'fury', false)).toBe(24)
})

it('기본 슈퍼아머는 240틱 뒤 복구되며 그로기에는 꺼진다', () => {
  const g = arena()
  const b = new Breaker(101, vec(0, 2), 1)
  g.bosses.push(b)
  b.intro = 0
  b.tell(g)
  expect(b.armorRim(g.tick)).toBeGreaterThan(0)
  hit(g, swing('heavy2'), true)
  expect([b.state, b.stagger, b.poise.value]).toEqual(['wind', 0, 52.5])
  hit(g, swing('fury'))
  expect([b.stagger, b.armorDisabledUntil, g.player.stop, g.player.impactClock.slow]).toEqual([40, 240, 11, 5])
  expect(g.events.some(e => e.kind === 'armorBreak')).toBe(true)
  expect(b.armorRim(239)).toBe(0)
  expect(b.armorRim(240)).toBeGreaterThan(0)
  b.poise.groggy = 5
  expect(b.hasArmor(240)).toBe(false)
})

it('철갑병의 크리 강2 한 방, 강3 네 번과 보스별 한 방·누적 기준', () => {
  const g = arena()
  const e = new Enemy(101, 'armored', vec(0, 2), 10000)
  g.enemies.push(e)
  hit(g, swing('heavy2'), true)
  expect([e.poise.value, e.stagger, e.armorDisabledUntil]).toEqual([52.5, 30, 240])
  const fresh = new Enemy(102, 'armored', vec(0, 2), 10000)
  g.enemies = [fresh]
  // The figure-eight is a groggy finisher now (12 poise a hit): on its own it no longer cracks default armour.
  for (let i = 1; i <= 4; i++) {
    hit(g, swing('heavy3'))
    expect(fresh.poise.value).toBe(12 * i)
    expect(fresh.stagger).toBe(0)
  }
  // The running tally of an always-armoured enemy bleeds off at 0.5 a tick: 119 is short, and so is 119 + 100 a while later.
  const chipped = new Enemy(104, 'armored', vec(0, 2), 10000)
  expect(chipped.breakArmor(49, 0)).toBe(false)
  expect(chipped.breakArmor(49, 0)).toBe(false)
  expect(chipped.breakArmor(21, 0)).toBe(false)
  expect(chipped.breakArmor(1, 300)).toBe(false)
  expect(chipped.breakArmor(49, 300)).toBe(false)
  expect(chipped.breakArmor(49, 300)).toBe(false)
  expect(chipped.breakArmor(21, 300)).toBe(true)
  const b = new Stalker(103, vec(), 1)
  b.mode = 'pass'
  b.set('wind')
  expect(b.breakArmor(69, 0)).toBe(false)
  expect(b.breakArmor(70, 0)).toBe(true)
  b.set('rest')
  b.set('wind')
  for (let i = 1; i <= 6; i++) expect(b.breakArmor(30, i)).toBe(i === 6)
  const breaker = new Breaker(104, vec(), 1)
  for (let i = 1; i <= 8; i++) expect(breaker.breakArmor(30, i)).toBe(i === 8)
  const prior = enemies.armored.armorThresholds
  try {
    enemies.armored.armorThresholds = { single: 25 }
    expect(new Enemy(105, 'armored').breakArmor(25, 0)).toBe(true)
  } finally {
    enemies.armored.armorThresholds = prior
  }
})

it('공격 슈퍼아머 누적은 공격 구간마다 초기화되고 그로기가 경직보다 우선한다', () => {
  const g = arena(), e = new Enemy(101, 'mace', vec(0, 2), 10000)
  g.enemies.push(e)
  e.attackIndex = 0
  e.set('wind')
  expect(e.armorRim(0)).toBeGreaterThan(0)
  expect(e.breakArmor(49, 0)).toBe(false)
  expect(e.breakArmor(49, 0)).toBe(false)
  e.set('rest')
  expect(e.hasArmor(0)).toBe(false)
  e.set('wind')
  expect(e.breakArmor(30, 0)).toBe(false)
  e.poise.value = 301
  hit(g, swing('fury'))
  expect([e.poise.groggy, e.stagger, e.armorRim(0)]).toEqual([180, 0, 0])
})

it('선풍과 마무리는 약·중 피해를 받으며 버티고 강에는 쓰러진다. 퓨리는 기존 무적을 쓴다', () => {
  const p = new Player()
  p.set('heavy4')
  p.age = moves.heavy4.wind - 1
  expect(p.superArmor).toBe(false)
  p.hurt(30, 'medium')
  expect(p.state).toBe('flinch')
  for (const attack of ['heavy4', 'spinFinish'] as const) {
    p.set(attack)
    p.age = moves[attack].wind
    const hp = p.hp
    expect(p.hurt(30, 'weak')).toBe(true)
    expect(p.hurt(30, 'medium')).toBe(true)
    expect(p.hp).toBe(hp - 60)
    expect([p.state, p.stop]).toEqual([attack, 1])
    p.step(neutral())
    expect(p.age).toBe(moves[attack].wind)
    expect(p.hurt(40, 'strong')).toBe(true)
    expect(p.state).toBe('down')
  }
  p.set('recover')
  expect(p.superArmor).toBe(false)
  p.set('fury')
  expect(p.hurt(99, 'strong')).toBe(false)
})
