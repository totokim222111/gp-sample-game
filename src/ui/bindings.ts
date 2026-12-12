import type { Button } from '../core/input'

export const defaultBindings = {
  forward: 'KeyW',
  back: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  light: 'Mouse0',
  heavy: 'Mouse2',
  roll: 'ControlLeft',
  rollAlt: 'Space',
  use: 'KeyE',
  p1: 'Digit1',
  p2: 'Digit2',
  p3: 'Digit3',
  p4: 'Digit4',
  awaken: 'KeyR',
  pause: 'Escape',
  mute: 'KeyM',
  view: 'KeyV',
  focus: 'KeyQ',
}
export type Binding = keyof typeof defaultBindings
export type Bindings = typeof defaultBindings
export const bindingKeys = Object.keys(defaultBindings) as Binding[]
export const actionLabels: Record<Binding, string> = {
  forward: '앞으로',
  back: '뒤로',
  left: '왼쪽으로',
  right: '오른쪽으로',
  light: '평타',
  heavy: '스매시 · 퓨리',
  roll: '구르기',
  rollAlt: '구르기 보조',
  use: '기물 들기 · 놓기',
  p1: '체력 물약',
  p2: '지속 체력 물약',
  p3: '스태미나 물약',
  p4: '지속 스태미나 물약',
  awaken: '흑염 각성',
  pause: '일시정지',
  mute: '음소거',
  view: '시점 거리',
  focus: '중간보스 · 보스 조준 / 해제',
}
const buttonKeys = new Set<Binding>([
  'light',
  'heavy',
  'roll',
  'rollAlt',
  'awaken',
  'use',
  'p1',
  'p2',
  'p3',
  'p4',
])
export const inputButton = (action: Binding | undefined): Button | undefined =>
  action && buttonKeys.has(action) ? (action === 'rollAlt' ? 'roll' : (action as Button)) : undefined
const names: Record<string, string> = {
  Mouse0: '좌클릭',
  Mouse1: '가운데 클릭',
  Mouse2: '우클릭',
  Space: 'Space',
  Escape: 'Esc',
  ShiftLeft: '왼쪽 Shift',
  ShiftRight: '오른쪽 Shift',
  ControlLeft: '왼쪽 Ctrl',
  ControlRight: '오른쪽 Ctrl',
  AltLeft: '왼쪽 Alt',
  AltRight: '오른쪽 Alt',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
}
export const keyLabel = (code: string) => names[code] ?? code.replace(/^(Key|Digit)/, '')
const storageKey = 'courtyard.keys.v1'
export const validCode = (code: unknown): code is string =>
  typeof code === 'string' && /^[A-Za-z][A-Za-z0-9]{0,30}$/.test(code) && code !== 'Unidentified'
export function loadBindings(): Bindings {
  try {
    const values = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as Bindings | null
    // Saves from before an action existed get its default key, or the first free letter.
    for (const action of ['awaken', 'view', 'focus'] as const) {
      if (!values || Object.hasOwn(values, action)) continue
      const used = new Set(Object.values(values))
      values[action] =
        [defaultBindings[action], ...Array.from({ length: 26 }, (_, i) => 'Key' + String.fromCharCode(65 + i))].find(
          (key) => !used.has(key),
        ) ?? defaultBindings[action]
    }
    if (
      values &&
      bindingKeys.every((key) => validCode(values[key])) &&
      new Set(bindingKeys.map((key) => values[key])).size === bindingKeys.length
    )
      return Object.fromEntries(bindingKeys.map((key) => [key, values[key]])) as Bindings
  } catch {}
  return { ...defaultBindings }
}
export function saveBindings(bindings: Bindings) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(bindings))
  } catch {}
}
export const stickyKeysNote = '윈도우 고정 키 바로 가기 끄기 · 설정 → 접근성 → 키보드 → 고정 키'
export const shortcutWarning =
  '이 브라우저에서는 Ctrl+W가 탭을 닫을 수 있습니다. 구르기를 Space로 쓰거나 크롬·엣지 전체 화면을 권합니다.'
