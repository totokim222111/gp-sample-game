import { expect, it } from 'vitest'
import { Player } from '../src/combat/player'
import { furyYaw } from '../src/combat/movement'
import { Game } from '../src/core/game'
import { neutral, type Input } from '../src/core/input'
import { offset, vec } from '../src/core/math'
import { Enemy } from '../src/entities/enemy'
import { tuning } from '../src/data/tuning'

const move = vec(0, 1)
const walking = { ...neutral(), move }
const dashing = { ...walking, dash: true }

it.each([2.2, 2.2, 3, 3.6].map((length, i) => [i + 1, length]))(
  '평타 %i 전진 거리 %f와 첫 판정 직전 최고 속도',
  (stage, length) => {
    const p = new Player()
    p.chain = stage - 1
    p.chainUntil = 60
    const config = tuning.moves[`light${stage}` as 'light1']
    const steps: number[] = []
    p.step({ ...neutral(), pressed: ['light'] }, Math.PI / 2)
    steps.push(p.pos.x)
    for (let i = 1; i < config.wind + config.active; i++) {
      const before = p.pos.x
      p.step(neutral(), Math.PI)
      steps.push(p.pos.x - before)
    }
    expect(p.pos.x).toBeCloseTo(length)
    expect(p.pos.z).toBeCloseTo(0)
    expect(steps.indexOf(Math.max(...steps))).toBe(config.wind - 1)
    const before = p.pos.x
    p.step(neutral())
    expect(p.pos.x).toBeCloseTo(before)
  },
)

it('평타 방향의 이동 입력 우선과 큰 적·벽 정지, 졸개 밀어내기', () => {
  const g = new Game()
  g.columns = []
  g.director.step = () => {}
  const grunt = new Enemy(1, 'grunt', vec(0, 0.65), 10000)
  const armor = new Enemy(2, 'armored', vec(0, 2), 10000, 0.64)
  g.enemies = [grunt, armor]
  for (const actor of g.enemies) actor.stop = 100
  g.cameraYaw = Math.PI
  g.start()
  g.step({ ...walking, pressed: ['light'] })
  for (let i = 0; i < 12; i++) g.step(neutral())
  expect(g.player.yaw).toBeCloseTo(0)
  expect(g.player.pos.z).toBeCloseTo(1.02)
  expect(Math.abs(grunt.pos.x)).toBeGreaterThan(0.6)
  const p = new Player()
  p.pos = vec(0, 44)
  p.step({ ...walking, pressed: ['light'] })
  for (let i = 0; i < 15; i++) p.step(neutral())
  expect(p.pos.z).toBeCloseTo(44.66)
})

it('대시 속도·시작 4·초당 12 소모, 키나 방향 해제 및 탈진', () => {
  const p = new Player()
  for (let i = 0; i < 60; i++) p.step(dashing)
  expect(p.pos.z).toBeCloseTo(9)
  expect(p.stamina).toBeCloseTo(84)
  p.step(walking)
  expect(p.state).toBe('walk')
  p.step(dashing)
  p.step({ ...neutral(), dash: true })
  expect(p.state).toBe('idle')
  p.stamina = 4.3
  p.step(dashing)
  p.step(dashing)
  expect(p.stamina).toBe(0)
  expect(p.state).toBe('walk')
  p.step(dashing)
  expect(p.state).toBe('walk')
  expect(p.stamina).toBe(0)
})

it('대시 좌클릭 평1, 우클릭 대시 스매시 2.5m 및 퓨리 준비, 구르기 취소', () => {
  function dash(button: Input['pressed'][number]) {
    const p = new Player(undefined, { strike: (s) => p.connect(s, true) })
    p.step(dashing)
    p.chain = 3
    p.chainUntil = 100
    p.step({ ...dashing, pressed: [button] })
    return p
  }
  expect(dash('light').state).toBe('light1')
  expect(dash('roll').state).toBe('roll')
  const p = new Player(undefined, {
    strike: (s) => {
      p.connect(s, true)
    },
  })
  p.step(dashing)
  const start = p.pos.z
  p.chain = 3
  p.chainUntil = 100
  p.step({ ...dashing, pressed: ['heavy'] })
  expect(p.state).toBe('dashSmash')
  expect(p.chain).toBe(0)
  expect(p.stamina).toBeCloseTo(85.8)
  for (let i = 0; i < tuning.moves.dashSmash.link - 1; i++) p.step(neutral())
  expect(p.furyWindowOpen).toBe(true)
  expect(p.pos.z - start).toBeCloseTo(2.5)
})

