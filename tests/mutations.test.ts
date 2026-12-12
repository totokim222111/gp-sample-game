import { expect, it, vi } from 'vitest'
import { Game } from '../src/core/game'
import { neutral } from '../src/core/input'
import { vec } from '../src/core/math'
import { Enemy } from '../src/entities/enemy'
import { fortress } from '../src/data/stages'
import { tuning } from '../src/data/tuning'
import { mutationKeys } from '../src/combat/mutations'

function arena(n=12) {
  const g = new Game(123,undefined,0,fortress,n)
  g.director.step = ()=>{}
  g.god=true
  g.start()
  return g
}
const ordinary=(g: Game,x=2)=>{
  const e=new Enemy(g.nextId++,'grunt',vec(x,2),500)
  g.enemies.push(e)
  return e
}
it('승천별 정예 비율과 중간보스, 중복 금지 및 같은 시드 재현',()=>{
  for(const tier of [0,2,3,7,12,20]){
    const g=arena(tier)
    const twins=arena(tier)
    const max=tier>=12?2:1
    let count=0, doubles=0
    const found=new Set()
    for(let i=0;i<3000;i++){
      const a=new Enemy(i,'grunt'), b=new Enemy(i,'grunt')
      g.mutations.roll(a)
      twins.mutations.roll(b)
      expect(a.mutations).toEqual(b.mutations)
      if (!a.elite) continue
      expect(a.mutations.length).toBeLessThanOrEqual(max)
      expect(new Set(a.mutations).size).toBe(a.mutations.length)
      count++
      if(a.mutations.length===2)doubles++
      for(const key of a.mutations)found.add(key)
    }
    expect(count/3000).toBeCloseTo(tier>=12?.15:tier>=3?.05:0,1)
    expect(doubles>0).toBe(tier>=12)
    if(tier>=3)expect(found.size).toBe(mutationKeys.length)
    const mini=new Enemy(4000,'gunner')
    g.mutations.roll(mini)
    expect(mini.elite).toBe(tier>=7)
  }
})
it('수호는 자신 제외 6m, 중첩해도 피해가 절반이고 사망하면 풀린다',()=>{
  const g=arena()
  const e=ordinary(g,0), a=ordinary(g,5), b=ordinary(g,6.1)
  g.mutations.add(e,'ward')
  g.grid.build(g.enemies)
  g.mutations.prepare()
  expect([e.incoming,a.incoming,b.incoming]).toEqual([1,.5,1])
  const other=ordinary(g,0)
  g.mutations.add(other,'ward')
  g.grid.build(g.enemies)
  g.mutations.prepare()
  g.enemyCombat.blast(a.pos,{radius:.2,damage:0,friendly:50})
  expect(a.hp).toBe(475)
  g.kill(e)
  g.kill(other)
  g.mutations.prepare()
  expect(a.incoming).toBe(1)
})
it('재생은 마지막 피해 후 3초 지연되고 초당 10%를 넘지 않는다',()=>{
  const g=arena(), e=ordinary(g)
  g.mutations.add(e,'mend')
  g.grid.build(g.enemies)
  g.tick=174
  g.enemyCombat.blast(e.pos,{radius:1,damage:0,friendly:120})
  g.tick+=179
  g.mutations.prepare()
  expect(e.hp).toBe(380)
  for(let i=0;i<60;i++){g.tick++;g.mutations.prepare()}
  expect(e.hp).toBeCloseTo(430)
  for(let i=0;i<120;i++)g.mutations.prepare()
  expect(e.hp).toBe(500)
})
it('강인은 추가 체력이 겹치지 않고 폭발로 날아가지 않으며 신속은 5틱에 7틱 행동한다',()=>{
  const g=arena(), e=ordinary(g)
  g.mutations.add(e,'iron')
  g.mutations.add(e,'iron')
  g.mutations.add(e,'swift')
  expect(e.maxHp).toBe(1500)
  expect(e.canBePushedAside).toBe(false)
  g.grid.build(g.enemies)
  g.enemyCombat.blast(e.pos,{radius:1,damage:0,friendly:120},true)
  expect([e.vx,e.vy,e.vz]).toEqual([0,0,0])
  expect(Array.from({length:5},()=>e.actionTicks()).reduce((a,b)=>a+b)).toBe(7)
  const x=e.pos.x
  g.walkEnemy(e,Math.PI/2,6)
  expect(e.pos.x-x).toBeCloseTo(.14)
})
it('분열은 작아진 병사 둘만 낳고 재분열하지 않는다. 모두 문 처치로 센다',()=>{
  const g=arena(), e=ordinary(g)
  g.mutations.add(e,'split')
  const before=g.progress.remaining
  g.kill(e)
  expect(g.normalEnemies).toHaveLength(2)
  for(const child of g.normalEnemies){
    expect(child.size).toBeLessThan(1)
    expect(child.elite).toBe(false)
    expect(child.radius).toBeLessThan(e.radius)
    g.mutations.add(child,'split')
    g.kill(child)
  }
  expect(g.normalEnemies).toHaveLength(0)
  expect(g.progress.remaining).toBe(before-3)
})
it('분열은 일반병 상한과 보스 동반병 소멸 규칙을 지킨다',()=>{
  const g=arena(), e=ordinary(g)
  g.mutations.add(e,'split')
  for(let i=1;i<tuning.director.cap;i++) ordinary(g)
  g.kill(e)
  expect(g.normalEnemies.length).toBe(tuning.director.cap)
  const escort=ordinary(g)
  escort.bossSummon=true
  g.mutations.add(escort,'split')
  g.kill(escort)
  expect(g.normalEnemies.length).toBe(tuning.director.cap)
})
it('폭발은 사망 후 120틱에 한 번만 일어나며 드롭 확률은 10배, 점수는 5배다',()=>{
  const g=arena(), e=ordinary(g,12)
  g.mutations.add(e,'blast')
  const ref=arena()
  const base=vi.spyOn(ref,'dropLoot')
  const bonus=vi.spyOn(g,'dropLoot')
  ref.kill(ordinary(ref))
  g.kill(e)
  g.kill(e)
  expect(bonus).toHaveBeenCalledTimes(1)
  expect(bonus.mock.calls[0][1]).toBeCloseTo(base.mock.calls[0][1]*10)
  expect(g.score.kills).toBeCloseTo(ref.score.kills*5)
  expect(g.enemyCombat.fuses).toHaveLength(1)
  for(let i=0;i<119;i++)g.step(neutral())
  expect(g.enemyCombat.fuses).toHaveLength(1)
  g.step(neutral())
  expect(g.enemyCombat.fuses).toHaveLength(0)
  expect(g.events.filter(e=>e.kind==='blast'&&e.radius===3)).toHaveLength(1)
  g.step(neutral())
  expect(g.events.some(e=>e.kind==='blast')).toBe(false)
})
