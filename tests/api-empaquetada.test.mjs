import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { RAIZ, archivos, empaquetar } from '../scripts/empaquetar-api.mjs'

const AVISO = 'Los archivos de api/ no coinciden con api-src/, server/ y src/: corre npm run build y sube api/.'

// Vercel sirve los .js versionados: si alguien cambia server/ o src/ y no
// vuelve a empaquetar, Telegram, el cron y el MCP correrían la lógica vieja.
test('api/**/*.js está al día con el código (se reconstruye con esbuild y se compara)', async () => {
  const salida = await mkdtemp(join(tmpdir(), 'miconta-api-'))
  try {
    await empaquetar(salida)
    const api = join(RAIZ, 'api')
    const nuevos = archivos(salida, '.js').map((f) => relative(salida, f)).sort()
    const versionados = archivos(api, '.js').map((f) => relative(api, f)).sort()
    assert.deepEqual(versionados, nuevos, AVISO)
    for (const f of nuevos) {
      const esperado = await readFile(join(salida, f), 'utf8')
      const actual = await readFile(join(api, f), 'utf8')
      assert.ok(actual === esperado, `${AVISO} (${f} cambió)`)
    }
  } finally {
    await rm(salida, { recursive: true, force: true })
  }
})
