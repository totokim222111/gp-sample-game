import { startingPotions } from '../data/props'
import { keyLabel, type Bindings } from './bindings'

const labels = ['즉시 체력 물약', '지속 체력 물약', '즉시 스태미나 물약', '지속 스태미나 물약']
export function potionSlots(keys: Bindings) {
  const codes = [keys.p1, keys.p2, keys.p3, keys.p4]
  return codes
    .map((code, i) => {
      return `<div class="potion-slot ${i < 2 ? 'health' : 'stamina'}" role="group" aria-label="${labels[i]}">
      <i class="potion-drink" aria-hidden="true"></i><kbd>${keyLabel(code)}</kbd>
      <i class="gear-icon" aria-hidden="true" style="background-position:${i*100/3}% 100%"></i>
      <b>×${startingPotions[i]}</b><i class="potion-duration" aria-hidden="true"></i>
    </div>`
    })
    .join('')
}
