// Empaqueta las funciones de Vercel: api-src/**/*.ts -> api/**/*.js (esbuild).
// Vercel no resuelve bien los imports con extensión .ts de server/ y src/, así que se
// sirve un solo archivo ESM por función. Los paquetes de node_modules quedan externos.
// Los .js generados se versionan (Vercel detecta las funciones antes del build).
import { build } from 'esbuild'
import { readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const origen = 'api-src'

function archivos(dir) {
  return readdirSync(dir).flatMap((nombre) => {
    const ruta = join(dir, nombre)
    return statSync(ruta).isDirectory() ? archivos(ruta) : ruta.endsWith('.ts') ? [ruta] : []
  })
}

const entradas = archivos(origen)
await build({
  entryPoints: entradas,
  outdir: 'api',
  outbase: origen,
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  packages: 'external',
  outExtension: { '.js': '.js' },
  banner: { js: '// Generado por scripts/empaquetar-api.mjs desde api-src/. No editar.' },
  logLevel: 'warning',
})
console.log(`API empaquetada: ${entradas.map((e) => relative(origen, e)).join(', ')}`)
