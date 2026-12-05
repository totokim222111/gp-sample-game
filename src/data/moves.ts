export type Shape = 'sector' | 'box' | 'circle' | 'ring'
export interface Move {
  wind: number
  active: number
  recovery: number
  link: number
  power: number
  shape: Shape
  reach: number
  width: number
  angle: number
  cost: number
  poise: number
  interval: number
  drain: number
  distance: number
}
function move(
  wind: number,
  active: number,
  recovery: number,
  link: number,
  power: number,
  shape: Shape,
  reach: number,
  width = 0,
  angle = 0,
  cost = 0,
  poise = 0,
  interval = 0,
  drain = 0,
  distance = 0,
): Move {
  return {
    wind,
    active,
    recovery,
    link,
    power,
    shape,
    reach,
    width,
    angle,
    cost,
    poise,
    interval,
    drain,
    distance,
  }
}
export const moves = {
  light1: move(11, 4, 20, 15, 0.47, 'sector', 3, 0, 120, 0, 0, 0, 0, 2.2),
  light2: move(12, 4, 21, 16, 0.54, 'sector', 3, 0, 140, 0, 0, 0, 0, 2.2),
  light3: move(13, 5, 24, 18, 0.61, 'box', 3.6, 2, 0, 0, 0, 0, 0, 3),
  light4: move(16, 5, 56, 21, 0.74, 'sector', 3.4, 0, 160, 0, 0, 0, 0, 3.6),
  dashSmash: move(8, 4, 22, 12, 1.9, 'box', 4, 1, 0, 10, 20, 0, 0, 2.5),
  heavy1: move(14, 4, 24, 18, 2.15, 'box', 3.6, 1, 0, 12, 20),
  heavy2: move(20, 6, 30, 26, 3, 'circle', 3.6, 0, 360, 18, 35),
  heavy3: move(18, 1, 24, 0, 1.6, 'box', 3.4, 2, 0, 8, 12, 22, 16),
  heavy4: move(16, 1, 20, 0, 0.88, 'circle', 3.3, 0, 360, 8, 8, 16, 18),
  spinFinish: move(8, 8, 24, 16, 4.05, 'circle', 4.5, 0, 360, 0, 35),
  fury: move(5, 14, 24, 19, 6.1, 'box', 9, 2.4, 0, 0, 80, 0, 0, 9),
  slam: move(18, 3, 32, 21, 10.8, 'circle', 3, 0, 360, 0, 150),
  toss: move(12, 1, 24, 13, 8.1, 'circle', 2, 0, 360, 0, 100),
}
export type Attack = keyof typeof moves
export type Action =
  Attack | 'idle' | 'walk' | 'dash' | 'roll' | 'flinch' | 'down' | 'recover' | 'lift' | 'drink'
export const isAttack = (s: Action): s is Attack => Object.hasOwn(moves, s)
export const continuous = (s: Action) => s === 'heavy3' || s === 'heavy4'
export const isSmash = (s: Attack) => s === 'dashSmash' || s === 'spinFinish' || s.startsWith('heavy')
