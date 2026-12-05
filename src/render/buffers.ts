import type { BufferAttribute } from 'three'

export function uploadUsed(attribute: BufferAttribute, count: number) {
  if (count === 0) return
  attribute.clearUpdateRanges()
  attribute.addUpdateRange(0, count * attribute.itemSize)
  attribute.needsUpdate = true
}
