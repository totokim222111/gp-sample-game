import { expect, test, type Page } from '@playwright/test'
import type { Input } from '../../src/core/input'
import { moves } from '../../src/data/moves'
import type { EnemyKind } from '../../src/data/enemies'
import type {} from '../../src/main'

const enemyKinds = ['grunt','thrower','shield','charger','powder','net','drummer','berserker','oil','pike',
  'armored','mace','houndmaster','tower','gunner'] as const satisfies readonly EnemyKind[]
const patterns = {
  breaker: ['sweep', 'slam', 'triple', 'charge', 'pillar'],
  stalker: ['cuts', 'feint', 'pass', 'leap', 'knives', 'parry'],
  behemoth: ['rush', 'horn', 'kick', 'stomp', 'bellow'],
} as const
const url = '/?review=1&nolock=1&seed=817'

function errorsOn(page: Page) {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  return errors
}
function step(page: Page, ticks: number, input?: Partial<Input>) {
  return page.evaluate(([ticks, input]) => window.stepReview(ticks, input), [ticks, input ?? {}] as const)
}
const inspect = (page: Page) => page.evaluate(() => window.effectReview.inspect())
function reset(page: Page) {
  return page.evaluate(() => {
    const a = window.__game
    window.stepReview(0)
    a.restart(); a.unlockAll(); a.selectStage(1, 10); a.setLevel(20); a.setGod(true)
    a.setTuning('director.initial', 0); a.setTuning('director.spawnRate', 0); a.deploy()
  })
}

test('G6 일반몹 10종·중간보스 5종·보스 3종의 예고와 판정 렌더링', async ({ page }) => {
  const errors = errorsOn(page)
  await page.addInitScript(() => localStorage.setItem('courtyard.graphics.v1', JSON.stringify({ quality:'medium', auto:false })))
  await page.goto(url)
  await expect.poll(() => inspect(page).then(s => s.mode)).toBe('textured')
  await reset(page)
  await page.evaluate(kinds => {
    const a = window.__game, g = window.propReview.world()
    window.armyReview.look([1,11,-9],[0,0,7],62)
    for (const kind of kinds) a.spawn(kind, 1)
    let i = 0
    for (const e of g.enemies) {
      e.pos = e.prev = { x: (i % 6 - 2.5)*2.7, z: 1.8 + Math.floor(i/6) * 3.4 }
      i++
      if (!e.attack) continue
      e.set('wind'); e.age = 2; e.wind = e.attack.wind; e.active = e.attack.active
      if (e.attack.zone) e.target = { x: e.pos.x*.83, z: e.pos.z - .92 }
    }
  }, enemyKinds)
  expect(await page.evaluate(() => [...new Set(window.propReview.world().enemies.map(e=>e.kind))])).toEqual(expect.arrayContaining([...enemyKinds]))
  await expect.poll(() => inspect(page).then(s => s.warnings)).toBeGreaterThan(12)
  await page.evaluate(() => {
    const g = window.propReview.world()
    g.enemyCombat.addZone({type:'fire',radius:3,duration:40,damage:0,friendly:0},{x:8,z:8})
    window.__game.setTuning('visuals.effects',0)
    window.__game.setTuning('visuals.particles',0)
  })
  await expect.poll(() => inspect(page).then(s => s.limit)).toBe(0)
  const minimum = await inspect(page)
  expect(minimum.particles).toBe(0)
  expect(minimum.decals).toBeGreaterThan(0)
  expect(minimum.warnings).toBeGreaterThan(12)
  await page.evaluate(() => {
    window.__game.setTuning('visuals.effects',100)
    window.__game.setTuning('visuals.particles',100)
  })
  await step(page, 37)
  await step(page, 64, { pressed: ['awaken'] })
  await expect.poll(() => inspect(page).then(s => s.particles)).toBeGreaterThan(4)
  await step(page, 420)

  for (const [type, modes] of Object.entries(patterns) as [keyof typeof patterns, readonly string[]][]) {
    for (const mode of modes) {
      await reset(page)
      const ticks = await page.evaluate(({type,mode}) => {
        const a=window.__game, g=window.propReview.world()
        a.spawnBoss(type); g.enemies.length=0
        const b=g.bosses[0]
        b.mode=mode; b.intro=0; b.pos={x:0,z:4.6}; b.prev={...b.pos}
        b.tell(g)
        return b.ticks(b.wind)
      },{type,mode})
      await step(page, Math.max(1,ticks-2))
      await expect.poll(() => inspect(page).then(s => s.warnings)).toBeGreaterThan(0)
      await step(page, 8)
    }
  }
  expect(errors).toEqual([])
})

test('아틀라스 오류·그레이박스는 도형 경로로 이어지고 텍스처를 중복 요청하지 않는다', async ({ page }) => {
  const errors = errorsOn(page)
  let atlasRequests = 0
  await page.route('**/assets/combat-fx.webp', route => {
    atlasRequests++
    return route.fulfill({ contentType:'image/webp', body: 'bad image' })
  })
  for (const gray of [false,true]) {
    await page.goto(url+(gray?'&gfx=graybox':''))
    await expect.poll(() => page.evaluate(() => window.__game.getState().graphics.mode)).toBe(gray?'graybox':'fortress')
    await reset(page)
    await page.evaluate(() => {
      const g=window.propReview.world()
      window.__game.spawn('powder')
      const e=g.enemies.at(-1)!
      e.set('wind'); e.wind=e.attack!.wind; e.pos=e.prev={x:0,z:2.3}
    })
    await step(page, 1)
    await expect.poll(() => page.evaluate(() => window.__game.getState().graphics.warnings)).toBeGreaterThan(0)
    expect((await inspect(page)).mode).toBe('geometry')
  }
  expect(atlasRequests).toBe(1)
  expect(errors).toEqual([])
})

test('맞은 순간의 궤적 표본은 히트 스톱 중에 유지된다', async ({ page }) => {
  const errors = errorsOn(page)
  await page.goto(url)
  await expect.poll(() => inspect(page).then(s => s.mode)).toBe('textured')
  await reset(page)
  await page.evaluate(() => {
    window.__game.setTuning('player.crit',1)
    window.__game.spawn('grunt')
    const e=window.propReview.world().enemies.at(-1)!
    e.pos=e.prev={x:0,z:1.71}; e.hp=3000; e.cool=100
  })
  await step(page, moves.heavy1.wind + 7, { pressed:['heavy'], held:true })
  expect(await page.evaluate(() => window.__game.getState().player.hitStop)).toBeGreaterThan(1)
  const trail = await page.evaluate(() => window.effectReview.trail())
  expect(trail.length).toBeGreaterThan(1)
  await step(page, 1)
  expect(await page.evaluate(() => window.effectReview.trail())).toEqual(trail)
  expect(errors).toEqual([])
})
