import { expect, it } from 'vitest'
import { Player, type Swing } from '../src/combat/player'
import { drive } from '../src/combat/greatsword'
import { neutral, type Button } from '../src/core/input'
import { Random } from '../src/core/math'
import { emptyEquipped, emptyStats } from '../src/progression/equipment'
import { skillKeys } from '../src/data/skills'
import { Game, bot } from '../src/core/game'

const build=(all=false)=>({greatsword:true,stats:emptyStats(),equipped:emptyEquipped(),skills:all?skillKeys:[]})
function trial(contact=false,all=false) {
  const swings=new Set<Swing>()
  const p:Player=new Player(new Random(233),{strike:s=>{
    swings.add(s)
    if(contact)p.connect(s,false)
  }},build(all))
  const step=(...pressed: Button[])=>p.step({...neutral(),pressed},0)
  const until=(condition:()=>boolean)=>{
    for(let i=0;i<140;i++) {
      if(condition())return
      step()
    }
    throw new Error('연계 시간 초과 '+p.state+' '+p.age)
  }
  return {p,step,until,swings}
}

it('젬은 마지막 내려찍기와 회전 참격이 치명타여도 퓨리를 발동하지 않는다',()=>{
  const {p,step,until}=trial(true,true)
  step('roll')
  step('heavy')
  until(()=>p.state==='heavy2'&&!!p.swing?.connected)
  p.connect(p.swing!,true)
  expect(p.furyTicks).toBe(0)
  step('heavy')
  until(()=>p.state==='spinFinish'&&!!p.swing?.connected)
  p.connect(p.swing!,true)
  expect(p.furyWindowOpen).toBe(false)
  step('heavy')
  for(let i=0;i<45;i++){
    expect(p.state).not.toBe('fury')
    step()
  }
})

it('어깨치기로 맞부딪치면 양옆으로 흔들리지 않고 전진하며 같은 적에게 한 번만 닿는다',()=>{
  const {p,step,until,swings}=trial()
  step('roll')
  expect(p.state).toBe('roll')
  expect(p.hp).toBe(980)
  expect(p.invincible).toBe(false)
  until(()=>p.state==='idle')
  expect(p.pos.z).toBeCloseTo(drive.distance,4)
  expect(Array.from(swings,s=>s.attack)).toEqual(['dashSmash'])
  expect(p.stamina).toBe(100)
  expect(p.bladeLink).toBe(true)
})

it('첫 충격 완전 흡수 → 한 번의 입력으로 2연타 → 후딜 중 다시 어깨치기',()=>{
  const {p,step,until,swings}=trial(true)
  p.hp=650
  step('roll')
  until(()=>p.age===6)
  expect(p.hurt(170,'strong')).toBe(true)
  expect(p.hp).toBe(630)
  expect(p.bladeCharged).toBe(true)
  expect(p.blade!.perfect).toBe(true)
  step('heavy')
  until(()=>p.state==='heavy2'&&!!p.swing?.connected)
  expect(Array.from(swings,s=>s.attack)).toEqual(['dashSmash','heavy1','heavy2'])
  expect([...swings][2].power).toBeCloseTo(p.timing('heavy2').power*1.42)
  expect(p.hp).toBeCloseTo(688)
  step('roll')
  until(()=>p.state==='roll')
  expect(p.age).toBe(0)
  expect(p.hp).toBeCloseTo(668)
  expect(p.blade!.reserve).toBeCloseTo(20)
})

it('늦게 맞은 충격은 일부 피해를 받고 장판은 흡수하지 않는다',()=>{
  const {p,step,until}=trial()
  step('roll')
  until(()=>p.age===10)
  p.hurt(100,'medium')
  expect(p.hp).toBeCloseTo(956)
  expect(p.state).toBe('roll')
  p.hurt(100,'weak',false,true)
  expect(p.hp).toBeCloseTo(856)
  until(()=>p.age>drive.activeEnd)
  p.hurt(100,'strong')
  expect(p.state).toBe('down')
})

it('빈 공간에 휘두르면 체력만 소모하고 회수 기회는 4초 뒤 사라진다',()=>{
  const {p,step,until}=trial()
  p.stamina=0
  step('roll')
  step('heavy')
  until(()=>p.state==='idle')
  expect(p.hp).toBe(940)
  expect(p.stamina).toBe(0)
  expect(p.blade!.reserve).toBeCloseTo(60)
  for(let i=0;i<245;i++)step()
  expect(p.blade!.reserve).toBe(0)
  p.hp=5
  step('roll')
  expect(p.hp).toBe(1)
  expect(p.state).toBe('roll')
})

it('한 번의 참격이 여러 적을 베어도 회복은 한 번만 적용한다',()=>{
  const {p,step,until}=trial()
  step('heavy')
  until(()=>!!p.swing)
  p.connect(p.swing!,false)
  const hp=p.hp
  p.connect(p.swing!,true)
  expect(hp).toBe(p.maxHp)
  expect(p.hp).toBe(hp)
  expect(p.furyWindowOpen).toBe(false)
})

it('후반 기술과 장비 공속을 함께 사용해도 어깨치기와 참격이 누락되지 않는다',()=>{
  const {p,step,until,swings}=trial(true,true)
  p.attributes.attackSpeed=150
  step('roll')
  step('heavy')
  until(()=>p.state==='heavy2'&&!!p.swing?.connected)
  expect(swings.size).toBe(3)
  step('heavy')
  until(()=>p.state==='spinFinish')
  expect(p.stamina).toBe(p.maxStamina)
})

it('전장에서 대검 자동 전투는 어깨치기와 참격을 연결한다',()=>{
  const game=new Game(165,build())
  game.god=true
  game.start()
  const actions=new Set<string>()
  for(let i=0;i<750;i++){
    game.step(bot(game))
    actions.add(game.player.state)
  }
  expect(game.kills).toBeGreaterThan(1)
  expect([...actions]).toEqual(expect.arrayContaining(['roll','heavy1','heavy2']))
  expect(game.player.hp).toBeGreaterThan(game.player.maxHp*.45)
})
