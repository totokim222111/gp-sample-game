import type { GearOption } from '../data/upgrades'
import type { Skill } from '../data/skills'
import { describeRelic, type Relic } from '../data/relics'
import { usesBlade } from './outfit-pick'

export const bladeSkills:Record<Skill,{name:string;description:string}>={
  rollSlash:{name:'철벽 돌파',description:'어깨치기 직후 올려베기의 준비 동작이 짧아지고 체력 소모가 절반으로 줄어든다.'},
  sweepChain:{name:'별 가르기',description:'스매시 2타의 내려찍기 피해가 15% 증가한다.'},
  blood:{name:'혈기 해방',description:'체력 10%를 걸고 3초 내 다음 스매시를 강화한다. 명중 시 체력을 되찾을 수 있다.'},
  insight:{name:'간파',description:'충격을 흡수하면 1초 안의 첫 스매시가 반드시 치명타로 적중한다.'},
  awaken:{name:'흑염 각성',description:'60초간 공격 범위와 공격·이동 속도가 증가하고 행동에 드는 체력이 감소한다.'},
  spinFinish:{name:'낙성 회전',description:'두 번째 스매시의 타격 직후 스매시를 다시 누르면 주변을 크게 휩쓴다.'},
}
export const bladeOptions: Partial<Record<GearOption,[string,string]>>={
  radius:['거대한 파문','내려찍기·회전 반경'],drain:['가벼운 대검','스매시 체력 소모'],
  spinSpeed:['힘찬 발구름','어깨치기 거리'],interval:['빠른 연계','2연타 간격'],
  breath:['숨 고르기','퓨리 체력 회수력'],stamina:['깊은 호흡','체력 소모 절감용 지구력'],
  roll:['가벼운 몸','어깨치기 체력 소모'],
}
export const weaponName=(s:string)=>usesBlade()&&s==='창'?'대검':s
export function powerText(key:Relic,value:number){
  if(usesBlade()&&key==='rush')return `치명타 시 최대 체력의 ${Math.round(value*2)/10}%까지 회수 · 2초마다`
  const detail=describeRelic(key,value)
  return usesBlade()?detail.replace('구르기','어깨치기'):detail
}
