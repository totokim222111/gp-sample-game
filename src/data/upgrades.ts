export const equipmentKinds = { spear: '창', greatsword:'대검', armor: '방어구', accessory: '장신구' }
export type EquipmentKind = keyof typeof equipmentKinds

export const rarities = [
  { name: '일반', weight: 70, options: 1, xp: 10, color: '#dedfd6' },
  { name: '희귀', weight: 22, options: 2, xp: 30, color: '#9fc9ed' },
  { name: '영웅', weight: 7, options: 3, xp: 90, color: '#d3b0ee' },
  { name: '전설', weight: 1, options: 4, xp: 270, color: '#edcb86' },
] as const
export type Rarity = 0 | 1 | 2 | 3

export const options = {
  radius: { name: '넓은 선풍', effect: '선풍 반경', min: 0.05, max: 0.2 },
  drain: { name: '가벼운 선풍', effect: '선풍 소모', min: 0.05, max: 0.2, decrease: true },
  spinSpeed: { name: '빠른 선풍', effect: '선풍 이동 속도', min: 0.08, max: 0.25 },
  interval: { name: '촘촘한 8자', effect: '8자 베기 타격 간격', min: 0.05, max: 0.15, decrease: true },
  execute: { name: '처형자', effect: '그로기 대상 피해', min: 0.15, max: 0.5 },
  crit: { name: '날카로운 눈', effect: '크리 확률', min: 0.02, max: 0.06, unit: '%p' },
  multiplier: { name: '급소 찌르기', effect: '크리 피해', min: 0.1, max: 0.3 },
  reprisal: { name:'반동의 일격', effect:'충격 흡수 후 스매시 피해', min:.1, max:.4 },
  reclaim: { name:'소생', effect:'내려찍기 체력 회수량', min:.05, max:.15 },
  fury: { name: '거센 퓨리', effect: '퓨리 피해', min: 0.1, max: 0.4 },
  breath: { name: '숨 고르기', effect: '퓨리 명중 시 스태미나', min: 5, max: 15, unit: '' },
  stamina: { name: '깊은 호흡', effect: '최대 스태미나', min: 5, max: 20, unit: '' },
  roll: { name: '가벼운 몸', effect: '구르기 소모', min: 0.08, max: 0.25, decrease: true },
  hp: { name: '단단한 몸', effect: '최대 체력', min: 0.05, max: 0.15 },
  attackSpeed: { name: '빠른 손놀림', effect: '공격속도', min: 0.03, max: 0.06 },
} satisfies Record<
  string,
  { name: string; effect: string; min: number; max: number; unit?: string; decrease?: boolean }
>
export type GearOption = keyof typeof options
export const optionKeys = Object.keys(options) as GearOption[]
export const fighterOptions=(gem:boolean)=>optionKeys.filter(key=>gem
  ?key!=='fury'&&key!=='breath'
  :key!=='reprisal'&&key!=='reclaim')

export const statNames = { strength: '힘', vitality: '체력', endurance: '지구력', technique: '기교' }
export type Stat = keyof typeof statNames
export const statKeys = Object.keys(statNames) as Stat[]

export const growth = {
  xpBase: 100,
  xpStep: 60,
  pointsPerLevel: 3,
  strengthAttack: 0.02,
  vitalityHp: 0.03,
  enduranceStamina: 2,
  enduranceRegen: 0.01,
  techniqueCrit: 0.003,
  techniqueMultiplier: 0.015,
  gruntDrop: 0.003,
  propDrop: 0.02,
  throwerDrop: 0.02,
  armoredDrop: 0.12,
  bossXp: 300,
}
