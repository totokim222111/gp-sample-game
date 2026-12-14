import { expect, it } from 'vitest'
import { Game } from '../src/core/game'
import { Random, vec } from '../src/core/math'
import { neutral } from '../src/core/input'
import type { Swing } from '../src/combat/player'
import { tuning } from '../src/data/tuning'
import { formation, fortress, modifiers, stages } from '../src/data/stages'
import { population } from '../src/director/director'
import {
  attributes,
  combatPower,
  generateEquipment,
  itemLevel,
  recommendedPower,
  rollRarity,
} from '../src/progression/equipment'
import {
  canDeploy,
  claimClear,
  createProfile,
  recordScore,
  unlockedAscension,
} from '../src/progression/profile'
import { loadProfile, saveProfile, saveKey } from '../src/progression/save'
import { Score } from '../src/progression/score'
import { enemies, miniNames } from '../src/data/enemies'
import { bossPopulation, encounterRules } from '../src/data/bosses'
import { Enemy } from '../src/entities/enemy'

const miniCount = (counts: ReturnType<Game['counts']>) =>
  Object.keys(miniNames).reduce((n, k) => n + counts[k as keyof typeof miniNames], 0)

function swing(attack: Swing['attack'] = 'light1'): Swing {
  return {
    attack,
    id: 1,
    connected: false,
    hit: new Set(),
    origin: vec(),
    yaw: 0,
    area: { shape: 'circle', reach: 1, width: 0, angle: 0 },
  }
}
it('등록된 후보만 추첨하고 첫 막에 졸개와 원거리가 들어간다', () => {
  for (let seed = 0; seed < 40; seed++) {
    const run = formation(
      { ...fortress, normals: ['grunt', 'thrower', 'unregistered'], minis: ['armored', 'unregistered'] },
      new Random(seed),
    )
    expect(new Set(run.bosses)).toEqual(new Set(fortress.bosses))
    for (const act of run.acts) {
      expect(act.normals).toEqual(['grunt', 'thrower'])
      expect(act.minis).toEqual(['armored'])
      expect(act.assaults.map((w) => w.name)).toEqual(['포위'])
    }
  }
  expect(formation({ ...fortress, normals: [] }, new Random(3)).acts[0].normals).toEqual([])
})
it('승천과 스테이지의 배율·경계', () => {
  expect(modifiers(2, 0)).toMatchObject({ hp: 1.72, damage: 1.4, stageScore: 2, xp: 1.6, tier: 2 })
  const rules = modifiers(3, 20)
  expect(rules.hp).toBeCloseTo(1.72 ** 2 * 4.6)
  expect(rules.damage).toBeCloseTo(1.4 ** 2 * 3)
  expect(rules.xp).toBeCloseTo(1.6 ** 2 * 4)
  expect(rules).toMatchObject({ stageScore: 4, ascensionScore: 6, tier: 29, speed: 1.15 })
  for (let n = 0; n <= 20; n++) {
    expect(modifiers(1, n)).toMatchObject({
      waveIntervalReduction: n >= 1 ? 10 : 0,
      extraAttackers: n >= 2 ? 2 : 0,
      potion: n >= 8 ? 0.7 : 1,
      speed: n >= 20 ? 1.15 : 1,
    })
    expect(population(0, n)).toBe(30 + 5 * n)
  }
})
it('포위는 15초에 40마리, 보스전에는 공세 중단과 평소 생성 속도 10%', () => {
  for (const boss of [false, bossPopulation('breaker', false)] as const) {
    const g = new Game(1, undefined, 0, { ...fortress, minis: ['armored'], assaults: fortress.assaults.slice(0, 1) })
    let wave = 0,
      normal = 0,
      minis = 0
    g.director.credit = 0
    for (let t = 7200; t < 8100; t++)
      g.director.step(t, g.counts(), boss, 1, (k, _room, assault) => {
        if (assault) {
          expect(k).toBe('grunt')
          wave++
        } else {
          normal++
          if (enemies[k].role === 'mini') minis++
        }
        return 1
      })
    expect(wave).toBe(boss ? 0 : 40)
    expect(normal).toBe(boss ? 4 : 42)
    expect(minis).toBe(0)
  }
})
function ordinaryDeaths(g: Game, count: number) {
  for (let i = 0; i < count; i++) g.kill(new Enemy(g.nextId++, 'grunt'))
}
function step(g: Game, ticks = 1) {
  for (let i = 0; i < ticks; i++) g.step(neutral())
}
function finishMiniGates(g: Game) {
  for (let i = 0; i < 3; i++) {
    ordinaryDeaths(g, g.progress.remaining)
    step(g, i === 0 ? 1 : 180)
    const mini = g.progress.mini!
    for (const e of g.enemies) if (e.owner === mini && e.hp > 0) g.kill(e)
    g.kill(mini)
  }
}
it('보스 등장 연출은 경직을 해제하고 시점을 돌려줄 때까지만 보호한다',()=>{
  const g=new Game(14)
  g.start()
  g.player.hurt(10,'medium')
  expect(g.player.state).toBe('flinch')
  g.spawnBoss('stalker')
  expect(g.player.state).toBe('idle')
  step(g,6)
  expect(g.player.hurt(100,'strong')).toBe(false)
  g.boss!.intro=0
  step(g,2)
  expect(g.player.hurt(100,'strong')).toBe(true)
})
it('네 전장은 각자 열 개의 배치 지점과 여섯 공세를 쓰고, 각 막은 보스전 셋으로 끝나고 4막에서만 승천이 열린다',()=>{
  const p=createProfile(),layouts=new Set<string>()
  expect(stages.map(s=>s.map)).toEqual(['courtyard','sluice','pass','caldera'])
  const assaults=new Set<string>()
  for(const stage of stages){
    expect(canDeploy(p,stage.id,0)).toBe(true)
    expect(canDeploy(p,stage.id,1)).toBe(false)
    const g=new Game(567,undefined,0,stage,0,p)
    const layout=g.columns.map(c=>c.pos)
    expect(layout).toHaveLength(10)
    layouts.add(JSON.stringify(layout))
    for(const o of g.objects.items){
      for(const c of g.columns)expect(Math.hypot(c.pos.x-o.pos.x,c.pos.z-o.pos.z)).toBeGreaterThan(1.7)
    }
    expect(g.roster.acts.map(a=>a.normals.length)).toEqual([3,6,8,10])
    expect(g.roster.acts.every(a=>a.assaults.length&&a.minis.length===2)).toBe(true)
    for(const wave of g.roster.acts[3].assaults)assaults.add(wave.name)
    expect(g.roster.acts[3].assaults).toHaveLength(6)
    g.director.step=()=>{}
    g.god=true
    g.start()
    const fought=new Set()
    for(let act=1;act<=3;act++){
      expect(g.act).toBe(act)
      finishMiniGates(g)
      ordinaryDeaths(g,50)
      step(g)
      expect(g.bosses).toHaveLength(1)
      fought.add(g.boss!.type)
      g.columns[0].hp=0
      g.kill(g.boss!,swing())
      expect(g.columns.map(c=>c.pos)).toEqual(layout)
      expect(g.columns.every(c=>c.hp===tuning.props.pillarHp)).toBe(true)
    }
    expect(fought.size).toBe(3)
    expect(g.cleared).toBe(true)
    expect(g.clearReward?.newStage).toBe(stages[stage.id]?.name)
    expect(g.phase).toBe('result')
    expect(g.skipToBoss()).toBe(false)
    expect(g.groundLoot).toHaveLength(0)
    expect(g.loot.length).toBeGreaterThanOrEqual(10)
    expect(g.loot.every(item=>itemLevel(item)===[1,3,6,10][stage.id-1])).toBe(true)
    expect(g.clearReward?.newAscension).toBe(stage.id===4 ? 1 : null)
    for(const id of p.openedStages) expect(canDeploy(p,id,1)).toBe(stage.id===4)
    expect(p.openedStages).toEqual(stages.slice(0,stage.id+1).map(s=>s.id))
  }
  expect(layouts.size).toBe(4)
  expect(assaults.size).toBe(24)
})
it.each([[0, 50, 100], [3, 40, 80]])('승천 %i 중간보스 문은 %i~%i, 같은 시드와 입력이면 문과 편성이 같다', (n, min, max) => {
  const seen = new Set<number>()
  const sample = (seed: number) => {
    const g = new Game(seed, undefined, 0, fortress, n)
    g.director.step = () => {}
    g.god = true
    g.start()
    const draws = []
    for (let i = 0; i < 3; i++) {
      const size = g.progress.remaining
      expect(size).toBeGreaterThanOrEqual(min)
      expect(size).toBeLessThanOrEqual(max)
      seen.add(size)
      ordinaryDeaths(g, size)
      if (i) g.tick = g.progress.nextMiniAt - 1
      step(g)
      const mini = g.progress.mini!
      draws.push([size, mini.kind])
      g.kill(mini)
    }
    return draws
  }
  for (let seed = 0; seed < 120; seed++) {
    const draws = sample(seed)
    if (seed < 5) expect(sample(seed)).toEqual(draws)
  }
  expect(seen.has(min) && seen.has(max)).toBe(true)
})
it('중간보스는 하나씩, 앞 처치 후 180틱에 등장하며 전투와 대기 중의 초과 처치를 넘긴다', () => {
  const g = new Game(81)
  g.director.step = () => {}
  g.god = true
  g.start()
  ordinaryDeaths(g, g.progress.remaining - 1)
  step(g)
  expect(g.progress.mini).toBeUndefined()
  ordinaryDeaths(g, 1)
  step(g)
  const first = g.progress.mini!
  expect(g.progress.defeated).toBe(0)
  ordinaryDeaths(g, g.progress.remaining + 12)
  step(g, 200)
  expect(g.progress.mini).toBe(first)
  expect(miniCount(g.counts())).toBe(1)
  g.kill(first)
  ordinaryDeaths(g, 3)
  expect(g.progress.remaining).toBe(-15)
  step(g, 179)
  expect(miniCount(g.counts())).toBe(0)
  step(g)
  const second = g.progress.mini!
  expect(second.kind).not.toBe(first.kind)
  expect(g.progress.remaining).toBeGreaterThanOrEqual(35)
  expect(g.progress.remaining).toBeLessThanOrEqual(85)
  ordinaryDeaths(g, g.progress.remaining)
  g.kill(second)
  step(g, 180)
  ordinaryDeaths(g, 91)
  g.kill(g.progress.mini!)
  expect(g.progress).toMatchObject({ phase: 'final', remaining: 50, defeated: 3 })
})
it.each([1, 2])('%i막 보스는 바로 등장하고 가까운 20마리만 남기며 최대 20마리까지 보충한다', (act) => {
  const g = new Game(9)
  g.start()
  g.act = act
  g.god = true
  g.visible = () => false
  const directorStep = g.director.step
  g.director.step = () => {}
  finishMiniGates(g)
  g.director.step = directorStep
  g.spawn('grunt', 25)
  const original = [...g.normalEnemies]
  ordinaryDeaths(g, 50)
  step(g)
  expect(g.boss).toBeTruthy()
  g.boss!.intro = 9000
  // Everyone past the nearest 20 breaks and runs: gone within 300 ticks, with no kill credit.
  const kills = g.kills
  expect(g.enemies.filter((e) => e.fleeing > 0)).toHaveLength(5)
  step(g, 300)
  expect(g.normalEnemies).toHaveLength(20)
  expect(g.normalEnemies.every((e) => original.includes(e))).toBe(true)
  expect(g.kills).toBe(kills)
  for (const enemy of g.normalEnemies.slice(0, 3)) g.kill(enemy)
  step(g, 1000)
  expect(g.normalEnemies).toHaveLength(20)
})
it('보스 정의에서 기본 생성 규칙과 1대1 여부를 덮어쓸 수 있다', () => {
  const rules = encounterRules('stalker')
  try {
    Object.assign(rules, { duel: false, rate: 0.5, cap: 3 })
    const g = new Game(9, undefined, 0, { ...fortress, bosses: ['stalker'] })
    g.start()
    g.act = 3
    const directorStep = g.director.step
    g.director.step = () => {}
    finishMiniGates(g)
    g.director.step = directorStep
    g.spawn('grunt')
    ordinaryDeaths(g, 50)
    step(g)
    expect(g.boss?.type).toBe('stalker')
    g.boss!.intro = 9000
    step(g, 120)
    expect(g.normalEnemies).toHaveLength(3)
  } finally {
    delete rules.duel
    delete rules.rate
    delete rules.cap
  }
})
it('3막 졸개는 생성이 멈추고 화면 밖의 벽·기둥에 끼인 뒤 구조되며 전멸한 틱에 보스가 나온다', () => {
  const g = new Game(3)
  g.start()
  g.act = 3
  g.god = true
  const directorStep = g.director.step
  g.director.step = () => {}
  finishMiniGates(g)
  g.director.step = directorStep
  const pillar = g.standing[0]
  const outside = new Enemy(g.nextId++, 'thrower', vec(60, 0))
  const inside = new Enemy(g.nextId++, 'thrower', { ...pillar.pos })
  const blocked = new Enemy(g.nextId++, 'grunt', vec(pillar.pos.x * 1.3, pillar.pos.z * 1.3))
  g.enemies.push(outside, inside, blocked)
  outside.stop = inside.stop = blocked.stop = 500
  g.visible = (pos) => pos === inside.pos
  const outsideStart = outside.pos, insideStart = inside.pos, blockedStart = blocked.pos
  ordinaryDeaths(g, 50)
  step(g)
  expect(g.progress.phase).toBe('cleanup')
  expect(g.boss).toBeNull()
  expect(outside.pos).not.toBe(outsideStart)
  expect(inside.pos).toBe(insideStart)
  expect(inside.pos).toEqual(pillar.pos)
  g.visible = () => false
  step(g, 180)
  expect(inside.pos).not.toBe(insideStart)
  expect(blocked.pos).not.toBe(blockedStart)
  expect(g.normalEnemies).toHaveLength(3)
  g.kill(outside)
  g.kill(inside)
  blocked.hp = 1
  g.enemyCombat.addZone(
    { type: 'fire', radius: 2, duration: 2, damage: 0, friendly: 90 },
    blocked.pos,
  )
  step(g)
  expect(g.boss?.spawnedAt).toBe(g.tick)
  step(g, 480)
  expect(g.normalEnemies).toHaveLength(0)
})
it('폭발·기물 처치와 크기·체력이 다른 일반몹을 세고 중간보스·보스·보스 소환물은 제외한다', () => {
  const g = new Game()
  const ordinary = new Enemy(1, 'grunt', vec(), 390)
  const small = new Enemy(2, 'grunt', vec(), 50, 0.2)
  const mini = new Enemy(3, 'armored')
  const remaining = g.progress.remaining
  g.grid.build([ordinary, mini])
  g.enemyCombat.blast(vec(), { radius: 3.5, damage: 0, friendly: 400 })
  g.kill(small, swing('toss'))
  g.kill(mini)
  expect(g.progress.remaining).toBe(remaining - 2)
  g.start()
  g.director.step = () => {}
  g.spawnBoss('breaker')
  g.skipBossPhase()
  step(g, tuning.boss.second.roar)
  const summons = g.enemies.filter((e) => e.kind === 'grunt')
  expect(summons).toHaveLength(tuning.boss.second.summon)
  expect(summons.every((e) => !e.countsForGate)).toBe(true)
  g.kill(g.boss!)
  const newGate = g.progress.remaining
  for (const e of summons) g.kill(e)
  expect(g.progress.remaining).toBe(newGate)
})
it('승천 15의 두 보스를 모두 죽여야 돌파하고 승천 16의 첫 구간부터 문이 새로 열린다', () => {
  const g = new Game(19, undefined, 0, fortress, 15)
  g.director.step = () => {}
  g.god = true
  g.start()
  for (let i = 0; i < 3; i++) {
    finishMiniGates(g)
    expect(g.progress.phase).toBe('final')
    ordinaryDeaths(g, 49)
    step(g)
    expect(g.boss).toBeNull()
    ordinaryDeaths(g, 1)
    step(g)
    if (i === 2 && g.progress.phase === 'cleanup') {
      // A split keeper may leave fragments. A final duel must wait for the last one.
      expect(g.normalEnemies.length).toBeGreaterThan(0)
      expect(g.normalEnemies.every(e=>e.fragment)).toBe(true)
      expect(g.bosses).toHaveLength(0)
      for(const child of g.normalEnemies) g.kill(child)
      step(g)
    }
    expect(g.bosses).toHaveLength(i === 2 ? 2 : 1)
    expect(new Set(g.bosses.map((b) => b.type)).size).toBe(g.bosses.length)
    expect(miniCount(g.counts())).toBeGreaterThan(0)
    for (const b of [...g.bosses]) {
      expect(g.cleared).toBe(false)
      expect(b.maxHp).toBeCloseTo(b.stats.hp * g.rules.hp)
      expect(b.damageFactor).toBeCloseTo(g.rules.damage)
      g.tick += 125
      g.kill(b, swing())
    }
    expect(g.act).toBe((i+1)%3 + 1)
  }
  expect(g.ascension).toBe(16)
  expect(g.rules).toEqual(modifiers(1,16))
  expect(g.clearedAt).toBe(g.tick)
  expect(g.bossKills).toBe(4)
  expect(g.phase).toBe('play')
  step(g)
  expect(g.boss).toBeNull()
  for (let i = 1; i <= 2; i++) {
    expect(g.progress.remaining).toBeGreaterThanOrEqual(40)
    expect(g.progress.remaining).toBeLessThanOrEqual(80)
    finishMiniGates(g)
    ordinaryDeaths(g, 50)
    step(g)
    expect(g.roster.bosses).toContain(g.boss!.type)
    expect(g.boss!.maxHp).toBeCloseTo(g.boss!.stats.hp * g.rules.hp)
    expect(g.boss!.damageFactor).toBeCloseTo(g.rules.damage)
    g.kill(g.boss!, swing())
  }
})
it('연속 처치가 증가하고 피격 시 절반, 보스전 동안 유지, 4초 경과 시 초기화', () => {
  const s = new Score(modifiers(1, 0))
  for (let i = 0; i < 301; i++) s.kill(10, swing(), false)
  expect(s.chainFactor).toBe(4)
  s.hurt('weak', false)
  expect(s.chain).toBe(301)
  s.hurt('medium', false)
  expect(s.chain).toBe(150)
  s.hurt('strong', false)
  expect(s.chain).toBe(75)
  for (let i = 0; i < 239; i++) s.step(false)
  for (let i = 0; i < 600; i++) s.step(true)
  s.hurt('strong', true)
  expect([s.remaining, s.chain]).toEqual([1, 75])
  s.step(false)
  expect([s.remaining, s.chain, s.chainFactor]).toEqual([0, 0, 1])
})
it('여섯 기술 보너스와 각 득점 시기의 배율을 소수점 그대로 누적한다', () => {
  const s = new Score(modifiers(2, 2))
  const multi = swing('fury')
  let kills = 0
  for (let i = 1; i <= 11; i++) {
    s.kill(10, multi, false)
    kills += 10 * (1 + i / 100) * 1.5 * 2
  }
  let bonus = kills * 0.5 + 200 * 1.5 * 2
  expect(s.technique).toBeCloseTo(bonus)
  s.kill(500, swing('toss'), true)
  const prop = 500 * 1.12 * 1.5 * 2
  kills += prop
  bonus += prop + 300 * 1.5 * 2
  s.kill(5000, swing(), false, { clean: true, fast: true })
  kills += 5000 * 1.13 * 1.5 * 2
  bonus += (3000 + 2000) * 1.5 * 2
  s.breakthrough(600 * 60)
  expect(s.kills).toBeCloseTo(kills)
  expect(s.technique).toBeCloseTo(bonus)
  expect(s.clear).toBe(16000 * 1.5 * 2)
  expect(s.total).toBe(Math.round(kills + bonus + s.clear))
  s.breakthrough(1200 * 60)
  expect(s.clear).toBe((16000 + 10000) * 1.5 * 2)
})
it('스테이지·승천별 보상과 점수 기록은 독립이며 첫 영웅 보상은 한 번', () => {
  const p = createProfile()
  const rng = new Random(322)
  const roll = (min: 1 | 2) => generateEquipment(rng, 3, min)
  expect(canDeploy(p, 1, 1)).toBe(false)
  const first = claimClear(p, 1, 0, roll)
  expect(first.rewards).toHaveLength(4)
  expect(first.rewards.every((item) => item.rarity >= 1)).toBe(true)
  expect(first.rewards[3].rarity).toBeGreaterThanOrEqual(2)
  expect(first.newAscension).toBeNull()
  expect(first.newStage).toBe(stages[1].name)
  expect(p.openedStages).toEqual([1, 2])
  expect(first.newStageReady).toBe(true)
  expect(canDeploy(p, 2, 0)).toBe(true)
  expect(canDeploy(p, 2, 1)).toBe(false)
  expect(canDeploy(p, 3, 0)).toBe(false)
  expect(claimClear(p, 1, 0, roll)).toMatchObject({ newAscension: null, newStage: undefined })
  expect(p.inventory).toHaveLength(7)
  expect(claimClear(p, 1, 1, roll).rewards).toHaveLength(4)
  expect(unlockedAscension(p, 1)).toBe(0)
  claimClear(p, 2, 0, roll)
  claimClear(p, 3, 0, roll)
  claimClear(p, 4, 0, roll)
  claimClear(p, 1, 20, roll)
  expect(unlockedAscension(p, 1)).toBe(21)
  expect(unlockedAscension(p, 4)).toBe(21)
  expect(recordScore(p, 1, 0, 700)).toEqual({ stageBest: true, overallBest: true })
  expect(recordScore(p, 1, 1, 500)).toEqual({ stageBest: true, overallBest: false })
  expect(recordScore(p, 1, 0, 100)).toEqual({ stageBest: false, overallBest: false })
  expect(p.highScore).toBe(700)
  expect(p.scores).toEqual({ '1/0': 700, '1/1': 500 })
})
it('장비 단계마다 기본 수치와 옵션 +12%, 희귀 이상 확률 +2%p', () => {
  for (let seed = 0; seed < 50; seed++) {
    const low = generateEquipment(new Random(seed), 3, 1)
    const high = generateEquipment(new Random(seed), 3, 1, 8, 4)
    for (const k of ['attack', 'hp', 'reduction'] as const) expect(high[k]).toBeCloseTo(low[k] * 1.96)
    expect(high.tier).toBe(8)
    high.options.forEach((o, i) => expect(o.value).toBeCloseTo(low.options[i].value * (o.key === 'attackSpeed' ? 1.4 : 1.96)))
  }
  for (const n of [0, 1, 8, 20]) {
    const rng = new Random(1)
    const boundary = (70 - 2 * n) / 100
    rng.next = () => boundary - 0.001
    expect(rollRarity(rng, 0, n)).toBe(0)
    rng.next = () => boundary + 0.001
    expect(rollRarity(rng, 0, n)).toBe(1)
  }
})
it('저장 1판의 캐릭터와 모든 장비·기록을 보존하고 2판을 다시 읽는다', () => {
  const oldGear = {
    id: 1,
    kind: 'spear',
    attack: 0.12,
    hp: 0,
    reduction: 0,
    rarity: 2,
    options: [{ key: 'fury', value: 0.25 }],
  }
  const v1 = {
    version: 1,
    level: 4,
    xp: 32,
    points: 9,
    nextId: 4,
    stats: { strength: 3, endurance: 2, technique: 1, vitality: 0 },
    equipped: { spear: oldGear, armor: null, accessory1: null, accessory2: null },
    inventory: [{ ...oldGear, id: 2 }],
    overflow: [{ ...oldGear, id: 3 }],
    records: { time: 530, kills: 797, bosses: 2, hit: 1389, spin: 9 },
  }
  const values = new Map([[saveKey, JSON.stringify(v1)]])
  const storage = {
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => values.set(k, v),
  }
  const p = loadProfile(storage)
  expect(p).toMatchObject({
    ...v1,
    version: 2,
    openedStages: [1],
    scores: {},
    highestClear: {},
    firstRewards: [],
  })
  expect(p.equipped.spear?.tier).toBe(0)
  expect(JSON.parse(values.get(saveKey)!).version).toBe(2)
  claimClear(p, 1, 20, (min) => generateEquipment(new Random(12), 9, min, 20, 20))
  recordScore(p, 1, 20, 123456)
  saveProfile(storage, p)
  expect(loadProfile(storage)).toEqual(p)
})
it('내 전투력과 권장은 실제 능력치와 적 체력·피해 배율을 사용한다', () => {
  const p = createProfile()
  const base = combatPower(attributes(tuning.player, p))
  expect(base).toBe(Math.round(100 * 1.096 * 6 + 1000 * 0.8 + 100 * 5))
  p.stats.strength = 4
  expect(combatPower(attributes(tuning.player, p))).toBeGreaterThan(base)
  const m = modifiers(2, 3)
  expect(recommendedPower(tuning.player, m.hp, m.damage)).toBe(
    Math.round(base * Math.sqrt(m.hp * m.damage)),
  )
})

