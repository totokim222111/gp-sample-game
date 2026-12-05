import { expect, it } from 'vitest'
import { Shot } from '../src/entities/projectiles'
import { vec } from '../src/core/math'
import { Enemy } from '../src/entities/enemy'
import { Game, bot } from '../src/core/game'
import type { Swing } from '../src/combat/player'
import { tuning } from '../src/data/tuning'
import { neutral } from '../src/core/input'

function swing(attack: Swing['attack'], crit = false): Swing {
  return {
    attack,
    guaranteedCrit: crit,
    id: 1,
    hit: new Set(),
    connected: false,
    yaw: 0,
    origin: vec(),
    area: { shape: 'circle', reach: 4, width: 0, angle: 0 },
  }
}

it.each([
  ['light1', true, 6, 30, false, false],
  ['dashSmash', false, 5, 18, false, false],
  ['heavy1', false, 5, 18, false, false],
  ['heavy2', false, 7, 18, true, true],
  ['heavy3', false, 5, 18, false, false],
  ['heavy4', false, 2, 10, false, false],
  ['heavy4', true, 5, 30, false, true],
  ['heavy1', true, 8, 30, true, true],
  ['fury', false, 10, 40, true, false],
  ['slam', false, 10, 18, true, false],
] as const)('%s (크리 %s) 타격 멈춤·경직·흔들림·블러', (attack, crit, stop, stagger, shake, blur) => {
  const g = new Game()
  const targets = [
    new Enemy(101, 'grunt', vec(0, 1), 5000),
    new Enemy(102, 'thrower', vec(1, 1), 5000),
    new Enemy(103, 'armored', vec(-1, 1), 5000),
  ]
  g.objects.items = []
  g.grid.build(targets)
  const s = swing(attack, crit)
  g.player.rollCrit = () => crit
  g.strike(s)
  expect(g.player.stop).toBe(stop)
  expect(targets.map((e) => e.stop)).toEqual([stop, stop, stop])
  expect(targets.map((e) => e.stagger)).toEqual([stagger, stagger, attack === 'slam' || attack === 'fury' ? 30 : 0])
  expect(g.events.filter((e) => e.kind === 'blur')).toHaveLength(Number(blur))
  expect(g.events.filter((e) => e.kind === 'shake')).toHaveLength(0)
  g.director.step = () => {}
  g.start()
  for (let i = 1; i <= stop; i++) {
    g.step(neutral())
    expect(g.events.filter((e) => e.kind === 'shake')).toHaveLength(i === stop ? Number(shake) : 0)
  }
  g.player.stop = 0
  g.strike(s)
  expect(g.player.stop).toBe(0)
})

it.each([
  ['grunt', 'wind'],
  ['thrower', 'active'],
] as const)('%s의 %s 공격이 끊기고 재피격으로 경직이 처음부터 흐른다', (kind, state) => {
  const g = new Game()
  const e = new Enemy(101, kind, vec(0, kind === 'grunt' ? 0.9 : 13), 5000)
  g.objects.items = []
  e.set(state)
  e.age = 20
  const hit = () => {
    g.grid.build([e])
    const s = swing('light4')
    g.player.rollCrit = () => false
    s.origin = { ...e.pos }
    g.strike(s)
    expect(e.state).toBe('chase')
    expect(e.age).toBe(0)
    expect(e.stagger).toBe(6)
  }
  hit()
  for (let i = 0; i < 5; i++) g.stepEnemy(e, true)
  expect(e.stagger).toBe(1)
  hit()
  for (let i = 0; i < 6; i++) {
    g.stepEnemy(e, true)
    expect(e.state).toBe('chase')
    expect(e.age).toBe(0)
  }
  expect(e.stagger).toBe(0)
  expect(g.shots).toHaveLength(0)
  expect(g.player.hp).toBe(g.player.maxHp)
  if (kind === 'grunt') e.pos = vec(0, .9)
  g.stepEnemy(e, true)
  expect(e.state).toBe('wind')
  expect(e.age).toBe(0)
})

it('자동 조작은 평4의 첫 후딜 틱에서 강4로 잇는다', () => {
  const g = new Game()
  const p = g.player
  g.enemies.push(new Enemy(101, 'grunt', vec(0, 9)))
  p.set('light4')
  p.chain = 4
  const { wind, active } = tuning.moves.light4
  p.age = wind + active - 2
  p.step(bot(g))
  expect(p.state).toBe('light4')
  p.step(bot(g))
  expect(p.state).toBe('heavy4')
  p.step(neutral())
  expect(p.state).toBe('heavy4')
})
it('고속 탄도 기둥과 주인공 중 먼저 맞는 쪽에서 멈춘다', () => {
  for (const [wall, expected] of [
    [1, 0],
    [4, 1],
  ]) {
    let hits = 0
    const s = new Shot(vec(), 0, 360, 90)
    s.step(vec(0, 3), [{ pos: vec(0, wall), radius: 0.4 }], () => hits++)
    expect(s.dead).toBe(true)
    expect(hits).toBe(expected)
  }
})
it('철갑병은 내려찍기와 휘두르기를 교대하고 투척병은 조준 뒤 한 발 발사', () => {
  const g = new Game(),
    a = new Enemy(1, 'armored', vec(0, 1)),
    r = new Enemy(2, 'thrower', vec(0, 15))
  g.stepEnemy(a, true)
  expect(a.wind).toBe(54)
  a.set('chase')
  g.stepEnemy(a, true)
  expect(a.wind).toBe(36)
  g.stepEnemy(r, true)
  expect(r.wind).toBe(48)
  for (let i = 0; i < 50; i++) g.stepEnemy(r, true)
  expect(g.shots.length).toBe(1)
})
