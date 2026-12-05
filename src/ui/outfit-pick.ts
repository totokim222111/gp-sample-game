/** Hero outfit choice shown on the title and preparation screens. Rendering lives in src/render. */
export const outfits = ['jacket', 'light'] as const
export type Outfit = typeof outfits[number]
export const outfitLabels: Record<Outfit, string> = { jacket: '자켓 입음', light: '자켓 벗음' }
export const outfitKey = 'ccta.outfit'

export function savedOutfit(): Outfit {
  try {
    const value = localStorage.getItem(outfitKey)
    if (outfits.includes(value as Outfit)) return value as Outfit
  } catch {}
  return 'jacket'
}

/** Segmented toggle; clicks arrive as `outfit/<id>` actions. */
export function outfitPicker(current: Outfit, loading?: Outfit) {
  return `<div class="outfit-pick" role="group" aria-label="지피짱 옷"><span>옷</span>${outfits
    .map((id) => `<button type="button" class="secondary" data-act="outfit/${id}" aria-pressed="${current === id}"${
      loading === id ? ' aria-busy="true"' : ''}>${outfitLabels[id]}</button>`)
    .join('')}</div>`
}

/** Refresh every picker on screen after a change without re-rendering the screen. */
export function markOutfit(current: Outfit, loading?: Outfit) {
  for (const button of document.querySelectorAll<HTMLButtonElement>('.outfit-pick [data-act]')) {
    const id = button.dataset.act!.slice('outfit/'.length) as Outfit
    button.setAttribute('aria-pressed', String(id === current))
    button.toggleAttribute('aria-busy', id === loading)
  }
}
