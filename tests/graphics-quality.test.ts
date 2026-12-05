import { afterEach, expect, it, vi } from 'vitest'
import { GraphicsQuality } from '../src/render/quality'

afterEach(() => vi.unstubAllGlobals())

it('지속적인 프레임 저하만 한 단계씩 낮추고 저장한 수동 품질을 보존한다', () => {
  const storage = new Map<string,string>()
  vi.stubGlobal('localStorage',{
    getItem:(key:string) => storage.get(key) ?? null,
    setItem:(key:string,value:string) => storage.set(key,value),
  })
  const visibility = {hidden:false}
  vi.stubGlobal('document',visibility)
  const q = new GraphicsQuality()
  const frames = (n:number) => { for(let i=0;i<n;i++) q.sample(1/30,true) }
  q.set('high',true)
  frames(90)
  expect(q.effective).toBe('high')
  visibility.hidden = true
  frames(300)
  visibility.hidden = false
  frames(150)
  expect(q.effective).toBe('medium')
  frames(150)
  expect(q.effective).toBe('low')
  expect(new GraphicsQuality().selected).toBe('high')
  q.set('medium',false)
  frames(350)
  expect(q.effective).toBe('medium')
  const restored = new GraphicsQuality()
  expect([restored.effective,restored.auto]).toEqual(['medium',false])
})
