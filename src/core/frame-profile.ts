type Section =
  'input' | 'combat' | 'collision' | 'scene' | 'render' | 'trail' | 'particles' | 'hud' | 'physics'

export function summarize(values: number[]) {
  if (!values.length) return null
  const ordered = values.slice().sort((a, b) => a - b)
  return {
    mean: values.reduce((sum, value) => sum + value, 0) / values.length,
    p95: ordered[Math.ceil(values.length * 0.95) - 1],
  }
}

// Only enabled while a developer measurement is running.
export class FrameProfile {
  active = false
  private frame: Partial<Record<Section, number>> = {}
  private samples: Partial<Record<Section, number>>[] = []
  private gpu: number[] = []
  private pending: WebGLQuery[] = []
  private query: WebGLQuery | null = null
  private ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null
  constructor(private gl: WebGL2RenderingContext) {
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2')
  }
  start() {
    for (const query of this.pending) this.gl.deleteQuery(query)
    this.pending = []
    this.samples = []
    this.gpu = []
    this.active = true
  }
  begin() {
    this.frame = {}
  }
  measure(section: Section, start: number) {
    this.frame[section] = (this.frame[section] ?? 0) + performance.now() - start
  }
  gpuStart() {
    const { gl, ext, pending } = this
    if (!ext) return
    if (gl.getParameter(ext.GPU_DISJOINT_EXT)) {
      for (const query of pending) gl.deleteQuery(query)
      pending.length = 0
    } else {
      while (pending[0] && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
        const done = pending.shift()!
        this.gpu.push(gl.getQueryParameter(done, gl.QUERY_RESULT) / 1_000_000)
        gl.deleteQuery(done)
      }
    }
    if (this.samples.length % 4 === 0 && pending.length < 8) {
      this.query = gl.createQuery()
      if (this.query) gl.beginQuery(ext.TIME_ELAPSED_EXT, this.query)
    }
  }
  gpuEnd() {
    if (!this.query || !this.ext) return
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT)
    this.pending.push(this.query)
    this.query = null
  }
  finishFrame() {
    this.samples.push(this.frame)
    if (this.samples.length === 4096) this.active = false
  }
  finish() {
    this.active = false
    for (const query of this.pending) this.gl.deleteQuery(query)
    this.pending.length = 0
    const sections: Section[] = [
      'input',
      'combat',
      'collision',
      'scene',
      'render',
      'trail',
      'particles',
      'hud',
      'physics',
    ]
    const times = Object.fromEntries(
      sections.map((key) => [
        key,
        summarize(
          this.samples.map((frame) =>
            key === 'combat'
              ? Math.max(0, (frame.combat ?? 0) - (frame.collision ?? 0))
              : (frame[key] ?? 0),
          ),
        ),
      ]),
    )
    const cpu = summarize(
      this.samples.map((frame) =>
        Object.entries(frame).reduce((total, [key, ms]) => total + (key === 'collision' ? 0 : ms), 0),
      ),
    )
    return {
      frames: this.samples.length,
      cpu,
      times,
      gpu: summarize(this.gpu),
      gpuSamples: this.gpu.length,
    }
  }
}
