import { expect, it } from 'vitest'
import { Game } from '../src/core/game'
import { neutral } from '../src/core/input'
import { offset } from '../src/core/math'
import { fortress } from '../src/data/stages'
import { tuning } from '../src/data/tuning'
import type { Behemoth } from '../src/entities/boss/behemoth'
import type { Stalker } from '../src/entities/boss/stalker'

// Regression guards for the 2026-12-02 review (docs/REVIEW-2026-12-02.md). Each one fails on the reviewed build.

function duel(boss: 'breaker' | 'stalker' | 'behemoth', ascension = 0) {
  const g = new Game(7, undefined, 0, fortress, ascension)
  g.god = true
  g.spawnBoss(boss)
  const b = g.boss!
  b.intro = 0
  return { g, b }
}
function tally<T extends string>(run: (note: (mode: T) => void) => void) {
  const count = new Map<T, number>()
  run((mode) => count.set(mode, (count.get(mode) ?? 0) + 1))
  const total = [...count.values()].reduce((a, n) => a + n, 0)
  return { count, total, share: (mode: T) => (count.get(mode) ?? 0) / Math.max(1, total) }
}

/** Ten minutes against a hero who stands still, or one who steps back out to `gap` metres every four seconds. */
function fight(boss: 'stalker' | 'behemoth', ascension: number, gap?: number) {
  const { g, b } = duel(boss, ascension)
  g.player.pos = offset(b.pos, b.yaw, 5)
  return tally<string>((note) => {
    for (let n = 0; n < 36000; n++) {
      g.tick++
      if (gap && n % 240 === 0 && b.state !== 'active') g.player.pos = offset(b.pos, b.yaw, gap)
      const fresh = b.state !== 'wind'
      b.step(g)
      if (fresh && b.state === 'wind') note((b as Behemoth | Stalker).mode)
    }
  })
}

it('거수는 포효만 되풀이하지 않고, 물러서는 상대에게 돌진을 쓴다', () => {
  // Reviewed build: the roar was 57% (still hero) and 53% (hero stepping out) of all attacks, and it never charged
  // inside 9 m. Measured now: 14% still; against a hero stepping out the charge comes more often than the roar.
  const still = fight('behemoth', 0), kiting = fight('behemoth', 0, 7.5)
  expect(still.share('bellow')).toBeLessThan(0.3)
  expect(kiting.share('bellow')).toBeLessThan(0.35)
  expect(kiting.count.get('rush') ?? 0).toBeGreaterThan(kiting.count.get('bellow') ?? 0)
})

it('거수 뒤에 붙어 있으면 뒷발차기가 나온다', () => {
  const { g, b } = duel('behemoth')
  const beast = b as Behemoth
  const seen = tally<string>((note) => {
    for (let n = 0; n < 18000; n++) {
      g.tick++
      // Slip behind the hindquarters each time the beast finishes an attack; the reviewed build never kicked.
      if (beast.state === 'rest' && beast.age === 0) g.player.pos = offset(beast.pos, beast.yaw + Math.PI, 3.5)
      const fresh = beast.state !== 'wind'
      beast.step(g)
      if (fresh && beast.state === 'wind') note(beast.mode)
    }
  })
  expect(seen.count.get('kick') ?? 0).toBeGreaterThan(5)
})

it('추적자의 단검 부채는 승천 20에서도 스쳐 베기보다 자주 나오지 않는다', () => {
  // Reviewed build: daggers were 51% of attacks against a hero stepping out to 7 m (150 fans to 81 passes).
  // Measured now: 30% (81 fans, 81 passes); against a hero who stays in reach they almost never come out.
  const still = fight('stalker', 20), kiting = fight('stalker', 20, 7)
  expect(still.share('knives')).toBeLessThan(0.05)
  expect(kiting.share('knives')).toBeLessThan(0.35)
  expect(kiting.count.get('knives')!).toBeLessThanOrEqual(kiting.count.get('pass')!)
})

it('넘어진 직후 구르기를 누르면 바로 일어나고(낙법), 놓치면 누워 있는 동안 무적이다', () => {
  const p = new Game(3).player
  p.hurt(100, 'strong')
  expect([p.state, p.invincible]).toEqual(['down', true])
  p.step({ ...neutral(), pressed: ['roll'] })
  expect(p.state).toBe('roll')

  const late = new Game(3).player
  late.hurt(100, 'strong')
  for (let n = 0; n <= tuning.player.techWindow; n++) late.step(neutral())
  for (let n = 0; n < 20; n++) late.step({ ...neutral(), pressed: ['roll'] })
  expect([late.state, late.invincible]).toEqual(['down', true])
})

it('움찔은 12틱부터 구르기로 끊을 수 있다', () => {
  const p = new Game(3).player
  p.hurt(100, 'medium')
  let ticks = 0
  while (p.state === 'flinch' && ticks < 40) {
    p.step({ ...neutral(), pressed: ['roll'] })
    ticks++
  }
  // Mashing roll from the first tick gets out at tick 12-13, not at the end of the 20-tick flinch.
  expect(p.state).toBe('roll')
  expect(ticks).toBeGreaterThanOrEqual(tuning.player.flinchRoll)
  expect(ticks).toBeLessThanOrEqual(tuning.player.flinchRoll + 1)
})
