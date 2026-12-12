import { afterEach,expect,it,vi } from 'vitest'
import { ScorePlayer,syncedPercussion } from '../src/audio/score'
import manifest from '../public/assets/audio/manifest.json'

afterEach(()=>vi.unstubAllGlobals())

it('작곡한 여섯 전투곡은 북을 제때 합주하고 반복 직전과 직후의 박자가 맞는다',()=>{
  const drum=manifest.cues['score-hunt']
  const cues=Object.values(manifest.cues).filter(v=>'layer' in v)
  expect(cues.length).toBe(6)
  for(const song of cues){
    if(!('layer' in song))throw Error()
    expect(song.layer).toBe('score-hunt')
    expect(song.truePeak[0]).toBeLessThan(-.8)
    const len=drum.loopEnd,tempo=song.tempo
    const sample=(when:number)=>syncedPercussion(when,len,tempo,drum.tempo)
    const pos=sample(7*60/tempo)
    expect(pos.offset).toBeCloseTo(7*60/drum.tempo,5)
    expect(pos.rate).toBeCloseTo(tempo/drum.tempo)
    const end=sample(song.loopEnd).offset
    expect(Math.min(len-end,end)).toBeLessThan(.0001)
  }
})

it('새 곡이 지연돼도 앞 곡을 끊지 않고 거절된 요청과 늦은 응답을 무시한다',async()=>{
  const start=vi.fn(),stop=vi.fn()
  const node=()=>({connect:vi.fn(),disconnect:vi.fn(),gain:{value:1,setTargetAtTime:vi.fn(),cancelScheduledValues:vi.fn()}})
  const audio={currentTime:0,createGain:node,createBufferSource:()=>({...node(),start,stop,playbackRate:{value:1}}),
    decodeAudioData:async()=>({duration:34})} as unknown as AudioContext
  const stage=new ScorePlayer(audio,node() as unknown as GainNode,id=>({files:[id]}),'')
  const ok={ok:true,arrayBuffer:async()=>new ArrayBuffer(4)}
  let deferred!:(v:typeof ok)=>void
  const load=vi.fn(async(id:string)=>{
    if(id==='slow')return new Promise<typeof ok>(r=>deferred=r)
    if(id==='absent')throw Error('offline')
    return ok
  })
  vi.stubGlobal('fetch',load)
  const settle=()=>new Promise(r=>setTimeout(r,0))
  stage.select('camp')
  await settle()
  expect(stage.current).toBe('camp')
  stage.select('slow')
  stage.select('slow')
  expect(stage.current).toBe('camp')
  stage.select('camp')
  deferred(ok)
  await settle()
  stage.select('absent')
  await settle()
  stage.select('absent')
  expect(load).toHaveBeenCalledTimes(3)
  expect(stop).not.toHaveBeenCalled()
  stage.select('arena')
  await settle()
  expect(start).toHaveBeenCalledTimes(2)
  expect(stop).toHaveBeenCalledOnce()
  expect(stage.current).toBe('arena')
})
