import { mutations, mutationNames } from '../combat/mutations'
import type { Game } from '../core/game'
import type { Vec } from '../core/math'
import type { Enemy } from '../entities/enemy'

type Marker = { node: HTMLElement; x: number; y: number; width: number; enemy?: Enemy }

/** Nearest elites get first use of screen space. Keep a bounded pool and never measure the DOM per enemy. */
export class EliteTags {
  private pool: Marker[] = []
  private candidates: Enemy[] = []
  private container = document.getElementById('elite-tags')!
  update(g: Game, project: (p: Vec, y?: number) => Vec & {y:number}) {
    const list = this.candidates
    list.length = 0
    if (g.phase === 'play' && g.rules.eliteChance) {
      const p = g.player.pos
      const sq = (e: Enemy) => (e.pos.x-p.x)**2+(e.pos.z-p.z)**2
      for (const e of g.enemies) if (e.elite && e.hp>0 && !e.fleeing && sq(e)<18*18) list.push(e)
      list.sort((a,b) => sq(a)-sq(b))
    }
    let used = 0
    const small = innerHeight < 550 || innerWidth < 960
    outer: for (const e of list) {
      const mini = e.definition?.role === 'mini'
      const pt = project(e.pos, e.height + (mini ? 3.55 : 1.84*e.size))
      if (Math.abs(pt.z)>1 || Math.abs(pt.x)>.91 || pt.y>.64 || pt.y<-.62) continue
      const x = Math.round(innerWidth * (1 + pt.x) / 2)
      const y = Math.round(innerHeight * (1 - pt.y) / 2)
      const width = e.mutations.length===2 ? 76 : 48
      for (let i=0;i<used;i++) {
        const prev = this.pool[i]
        if (Math.abs(prev.y-y)<25 && Math.abs(prev.x-x)<(prev.width+width)/2) continue outer
      }
      let item = this.pool[used]
      if (!item) {
        const node = document.createElement('span')
        this.container.append(node)
        item = { node, x: 0, y: 0, width }
        this.pool.push(item)
      }
      if (item.enemy !== e) {
        item.node.textContent = mutationNames(e)
        item.node.style.color = '#' + mutations[e.mutations[0]].color.toString(16).padStart(6,'0')
        item.enemy = e
      }
      if (item.x !== x || item.y !== y) item.node.style.transform = 'translate3d('+x+'px,'+y+'px,0) translate(-50%,-100%)'
      item.x = x
      item.y = y
      item.width = width
      item.node.hidden = false
      if (++used >= (small ? 4 : 7)) break
    }
    for (let i=used;i<this.pool.length;i++) {
      this.pool[i].node.hidden = true
      this.pool[i].enemy = undefined
    }
  }
}
