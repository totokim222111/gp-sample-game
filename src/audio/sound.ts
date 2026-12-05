import { Synth } from './synth'
import { tuning } from '../data/tuning'

/**
 * Sample playback and background music on top of the synthesized blips.
 *
 * View-only: nothing here feeds the simulation, so it may use Math.random and wall-clock time.
 * Recordings come from `public/assets/audio/manifest.json`. Effects fall back to synthesis
 * while a recording is missing or loading.
 */
export type Bus = 'master' | 'effects' | 'voice' | 'music'
export interface Volumes { master: number; effects: number; voice: number; music: number; muted: boolean }
interface Cue {
  category: string
  files: string[]
  gain?: number
  loopStart?: number
  loopEnd?: number
}
interface Manifest { version: number; cues: Record<string, Cue> }

const storeKey = 'courtyard.audio.v1'
const defaults: Volumes = { master: 0.8, effects: 0.8, voice: 0.9, music: 0.55, muted: false }
const base = import.meta.env.BASE_URL + 'assets/audio/'
/** Voices that may overlap per group; a horde must not become forty simultaneous screams. */
const polyphony: Record<string, number> = { hero: 2, raider: 4, mini: 2, boss: 2, stinger: 1 }

export class Sound {
  readonly synth: Synth
  volumes: Volumes = load()
  private ctx?: AudioContext
  private gains = {} as Record<Bus, GainNode>
  private manifest?: Manifest
  private wanted?: Promise<void>
  private buffers = new Map<string, Promise<AudioBuffer | undefined>>()
  private effects = new Map<string, AudioBuffer[]>()
  private active = new Map<string, number>()
  private last = new Map<string, number>()
  private track?: { id: string; source: AudioBufferSourceNode; gain: GainNode; started: boolean }
  private wantedTrack?: string

  constructor(seed: number) {
    this.synth = new Synth(seed)
  }
  get muted() { return this.volumes.muted }
  set muted(value: boolean) {
    this.volumes.muted = value
    this.synth.muted = value
    this.apply()
    save(this.volumes)
  }
  reset() { this.synth.reset() }

  /** Call from a user gesture. Builds the mix buses once and starts loading the manifest. */
  unlock() {
    this.synth.unlock()
    const ctx = this.synth.ctx
    if (!ctx) return
    if (!this.ctx) {
      this.ctx = ctx
      const master = ctx.createGain()
      master.connect(ctx.destination)
      this.gains = { master, effects: ctx.createGain(), voice: ctx.createGain(), music: ctx.createGain() }
      for (const bus of ['effects', 'voice', 'music'] as const) this.gains[bus].connect(master)
      this.synth.output = this.gains.effects
      this.synth.muted = this.volumes.muted
      this.apply()
      this.wanted = fetch(base + 'manifest.json')
        .then((r) => (r.ok ? r.json() : undefined))
        .then((m: Manifest | undefined) => {
          if (m?.cues) {
            this.manifest = m
            void this.loadEffects(m)
          }
          if (this.wantedTrack) this.music(this.wantedTrack)
        })
        .catch(() => {})
    }
  }
  setVolume(bus: Bus, value: number) {
    this.volumes[bus] = Math.min(1, Math.max(0, value))
    this.apply()
    save(this.volumes)
  }
  private apply() {
    if (!this.ctx) return
    const now = this.ctx.currentTime, v = this.volumes
    this.gains.master.gain.setTargetAtTime(v.muted ? 0 : v.master, now, 0.02)
    this.gains.effects.gain.setTargetAtTime(v.effects, now, 0.02)
    this.gains.voice.gain.setTargetAtTime(v.voice, now, 0.02)
    this.gains.music.gain.setTargetAtTime(v.music, now, 0.02)
  }

  /** Play a ready recording immediately, or keep the synthesized response. */
  play(name: string) {
    const ctx = this.ctx, cue = this.manifest?.cues['sfx-' + name]
    const ready = this.effects.get(name)
    if (!ctx || !cue || !ready?.length) return this.synth.play(name)
    const release = this.synth.reserveVoice()
    if (!release) return
    const source = ctx.createBufferSource(), level = ctx.createGain()
    source.buffer = ready[Math.floor(Math.random() * ready.length)]
    source.playbackRate.value = Math.max(0.05, 1 + (Math.random() - 0.5) * tuning.feel.pitchSpread)
    level.gain.value = (cue.gain ?? 1) * tuning.feel.soundGain
    source.connect(level)
    level.connect(this.gains.effects)
    source.onended = () => { release(); source.disconnect(); level.disconnect() }
    source.start()
  }
  has(id: string) { return !!this.manifest?.cues[id]?.files.length }

  private async loadEffects(manifest: Manifest) {
    const groups = Object.entries(manifest.cues).filter(([id]) => id.startsWith('sfx-'))
    const files = groups.flatMap(([id, cue]) => cue.files.map((file, i) => ({ name: id.slice(4), file, i })))
    files.sort((a, b) => a.i - b.i)
    // Fetch one variant per effect first, with bounded concurrency alongside voices and music.
    const queue = files.values()
    const worker = async () => {
      for (const { name, file } of queue) {
        const buffer = await this.buffer(file)
        if (!buffer) continue
        const ready = this.effects.get(name)
        if (ready) ready.push(buffer)
        else this.effects.set(name, [buffer])
      }
    }
    await Promise.all([worker(), worker(), worker(), worker()])
  }

