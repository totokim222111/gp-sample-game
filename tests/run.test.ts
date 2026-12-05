import { expect, it } from 'vitest'
import { Game, bot } from '../src/core/game'
import { neutral } from '../src/core/input'
import { Player, type Swing } from '../src/combat/player'
import { Enemy } from '../src/entities/enemy'
import { vec } from '../src/core/math'
import { best, record } from '../src/progression/run'
import { tuning } from '../src/data/tuning'

it('자동 조작으로 처치 수 문을 열고 보스를 처치하면 막이 넘어가며 기둥이 복구된다', () => {
  const g = new Game(83)
  g.god = true
  g.start()
  let mini = false,
    ranged = false
  while (!g.boss && g.tick < 60_000) {
    g.step(bot(g))
    mini ||= g.enemies.some((e) => e.definition?.role === 'mini')
    const { thrower, net, oil } = g.counts()
    ranged ||= thrower + net + oil > 0
  }
  expect(mini && ranged).toBe(true)
  const b = g.boss!
  expect(b.maxHp).toBe(b.stats.hp)
  g.grid.build([b])
  g.objects.column(0, 600, 0)
  b.hp = 1
  const xp = g.xpGained
  g.groundLoot = []
  g.strike({
    attack: 'fury',
    id: 5,
    hit: new Set(),
    connected: false,
    area: { shape: 'circle', reach: 1, width: 0, angle: 0 },
    guaranteedCrit: true,
    origin: { ...b.pos },
    yaw: 0,
  })
  expect(g.bossKills).toBe(1)
  expect(g.act).toBe(2)
  expect(g.standing).toHaveLength(10)
  expect(g.events.some((e) => e.kind === 'bossDeath')).toBe(true)
  expect(g.xpGained - xp).toBe(300)
  expect(g.groundLoot).toHaveLength(2)
  expect(g.groundLoot.every((drop) => drop.item.rarity >= 1)).toBe(true)
  expect(g.phase).toBe('play')
  g.player.hp = 0
  g.step(neutral())
  expect(g.phase).toBe('result')
  expect(record(g).time).toBe(Math.floor(g.tick / 60))
})
it('기록 항목별 최고', () => {
  expect(best({ time: 1, kills: 2, bosses: 3, hit: 4, spin: 5 }, { kills: 12, spin: 2 })).toEqual({
    time: 1,
    kills: 12,
    bosses: 3,
    hit: 4,
    spin: 5,
  })
})
it('장비는 접근한 틱에 획득되고 전투는 계속된다', () => {
  const g = new Game(5)
  g.start()
  g.dropLoot(vec(2, 1), 1)
  g.step(neutral())
  expect(g.groundLoot).toHaveLength(1)
  g.player.pos = vec(2, 1)
  g.step(neutral())
  expect(g.groundLoot).toHaveLength(0)
  expect(g.loot).toHaveLength(1)
  expect(g.events).toContainEqual({ kind: 'loot', item: g.loot[0] })
  expect(g.events).toContainEqual({ kind: 'sound', name: 'loot' })
  expect(g.phase).toBe('play')
})
it.each(['light1', 'heavy2', 'heavy4', 'fury', 'slam', 'toss'] as const)(
  '%s는 적별 크리, 휘두름 연출과 퓨리는 한 번',
  (attack) => {
    const g = new Game()
    g.objects.items = []
    g.columns = []
    const actors = [1, 2, 3, 8].map((z, i) => new Enemy(90 + i, 'armored', vec(0, z), 2600))
    g.grid.build(actors)
    let rolls = 0
    const sequence = [0.99, 0.01, 0.02, 0.5, 0.5, 0.5, 0.01, 0.5]
    g.player.random.next = () => sequence[rolls++]
    const s: Swing = {
      attack,
      id: 9,
      hit: new Set(),
      connected: false,
      area: { shape: 'circle', reach: 4, width: 0, angle: 360 },
      origin: vec(),
      yaw: 0,
    }
    g.strike(s)
    expect(rolls).toBe(6)
    expect(g.events.filter((e) => e.kind === 'hit').map((e) => [e.id, e.crit])).toEqual([
      [90, false],
      [91, true],
      [92, true],
    ])
    expect(g.events.filter((e) => e.kind === 'sound' && e.name === 'crit')).toHaveLength(1)
    const smash = attack === 'heavy2' || attack === 'heavy4'
    if (smash) expect(g.player.stop).toBe(attack === 'heavy2' ? 10 : 5)
    expect(g.player.furyWindowOpen).toBe(smash)
    const fury = g.player.furyUntil
    g.player.tick += 5
    g.player.stop = 0
    s.area.reach = 10
    g.strike(s)
    expect(rolls).toBe(8)
    expect(s.hit.size).toBe(4)
    expect(g.player.stop).toBe(0)
    expect(g.player.furyUntil).toBe(fury)
    expect(g.events.filter((e) => e.kind === 'sound' && e.name === 'crit')).toHaveLength(1)
    g.strike(s)
    expect(rolls).toBe(8)
  },
)
it('첫 타격이 일반이어도 후속 틱의 첫 크리가 퓨리 창을 연다', () => {
  const g = new Game()
  g.columns = []
  g.objects.items = []
  g.grid.build([new Enemy(41, 'grunt', vec(0, 1), 2600), new Enemy(42, 'grunt', vec(0, 5), 2600)])
  const roll = [0.99, 0.5, 0.01, 0.5]
  g.player.random.next = () => roll.shift()!
  const s: Swing = {
    attack: 'heavy2',
    id: 9,
    hit: new Set(),
    connected: false,
    area: { shape: 'circle', reach: 3, width: 0, angle: 360 },
    origin: vec(),
    yaw: 0,
  }
  g.strike(s)
  expect(g.player.furyWindowOpen).toBe(false)
  expect(g.player.stop).toBe(0)
  g.player.stop = 0
  g.player.tick += 10
  s.area.reach = 6
  g.strike(s)
  expect(g.player.furyTicks).toBe(90)
  expect(g.player.stop).toBe(3)
})
it('헛친 스매시는 퓨리를 열지 않고 공중 선입력은 크리 뒤 새 입력이 아니다', () => {
  const p = new Player()
  let rolls = 0
  p.random.next = () => ++rolls
  p.step({ ...neutral(), held: true, pressed: ['heavy'] })
  for (let i = 0; i < 14; i++) p.step({ ...neutral(), held: true })
  expect(p.swing?.critical).toBeUndefined()
  expect(rolls).toBe(0)
  expect(p.furyWindowOpen).toBe(false)
})
it('기물 던지기는 첫 충돌 지점에서 적을 맞히고 기물이 사라진다', () => {
  const g = new Game(),
    rock = g.objects.items.find((o) => o.kind === 'rock')!,
    p = g.player
  rock.pos = vec()
  g.objects.beginLift()
  g.objects.lift()
  const e = new Enemy(88, 'armored', vec(0, 4), 2600)
  g.grid.build([e])
  p.step({ ...neutral(), pressed: ['light'] })
  for (let i = 0; i < tuning.moves.toss.wind; i++) p.step(neutral())
  expect(g.objects.thrown).toHaveLength(1)
  for (let i = 0; i < 30; i++) g.objects.step()
  expect(g.objects.thrown).toHaveLength(0)
  expect(e.hp).toBeLessThan(2100)
  expect(p.carrying).toBe(false)
})
it('피격 멈춤 중에도 다른 적, 탄, 생성 시계는 진행', () => {
  const g = new Game()
  g.start()
  g.player.stop = 7
  const e = new Enemy(100, 'grunt', vec(5, 5))
  g.enemies = [e]
  g.step(neutral())
  expect(e.age).toBe(1)
  expect(g.tick).toBe(1)
  expect(g.player.age).toBe(0)
})
