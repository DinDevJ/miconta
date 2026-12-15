// Arnés visual: sirve dist/ con los encabezados de vercel.json, simula Appwrite
// con datos falsos y guarda capturas claro/oscuro × escritorio/móvil.
//   node tests/visual/capturas.mjs <dirSalida> [vista...]
// Con COMPLETA=1 captura la página completa en vez de solo la ventana.
// Falla (código ≠ 0) si la consola registra una violación de CSP o un error.
import { createServer } from 'node:http'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { acuses, filas, prefs, usuario } from './datos.mjs'

// Playwright viene preinstalado (NODE_PATH); ESM no lo resuelve, CommonJS sí.
const { chromium } = createRequire(import.meta.url)('playwright')

const raiz = resolve(fileURLToPath(import.meta.url), '../../..')
const dist = join(raiz, 'dist')
const [salida, ...pedidas] = process.argv.slice(2)
if (!salida) {
  console.error('Uso: node tests/visual/capturas.mjs <dirSalida> [vista...]')
  process.exit(2)
}
mkdirSync(salida, { recursive: true })

if (!existsSync(join(dist, 'index.html'))) {
  const r = spawnSync('npx', ['vite', 'build'], { cwd: raiz, stdio: 'inherit' })
  if (r.status !== 0) process.exit(r.status ?? 1)
}

const vercel = JSON.parse(readFileSync(join(raiz, 'vercel.json'), 'utf8'))
const reglaGlobal = vercel.headers?.find((h) => h.source === '/(.*)')
if (!reglaGlobal) {
  console.error('vercel.json no tiene la regla de encabezados "/(.*)"; el arnés no puede reproducir la CSP de producción.')
  process.exit(2)
}
const cabeceras = Object.fromEntries(reglaGlobal.headers.map((h) => [h.key, h.value]))
const tipos = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
}
const servidor = createServer((req, res) => {
  const ruta = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname))
  let archivo = join(dist, ruta)
  if (!archivo.startsWith(dist) || !existsSync(archivo) || statSync(archivo).isDirectory())
    archivo = join(dist, 'index.html')
  res.writeHead(200, { ...cabeceras, 'Content-Type': tipos[extname(archivo)] ?? 'application/octet-stream' })
  res.end(readFileSync(archivo))
})
await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok))
const origen = `http://127.0.0.1:${servidor.address().port}`

const vistas = ['acceso', 'inicio', 'mensual', 'anual', 'configuracion']
const elegidas = pedidas.length ? pedidas : vistas
for (const v of elegidas) if (!vistas.includes(v)) throw new Error(`Vista desconocida: ${v}`)
const temas = ['claro', 'oscuro']
const tamanos = { escritorio: { width: 1360, height: 900 }, movil: { width: 390, height: 844 } }

const hoy = new Date()
const todas = filas(hoy)
const lista = acuses(hoy)

function consulta(url, tabla) {
  // El SDK manda queries[0], queries[1]…
  const qs = [...new URL(url).searchParams]
    .filter(([k]) => /^queries\[\d*\]$/.test(k))
    .map(([, q]) => JSON.parse(q))
  let rows = tabla
  for (const q of qs) {
    if (q.attribute !== 'month') continue
    if (q.method === 'equal') rows = rows.filter((r) => q.values.includes(r.month))
    if (q.method === 'between') rows = rows.filter((r) => r.month >= q.values[0] && r.month <= q.values[1])
  }
  if (qs.some((q) => q.method === 'cursorAfter')) rows = []
  return rows
}