  private buffer(file: string) {
    let pending = this.buffers.get(file)
    if (!pending) {
      const ctx = this.ctx!
      pending = fetch(base + file)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(Error(file + ' ' + r.status))))
        .then((bytes) => ctx.decodeAudioData(bytes))
        .catch(() => undefined)
      this.buffers.set(file, pending)
    }
    return pending
  }
  /** Fetch and decode ahead of need so the first shout is not late. */
  preload(...ids: string[]) {
    if (!this.ctx || !this.manifest) return
    for (const id of ids) for (const file of this.manifest.cues[id]?.files ?? []) void this.buffer(file)
  }

  /**
   * Play one random variant of a cue. `gap` is the minimum seconds between two plays of the same cue,
   * `chance` thins out a cue that fires very often, `rate` spreads pitch (0.06 = +-6%).
   */
  cue(id: string, { gap = 0.12, chance = 1, rate = 0.05, gain = 1 } = {}) {
    const ctx = this.ctx, cue = this.manifest?.cues[id]
    if (!ctx || ctx.state !== 'running' || !cue?.files.length || this.volumes.muted) return false
    const now = ctx.currentTime
    if (now - (this.last.get(id) ?? -1e9) < gap || Math.random() > chance) return false
    const group = cue.category, limit = polyphony[group] ?? 3
    if ((this.active.get(group) ?? 0) >= limit) return false
    this.last.set(id, now)
    this.active.set(group, (this.active.get(group) ?? 0) + 1)
    const file = cue.files[Math.floor(Math.random() * cue.files.length)]
    let released = false
    const release = () => {
      if (released) return
      released = true
      this.active.set(group, Math.max(0, (this.active.get(group) ?? 1) - 1))
    }
    void this.buffer(file).then((buffer) => {
      // A clip that arrives late is dropped: a shout half a second after the swing is worse than none.
      if (!buffer || ctx.currentTime - now > 0.25) return release()
      const source = ctx.createBufferSource(), level = ctx.createGain()
      source.buffer = buffer
      source.playbackRate.value = 1 + (Math.random() - 0.5) * 2 * rate
      level.gain.value = (cue.gain ?? 1) * gain
      source.connect(level)
      level.connect(cue.category === 'stinger' ? this.gains.music : this.gains.voice)
      source.onended = () => { release(); source.disconnect(); level.disconnect() }
      source.start()
    })
    return true
  }

  /** Cross-fade to a looping track; `undefined` fades the music out. Safe to call every frame. */
  music(id?: string, fade = 1.6) {
    this.wantedTrack = id
    const ctx = this.ctx
    if (!ctx || this.track?.id === id) return
    const cue = id ? this.manifest?.cues[id] : undefined
    if (id && !cue?.files.length) {
      // Unknown or not shipped yet: keep whatever is playing rather than cutting to silence.
      if (this.manifest) this.wantedTrack = this.track?.id
      return
    }
    const old = this.track
    this.track = undefined
    if (old) {
      old.gain.gain.cancelScheduledValues(ctx.currentTime)
      old.gain.gain.setTargetAtTime(0, ctx.currentTime, fade / 3)
      // A track still downloading has never started; stop() on it throws. It is simply abandoned:
      // its loader sees it is no longer current and never starts it.
      if (old.started) old.source.stop(ctx.currentTime + fade * 1.5)
      else old.gain.disconnect()
    }
    if (!id || !cue) return
    const source = ctx.createBufferSource(), gain = ctx.createGain()
    gain.gain.value = 0
    gain.connect(this.gains.music)
    source.connect(gain)
    const track = { id, source, gain, started: false }
    this.track = track
    void this.buffer(cue.files[0]).then((buffer) => {
      if (!buffer || this.track?.source !== source) return
      source.buffer = buffer
      source.loop = true
      if (cue.loopEnd && cue.loopEnd > (cue.loopStart ?? 0)) {
        source.loopStart = cue.loopStart ?? 0
        source.loopEnd = cue.loopEnd
      }
      gain.gain.setTargetAtTime(cue.gain ?? 1, ctx.currentTime, fade / 3)
      source.start()
      track.started = true
    })
  }
  /** Duck the music under a stinger or a big voice line for a moment. */
  duck(seconds = 2.5, depth = 0.35) {
    const ctx = this.ctx, track = this.track
    if (!ctx || !track) return
    const level = this.manifest?.cues[track.id]?.gain ?? 1
    track.gain.gain.cancelScheduledValues(ctx.currentTime)
    track.gain.gain.setTargetAtTime(level * depth, ctx.currentTime, 0.08)
    track.gain.gain.setTargetAtTime(level, ctx.currentTime + seconds, 0.6)
  }
}

function load(): Volumes {
  try {
    const saved = JSON.parse(localStorage.getItem(storeKey) ?? 'null')
    if (saved && typeof saved === 'object') {
      const pick = (k: Exclude<keyof Volumes, 'muted'>) =>
        typeof saved[k] === 'number' && saved[k] >= 0 && saved[k] <= 1 ? saved[k] : defaults[k]
      return { master: pick('master'), effects: pick('effects'), voice: pick('voice'), music: pick('music'), muted: saved.muted === true }
    }
  } catch {}
  return { ...defaults }
}
function save(volumes: Volumes) {
  try { localStorage.setItem(storeKey, JSON.stringify(volumes)) } catch {}
}
