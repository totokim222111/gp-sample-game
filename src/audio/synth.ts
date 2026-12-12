import { tuning } from '../data/tuning'
import { Random } from '../core/math'
const palette: Record<string, [number, number, number, number]> = {
  drive: [178,54,.23,.24],
  bladeWind: [392,74,.23,.21],
  guard: [282,56,.29,.34],
  bodyCheck: [124,37,.21,.42],
  cleave: [226,52,.32,.34],
  sunder: [132,29,.46,.52],
  swing: [1700, 420, 0.13, 0.11],
  hit: [165, 45, 0.105, 0.36],
  crit: [1610, 740, 0.16, 0.19],
  furyWind: [210, 990, 0.09, 0.13],
  fury: [150, 34, 0.24, 0.5],
  roll: [530, 100, 0.16, 0.13],
  hurt: [110, 42, 0.18, 0.25],
  break: [820, 70, 0.24, 0.26],
  pulse: [1100, 330, 0.095, 0.11],
  chargeStep: [104, 43, 0.12, 0.3],
  fuse: [880, 2320, 1.2, 0.13],
  explode: [129, 25, 0.52, 0.82],
  drum: [158, 58, 0.24, 0.37],
  shieldBlock: [271, 63, 0.13, 0.48],
  blades: [2460, 390, 0.12, 0.22],
  bladeReady: [900, 1700, 0.25, 0.17],
  parry: [2870, 820, 0.29, 0.34],
  hoof: [125, 43, 0.12, 0.47],
  beastRoar: [152, 32, 0.72, 0.48],
  beastCrash: [420, 29, 0.38, 0.6],
  shieldBreak: [2390, 112, 0.33, 0.43],
  mortarBreak: [1040, 48, 0.38, 0.49],
  mortarFire: [175, 56, 0.2, 0.5],
  houndWhistle: [1880, 2620, 0.26, 0.22],
  houndLeap: [390, 116, 0.16, 0.25],
  blood: [87, 42, 0.32, 0.4],
  perfect: [468, 1680, .28, .24],
  riposte: [271, 41, .27, .47],
  insight: [920, 1760, 0.19, 0.28],
  awaken: [177, 36, 0.56, 0.45],
  loot: [640, 1260, 0.19, 0.16],
}
export class Synth {
  ctx?: AudioContext
  muted = false
  /** Where the blips go; the mixer points this at its effects bus. Defaults to the speakers. */
  output?: AudioNode
  private noise?: AudioBuffer
  private voices = 0
  private pitch = new Random(0)
  constructor(private seed: number) {
    this.reset()
  }
  reset() {
    this.pitch.seed = this.seed
  }
  unlock() {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext()
        this.noise = this.ctx.createBuffer(1, this.ctx.sampleRate * 0.3, this.ctx.sampleRate)
        const a = this.noise.getChannelData(0)
        const noise = new Random(this.seed)
        for (let i = 0; i < a.length; i++) a[i] = noise.next() * 2 - 1
      } catch {
        return
      }
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {})
  }
  /** The effects voice limit is shared by recordings and synthesized sounds. */
  reserveVoice() {
    if (this.ctx?.state !== 'running' || this.muted || this.voices >= tuning.feel.voiceLimit) return
    this.voices++
    return () => { this.voices-- }
  }
  play(name: string) {
    const ctx = this.ctx
    if (!ctx) return
    const release = this.reserveVoice()
    if (!release) return
    const [start, end, duration, volume] = palette[name] ?? palette.hit
    const now = ctx.currentTime,
      pitch = Math.max(0.05, 1 + (this.pitch.next() - 0.5) * tuning.feel.pitchSpread)
    const env = ctx.createGain()
    env.gain.setValueAtTime(0.001, now)
    env.gain.exponentialRampToValueAtTime(Math.max(0.0011, volume * tuning.feel.soundGain), now + 0.005)
    env.gain.exponentialRampToValueAtTime(0.001, now + duration)
    env.connect(this.output ?? ctx.destination)
    const src = ctx.createOscillator()
    src.type = name === 'crit' || name === 'loot' || name === 'insight' ? 'sine' : 'triangle'
    src.frequency.setValueAtTime(start * pitch, now)
    src.frequency.exponentialRampToValueAtTime(end * pitch, now + duration)
    src.connect(env)
    // A short crack, swept air and inharmonic partials sit over a single shared impact voice.
    if(['sunder','cleave','bladeWind','guard','drive','bodyCheck','riposte'].includes(name)){
      const wind=name==='bladeWind'||name==='drive'
      const ring=name==='sunder'||name==='cleave'||name==='guard'
      const t=now+(wind?.015:0)
      const noise=ctx.createBufferSource()
      noise.buffer=this.noise!
      const rush=ctx.createBiquadFilter(),level=ctx.createGain()
      rush.type='bandpass'
      rush.Q.setValueAtTime(wind?.66:1.45,t)
      rush.frequency.setValueAtTime((wind?475:3020)*pitch,t)
      rush.frequency.exponentialRampToValueAtTime((wind?2020:198)*pitch,t+(wind?.094:.14))
      rush.frequency.exponentialRampToValueAtTime(118,t+.26)
      level.gain.setValueAtTime(.0001,t)
      level.gain.exponentialRampToValueAtTime((wind?.34:.55)*Math.max(.001,tuning.feel.soundGain),t+(wind?.073:.003))
      level.gain.exponentialRampToValueAtTime(.0001,t+.27)
      noise.connect(rush).connect(level).connect(this.output??ctx.destination)
      noise.onended=()=>{noise.disconnect();rush.disconnect();level.disconnect()}
      noise.start(t)
      if(ring)for(const frequency of [574,1231,2208]){
        const tone=ctx.createOscillator(),chime=ctx.createGain()
        tone.frequency.setValueAtTime(frequency*pitch*(name==='sunder'?.79:1),t)
        chime.gain.setValueAtTime(.001,t)
        chime.gain.exponentialRampToValueAtTime(Math.max(.001,31/frequency*tuning.feel.soundGain),t+.006)
        chime.gain.exponentialRampToValueAtTime(.0001,t+duration)
        tone.connect(chime).connect(this.output??ctx.destination)
        tone.onended=()=>{tone.disconnect();chime.disconnect()}
        tone.start(t);tone.stop(t+duration)
      }
    }
    const grit = ctx.createBufferSource()
    grit.buffer = this.noise!
    grit.loop = name === 'fuse' || name === 'explode'
    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.setValueAtTime(start * 2, now)
    filter.frequency.exponentialRampToValueAtTime(end, now + duration)
    grit.connect(filter)
    filter.connect(env)
    src.onended = () => {
      release()
      src.disconnect()
      grit.disconnect()
      filter.disconnect()
      env.disconnect()
    }
    src.start()
    grit.start()
    src.stop(now + duration)
    grit.stop(now + duration)
  }
}
