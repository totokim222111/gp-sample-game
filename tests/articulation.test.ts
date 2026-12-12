import {it,expect} from 'vitest'
import {Articulation} from '../src/audio/articulation'

it('녹음이 끊기면 입을 닫고 발화 중에는 모음에 맞춰 형태를 바꾼다',()=>{
  const x=new Float32Array(48000)
  for(let i=0;i<48000;i++){
    if(i<4800||i>43200||Math.abs(i-24000)<4800)continue
    x[i]=Math.sin(i*.055)*.15
  }
  const track=new Articulation(x,48000,'아, 우!')
  expect(track.at(.25)?.aa).toBeGreaterThan(.1)
  expect(track.at(.25)?.ou).toBe(0)
  expect(track.at(.5)).toMatchObject({aa:0,ou:0,ee:0,oh:0,ih:0})
  expect(track.at(.75)?.ou).toBeGreaterThan(.1)
  expect(track.at(1.09)).toBeUndefined()
})
