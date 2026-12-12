import { expect, it } from 'vitest'
import { neutral } from '../src/core/input'
import { Game, bot } from '../src/core/game'
import { population, spawnPoint } from '../src/director/director'
import { Random, vec, distance } from '../src/core/math'
it('처음 여섯 선발대만 시야 안에 가깝게 배치하고 기존 총원과 충돌 반경을 지킨다', () => {
  for (const seed of [817,83,32,257,1564]) {
    const g = new Game(seed)
    g.start()
    g.step(neutral())
    const vanguard=g.enemies.filter(e=>distance(e.pos,g.player.pos)<10)
    expect(g.enemies).toHaveLength(population(0))
    expect(vanguard).toHaveLength(6)
    for (const e of vanguard) {
      expect(e.kind).toBe('grunt')
      expect(e.pos.z).toBeGreaterThan(5)
      expect(e.attackNotBefore).toBe(144)
      for(const c of g.standing) expect(distance(c.pos,e.pos)).toBeGreaterThan(c.radius+e.radius)
    }
  }
})
it('생성 해금, 상한, 화면 밖 거리', () => {
  expect(population(44)).toBe(47)
  expect(population(90, 4)).toBe(86)
  expect(population(999)).toBe(140)
  const r = new Random(1)
  for (let i = 0; i < 90; i++) {
    const p = spawnPoint(vec(), 0, r, (v) => v.z > 0)!
    expect(distance(p, vec())).toBeGreaterThanOrEqual(22)
    expect(distance(p, vec())).toBeLessThanOrEqual(30)
    expect(p.z).toBeLessThanOrEqual(0)
  }
})
it('고정 시드 봇 7200틱 전투와 동시 공격 제한', () => {
  const g = new Game(44)
  g.start()
  g.god = true
  let peak = 0
  const attacks = new Set<string>()
  for (let i = 0; i < 7200; i++) {
    g.step(bot(g))
    attacks.add(g.player.state)
    peak = Math.max(
      peak,
      g.enemies.filter((e) => e.kind === 'grunt' && ['wind', 'active'].includes(e.state)).length,
    )
  }
  expect(g.tick).toBe(7200)
  expect(g.kills).toBeGreaterThan(0)
  expect(peak).toBeLessThanOrEqual(6)
  expect(attacks.has('dashSmash')).toBe(true)
  expect(attacks.has('heavy4')).toBe(true)
  expect(attacks.has('fury')).toBe(true)
})
