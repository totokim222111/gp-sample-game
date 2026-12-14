import { describe, it, expect } from 'vitest'
import { Game } from '../src/core/game'
import { neutral } from '../src/core/input'
import { Random, vec } from '../src/core/math'
import type { Swing } from '../src/combat/player'
import { Enemy } from '../src/entities/enemy'
import { collectPowers, relicCount, relicValue, type Relic } from '../src/data/relics'
import { attributes, generateEquipment, itemLevel, type Item } from '../src/progression/equipment'
import { createProfile, storeEquipment, outclassed, dismantle } from '../src/progression/profile'
import { loadProfile, saveProfile, saveKey } from '../src/progression/save'
import { tuning } from '../src/data/tuning'
import { stages } from '../src/data/stages'

function fixture(gem=false) {
  const g = new Game(258,gem?{ ...createProfile('gem'),greatsword:true }:undefined)
  g.start()
  g.god = true
  const p = g.player
  const wear = (...keys:Relic[])=>{ for(const key of keys) p.attributes.powers[key] = relicValue(key,0) }
  const victims = Array.from({length:6},(_,i) => new Enemy(100+i, 'grunt',vec(i-2,1),10000))
  g.enemies.push(...victims)
  g.grid.build(victims)
  let serial = 0
  const swing = (attack: Swing['attack']='light1'): Swing => ({ id:++serial,attack,origin:vec(),yaw:0,connected:false,hit:new Set(),
    area:{ shape:'circle', reach:3.5,angle:360,width:0 },guaranteedCrit:true })
  return {g,p,wear,victims,swing}
}
describe('고유 효과와 아이템 레벨',()=>{
  it('희귀 1, 영웅 2, 전설 4개를 중복 없이 뽑고 레벨에 맞게 강해진다',()=>{
    const rng = new Random(9191)
    const counts = new Set<number>()
    for(let i=0;i<1000;i++) {
      const gear=generateEquipment(rng,1,0,15,7)
      counts.add(gear.rarity)
      expect(gear.relics?.length).toBe(relicCount[gear.rarity])
      expect(new Set(gear.relics).size).toBe(gear.relics?.length)
    }
    expect(counts.size).toBe(4)
    for (const [i,stage] of stages.entries()) {
      for (const [n, level] of [[0,[1,3,6,10][i]], [1,11], [2,12], [20,30], [42,52]]) {
        const item = new Game(1,undefined,0,stage,n).rollLoot()
        expect([itemLevel(item), item.ascension]).toEqual([level, n])
      }
    }
    expect(relicValue('tempo',32)).toBeGreaterThan(relicValue('tempo',0))
  })
  it('이전 저장 데이터와 잘못된 고유 효과를 한 번 보완한 뒤 다시 불러와도 동일하다',()=>{
    const p = createProfile()
    const gear=storeEquipment(p, generateEquipment(new Random(2),3,3,8,4))
    gear.relics=['gale','gale','fabricated' as Relic]
    const old=storeEquipment(p,generateEquipment(new Random(23),1,1))
    delete old.relics
    let raw=JSON.stringify(p)
    const storage={getItem:(key:string)=>key===saveKey?raw:null,setItem:(_:string,v:string)=>{raw=v}}
    const now=loadProfile(storage)
    expect(now.inventory).toHaveLength(2)
    expect(now.inventory[0].relics).toContain('gale')
    expect(now.inventory[0].relics).not.toContain('fabricated')
    expect(new Set(now.inventory[0].relics).size).toBe(4)
    expect(now.inventory[1].relics?.length).toBeGreaterThan(0)
    expect(loadProfile(storage)).toEqual(now)
    saveProfile(storage,now)
    expect(loadProfile(storage)).toEqual(now)
  })
  it('같은 효과를 가진 장신구는 착용 순서에 관계없이 큰 값과 나머지 절반을 더한다',()=>{
    const p=createProfile()
    const a:Item = {kind:'accessory',tier:0,rarity:1,id:1,relics:['tempo'],attack:0,hp:0,reduction:0,options:[]}
    const b:Item = {...a,id:2,tier:20}
    p.equipped.accessory1=a
    p.equipped.accessory2=b
    expect(collectPowers([a,b])).toEqual(collectPowers([b,a]))
    expect(attributes(tuning.player,p).attackSpeed).toBeCloseTo((relicValue('tempo',20)+.04)*100)
  })
  it('전설과 잠긴 장비를 일괄 분해에서 보호하고 단건 잠금도 지킨다',()=>{
    const p = createProfile()
    const l = generateEquipment(new Random(3),1,3)
    const gear=storeEquipment(p,l)
    const locked=storeEquipment(p,{...l,rarity:0,locked:true})
    p.equipped.spear={ ...gear, id:4,kind:'spear' }
    gear.kind=locked.kind='spear'
    expect(outclassed(p)).toEqual([])
    expect(dismantle(p,locked.id)).toBe(0)
  })
  it('각 막 첫 중간보스 보장 드롭을 정산할 때 중복 지급하지 않는다',()=>{
    const {g}=fixture()
    const mini=new Enemy(25,'gunner',vec(9,1))
    g.progress.miniSpawned(mini,1)
    g.kill(mini)
    expect(g.groundLoot[0].item.rarity).toBeGreaterThanOrEqual(1)
    g.secureLoot()
    g.secureLoot()
    expect(g.loot).toHaveLength(1)
    expect(g.groundLoot).toHaveLength(0)
  })
  it('치명타는 뇌광 3명과 스태미나를 한 번만 발동하고 2초마다 돌아온다',()=>{
    const {g,p,wear,swing}=fixture()
    wear('lightning','rush')
    p.stamina=10
    g.strike(swing())
    g.strike(swing())
    const procs=g.events.filter(e=>e.kind==='relic')
    expect(procs.map(e=>e.key)).toEqual(['rush','lightning'])
    expect(procs[1].arcs).toHaveLength(3)
    expect(p.stamina).toBe(20)
    g.tick=120
    g.strike(swing())
    expect(p.stamina).toBe(30)
  })
  it('같은 휘두름의 중복 판정은 세지 않고 다섯 번째에만 파동이 나온다',()=>{
    const {g,wear,swing,victims}=fixture()
    wear('quake')
    const s=swing()
    for(let i=0;i<5;i++)g.relics.connect(s,victims[0],undefined,1)
    expect(g.events).toHaveLength(0)
    for(let i=0;i<4;i++)g.strike(swing())
    expect(g.events.filter(e=>e.kind==='relic' && e.key==='quake')).toHaveLength(1)
  })
  it('퓨리와 다중 타격 강화, 처형과 보스 피해는 서로 다른 조건을 따른다',()=>{
    const {g,wear,swing,victims}=fixture()
    wear('nova','frenzy','hunter','finish')
    const m=new Enemy(29,'armored',vec(),3000)
    expect(g.relics.multiplier(m)).toBeCloseTo(1.16)
    m.hp=350
    expect(g.relics.multiplier(m)).toBeCloseTo(1.5)
    g.strike(swing('fury'))
    expect(g.relics.multiplier(victims[0])).toBeCloseTo(1.18)
    expect(g.events.filter(e=>e.kind==='relic').map(e=>e.key)).toEqual(['frenzy','nova'])
    g.tick=240
    expect(g.relics.multiplier(victims[0])).toBe(1)
  })
  it('젬은 내려찍기로만 붉은 혜성을 부르고 어깨로 흡수한 뒤의 두 타격에만 반동 보너스를 받는다',()=>{
    const {g,wear,swing}=fixture(true)
    wear('nova')
    g.strike(swing('heavy1'))
    expect(g.events.some(e=>e.kind==='relic')).toBe(false)
    g.strike(swing('heavy2'))
    g.strike(swing('heavy2'))
    expect(g.events.filter(e=>e.kind==='relic').map(e=>e.key)).toEqual(['nova'])
    const hit=(attack:Swing['attack'],boost:number,empowered=true)=>{
      const {g,p,swing,victims}=fixture(true)
      p.attributes.bonuses.reprisal=boost
      p.blade!.empowered=empowered
      const hp=victims[1].hp
      g.strike(swing(attack))
      return hp-victims[1].hp
    }
    for(const a of ['heavy1','heavy2'] as const){
      expect(hit(a,.3)/hit(a,0)).toBeCloseTo(1.3,1)
      expect(hit(a,.3,false)).toBe(hit(a,0))
    }
    expect(hit('light1',.3)).toBe(hit('light1',0))
  })
  it('소생은 대검 한 번에 여러 적을 맞혀도 한 번만 체력을 더 회수한다',()=>{
    const {g,p,swing}=fixture(true)
    p.attributes.bonuses.reclaim=.1
    p.hp=400
    p.blade!.reserve=180
    g.strike(swing('heavy2'))
    expect(p.hp).toBeCloseTo(460.5)
  })
  it('구르기 가속, 여섯 처치 회복 및 치명상 방지는 전투에 반영된다',()=>{
    const {g,p,wear,swing,victims}=fixture()
    wear('gale','mend','ward')
    p.hp=100
    for (const e of victims) g.kill(e,swing())
    expect(p.hp).toBeCloseTo(140)
    p.step({...neutral(),pressed:['roll']})
    expect(p.currentAttackSpeed).toBeCloseTo(22)
    p.tick+=190
    p.set('idle')
    expect(p.currentAttackSpeed).toBe(0)
    p.hurt(3000,'weak')
    expect(p.hp).toBeCloseTo(.24*p.maxHp)
    expect(p.invincible).toBe(true)
    p.tick+=122
    p.hurt(3000,'weak')
    expect(p.hp).toBe(0)
  })
})
