import type { Match } from './combat/practice'
import { showPractice } from './ui/practice'
import { LancerSkin } from './render/lancer-skin'
import { activeSkills, skillRules } from './data/skills'
import { EnemyEffects } from './render/enemy-effects'
import { fortress, stages, maxAscension } from './data/stages'
import { ContactShadows } from './render/contact-shadows'
import { canDeploy, recordScore } from './progression/profile'
import type { Destination } from './ui/preparation'
import * as T from 'three'
import './ui/style.css'
import './ui/preparation.css'
import './ui/keys.css'
import './ui/touch.css'
import './ui/objective.css'
import './ui/relics.css'
import './ui/chronicle.css'
import './ui/expedition.css'
import './ui/guide.css'
import './ui/battle.css'
import './ui/fighter.css'
import './ui/portrait.css'
import './ui/practice.css'
import { lookTarget } from './combat/objective'
import { neutral, type Input } from './core/input'
import { FixedLoop } from './core/loop'
import { FrameProfile } from './core/frame-profile'
import { Game, bot } from './core/game'
import { Random, clamp, angleDelta, facing, type Vec } from './core/math'
import { tickUnit } from './core/tempo'
import { isAttack } from './data/moves'
import { tuning } from './data/tuning'
import type { EnemyKind } from './data/enemies'
import type { Enemy } from './entities/enemy'
import { Boss } from './entities/boss/boss'
import type { BossId } from './data/bosses'
import { Stage } from './render/stage'
import { CrowdSkin } from './render/enemies'
import { BossSkin } from './render/boss'
import { ObjectSkin } from './render/objects'
import { AstralFX } from './render/astral-fx'
import { RelicFX } from './render/relic-fx'
import { Effects } from './render/effects'
import { AudioDirector } from './audio/director'
import { Sound } from './audio/sound'
import type { Debris } from './physics/debris'
import { Controls } from './ui/controls'
import { mobileTouch, TouchControls } from './ui/touch'
import { HUD } from './ui/hud'
import { debugPanel, loadTuning, setTuning as changeTuning } from './ui/debug'
import { attributes, generateEquipment } from './progression/equipment'
import {
  addXp,
  createProfile,
  freePoints, fighterFor, switchFighter,
  settle,
  snapshotBuild,
  storeEquipment,
} from './progression/profile'
import { loadProfile, saveProfile } from './progression/save'
import { record } from './progression/run'
import { type Binding } from './ui/bindings'
import { VisualSettings } from './ui/visual-settings'
import type { DestructionEffects } from './render/destruction-fx'
import type { PropVisual } from './world/objects'
import { CombatFx } from './render/combat-fx'
import { loadView, nextView, saveView, viewLabels } from './render/camera-view'
import { markOutfit, outfits, type Outfit } from './ui/outfit-pick'

const options = new URLSearchParams(location.search)
loadTuning()
const touchDevice = mobileTouch()
const visuals = new VisualSettings(touchDevice)
const canvas = document.querySelector<HTMLCanvasElement>('#arena')!
const seed = options.has('seed') ? Number(options.get('seed')) : Date.now()
const stage = new Stage(canvas, visuals.graphics),
  crowd = new CrowdSkin(stage),
  objects = new ObjectSkin(stage)
stage.view = loadView(touchDevice)
const bossSkins = (['breaker','stalker','behemoth'] as const).map(type=>new BossSkin(stage,type))
const destination: Destination = { id: 1, ascension: 0, debugUnlocked: false }
const enemyEffects = new EnemyEffects(stage.scene)
const relicFX = new RelicFX(stage.scene)
const astralFX = new AstralFX(stage.scene)
const contactShadows = new ContactShadows(stage.scene)
const effects = new Effects(stage, touchDevice, options.get('review') === '1'),
  audio = new Sound(seed),
  audioDirector = new AudioDirector(audio),
  loop = new FixedLoop(),
  projection = new T.Vector3(),
  bossFocus = new T.Vector3()
const frameProfile =
  options.get('profile') === '1'
    ? new FrameProfile(stage.renderer.getContext() as WebGL2RenderingContext)
    : undefined
let game = new Game(seed),
  profile = loadProfile(localStorage,fighterFor(stage.outfit)),
  round = 0,
  debris: Debris | undefined,
  autoplay = options.get('autoplay') === '1',
  scale = 1,
  god = false,
  slow = 0,
  fps = 0
let destruction: DestructionEffects | undefined
let combatFx: CombatFx | undefined
const combatAtlas = options.get('gfx') === 'graybox' ? undefined : CombatFx.load().catch(() => undefined)
const propCues: PropVisual[] = []
const replacedBursts = new Set<Game['events'][number]>()
let fractureLandings = 0, majorLandings = 0, crackCues = 0
let last = performance.now(),
  frames = 0,
  period = last,
  lastHUD = -1,
  lastPhase = ''
