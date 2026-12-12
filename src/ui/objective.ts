import { rivalArt } from './practice'
import { keeperName } from '../data/realms'
import { spirits } from '../data/apparitions'
import { priorityMini, bearing } from '../combat/objective'
import type { Game } from '../core/game'
import { distance, type Vec } from '../core/math'
import { miniNames } from '../data/enemies'
import type { Enemy } from '../entities/enemy'

export const objectiveMarkup = `
<button type="button" id="objective" hidden aria-label="중간보스 조준 전환">
  <span class="bearing"><i></i></span>
  <span class="duel-portrait quarry-art" aria-hidden="true"></span>
  <span class="quarry"><strong></strong><span></span><i></i></span>
  <span class="range"><b></b><small></small></span>
</button>
<div id="focus-ring" hidden aria-hidden="true"></div>
<div id="trail-mark" hidden aria-hidden="true"><i></i><span></span></div>
<div id="combat-tally" role="status" hidden></div>`

function state(g: Game, e: Enemy, arriving: boolean) {
  if (e.spirit===1) return '영웅 이상 장비 · '+Math.max(1,Math.ceil((g.spirits.leaveAt-g.tick)/60))+'초'
  if(e.channel)return g.regions.hint
  if (e.poise.groggy) return '무력화 · 집중 공격'
  if (e.kind === 'gunner') {
    const setup = g.minis.gunnerSetup(e)
    if (setup) return setup.panic ? '포대 파괴 · 빈틈' : arriving ? '등장 · 포대 설치 중' : '포대 재설치 중'
    if (g.minis.salvos.get(e)?.marks.length) return '포격 · 범위 이탈'
    if (e.state === 'wind' && e.attackIndex === 1) return '화약통 · 옆으로'
    return '포대부터 파괴'
  }
  if (arriving) return '중간보스 등장'
  if (e.state === 'wind') return '공격 준비'
  if (e.kind === 'tower' && e.shieldHp > 0) return '방패 뒤를 노려라'
  if (e.kind === 'houndmaster') return '조련사 우선 처치'
  if (e.kind === 'armored') return '강타로 갑옷 파괴'
  return '집중 공격'
}
const write = (el: Element, value: string) => { if (el.textContent !== value) el.textContent = value }

export class ObjectiveHUD {
  private panel = document.getElementById('objective')!
  private portrait=this.panel.querySelector<HTMLElement>('.quarry-art')!
  private arrow = this.panel.querySelector<HTMLElement>('.bearing i')!
  private name = this.panel.querySelector('.quarry strong')!
  private label = this.panel.querySelector('.quarry span')!
  private hp = this.panel.querySelector<HTMLElement>('.quarry i')!
  private range = this.panel.querySelector('.range b')!
  private shortcut = this.panel.querySelector('.range small')!
  private marker = document.getElementById('trail-mark')!
  private point = this.marker.querySelector<HTMLElement>('i')!
  private gap = this.marker.querySelector('span')!
  private tally = document.getElementById('combat-tally')!
  private ring = document.getElementById('focus-ring')!
  private target?: Enemy
  private arrival = 0
  private tallyUntil = 0
  private chain = 0
  private bonusTick = -1
  private assaultTick = -1

  constructor(focus: () => void) {
    this.panel.addEventListener('click', focus)
  }
  reset() {
    this.target = undefined
    this.bonusTick = -1
    this.assaultTick = -1
    this.chain = this.tallyUntil = 0
    this.panel.hidden = this.marker.hidden = this.ring.hidden = this.tally.hidden = true
  }
  private announce(text: string, until: number) {
    this.tally.textContent = text
    this.tallyUntil = until
  }

