import { describe, expect, it } from 'vitest'
import { Game } from '../src/core/game'
import { neutral } from '../src/core/input'
import { overlaps } from '../src/combat/geometry'
import { enemies, miniRules } from '../src/data/enemies'
import { tuning } from '../src/data/tuning'
import { Breaker } from '../src/entities/boss/breaker'
import { Enemy } from '../src/entities/enemy'
import { combatWarnings, type Warning } from '../src/render/telegraphs'

function collect(g: Game) {
  const warnings: Warning[] = []
  combatWarnings(g, w => warnings.push(w))
  return warnings
}

describe('전투 데칼의 판정과 표시 틱', () => {
  it('회전된 띠·부채꼴, 원, 중공 고리의 원점과 치수를 판정 값에서 그대로 가져온다', () => {
    const g = new Game(817)
    for (const [id, kind] of ['charger', 'grunt', 'oil'].map((kind, i) => [i, kind] as const)) {
      const e = new Enemy(id, kind as 'charger' | 'grunt' | 'oil', { x: id * 6, z: 3 })
      e.set('wind')
      e.yaw = .63
      e.wind = e.attack!.wind
      e.age = 4
      if (kind === 'oil') e.target = { x: -3, z: 6 }
      g.enemies.push(e)
    }
    const boss = new Breaker(10, { x: 1, z: -3 }, 1)
    boss.waves.push({ pos: boss.pos, radius: 5, wait: 0, hit: false })
    g.bosses.push(boss)
    const [lane, sector, circle, ring] = collect(g)
    for (let i = 0; i < 3; i++) {
      const e = g.enemies[i]
      const w = [lane, sector, circle][i]
      expect(w.pos).toEqual(e.target ?? e.pos)
      expect(w.yaw).toBe(e.yaw)
      expect(w.area).toEqual(g.enemyArea(e))
    }
    expect(ring.area).toEqual({ shape: 'ring', reach: 5, width: tuning.boss.slam.ringWidth, angle: 360 })
    expect(overlaps(ring.pos, ring.yaw, ring.area, ring.pos)).toBe(false)
    expect(overlaps(ring.pos, ring.yaw, ring.area, { x: ring.pos.x + 4.99, z: ring.pos.z })).toBe(true)
  })

  it('실제 보스 예고에서 판정을 거쳐 후딜이 될 때 같은 틱에 표시가 사라진다', () => {
    const g = new Game(817)
    g.start()
    g.enemies.length = 0
    g.god = true
    const b = new Breaker(1, { x: 0, z: 3 }, 1)
    g.bosses.push(b)
    b.intro = 0
    b.mode = 'slam'
    b.tell(g)
    const start = g.tick, wind = b.wind, active = b.active
    for (let i = 0; i <= wind + active; i++) {
      const main = collect(g).find(w => w.area.shape === b.area().shape)
      expect(g.tick).toBe(start + i)
      if (i < wind + active) {
        expect(main?.area).toEqual(b.area())
        expect(main?.active).toBe(i >= wind)
      } else expect(main).toBeUndefined()
      g.step(neutral())
    }
  })

  it('포격·낙석·균열·통·점화의 기존 활성 컬렉션과 45틱 퓨즈를 읽는다', () => {
    const g = new Game(817)
    const gunner = new Enemy(8, 'gunner')
    const pos = { x: 3, z: 9 }, origin = { x: -5, z: 18 }
    const b = new Breaker(4, origin, 1)
    g.bosses.push(b)
    b.marks.push({ pos, yaw: 1.7, area: { shape: 'box', width: 3, reach: 6, angle: 0 }, kind: 'crack', start: 0, wind: 120, due: 120, damage: 0 },
      { pos: origin, yaw: 0, area: { shape: 'circle', width: 0, reach: 2.5, angle: 360 }, kind: 'rock', start: 0, wind: 60, due: 60, damage: 0 })
    g.minis.salvos.set(gunner, { start: 0, fired: 1, cancelled: false, marks: [{ origin, pos, landsAt: 78 }] })
    g.minis.barrels.push({ pos: origin, yaw: 1, left: 3 })
    const enemy = new Enemy(9, 'powder', pos)
    g.enemyCombat.fuses.push({ enemy, until: 60, blast: enemies.powder.attacks[0].ignite! })
    g.tick = 14
    expect(collect(g).map(w => w.area)).toEqual([...b.marks.map(m => m.area), enemies.gunner.attacks[0].area,
      { shape: 'circle', width: 0, angle: 360, reach: miniRules.gunner.blastRadius }])
    g.tick = 15
    expect(collect(g).at(-1)).toMatchObject({ pos, progress: 0, area: { reach: enemies.powder.attacks[0].ignite!.radius } })
    g.tick = 60
    b.stepGround(g)
    expect(collect(g).filter(w => w.tint === 'rock')).toHaveLength(0)
  })
})
