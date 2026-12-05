export interface Vec {
  x: number
  z: number
}
export const vec = (x = 0, z = 0): Vec => ({ x, z })
export const distance = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.z - b.z)
export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
export const facing = (a: Vec, b: Vec) => Math.atan2(b.x - a.x, b.z - a.z)
export const offset = (p: Vec, yaw: number, length: number) =>
  vec(p.x + Math.sin(yaw) * length, p.z + Math.cos(yaw) * length)
export const angleDelta = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
export function travelLimit(from: Vec, yaw: number, radius: number) {
  const along = from.x * Math.sin(yaw) + from.z * Math.cos(yaw)
  return Math.max(
    0,
    Math.sqrt(Math.max(0, along * along + radius * radius - from.x ** 2 - from.z ** 2)) - along,
  )
}
export function constrain(p: Vec, radius = 44.5) {
  const d = Math.hypot(p.x, p.z)
  if (d > radius) {
    p.x *= radius / d
    p.z *= radius / d
  }
}
export class Random {
  constructor(public seed: number) {}
  next() {
    let t = (this.seed = (this.seed + 0x6d2b79f5) >>> 0)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
