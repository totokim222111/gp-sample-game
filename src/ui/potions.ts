import { startingPotions } from '../data/props'
import { keyLabel, type Bindings } from './bindings'

const labels = ['즉시 체력 물약', '지속 체력 물약', '즉시 스태미나 물약', '지속 스태미나 물약']
const round = 'M12 9v4l-3 2a9 9 0 1 0 14 0l-3-2V9z'
const long = 'M12 8v6l-3 4v11a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3V18l-3-4V8z'
export function potionSlots(keys: Bindings) {
  const codes = [keys.p1, keys.p2, keys.p3, keys.p4]
  return codes
    .map((code, i) => {
      const timed = i % 2 > 0
      const clock = timed
        ? '<circle cx="24" cy="25" r="5.5" fill="#222a28" stroke="#eee9dc" stroke-width="1.4"/><path d="M24 22v3l2 1.3" fill="none" stroke="#eee9dc" stroke-width="1.3"/>'
        : ''
      return `<div class="potion-slot ${i < 2 ? 'health' : 'stamina'}" role="group" aria-label="${labels[i]}">
      <i class="potion-drink" aria-hidden="true"></i><kbd>${keyLabel(code)}</kbd>
      <svg viewBox="0 0 32 36" aria-hidden="true"><path d="${timed ? long : round}" fill="currentColor" stroke="#efe7c9" stroke-width="1.3"/><path d="M11 6h10v4H11z" fill="#baae95"/><path d="M12 19v5" stroke="#fff6e4" stroke-linecap="round" opacity=".6"/>${clock}</svg>
      <b>×${startingPotions[i]}</b><i class="potion-duration" aria-hidden="true"></i>
    </div>`
    })
    .join('')
}
