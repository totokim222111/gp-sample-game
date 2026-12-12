import { expect,it } from 'vitest'
import { Game } from '../src/core/game'
import { neutral } from '../src/core/input'
import { vec } from '../src/core/math'
import type { Swing } from '../src/combat/player'

function stroke():Swing {
  return {id:99,attack:'heavy2',connected:false,hit:new Set(),origin:vec(),yaw:0,
    area:{shape:'circle',reach:3.6,width:0,angle:360}}
}

it('일격으로 둘 쓰러뜨릴 때마다 돌파가 4씩 빨라진다. 한 명에게 여러 번 맞혀도 처치와 보상을 부풀리지 않는다',()=>{
  const g=new Game(817), s=stroke()
  const start=g.progress.remaining
  g.spawn('grunt',5,true,undefined,10,vec(0,2))
  const [a,b,c,d,e]=g.normalEnemies
  g.kill(a,s)
  g.kill(a,s)
  g.kill(b,stroke())
  expect(g.progress.remaining).toBe(start-2)
  g.kill(c,s)
  expect(g.progress.remaining).toBe(start-7)
  g.kill(d,s)
  g.kill(e,s)
  expect(g.progress.remaining).toBe(start-13)
  expect(g.progress.momentum?.value).toBe(8)
  expect(g.kills).toBe(5)
  expect(g.xpGained).toBe(5)
})

it('강화 반격의 여러 대상과 연속 판정은 첫 명중에 한 번만 문을 민다',()=>{
  const g=new Game(37), s=stroke()
  s.counter=true
  const start=g.progress.remaining
  g.spawn('armored',1,true,undefined,10,vec(0,2.5))
  g.grid.build(g.enemies)
  g.strike(s)
  expect(g.progress.remaining).toBe(start-6)
  g.spawn('mace',1,true,undefined,10,vec(.8,2.6))
  g.grid.build(g.enemies)
  g.strike(s)
  expect(g.progress.remaining).toBe(start-6)
  expect(s.hit.size).toBe(2)
  while(g.progress.remaining>1)g.progress.normalDeath(16)
  g.progress.reward(18,'counter')
  g.progress.reward(18,'counter')
  expect(g.progress.remaining).toBe(0)
  expect(g.progress.momentum?.value).toBe(1)
  expect(g.progress.notice?.text).toBe('중간보스 문 돌파')
})

it('정밀 회피 후 창의 반격은 빈 공간을 좁히되 기둥은 넘지 못한다',()=>{
  function rush(block:boolean) {
    const g=new Game(18),p=g.player
    p.pos=vec()
    p.tick=3
    p.counterUntil=50
    g.spawn('grunt',1,true,undefined,10,vec(0,6.6))
    g.grid.build(g.enemies)
    g.columns=block?[{...g.columns[0],pos:vec(0,3),radius:.7}]:[]
    p.step({...neutral(),pressed:['heavy']})
    for(let i=0;i<14;i++)p.step(neutral())
    return {z:p.pos.z,connected:p.swing?.connected,counter:p.swing?.counter}
  }
  expect(rush(false)).toMatchObject({connected:true,counter:true})
  expect(rush(false).z).toBeCloseTo(3.9)
  expect(rush(true).z).toBeLessThanOrEqual(2)
  expect(rush(true).connected).toBe(false)
})

it('중간보스 격파 보급은 전투불능인 캐릭터를 되살리거나 최대 체력을 넘기지 않는다',()=>{
  for(const hp of [0,530,999]){
    const g=new Game(121)
    g.spawn('armored')
    const e=g.enemies[0]
    g.progress.miniSpawned(e,false,1)
    g.player.hp=hp
    g.kill(e)
    expect(g.player.hp).toBe(hp===0?0:Math.min(1000,hp+200))
    g.kill(e)
    expect(g.player.hp).toBe(hp===0?0:Math.min(1000,hp+200))
  }
})