let settingsReturn: 'prepare' | 'paused' = 'prepare'
let binding: Binding | undefined
const controls = new Controls(
  canvas,
  options.get('nolock') === '1',
  () => game.phase === 'play',
  pause,
  () => {
    audio.muted = !audio.muted
  },
  () => audio.unlock(),
  () => hud.warnKeyboardLock(),
  () => cycleView(),
  focusTarget,
)
function focusTarget(boss?:number) {
  if (game.phase !== 'play') return
  const target = boss===undefined ? lookTarget(game) : game.bosses[boss]
  if (target) controls.turnTo(target)
}
// Sound is decoration: whatever goes wrong in it must never stop the frame loop or the simulation.
let audioFault = false
function guardAudio(run: () => void) {
  try { run() } catch (error) {
    if (!audioFault) console.warn('소리 처리 중 오류가 나 이번 판은 일부 소리가 빠질 수 있습니다.', error)
    audioFault = true
  }
}
function showPhase() {
  hud.sound ??= audio
  controls.protectExit(game.phase !== 'start' && game.phase !== 'result')
  hud.update(game, audio.muted)
  if (game.phase !== 'play') touch.clear()
  touch.update(game)
}
const hud = new HUD(
  () => profile,
  () => persist(),
  () => controls.bindings,
  visuals,
  destination,
  (id) => {
    audio.unlock()
    if (id === 'focus') focusTarget()
    if (id.startsWith('focus/')) focusTarget(Number(id.slice(6)))
    if (id === 'start') {
      if (!touch.enabled) hud.acknowledgeIntro()
      api.start()
      if(touch.enabled&&!touch.portrait)void touch.fullscreen()
    }
    if (id === 'prepare') api.restart()
    if (id === 'practice') showPractice(destination.id, enterPractice)
    if (id === 'repeat' && game.practice){
      const {id,opponent,eased}=game.practice
      enterPractice({id,opponent,eased})
    }
    if (id === 'deploy') {
      touch.enterArena(destination.id,()=>{
        if (api.deploy() && !touch.enabled) void controls.enter()
      })
    }
    if (id === 'return' && game.phase === 'paused') {
      game.phase = 'result'
      finishRun()
      showPhase()
    }
    if (id === 'resume') {
      pause()
      if (!touch.enabled) void controls.enter()
    }
    if (id === 'settings' && (game.phase === 'prepare' || game.phase === 'paused')) {
      settingsReturn = game.phase
      game.phase = 'settings'
      showPhase()
    }
    if (id === 'settings-back') pause()
    if (id.startsWith('outfit/')) chooseOutfit(id.slice(7) as Outfit)
    if (id.startsWith('bind/')) {
      binding = id.slice(5) as Binding
      hud.settings(binding)
    }
    if (id === 'bind-cancel' || id === 'bind-reset') {
      if (id === 'bind-reset') controls.resetBindings()
      binding = undefined
      hud.settings()
    }
  },
)
const touch = new TouchControls(canvas, controls, () => game.phase === 'play', pause, () => cycleView())
if (touch.enabled) controls.pitch = 14
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
hud.touch = touch
touch.setView(stage.view)
/** Hero outfit from the title / preparation toggle. The other model streams in; the current one stays until it is ready. */
let switching: Outfit | undefined
let switchSerial=0
async function selectFighter(outfit: Outfit) {
  if((stage.outfit==='gem')!==(outfit==='gem') && game.phase!=='start' && game.phase!=='prepare')return
  const serial=++switchSerial
  switching=outfit
  markOutfit(stage.outfit, outfit === stage.outfit ? undefined : outfit)
  let error=false
  try {
    await stage.setOutfit(outfit)
    if(serial===switchSerial) {
      const selected=switchFighter(profile,fighterFor(stage.outfit))
      if(selected!==profile){
        profile=selected
        persist()
        audioDirector.selectHero(profile.fighter==='gem')
      }
      markOutfit(stage.outfit)
      if(game.phase==='prepare')hud.refreshPreparation()
    }
  } catch(e) {
    error=true
    throw e
  } finally {
    if(serial===switchSerial) {
      switching=undefined
      markOutfit(stage.outfit,undefined,error)
    }
  }
}
function chooseOutfit(outfit: Outfit) {
  if (!outfits.includes(outfit)) return
  if(outfit==='light' && stage.outfit==='light')outfit='jacket'
  void selectFighter(outfit).catch(() => { /* The picker keeps the previous actor and offers a retry. */ })
}
/** Near / middle / far follow camera (V key, the touch view button). View only. */
function cycleView() {
  stage.view = nextView(stage.view)
  saveView(stage.view)
  touch.setView(stage.view)
  hud.showView(viewLabels[stage.view])
}
function persist() {
  hud.setSaveStatus(saveProfile(localStorage, profile))
}
function pause() {
  if (game.phase === 'play') {
    game.phase = 'paused'
    controls.clear()
    if (document.pointerLockElement) document.exitPointerLock()
  } else if (game.phase === 'paused') {
    if (touch.portrait) return
    game.phase = 'play'
    controls.clear()
  } else if (game.phase === 'settings') {
    binding = undefined
    game.phase = settingsReturn
  }
  showPhase()
}
function captureBinding(event: Event, code: string) {
  if (!binding || game.phase !== 'settings') return
  event.preventDefault()
  event.stopImmediatePropagation()
  const action = binding
  if (!controls.rebind(action, code)) return
  binding = undefined
  hud.settings()
  document.querySelector<HTMLElement>(`[data-act="bind/${action}"]`)?.focus()
}
window.addEventListener(
  'keydown',
  (event) => {
    if (!event.repeat) captureBinding(event, event.code)
  },
  true,
)
window.addEventListener(
  'mousedown',
  (event) => {
    if ((event.target as HTMLElement).id === 'bind-target') captureBinding(event, 'Mouse' + event.button)
  },
  true,
)
window.addEventListener('contextmenu', (event) => {
  if (game.phase === 'settings') event.preventDefault()
})
function visible(p: Vec, horizontal = 1.1, vertical = 1.18) {
  projection.set(p.x, 1, p.z).project(stage.camera)
  return (
    projection.z >= -1 &&
    projection.z <= 1 &&
    Math.abs(projection.x) < horizontal &&
    Math.abs(projection.y) < vertical
  )
}
let hasCombatView = false
function rangedVisible(p: Vec) {
  const edge = 1 - tuning.ranged.screenInset
  return hasCombatView && visible(p, edge, edge)
}
let poseClock = 0, idleStart = 0, walked = 0, lastDistance = 0, frozen = false
let poseSpeed = 1
let bloodStart = -Infinity, awakenStart = -Infinity, hurtUntil = -Infinity, deathStart = Infinity
function enterPractice(match:Match){
  touch.enterArena(match.id,()=>{
    if(game.phase==='result')api.restart()
    if(deploy(match)&&!touch.enabled)void controls.enter()
  })
}
function deploy(match?:Match) {
  if (game.phase !== 'prepare' || touch.portrait || switching) return false
  const selected = stages.find((s) => s.id === (match?.id??destination.id))
  if (
    !selected?.map ||
    (!match && !destination.debugUnlocked && !canDeploy(profile, selected.id, destination.ascension))
  )
    return false
  const build={...snapshotBuild(profile),greatsword:stage.outfit==='gem'}
  const next=new Game(seed,build,match?0:round,selected,match?0:destination.ascension,match?createProfile(profile.fighter):profile)
  if(match&&!next.beginPractice(match))return false
  if(!match)round++
  game=next
  stage.enterRegion(selected.id)
  if(stage.mode==='fortress')void stage.regalia.select(selected.id)
  void crowd.army?.gear.select(selected.id)
  if (selected.id===1 && stage.mode==='fortress' && stage.spirits.requested!==1)void stage.spirits.select(1)
  game.objects.onVisual = cue => propCues.push(cue)
  game.visible = visible
  game.rangedVisible = rangedVisible
  hasCombatView = false
  for(const skin of bossSkins)skin.reset()
  crowd.field?.reset()
  game.god = god
  controls.clear()
  poseClock = idleStart = walked = lastDistance = 0
  frozen = false
  poseSpeed = 1
  bloodStart = awakenStart = hurtUntil = -Infinity
  deathStart = Infinity
  effects.reset()
  enemyEffects.reset()
  relicFX.reset()
  astralFX.reset()
  combatFx?.reset()
  objects.reset()
  debris?.clear()
  destruction?.clear()
  propCues.length = 0
  fractureLandings = majorLandings = crackCues = 0
  stage.resetColumns()
  audio.reset()
  audioDirector.reset()
  hud.reset()
  stage.chase.reset()
  controls.pitch = touch.enabled ? 14 : 12
  stage.focus.set(0, 1, 0)
  lastHUD = -1
  lastPhase = ''
  slow = 0
  game.start()
  if(match)focusTarget()
  showPhase()
  return true
}
const api = {
  frameStats: () => ({
    tick: game.tick, armyDraws: crowd.army?.calls ?? 0, armyVisible: crowd.army?.count ?? 0,
  }),
  setOutfit: (outfit: Stage['outfit']) => selectFighter(outfit),
  getState: () => {
    const p = game.player,
      b = game.boss,
      c = game.counts()
    return {
      outfit: stage.outfit,
      stage: game.phase === 'prepare' ? destination.id : game.stage.id,
      ascension: game.phase === 'prepare' ? destination.ascension : game.ascension,
      act: game.act,
      score: game.score.total,
      chain: game.score.chain,
      progress: {
        phase: game.progress.phase,
        defeated: game.progress.defeated,
        remaining: Math.max(0, game.progress.remaining),
        cleanup: game.progress.phase === 'cleanup' ? game.normalEnemies.length : 0,
      },
      cleared: game.cleared,
      clearedAt: game.clearedAt,
      tick: game.tick,
      timeSec: game.tick / 60,
      phase: game.phase,
      practice: game.practice?.opponent,
      cameraYaw: game.cameraYaw,
      cameraView: stage.view,
      lockId: game.focused?.id ?? null,
      cameraFov: stage.camera.fov,
      cameraPitch: stage.pitch,
      cameraDistance: stage.chase.range,
      cameraAspect: stage.camera.aspect,
      canvasAspect: stage.renderer.domElement.clientWidth / stage.renderer.domElement.clientHeight,
      // Which way the hero model actually faces (atan2 of its world +Z), and any stray tilt about X/Z.
      heroFacing: (() => { const d = stage.hero.root.getWorldDirection(new T.Vector3()); return Math.atan2(d.x, d.z) })(),
      heroTilt: Math.abs(stage.hero.root.rotation.x) + Math.abs(stage.hero.root.rotation.z),
      player: {
        hp: p.hp,
        maxHp: p.maxHp,
        stamina: p.stamina,
        greatsword: !!p.blade,
        absorbing: p.absorbing,
        charged: p.bladeCharged,
        reclaimable: p.blade?.reserve??0,
        maxStamina: p.maxStamina,
        state: p.state,
        age: p.age,
        hitStop: p.stop,
        yaw: p.yaw,
        chain: p.chain,
        furyWindowOpen: p.furyWindowOpen,
        furyTicks: p.furyTicks,
        pos: { ...p.pos },
        attack: p.attributes.attack,
        attackSpeed: p.currentAttackSpeed,
        powers: { ...p.attributes.powers },
        crit: p.attributes.crit,
        critMultiplier: p.attributes.critMultiplier,
        unlockedSkills:
          game.phase === 'prepare' || game.phase === 'start'
            ? activeSkills(profile.level, profile.disabledSkills)
            : [...p.unlockedSkills],
        awakenRemainSec: p.awakenRemainSec,
        awakenCooldownSec: p.awakenCooldownSec,
        regen: p.attributes.regen,
        reduction: p.attributes.reduction,
        options: { ...p.attributes.bonuses },
      },
      enemies: { total: game.enemies.length, ...c },
      bosses: game.bosses.map((actor) => ({ type: actor.type, hp: actor.hp, maxHp: actor.maxHp, second: actor.second, pattern: actor.mode })),
      boss: b
        ? {
            type: b.type,
            hp: b.hp,
            maxHp: b.maxHp,
            poise: b.poise.value,
            state:
              b.label() + ' · ' + (b.breath ? '숨 고르기' : { wind: '예고', active: '판정', chase: '접근', rest: '후딜' }[b.state]),
          }
        : null,
      kills: game.kills,
      fps,
      music: audio.nowPlaying,
      voice: audio.spoken,
      graphics: { region:stage.regionId,regionReady:stage.regionReady,mode: stage.mode, army:crowd.army?'levy':'mannequin', minis:crowd.field?'field':'mannequin', armyDraws:crowd.army?.calls??0,
        armyVisible:crowd.army?.count??0, regalia:stage.regalia.ready, fittings:stage.regalia.visible, spirit:stage.spirits.ready, beasts:stage.spirits.drawn, faction:crowd.army?.gear.ready??0, hero: stage.hero instanceof LancerSkin ? 'lancer' : 'mannequin',
        motion: stage.hero instanceof LancerSkin ? stage.hero.activeClip : p.state,
        motionTick: stage.hero instanceof LancerSkin ? stage.hero.sampledTick : p.age, quality: visuals.graphics.effective, draws: stage.renderer.info.render.calls,
        triangles: stage.renderer.info.render.triangles, warnings: enemyEffects.warningCount },
      effects: { blurActive: stage.blur.active },
      meta: {
        fighter:profile.fighter,
        level: profile.level,
        xp: profile.xp,
        statPoints: freePoints(profile),
        stats: { ...profile.stats },
        equipped: structuredClone(profile.equipped),
        inventoryCount: profile.inventory.length,
        overflowCount: profile.overflow.length,
        attributes: attributes(tuning.player, profile),
      },
      run: { xpGained: game.xpGained, lootCount: game.loot.length },
    }
  },
  start: () => {
    if (game.phase === 'start') api.restart()
  },
  restart: () => {
    game.phase = 'prepare'
    controls.clear()
    controls.exit(touch.enabled)
    showPhase()
  },
  selectStage: (id: number, ascension: number) => {
    if (
      !['start', 'prepare', 'result'].includes(game.phase) ||
      !Number.isInteger(ascension) ||
      ascension < 0 ||
      ascension > maxAscension
    )
      return false
    if (
      !stages.find((s) => s.id === id)?.map ||
      (!destination.debugUnlocked && !canDeploy(profile, id, ascension))
    )
      return false
    Object.assign(destination, { id, ascension })
    hud.refreshPreparation()
    return true
  },
  unlockAll: () => {
    destination.debugUnlocked = true
    hud.refreshPreparation()
  },
  skipToBoss: () => game.skipToBoss(),
  deploy:()=>deploy(),
  spawn: (kind: EnemyKind, count = 1) => game.spawn(kind, Math.floor(count)),
  spawnBoss: (type?: BossId) => game.spawnBoss(type),
  skipBossPhase: () => game.skipBossPhase(),
  setGod: (v: boolean) => {
    god = game.god = !!v
  },
  setTimeScale: (n: number) => {
    if (Number.isFinite(n)) scale = clamp(n, 0.05, 12)
  },
  setAutoplay: (v: boolean) => {
    autoplay = !!v
    controls.clear()
  },
  setLevel: (n: number) => {
    if (!Number.isSafeInteger(n) || n < 1) return false
    profile.level = n
    persist()
    hud.refreshPreparation()
    return true
  },
  grantXp: (n: number) => {
    if (!Number.isSafeInteger(n) || n <= 0) return
    if (game.phase === 'play' || game.phase === 'paused') game.xpGained += n
    else {
      addXp(profile, n)
      persist()
      hud.refreshPreparation()
    }
  },
  grantLoot: (count: number) => {
    if (!Number.isSafeInteger(count) || count <= 0) return
    const inRun = game.phase === 'play' || game.phase === 'paused'
    const random = new Random(seed ^ profile.nextId ^ 0x442845a1)
    for (let i = 0; i < count; i++) {
      if (inRun) game.loot.push(game.rollLoot())
      else storeEquipment(profile, generateEquipment(random, 0, 0, (destination.id - 1) * 4 + destination.ascension, destination.ascension,profile.fighter))
    }
    if (!inRun) {
      persist()
      hud.refreshPreparation()
    }
  },
  resetSave: () => {
    profile = createProfile(fighterFor(stage.outfit))
    Object.assign(destination, { id: fortress.id, ascension: 0, debugUnlocked: false })
    persist()
    if (game.phase === 'prepare') hud.refreshPreparation()
    else api.restart()
  },
  setTuning: (path: string, v: unknown) => {
    if (!changeTuning(path, v)) return false
    game.player.refreshAttributes()
    hud.refreshPreparation()
    return true
  },
}
declare global {
  interface Window {
    __game: typeof api
    __frameProfile?: { start: () => void; finish: () => unknown }
    effectReview: {
      inspect: () => { mode: string; particles?: number; decals?: number; warnings?: number; limit?: number; draws: number; triangles: number;
        programs: number; textures: number; warm: boolean; ticks: number; maxTicks: number; ghosts: Effects['ghostStats'] }
      enable: (enabled: boolean) => void
      trail: () => number[][][]
      burst: (pos: Vec, radius: number) => void
    }
    miniReview: {
      pose: () => ReturnType<NonNullable<typeof crowd.field>['inspect']>
      combat: () => typeof game.minis
      destroy: (enemy: Enemy) => void
    }
    propReview: {
      world: () => Game
      resume: () => void
      inspect: () => { models: boolean; physics: boolean; pieces: number; landings: number; majorLandings: number; cracks: number;
        dust: number; chips: number; decals: number; flights: number; columns: ReturnType<Stage['columnVisuals']> }
    }
  }
}
// The console API can grant levels, loot and invulnerability, so a plain visit does not get it.
// Any developer query flag (used by the tests and the review captures) still opens it.
document.querySelector('#art-failed [data-retry]')?.addEventListener('click', () => location.reload())
document.querySelector('#art-failed [data-dismiss]')?.addEventListener('click', () => {
  document.querySelector<HTMLElement>('#art-failed')!.hidden = true
})
const devAccess = import.meta.env.DEV || ['review', 'debug', 'nolock', 'seed', 'profile'].some((k) => options.has(k))
if (devAccess) window.__game = api
// Alt-tabbing out of a fight pauses it; headless review and test runs never hold focus, so they are exempt.
window.addEventListener('blur', () => {
  if (game.phase === 'play' && !options.has('nolock') && options.get('review') !== '1') pause()
})
let reviewStepping = false
let combatArtReady = false
let maxFrameTicks = 0
if (options.get('review') === '1') Object.assign(window, {
  propReview: {
    world:()=>game,
    resume:()=>{ reviewStepping = false },
    inspect:()=>({models:Boolean(stage.destruction),physics:Boolean(debris),pieces:debris?.propCount??0,
      landings:fractureLandings,majorLandings,cracks:crackCues,flights:enemyEffects.pillarFlights,columns:stage.columnVisuals(),
      ...(destruction?.counts??{dust:0,chips:0,decals:0})}),
  },
  effectReview: {
    inspect: () => ({ mode: combatFx?.enabled ? 'textured' : 'geometry', ...(combatFx?.enabled ? combatFx.counts : {}),
      draws: stage.renderer.info.render.calls, triangles: stage.renderer.info.render.triangles,
      programs: stage.renderer.info.programs?.length ?? 0, textures: stage.renderer.info.memory.textures,
      warm: combatArtReady, ticks: reviewStepping ? 0 : loop.steps, maxTicks: maxFrameTicks, ghosts: effects.ghostStats }),
    enable: (enabled: boolean) => {
      if (!combatFx) return
      combatFx.enabled = enabled
      document.documentElement.classList.toggle('combat-fx', enabled)
    },
    trail: () => effects.trailPoints(),
    burst: (pos: Vec, radius: number) => {
      combatFx?.explode(pos, radius)
      enemyEffects.blast(pos, radius, game.tick)
    },
  },
  miniReview: {
    pose:()=>crowd.field?.inspect()??[],
    combat:()=>game.minis,
    destroy:(enemy:Enemy)=>game.kill(enemy),
  },
  bossReview: {
    actors:()=>game.bosses,
    marks:(show:boolean)=>{effects.showReviewMarks(show);enemyEffects.showReviewMarks(show)},
    pose:()=>bossSkins.map(s=>({type:s.type,model:s.status,clip:s.clip,time:s.sampledTick})),
    tell:(index:number)=>game.bosses[index].tell(game),
    placePlayer:(x:number,z:number)=>{game.player.pos={x,z};game.player.prev={x,z}},
    counter:()=>game.bosses[0].deflect(game,{id:0,attack:'light1',origin:game.player.pos,
      yaw:game.player.yaw,area:game.bosses[0].area(),hit:new Set(),connected:false}),
    columns:()=>game.columns,
    shots:()=>game.shots,
    landmark:(id:BossId,name:string)=>bossSkins.find(s=>s.type===id)?.landmark(name)?.toArray(),
    kill:()=>game.kill(game.bosses[0]),

    project:(x:number,z:number)=>{
      projection.set(x,.055,z).project(stage.camera)
      return [(projection.x+1)*innerWidth*.5,(1-projection.y)*innerHeight*.5]
    },
  },
  armyReview: {
    actors:()=>game.enemies,
    trellis:()=>crowd.army?.trellis??false,
    look:(eye:number[],target:number[],fov:number)=>{
      const camera=stage.camera.clone();camera.position.fromArray(eye);camera.lookAt(new T.Vector3().fromArray(target))
      stage.reviewCamera={pos:eye,quat:camera.quaternion.toArray(),fov}
    },
    sample:()=>{
      reviewStepping=true
      game.tick++
      return game.enemies.map(e=>{
        const m=crowd.army?.advance(e,game.tick)
        return {kind:e.kind,name:m?.name,tick:m?.time,row:m?.row}
      })
    },
  },
  inspectSpearTips: () => {
    const front=new T.Vector3(),back=new T.Vector3(),base=new T.Vector3()
    stage.hero.sampleTrail(front,base,1);stage.hero.sampleTrail(back,base,-1)
    return [front.toArray(),back.toArray()]
  },
  frameLancerReview: (angle:number,distance:number,height:number,targetHeight:number) => {
    const root=stage.hero.root, yaw=root.rotation.y+angle
    const center=root.position.clone().add(new T.Vector3(0,targetHeight,0))
    const eye=new T.Vector3(-Math.sin(yaw)*distance,height-targetHeight,-Math.cos(yaw)*distance).add(center)
    const camera=stage.camera.clone()
    camera.position.copy(eye);camera.lookAt(center)
    stage.reviewCamera={pos:eye.toArray(),quat:camera.quaternion.toArray(),fov:43}
  },
  stepReview: (count:number, command?:Partial<Input>) => {
    reviewStepping=true
    const seen=new Set<string>()
    for (let i=0;i<Math.min(600,Math.max(0,count));i++) {
      const input = command ? {...neutral(),...command,pressed:i===0?command.pressed??[]:[]} : undefined
      tick(input)
      pose(1)
      if(stage.hero instanceof LancerSkin) {
        seen.add(stage.hero.activeClip)
        if(stage.hero.lowerClip) seen.add(stage.hero.lowerClip)
      }
    }
    return [...seen]
  },
  reviewEncounter: (kind:'prop'|'target'|'medium'|'strong'|'horn'|'fatal') => {
    const p=game.player
    if(kind==='prop') {
      const prop=game.objects.items.find(o=>o.alive && o.kind==='rock')
      if(prop) prop.pos={x:p.pos.x,z:p.pos.z+.7}
    } else if(kind==='target') {
      game.spawn('grunt',1)
      const enemy=game.enemies.at(-1)!
      enemy.pos=enemy.prev={x:p.pos.x,z:p.pos.z+1.65}
    } else {
      if(p.hurt(kind==='fatal'?p.maxHp*3:50,kind==='medium'?'medium':'strong')){
        hurtUntil=poseClock+3
        if(kind==='horn') p.launchAt=p.tick
      }
    }
  },
  setReviewCamera: (pose: Stage['reviewCamera']) => { stage.reviewCamera = pose },
  inspectCombatView: () => {
    let visible = 0, winding = 0, nearest = Infinity, heading = 0
    for (const e of game.enemies) {
      const dx = e.pos.x-game.player.pos.x, dz=e.pos.z-game.player.pos.z
      const distance=Math.hypot(dx,dz)
      if (distance<nearest) { nearest=distance; heading=Math.atan2(dx,dz) }
      projection.set(e.pos.x,1,e.pos.z).project(stage.camera)
      if (Math.abs(projection.x)>.84 || Math.abs(projection.y)>.78 || Math.abs(projection.z)>1) continue
      if (Math.hypot(e.pos.x-game.player.pos.x,e.pos.z-game.player.pos.z)>13) continue
      visible++
      if (e.state === 'wind') winding++
    }
    return {visible,winding,nearest,heading,marks:enemyEffects.visibleMarks(stage.camera)}
  },
})
if (frameProfile)
  window.__frameProfile = {
    start: () => frameProfile.start(),
    finish: () => ({ ...frameProfile.finish(), ...stage.renderer.info.render }),
  }