it('같은 적 부품을 추가 등록하면 막별 일반몹 3·6·8·10종과 1막 원거리가 보장된다', () => {
  const finalActRosters = new Set<string>()
  for (let seed = 0; seed < 40; seed++) {
    const { acts } = formation(fortress, new Random(seed))
    expect(acts.map((a) => a.normals.length)).toEqual([3, 6, 8, 10])
    expect(acts[0].normals.some((k) => ['thrower', 'net', 'oil'].includes(k))).toBe(true)
    expect(acts[0].normals[0]).toBe('grunt')
    expect(acts[0].normals.some((k) => ['pike', 'berserker', 'drummer'].includes(k))).toBe(false)
    for (let i = 1; i < acts.length; i++)
      expect(acts[i].normals.slice(0, acts[i - 1].normals.length)).toEqual(acts[i - 1].normals)
    finalActRosters.add(acts[2].normals.slice().sort().join(','))
  }
  expect(finalActRosters.size).toBeGreaterThan(1)
})
it('보스전에서 약한 공격이라도 맞거나 90초를 넘기면 해당 보너스가 빠진다', () => {
  for (const hit of [true, false]) {
    for (const ticks of [5400, 5401]) {
      const g = new Game()
      g.spawnBoss()
      if (hit) g.player.hurt(1, 'weak')
      g.tick += ticks
      g.kill(g.boss!, swing())
      expect(g.score.technique).toBe((hit ? 0 : 3000) + (ticks <= 5400 ? 2000 : 0))
    }
  }
})
