import type { Button, Input } from '../core/input'
import type { Game } from '../core/game'
import { clamp, vec } from '../core/math'
import { skillRules } from '../data/skills'
import { tuning } from '../data/tuning'
import type { Controls } from './controls'
import { viewLabels, type CameraView } from '../render/camera-view'

/**
 * Touch layout: the left thumb drags a floating stick (any push runs), the right thumb
 * works an arc of three fixed buttons around the attack button. Lifting a prop and the two active
 * skills only appear while they can actually be used, so the screen stays clear the rest of the time.
 */
const svg = (body: string) =>
  `<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">${body}</svg>`
const icons = {
  light: svg('<path d="M5 27 21 11"/><path class="solid" d="M18.5 8.5 27 5l-3.5 8.5z"/><path class="trail" d="M4 19l5-5m3 14 5-5"/>'),
  heavy: svg('<path class="solid" d="M4.5 25.5C7 13 14.5 6.5 27.5 6 18 9.5 12 15.5 9.5 26.5z"/><path class="trail" d="M14 27c3-7 8-11 15-13"/>'),
  drive: svg('<path d="m3 10 8 6-8 6m9-14 9 8-9 8m7-20 9 12-9 12"/>'),
  roll: svg('<path d="M24.5 11.5a10 10 0 1 0 1.5 8"/><path d="M26 5v7h-7"/>'),
  lift: svg('<path d="M16 22V7m-6 6 6-6 6 6"/><path d="M8 26.5h16"/>'),
  drop: svg('<path d="M16 6v15m-6-6 6 6 6-6"/><path d="M8 26.5h16"/>'),
  blood: svg('<path class="solid" d="M16 4.5c-4.5 6.5-8 11-8 15.5a8 8 0 0 0 16 0c0-4.5-3.5-9-8-15.5z"/>'),
  awaken: svg('<path class="solid" d="M16 3.5c2 6 8 8.5 8 16.5a8 8 0 0 1-16 0c0-5 3-7 4-11 2 3.5 3 4.5 4.5 4.5.5-3.5-.8-6.5-.5-10z"/>'),
}
const actions = {
  light: '평타',
  heavy: '스매시',
  roll: '구르기',
  use: '들기',
  blood: '해방',
  awaken: '각성',
} as const
type Shown = keyof typeof actions
type Action = Shown | Extract<Button, `p${number}`>
type Finger =
  | { kind: 'move' | 'look'; x: number; y: number }
  | { kind: 'action'; action: Action; target: HTMLElement }

/** How far the thumb knob travels from the stick centre, in CSS px. */
const travel = 66
const deadZone = 6
/** Push that counts as fully pushed. Any push runs at the one running pace (2026-12-10: no walk/dash split). */
const fullSpeed = 34
/** Beyond this the stick centre follows the thumb (the ring's edge is 78 px out). */
const follow = 76
const sensitivityKey = 'courtyard.touch-sensitivity'
export const mobileTouch = () => navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches

export class TouchControls {
  enabled = mobileTouch()
  private orientation = matchMedia('(orientation: portrait)')
  private fingers = new Map<number, Finger>()
  private pressed: Button[] = []
  private stick = vec()
  private root = document.createElement('div')
  private rotate = document.createElement('div')
  private waitingForLandscape?:()=>void
  private rotatedDuringBattle=false
  private ring: HTMLElement
  private thumb: HTMLElement
  private potions: HTMLElement[]
  private buttons: Record<Shown, HTMLButtonElement>
  private ready = false
  sensitivity = 100

