import { afterEach, expect, it, vi } from 'vitest'
import { tuning } from '../src/data/tuning'
import { Sound } from '../src/audio/sound'

afterEach(() => vi.unstubAllGlobals())

it('plays decoded effects through the mixer and uses the synth for missing or pending cues', async () => {
  const gain = () => ({ gain: { value: 0, setTargetAtTime: vi.fn() }, connect: vi.fn(), disconnect: vi.fn() })
  const sources: Array<ReturnType<typeof createSource>> = []
  function createSource() {
    return { buffer: undefined, playbackRate: { value: 0 }, connect: vi.fn(), disconnect: vi.fn(),
      start: vi.fn(), onended: () => {} }
  }
  const decoded = { sample: true }
  let resolveDecode!: (sample: typeof decoded) => void
  const decode = new Promise<typeof decoded>((resolve) => { resolveDecode = resolve })
  const ctx = {
    state: 'running', currentTime: 0, sampleRate: 32000, destination: {},
    createGain: gain, decodeAudioData: vi.fn(() => decode),
    createBuffer: () => ({ getChannelData: () => new Float32Array(9600) }),
    createBufferSource: () => {
      const source = createSource()
      sources.push(source)
      return source
    },
  }
  vi.stubGlobal('AudioContext', function () { return ctx })
  const fetch = vi.fn(async (url: string) => url.endsWith('.json')
    ? { ok: true, json: async () => ({ cues: { 'sfx-hit': { files: ['sfx/hit-1.mp3'], gain: 0.7 } } }) }
    : { ok: true, arrayBuffer: async () => new ArrayBuffer(1) })
  vi.stubGlobal('fetch', fetch)
  const sound = new Sound(7)
  const fallback = vi.spyOn(sound.synth, 'play').mockImplementation(() => {})
  expect(fetch).not.toHaveBeenCalled()
  sound.unlock()
  await vi.waitFor(() => expect(ctx.decodeAudioData).toHaveBeenCalledOnce())

  sound.play('hit')
  expect(fallback).toHaveBeenCalledWith('hit')
  expect(sources).toHaveLength(0)
  fallback.mockClear()
  resolveDecode(decoded)
  await new Promise((resolve) => setTimeout(resolve, 0))

  for (let i = 0; i < tuning.feel.voiceLimit + 1; i++) sound.play('hit')
  expect(fallback).not.toHaveBeenCalled()
  expect(sources).toHaveLength(tuning.feel.voiceLimit)
  expect(sources[0].buffer).toBe(decoded)
  expect(sources[0].start).toHaveBeenCalledOnce()
  expect(sources[0].connect.mock.calls[0][0].connect).toHaveBeenCalledWith(sound.synth.output)
  expect(sources[0].playbackRate.value).toBeGreaterThanOrEqual(1 - tuning.feel.pitchSpread / 2)
  expect(sources[0].playbackRate.value).toBeLessThanOrEqual(1 + tuning.feel.pitchSpread / 2)
  sources[0].onended()
  sound.play('hit')
  expect(sources).toHaveLength(tuning.feel.voiceLimit + 1)
  sound.play('roll')
  expect(fallback).toHaveBeenCalledExactlyOnceWith('roll')
})
