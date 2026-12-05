import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

const temp = resolve('art/out/temp')
const result = spawnSync(process.execPath,['node_modules/@playwright/test/cli.js','test','tests/browser/destruction.spec.ts'],
  {stdio:'inherit',env:{...process.env,G2_PREVIEW:'1',TEMP:temp,TMP:temp,TMPDIR:temp}})
if (result.status !== 0) throw result.error ?? Error('G2 browser preview failed')
