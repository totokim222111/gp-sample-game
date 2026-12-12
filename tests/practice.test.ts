import { expect,it } from 'vitest'
import { Game } from '../src/core/game'
import { neutral } from '../src/core/input'
import { createProfile } from '../src/progression/profile'
import { opponents,major } from '../src/combat/practice'
import { stages } from '../src/data/stages'

it.each([true,false])('4개 연습 전장의 32명이 단독으로 등장하고 본편 돌파와 보상에서 분리된다. 약화 %s',eased=>{
  for(const stage of stages)for(const opponent of opponents){
    const profile=createProfile('gem')
    const before=JSON.stringify(profile)
    const g=new Game(1103,undefined,0,stage,0,profile)
    const choice={id:stage.id,opponent,eased}
    expect(g.beginPractice(choice)).toBe(true)
    expect(g.beginPractice(choice)).toBe(false)
    g.god=true
    g.start()
    const {target}=g.practice!
    for(let i=0;i<95;i++)g.step(neutral())
    expect(g.rules.hp).toBe(eased?major(opponent)?.45:.8:stage.coefficients.hp)
    expect(g.rules.damage).toBe(eased?.5:stage.coefficients.damage)
    expect(g.practice?.target).toBe(g.boss??g.progress.mini)
    expect(g.normalEnemies.map(e=>e.kind)).toEqual(opponent==='houndmaster'?['hound','hound','hound']:[])
    if(opponent==='gunner')expect(g.counts().mortar).toBe(1)
    if(opponent==='houndmaster')expect(g.counts().hound).toBeGreaterThan(0)
    g.kill(target)
    expect(g.practice!.won).toBe(95)
    for(let i=0;i<58;i++)g.step(neutral())
    expect(g.phase).toBe('result')
    expect(g.act).toBe(1)
    expect(g.groundLoot).toHaveLength(0)
    expect(g.loot).toHaveLength(0)
    expect(g.xpGained).toBe(0)
    expect(g.clearReward).toBeUndefined()
    expect(JSON.stringify(profile)).toEqual(before)
  }
})

it('이미 출전한 상태와 승천 단계에는 연습장을 중첩시킬 수 없다',()=>{
  const m={id:1,opponent:'breaker',eased:true} as const
  const g=new Game()
  g.start()
  expect(g.beginPractice(m)).toBe(false)
  expect(new Game(12,undefined,0,stages[0],1).beginPractice(m)).toBe(false)
  expect(new Game().beginPractice({...m,id:3})).toBe(false)
})
