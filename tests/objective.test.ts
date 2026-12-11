import { expect, it } from 'vitest'
import { approachPoint, bearing, lookTarget } from '../src/combat/objective'
import { Game } from '../src/core/game'
import { distance, offset, vec } from '../src/core/math'
import { neutral } from '../src/core/input'
import { makeColumns, walkable } from '../src/world/obstacles'

it('방향 표시는 앞, 오른쪽, 뒤와 ±π 경계를 상대 방위로 표시한다', () => {
  for (const yaw of [0, 1, Math.PI, -Math.PI + .01, 35]) {
    for (const angle of [-3.1, -.5, 0, Math.PI / 2, 3.05])
      expect(bearing(vec(), yaw, offset(vec(), yaw - angle, 17))).toBeCloseTo(angle)
  }
})

it('벽을 보고 있더라도 중간보스가 기둥 안에 생기거나 성 밖에 나오지 않는다', () => {
  const columns = makeColumns()
  for (let n = 0; n < 80; n++) {
    const yaw = n * Math.PI / 40
    for (const player of [vec(), offset(vec(), yaw, 44)]) {
      const pos = approachPoint(player, yaw, 1, columns)!
      expect(walkable(pos, 1.2, columns)).toBe(true)
      expect(distance(player, pos)).toBeLessThanOrEqual(15.001)
    }
  }
})

it('한 명의 포격 기술자를 찾아가면 기력이 회복되고, 방치해도 다음 문 이후 졸개가 쌓이지 않는다', () => {
  const game = new Game(101)
  game.god = true
  game.start()
  game.roster.acts[0].minis = ['gunner']
  while (game.progress.remaining > 0) game.progress.normalDeath(game.tick)
  game.step(neutral())
  const target = game.progress.mini!
  expect(target.kind).toBe('gunner')
  expect(Math.abs(bearing(game.player.pos, game.cameraYaw, target.pos))).toBeLessThan(.7)
  expect(lookTarget(game)).toBe(target)
  for (const enemy of game.normalEnemies) game.kill(enemy)
  while (game.progress.remaining > 0) game.progress.normalDeath(game.tick)
  for (let i = 0; i < 1100; i++) game.step(neutral())
  expect(game.normalEnemies.length).toBeLessThanOrEqual(16)
  game.player.stamina = 1
  game.kill(target)
  expect(game.player.stamina).toBeCloseTo(36)
  expect(lookTarget(game)).toBeUndefined()
})