async function simular(page, sesion) {
  const json = (route, status, body) =>
    route.fulfill({
      status,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': origen, 'access-control-allow-credentials': 'true' },
      body: JSON.stringify(body),
    })
  await page.route('https://*.cloud.appwrite.io/**', (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const ruta = url.pathname.replace(/^\/v1/, '')
    if (req.method() === 'OPTIONS')
      return route.fulfill({
        status: 204,
        headers: {
          'access-control-allow-origin': origen,
          'access-control-allow-credentials': 'true',
          'access-control-allow-headers': req.headers()['access-control-request-headers'] ?? '*',
          'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
        },
      })
    if (ruta === '/account' && req.method() === 'GET')
      return sesion ? json(route, 200, { ...usuario, prefs }) : json(route, 401, { message: 'No hay sesión', code: 401, type: 'general_unauthorized_scope' })
    if (ruta === '/account/prefs') return json(route, 200, prefs)
    let m = ruta.match(/^\/tablesdb\/miconta\/tables\/(facturas|acuses)\/rows$/)
    if (m && req.method() === 'GET') {
      const rows = consulta(req.url(), m[1] === 'facturas' ? todas : lista)
      return json(route, 200, { total: rows.length, rows })
    }
    if (/\/(functions|storage)\//.test(ruta)) return json(route, 404, { message: 'No simulado', code: 404 })
    console.info(`[arnés] ruta sin simular: ${req.method()} ${url.pathname}`)
    return json(route, 404, { message: 'No simulado', code: 404 })
  })
}

async function abrir(page, vista) {
  await page.goto(origen + '/')
  if (vista === 'acceso') {
    await page.getByRole('button', { name: /iniciar sesi/i }).first().waitFor({ timeout: 10000 }).catch(() => {
      throw new Error('no apareció el botón "Iniciar sesión" en la pantalla de acceso')
    })
    return
  }
  await page.locator('nav.side, nav.tabbar').filter({ visible: true }).first().waitFor({ timeout: 10000 }).catch(() => {
    throw new Error('no apareció la navegación (barra lateral o barra inferior)')
  })
  const nombre = { inicio: null, mensual: 'Libro mensual', anual: 'Libro anual' }[vista]
  // En móvil la barra inferior usa nombres cortos.
  const boton = { mensual: /^(Libro mensual|Mensual)$/, anual: /^(Libro anual|Anual)$/ }[vista]
  if (vista === 'configuracion') {
    await page.getByRole('button', { name: /configuraci|ajustes/i }).first().click()
    await page.locator('.settings-page').waitFor()
  } else if (vista === 'inicio') {
    await page.getByRole('heading', { level: 1, name: 'Inicio' }).waitFor({ timeout: 5000 })
  } else if (nombre) {
    // Sin .catch: si no se puede navegar, la captura sería de otra vista.
    await page.locator('aside nav, nav').getByRole('button', { name: boton }).filter({ visible: true }).first().click({ timeout: 5000 })
    await page.getByRole('heading', { level: 1, name: nombre }).waitFor({ timeout: 5000 })
  }
}

const navegador = await chromium.launch()
let fallos = 0
try {
  for (const vista of elegidas) {
    for (const tema of temas) {
      for (const [tam, viewport] of Object.entries(tamanos)) {
        const ctx = await navegador.newContext({
          viewport,
          deviceScaleFactor: 1,
          colorScheme: tema === 'claro' ? 'light' : 'dark',
          locale: 'es-MX',
        })
        const page = await ctx.newPage()
        const problemas = []
        page.on('console', (m) => {
          if (m.type() === 'error') problemas.push(`console.error: ${m.text()}`)
          else if (/content security policy/i.test(m.text())) problemas.push(`CSP: ${m.text()}`)
          else if (m.type() === 'info' && m.text().startsWith('[arnés]')) console.log(m.text())
        })
        page.on('pageerror', (e) => problemas.push(`pageerror: ${e.message}`))
        await simular(page, vista !== 'acceso')
        try {
          await abrir(page, vista)
        } catch (e) {
          fallos++
          console.error(`FALLO ${vista}-${tema}-${tam}: no se pudo abrir la vista (${String(e.message).split('\n')[0]})`)
          await ctx.close()
          continue
        }
        await page.waitForLoadState('networkidle').catch(() => {})
        await page.waitForTimeout(400)
        // Pasa el puntero por la gráfica para revisar el tooltip con la CSP.
        if (vista === 'inicio') {
          const grafica = page.locator('.g-plot .recharts-surface').first()
          await grafica.waitFor({ timeout: 5000 }).catch(() => {})
          const caja = await grafica.boundingBox().catch(() => null)
          if (!caja) problemas.push('no apareció la gráfica de ventas y compras')
          else {
            await grafica.hover({ position: { x: caja.width * 0.92, y: caja.height * 0.6 } })
            const tip = await page.locator('.g-tip').first().waitFor({ timeout: 3000 }).then(() => true, () => false)
            if (!tip) problemas.push('la gráfica no mostró el tooltip')
            await page.mouse.move(0, 0)
            await page.evaluate(() => window.scrollTo(0, 0))
            await page.waitForTimeout(300)
          }
        }
        const archivo = join(salida, `${vista}-${tema}-${tam}.png`)
        await page.screenshot({ path: archivo, fullPage: process.env.COMPLETA === '1' })
        // Gráficas del mes: en móvil están plegadas; hay que abrirlas y esperar a Recharts.
        if (vista === 'mensual') {
          const ver = page.getByRole('button', { name: 'Ver gráficas del mes' })
          // En escritorio las gráficas ya están desplegadas y el botón no existe; en móvil es obligatorio.
          if (!(await ver.count())) {
            if (tam === 'movil') problemas.push('no existe el botón "Ver gráficas del mes"')
          } else await ver.click({ timeout: 5000 }).catch((e) => problemas.push('no se pudo abrir "Ver gráficas del mes": ' + String(e.message).split('\n')[0]))
          const seccion = page.locator('.charts').first()
          const dibujada = await seccion.locator('.recharts-surface').first().waitFor({ timeout: 5000 }).then(() => true, () => false)
          if (!dibujada) problemas.push('no se dibujaron las gráficas del mes')
          else {
            await page.waitForTimeout(500)
            await seccion.scrollIntoViewIfNeeded()
            await seccion.screenshot({ path: join(salida, `mensual-graficas-${tema}-${tam}.png`) })
          }
        }
        // 401 esperado en acceso: el navegador lo registra como error de red.
        const reales = problemas.filter((p) => !(vista === 'acceso' && /401/.test(p)))
        if (reales.length) {
          fallos++
          console.error(`FALLO ${vista}-${tema}-${tam}:\n  ${reales.join('\n  ')}`)
        } else console.log(`ok ${archivo}`)
        await ctx.close()
      }
    }
  }
} finally {
  await navegador.close()
  servidor.close()
}
process.exit(fallos ? 1 : 0)
