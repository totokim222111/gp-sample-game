// 빌드 뒤에 큰 모델 파일의 gzip 사본을 dist/assets에 만든다.
// 호스트(Cloudflare Pages)는 .glb·.f16을 압축하지 않고 보내므로, 게임이 사본을 받아 직접 푼다(src/render/asset-fetch.ts).
// 원본도 그대로 남긴다: 압축 해제를 지원하지 않는 브라우저와 개발 서버가 쓴다.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

const dir = 'dist/assets'
// 기본 화면이 받는 파일만. classic·시험용 파일과 이미 압축된 파괴 조각은 뺀다.
const skip = /-classic\.glb$|^minis\.glb$|^army-trellis\.glb$/
let before = 0, after = 0
for (const name of readdirSync(dir)) {
  if (!/\.(glb|f16)$/.test(name) || skip.test(name)) continue
  const source = readFileSync(`${dir}/${name}`)
  const packed = gzipSync(source, { level: 9 })
  // 의상 교체 파일은 gzip 사본을 제공한다. 그 밖의 파일은 8% 이상 줄었을 때 사용한다.
  if (name !== 'hero-light.glb' && packed.length > source.length * 0.92) continue
  writeFileSync(`${dir}/${name}.gz`, packed)
  before += source.length
  after += packed.length
  console.log(`${name.padEnd(22)} ${(source.length / 1048576).toFixed(2)} → ${(packed.length / 1048576).toFixed(2)} MB`)
}
console.log(`합계 ${(before / 1048576).toFixed(1)} → ${(after / 1048576).toFixed(1)} MB`)
if (!before) { console.error('압축할 에셋을 찾지 못했습니다:', dir, statSync(dir).isDirectory()); process.exit(1) }
