import { createHash } from 'node:crypto'
import { expect, it } from 'vitest'
import { Game, bot } from '../src/core/game'

it('시드 817의 12,660틱 전투와 처치 수 문 진행이 재현된다',()=>{
  const game=new Game(817)
  game.god=true
  game.start()
  const hash=createHash('sha256')
  let firstActKeepers=0
  for(let tick=0;tick<12660;tick++){
    game.step(bot(game))
    if(game.act===1)firstActKeepers=Math.max(firstActKeepers,game.progress.defeated)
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
  // 2026-12-12: visible gate approaches, objective priority, reduced reinforcements and stamina on takedown.
  // Guaranteed first rare drop per act and seeded relics are included in loot events.
  // Front rank in sight on deployment. It may approach but cannot initiate attacks before tick 144.
  // Front-loaded roll travel, timed counters and an earlier restart after a confirmed fourth hit.
  // The old prop slot 14 spawned inside a standing pillar. Resolving occupied slots changes the debris hits.
  // Boss introductions now interrupt nearby soldiers and protect the player while the camera is forced.
  // Move the breakable jar in slot 18 beside the initial line of sight. Its blast changes the fight.
  // Pair kills and returning counters advance gates faster. A lighter escort
  // leaves a route to defeat the first boss and enter act two by this tick.
  expect(firstActKeepers).toBe(3)
  expect(game.kills).toBe(219)
  expect(game.bossKills).toBe(1)
  expect(game.act).toBe(2)
  expect(game.progress.defeated).toBe(0)
  expect(hash.digest('hex')).toBe('f17e2095889f558fcaee4f9e907e4bc2ef6c51b15a89d75f322d9869e28ccd73')
})