  constructor(
    private canvas: HTMLCanvasElement,
    private camera: Controls,
    private active: () => boolean,
    private pause: () => void,
    private cycleView: () => void = () => {},
  ) {
    try {
      const saved = localStorage.getItem(sensitivityKey)
      if (saved !== null) this.setSensitivity(Number(saved), false)
    } catch {}
    this.root.id = 'touch-controls'
    const optional: Shown[] = ['use', 'blood', 'awaken']
    this.root.innerHTML = `<div id="touch-stick" aria-hidden="true" hidden><i></i></div>
      <div id="touch-stick-rest" aria-hidden="true"><i></i></div>
      <button type="button" id="touch-view" aria-label="시점 거리 바꾸기"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M3.5 16S8.5 8.5 16 8.5 28.5 16 28.5 16 23.5 23.5 16 23.5 3.5 16 3.5 16z"/><circle class="solid" cx="16" cy="16" r="4"/></svg><span>중간</span></button>
      <button type="button" id="touch-pause" aria-label="일시정지"><svg viewBox="0 0 32 32" aria-hidden="true"><path class="solid" d="M10 8h4v16h-4zm8 0h4v16h-4z"/></svg></button>
      <div class="touch-actions">${(Object.keys(actions) as Shown[]).map((id) =>
        `<button type="button" data-touch-action="${id}"${optional.includes(id) ? ' hidden' : ''}>${
          id === 'use' ? icons.lift : icons[id]}<span>${actions[id]}</span></button>`,
      ).join('')}</div>`
    document.getElementById('battle')!.append(this.root)
    this.ring = this.root.querySelector('#touch-stick')!
    this.thumb = this.ring.querySelector('i')!
    this.buttons = Object.fromEntries([...this.root.querySelectorAll<HTMLButtonElement>('[data-touch-action]')]
      .map((button) => [button.dataset.touchAction, button])) as typeof this.buttons
    this.potions = [...document.querySelectorAll<HTMLElement>('#potions .potion-slot')]
    this.potions.forEach((potion, i) => potion.dataset.touchAction = 'p' + (i + 1))
    this.root.querySelector('#touch-pause')!.addEventListener('click', this.pause)
    this.root.querySelector('#touch-view')!.addEventListener('click', () => this.cycleView())
    this.rotate.id = 'rotate-device'
    this.rotate.setAttribute('role', 'alert')
    this.rotate.innerHTML = `<div>
      <svg viewBox="0 0 64 64" aria-hidden="true"><rect x="20" y="10" width="24" height="43" rx="3" transform="rotate(-51 32 32)"/>
        <path d="M7 27A25 25 0 0 1 39 7m-7 4 8-4-4-6M57 37a25 25 0 0 1-32 20m7-4-8 4 4 6"/></svg>
      <p>가로로 돌려 주세요</p><button type="button">출전 취소</button></div>`
    this.rotate.querySelector('button')!.onclick=()=>{
      this.waitingForLandscape=undefined
      this.updateOrientation()
      document.querySelector<HTMLElement>('[data-act=deploy]')?.focus()
    }
    document.body.append(this.rotate)
    this.updateMode()

    window.addEventListener('pointerdown', this.down, true)
    window.addEventListener('pointermove', this.move)
    window.addEventListener('pointerup', this.release)
    window.addEventListener('pointercancel', this.release)
    window.addEventListener('lostpointercapture', this.release)
    window.addEventListener('blur', () => this.clear())
    this.orientation.addEventListener('change', this.updateOrientation)
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) return
      if(this.waitingForLandscape){
        this.waitingForLandscape=undefined
        this.updateOrientation()
      }
      this.clear()
      if (this.enabled && this.active()) this.pause()
    })
    for (const type of ['contextmenu', 'selectstart']) {
      window.addEventListener(type, (event) => {
        if (this.enabled) event.preventDefault()
      }, true)
    }
    // iOS Safari ignores maximum-scale for pinch and can still zoom on a quick second tap. CSS
    // touch-action covers the double tap; these cover the pinch gesture and stray dblclick zooms.
    for (const type of ['gesturestart', 'gesturechange', 'dblclick']) {
      document.addEventListener(type, (event) => event.preventDefault(), { passive: false })
    }
    // A long press on the battlefield must not start the iOS text loupe or callout. Buttons that
    // rely on click (pause, menus) are outside the battle surface and keep their default behaviour.
    document.getElementById('battle')!.addEventListener('touchstart', (event) => {
      const target = event.target as HTMLElement
      if (this.enabled && (target === this.canvas || target.closest('[data-touch-action]'))) event.preventDefault()
    }, { passive: false })
    canvas.addEventListener('touchstart', (event) => { if (this.enabled) event.preventDefault() }, { passive: false })
    // Native button activation and assistive technology can dispatch a click without a pointer.
    document.getElementById('battle')!.addEventListener('click', (event) => {
      if (event.detail !== 0 || !this.enabled || !this.active()) return
      const button = (event.target as HTMLElement).closest<HTMLElement>('[data-touch-action]')
      if (button) this.press(button.dataset.touchAction as Action)
    })
    document.getElementById('battle')!.addEventListener('keydown', (event) => {
      if (!this.enabled || !this.active() || !['Enter', 'Space'].includes(event.code)) return
      const slot = (event.target as HTMLElement).closest<HTMLElement>('#potions [data-touch-action]')
      if (!slot) return
      event.preventDefault()
      if (!event.repeat) this.press(slot.dataset.touchAction as Action)
    })
  }

  setView(view: CameraView) {
    const label = this.root.querySelector('#touch-view span')!
    label.textContent = viewLabels[view]
  }

  get portrait() { return this.enabled && this.orientation.matches }

  enterArena(id:number,deploy:()=>void){
    if(!this.portrait){deploy();return}
    this.rotate.dataset.region=String(id)
    this.waitingForLandscape=deploy
    this.updateOrientation()
    void this.fullscreen()
  }

  private updateOrientation = () => {
    const portrait=this.portrait
    if(portrait&&this.active()){
      this.rotatedDuringBattle=true
      this.pause()
    }
    if(!portrait)this.rotatedDuringBattle=false
    const blocked=portrait&&(!!this.waitingForLandscape||this.rotatedDuringBattle)
    this.rotate.hidden=!blocked
    document.getElementById('ui')!.inert=blocked
    const cancel=this.rotate.querySelector('button')!
    cancel.hidden=!this.waitingForLandscape
    if(blocked&&!cancel.hidden)cancel.focus({preventScroll:true})
    if(!portrait&&this.waitingForLandscape){
      const deploy=this.waitingForLandscape
      this.waitingForLandscape=undefined
      if(!document.hidden)deploy()
    }
  }

  private updateMode() {
    document.documentElement.classList.toggle('touch-mode', this.enabled)
    this.updateOrientation()
    for (const slot of this.potions) {
      slot.setAttribute('role', this.enabled ? 'button' : 'group')
      if (this.enabled) slot.tabIndex = 0
      else slot.removeAttribute('tabindex')
    }
  }

  async fullscreen() {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.()
      const orientation = screen.orientation as ScreenOrientation & { lock?(orientation: 'landscape'): Promise<void> }
      if (document.fullscreenElement && this.enabled) await orientation?.lock?.('landscape')
    } catch {
      // iOS and embedded browsers can restrict fullscreen and orientation locking.
    }
  }

  setSensitivity(value: number, save = true) {
    if (!Number.isFinite(value)) return
    this.sensitivity = clamp(Math.round(value), 25, 200)
    if (save) try { localStorage.setItem(sensitivityKey, String(this.sensitivity)) } catch {}
  }

  private down = (event: PointerEvent) => {
    if (event.pointerType === 'mouse' && this.enabled) {
      this.enabled = false
      this.clear()
      this.camera.clear()
      this.updateMode()
      if (this.active()) void this.camera.enter()
    }
    if (event.pointerType !== 'touch') return
    if (!this.enabled) {
      this.camera.exit(true)
      this.enabled = true
      this.updateMode()
    }
    if (this.portrait || !this.active()) return
    const target = event.target as HTMLElement
    const button = target.closest<HTMLElement>('[data-touch-action]')
    const hasFinger = (kind: 'move' | 'look') => [...this.fingers.values()].some((finger) => finger.kind === kind)
    if (button) {
      event.preventDefault()
      const action = button.dataset.touchAction as Action
      if (!button.hasAttribute('data-held')) {
        this.press(action)
        // A short tick where the browser supports it (Android); iOS Safari has no vibration API.
        if (action === 'light' || action === 'heavy' || action === 'roll') navigator.vibrate?.(7)
      }
      this.fingers.set(event.pointerId, { kind: 'action', action, target: button })
      button.dataset.held = ''
      button.setPointerCapture(event.pointerId)
    } else if (target === this.canvas) {
      event.preventDefault()
      const kind = event.clientX < innerWidth * .4 ? 'move' : 'look'
      if (hasFinger(kind)) return
      const x = event.clientX, y = event.clientY
      this.fingers.set(event.pointerId, { kind, x, y })
      this.canvas.setPointerCapture(event.pointerId)
      if (kind === 'move') {
        this.ring.style.left = `${x}px`
        this.ring.style.top = `${y}px`
        this.thumb.style.transform = ''
        this.ring.hidden = false
      }
    }
  }

  private press(action: Action) {
    // Blood release is the light + heavy chord on every input device.
    if (action === 'blood') this.pressed.push('light', 'heavy')
    else this.pressed.push(action)
  }

  private move = (event: PointerEvent) => {
    const finger = this.fingers.get(event.pointerId)
    if (!finger || finger.kind === 'action') return
    let dx = event.clientX - finger.x, dy = event.clientY - finger.y
    if (finger.kind === 'look') {
      this.camera.cancelFocus()
      this.camera.yaw -= dx * .005 * this.sensitivity / 100
      this.camera.pitch = clamp(this.camera.pitch + dy * .16 * this.sensitivity / 100,
        tuning.camera.minPitch, tuning.camera.maxPitch)
      finger.x = event.clientX
      finger.y = event.clientY
    } else {
      let distance = Math.hypot(dx, dy)
      // Past the rim the stick slides after the thumb, so turning never needs a trip back to centre.
      if (distance > follow) {
        const k = (distance - follow) / distance
        finger.x += dx * k
        finger.y += dy * k
        this.ring.style.left = `${finger.x}px`
        this.ring.style.top = `${finger.y}px`
        dx = event.clientX - finger.x
        dy = event.clientY - finger.y
        distance = follow
      }
      const visual = Math.min(1, travel / (distance || 1))
      const strength = clamp((distance - deadZone) / (fullSpeed - deadZone), 0, 1) / (distance || 1)
      this.stick = vec(-dx * strength, -dy * strength)
      this.thumb.style.transform = `translate(${dx * visual}px, ${dy * visual}px)`
    }
  }

  private release = (event: PointerEvent) => {
    const finger = this.fingers.get(event.pointerId)
    if (!finger) return
    this.fingers.delete(event.pointerId)
    if (finger.kind === 'move') {
      this.ring.hidden = true
      this.stick = vec()
    } else if (finger.kind === 'action' && !this.holding(finger.action)) {
      delete finger.target.dataset.held
    }
  }

  private holding(action: Action) {
    for (const finger of this.fingers.values()) {
      if (finger.kind === 'action' && finger.action === action) return true
    }
    return false
  }

  clear() {
    for (const finger of this.fingers.values()) {
      if (finger.kind === 'action') delete finger.target.dataset.held
    }
    this.fingers.clear()
    this.pressed.length = 0
    this.stick = vec()
    this.ring.hidden = true
  }

  read(): Input {
    const { x, z } = this.stick, { yaw } = this.camera
    const sin = Math.sin(yaw), cos = Math.cos(yaw)
    return {
      move: vec(cos * x + sin * z, -sin * x + cos * z),
      pressed: this.pressed.splice(0),
      held: this.holding('heavy'),
    }
  }

  update(game: Game) {
    if(game.phase==='play'&&this.rotate.dataset.region!==String(game.stage.id))this.rotate.dataset.region=String(game.stage.id)
    this.root.hidden = game.phase !== 'play'
    if (this.root.hidden || !this.enabled) return
    const p = game.player
    const drive=p.blade?'drive':'roll'
    if(this.buttons.roll.dataset.icon!==drive){
      this.buttons.roll.dataset.icon=drive
      this.buttons.roll.querySelector('svg')!.outerHTML=icons[drive]
      this.label('roll',p.blade?'어깨치기':actions.roll)
    }
    this.buttons.roll.classList.toggle('blade-ready',!!p.blade && p.state==='heavy2')
    this.buttons.heavy.classList.toggle('blade-ready',p.bladeLink||p.bladeCharged)
    this.label('light', p.carrying ? '던지기' : actions.light)
    this.label('heavy', p.furyWindowOpen ? '퓨리' : p.bladeLink ? '2연타' : p.counterReady ? '반격' : p.carrying ? '내려치기' : actions.heavy)
    if (this.ready !== p.furyWindowOpen) {
      this.ready = p.furyWindowOpen
      this.buttons.heavy.classList.toggle('fury-ready', this.ready)
    }
    const tired = p.tick < p.exhaustUntil || p.stamina <= 0
    // Prop lift: only next to a liftable prop, or to put down the one being carried.
    const use = this.buttons.use
    if (this.show('use', p.carrying || !!game.objects.nearest())) {
      const carrying = use.dataset.icon === 'drop'
      if (carrying !== p.carrying) {
        use.dataset.icon = p.carrying ? 'drop' : 'lift'
        use.querySelector('svg')!.outerHTML = p.carrying ? icons.drop : icons.lift
      }
      this.label('use', p.carrying ? '놓기' : actions.use)
    }
    // Blood release refills stamina for 10% health: offer it when stamina is running out.
    const bloodReady = p.has('blood') && p.tick >= p.bloodUntil && p.hp > p.maxHp * skillRules.bloodCost
    this.show('blood', bloodReady && (p.blade ? p.stamina<=1e-8 : tired || p.stamina < p.maxStamina * .45))
    this.show('awaken', p.has('awaken') && !p.awakened && p.awakenCooldownSec <= 0)
  }

  private show(action: Shown, visible: boolean) {
    const button = this.buttons[action]
    if (button.hidden === !visible) return visible
    button.hidden = !visible
    if (!visible) delete button.dataset.held
    return visible
  }

  private label(action: Shown, text: string) {
    const span = this.buttons[action].querySelector('span')!
    if (span.textContent !== text) span.textContent = text
  }
}
