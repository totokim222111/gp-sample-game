export const skills = {
  rollSlash: {
    level: 3,
    name: '구르기 베기',
    description: '구르기가 끝나기 0.2초 전부터 끝난 뒤 0.2초까지 회전 베기를 쓸 수 있다.',
  },
  sweepChain: {
    level: 5,
    name: '연속 회전 베기',
    description: '회전 베기를 최대 세 번 잇고, 세 번째는 뛰어올라 내리벤다.',
  },
  blood: {
    level: 8,
    name: '혈기 해방',
    description: '최대 체력의 10%로 스태미나를 가득 채우고 탈진을 푼다.',
  },
  insight: {
    level: 10,
    name: '간파',
    description: '구르기로 공격을 피하면 1초 안의 첫 스매시가 반드시 크리로 맞는다.',
  },
  awaken: {
    level: 15,
    name: '흑염 각성',
    description: '60초간 공격 범위·공격 속도·이동을 강화하고 스태미나 소모를 줄인다.',
  },
  spinFinish: {
    level: 20,
    name: '선풍 마무리',
    description: '선풍 세 바퀴를 넘겨 버튼을 놓으면 큰 원으로 한 번 더 벤다.',
  },
} as const
export type Skill = keyof typeof skills
export const skillKeys = Object.keys(skills) as Skill[]
export const unlockedSkills = (level: number) => skillKeys.filter((key) => level >= skills[key].level)
export const activeSkills = (level: number, disabled: readonly Skill[]) =>
  unlockedSkills(level).filter((key) => !disabled.includes(key))

export const skillRules = {
  rollWindow: 12,
  chordWindow: 6,
  bloodCost: 0.1,
  bloodCooldown: 180,
  insightWindow: 60,
  awakenDuration: 3600,
  awakenCooldown: 36000,
  awakenImmune: 40,
  awakenPush: 6,
  awakenAttack: 1.35,
  awakenRange: 1.4,
  awakenMove: 1.15,
  awakenCost: 0.7,
  sweepCost: 16,
  sweeps: [
    { power: 3.24, reach: 3.8 },
    { power: 4.05, reach: 4.2 },
  ],
  finishTurns: 3,
}
