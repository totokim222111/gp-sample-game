/** Follow-camera distance presets. Only the view changes; the simulation never reads this. */
export const cameraViews = ['near', 'mid', 'far'] as const
export type CameraView = typeof cameraViews[number]
export const viewLabels: Record<CameraView, string> = { near: '가까이', mid: '중간', far: '멀리' }
/** Metres from the focus point. `far` is the original camera. */
export const viewDistance: Record<CameraView, number> = { near: 3.05, mid: 3.82, far: 6.7 }
const key = 'ccta.view'

export function loadView(mobile: boolean): CameraView {
  try {
    const saved = localStorage.getItem(key)
    if (cameraViews.includes(saved as CameraView)) return saved as CameraView
  } catch {}
  // Phones show the hero small; start close so the model reads at a glance.
  return mobile ? 'near' : 'mid'
}

export function saveView(view: CameraView) {
  try { localStorage.setItem(key, view) } catch {}
}

export const nextView = (view: CameraView) => cameraViews[(cameraViews.indexOf(view) + 1) % cameraViews.length]
