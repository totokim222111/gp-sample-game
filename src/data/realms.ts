import { bossDefinitions,type BossId } from './bosses'
import { miniNames } from './enemies'

type Keeper=keyof typeof miniNames
type Court=Record<Keeper|BossId,string>
export const courts:Record<number,Court>={
  2:{
    armored:'잠수 철갑병',mace:'급류 철퇴병',tower:'수문 방패장',gunner:'수로 포격수',houndmaster:'해구 조련사',
    breaker:'수문을 허무는 자',stalker:'밀물의 쌍검',behemoth:'해구의 포식자',
  },
  3:{
    armored:'설산 철갑병',mace:'빙벽 철퇴병',tower:'수도원 방패장',gunner:'설원 포격수',houndmaster:'흰늑대 조련사',
    breaker:'빙하의 집행관',stalker:'백야의 추격자',behemoth:'은빛 산맥의 왕',
  },
  4:{
    armored:'용광로 철갑병',mace:'왕실 철퇴병',tower:'황궁 방패장',gunner:'화염 포격수',houndmaster:'불길 조련사',
    breaker:'마지막 황제',stalker:'잿불의 처형인',behemoth:'화산의 심장',
  },
}
export function keeperName(id:number,kind:Keeper){return courts[id]?.[kind]??miniNames[kind]}
export function bossName(id:number,kind:BossId){return courts[id]?.[kind]??bossDefinitions[kind].name}
export const surge={
  2:{name:'급류',tint:0x36e9f1,warning:'수문 개방',escape:'물길 옆으로',hint:'붉은 길을 벗어나거나 기둥 뒤로 피하세요. 물길에 맞은 적도 피해를 입습니다.'},
  3:{name:'빙창',tint:0x92cfff,warning:'빙창 소환',escape:'표식 밖으로',hint:'원 안에서 얼음이 솟습니다. 도약과 구르기는 한기에 느려지지 않습니다.'},
  4:{name:'화산',tint:0xff6329,warning:'마그마 분출',escape:'불길 밖으로',hint:'내 발밑이 타오르면 옆으로, 바깥 고리가 타오르면 중앙으로 파고드세요.'},
} as const
export type Realm = keyof typeof surge