  update(g: Game, project: (p: Vec, y?:number) => Vec & { y: number }, key: string) {
    if (g.phase !== 'play') {
      this.panel.hidden = this.marker.hidden = this.ring.hidden = this.tally.hidden = true
      return
    }
    const locked=g.focused
    if(locked && locked.hp>0) {
      const boss=g.bosses.find(b=>b===locked)
      const point=project(locked.pos,locked.height+(boss?boss.stats.height*.55:locked.definition?.role==='mini'?1.5:1))
      this.ring.hidden=point.z>1 || point.z < -1 || Math.abs(point.x)>.96 || Math.abs(point.y)>.93
      this.ring.style.left=50*(1+point.x)+'%'
      this.ring.style.top=50*(1-point.y)+'%'
    } else this.ring.hidden=true
    const e = priorityMini(g) ?? (!g.boss && g.spirits.treasure?.hp ? g.spirits.treasure : undefined)
    if (this.target !== e) {
      if (e) {
        this.arrival = g.tick
        this.portrait.style.cssText=e.spirit===1
          ? 'background-image:url(/assets/ui/spirits.webp);background-size:200% 200%;background-position:0 0'
          :rivalArt(e.kind as keyof typeof miniNames)
        this.name.textContent = e.spirit===1?spirits[1].name:keeperName(g.stage.id,e.kind as keyof typeof miniNames)
        this.panel.setAttribute('aria-label',e.spirit===1?'금빛 풍뎅이 추적':'중간보스 조준 전환')
      } else if (this.target && !g.boss && this.target.hp <= 0) {
        if(this.target.spirit===1)this.announce(g.spirits.caught?'풍뎅이 포획  ·  영웅 이상 장비':'풍뎅이가 달아났다',g.tick+90)
        else if(!g.practice)this.announce(this.name.textContent + (g.cleared?' 격파  ·  기력 회복':' 격파  ·  체력과 기력 회복'),g.tick+110)
      }
      this.target = e
    }
    if(g.tick-g.regions.interruptedAt<4 && this.tallyUntil<g.tick+68)
      this.announce('시전 차단  ·  기력 +12',g.tick+85)
    const bonus=g.progress.momentum
    if (bonus && this.bonusTick!==bonus.tick && g.tick-bonus.tick<9){
      this.bonusTick=bonus.tick
      if(!g.boss&&!e && this.tallyUntil<=g.tick+56)
        this.announce((bonus.kind==='counter'?'반격':'동시 처치')+'  ·  돌파 +'+bonus.value,g.tick+55)
    }
    const wave = g.director.assault
    if (wave && this.assaultTick !== wave.tick && g.tick-wave.tick < 120 && g.tick >= this.tallyUntil) {
      this.assaultTick = wave.tick
      const delta = g.cameraYaw-wave.angle
      const side = wave.surround ? '사방' : Math.cos(delta) > .7 ? '정면' : Math.cos(delta) < -.7 ? '후방' : Math.sin(delta)>0 ? '오른쪽' : '왼쪽'
      this.announce(side+' 공세  ·  '+wave.name, g.tick+122)
    }
    if (g.tick >= this.tallyUntil && g.score.chain >= 10 && Math.floor(g.score.chain / 10) > Math.floor(this.chain / 10)) {
      this.announce(Math.floor(g.score.chain / 10) * 10 + ' 연속 처치   ×' + g.score.chainFactor.toFixed(2), g.tick + 68)
    }
    this.chain = g.score.chain
    this.tally.hidden = g.tick >= this.tallyUntil || (!!g.boss && g.tick-g.regions.interruptedAt>=82)
    this.panel.hidden = !e
    if (!e) { this.marker.hidden = true; return }

    const yaw = bearing(g.player.pos, g.cameraYaw, e.pos)
    const angle = 'rotate(' + yaw.toFixed(3) + 'rad)'
    this.arrow.style.transform = angle
    const arriving = g.tick - this.arrival < 156
    const label = state(g, e, arriving)
    this.panel.classList.toggle('arriving', arriving)
    this.panel.classList.toggle('danger', !!e.channel || !!g.minis.salvos.get(e)?.marks.length || e.state === 'wind')
    this.hp.style.transform = 'scaleX(' + Math.max(0, e.hp / e.maxHp) + ')'
    const meters = Math.round(distance(g.player.pos, e.pos)) + 'm'
    write(this.label, label)
    write(this.range, meters)
    this.panel.setAttribute('aria-pressed',String(e===locked))
    write(this.shortcut, key+' '+(e===locked?'해제':'조준'))
    const p = project(e.pos)
    const off = !(p.z >= -1 && p.z <= 1 && Math.abs(p.x) < .92 && Math.abs(p.y) < .91)
    const far = distance(g.player.pos, e.pos) > (innerHeight < 560 ? 17 : 8)
    this.marker.hidden = !off && (!far || e===locked)
    if (this.marker.hidden) { this.marker.classList.remove('edge-guide'); return }
    this.marker.classList.toggle('edge-guide', off)
    // Keep the indicator above the thumb controls. Point at the actual actor when visible.
    const x = off ? .82 * Math.sin(yaw) : p.x
    const y = off ? .51 * Math.cos(yaw) : Math.min(innerHeight < 560 ? .39 : .58, p.y + .21)
    this.marker.style.left = 50 * (1 + x) + '%'
    this.marker.style.top = 50 * (1 - y) + '%'
    this.point.style.transform = off ? angle : 'rotate(180deg)'
    write(this.gap, off ? meters : '')
  }
}
