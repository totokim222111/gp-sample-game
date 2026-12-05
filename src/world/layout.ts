import { offset, vec } from '../core/math'
export const pillars = Array.from({ length: 10 }, (_, i) =>
  offset(vec(), (i * Math.PI) / 5 + 0.17, i % 2 ? 23 : 14),
)
