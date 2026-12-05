import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import sharp from 'sharp'

const script = 'art/blender/g6_atlas.py', cache = 'art/out/g6-key'
const png = resolve('art/out/g6-atlas.png'), atlas = 'public/assets/combat-fx.webp'
const key = createHash('sha256').update(readFileSync(script)).update(readFileSync(import.meta.filename)).digest('hex')
if (!existsSync(atlas) || !existsSync(cache) || readFileSync(cache, 'utf8') !== key) {
  const temp = resolve('art/out/temp')
  mkdirSync(temp, { recursive: true })
  const blender = [process.env.BLENDER_BIN, 'C:/Program Files/Blender Foundation/Blender 4.4/blender.exe',
    'blender'].find(p => p && existsSync(p)) ?? 'blender'
  const result = spawnSync(blender, ['-b', '--factory-startup', '--python-exit-code', '1', '-P', script, '--', png], {
    stdio: 'inherit', env: { ...process.env, TMP: temp, TEMP: temp, TMPDIR: temp, PYTHONDONTWRITEBYTECODE: '1',
      BLENDER_USER_CONFIG: resolve('art/out/config'), BLENDER_USER_EXTENSIONS: resolve('art/out/extensions') },
  })
  if (result.status !== 0) throw result.error ?? Error('G6 atlas bake failed')
  await sharp(png).webp({ quality: 86, alphaQuality: 92 }).toFile(atlas)
  writeFileSync(cache, key)
}
const bytes = [atlas, 'public/assets/destruction.webp'].reduce((n, file) => n + statSync(file).size, 0)
if (bytes > 8_000_000) throw Error('Combat and destruction atlases exceed 8 MB')
console.log({ combatAtlasBytes: statSync(atlas).size, combinedEffectsAtlasBytes: bytes })
