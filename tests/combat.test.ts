import { describe, expect, it } from 'vitest'
import { Player, damage, heavyFor, type Swing } from '../src/combat/player'
import { tuning } from '../src/data/tuning'
import { Random, vec } from '../src/core/math'
import { neutral, type Button } from '../src/core/input'
import { impactStop, releaseTicks } from '../src/combat/impact'
import { Poise } from '../src/combat/poise'
import { overlaps } from '../src/combat/geometry'
const press = (p: Player, key: Button, held = false) => p.step({ move: vec(), pressed: [key], held })
function wait(p: Player, n: number, held = false) {
  for (let i = 0; i < n; i++) p.step({ ...neutral(), held })
}
function attack(chain: number, crit = false) {
  const swings: Swing[] = []
  const r = new Random(7)
  let rolls = 0
  r.next = () => {
    rolls++
    return crit ? 0 : 0.9
  }
  const p = new Player(r, {
    strike: (s) => {
      if (swings.includes(s)) return
      swings.push(s)
      const crit = p.rollCrit(s)
      p.connect(s, crit)
      const stop = impactStop(s.attack, crit, p.attackRate)
      p.impactClock.hold(stop, releaseTicks(stop), p.tick)
    },
  })
  p.chain = chain
  p.chainUntil = 100
  press(p, 'heavy', true)
  return { p, swings, rolls: () => rolls }
}
describe('전투', () => {
  it('평타 단계에 따른 스매시와 연계 시작', () => {
    expect([0, 1, 2, 3, 4].map(heavyFor)).toEqual(['heavy1', 'heavy1', 'heavy2', 'heavy3', 'heavy4'])
    const p = new Player()
    press(p, 'light')
    for (let i = 1; i <= 3; i++) {
      const link = tuning.moves[`light${i}` as 'light1'].link
      wait(p, link - 2)
      press(p, 'light')
      expect(p.chain).toBe(i)
      wait(p, 1)
      expect(p.chain).toBe((i % 4) + 1)
    }
  })
  it('평타 피해 배율은 0.47 / 0.54 / 0.61 / 0.74', () => {
    const { light1, light2, light3, light4 } = tuning.moves
    expect([light1, light2, light3, light4].map((m) => m.power)).toEqual([0.47, 0.54, 0.61, 0.74])
  })
  it('평4 후딜 56틱 동안 평타를 보존하고 끝나는 틱에 평1로 잇는다', () => {
    const p = new Player()
    p.set('light4')
    p.chain = 4
    const { wind, active, recovery } = tuning.moves.light4
    expect(recovery).toBe(56)
    wait(p, wind + active - 1)
    press(p, 'light')
    expect(p.state).toBe('light4')
    wait(p, recovery - 1)
    expect(p.state).toBe('light4')
    wait(p, 1)
    expect(p.state).toBe('light1')
    expect(p.chain).toBe(1)
    expect(p.age).toBe(0)
  })
  it.each([
    ['heavy', 'heavy4'],
    ['roll', 'roll'],
  ] as const)('평4는 %s로만 판정 직후 취소할 수 있다', (key, next) => {
    const p = new Player()
    p.set('light4')
    p.chain = 4
    wait(p, tuning.moves.light4.link - 2)
    press(p, key)
    expect(p.state).toBe('light4')
    p.step({ ...neutral(), pressed: ['light'] })
    expect(p.state).toBe(next)
  })
  it('스태미나 소모, 재생 지연, 탈진', () => {
    const p = new Player()
    p.stamina = 18
    p.lastSpend = 0
    press(p, 'roll')
    expect(p.stamina).toBe(0)
    wait(p, 59)
    expect(p.stamina).toBe(0)
    press(p, 'heavy')
    expect(p.state).toBe('idle')
    expect(p.stamina).toBeGreaterThan(0)
    const b = new Player()
    press(b, 'heavy')
    expect(b.stamina).toBe(88)
    wait(b, 35)
    expect(b.stamina).toBe(88)
    wait(b, 1)
    expect(b.stamina).toBeCloseTo(88 + 25 / 60)
  })
  it.each([3, 4])('지속형 %s 최소 2타, 한 적에 닿는 타격마다 크리 한 번', (chain) => {
    const { p, swings, rolls } = attack(chain)
    wait(p, 85)
    expect(swings).toHaveLength(2)
    expect(rolls()).toBe(2)
    expect(p.state).toBe('idle')
  })
  it('선풍이 스태미나 바닥에서 긴 후딜로 종료', () => {
    const { p } = attack(4)
    p.stamina = 1
    for (let i = 0; i < 100 && p.state === 'heavy4'; i++) wait(p, 1, true)
    expect(p.state).toBe('recover')
    expect(p.recovery).toBe(34)
    expect(p.stamina).toBe(0)
  })
  it('단발 크리 굴림 한 번, 맞는 틱부터 90틱과 타격 멈춤 중 경과', () => {
    const { p, rolls } = attack(2, true)
    wait(p, tuning.moves.heavy2.wind, true)
    expect(p.furyWindowOpen).toBe(true)
    expect(p.furyTicks).toBe(90)
    expect(p.stop).toBe(3)
    wait(p, 2, true)
    expect(p.stop).toBe(1)
    expect(p.furyTicks).toBe(88)
    wait(p, 87, true)
    expect(p.furyWindowOpen).toBe(true)
    wait(p, 1, true)
    expect(p.furyWindowOpen).toBe(false)
    expect(rolls()).toBe(1)
  })
  it('버튼을 놓고 새로 누른 퓨리와 직전 선풍 복귀', () => {
    const { p } = attack(4, true)
    wait(p, tuning.moves.heavy4.wind, true)
    wait(p, 1, true)
    expect(p.state).toBe('heavy4')
    wait(p, 1, false)
    press(p, 'heavy', true)
    wait(p, 1, true)
    expect(p.state).toBe('fury')
    expect(p.chain).toBe(4)
    wait(p, tuning.moves.fury.link + 4 + 1 - 1, true)
    expect(p.state).toBe('fury')
    wait(p, 1, true)
    expect(p.state).toBe('heavy4')
  })
  it('평타 종료 뒤 60틱까지 유지하고 61틱째 초기화', () => {
    const p = new Player()
    press(p, 'light')
    wait(p, tuning.moves.light1.link + tuning.moves.light1.recovery + 60)
    expect(p.chain).toBe(1)
    wait(p, 1)
    expect(p.chain).toBe(0)
  })
  it('평타가 끝나는 틱에 물약을 마셔도 연계 유지 시간은 흐른다', () => {
    const p = new Player()
    press(p, 'light')
    wait(p, tuning.moves.light1.link + tuning.moves.light1.recovery - 1)
    press(p, 'p1')
    expect(p.state).toBe('drink')
    wait(p, 60)
    expect(p.chain).toBe(1)
    wait(p, 1)
    expect(p.chain).toBe(0)
  })
  it('퓨리 시작 후 60틱까지 콤보 단계 유지', () => {
    const { p } = attack(2, true)
    wait(p, tuning.moves.heavy2.wind)
    press(p, 'heavy')
    wait(p, 3)
    expect(p.state).toBe('fury')
    wait(p, 60)
    expect(p.chain).toBe(2)
    wait(p, 1)
    expect(p.chain).toBe(0)
  })
  it.each([
    ['light', 'light3'],
    ['heavy', 'heavy2'],
  ] as const)('평타 종료 60틱째 %s 연계', (key, state) => {
    const p = new Player()
    press(p, 'light')
    wait(p, tuning.moves.light1.link - 1)
    press(p, 'light')
    wait(p, tuning.moves.light2.link + tuning.moves.light2.recovery + 59)
    press(p, key)
    expect(p.state).toBe(state)
  })
  it.each(['light2', 'heavy2', 'fury', 'slam', 'toss', 'recover'] as const)(
    '%s 종료 후 평타·스매시·구르기로 취소',
    (state) => {
      for (const [key, next] of [
        ['light', 'light3'],
        ['heavy', 'heavy2'],
        ['roll', 'roll'],
      ] as const) {
        const p = new Player()
        p.set(state)
        p.chain = 2
        p.chainUntil = 100
        p.recovery = 18
        if (state !== 'recover') {
          const m = tuning.moves[state]
          wait(p, m.wind + m.active - 2)
          press(p, key)
          expect(p.state).toBe(state)
          wait(p, 1)
        } else press(p, key)
        expect(p.state).toBe(next)
        if (key === 'roll') expect(p.chain).toBe(0)
      }
    },
  )
  it('후딜 취소를 끄면 공격이 완전히 끝날 때까지 선입력으로 대기', () => {
    const p = new Player()
    const old = tuning.player.cancelRecovery
    tuning.player.cancelRecovery = false
    try {
      press(p, 'light')
      wait(p, tuning.moves.light1.link - 1)
      press(p, 'roll')
      expect(p.state).toBe('light1')
      wait(p, tuning.moves.light1.recovery - 2)
      press(p, 'roll')
      expect(p.state).toBe('light1')
      wait(p, 1)
      expect(p.state).toBe('roll')
    } finally {
      tuning.player.cancelRecovery = old
    }
  })
  it('구르기 2~31틱 무적', () => {
    const p = new Player()
    press(p, 'roll')
    wait(p, 1)
    expect(p.invincible).toBe(false)
    wait(p, 1)
    expect(p.invincible).toBe(true)
    wait(p, 29)
    expect(p.invincible).toBe(true)
    wait(p, 1)
    expect(p.invincible).toBe(false)
  })
  it('피격 등급과 퓨리 선딜·돌진 무적', () => {
    const p = new Player()
    press(p, 'light')
    p.hurt(3, 'weak')
    expect(p.state).toBe('light1')
    p.hurt(4, 'medium')
    expect(p.state).toBe('flinch')
    wait(p, 20)
    expect(p.state).toBe('idle')
    p.set('fury')
    expect(p.invincible).toBe(true)
    expect(p.hurt(5, 'medium')).toBe(false)
    wait(p, tuning.moves.fury.link - 1)
    expect(p.invincible).toBe(true)
    expect(p.hurt(6, 'strong')).toBe(false)
    expect(p.state).toBe('fury')
    wait(p, 1)
    expect(p.invincible).toBe(false)
    p.hurt(6, 'strong')
    wait(p, 60)
    expect(p.invincible).toBe(true)
    wait(p, 30)
    expect(p.invincible).toBe(false)
  })
  it('피해 범위, 경직 누적과 그로기', () => {
    expect(damage(100, 2, 1.8, 0)).toBeCloseTo(342)
    expect(damage(100, 2, 1.8, 1)).toBeCloseTo(378)
    const g = new Poise()
    g.add(150, 300, 180, 1)
    expect(g.add(150, 300, 180, 2)).toBe(true)
    for (let n = 0; n < 180; n++) g.step(3 + n)
    expect(g.groggy).toBe(0)
  })
  it('부채꼴, 상자, 원, 고리 경계', () => {
    const o = vec(),
      base = { width: 2, reach: 3, angle: 120 }
    expect(overlaps(o, 0, { ...base, shape: 'sector' }, vec(0, -2))).toBe(false)
    expect(overlaps(o, 0, { ...base, shape: 'box' }, vec(1, 3))).toBe(true)
    expect(overlaps(o, 0, { ...base, shape: 'circle' }, vec(-3, 0))).toBe(true)
    expect(overlaps(o, 0, { ...base, shape: 'ring' }, o)).toBe(false)
  })
})
