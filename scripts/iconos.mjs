// Genera una sola vez los íconos PNG de la app desde public/favicon.svg (los PNG se versionan):
//   NODE_PATH=/usr/local/lib/node_modules_global PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node scripts/iconos.mjs
// - icon-192.png e icon-512.png: el favicon a ese tamaño, con fondo transparente.
// - icon-maskable-512.png y apple-touch-icon.png (180): cuadro completo #2952e3 sin
//   esquinas redondeadas, con el trazo escalado al 78% alrededor del centro.
import { mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

// Playwright viene preinstalado (NODE_PATH); ESM no lo resuelve, CommonJS sí.
const { chromium } = createRequire(import.meta.url)('playwright')

const raiz = resolve(fileURLToPath(import.meta.url), '../..')
const iconos = join(raiz, 'public/icons')
const favicon = readFileSync(join(raiz, 'public/favicon.svg'), 'utf8')

const trazos = [...favicon.matchAll(/<path [^>]*\/>/g)].map((m) => m[0]).join('')
if (!trazos) throw new Error('public/favicon.svg no tiene trazos <path>')
const conFondo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#2952e3"/><g transform="translate(32 32) scale(0.78) translate(-32 -32)">${trazos}</g></svg>`

const salidas = [
  { archivo: 'icon-192.png', lado: 192, svg: favicon },
  { archivo: 'icon-512.png', lado: 512, svg: favicon },
  { archivo: 'icon-maskable-512.png', lado: 512, svg: conFondo },
  { archivo: 'apple-touch-icon.png', lado: 180, svg: conFondo },
]

mkdirSync(iconos, { recursive: true })
const navegador = await chromium.launch()
try {
  for (const { archivo, lado, svg } of salidas) {
    const pagina = await navegador.newPage({ viewport: { width: lado, height: lado }, deviceScaleFactor: 1 })
    const ajustado = svg.replace(/<svg [^>]*?(?=>)/, (s) => `${s.replace(/ (width|height)="[^"]*"/g, '')} width="${lado}" height="${lado}"`)
    await pagina.setContent(`<!doctype html><style>html,body{margin:0;background:transparent}svg{display:block}</style>${ajustado}`)
    await pagina.screenshot({ path: join(iconos, archivo), omitBackground: true, clip: { x: 0, y: 0, width: lado, height: lado } })
    await pagina.close()
    console.log(`public/icons/${archivo} (${lado}×${lado})`)
  }
} finally {
  await navegador.close()
}
