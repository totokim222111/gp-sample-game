import { expect, it } from 'vitest'
import { Player, type Swing } from '../src/combat/player'
import { Game, bot } from '../src/core/game'
import { neutral, type Button } from '../src/core/input'
import { vec } from '../src/core/math'
import { tuning } from '../src/data/tuning'
import { skillKeys, unlockedSkills, type Skill } from '../src/data/skills'
import { emptyEquipped, emptyStats } from '../src/progression/equipment'
import { createProfile, snapshotBuild, toggleSkill } from '../src/progression/profile'
import { loadProfile, saveProfile } from '../src/progression/save'
import { Shot } from '../src/entities/projectiles'
import { Enemy } from '../src/entities/enemy'

const press = (p: Player, keys: Button[], held = false) => p.step({ ...neutral(), pressed: keys, held })
function wait(p: Player, n: number, held = false) {
  for (let i = 0; i < n; i++) press(p, [], held)
}
function player(skills: Skill[]) {
  const swings: Swing[] = [],
    sounds: string[] = []
  const p = new Player(
    undefined,
    {
      strike: (s) => {
        if (!swings.includes(s)) swings.push(s)
      },
      sound: (s) => sounds.push(s),
    },
    { stats: emptyStats(), equipped: emptyEquipped(), skills },
  )
  return { p, swings, sounds }
}
function arena(skills: Skill[]) {
  const g = new Game(44, { stats: emptyStats(), equipped: emptyEquipped(), skills })
  g.director.step = () => {}
  g.columns = []
  g.objects.items = []
  g.start()
  return g
}

it.each([
  [27, false],
  [28, true],
  [39, true],
] as const)('구르기 %i틱에 누른 스매시의 회전 베기', (age, allowed) => {
  const { p } = player(['rollSlash'])
  press(p, ['roll'])
  wait(p, age - 1)
  press(p, ['heavy'])
  expect(p.state).toBe(allowed ? 'heavy2' : 'roll')
})

it.each([
  [1, true],
  [12, true],
  [13, false],
] as const)('구르기 종료 후 %i틱의 입력', (delay, allowed) => {
  const { p } = player(['rollSlash', 'blood'])
  press(p, ['roll'])
  wait(p, tuning.player.rollTicks - 1)
  expect(p.state).toBe('idle')
  wait(p, delay - 1)
  press(p, ['heavy'])
  wait(p, 6)
  expect(p.state).toBe(allowed ? 'heavy2' : 'heavy1')
})

it('강2를 세 번까지만 잇고 후속 타격마다 16 소모, 피해와 반경이 증가한다', () => {
  const { p, swings } = player(['sweepChain'])
  p.chain = 2
  p.chainUntil = 200
  press(p, ['heavy'])
  const { wind, active, power, reach } = tuning.moves.heavy2
  expect(p.stamina).toBe(82)
  for (const [stage, stamina] of [
    [2, 66],
    [3, 50],
  ]) {
    wait(p, wind + active - 1)
    press(p, ['heavy'])
    expect([p.state, p.sweepStage, p.stamina]).toEqual(['heavy2', stage, stamina])
  }
  wait(p, wind + active - 1)
  press(p, ['heavy'])
  expect(p.sweepStage).toBe(3)
  expect(p.stamina).toBe(50)
  expect(swings.map((s) => [s.power ?? power, s.area.reach])).toEqual([
    [3, 3.6],
    [3.24, 3.8],
    [4.05, 4.2],
  ])
})

it('잠겼거나 꺼지면 클릭을 보류하지 않고, 켜지면 정확히 6틱 뒤 단일 입력을 실행한다', () => {
  const disabled = player([]).p
  press(disabled, ['heavy'])
  expect(disabled.state).toBe('heavy1')
  const { p } = player(['blood'])
  press(p, ['light'])
  wait(p, 5)
  expect(p.state).toBe('idle')
  wait(p, 1)
  expect(p.state).toBe('light1')
  expect(p.hp).toBe(1000)
})

it.each([0, 6, 7])('두 클릭 사이 %i틱과 혈기 해방 재사용 180틱', (gap) => {
  const { p, sounds } = player(['blood'])
  p.stamina = 4
  p.exhaustUntil = 100
  if (gap === 0) press(p, ['heavy', 'light'])
  else {
    press(p, ['heavy'])
    wait(p, gap - 1)
    press(p, ['light'])
  }
  expect(p.hp).toBe(gap <= 6 ? 900 : 1000)
  if (gap > 6) return
  expect(p.stamina).toBe(100)
  expect(p.exhaustUntil).toBe(0)
  expect(sounds.filter((s) => s === 'blood')).toEqual(['blood'])
  const ready = p.bloodUntil
  p.tick = ready - 2
  press(p, ['light', 'heavy'])
  expect(p.hp).toBe(900)
  press(p, ['light', 'heavy'])
  expect(p.hp).toBe(800)
})

