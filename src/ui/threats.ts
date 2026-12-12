import { bearing } from '../combat/objective'
import type { Game } from '../core/game'
import { distance, type Vec } from '../core/math'
import type { Enemy } from '../entities/enemy'

/** One imminent attack per blind side. Ignore attackers outside their reach. */
export class Threats {
  private root=document.getElementById('flanks')!
  private slots=Array.from({length:3},()=>{
    const node=document.createElement('i')
    node.innerHTML='<svg viewBox="0 0 48 26" width="48" height="26"><path d="M1 18L24 2L47 18L24 12Z"/><path class="urgent" d="M14 23L24 16L34 23L24 20Z"/></svg>'
    this.root.append(node)
    return {node,visible:false,yaw:0,remaining:0}
  })
  private watch(g:Game,e:Enemy) {
    if(e.state!=='wind'||e.hp<=0||e.stagger||e.fleeing||e.poise.groggy)return
    const remaining=e.wind-e.age
    if(remaining>32||remaining<0)return
    const yaw=bearing(g.player.pos,g.cameraYaw,e.pos)
    if(Math.abs(yaw)<1.38)return
    const range=e.kind==='boss'?11:e.attack?.shotSpeed?14:e.attack?.charge?9:(e.attack?.area.reach??2.5)+.74
    if(distance(g.player.pos,e.pos)>range)return
    const slot=this.slots[Math.abs(yaw)>2.52?1:yaw<0?0:2]
    if(slot.visible && slot.remaining<remaining)return
    slot.visible=true
    slot.remaining=remaining
    slot.yaw=yaw
  }
  update(g:Game,project:(v:Vec,y?:number)=>Vec & {y:number}){
    if(g.phase!=='play'||g.player.hp<=0){this.root.hidden=true;return}
    for(const s of this.slots)s.visible=false
    for(const e of g.enemies)this.watch(g,e)
    for(const b of g.bosses)this.watch(g,b)
    let any=false
    for(const {node,visible,yaw,remaining} of this.slots){
      node.hidden=!visible
      if(node.hidden)continue
      any=true
      node.classList.toggle('press',remaining<=10)
      node.style.transform='rotate('+yaw.toFixed(3)+'rad) translateY(calc(-1 * var(--radius)))'
    }
    this.root.hidden=!any
    if(any){
      const p=project(g.player.pos,1.15)
      this.root.style.left=(50*(1+p.x))+'%'
      this.root.style.top=(50*(1-p.y))+'%'
    }
  }
}
