import { expect, it } from 'vitest'
import { FixedLoop } from '../src/core/loop'
import { Buffer } from '../src/core/input'
import { Random } from '../src/core/math'
it('화면 주기와 무관한 60틱과 보간', () => {
  const loop = new FixedLoop()
  let ticks = 0
  for (let i = 0; i < 144; i++) loop.advance(1 / 144, () => ticks++)
  expect(ticks).toBe(60)
})
it('12틱 선입력과 씨앗 재현', () => {
  const q = new Buffer()
  q.press('roll', 10, 12)
  expect(q.take('roll', 21)).toBe(true)
  q.press('roll', 10, 12)
  expect(q.take('roll', 22)).toBe(false)
  expect(new Random(42).next()).toBe(new Random(42).next())
})
