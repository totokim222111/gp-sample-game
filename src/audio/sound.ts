import { ScorePlayer, type MusicCue } from './score'
import { Articulation } from './articulation'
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
interface Cue extends MusicCue { category: string; text?: string[]; duration?:number[] }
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
  private score?:ScorePlayer
  private variant=new Map<string,number>()
  private speaker=0
  private lips?:{source:AudioBufferSourceNode;start:number;curve:Articulation}
  private tracks=new WeakMap<AudioBuffer,Articulation>()
  get mouth(){
    if(!this.lips||!this.ctx||this.muted)return
    const {start,source,curve}=this.lips
    return curve.at((this.ctx.currentTime-start)*source.playbackRate.value)
  }
  private spokenSerial=0
  private speaking=new Map<AudioBufferSourceNode,GainNode>()
  /** Captions follow the actual sample, or its duration when audio is muted. */
  spoken?:{ id:string; text:string; serial:number; until:number }
  private subs=false
  get subtitles(){return this.subs}
  set subtitles(value:boolean){
    this.subs=value
    try{localStorage.setItem('courtyard.subs',value?'yes':'no')}catch{}
  }
  changeSpeaker(){
    this.speaker++
    this.lips=undefined
    this.spoken=undefined
    const t=this.ctx?.currentTime??0
    for(const [node,volume] of this.speaking){
      volume.gain.setTargetAtTime(0,t,.012)
      node.stop(t+.06)
    }
    this.speaking.clear()
  }
  private classic=false
  get originalMusic(){return this.classic}
  set originalMusic(value:boolean){
    this.classic=value
    try{localStorage.setItem('courtyard.music.v1',value?'original':'campaign')}catch{}
  }
  get nowPlaying(){return {title:this.score?.current,pressure:this.score?.pressure??0}}

  constructor(seed: number) {
    this.synth = new Synth(seed)
    try{this.subs=localStorage.getItem('courtyard.subs')==='yes'}catch{}
    try{this.classic=localStorage.getItem('courtyard.music.v1')==='original'}catch{}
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
      this.score=new ScorePlayer(ctx,this.gains.music,id=>this.manifest?.cues[id],base)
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
  /** Menu selection and the first line of a battle may race the manifest request. */
  async prepareVoice(...ids:string[]){
    if(!this.ctx)return false
    await this.wanted
    if(!this.manifest)return false
    const files=ids.flatMap(id=>this.manifest!.cues[id]?.files??[])
    if(this.muted)return this.subs&&!!files.length
    return (await Promise.all(files.map(file=>this.buffer(file)))).some(Boolean)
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
    if (!ctx || ctx.state!=='running' || !cue?.files.length) return false
    const captionOnly=this.muted&&this.subs&&cue.category==='hero'
    if(this.muted&&!captionOnly)return false
    if(captionOnly&&this.spoken&&performance.now()<this.spoken.until)return false
    const now = ctx.currentTime
    if (now - (this.last.get(id) ?? -1e9) < gap || Math.random() > chance) return false
    const group = cue.category, hero=group==='hero', speaker=this.speaker
    const limit = id.startsWith('gem-') ? 1 : polyphony[group] ?? 3
    if ((this.active.get(group) ?? 0) >= limit) return false
    this.last.set(id, now)
    const count=cue.files.length, prev=this.variant.get(id)
    const choice=hero&&count>1&&prev!==undefined
      ? (prev+1+Math.floor(Math.random()*(count-1)))%count
      : Math.floor(Math.random()*count)
    const show=(duration:number)=>{
      this.variant.set(id,choice)
      const text=cue.text?.[choice]??''
      this.spoken={id,text,serial:++this.spokenSerial,until:performance.now()+Math.max(1000,duration*1000+300)}
    }
    if(captionOnly){show(cue.duration?.[choice]??1);return true}
    this.active.set(group, (this.active.get(group) ?? 0) + 1)
    const file=cue.files[choice]
    let released = false
    const release = () => {
      if (released) return
      released = true
      this.active.set(group, Math.max(0, (this.active.get(group) ?? 1) - 1))
    }
    void this.buffer(file).then((buffer) => {
      // A clip that arrives late is dropped: a shout half a second after the swing is worse than none.
      if (!buffer || ctx.currentTime - now > 0.25 || (hero&&speaker!==this.speaker)) return release()
      const source = ctx.createBufferSource(), level = ctx.createGain()
      source.buffer = buffer
      source.playbackRate.value = 1 + (Math.random() - 0.5) * 2 * rate
      level.gain.value = (cue.gain ?? 1) * gain
      source.connect(level)
      level.connect(cue.category === 'stinger' ? this.gains.music : this.gains.voice)
      source.onended = () => {
        if(hero)this.speaking.delete(source)
        if(this.lips?.source===source)this.lips=undefined
        release();source.disconnect();level.disconnect()
      }
      source.start()
      if(hero){
        this.speaking.set(source,level)
        show(buffer.duration)
        if(cue.text?.[choice]&&buffer.getChannelData){
          const start=ctx.currentTime
          let curve=this.tracks.get(buffer)
          if(!curve){
            curve=new Articulation(buffer.getChannelData(0),buffer.sampleRate,cue.text[choice])
            this.tracks.set(buffer,curve)
          }
          this.lips={start,source,curve}
        }
      }
    })
    return true
  }

  music(id?:string,fade=1.4,pressure=0){
    if(this.muted||!this.volumes.master||!this.volumes.music)return
    this.score?.select(id,fade,pressure)
  }
  duck(seconds=2.5,depth=.35){this.score?.duck(seconds,depth)}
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