it.each(['heavy3', 'heavy4'] as const)('%s 도중에 탈진을 풀어도 공격이 이어진다', (action) => {
  const { p } = player(['blood'])
  p.set(action)
  wait(p, 60, true)
  const age = p.age,
    attacks = p.pulses
  p.stamina = 0
  p.exhaustUntil = p.tick + 60
  press(p, ['heavy', 'light'])
  expect(p.hp).toBe(900)
  expect(p.exhaustUntil).toBe(0)
  expect(p.stamina).toBeGreaterThan(99)
  expect(p.state).toBe(action)
  expect(p.age).toBe(age + 1)
  expect(p.pulses).toBeGreaterThanOrEqual(attacks)
})

it('혈기 해방은 체력 10% 이하에서 막히며 10%를 넘기면 죽지 않는다', () => {
  const { p } = player(['blood'])
  for (const hp of [70, 100]) {
    p.hp = hp
    press(p, ['light', 'heavy'])
    expect(p.hp).toBe(hp)
    expect(p.bloodUntil).toBe(0)
  }
  p.hp = 101
  press(p, ['light', 'heavy'])
  expect(p.hp).toBe(1)
})

it.each(['grunt', 'armored', 'boss', 'projectile', 'zone', 'dot'] as const)(
  '%s 접촉의 간파 여부',
  (kind) => {
    const g = arena(['insight']),
      p = g.player
    p.set('roll')
    p.age = 4
    if (kind === 'projectile') g.shots.push(new Shot(vec(), 0, 24, 90))
    else if (kind === 'dot')
      g.enemyCombat.addZone({ type: 'fire', radius: 3, duration: 360, damage: 60, friendly: 40 }, vec())
    else if (kind === 'boss') {
      g.spawnBoss('breaker')
      const b = g.boss!
      b.pos = vec(0, -2)
      b.intro = 0
      b.tell(g)
      b.set('active')
    } else {
      const e = new Enemy(501, kind === 'zone' ? 'net' : kind, vec(0, kind === 'zone' ? -8 : -1), 2600)
      g.enemies = [e]
      if (kind === 'zone') {
        e.set('wind')
        e.wind = 48
        e.age = 47
        e.target = vec()
      } else {
        e.set('active')
        e.active = 6
      }
    }
    g.step(neutral())
    expect(p.hp).toBe(p.maxHp)
    expect(p.insightUntil - p.tick).toBe(kind === 'dot' ? -1 : 60)
    expect(g.events.some((e) => e.kind === 'sound' && e.name === 'insight')).toBe(kind !== 'dot')
  },
)

it('간파는 한 구르기에서 갱신되지 않고, 60틱째 첫 스매시의 모든 적에 적용된다', () => {
  const { p, swings, sounds } = player(['insight'])
  p.set('roll')
  p.age = 3
  expect(p.hurt(75, 'strong')).toBe(false)
  const until = p.insightUntil
  wait(p, 4)
  p.hurt(75, 'strong')
  expect(p.insightUntil).toBe(until)
  expect(sounds.filter((s) => s === 'insight')).toEqual(['insight'])
  p.set('idle')
  p.tick = until - 1
  press(p, ['heavy'])
  wait(p, tuning.moves.heavy1.wind)
  expect(swings[0].guaranteedCrit).toBe(true)
  p.random.next = () => 0.99
  for (let n = 0; n < 10; n++) expect(p.rollCrit(swings[0])).toBe(true)
  wait(p, 50)
  press(p, ['heavy'])
  wait(p, tuning.moves.heavy1.wind)
  expect(swings[1].guaranteedCrit).toBe(false)
  p.insightUntil = p.tick - 1
  p.set('idle')
  press(p, ['heavy'])
  wait(p, tuning.moves.heavy1.wind)
  expect(p.rollCrit(swings[2])).toBe(false)
})

it('흑염 각성은 60초 지속, 600초 재사용, 40틱 무적, 반경 6m 밀치기', () => {
  const g = arena(['awaken']),
    p = g.player
  const near = new Enemy(400, 'grunt', vec(0, 6), 1000)
  const far = new Enemy(401, 'grunt', vec(0, 6.1), 1000)
  g.enemies = [near, far]
  g.step({ ...neutral(), pressed: ['awaken'] })
  expect(p.awakenRemainSec).toBe(60)
  expect(p.awakenCooldownSec).toBe(600)
  expect(near.pos.z).toBeGreaterThan(6)
  expect(far.vz).toBe(0)
  wait(p, 39)
  expect(p.invincible).toBe(true)
  wait(p, 1)
  expect(p.invincible).toBe(false)
  wait(p, 3560)
  expect(p.awakened).toBe(false)
  p.tick = p.awakenReadyAt - 2
  press(p, ['awaken'])
  expect(p.awakened).toBe(false)
  wait(p, 1)
  expect(p.awakened).toBe(false)
  press(p, ['awaken'])
  expect(p.awakenRemainSec).toBe(60)
})

