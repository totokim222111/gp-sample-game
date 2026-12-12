import { expect, it } from 'vitest'
import { Player } from '../src/combat/player'
import { Game } from '../src/core/game'
import { neutral, type Button } from '../src/core/input'
import { vec } from '../src/core/math'
import { tuning } from '../src/data/tuning'
import { ChaseCamera } from '../src/render/chase-camera'

const press=(p:Player,...pressed:Button[])=>p.step({...neutral(),pressed})
it('구르기는 초반에 가속하고 총 이동 거리를 보존한다',()=>{
  const p=new Player()
  press(p,'roll')
  for(let i=1;i<20;i++)press(p)
  expect(p.pos.z).toBeGreaterThan(tuning.player.rollDistance*.6)
  for(let i=20;i<tuning.player.rollTicks;i++)press(p)
  expect(p.pos.z).toBeCloseTo(tuning.player.rollDistance,7)
  expect(p.state).toBe('idle')
})
it('정밀 회피는 한 번만 기력을 회수하고 입력을 보존해 강화 반격으로 전환한다',()=>{
  const p=new Player()
  press(p,'roll')
  for(let i=0;i<5;i++)press(p)
  expect(p.hurt(100,'strong')).toBe(false)
  expect(p.counterReady).toBe(true)
  expect(p.stamina).toBe(94)
  p.hurt(100,'strong')
  expect(p.stamina).toBe(94)
  press(p,'heavy')
  while(p.age<13)press(p)
  expect(p.state).toBe('roll')
  press(p)
  expect(p.state).toBe('heavy2')
  expect(p.counterReady).toBe(false)
  expect(p.stamina).toBe(94)
  for(let i=0;i<12;i++)press(p)
  expect(p.swing?.power).toBeCloseTo(1.45*tuning.moves.heavy2.power)
})
it('장판, 빗나간 구르기와 늦은 무적 판정은 반격을 발동하지 않는다',()=>{
  const p=new Player()
  press(p,'roll')
  for(let i=0;i<4;i++)press(p)
  p.hurt(30,'weak',false,true)
  expect(p.counterReady).toBe(false)
  for(let i=0;i<7;i++)press(p)
  p.hurt(50,'strong')
  expect(p.counterReady).toBe(false)
})
it('평타 4타를 맞히면 착지 후 예약한 다음 평타가 일찍 나온다',()=>{
  const p=new Player()
  p.chain=4
  p.chainUntil=Infinity
  p.set('light4')
  for(let i=0;i<20;i++)press(p)
  p.connect(p.swing!,false)
  press(p,'light')
  for(let i=0;i<13;i++)press(p)
  expect(p.state).toBe('light1')
  expect(p.chain).toBe(1)
})
it('조준 중 측면을 입력해도 공격은 목표를 향하며 회피 방향은 자유롭다',()=>{
  const g=new Game(258)
  g.spawn('grunt',1)
  const e=g.focused=g.enemies[0]
  e.pos=vec(4,4)
  const p=g.player
  p.step({...neutral(),move:vec(-1,0),pressed:['light']},0)
  expect(p.yaw).toBeCloseTo(Math.PI/4,6)
  p.set('idle')
  p.step({...neutral(),move:vec(-1,0),pressed:['roll']},0)
  expect(p.yaw).toBeCloseTo(-Math.PI/2,6)
})
it('어깨 시점에서 달릴 때 시야가 넓어지고 포위 시 카메라가 올라가며 충돌 즉시 회피',()=>{
  const g=new Game(271)
  g.start()
  const c=new ChaseCamera()
  function update(s: number, dt=1/60) { for(let i=0;i<s;i++)c.sample(g,dt,'mid',16/9,1) }
  update(1)
  const base=c.fov, length=c.range
  expect(c.offset).toBeGreaterThan(.45)
  g.player.state='walk'
  g.player.pos.z=.15
  update(30)
  expect(c.fov).toBeGreaterThan(base+3.6)
  g.spawn('grunt',12)
  for(const e of g.enemies)e.pos=vec(0,1)
  update(60)
  expect(c.range).toBeGreaterThan(length+1.3)
  expect(c.pitchOffset).toBeGreaterThan(10)
  expect(c.clearance(1.4,.02)).toBe(1.4)
  expect(c.clearance(6,.02)).toBeLessThan(3)
  c.reset()
  expect(c.clearance(6,.02)).toBe(6)
})
