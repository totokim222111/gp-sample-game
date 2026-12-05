/** Metres. Decorative variants share the breakable crate slot and hit radius. */
export const courtRadius = 45
export const pillarRadius = 0.94
export const breakableRadius = 0.48
// Width, height, depth. Only standing columns block movement.
export const propDimensions = {
  crate: [1, 0.89, 0.97], barrel: [0.9, 1.05, 0.9], jar: [0.98, 1.03, 0.98],
  rock: [1.08, 0.93, 1], fragment: [1.3, 0.98, 1], pillar: [2.15, 5.24, 2.15],
  fence: [1.05, 0.9, 0.56], cart: [1.08, 0.96, 1.1],
} as const
export function crateVariant(slot: number) {
  return (['crate', 'fence', 'cart'] as const)[Math.floor(slot / 4) % 3]
}
