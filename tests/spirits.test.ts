import {it,expect} from 'vitest'
import { Game } from '../src/core/game'
import { neutral } from '../src/core/input'
import { distance } from '../src/core/math'
import { stages } from '../src/data/stages'
import { Enemy } from '../src/entities/enemy'
import { emptyEquipped,emptyStats } from '../src/progression/equipment'
import { lookTarget } from '../src/combat/objective'
import { combatWarnings, type Warning } from '../src/render/telegraphs'

function encounter(stage:number,d:number,gem=false){
  const g=new Game(114,{greatsword:gem,stats:emptyStats(),equipped:emptyEquipped(),skills:[]},0,stages[stage-1])
  g.start()
  g.player.pos={x:0,z:0}
  g.columns=[]
  const e=new Enemy(g.nextId++,'grunt',{x:0,z:d})
  g.spirits.enlist(e,4)
  g.enemies.push(e)
  g.grid.build(g.enemies)
  g.tick=151
  function step(n=1){
    for(let i=0;i<n;i++){
      g.tick++
      g.stepEnemy(e,true)
    }
  }
  step()
  expect(e.state).toBe('wind')
  const areas:Warning[]=[]
  combatWarnings(g,a=>areas.push(a))
  expect(areas).toHaveLength(1)
  return {g,e,step,warning:areas[0],p:g.player}
}

it('세 전장 정령은 첫 줄 병사 한 자리를 쓰고, 수동 소환·정예·부하에는 관여하지 않는다',()=>{
  for(const stage of stages){
    const g=new Game(257,undefined,0,stage)
    g.start()
    g.step(neutral())
    expect(g.enemies.slice(0,6).filter(e=>e.spirit).map(e=>e.spirit)).toEqual(stage.id===1?[]:[stage.id])
    g.spawn('grunt',1,true)
    expect(g.enemies.at(-1)!.spirit).toBeUndefined()
    const soldier=new Enemy(201,'grunt')
    soldier.mutations.push('swift')
    g.spirits.enlist(soldier,4)
    expect(soldier.spirit).toBeUndefined()
    soldier.mutations.pop()
    soldier.bossSummon=true
    g.spirits.enlist(soldier,4)
    expect(soldier.spirit).toBeUndefined()
  }
})

it('아귀는 표시한 물길을 한 번 관통한다. 도중 기둥에 부딪히면 경직된다',()=>{
  const {g,e,step,p,warning}=encounter(2,5)
  expect(warning.area.shape).toBe('box')
  step(e.wind+28)
  expect(p.hp).toBeCloseTo(p.maxHp-68*g.rules.damage)
  expect(p.pos.z).toBeLessThan(-1)
  expect(e.pos.z).toBeCloseTo(-4)
  const q=encounter(2,5)
  q.g.columns.push({hp:100,pos:{x:0,z:2.2},radius:.8})
  q.step(q.e.wind+22)
  expect(q.e.pos.z).toBeGreaterThan(3)
  expect(q.e.stagger).toBeGreaterThan(0)
  expect(q.p.hp).toBe(q.p.maxHp)
})

it('송곳니는 경고한 착지점을 고수하고, 범위 밖에서는 피해와 감속이 없다',()=>{
  const {e,step,p,warning}=encounter(3,7)
  expect(warning.pos).toEqual(p.pos)
  p.pos.x=3
  step(e.wind)
  expect(distance(e.pos,warning.pos)).toBeCloseTo(0)
  expect(p.hp).toBe(p.maxHp)
  expect(p.moveSlowUntil).toBe(0)
  const q=encounter(3,6)
  q.step(q.e.wind)
  expect(q.p.hp).toBeLessThan(q.p.maxHp)
  expect(q.p.moveSlowUntil).toBeGreaterThan(0)
})

it('젬이 도약을 흡수하면 감속도 발생하지 않는다',()=>{
  const {e,p,step}=encounter(3,6,true)
  step(e.wind-1)
  p.step({...neutral(),pressed:['roll']},0)
  step()
  expect(p.blade!.perfect).toBe(true)
  expect(p.moveSlowUntil).toBe(0)
  expect(p.stamina).toBe(84)
  expect(p.hp).toBe(p.maxHp)
})

it('왕도 폭발은 일반병도 쓰러뜨리고 준비 중 경직으로 끊을 수 있다',()=>{
  const {g,p,e,step}=encounter(4,2)
  const bystander=new Enemy(324,'grunt',{x:2,z:2})
  g.enemies.push(bystander)
  g.grid.build(g.enemies)
  step(e.wind)
  expect(p.hp).toBeLessThan(p.maxHp)
  expect(bystander.hp).toBe(0)
  expect(e.hp).toBe(e.maxHp)
  expect(g.kills).toBe(1)
  const q=encounter(4,2)
  q.step(q.e.wind-2)
  q.e.staggerAttack(20)
  q.step(23)
  expect(q.p.hp).toBe(q.p.maxHp)
})

it('풍뎅이 보상은 1·2막에만 나오며 시간 초과나 중복 처치에 보상을 주지 않는다',()=>{
  const g=new Game(12)
  g.start()
  g.spawnBoss()
  g.kill(g.boss!)
  const t=g.spirits.treasure!
  expect(lookTarget(g)).toBe(t)
  expect(t.countsForGate).toBe(false)
  const gate=g.progress.remaining
  const before=g.groundLoot.length
  g.kill(t)
  g.kill(t)
  expect(g.progress.remaining).toBe(gate)
  expect(g.groundLoot).toHaveLength(before+1)
  expect(g.groundLoot.at(-1)!.item.rarity).toBeGreaterThanOrEqual(2)
  expect(g.fallen.some(f=>f.enemy===t)).toBe(false)
  g.spawnBoss()
  g.kill(g.boss!)
  const second=g.spirits.treasure!
  expect(second).not.toBe(t)
  const drops=g.groundLoot.length
  g.tick=g.spirits.leaveAt
  g.spirits.expire()
  expect(second.hp).toBe(0)
  expect(g.spirits.caught).toBe(false)
  expect(g.groundLoot).toHaveLength(drops)
  expect(lookTarget(g)).toBeUndefined()
  g.spawnBoss()
  g.kill(g.boss!)
  expect(g.cleared).toBe(true)
  expect(g.spirits.treasure).toBe(second)
})
