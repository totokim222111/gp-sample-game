import { expect, it } from 'vitest'
import { Random } from '../src/core/math'
import { Game } from '../src/core/game'
import { addXp,allocate,claimClear,createProfile,dismantle,equip,freePoints,snapshotBuild,storeEquipment,switchFighter,toggleSkill } from '../src/progression/profile'
import { loadProfile,saveProfile,saveKey,rejectedKey,sharedBackupKey } from '../src/progression/save'
import { generateEquipment, isWeapon } from '../src/progression/equipment'

function fixture(){
  const entries=new Map<string,string>()
  return {getItem:(k:string)=>entries.get(k)??null,setItem:(k:string,v:string)=>{entries.set(k,v)}}
}

it('지피와 젬의 장비와 경험치, 사용 기술, 첫 돌파 보상이 따로 유지된다',()=>{
  const storage=fixture(),rng=new Random(123)
  const gp=createProfile()
  addXp(gp,6804)
  expect(allocate(gp,'strength',1)).toBe(true)
  expect(toggleSkill(gp,'rollSlash')).toBe(true)
  claimClear(gp,1,0,min=>generateEquipment(rng,0,min))
  for(let i=0;i<40;i++)storeEquipment(gp,generateEquipment(rng,0))
  const lance=gp.inventory.find(i=>i.kind==='spear')!
  expect(equip(gp,lance.id,'spear')).toBe(true)
  const before=structuredClone(gp)
  const gem=switchFighter(gp,'gem')
  expect(gem.openedStages).toContain(2)
  expect(gem.level).toBe(1)
  expect(freePoints(gem)).toBe(0)
  expect([...gem.inventory,...gem.overflow,...gem.disabledSkills,...gem.firstRewards]).toHaveLength(0)
  expect(gem.equipped.spear).toBeNull()
  const g=new Game(993,snapshotBuild(gem))
  const rewards=claimClear(gem,1,0,min=>g.rollLoot(min))
  expect(rewards.rewards).toHaveLength(4)
  for(let i=0;i<38;i++)storeEquipment(gem,g.rollLoot())
  const blade=gem.inventory.find(i=>i.kind==='greatsword')!
  expect(equip(gem,blade.id,'spear')).toBe(true)
  expect(dismantle(gem,gem.inventory[0].id)).toBeGreaterThan(0)
  addXp(gem,1670)
  expect(allocate(gem,'vitality',1)).toBe(true)
  saveProfile(storage,gem)
  const bag=loadProfile(storage)
  expect(bag.fighter).toBe('gem')
  expect(bag).toEqual(gem)
  const again=switchFighter(bag,'gp')
  expect(again).toMatchObject({level:before.level,xp:before.xp,stats:before.stats,inventory:before.inventory,
    overflow:before.overflow,disabledSkills:before.disabledSkills,equipped:before.equipped,nextId:before.nextId})
  expect(switchFighter(again,'gem')).toEqual(gem)
  expect(loadProfile(storage,'gp')).toEqual(again)
})

it('예전 공용 세이브는 마지막 선택 영웅에게 한 번만 옮기며 원문을 보관한다',()=>{
  const storage=fixture(),p=createProfile()
  addXp(p,1423)
  const w=storeEquipment(p,{...generateEquipment(new Random(901),1,3),kind:'spear',locked:true,
    options:[{key:'fury',value:.3},{key:'breath',value:10}]})
  equip(p,w.id,'spear')
  const {fighter,standby,...legacy}=p
  const original=JSON.stringify(legacy)
  storage.setItem(saveKey,original)
  const gem=loadProfile(storage,'gem')
  expect(gem.equipped.spear).toMatchObject({kind:'greatsword',locked:true,rarity:3,
    options:[{key:'reprisal',value:.3},{key:'reclaim',value:.1}],relics:w.relics})
  expect(gem.level).toBe(p.level)
  expect(loadProfile(storage,'gp').inventory).toHaveLength(0)
  expect(loadProfile(storage,'gp').level).toBe(1)
  expect(storage.getItem(sharedBackupKey)).toBe(original)
  const broken={...gem,standby:{...gem.standby,points:-9}}
  storage.setItem(saveKey,JSON.stringify(broken))
  expect(loadProfile(storage,'gem')).toEqual(gem)
  expect(storage.getItem(rejectedKey)).toBe(JSON.stringify(broken))
})

it('각 캐릭터는 자신의 무기와 유효한 기술 옵션만 획득한다',()=>{
  for(const id of ['gem','gp'] as const){
    const game=new Game(9771,snapshotBuild(createProfile(id)))
    const items=Array.from({length:200},()=>game.rollLoot())
    const keys=new Set(items.flatMap(i=>i.options.map(o=>o.key)))
    const weapons=new Set(items.filter(i=>isWeapon(i.kind)).map(i=>i.kind))
    expect([...weapons]).toEqual([id==='gem'?'greatsword':'spear'])
    expect([keys.has('fury'),keys.has('breath')]).toEqual([id==='gp',id==='gp'])
    expect([keys.has('reprisal'),keys.has('reclaim')]).toEqual([id==='gem',id==='gem'])
  }
})
