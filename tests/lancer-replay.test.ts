import { createHash } from 'node:crypto'
import { expect, it } from 'vitest'
import { Game, bot } from '../src/core/game'

it('시드 817의 12,660틱 전투와 처치 수 문 진행이 재현된다',()=>{
  const game=new Game(817)
  game.god=true
  game.start()
  const hash=createHash('sha256')
  for(let tick=0;tick<12660;tick++){
    game.step(bot(game))
    const p=game.player
    hash.update(JSON.stringify([game.tick,p.pos,p.age,p.state,p.stamina,p.stop,p.impactClock.slow,game.kills,
      [...game.enemies,...game.bosses].map(e=>[e.id,e.hp,e.pos,e.age,e.state,e.stop,e.impactClock.slow,
        e.stagger,e.staggerImmuneUntil,e.poise.groggy,e.armorDisabledUntil]),game.events]))
  }
  // A2 changes combat timing through target-based stops, stagger immunity and armor breaks.
  // 2026-12-02 review fixes: knockdown immunity and tech roll, flinch roll-out, figure-eight as a groggy finisher,
  // half-rate sustained upkeep, seeded breaker picks, armour-tally decay, behemoth/stalker cooldowns, crowd dismissal.
  // 2026-12-05: slower hero (walk 6 → 5.2, dash 10 → 9 m/s) for the closer camera.
  // 2026-12-10: one running pace (9 m/s) with no stamina cost, no dash state, fury follows the move input.
  expect(hash.digest('hex')).toBe('a7fa9886dc416df6159a2cd02eabaa72f007028903ddb032861963bdd00deee2')
})

