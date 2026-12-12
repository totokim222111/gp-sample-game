import { trainingOf, type Profile } from '../progression/profile'

/** One selection drives the actor, move set and contextual equipment descriptions. */
export const outfits = ['jacket', 'light', 'gem'] as const
export type Outfit = typeof outfits[number]
export const outfitKey = 'ccta.outfit'
let active:Outfit|undefined
let waiting:Outfit|undefined
export function savedOutfit(): Outfit {
  if(active)return active
  try {
    const value = localStorage.getItem(outfitKey)
    if (outfits.includes(value as Outfit)) return value as Outfit
  } catch {}
  return 'jacket'
}
export const usesBlade=()=>savedOutfit()==='gem'

const cloak=`<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.45">
  <path d="m9 3-6 3-2 10 4 1 1-4v8h12v-8l1 4 4-1-2-10-6-3m-6 0 3 5 3-5H9Zm3 5v13M6 17l3-2m9 2-3-2"/></svg>`
export function outfitPicker(current: Outfit, profile:Profile, loading:Outfit|undefined=waiting) {
  const hero=(gem:boolean)=>`<button type="button" class="secondary portrait" data-act="outfit/${gem?'gem':'jacket'}"
    aria-pressed="${(current==='gem')===gem}" ${loading===(gem?'gem':'jacket')?'aria-busy="true"':''}>
    <img src="/assets/ui/${gem?'gem':'jacket'}.webp" alt="" width="48" height="48">
    <b>${gem?'젬':'지피'}<em>Lv.${trainingOf(profile,gem?'gem':'gp').level}</em><small>${gem?'대검사':'창술사'}</small></b></button>`
  return `<div class="outfit-pick" role="group" aria-label="출전 캐릭터와 의상">
    ${hero(false)}
    <button type="button" class="secondary garment" data-act="outfit/light" aria-label="자켓 벗음"
      aria-pressed="${current==='light'}" ${loading==='light'?'aria-busy="true"':''}
      title="${current==='light'?'지피 자켓 입기':'지피 자켓 벗기'}">${cloak}</button>
    ${hero(true)}
    <output class="choice-status" role="status" ${loading?'':'hidden'}>모델 불러오는 중</output>
  </div>`
}

export function markOutfit(current: Outfit, loading?: Outfit, error=false) {
  active=current
  waiting=loading
  for(const picker of document.querySelectorAll<HTMLElement>('.outfit-pick')){
    for (const button of picker.querySelectorAll<HTMLButtonElement>('[data-act]')) {
      const id = button.dataset.act!.slice('outfit/'.length) as Outfit
      button.setAttribute('aria-pressed',String(id===current || (id==='jacket'&&current==='light')))
      if(id==='light')button.title=current==='light'?'지피 자켓 입기':'지피 자켓 벗기'
      if(loading===id)button.setAttribute('aria-busy','true')
      else button.removeAttribute('aria-busy')
    }
    const status=picker.querySelector<HTMLElement>('.choice-status')!
    status.hidden=!error&&!loading
    status.textContent=error?'모델을 불러오지 못했습니다. 다시 선택해 주세요.':'모델 불러오는 중'
  }
  const deploy=document.querySelector<HTMLButtonElement>('[data-act="deploy"]')
  if(deploy)deploy.disabled=!!loading
}