it('흑염 상태는 선딜·판정·간격·후딜을 줄이고 반경과 폭, 이동과 소모에 적용된다', () => {
  const { p, swings } = player(['awaken'])
  p.step({ ...neutral(), move: vec(0, 1), pressed: ['awaken'] })
  expect(p.pos.z).toBeCloseTo((tuning.player.speed * 1.15) / 60)
  press(p, ['heavy'])
  expect(p.stamina).toBeCloseTo(100 - 12 * 0.7)
  const heavy = p.timing('heavy1')
  expect(p.attackRate).toBe(1.35)
  wait(p, Math.ceil(heavy.wind / p.attackRate) - 1)
  expect(swings).toHaveLength(0)
  wait(p, 1)
  expect(swings[0].area).toMatchObject({ reach: 3.6 * 1.4, width: 1.4 })
  expect(p.pulseInterval('heavy4')).toBe(16)
  expect(p.rollCost).toBeCloseTo(18 * 0.7)
  p.set('heavy4')
  wait(p, Math.ceil(p.timing('heavy4').wind / p.attackRate), true)
  expect(swings[1].area.reach).toBeCloseTo(3.3 * 1.4)
})

it.each([
  ['short', false],
  ['complete', true],
  ['exhausted', false],
] as const)('선풍 %s 종료와 마무리', (mode, finish) => {
  const { p, swings } = player(['spinFinish'])
  p.set('heavy4')
  const { wind, interval } = tuning.moves.heavy4
  wait(p, wind + interval * 3 - (mode === 'short' ? 2 : 1), true)
  if (mode === 'exhausted') {
    p.stamina = 0
    p.exhaustUntil = p.tick + 60
  }
  press(p, [])
  expect(p.state).toBe(finish ? 'spinFinish' : 'recover')
  if (finish) {
    wait(p, tuning.moves.spinFinish.wind)
    expect(swings.at(-1)).toMatchObject({ attack: 'spinFinish', area: { shape: 'circle', reach: 4.5 } })
    expect(tuning.moves.spinFinish.power).toBe(4.05)
  }
})

it('레벨별 해금, 기술 토글 저장, 출전 중 해금 고정', () => {
  expect([1, 3, 5, 8, 10, 15, 20].map((level) => unlockedSkills(level).length)).toEqual([
    0, 1, 2, 3, 4, 5, 6,
  ])
  const p = createProfile()
  expect(toggleSkill(p, 'blood')).toBe(false)
  p.level = 20
  expect(toggleSkill(p, 'blood')).toBe(true)
  const file = new Map<string, string>()
  const storage = {
    getItem: (k: string) => file.get(k) ?? null,
    setItem: (k: string, v: string) => {
      file.set(k, v)
    },
  }
  saveProfile(storage, p)
  const restored = loadProfile(storage)
  expect(restored.disabledSkills).toEqual(['blood'])
  const g = new Game(44, snapshotBuild(restored))
  toggleSkill(restored, 'blood')
  restored.level = 1
  expect(g.player.unlockedSkills).toEqual(skillKeys.filter((k) => k !== 'blood'))
})

it('봇은 보스전 시작에 각성하고 스태미나가 소진되면 혈기 해방을 쓴다', () => {
  const g = arena(['blood', 'awaken'])
  g.spawnBoss()
  expect(bot(g).pressed).toContain('awaken')
  g.player.stamina = 0
  g.player.hp = 600
  expect(bot(g).pressed).toEqual(['light', 'heavy'])
  g.player.hp = 500
  expect(bot(g).pressed).not.toContain('light')
})

it('지속 공격 중 R을 눌러도 남은 판정 간격이 바로 짧아진다', () => {
  const { p, swings } = player(['awaken'])
  p.set('heavy4')
  wait(p, tuning.moves.heavy4.wind + 3, true)
  expect(swings).toHaveLength(1)
  press(p, ['awaken'], true)
  expect(p.pulseInterval('heavy4')).toBe(16)
  expect(p.state).toBe('heavy4')
  wait(p, 8, true)
  expect(swings).toHaveLength(1)
  wait(p, 1, true)
  expect(swings).toHaveLength(2)
  expect(swings[1].area.reach).toBeCloseTo(3.3 * 1.4)
})

it('물약을 주우면 해당 칸의 수량과 점멸 시점만 바뀐다', () => {
  const g = arena([])
  g.objects.drops.push({ id: 400, pos: vec(), kind: 3 })
  g.step(neutral())
  expect(g.player.potions).toEqual([1, 1, 1, 2])
  expect(g.player.potionFlash).toEqual([0, 0, 0, g.player.tick + 22])
})
