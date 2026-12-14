import { keeperName,surge,type Realm } from '../data/realms'
import { spirits } from '../data/apparitions'
import { mutationKeys, mutations } from '../combat/mutations'
import { powerText } from './blade-guide'
import { relics, relicKeys, relicValue } from '../data/relics'
import { miniNames } from '../data/enemies'
import { modifiers } from '../data/stages'
import type { Destination } from './preparation'

const manuals = { keepers:'중간보스', beasts:'정령', elites:'정예 변이', powers:'장비 효과' }
export type Page = keyof typeof manuals
export const validPage = (key:string):key is Page => Object.hasOwn(manuals,key)

const entries: [keyof typeof miniNames, string, string][] = [
  ['gunner', '포격 지역에서 벗어난 뒤 포대부터 부수세요. 기술자가 당황하는 동안 근접 공격을 몰아칠 수 있습니다.', 'M4 16l7-10 8 6-8 5m0-11 3-3 7 5-2 4M3 19h18M9 15l1 4'],
  ['tower', '정면에서 방패와 힘을 겨루면 오래 걸립니다. 돌진을 옆으로 피하고 등 뒤로 파고드세요.', 'M6 4l6-2 6 2 1 12-7 6-7-6zm6-2v20M5 10h14'],
  ['houndmaster', '사냥개를 모아서 휩쓸고 조련사를 먼저 쓰러뜨리세요. 한곳에 오래 머물면 포위당합니다.', 'M4 4l5 3h6l5-3-1 10-7 7-7-7zm3 6 3 2m7-2-3 2m-4 3h4l-2 2z'],
  ['armored', '갑옷을 입고 있어 약한 공격으로는 멈추지 않습니다. 강타를 쌓아 자세를 무너뜨리세요.', 'M5 5l4-2 3 4 3-4 4 2 2 6-4-1v10l-5 2-5-2V10l-4 1zm7 2v14M7 14h10'],
  ['mace', '내려찍기 직전까지 기다렸다가 옆으로 피하세요. 무기를 다시 드는 동안 반격하세요.', 'M4 20l10-10m-3-2 3-5 4 1 3 3-1 5-4 2-5-6zm-8 9 4 4'],
]
function article(name:string, detail:string, icon:string, color='var(--gold)') {
  return `<li style="--accent:${color}">${icon}<div><h4>${name}</h4><p>${detail}</p></div></li>`
}
export function fieldGuide(page:Page, dest:Destination, key:string) {
  const {tier}=modifiers(dest.id,dest.ascension)
  const court=surge[dest.id as Realm]
  const lead = page==='keepers'
    ? court?court.hint+' 강타로 시전을 끊으면 스태미나 12를 회복합니다.':`목표 터치 또는 ${key} 키로 조준. 한 번에 둘 처치 시 돌파 +4, 반격 적중 시 +6. 중간보스 격파 시 체력·기력 회복. 매 구간 첫 격파는 희귀 이상 확정`
    : page==='beasts'
      ? '전장마다 다른 정령이 출몰합니다. 금빛 풍뎅이는 '+key+' 키나 목표 터치로 추적할 수 있습니다.'
    : page==='elites'
      ? '승천 3부터 일반병, 7부터 중간보스도 변이합니다. 승천 12부터 두 종류가 함께 나타납니다. 처치 점수 5배 · 기본 드롭 확률 10배'
      : `현재 전장 기준 Lv.${tier+1} · 희귀 1개, 영웅 2개, 전설 4개. 같은 효과의 가장 높은 수치를 전부 적용하고 나머지는 절반씩 더합니다.`
  const content = page==='keepers'
    ? entries.map(([id,tip,path])=>article(keeperName(dest.id,id), tip, `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`))
    : page==='beasts'
      ? Object.values(spirits).map(({name,tint,hint},i)=>article(
          ['요새','수로','고갯길','왕도'][i]+' · '+name,hint,
          '<i class="spirit-icon" style="background-position:'+i*100/3+'% 0" aria-hidden="true"></i>',
          '#'+tint.toString(16)))
    : page==='elites'
      ? mutationKeys.map(k=>{
        const {name,color,tip}=mutations[k]
        return article(name,tip,'<i class="elite-gem" aria-hidden="true"></i>','#'+color.toString(16))
      })
      : relicKeys.map((k,i)=>article(relics[k].name, powerText(k,relicValue(k,tier)), `<i class="gear-icon" aria-hidden="true" style="background-position:${i%4*100/3}% ${Math.floor(i/4)*100/3}%"></i>`))
  return `<nav aria-label="도감 분류">${(Object.keys(manuals) as Page[]).map(id=>`<button data-act="page/${id}" aria-pressed="${id===page}">${manuals[id]}</button>`).join('')}</nav>
  <p class="guide-lead">${lead}</p>
  <ul>${content.join('')}</ul>`
}
