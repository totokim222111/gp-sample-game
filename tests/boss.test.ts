import { expect, it } from 'vitest'
import { Game } from '../src/core/game'
import { vec } from '../src/core/math'
it('네 패턴의 예고·판정·후딜 및 세 번째 느린 박자', () => {
  const g = new Game()
  g.god = true
  g.spawnBoss('breaker')
  const b = g.boss!
  b.intro = 0
  b.pos = vec(0, 2)
  const tells: number[] = []
  for (let n = 0; n < 6000; n++) {
    g.tick++
    b.step(g)
    if (b.state === 'wind' && b.age === 0) tells.push(b.wind)
    if (tells.length >= 12 && b.breath) g.player.pos = vec(0, -7)
    if (tells.includes(54)) break
  }
  // Melee swings are a seeded pick (no fixed cycle), so check the vocabulary and the rules instead of an order.
  const melee = tells.slice(0, tells.indexOf(54))
  expect(new Set(melee)).toEqual(new Set([48, 60, 40, 30, 66]))
  expect(tells.at(-1)).toBe(54)
  const openers = melee.filter((w, i) => w !== 30 && w !== 66 || melee[i - 1] !== (w === 30 ? 40 : 30))
  for (let i = 1; i < openers.length; i++) expect(openers[i]).not.toBe(openers[i - 1])
})
it('2국면 증원·이중 고리·기둥 돌진 그로기', () => {
  const g = new Game()
  g.spawnBoss('breaker')
  const b = g.boss!
  b.intro = 0
  b.hp = b.maxHp / 2
  for (let i = 0; i < 90; i++) b.step(g)
  expect(g.enemies.length).toBe(12)
  b.mode = 'slam'
  b.tell(g)
  expect(b.wind).toBe(51)
  b.set('active')
  b.impact(g)
  expect(b.waves.length).toBe(2)
  const c = g.columns[0]
  b.pos = { x: c.pos.x, z: c.pos.z - 2 }
  b.yaw = 0
  b.mode = 'charge'
  b.set('active')
  b.impact(g)
  expect(c.hp).toBe(0)
  expect(b.poise.groggy).toBe(120)
})
