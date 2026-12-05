import { expect, it } from 'vitest'
import { Game } from '../src/core/game'
import { neutral } from '../src/core/input'
import { tuning } from '../src/data/tuning'
it('부서진 기둥은 토막 둘, 들기 30틱, 구르면 내려놓기', () => {
  const g = new Game()
  g.objects.column(0, 600, 0)
  expect(g.standing.length).toBe(9)
  const parts = g.objects.items.filter((o) => o.kind === 'fragment')
  expect(parts.length).toBe(2)
  const p = g.player
  p.pos = { ...parts[0].pos }
  p.step({ ...neutral(), pressed: ['use'] })
  for (let i = 0; i < 30; i++) p.step(neutral())
  expect(p.carrying).toBe(true)
  p.step({ ...neutral(), pressed: ['roll'] })
  expect(parts[0].alive).toBe(true)
  expect(p.carrying).toBe(false)
})
it('물약 24틱 이전 취소, 36틱 완료, 네 가지 효과', () => {
  const p = new Game().player
  p.hp = 100
  p.step({ ...neutral(), pressed: ['p1'] })
  p.step({ ...neutral(), pressed: ['roll'] })
  expect(p.potions[0]).toBe(1)
  for (let k = 0; k < 4; k++) {
    p.set('idle')
    p.step({ ...neutral(), pressed: [(['p1', 'p2', 'p3', 'p4'] as const)[k]] })
    for (let i = 0; i < 36; i++) p.step(neutral())
    expect(p.potions[k]).toBe(0)
    if (k === 0) expect(p.hp).toBe(450)
    if (k === 1) expect(p.healUntil).toBeGreaterThan(p.tick)
    if (k === 2) expect(p.stamina).toBe(p.maxStamina)
    if (k === 3) expect(p.boostUntil).toBeGreaterThan(p.tick)
  }
  expect(tuning.props.maxStock).toBe(3)
})
