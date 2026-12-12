/** One streamed movement with an optional beat-synchronous percussion part.
 * The AudioContext clock stays in charge even when a frame stalls or is dropped.
 * No full-length decoded movement is held after the end of its fade. */
export interface MusicCue {
  files:string[]
  gain?:number
  loopStart?:number
  loopEnd?:number
  tempo?:number
  layer?:string
}
type Voice={source:AudioBufferSourceNode; volume:GainNode}
type Movement={
  id:string; began:number; loop:number; sourceOffset:number
  cue:MusicCue; voice:Voice; drums?:Voice; weight:number
}

export function syncedPercussion(seconds:number,loopLength:number,tempo:number,baseTempo:number){
  const rate=tempo/baseTempo
  const offset=(Math.max(0,seconds)*rate)%loopLength
  return {rate,offset}
}

export class ScorePlayer {
  private stage:GainNode
  private playing?:Movement
  private request?:AbortController
  private desired?:string
  private weight=0
  private drums?:Promise<AudioBuffer|undefined>
  private bookmarks=new Map<string,number>()
  private duckUntil=0
  private depth=1
  private retryAt=0
  private failed?:string

  constructor(private ctx:AudioContext,bus:GainNode,
      private get:(id:string)=>MusicCue|undefined,private url:string) {
    this.stage=ctx.createGain()
    this.stage.connect(bus)
  }
  get current(){return this.playing?.id}
  get pressure(){return this.playing?.drums?this.playing.weight:0}

  private async decode(file:string,sign?:AbortSignal) {
    const r=await fetch(this.url+file,{signal:sign})
    if(!r.ok)throw Error('score '+r.status)
    const bytes=await r.arrayBuffer()
    sign?.throwIfAborted()
    return this.ctx.decodeAudioData(bytes)
  }

  private voice(cue:MusicCue,audio:AudioBuffer):Voice {
    const source=this.ctx.createBufferSource(),volume=this.ctx.createGain()
    volume.gain.value=0
    volume.connect(this.stage)
    source.connect(volume)
    source.buffer=audio
    source.loop=true
    source.loopStart=cue.loopStart??0
    source.loopEnd=Math.min(cue.loopEnd||audio.duration,audio.duration)
    source.onended=()=>{
      source.disconnect()
      volume.disconnect()
      source.onended=null
    }
    return {source,volume}
  }

  private fade(duration:number) {
    const old=this.playing
    if(!old)return
    this.playing=undefined
    const now=this.ctx.currentTime
    if(old.cue.tempo && old.cue.layer){
      const bar=240/old.cue.tempo
      const elapsed=now-old.began+old.sourceOffset
      this.bookmarks.set(old.id, Math.max(0,Math.ceil(elapsed/bar)*bar)%old.loop)
    }
    for(const part of [old.voice,old.drums]){
      if(!part)continue
      part.volume.gain.cancelScheduledValues(now)
      part.volume.gain.setTargetAtTime(0,now,duration/3.5)
      part.source.stop(now+duration*1.6)
    }
  }

  /** Start the extra part in phase, including when it finished downloading
   * after the encounter started. Muting never restarts either score. */
  private join(m:Movement) {
    const layer=m.cue.layer?this.get(m.cue.layer):undefined
    if(!layer?.files[0]||!layer.tempo||!m.cue.tempo)return
    const {tempo}=m.cue
    const refTempo=layer.tempo
    this.drums??=this.decode(layer.files[0]).catch(()=>{
      this.drums=undefined
      return undefined
    })
    void this.drums.then(audio=>{
      if(!audio||this.playing!==m)return
      const drums=m.drums=this.voice(layer,audio)
      const start=Math.max(m.began,this.ctx.currentTime+.025)
      const sync=syncedPercussion(start-m.began+m.sourceOffset,drums.source.loopEnd,tempo,refTempo)
      drums.source.playbackRate.value=sync.rate
      drums.source.start(start,sync.offset)
      this.balance(m,.54)
    })
  }

  private balance(m:Movement,seconds:number) {
    const now=this.ctx.currentTime
    const level=m.cue.gain??1
    const pressure=m.drums?m.weight:0
    m.voice.volume.gain.setTargetAtTime(level*(1-pressure*.177),now,seconds/3)
    m.drums?.volume.gain.setTargetAtTime(level*pressure*.81,now,seconds/3)
  }

  select(id:string|undefined,fade=1.4,pressure=0) {
    this.weight=Math.max(0,Math.min(1,pressure))
    if(this.failed===id&&this.ctx.currentTime<this.retryAt)return
    if(id!==this.desired){
      this.request?.abort()
      this.request=undefined
      this.desired=id
    }
    if(!id){this.fade(fade);return}
    if(this.playing?.id===id){
      if(this.playing.weight!==this.weight){
        this.playing.weight=this.weight
        this.balance(this.playing,this.weight>.5?.31:1.25)
      }
      return
    }
    if(this.request)return
    const cue=this.get(id)
    if(!cue?.files[0])return
    const pending=this.request=new AbortController()
    void this.decode(cue.files[0],pending.signal).then(audio=>{
      if(pending.signal.aborted)return
      const voice=this.voice(cue,audio)
      const began=this.ctx.currentTime+.032,loop=voice.source.loopEnd
      const offset=(this.bookmarks.get(id)??0)%loop
      voice.source.start(began,offset)
      this.fade(fade)
      const now:Movement={id,voice,began,loop,sourceOffset:offset,cue,weight:this.weight}
      this.playing=now
      this.balance(now,fade)
      this.join(now)
      this.failed=undefined
    }).catch(()=>{
      if(!pending.signal.aborted){
        // A bad response must not silence the old piece or retry every frame.
        this.failed=id
        this.retryAt=this.ctx.currentTime+14
      }
    }).finally(()=>{
      if(this.request===pending)this.request=undefined
    })
  }

  duck(seconds:number,depth:number) {
    const now=this.ctx.currentTime
    const end=now+seconds
    if(this.duckUntil>now && this.depth<=depth && end<=this.duckUntil)return
    this.depth=this.duckUntil>now?Math.min(this.depth,depth):depth
    this.duckUntil=Math.max(this.duckUntil,end)
    const param=this.stage.gain
    param.cancelScheduledValues(now)
    param.setTargetAtTime(this.depth,now,seconds<=.4?.017:.065)
    param.setTargetAtTime(1,this.duckUntil,seconds<=.4?.105:.54)
  }
}
