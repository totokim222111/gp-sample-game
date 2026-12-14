import { stages, stageKey, changes, modifiers, dropLevel } from '../data/stages'
import { rarityBoost } from '../progression/equipment'
import type { Profile } from '../progression/profile'
import type { Destination } from './preparation'

export const panels = { campaign: '전장', growth: '성장', armory: '장비', skills: '기술', guide: '도감' }
export type Panel = keyof typeof panels
const paths: Record<Panel,string> = {
  campaign:'M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2zm6-2v16m6-14v16',
  growth:'M4 20v-7m5 7V9m5 11V5m5 15V2M3 21h18',
  armory:'M12 2l4 3 5 1v7q-1 5-9 9-8-4-9-9V6l5-1zM12 7v10m-4-7h8',
  guide:'M12 6C9 4 6 3 2 4v15c4-1 7 0 10 2 3-2 6-3 10-2V4c-4-1-7 0-10 2zm0 0v15',
  skills:'M14 2l-1 7 7-1-11 14 1-9-6 1z',
}
const lock = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 10h14v11H5zm3 0V7a4 4 0 0 1 8 0v3m-4 4v3"/></svg>'
const counts = ['Ⅰ','Ⅱ','Ⅲ','Ⅳ']
const short = ['요새','수로','고갯길','왕도']
const fmt = (n:number) => n.toLocaleString('ko-KR')
export function campMenu(panel:Panel, left:number, waiting:number) {
  return `<nav class="camp-nav" aria-label="준비 메뉴">${(Object.keys(panels) as Panel[]).map(key=>{
    const amount = key==='growth' ? left : key==='armory' ? waiting : 0
    const notice = amount ? `<b aria-label="${key==='growth'?'남은 점수':'수령 대기'} ${amount}">${amount}</b>` : ''
    return `<button type="button" data-act="panel/${key}" aria-pressed="${panel===key}" aria-controls="pane-${key}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[key]}"/></svg>${panels[key]}${notice}</button>`
  }).join('')}</nav>`
}
function portrait(p:Profile, dest:Destination, stage:typeof stages[number]) {
  const open = p.openedStages.includes(stage.id) || dest.debugUnlocked
  const locked = !open || !stage.map
  const i = stage.id-1
  const best = p.highestClear[stage.id] ?? -1
  const progress = best > 0 ? '승천 '+best+' 돌파' : best === 0 ? '돌파 완료' : '미돌파'
  const state = !open ? short[i-1] + ' 돌파 시 개방' : !stage.map ? '준비 중' :
    dest.ascension ? progress : '장비 Lv.'+dropLevel(stage.id,0)+' · '+progress
  return `<button class="chapter" data-act="stage/${stage.id}" aria-label="${stage.id}. ${stage.name} · ${state}"
    aria-pressed="${dest.id===stage.id}" ${locked?'disabled':''}>
    <span class="chapter-art" style="background-position:${i%2 * 100}% ${Math.floor(i/2)*100}%"></span>
    <span class="chapter-number">${counts[i]}</span>
    <span class="chapter-info"><strong>${stage.name}</strong><small>${locked?lock:''}${state}</small></span>
  </button>`
}
// Keep the menu bounded even for a long-running save. The steppers always
// move one level and both ends of the unlocked range remain selectable.
function ascentOptions(n: number, limit: number) {
  const first = Math.max(0, Math.min(n - 25, limit - 50))
  const choices = new Set([0, 1, limit, n])
  for (let i = 0; i <= Math.min(50, limit); i++) choices.add(first + i)
  return [...choices].sort((a, b) => a - b).map(k =>
    `<option value="${k}" ${n===k?'selected':''} ${k>limit?'disabled':''}>${k}${k>limit?' · 잠김':''}</option>`).join('')
}

export function expedition(p:Profile, dest:Destination, limit:number, power:number, recommended:number) {
  const {id, ascension:n} = dest
  const key = stageKey(id,n)
  const rules = modifiers(id,n)
  const conditions = changes.filter(([at])=>at<=n).map(([,label])=>label)
  const risk = power < recommended*.85 ? '위험' : power >= recommended*1.5 ? '쉬움' : '적정'
  const first = !p.firstRewards.includes(key)
  const goal = n > 0 ? '보스 3회 격파마다 자동 승천'
    : id < 4 ? (p.openedStages.includes(id+1) ? '돌파 즉시 정산' : (id+1)+'막 개방') + (limit ? '' : ' · 4막 돌파 시 승천 해금')
    : limit ? '돌파 즉시 정산' : '승천 1 해금 · 장비 Lv.11부터'
  return `<div class="stage-list">${stages.map(stage=>portrait(p,dest,stage)).join('')}</div>
    <div class="contract">
      <div class="stage-stats">
        <div class="ascent">
          <label for="ascension">승천</label>
          <button aria-label="승천 내리기" data-act="ascension/${n-1}" ${n===0?'disabled':''}>−</button>
          <select id="ascension" aria-label="승천 단계">${ascentOptions(n, limit)}</select>
          <button aria-label="승천 올리기" data-act="ascension/${n+1}" ${n>=limit?'disabled':''}>+</button>
        </div>
        <span>전투력 <b>${fmt(power)}</b></span>
        <span>권장 <b>${fmt(recommended)}</b> <em data-risk="${risk}">${risk}</em></span>
        <span>최고 점수 <b>${fmt(p.scores[key]??0)}</b></span>
      </div>
      <div class="contract-info">
        <div>
          <h3>${n ? '승천 '+n+' → '+(n+1) : id+'막 · 보스 3회 격파 후 종료'}</h3>
          <p>${goal}</p>
        </div>
        <div class="prize">
          ${p.fighter==='gem'
            ? '<i class="gear-icon astral-icon" aria-hidden="true" style="background-position:'+(first?'0 100%':'100% 0')+'"></i>'
            : '<i class="gear-icon" aria-hidden="true" style="background-position:'+(first?200/3:100/3)+'% 0"></i>'}
          <div><h3>장비 Lv.${rules.tier+1}</h3><p>희귀 이상 3개${first?' · <strong>첫 돌파 영웅 이상 1개 추가</strong>':''}</p></div>
        </div>
        <div>
          <h3>경험치 ×${rules.xp.toFixed(2)}</h3>
          <p>점수 ×${(rules.stageScore*rules.ascensionScore).toFixed(2)}${n?' · 희귀 이상 +'+rarityBoost(n)+'%p':''}</p>
        </div>
      </div>
      <p class="contract-rule">${conditions.length?conditions.join(' · '):'기본 공세'} · 적 체력 ×${rules.hp.toFixed(2)} · 피해 ×${rules.damage.toFixed(2)}</p>
    </div>`
}
