import { bossDefinitions, type BossId } from '../data/bosses'
import { enemyKinds, miniNames, type EnemyKind } from '../data/enemies'
import GUI from 'lil-gui'
import { tuning } from '../data/tuning'
type Leaf = number | boolean | string
type Tree = { [key: string]: Leaf | Tree }
const root = tuning as unknown as Tree,
  key = 'courtyard.tuning.v6'
const titles: Record<string, string> = {
  stats: '능력치',
  movement: '이동',
  attacks: '공격 목록',
  area: '판정',
  score: '점수',
  weight: '생성 가중치',
  breaksColumns: '기둥 파괴',
  minAscension: '사용 시작 승천',
  corpseFlight: '시체 충돌 지속',
  eightTrailTicks: '8자 궤적 길이',
  xpBase: '레벨 필요 경험치 기본값',
  xpStep: '레벨당 필요량 증가',
  pointsPerLevel: '레벨당 스탯 점수',
  strengthAttack: '힘 공격력 보너스',
  vitalityHp: '체력 보너스',
  enduranceStamina: '지구력 스태미나 보너스',
  enduranceRegen: '지구력 재생 보너스',
  techniqueCrit: '기교 크리 확률 보너스',
  techniqueMultiplier: '기교 크리 피해 보너스',
  gruntDrop: '졸개 장비 확률',
  propDrop: '기물 장비 확률',
  throwerDrop: '투척병 장비 확률',
  armoredDrop: '중간보스 장비 확률',
  bossXp: '보스 경험치',
  cancelRecovery: '공격 후딜 취소',
  player: '창술사',
  moves: '동작',
  props: '기물 · 물약',
  enemies: '적',
  director: '생성',
  boss: '성문 파쇄자',
  stalker: '쌍검 추적자',
  behemoth: '뿔 달린 거수',
  feel: '손맛 연출',
  hitStop: '대상별 타격 멈춤',
  normal: '일반몹',
  mini: '중간보스',
  light: '평타',
  critLight: '평타 크리 추가',
  superArmor: '공격 슈퍼아머',
  visuals: '화면 효과 기본값',
  shake: '흔들림 세기 (%)',
  blur: '블러 세기 (%)',
  effects: '전투 효과 세기 (%)',
  particles: '전투 입자 수 (%)',
  camera: '카메라',
  light1: '평타 1',
  light2: '평타 2',
  light3: '평타 3',
  light4: '평타 4',
  heavy1: '찌르기',
  heavy2: '회전 베기',
  heavy3: '8자 베기',
  heavy4: '선풍',
  spinFinish: '선풍 마무리',
  fury: '퓨리',
  slam: '내려찍기',
  toss: '던지기',
  hp: '체력',
  stamina: '스태미나',
  attack: '공격력',
  attackSpeed: '공격속도 (%)',
  speed: '속도',
  regen: '초당 재생',
  regenDelay: '재생 지연',
  crit: '크리 확률',
  critMultiplier: '크리 배율',
  exhaust: '탈진 길이',
  buffer: '선입력 길이',
  chainIdle: '단계 유지 시간',
  furyWindow: '퓨리 입력 창',
  furyAimAngle: '퓨리 조준 각도',
  furyAimRange: '퓨리 조준 거리',
  dashSpeed: '대시 속도',
  dashStart: '대시 시작 소모',
  dashDrain: '대시 초당 소모',
  dashSmash: '대시 스매시',
  keepChain: '퓨리 단계 유지',
  rollCost: '구르기 소모',
  rollTicks: '구르기 길이',
  invStart: '무적 시작',
  invEnd: '무적 끝',
  rollDistance: '구르기 거리',
  flinch: '움찔 길이',
  down: '넘어짐 길이',
  wakeInv: '기상 무적',
  spinSpeed: '선풍 이동',
  eightSpeed: '8자 이동',
  eightTurn: '8자 회전',
  minHits: '최소 타수',
  exhaustRecovery: '탈진 후딜',
  damageSpread: '피해 편차',
  groggyBonus: '그로기 추가 피해',
  poiseDelay: '경직 감소 지연',
  poiseDecay: '초당 경직 감소',
  wind: '선딜',
  active: '판정',
  recovery: '후딜',
  link: '연계 시작',
  power: '피해 배율',
  shape: '판정 모양',
  reach: '범위',
  width: '폭',
  angle: '각도',
  cost: '시작 소모',
  poise: '경직치',
  interval: '타격 간격',
  drain: '초당 소모',
  pillarHp: '기둥 체력',
  liftTicks: '들기 시간',
  carrySpeed: '운반 이동 배율',
  drinkTicks: '음용 시간',
  drinkCommit: '음용 확정',
  instantHp: '즉시 회복률',
  healFraction: '지속 회복률',
  healTicks: '회복 지속',
  boostTicks: '재생 강화 지속',
  staminaBoost: '재생 강화 배율',
  maxStock: '물약 보유 상한',
  respawn: '복구 주기',
  pickRange: '들기 거리',
  dropChance: '물약 드롭률',
  throwSpeed: '던지기 속도',
  throwRange: '던지기 사거리',
  slamOffset: '내려치기 중심 거리',
  firstAct: '최초 등장 막',
  maxAlive: '종별 동시 상한',
  ranged: '원거리 분류',
  minRange: '최소 사거리',
  maxRange: '최대 유지 거리',
  followUp: '후속 예고',
  push: '밀기 거리',
  lock: '방향 고정 시간',
  stun: '충돌 기절',
  spacing: '대열 간격',
  turn: '초당 회전 (라디안)',
  lead: '호위 거리',
  search: '호위 탐색 반경',
  brokenTicks: '방패 파괴 시간',
  brokenDamage: '파괴 중 추가 피해',
  silence: '연주 중단',
  beat: '북소리 간격',
  deathStagger: '사망 경직',
  friendly: '아군 피해',
  shield: '방패병',
  charger: '돌격병',
  powder: '화약병',
  net: '그물꾼',
  drummer: '북잡이',
  berserker: '광전사',
  oil: '기름 단지병',
  pike: '장창병 대열',
  grunt: '졸개',
  ...miniNames,
  hound: '사냥개',
  mortar: '박격포',
  thrower: '투척병',
  cool: '재사용 대기',
  damage: '피해',
  radius: '반경',
  xp: '경험치',
  groggy: '그로기 시간',
  slamWind: '내려찍기 선딜',
  slamReach: '내려찍기 범위',
  slamDamage: '내려찍기 피해',
  shotSpeed: '탄속',
  initial: '초기 목표 수',
  growth: '초당 목표 증가',
  cap: '동시 상한',
  spawnMin: '생성 거리 하한',
  spawnMax: '생성 거리 상한',
  spawnRate: '초당 생성',
  wavePeriod: '공세 주기',
  waveLength: '공세 길이',
  waveRate: '공세 배율',
  armorPeriod: '철갑병 증가 주기',
  armorCap: '철갑병 상한',
  rangedStart: '투척병 해금',
  rangedPeriod: '투척병 증가 주기',
  rangedCap: '투척병 상한',
  attackers: '동시 공격 수',
  act1Cap: '1막 동시 상한',
  act2Cap: '2막 동시 상한',
  act3Cap: '3막·연장전 동시 상한',
  ascensionCapStep: '상한이 늘어나는 승천 간격',
  ascensionCapBonus: '승천 상한 최대 증가',
  archerWaveCount: '궁수 진형 투척병 수',
  attackSlots: '동시 조준·투척 수',
  extraSlotAscension: '조준 자리가 늘어나는 승천',
  extraAttackSlots: '승천 조준 자리 증가',
  recoveryTicks: '투척 후 정지 (틱)',
  retreatSpeed: '후퇴 속도 (m/s)',
  retreatDistance: '후퇴 거리 (m)',
  retreatCooldownTicks: '후퇴 재사용 대기 (틱)',
  cowerRange: '움츠림 거리 (m)',
  cowerDamageBonus: '움츠림 받는 피해 증가율',
  cowerAttack: '움츠림 약공격',
  checkVisibility: '카메라 시야 확인',
  screenInset: '화면 가장자리 안쪽 여유',
  difficultyGain: '난이도 상승률',
  height: '키',
  intro: '등장 시간',
  sweep: '횡베기',
  triple: '3연타',
  charge: '돌진',
  second: '2국면',
  rest: '후딜',
  ringWidth: '고리 두께',
  ringSpeed: '고리 속도',
  ringReach: '고리 사거리',
  ringDamage: '고리 피해',
  ringGap: '두 고리 간격',
  wind1: '첫 예고',
  wind2: '둘째 예고',
  wind3: '셋째 예고',
  damage1: '첫 피해',
  damage2: '둘째 피해',
  damage3: '셋째 피해',
  threshold: '전환 체력 비율',
  roar: '포효 길이',
  summon: '증원 수',
  faster: '예고 단축률',
  flash: '번쩍임 길이',
  launch: '발사 속도',
  lift: '발사 높이',
  gravity: '낙하 가속',
  stagger: '충돌 경직',
  lightStagger: '평타 경직',
  spinStagger: '선풍 경직',
  smashStagger: '스매시 경직',
  critStagger: '크리 경직',
  furyStagger: '퓨리 경직',
  propStagger: '기물 경직',
  enemyWindGlow: '공격 예고 발광 세기',
  hitGlow: '피격 발광 세기',
  staggerRecoil: '피격 움찔 크기',
  shakeHeavy: '휩쓸기 흔들림',
  shakeCrit: '크리 흔들림',
  shakeFury: '퓨리 흔들림',
  shakeProp: '기물 흔들림',
  shakeBoss: '보스 흔들림',
  shakeDecay: '흔들림 감쇠',
  shakeDistance: '흔들림 거리',
  furyZoom: '퓨리 시야 축소',
  blurFury: '퓨리 블러',
  blurHit: '강2·스매시 크리 블러',
  blurDash: '대시 가장자리 블러',
  blurHitTicks: '타격 블러 지속',
  blurEdgeStart: '대시 블러 시작 위치',
  blurRenderScale: '블러 렌더 해상도',
  blurFuryFocusX: '퓨리 블러 중심 가로 이동',
  blurFuryFocusY: '퓨리 블러 중심 세로 이동',
  trailTicks: '궤적 길이',
  numberTicks: '피해 숫자 지속',
  numberScale: '피해 숫자 크기',
  soundGain: '효과음 크기',
  voiceLimit: '동시 소리 상한',
  pitchSpread: '음높이 편차',
  slowSeconds: '마지막 일격 길이',
  slowRate: '마지막 일격 배속',
  distance: '거리',
  fov: '시야각',
  minPitch: '시점 하한',
  maxPitch: '시점 상한',
}
const defaults = structuredClone(root)
const oldImpactDefaults: Record<string, number> = {
  'moves.light1.power': 0.8,
  'moves.light2.power': 0.9,
  'moves.light3.power': 1,
  'moves.light4.power': 1.2,
  'moves.light4.recovery': 22,
}
// V5 stored the whole tuning tree even when only one control was edited.
const oldTempo: Record<string, Leaf> = {}
walk({
  player: { spinSpeed: 3.6, exhaustRecovery: 30 },
  boss: { charge: { rest: 40 } },
  stalker: {
    speed: 5.5, cuts: { rest: 36 }, feint: { rest: 40 }, pass: { wind: 30, rest: 40 },
    leap: { wind: 40, rest: 45 }, knives: { wind: 24, rest: 30 },
  },
  behemoth: {
    speed: 4, rush: { secondWind: 40, rest: 50, tripleRest: 70 }, horn: { wind: 36, rest: 40 },
    kick: { wind: 24, rest: 30 }, stomp: { rest: 50 },
  },
}, (path, value) => { oldTempo[path] = value })
for (const [attack, [wind, recovery, link, power]] of Object.entries({
  light1: [6, 14, 10, .35], light2: [7, 15, 11, .4], light3: [8, 17, 13, .45], light4: [10, 48, 15, .55],
  dashSmash: [6, 18, 10, 1.4], heavy1: [10, 20, 14, 1.6], heavy2: [14, 24, 20, 2.2],
  heavy3: [14, 18, 0, 1.7], heavy4: [12, 16, 0, .65], spinFinish: [6, 20, 14, 3],
  fury: [4, 20, 18, 4.5], slam: [16, 28, 19, 8], toss: [10, 20, 11, 6],
})) {
  walk({ wind, recovery, link, power }, (path, value) => { oldTempo[`moves.${attack}.${path}`] = value })
}
oldTempo['moves.heavy3.interval'] = 16
oldTempo['moves.heavy4.interval'] = 12
function locate(path: string) {
  const parts = path.split('.')
  let node = root
  for (const k of parts.slice(0, -1)) {
    if (!Object.hasOwn(node, k) || typeof node[k] !== 'object') return
    node = node[k] as Tree
  }
  const k = parts.at(-1)!
  if (!Array.isArray(node) && Object.hasOwn(node, k) && typeof node[k] !== 'object') return { node, k }
}
// Old tuning exports addressed one flat record per enemy.
function enemyTuningPaths(path: string): string[] | undefined {
  const match = /^enemies\.(grunt|thrower|armored)\.(\w+)$/.exec(path)
  if (!match) return
  const [, kind, key] = match
  const root = 'enemies.' + kind + '.'
  if (['hp', 'speed', 'radius', 'xp', 'groggy', 'poise'].includes(key)) return [root + 'stats.' + key]
  if (key === 'minRange') return [root + 'movement.minRange']
  const attack = root + 'attacks.' + (kind === 'armored' ? '1.' : '0.')
  if (['width', 'reach', 'angle'].includes(key)) return [attack + 'area.' + key]
  if (kind === 'armored') {
    const slam = root + 'attacks.0.'
    const legacy: Record<string, string> = {
      slamWind: 'wind',
      slamDamage: 'damage',
      slamReach: 'area.reach',
    }
    if (Object.hasOwn(legacy, key)) return [slam + legacy[key]]
    if (key === 'cool' || key === 'active') return [slam + key, attack + key]
  }
  if (['wind', 'active', 'cool', 'damage', 'shotSpeed'].includes(key)) return [attack + key]
}
export function setTuning(path: string, value: unknown): boolean {
  const aliases = enemyTuningPaths(path)
  if (aliases) return aliases.every((p) => setTuning(p, value))
  const ref = locate(path)
  if (!ref) return false
  const { node, k } = ref,
    old = node[k]
  if (typeof value !== typeof old) return false
  if (typeof value === 'number' && (!Number.isFinite(value) || value < 0)) return false
  if (path.startsWith('visuals.') && Number(value) > 100) return false
  if (path === 'growth.xpBase' && Number(value) < 1) return false
  if (
    path.startsWith('growth.') &&
    ['xpBase', 'xpStep', 'pointsPerLevel', 'bossXp'].includes(k) &&
    !Number.isSafeInteger(value)
  )
    return false
  if (
    typeof value === 'string' &&
    (k !== 'shape' || !['circle', 'box', 'ring', 'sector'].includes(value))
  )
    return false
  node[k] = value as Leaf
  return true
}
function walk(obj: Tree, fn: (path: string, v: Leaf) => void, base = '') {
  for (const [k, v] of Object.entries(obj)) {
    const path = base + k
    if (typeof v === 'object' && v) walk(v, fn, path + '.')
    else fn(path, v as Leaf)
  }
}
export function loadTuning() {
  try {
    const raw = localStorage.getItem(key)
    const v5 = localStorage.getItem('courtyard.tuning.v5')
    const v4 = localStorage.getItem('courtyard.tuning.v4')
    const v3 = localStorage.getItem('courtyard.tuning.v3')
    const previous = localStorage.getItem('courtyard.tuning.v2')
    const stored = JSON.parse(
      raw ?? v5 ?? v4 ?? v3 ?? previous ?? localStorage.getItem('courtyard.tuning.v1') ?? '{}',
    )
    const preV5 = raw === null && v5 === null
    if (preV5) {
      for (const [path, value] of Object.entries(stored)) {
        if (enemyTuningPaths(path)) setTuning(path, value)
      }
    }
    const oldDirector: Record<string, number> = {
      'director.initial': 20,
      'director.growth': 0.5,
      'director.rangedStart': 90,
    }
    walk(defaults, (path) => {
      if (raw === null && Object.hasOwn(oldTempo, path) && stored[path] === oldTempo[path]) return
      if (preV5 && Object.hasOwn(oldDirector, path) && stored[path] === oldDirector[path]) return
      if (
        preV5 &&
        v4 === null &&
        Object.hasOwn(oldImpactDefaults, path) &&
        stored[path] === oldImpactDefaults[path]
      )
        return
      if (
        preV5 &&
        v4 === null &&
        v3 === null &&
        (path === 'player.furyWindow' || /^moves\.(light[1-4]|heavy2|fury)\./.test(path))
      )
        return
      if (
        preV5 &&
        v4 === null &&
        v3 === null &&
        previous === null &&
        (path.startsWith('growth.') || path === 'player.chainIdle' || /^moves\..+\.link$/.test(path))
      )
        return
      if (Object.hasOwn(stored, path)) setTuning(path, stored[path])
    })
  } catch {}
}
function values() {
  const vals: Record<string, Leaf> = {}
  walk(root, (p, v) => {
    vals[p] = v
  })
  return vals
}
export function saveTuning() {
  try {
    const overrides = values()
    walk(defaults, (path, value) => {
      if (overrides[path] === value) delete overrides[path]
    })
    localStorage.setItem(key, JSON.stringify(overrides))
  } catch {}
}
export function debugPanel(
  api: {
    spawn: (k: EnemyKind, n: number) => void
    changeAscension: (n: number) => void
    skipToBoss: () => boolean
    skipAct: () => void
    scoreFactor: () => number
    spawnBoss: (type?: BossId) => void
    skipBossPhase: () => void
    setGod: (v: boolean) => void
    setTimeScale: (n: number) => void
    setTuning: (path: string, v: unknown) => unknown
  },
  shapes: (v: boolean) => void,
) {
  const gui = new GUI({ title: '조절 패널', width: 260 })
  gui.close()
  const controls = {
    ascension: 0,
    skip: api.skipToBoss,
    act: api.skipAct,
    get multiplier() {
      return api.scoreFactor().toFixed(2)
    },
    shapes: false,
    god: false,
    rate: 1,
    phase: api.skipBossPhase,
    save: saveTuning,
    export: () => {
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(root, null, 2)], { type: 'application/json' }),
      )
      const a = document.createElement('a')
      a.href = url
      a.download = '전투-수치.json'
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 500)
    },
  }
  gui.add(controls, 'ascension', 0, 20, 1).name('승천 변경 · 재출전').onFinishChange(api.changeAscension)
  gui.add(controls, 'skip').name('보스 시점으로')
  gui.add(controls, 'act').name('다음 막으로')
  gui.add(controls, 'multiplier').name('처치 점수 배율').listen().disable()
  gui.add(controls, 'shapes').name('판정 모양').onChange(shapes)
  gui.add(controls, 'god').name('무적').onChange(api.setGod)
  gui.add(controls, 'rate', 0.1, 8, 0.1).name('시간 배속').onChange(api.setTimeScale)
  const summon = gui.addFolder('적 소환')
  summon.close()
  for (const k of enemyKinds.filter((kind) => kind !== 'hound' && kind !== 'mortar'))
    summon.add({ spawn: () => api.spawn(k, k === 'grunt' ? 10 : 1) }, 'spawn').name(titles[k] + ' 소환')
  for (const type of Object.keys(bossDefinitions) as BossId[])
    summon.add({ spawn: () => api.spawnBoss(type) }, 'spawn').name(bossDefinitions[type].name + ' 소환')
  summon.add(controls, 'phase').name('보스 2국면으로')
  gui.add(controls, 'save').name('브라우저에 저장')
  gui.add(controls, 'export').name('수치 내보내기')
  const build = (gui: GUI, obj: Tree, base: string) => {
    for (const [k, v] of Object.entries(obj)) {
      if ((typeof v === 'string' && k !== 'shape') || (Array.isArray(v) && !v.length)) continue
      if (typeof v === 'object') {
        const f = gui.addFolder(
          Array.isArray(obj) ? '공격 ' + (Number(k) + 1)
            : k === 'growth' ? '성장' : k === 'ranged' ? '원거리몹 공통'
            : base === 'hitStop.' && k === 'boss' ? '보스' : (titles[k] ?? k),
        )
        f.close()
        build(f, v, base + k + '.')
      } else {
        const proxy = { value: v }
        const ctl =
          typeof v === 'string'
            ? gui.add(proxy, 'value', { 부채꼴: 'sector', 상자: 'box', 원: 'circle', 고리: 'ring' })
            : gui.add(proxy, 'value')
        if (typeof v === 'number') {
          ctl.min(0).step(Number.isInteger(v) ? 1 : 0.01)
          if (k === 'blurRenderScale') ctl.min(0.25).max(1).step(0.01)
          if (k === 'blurFury' || k === 'blurHit' || k === 'blurDash') ctl.step(0.001)
          if (k === 'retreatSpeed') ctl.step(0.01)
          if (k === 'screenInset') ctl.max(1)
          if (base === 'player.' && k === 'attackSpeed') ctl.max(150)
        }
        if (base === 'visuals.') ctl.max(100)
        ctl.name(titles[k] ?? k).onChange((n: Leaf) => {
          api.setTuning(base + k, n)
          saveTuning()
        })
      }
    }
  }
  build(gui, root, '')
  return gui
}
