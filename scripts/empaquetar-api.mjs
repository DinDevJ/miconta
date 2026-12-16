// Empaqueta las funciones de Vercel: api-src/**/*.ts -> api/**/*.js (esbuild).
// Vercel no resuelve bien los imports con extensión .ts de server/ y src/, así que se
// sirve un solo archivo ESM por función. Los paquetes de node_modules quedan externos.
// Los .js generados se versionan (Vercel detecta las funciones antes del build);
// tests/api-empaquetada.test.mjs falla si no coinciden con api-src/.
import { build } from 'esbuild'
import { readdirSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const origen = join(RAIZ, 'api-src')

export function archivos(dir, extension) {
  return readdirSync(dir).flatMap((nombre) => {
    const ruta = join(dir, nombre)
    return statSync(ruta).isDirectory() ? archivos(ruta, extension) : ruta.endsWith(extension) ? [ruta] : []
  })
}

// Empaqueta en `salida` (por defecto api/) y devuelve las entradas relativas a api-src/.
export async function empaquetar(salida = join(RAIZ, 'api')) {
  const entradas = archivos(origen, '.ts')
  await build({
    entryPoints: entradas,
    outdir: salida,
    outbase: origen,
    absWorkingDir: RAIZ,
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
    packages: 'external',
    outExtension: { '.js': '.js' },
    banner: { js: '// Generado por scripts/empaquetar-api.mjs desde api-src/. No editar.' },
    logLevel: 'warning',
  })
  return entradas.map((e) => relative(origen, e))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const entradas = await empaquetar()
  console.log(`API empaquetada: ${entradas.join(', ')}`)
}