it('강2가 반경 3.6m의 네 방향에 명중', () => {
  const g = new Game()
  g.director.step = () => {}
  g.start()
  g.player.chain = 2
  g.player.chainUntil = 100
  for (let i = 0; i < 4; i++) {
    const enemy = new Enemy(100 + i, 'armored', offset(vec(), (i * Math.PI) / 2, 3.57), 10000)
    enemy.stop = 100
    g.enemies.push(enemy)
  }
  g.step({ ...neutral(), pressed: ['heavy'] })
  for (let i = 0; i < tuning.moves.heavy2.wind; i++) g.step(neutral())
  expect(g.events.filter((e) => e.kind === 'hit')).toHaveLength(4)
})

it('퓨리 조준은 시야에 든 보스, 가까운 적, 이동, 보는 방향 순으로 선택', () => {
  const close = { pos: vec(1, 2), boss: false }
  const far = { pos: vec(-3, 8), boss: false }
  const boss = { pos: vec(1, 11), boss: true }
  const out = { pos: vec(-12, 0), boss: true }
  const distant = { pos: vec(0, 13), boss: true }
  const pick = (targets: (typeof close)[]) => furyYaw(vec(), 0, vec(-1, 0), targets, 12, 120)
  expect(pick([out, distant, boss, close, far])).toBeCloseTo(Math.atan2(1, 11))
  expect(pick([out, distant, far, close])).toBeCloseTo(Math.atan2(1, 2))
  expect(pick([out, distant])).toBeCloseTo(-Math.PI / 2)
  expect(furyYaw(vec(), 1.8, vec(), [], 12, 120)).toBeCloseTo(1.8)
})

it('퓨리가 이동한 9m 전체에서 적을 한 번씩 맞히고 철갑병을 통과', () => {
  const g = new Game()
  g.columns = []
  g.director.step = () => {}
  g.start()
  g.player.set('fury')
  const points = [
    [0, 0.03],
    [0.8, 2],
    [-1, 5],
    [0, 8.9],
    [2, 2],
    [0, 9.5],
  ]
  g.enemies = points.map(([x, z], i) => {
    const actor = new Enemy(25 + i, i === 2 ? 'armored' : 'grunt', vec(x, z), 10000)
    actor.stop = 90
    return actor
  })
  const hits: number[] = []
  for (let i = 0; i < 35; i++) {
    g.step(neutral())
    for (const e of g.events) if (e.kind === 'hit') hits.push(e.id)
  }
  expect(hits).toEqual([25, 26, 27, 28])
  expect(g.player.pos.z).toBeCloseTo(9)
})

it('퓨리 돌진은 외곽 벽과 서 있는 기둥에서 멈춘다', () => {
  const p = new Player()
  p.pos = vec(0, 42)
  p.set('fury')
  for (let i = 0; i < 26; i++) p.step(neutral())
  expect(p.pos.z).toBeCloseTo(44.66)
  const g = new Game()
  g.director.step = () => {}
  g.columns = [{ pos: vec(0, 4), radius: 0.94, hp: 600 }]
  g.start()
  g.player.set('fury')
  for (let i = 0; i < 26; i++) g.step(neutral())
  expect(g.player.pos.z).toBeCloseTo(2.72)
})

it('스매시 타격 전 선입력 및 히트스톱 중 받은 퓨리 입력을 보존', () => {
  for (const beforeHit of [true, false]) {
    const p = new Player(undefined, {
      strike: (s) => {
        p.connect(s, true)
      },
    })
    p.step({ ...neutral(), pressed: ['heavy'], held: true })
    for (let i = 0; i < (beforeHit ? 6 : 10); i++) p.step(neutral())
    p.step({ ...neutral(), pressed: ['heavy'] })
    for (let i = 0; i < 16; i++) p.step(neutral())
    expect(p.state).toBe('fury')
    expect(p.furyWindowOpen).toBe(false)
  }
})
