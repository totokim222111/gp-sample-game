/**
 * Downloads for the large binary assets.
 *
 * Two rules, both from the 2026-12 review of slow connections:
 * - A download is abandoned only when it stalls (no bytes for `stall` ms), never because the whole
 *   file took long. A fixed 30-60 s limit turned every 3-4 Mbps visitor into a silent greybox run.
 * - The production build writes a gzip copy next to each big model (scripts/compress-assets.mjs).
 *   The host does not compress model files itself, so we fetch the copy and inflate it here.
 */
export interface FetchOptions {
  /** Use false for assets the production packer intentionally omits. */
  gzip?: boolean
  /** Abort after this long without receiving any bytes. */
  stall?: number
  /** Bytes received so far and, when the host reports it, the size of the transfer. */
  progress?: (loaded: number, total?: number) => void
}

const base = import.meta.env.BASE_URL + 'assets/'
const packed = import.meta.env.PROD && 'DecompressionStream' in globalThis

async function download(url: string, { stall = 20000, progress }: FetchOptions) {
  const abort = new AbortController()
  let timer = window.setTimeout(() => abort.abort(), stall)
  const alive = () => {
    clearTimeout(timer)
    timer = window.setTimeout(() => abort.abort(), stall)
  }
  try {
    const response = await fetch(url, { signal: abort.signal })
    if (!response.ok) throw Error(url + ' ' + response.status)
    alive()
    if (!response.body) return await response.arrayBuffer()
    const total = Number(response.headers.get('content-length')) || undefined
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
      size += value.length
      alive()
      progress?.(size, total)
    }
    const bytes = new Uint8Array(size)
    let at = 0
    for (const chunk of chunks) {
      bytes.set(chunk, at)
      at += chunk.length
    }
    return bytes.buffer
  } finally {
    clearTimeout(timer)
  }
}

/** Fetch `public/assets/<name>` as bytes, through its gzip copy when the build made one. */
export async function fetchAsset(name: string, options: FetchOptions = {}) {
  if (packed && options.gzip !== false) {
    try {
      const bytes = await download(base + name + '.gz', options)
      const magic = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength))
      if (magic[0] === 0x1f && magic[1] === 0x8b)
        return await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
      // Some hosts send the copy with Content-Encoding and fetch has already inflated it: that is the asset.
      // Only an HTML fallback page for a missing copy sends us on to the plain file.
      if (magic[0] !== 0x3c) return bytes
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error
    }
  }
  return download(base + name, options)
}
