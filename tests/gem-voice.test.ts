import {expect, it, vi} from 'vitest'
import { readFileSync,statSync } from 'node:fs'
import type { Sound } from '../src/audio/sound'
import { AudioDirector } from '../src/audio/director'
import { Game } from '../src/core/game'
import {createProfile,snapshotBuild} from '../src/progression/profile'

const groups=['select','entrance','gunner','drive','guard','counter','light','strike','sunder',
  'rise','victory','hurt','fallen','recovery']

it('젬 전용 녹음과 대사가 모두 있고 클리핑이 없다',()=>{
  const {cues}=JSON.parse(readFileSync('public/assets/audio/manifest.json','utf8'))
  const names=new Set<string>()
  for(const id of groups){
    const cue=cues['gem-'+id]
    expect(cue.category).toBe('hero')
    expect(cue.files.length).toBeGreaterThan(0)
    for(const [i,f] of cue.files.entries()){
      expect(f).toMatch(/^voice\/gem-.*\.mp3$/)
      expect(statSync('public/assets/audio/'+f).size).toBeGreaterThan(1000)
      expect(cue.text[i]).toBeTruthy()
      expect(cue.text[i]).not.toMatch(/퓨리|창끝|스태미나/)
      expect(cue.truePeak[i]).toBeLessThan(-1)
      expect(cue.duration[i]).toBeLessThan(3.1)
      expect(names.has(f)).toBe(false)
      names.add(f)
    }
  }
  expect(names.size).toBeGreaterThanOrEqual(24)
})
it('대검 전용 음성을 우선 재생하고 연속된 공격이 중복 대사를 만들지 않는다',async()=>{
  let time=5000
  const clock=vi.spyOn(performance,'now').mockImplementation(()=>time)
  try{
    const played:string[]=[]
    const sound={cue:(id:string)=>{played.push(id);return true},duck:vi.fn(),preload:vi.fn(),
      prepareVoice:async()=>true,changeSpeaker:vi.fn(),music:vi.fn(),has:()=>true} as unknown as Sound
    const g=new Game(18,snapshotBuild(createProfile('gem')))
    const d=new AudioDirector(sound)
    g.start()
    d.frame(g)
    await Promise.resolve()
    const act=(name:string)=>d.event({kind:'sound',name},g)
    for(const name of ['parry','sunder','drive','hurt','swing','blood','awaken','guard']){
      const count=played.length
      time+=3700
      act(name)
      act(name)
      expect(played.length-count).toBe(1)
    }
    act('furyWind')
    act('roll')
    expect(played.filter(n=>n.startsWith('hero-'))).toEqual([])
    expect(played).toEqual(expect.arrayContaining(['gem-entrance','gem-counter','gem-sunder','gem-drive',
      'gem-hurt','gem-light','gem-rise','gem-guard']))
  }finally{clock.mockRestore()}
})
