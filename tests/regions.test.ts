import {it,expect} from 'vitest'
import {Game} from '../src/core/game'
import {neutral} from '../src/core/input'
import {stages} from '../src/data/stages'
import type {BossId} from '../src/data/bosses'
import type {EnemyKind} from '../src/data/enemies'
import {combatWarnings,type Warning} from '../src/render/telegraphs'
import {distance} from '../src/core/math'
import {emptyEquipped,emptyStats} from '../src/progression/equipment'

function duel(stage:number,type:BossId='breaker',gem=false,ascension=0){
  const g=new Game(29,{greatsword:gem,stats:emptyStats(),equipped:emptyEquipped(),skills:[]},0,stages[stage-1],ascension)
  g.start()
  g.columns=[]
  g.spawnBoss(type)
  const b=g.boss!
  const p=g.player
  p.pos={x:0,z:0}
  b.pos={x:0,z:7}
  b.intro=0
  g.grid.build([b])
  return {g,b,p,r:g.regions}
}
it('수로의 급류는 기둥에서 끊기며 표시한 곳에서만 피해를 준다',()=>{
  const {g,b,p,r}=duel(2)
  g.columns.push({pos:{x:0,z:4},radius:.95,hp:2500})
  expect(r.cast(b)).toBe(true)
  const warnings:Warning[]=[]
  combatWarnings(g,w=>warnings.push(w))
  expect(warnings).toHaveLength(r.marks.length)
  expect(warnings[0].area).toBe(r.marks[0].area)
  expect(r.marks[0].area.reach).toBeLessThan(3)
  g.tick=r.marks[0].due
  r.step()
  expect(p.hp).toBe(p.maxHp)
  expect(r.after).toHaveLength(1)
  const q=duel(2)
  q.r.cast(q.b)
  q.g.tick=q.r.marks[0].due
  q.r.step()
  expect(q.p.hp).toBeLessThan(q.p.maxHp)
  expect(q.p.pos.z).toBeLessThan(-1.5)
})

it('동시에 교차하는 공격에 맞아도 한 번만 피해를 받는다. 막아내면 밀려나지 않는다',()=>{
  const {g,b,p,r}=duel(2,'stalker',true)
  r.cast(b)
  r.marks[1].due=r.marks[0].due
  g.tick=r.marks[0].due
  p.step({...neutral(),pressed:['roll']},0)
  const before={...p.pos}
  r.step()
  expect(p.blade!.perfect).toBe(true)
  expect(p.hp).toBe(p.maxHp)
  expect(p.pos).toEqual(before)
  expect(r.after.length).toBe(2)
  expect(r.owner).toBeUndefined()
})

it('빙창은 착지 위치가 바뀌지 않고, hit-stop 동안 예고와 판정도 함께 멈춘다',()=>{
  const {g,b,p,r}=duel(3,'stalker')
  r.cast(b)
  p.pos.x=9
  const m=r.marks[0],due=m.due
  expect(m.pos.x).toBe(0)
  g.tick=6
  b.impactClock.hold(10,0,g.tick)
  const ratio=r.progressOf(m)
  for(let i=0;i<10;i++)g.step(neutral())
  expect(m.due).toBe(due+10)
  expect(r.progressOf(m)).toBeCloseTo(ratio)
  g.tick=m.due
  r.step()
  expect(p.hp).toBe(p.maxHp)
  const q=duel(3)
  q.r.cast(q.b)
  q.g.tick=q.r.marks[0].due
  q.r.step()
  expect(q.p.moveSlowUntil).toBeGreaterThan(q.p.tick)
})

it('용암은 안쪽과 바깥쪽을 번갈아 노린다. 안으로 들어가면 외곽 불길을 피한다',()=>{
  const {g,b,p,r}=duel(4)
  r.cast(b)
  expect(r.marks.map(m=>m.area.shape)).toEqual(['circle','ring'])
  p.pos.x=4.8
  g.tick=r.marks[0].due
  r.step()
  expect(r.hint).toContain('안쪽')
  p.pos.x=.1
  g.tick=r.marks[0].due
  r.step()
  expect(p.hp).toBe(p.maxHp)
  expect(b.channel).toBe(0)
  g.tick+=46
  r.step()
  expect(r.after).toHaveLength(0)
})

it('강타 누적, 경직, 사망은 남은 판정을 취소하고 차단 보상은 한 번만 준다',()=>{
  const {g,b,r,p}=duel(3)
  r.cast(b)
  p.stamina=21
  r.hit(b,31)
  expect(r.owner).toBe(b)
  r.hit(b,21)
  expect(r.owner).toBeUndefined()
  expect(r.marks.length).toBe(0)
  expect(b.stagger).toBeGreaterThan(0)
  r.hit(b,120)
  expect(p.stamina).toBe(33)
  b.stagger=0
  expect(r.cast(b)).toBe(true)
  b.poise.groggy=45
  r.step()
  expect(r.owner).toBeUndefined()
  b.poise.groggy=0
  r.cast(b)
  g.kill(b)
  expect(r.marks.length).toBe(0)
  expect(p.stamina).toBe(45)
})

it('요새 보스의 기존 패턴을 보존한다. 나머지 지역은 두 보스가 겹쳐도 동시에 시전하지 않는다',()=>{
  const base=duel(1)
  expect(base.r.cast(base.b)).toBe(false)
  for(const id of [2,3,4]){
    for(const type of ['breaker','stalker','behemoth'] as const){
      const {g,b,r}=duel(id,type,false,15)
      g.spawnBoss(type==='breaker'?'behemoth':'breaker')
      const other=g.bosses[1]
      other.intro=0
      expect(r.cast(b)).toBe(true)
      expect(r.cast(other)).toBe(false)
      expect(r.owner).toBe(b)
      expect(r.marks.length).toBeGreaterThan(1)
      expect(r.marks[0].due).toBeLessThan(83)
    }
  }
})

it('실전 시계로 세 막 보스와 중간보스가 모두 시전 기회를 얻는다',()=>{
  for(const id of [2,3,4]){
    for(const type of ['breaker','stalker','behemoth'] as const){
      const {g,b,p,r}=duel(id,type)
      g.god=true
      for(let i=0;i<640 && !r.owner;i++)g.step(neutral())
      expect(r.owner,id+' '+type+' '+distance(b.pos,p.pos)).toBe(b)
    }
    for(const kind of stages[id-1].minis){
      const g=new Game(53,undefined,0,stages[id-1])
      g.start()
      g.god=true
      g.columns=[]
      g.spawn(kind as EnemyKind,1,true,undefined,99,{x:0,z:10})
      const e=g.enemies[0]
      g.progress.miniSpawned(e,false,0)
      for(let i=0;i<860&&!g.regions.owner;i++)g.step(neutral())
      expect(g.regions.owner?.kind,id+' '+kind).toBe(kind)
    }
  }
})
