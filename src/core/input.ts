import { vec, type Vec } from './math'
export type Button = 'light' | 'heavy' | 'roll' | 'awaken' | 'use' | 'p1' | 'p2' | 'p3' | 'p4'
export interface Input {
  move: Vec
  pressed: Button[]
  held: boolean
  dash?: boolean
}
export const neutral = (): Input => ({ move: vec(), pressed: [], held: false })
export class Buffer {
  private keys = new Map<Button, number>()
  press(key: Button, tick: number, life: number) {
    this.keys.set(key, tick + life)
  }
  take(key: Button, tick: number) {
    const until = this.keys.get(key) ?? -1
    this.keys.delete(key)
    return tick < until
  }
  clear() {
    this.keys.clear()
  }
}
