import { expect, it } from 'vitest'
import { Game } from '../src/core/game'
import { neutral } from '../src/core/input'
import { modifiers, stages } from '../src/data/stages'
import { itemLevel } from '../src/progression/equipment'
import { addXp, campaignStart, canDeploy, createProfile, switchFighter, type Profile } from '../src/progression/profile'
import { loadProfile, saveProfile, saveKey } from '../src/progression/save'

const allGear = (p: Profile) => [...p.inventory, ...p.overflow]
function reload(p: Profile) {
  const data = new Map<string, string>()
  const storage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => data.set(k, v),
  }
  expect(saveProfile(storage,p)).toBe(true)
  expect(data.has(saveKey)).toBe(true)
  const restored = loadProfile(storage)
  expect(restored).toEqual(p)
  return restored
}
function clearGroup(g: Game) {
  const n = g.ascension
  for (let fight = 1; fight <= 3; fight++) {
    expect(g.phase).toBe('play')
    expect(g.act).toBe(fight)
    expect(g.ascension).toBe(n)
    expect(g.spawnBoss()).toBe(true)
    for (const boss of [...g.bosses]) {
      expect(g.ascension).toBe(n)
      g.kill(boss)
    }
  }
}
function unlocked() {
  const p = createProfile()
  p.openedStages = [1,2,3,4]
  p.highestClear = {1:0,2:0,3:0,4:0}
  return p
}

it('4막을 열기만 해서는 승천할 수 없고, 이전 저장의 1~3막 승천 기록도 해금을 우회하지 않는다', () => {
  const p = unlocked()
  delete p.highestClear[4]
  p.highestClear[1] = 5
  const old = reload(p)
  expect(campaignStart(old)).toEqual({ id: 4, ascension: 0 })
  for (const id of old.openedStages) expect(canDeploy(old, id, 1)).toBe(false)
  expect(canDeploy(old,4,0)).toBe(true)
})
it('4막 돌파로 1이 열리고 각 막은 승천 0에서 전리품을 자동 정산하고 멈춘다', () => {
  let p = createProfile('gem')
  for (const stage of stages) {
    expect(campaignStart(p)).toEqual({id:stage.id, ascension:0})
    const g = new Game(8,undefined,0,stage,0,p)
    g.start()
    clearGroup(g)
    expect(g.phase).toBe('result')
    expect(g.spawnBoss()).toBe(false)
    const last = g.tick
    g.step(neutral())
    expect(g.tick).toBe(last)
    g.finish()
    expect(g.loot).toHaveLength(10)
    expect(allGear(p)).toHaveLength(stage.id * 10)
    expect(g.loot.some(item=>item.kind==='spear')).toBe(false)
    p = reload(p)
  }
  expect(campaignStart(p)).toEqual({id:4, ascension:1})
  for (const id of p.openedStages) {
    expect(canDeploy(p,id,1)).toBe(true)
    expect(canDeploy(p,id,2)).toBe(false)
  }
})
it('연속 두 번 돌파한 뒤 사망해도 누적 보상을 한 번씩 정산하고 두 캐릭터가 도달 단계를 공유한다', () => {
  const p = unlocked()
  const g = new Game(47,undefined,0,stages[2],1,p)
  g.start()
  const player = g.player
  let lastScore = 0
  for (const n of [1,2]) {
    g.tick += 5400
    const count = g.loot.length
    clearGroup(g)
    expect(g.phase).toBe('play')
    expect(g.player).toBe(player)
    expect(g.tick).toBe(5400*n)
    expect(g.act).toBe(1)
    expect(g.progress.phase).toBe('minis')
    expect(g.progress.defeated).toBe(0)
    expect(g.rules).toEqual(modifiers(3,n+1))
    expect(g.loot.slice(count).map(itemLevel)).toEqual(Array(10).fill(10+n))
    expect(itemLevel(g.rollLoot())).toBe(11+n)
    expect(g.clearReward?.newAscension).toBe(n+1)
    expect(allGear(p)).toHaveLength(g.loot.length)
    expect(p.scores['3/'+n]).toBe(g.score.total - lastScore)
    expect(p.highScore).toBe(g.score.total)
    lastScore = g.score.total
    const saved = reload(p)
    expect(campaignStart(saved)).toEqual({id:3,ascension:n+1})
    expect(canDeploy(saved,3,n+2)).toBe(false)
  }
  expect(p.firstRewards).toEqual(['3/1','3/2'])
  g.spawnBoss()
  g.kill(g.boss!)
  g.player.hp=0
  g.step(neutral())
  expect(g.phase).toBe('result')
  g.finish()
  g.finish()
  const expected = createProfile()
  addXp(expected,g.xpGained)
  expect([p.level,p.xp,p.points]).toEqual([expected.level,expected.xp,expected.points])
  expect(allGear(p)).toHaveLength(22)
  expect(allGear(p).map(itemLevel)).toEqual(g.loot.map(itemLevel))
  const gem = switchFighter(reload(p),'gem')
  expect(gem.inventory).toHaveLength(0)
  expect(campaignStart(gem)).toEqual({id:3,ascension:3})
  expect(canDeploy(gem,1,3)).toBe(true)
  const again = new Game(15,undefined,0,stages[2],1,p)
  again.start()
  clearGroup(again)
  expect(again.ascension).toBe(2)
  expect(again.clearReward?.rewards).toHaveLength(3)
  expect(campaignStart(reload(p)).ascension).toBe(3)
})
it('20과 35를 넘겨도 전리품, 초과 보관함, 점수와 첫 보상이 다시 로드된다',()=>{
  const p = unlocked()
  p.highestClear[4] = 18
  const g = new Game(22,undefined,0,stages[3],19,p)
  g.start()
  for (let n=19; n<=37; n++) {
    clearGroup(g)
    expect(g.ascension).toBe(n+1)
    expect(g.phase).toBe('play')
    expect(g.clearReward?.rewards.every(r=>itemLevel(r)===n+10)).toBe(true)
    if (n>=35) for(let i=0;i<20;i++)expect(g.rollLoot().rarity).toBeGreaterThanOrEqual(1)
  }
  const copy = reload(p)
  expect(copy.inventory).toHaveLength(40)
  expect(copy.overflow.length).toBeGreaterThan(0)
  expect(copy.firstRewards).toContain('4/37')
  expect(campaignStart(copy)).toEqual({id:4,ascension:38})
  expect(itemLevel(copy.overflow.at(-1)!)).toBe(47)
  expect(canDeploy(copy,4,39)).toBe(false)
})