game.visible = visible
game.rangedVisible = rangedVisible
if (options.get('debug') === '1')
  debugPanel(
    {
      ...api,
      changeAscension(n) {
        const playing = game.phase === 'play' || game.phase === 'paused'
        api.restart()
        api.unlockAll()
        api.selectStage(destination.id, n)
        if (playing) api.deploy()
      },
      skipAct: () => game.skipAct(),
      scoreFactor: () => game.score.scaled(game.score.chainFactor, game.cleared),
    },
    (v) => {
      effects.debug = v
    },
  )
if (autoplay) {
  api.start()
  api.deploy()
}
function pose(alpha: number, title = false, trailSample = false) {
  const p = game.player,
    r = stage.hero.root
  r.position.set(
    T.MathUtils.lerp(p.prev.x, p.pos.x, alpha),
    p.launchHeight,
    T.MathUtils.lerp(p.prev.z, p.pos.z, alpha),
  )
  // Set all three angles: the hero only ever turns about Y, and a stale X/Z would flip it.
  r.rotation.set(0, title ? 2.62 : p.prevYaw + angleDelta(p.prevYaw, p.yaw) * alpha, 0)
  const release = p.state === 'recover' ? p.releasePose : null
  const action = release?.action ?? p.state
  const struck = p.swingTick === p.tick && isAttack(action)
  const interpolate = trailSample || !(p.stop || frozen || struck)
  const actionRate = (isAttack(p.state) || p.state === 'recover' ? p.attackRate : 1) * poseSpeed
  const frameAge = Math.max(0, p.age - (interpolate ? (1 - alpha) * actionRate : 0))
  const age = release?.age ?? (isAttack(action) ? p.poseAge(action, frameAge) : frameAge)
  const clock = poseClock - (interpolate ? (1-alpha)*poseSpeed : 0)
  stage.hero.pose({
    showcase:title&&!reducedMotion.matches,
    speech:game.phase==='start'||game.phase==='play'?audio.mouth:undefined,
    action,
    age: action === 'idle' ? Math.max(0,clock-idleStart) : age,
    clock, rate: actionRate, frozen: !!p.stop || frozen, moving: lastDistance > .00001,
    distance: walked - (1-alpha)*lastDistance,
    sweep: p.sweepStage, exhausted: p.tick < p.exhaustUntil,
    hitFlash: clock < hurtUntil,
    bloodAge: clock-bloodStart < 28 ? Math.max(0,clock-bloodStart) : undefined,
    awakenAge: clock-awakenStart < skillRules.awakenImmune ? Math.max(0,clock-awakenStart) : undefined,
    airAge: p.state === 'down' && p.tick-p.launchAt < 36 ? p.tick-p.launchAt : undefined,
    deathAge: p.hp <= 0 ? Math.max(0,clock-deathStart) : undefined,
    settle: release ? Math.min(1, frameAge / Math.max(1, p.recovery)) : 0,
    stride: clock,
    fury: p.furyWindowOpen,
    leap: p.state === 'heavy2' && p.sweepStage === 3,
    awakened: p.awakened,
    insight: p.tick < p.insightFlashUntil,
    carrying: p.carrying,
  })
}
function finishRun() {
  if(game.practice){
    controls.exit(touch.enabled)
    return
  }
  if (game.scoreRecord) return
  game.secureLoot()
  const claimed = new Set(game.clearReward?.rewards ?? [])
  settle(
    profile,
    game.xpGained,
    game.loot.filter((item) => !claimed.has(item)),
    record(game),
  )
  game.scoreRecord = recordScore(profile, game.stage.id, game.ascension, game.score.total)
  persist()
  controls.exit(touch.enabled)
}
function propEffects() {
  replacedBursts.clear()
  const art = stage.destruction, fx = destruction, quality = visuals.graphics.effective
  if (art && fx) for (const cue of propCues) {
    if (cue.type === 'pillarCrack') {
      crackCues++
      if (cue.stage < 3) {
        const heavy = cue.stage === 2
        const point = {x:cue.pos.x-(heavy?.47:.18),z:cue.pos.z+.63}
        fx.burst('pillar',point,cue.yaw,game.tick,quality,undefined,'chip',undefined,heavy?3.07:2.38)
      }
    } else if (cue.type === 'thrownPillar') {
      const {pos,yaw} = cue
      fx.burst('pillar',pos,yaw,game.tick,quality)
      debris?.fracture(art,{kind:'burst',material:'column',pos,yaw},'pillar',quality,(x,z,major)=>{
        fractureLandings++
        if (major) majorLandings++
        fx.burst('pillar',{x,z},yaw,game.tick,visuals.graphics.effective,undefined,major?'land':'impact')
      },true)
    } else {
      const {burst,skin,slot} = cue
      const column = skin === 'pillar'
      const index = column ? game.columns.findIndex(c=>c.pos.x===burst.pos.x && c.pos.z===burst.pos.z) : undefined
      fx.burst(skin,burst.pos,burst.yaw,game.tick,quality,slot!==undefined && slot>=0 ? slot : undefined,'break',index,
        undefined,burst.playerImpact ? poseClock : undefined)
      if (!debris) continue
      replacedBursts.add(burst)
      debris.fracture(art,burst,skin,quality,column ? (x,z,major)=>{
        fractureLandings++
        if (major) majorLandings++
        fx.burst('pillar',{x,z},burst.yaw,game.tick,visuals.graphics.effective,undefined,major?'land':'impact')
        if (major && cue.shake) effects.event({kind:'shake',amount:tuning.feel.shakeProp*.65},game.tick,undefined,undefined,!!game.player.stop)
      } : undefined)
    }
  }
  propCues.length = 0
}
function tick(reviewInput?:Input) {
  if (game.phase !== 'play') {
    if (game.phase !== 'paused') { poseClock++; frozen=false; poseSpeed=1 }
    return
  }
  const timing = game.timing
  let section = timing && performance.now()
  controls.stepFocus(game)
  const input = reviewInput ?? (autoplay ? bot(game) : touch.enabled ? touch.read() : controls.read())
  if (autoplay) {
    const p = game.player
    const opponent = game.boss ?? game.progress.mini
    const heading = opponent ? facing(p.pos, opponent.pos) : p.yaw
    controls.yaw += angleDelta(controls.yaw, heading) * (opponent ? 0.14 : 0.045)
  }
  game.cameraYaw = controls.yaw
  if (timing) {
    timing.measure('input', section!)
    section = performance.now()
  }
  const player=game.player, priorState=player.state, hp=player.hp
  poseSpeed=player.impactClock.nextRate / tickUnit
  frozen=poseSpeed===0
  const fx = combatFx?.enabled ? combatFx : undefined
  fx?.captureActors(game)
  const fallen=game.fallen
  for(const f of fallen)if(f.enemy instanceof Boss)bossSkins.find(s=>s.type===(f.enemy as Boss).type)?.fallen(f.enemy,game.tick+f.wait)
  game.step(input)
  for(const f of game.fallen)if(f.enemy instanceof Boss && !fallen.includes(f))
    bossSkins.find(s=>s.type===(f.enemy as Boss).type)?.fallen(f.enemy,game.tick+f.wait)
  if(crowd.army) {
    for(const e of game.enemies)if(!e.spirit)crowd.army.advance(e,game.tick)
    for(const f of game.enemyCombat.fuses)crowd.army.advance(f.enemy,game.tick)
  }
  astralFX.step(player)
  poseClock+=poseSpeed
  if(player.state!==priorState) idleStart=poseClock
  lastDistance=Math.hypot(player.pos.x-player.prev.x,player.pos.z-player.prev.z)
  walked+=lastDistance
  if (player.bloodFlashUntil===player.tick+28) bloodStart=poseClock
  if (player.awakenUntil===player.tick+skillRules.awakenDuration) awakenStart=poseClock
  if (game.events.some(e=>e.kind==='sound' && e.name==='hurt') || (player.hp<hp && !player.blade && bloodStart!==poseClock)) hurtUntil=poseClock+3
  if (player.hp<=0 && deathStart===Infinity) deathStart=poseClock
  if (timing) timing.measure('combat', section!)
  if ((game.phase as Game['phase']) === 'result') {
    finishRun()
  }
  propEffects()
  const sampled = !!fx && player.awakened && !frozen
  if (fx) {
    if (sampled) sampleSpearPose()
    fx.step(game, stage.hero, poseSpeed)
  }
  for (let i = 0; i < game.events.length; i++) {
    const event = game.events[i]
    const owner = !fx && (event.kind === 'hit' || event.kind === 'armorBreak')
      ? game.bosses.find(e=>e.id===event.id) ?? game.enemies.find(e=>e.id===event.id)
        ?? game.fallen.find(f=>f.enemy.id===event.id)?.enemy : undefined
    effects.event(event, game.tick, fx, owner, !!player.stop)
    fx?.event(event, game.events[i + 1], game)
    if (event.kind === 'blast' && !fx) enemyEffects.blast(event.pos, event.radius, game.tick)
    if (event.kind === 'sound') audio.play(event.name)
    guardAudio(() => audioDirector.event(event, game))
    if (event.kind === 'burst' && !replacedBursts.has(event)) {
      const body=event.material==='body'?fallen.find(f=>f.enemy.kind===event.actor &&
        f.enemy.pos.x===event.pos.x && f.enemy.pos.z===event.pos.z)?.enemy:undefined
      if(!(body instanceof Boss) || bossSkins.find(s=>s.type===body.type)?.status!=='armored')
        debris?.burst(event,body?.id,body?.yaw,visuals.graphics.effective)
    }
    if (event.kind === 'bossDeath') slow = Math.max(slow, tuning.feel.slowSeconds)
    if (event.kind === 'breakthrough') {
      slow = 5
      hud.showBreakthrough(game)
      persist()
    }
    if (event.kind === 'loot') hud.showLoot(event.item)
    if (event.kind === 'relic') {
      relicFX.play(event, game.tick)
      hud.showRelic(event.key, game.tick)
    }
  }
  if (!player.stop) effects.releaseShake()
  section = timing && performance.now()
  debris?.step(visuals.graphics.effective)
  if (timing) {
    timing.measure('physics', section!)
    section = performance.now()
  }
  effects.trace(game, sampleSpearPose, poseSpeed, fx, sampled)
  if (timing) timing.measure('trail', section!)
}
function sampleSpearPose(alpha = 1) {
  pose(alpha, false, alpha !== 1)
}
function frame(now: number) {
  const timing = frameProfile?.active ? frameProfile : undefined
  timing?.begin()
  game.timing = timing
  const dt = Math.max(0, (now - last) / 1000)
  visuals.graphics.sample(dt,game.phase === 'play' && stage.mode === 'fortress')
  const fx = combatFx?.enabled ? combatFx : undefined
  const strength = visuals.get('effects') / 100
  fx?.configure(visuals.graphics.effective, strength, visuals.get('particles') / 100)
  effects.configure(fx, strength)
  if (stage.hero instanceof LancerSkin) stage.hero.texturedFire = !!fx
  last = now
  frames++
  if (now - period >= 1000) {
    fps = (frames * 1000) / (now - period)
    frames = 0
    period = now
  }
  const alpha = reviewStepping || !stage.regionReady ? 1 : loop.advance(dt, tick, scale * tuning.feel.gameSpeed * (slow > 0 ? tuning.feel.slowRate : 1))
  if (!reviewStepping) maxFrameTicks = Math.max(maxFrameTicks, loop.steps)
  let section = timing && performance.now()
  if (game.phase === 'play' && slow > 0) {
    slow = Math.max(0, slow - dt)
    if (!slow) hud.endBreakthrough()
  }
  const title = game.phase === 'start'
  pose(alpha, title)
  stage.act=game.act
  stage.particles=visuals.get('particles')/100
  stage.yaw = controls.yaw
  stage.pitch = controls.pitch
  let visibleCrowd = game.fallen.length
    ? game.enemies.concat(game.fallen.filter((f) => f.enemy.kind !== 'boss').map((f) => f.enemy))
    : game.enemies
  if (game.enemyCombat.fuses.length)
    visibleCrowd = visibleCrowd.concat(game.enemyCombat.fuses.map((f) => f.enemy))
  stage.regalia.begin()
  crowd.update(visibleCrowd, alpha, game.tick, game.minis, fx)
  stage.miniLabels.update(game, alpha)
  stage.realmFx.update(game,alpha,strength,stage.tier==='low')
  relicFX.update(game.tick, strength)
  astralFX.update(game.player,strength)
  contactShadows.update(game,alpha)
  if (enemyEffects.update(game,Boolean(crowd.field),stage.destruction,reviewStepping,alpha))
    stage.renderer.shadowMap.needsUpdate = true
  fx?.update(game, reviewStepping)
  for(const skin of bossSkins)skin.update(game.bosses.find(b=>b.type===skin.type),alpha,game.tick,game.ascension,fx)
  objects.update(game, alpha, !!fx)
  stage.updateColumns(game.columns,game.tick,pos=>{
    destruction?.burst('pillar',pos,0,game.tick,visuals.graphics.effective,undefined,'restore')
  })
  destruction?.update(game,alpha,fx,poseClock-(game.player.stop ? 0 : (1-alpha)*poseSpeed))
  fx?.upload()
  if (timing) timing.measure('scene', section!)
  effects.update(game, game.phase === 'play' ? dt : 0, !!fx, timing)
  section = timing && performance.now()
  if (debris?.draw(crowd,stage.camera)) stage.renderer.shadowMap.needsUpdate = true
  stage.regalia.upload()
  crowd.field?.finish(game.minis)
  crowd.army?.finish()
  if (timing) {
    timing.measure('physics', section!)
    timing.gpuStart()
    section = performance.now()
  }
  let entering = 0
  bossFocus.set(0, 0, 0)
  for (const actor of game.bosses) if (actor.intro > 0) {
    entering++
    bossFocus.x += actor.pos.x
    bossFocus.y += actor.type==='breaker'?2.45:actor.type==='behemoth'?1.06:.47
    bossFocus.z += actor.pos.z
  }
  const subject = entering ? bossFocus.multiplyScalar(1 / entering) : undefined
  const player = game.player,
    feel = tuning.feel
  const blurMode = player.furyRushing ? 'fury' : game.tick < effects.blurUntil ? 'hit' : 'dash'
  const blur =
    game.phase === 'play'
      ? blurMode === 'fury'
        ? feel.blurFury
        : blurMode === 'hit'
          ? feel.blurHit
          : player.state === 'roll' ? feel.blurDash*1.5
            : player.state==='walk' ? feel.blurDash*stage.chase.speed*.82 : 0
      : 0
  stage.chase.sample(game,dt,stage.view,stage.camera.aspect,reducedMotion.matches?0:visuals.get('shake')/100,touch.enabled)
  stage.frame(
    Math.min(dt, 0.1),
    title,
    reducedMotion.matches ? 0 : (effects.shake * feel.shakeDistance * visuals.get('shake')) / 100,
    reducedMotion.matches ? 0 : effects.zoom,
    subject,
    game.bosses,
    reducedMotion.matches ? 0 : (blur * visuals.get('blur')) / 100,
    blurMode,
    player.yaw,
    fx,
  )
  hasCombatView = !title
  hud.updateStragglers(game, (pos, height = 1) => {
    projection.set(pos.x, height, pos.z).project(stage.camera)
    return projection
  })
  if (timing) {
    timing.measure('render', section!)
    timing.gpuEnd()
    section = performance.now()
  }
  if (lastHUD !== game.tick || lastPhase !== game.phase) {
    showPhase()
    lastHUD = game.tick
    lastPhase = game.phase
  }
  guardAudio(() => audioDirector.frame(game))
  hud.updateCaption()
  if (timing) {
    timing.measure('hud', section!)
    timing.finishFrame()
  }
  requestAnimationFrame(frame)
}
hud.update(game)
const physics = import('./physics/debris').then(module=>module.Debris.create(stage.scene,()=>stage.assets))
  .catch(error=>{ console.warn('파괴 물리를 초기화하지 못했습니다.',error) })
