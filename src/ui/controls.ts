import type { Enemy } from '../entities/enemy'
import type { Game } from '../core/game'
import { distance, facing } from '../core/math'
import type { Button, Input } from '../core/input'
import { angleDelta, clamp, vec } from '../core/math'
import { tuning } from '../data/tuning'
import {
  bindingKeys,
  defaultBindings,
  inputButton,
  loadBindings,
  saveBindings,
  validCode,
  type Binding,
} from './bindings'

interface KeyboardLock {
  lock(): Promise<void>
  unlock(): void
}
const keyboardLock = () => (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard
export const supportsKeyboardLock = () => typeof keyboardLock()?.lock === 'function'
const mouseCode = (button: number) => 'Mouse' + button

export class Controls {
  yaw = 0
  pitch = 12
  bindings = loadBindings()
  private keys = new Set<string>()
  private buttons: Button[] = []
  private drag = false
  private look?: { target: Enemy; ticks: number }
  private wasFullscreen = false
  private wantsFullscreen = false
  private protectingExit = false
  constructor(
    private canvas: HTMLCanvasElement,
    private nolock: boolean,
    private active: () => boolean,
    private onPause: () => void,
    private onMute: () => void,
    private onGesture: () => void,
    private onLimited: () => void,
    private onView: () => void = () => {},
    private onFocus: () => void = () => {},
  ) {
    window.addEventListener('keydown', (event) => {
      // Leave Escape and keyboard navigation to an open native modal.
      if ((event.target as HTMLElement | null)?.closest?.('dialog[open]')) return
      const editable = (event.target as HTMLElement | null)?.matches?.(
        'input,select,textarea,[contenteditable]',
      )
      const playing = active()
      const action = this.action(event.code)
      if (
        playing &&
        ((!editable && action) ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey ||
          event.metaKey ||
          /^F[0-9]+$/.test(event.code))
      )
        event.preventDefault()
      if (editable) return
      if (event.repeat) return
      this.onGesture()
      if (action === 'pause' || action === 'mute' || action === 'view' || action === 'focus') {
        event.preventDefault()
        this.command(action)
      } else if (playing) this.press(event.code, action)
    })
    window.addEventListener('keyup', (event) => {
      this.keys.delete(event.code)
    })
    for (const type of ['contextmenu', 'selectstart', 'dragstart'])
      window.addEventListener(
        type,
        (event) => {
          if (active()) event.preventDefault()
        },
        true,
      )
    window.addEventListener(
      'wheel',
      (event) => {
        if (active() && event.ctrlKey) event.preventDefault()
      },
      { capture: true, passive: false },
    )
    canvas.addEventListener('pointerdown', (event) => {
      if (!active() || event.pointerType !== 'mouse') return
      this.drag = true
      if (!document.pointerLockElement) canvas.setPointerCapture?.(event.pointerId)
    })
    // Each mouse button has its own down/up event, even when another is held.
    canvas.addEventListener('mousedown', (event) => {
      if (!active() || (event as MouseEvent & { sourceCapabilities?: { firesTouchEvents: boolean } })
        .sourceCapabilities?.firesTouchEvents) return
      event.preventDefault()
      this.onGesture()
      const code = mouseCode(event.button)
      const action = this.action(code)
      if (action === 'pause' || action === 'mute' || action === 'view' || action === 'focus') this.command(action)
      else this.press(code, action)
    })
    window.addEventListener('mouseup', (event) => {
      this.keys.delete(mouseCode(event.button))
      this.drag = event.buttons !== 0
    })
    window.addEventListener('mousemove', (event) => {
      if (!active() || (document.pointerLockElement !== canvas && (!this.drag || !event.buttons))) return
      if(Math.abs(event.movementX)+Math.abs(event.movementY)>1) this.cancelFocus()
      this.yaw -= event.movementX * 0.005
      this.pitch = clamp(
        this.pitch + event.movementY * 0.16,
        tuning.camera.minPitch,
        tuning.camera.maxPitch,
      )
    })
    document.addEventListener('pointerlockerror', () => {
      this.nolock = true
    })
    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement !== canvas) this.clear()
    })
    document.addEventListener('fullscreenchange', () => {
      const entered = !!document.fullscreenElement
      if (this.wasFullscreen && !entered) {
        keyboardLock()?.unlock?.()
        this.clear()
        if (this.wantsFullscreen && active()) this.onPause()
        this.wantsFullscreen = false
      }
      this.wasFullscreen = entered
    })
    window.addEventListener('touchend', this.onGesture, { once: true, capture: true, passive: true })
    window.addEventListener('blur', () => this.clear())
    window.addEventListener('pointercancel', () => this.clear())
  }
  private action(code: string) {
    return bindingKeys.find((key) => this.bindings[key] === code)
  }
  turnTo(target: Enemy) {
    if (this.look?.target === target) return this.cancelFocus()
    this.look = { target, ticks: matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 12 }
  }
  cancelFocus() { this.look = undefined }
  stepFocus(g:Game) {
    const turn=this.look, foe=turn?.target
    if (!turn || !foe || foe.hp<=0 || foe.fleeing || (!g.enemies.includes(foe) && !g.bosses.some(b=>b===foe))) {
      this.cancelFocus()
      g.focused=undefined
      return
    }
    g.focused=foe
    const gap=distance(g.player.pos,foe.pos)
    if(gap<.18)return
    const delta=angleDelta(this.yaw,facing(g.player.pos,foe.pos))
    const weight=turn.ticks>0?2/(turn.ticks+1):.25
    this.yaw+=turn.ticks>0?delta*weight:clamp(delta*weight,-.102,.102)
    this.pitch+=(clamp(16-gap*.52,8,15)-this.pitch)*(turn.ticks>0?weight:.09)
    if(turn.ticks>0)turn.ticks--
  }
  private command(action: 'pause' | 'mute' | 'view' | 'focus') {
    if (action === 'focus') { if (this.active()) this.onFocus(); return }
    if (action === 'pause') this.onPause()
    else if (action === 'view') this.onView()
    else this.onMute()
  }
  private press(code: string, action: Binding | undefined) {
    if (this.keys.has(code)) return
    this.keys.add(code)
    const button = inputButton(action)
    if (button) this.buttons.push(button)
  }
  rebind(action: Binding, code: string) {
    if (!validCode(code) || !bindingKeys.includes(action)) return false
    const previous = this.action(code)
    if (previous) this.bindings[previous] = this.bindings[action]
    this.bindings[action] = code
    this.clear()
    saveBindings(this.bindings)
    return true
  }
  resetBindings() {
    this.bindings = { ...defaultBindings }
    this.clear()
    saveBindings(this.bindings)
  }
  private lockPointer() {
    if (this.nolock || document.pointerLockElement === this.canvas) return
    try {
      this.canvas.requestPointerLock()?.catch(() => {
        this.nolock = true
      })
    } catch {
      this.nolock = true
    }
  }
  async enter() {
    this.wantsFullscreen = true
    // Fullscreen consumes user activation, so request pointer lock first.
    this.lockPointer()
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen()
      // A restart may have cancelled this request before the browser acknowledged it.
      if (!this.wantsFullscreen) {
        if (document.fullscreenElement) this.exit()
        return
      }
      if (!this.active()) return
      // The fullscreen promise can settle before the fullscreenchange event is delivered.
      this.wasFullscreen = !!document.fullscreenElement
      const keyboard = keyboardLock()
      if (keyboard && typeof keyboard.lock === 'function') await keyboard.lock()
      else this.onLimited()
    } catch {
      if (this.active()) this.onLimited()
    }
  }
  exit(keepFullscreen = false) {
    this.wantsFullscreen = false
    this.clear()
    this.wasFullscreen = false
    if (document.pointerLockElement === this.canvas) document.exitPointerLock()
    keyboardLock()?.unlock?.()
    if (!keepFullscreen && document.fullscreenElement) void document.exitFullscreen().catch(() => {})
  }
  private beforeUnload = (event: BeforeUnloadEvent) => {
    event.preventDefault()
    event.returnValue = ''
  }
  protectExit(enabled: boolean) {
    if (this.protectingExit === enabled) return
    this.protectingExit = enabled
    if (enabled) window.addEventListener('beforeunload', this.beforeUnload)
    else window.removeEventListener('beforeunload', this.beforeUnload)
  }
  clear() {
    this.cancelFocus()
    this.keys.clear()
    this.buttons = []
    this.drag = false
  }
  read(): Input {
    const down = (action: Binding) => this.keys.has(this.bindings[action])
    const lateral = Number(down('left')) - Number(down('right'))
    const forward = Number(down('forward')) - Number(down('back'))
    const length = Math.hypot(lateral, forward) || 1
    return {
      move: vec(
        (Math.cos(this.yaw) * lateral + Math.sin(this.yaw) * forward) / length,
        (-Math.sin(this.yaw) * lateral + Math.cos(this.yaw) * forward) / length,
      ),
      pressed: this.buttons.splice(0),
      held: down('heavy'),
    }
  }
}