canvas.addEventListener('ccta:outfitchange', () => {
  effects.loadHero()
  stage.warmScene([stage.hero.root, ...effects.ghostRoots])
})
void stage.load(options.get('gfx') === 'graybox',async (group,art)=>{
  effects.loadHero()
  const pool = await physics
  if (pool && !debris) {
    try { pool.prepare(art); debris = pool }
    catch (error) { console.warn('파괴 물리 풀을 준비하지 못했습니다.',error) }
  }
  if (art) objects.showForWarmup(group)
  objects.warmLooseDebris(group)
  const assets = stage.assets
  const fx = assets && await combatAtlas
  if (fx && assets) {
    await fx.warm(stage.renderer, stage.camera).catch(error => console.warn('전투 효과 준비를 마치지 못했습니다.', error))
    combatFx = fx
    enemyEffects.useCombatFx(fx, assets)
    effects.useCombatFx()
    effects.showForWarmup(group)
    document.documentElement.classList.add('combat-fx')
  }
}).then(() => {
  if(stage.mode==='fortress'){
    // The crowd is on screen from the first second; bosses arrive minutes in. On a slow line the
    // bosses must not compete with it for bandwidth, so they follow one at a time in the background.
    void (async () => {
      await crowd.load(options.get('army')==='trellis',options.get('mini')==='classic')
        .catch(error => console.warn('군세 모델 로딩 실패', error))
      await crowd.army?.gear.select(game.stage.id)
      if(crowd.army) stage.warmScene([crowd.army.group])
      for(const skin of bossSkins) await skin.load(options.get('boss')==='classic')
      combatArtReady = true
    })()
  } else combatArtReady = true
  destruction = stage.breakEffects
  effects.loadHero()
  objects.reset()
  last = performance.now()
  requestAnimationFrame(frame)
})
