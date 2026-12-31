// Arnés visual: sirve dist/ con los encabezados de vercel.json, simula Appwrite
// con datos falsos y guarda capturas claro/oscuro × escritorio/móvil.
//   node tests/visual/capturas.mjs <dirSalida> [vista...]   (también separadas por comas)
//   node tests/visual/capturas.mjs --cifras      imprime en JSON las cifras fiscales visibles
//   node tests/visual/capturas.mjs --comprobar   corre --cifras con y sin SIN_EXTRANJERO=1
//                                                y falla si las cifras fiscales no son idénticas
// Con COMPLETA=1 captura la página completa en vez de solo la ventana
// (Finanzas y Configuración van siempre completas).
// Con inicio, finanzas o configuración también captura `fallas-<vista>-<tamaño>.png`
// con la lectura de avisos fallando: ninguna cifra de tarjetas y el error a la vista.
// Con SIN_EXTRANJERO=1 los datos no traen gastos del extranjero.
// Finanzas también guarda `finanzas-calendario-<tema>-<tamaño>-{hover,fijado}.png`:
// el tooltip sobre el día de más gasto y un día fijado con su lista, y
// `finanzas-tendencia-<tema>-<tamaño>{,-hover}.png`: «¿Vas para arriba?» y el
// tooltip de una barra, y `finanzas-deuda-abierta-<tema>-<tamaño>.png`:
// «Tarjetas: por pagar y deuda» con el acordeón de las tarjetas abierto.
// También `finanzas-prestamos-<tema>-<tamaño>.png` («Te deben») y
// `finanzas-prestamos-tabla-*` (la tabla del préstamo con el pago 2 marcado).
// `pendiente` abre el enlace de la notificación (`/?pendiente=<id>`) sin sesión,
// inicia sesión y comprueba que el formulario de ese aviso de cajita tiene el foco;
// `pendiente-registrado` abre el de un aviso ya respondido.
// Inicio también guarda `inicio-al-corriente-<tema>-<tamaño>.png`: el mes del
// pago al SAT con su acuse pagado da la tarjeta compacta «Estás al corriente»,
// e `inicio-gasto-{otro,anotado}-<tema>-<tamaño>.png`: «Agregar gasto» junto al
// saludo, el diálogo tras «Guardar y anotar otro» y el aviso tras anotar dos.
// Finanzas guarda igual `finanzas-titulo-*` y `finanzas-gasto-titulo-{otro,anotado}-*`
// con el «Agregar gasto» del título.
// Gasto a meses: `finanzas-{gasto-meses,debo-intereses,msi-intereses,gasto-meses-editar}-*`,
// `finanzas-fue-a-meses-*` y, en Inicio,
// `inicio-gasto-meses-reintentar-*` (PATCH de las prefs fallando y su reintento).
// `movimientos` (solo móvil, 390 px, táctil): desliza con el dedo un aviso
// ignorado en Movimientos, captura la fila abierta con «Eliminar», revisa que
// un gasto no se desliza y elimina el aviso (también con el borrado fallando).
// `metas`: la vista Metas (barra lateral en escritorio; «Ver todas» de Inicio
// en el celular) en `metas-<tema>-<tamaño>.png`, con el +1, el filtro Negocio y
// el diálogo con teclado (`metas-dialogo-*`); Inicio guarda `inicio-metas-*`.
// Falla (código ≠ 0) si la consola registra una violación de CSP o un error.
import { createServer } from 'node:http'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { acuses, avisos, filas, metas, preferencias, prestamos, usuario } from './datos.mjs'
import { SEMANAS_PASADAS, semanasFuturas } from '../../src/calendario.ts'
import { dueMonth } from '../../src/inicio.ts'
import { antesDelPrimerCorte, AYUDA_ANTES_DEL_PRIMER_CORTE, limiteDelGasto } from '../../src/gastoManual.ts'
import { categoriaDe } from '../../src/movimientos.ts'

// Playwright viene preinstalado (NODE_PATH); ESM no lo resuelve, CommonJS sí.
const { chromium } = createRequire(import.meta.url)('playwright')

const script = fileURLToPath(import.meta.url)
const raiz = resolve(script, '../../..')
const dist = join(raiz, 'dist')
const [salida, ...pedidas] = process.argv.slice(2)
if (!salida) {
  console.error('Uso: node tests/visual/capturas.mjs <dirSalida> [vista...] | --cifras | --comprobar')
  process.exit(2)
}

// Las cifras fiscales deben ser idénticas con y sin gastos del extranjero:
// un gasto extranjero es dinero real, pero nunca entra en la base fiscal.
if (salida === '--comprobar') {
  const correr = (sin) => {
    const r = spawnSync(process.execPath, [script, '--cifras'], {
      cwd: raiz,
      env: { ...process.env, SIN_EXTRANJERO: sin ? '1' : '' },
      stdio: ['ignore', 'pipe', 'inherit'],
      encoding: 'utf8',
    })
    if (r.status !== 0) {
      console.error(`FALLO: --cifras ${sin ? 'sin' : 'con'} gastos del extranjero terminó con código ${r.status}`)
      process.exit(1)
    }
    return JSON.parse(r.stdout)
  }
  const con = correr(false)
  const sin = correr(true)
  const diferencias = []
  const comparar = (a, b, ruta) => {
    if (a && b && typeof a === 'object' && typeof b === 'object') {
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) comparar(a[k], b[k], `${ruta}.${k}`)
    } else if (JSON.stringify(a) !== JSON.stringify(b))
      diferencias.push(`${ruta}: con ${JSON.stringify(a)} / sin ${JSON.stringify(b)}`)
  }
  comparar(con.cifras, sin.cifras, 'cifras')
  // Si los datos no trajeran extranjeros, la comparación no probaría nada.
  if (!con.extranjero.length) diferencias.push('los datos con extranjeros no muestran "Gastos del extranjero" en ningún mes')
  if (sin.extranjero.length) diferencias.push('con SIN_EXTRANJERO=1 todavía aparecen gastos del extranjero: ' + sin.extranjero.join(' | '))
  if (diferencias.length) {
    console.error('FALLO: las cifras fiscales cambian con los gastos del extranjero:\n  ' + diferencias.join('\n  '))
    process.exit(1)
  }
  const cuenta = (v) => (v && typeof v === 'object' ? Object.values(v).reduce((n, x) => n + cuenta(x), 0) : 1)
  console.log(`ok: ${cuenta(con.cifras)} cifras fiscales idénticas con y sin gastos del extranjero (${con.extranjero.join(' | ')})`)
  process.exit(0)
}
const modoCifras = salida === '--cifras'
// En --cifras la salida estándar es solo el JSON; los avisos van a stderr.
const informar = modoCifras ? console.error : console.log
if (!modoCifras) mkdirSync(salida, { recursive: true })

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
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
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

const vistas = ['acceso', 'inicio', 'mensual', 'anual', 'finanzas', 'metas', 'configuracion', 'pendiente', 'pendiente-registrado', 'movimientos']
const elegidas = modoCifras ? [] : pedidas.length ? pedidas.flatMap((p) => p.split(',').filter(Boolean)) : vistas
for (const v of elegidas) if (!vistas.includes(v)) throw new Error(`Vista desconocida: ${v}`)
const temas = ['claro', 'oscuro']
const tamanos = { escritorio: { width: 1360, height: 900 }, movil: { width: 390, height: 844 } }

const hoy = new Date()
const todas = filas(hoy)
const lista = acuses(hoy)
// El mes cuyo pago al SAT muestra Inicio y su acuse pagado (fecha y folio),
// para la tarjeta compacta «Estás al corriente con el SAT».
const hoyTexto = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`
const mesSat = dueMonth(hoyTexto)
const conMesSatPagado = [
  ...lista.filter((r) => r.month !== mesSat),
  { ...lista[0], $id: 'acuse-demo-al-corriente', month: mesSat, dueDate: '', paidOn: hoyTexto.slice(0, 8) + '01' },
]
// Veces que la app guardó preferencias (PATCH /account/prefs); cada página
// guarda su propia copia en `simular`, así que guardar funciona y no se cuela a otra captura.
let guardados = 0

// Los avisos de cajita de datos.mjs: el pendiente (sin respuesta) y uno respondido.
const deCajita = avisos(hoy)
  .map((r) => ({ id: r.$id, p: JSON.parse(r.payload) }))
  .filter(({ p }) => /cajita/i.test(p.titulo))
const idPendiente = deCajita.find(({ p }) => !p.cajita)?.id
const idRespondido = deCajita.find(({ p }) => p.cajita)?.id
if (!idPendiente || !idRespondido) throw new Error('datos.mjs no trae un aviso de cajita pendiente y uno respondido')

// `porCursor`: pagina como Appwrite (orden por $id y cursorAfter), como piden
// los avisos; sin él, una consulta con cursorAfter da la página vacía.
function consulta(url, tabla, porCursor = false) {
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
  if (!porCursor) {
    if (qs.some((q) => q.method === 'cursorAfter')) rows = []
    return rows
  }
  if (qs.some((q) => q.method === 'orderAsc' && q.attribute === '$id')) rows = [...rows].sort((a, b) => (a.$id < b.$id ? -1 : a.$id > b.$id ? 1 : 0))
  const tras = qs.find((q) => q.method === 'cursorAfter')?.values[0]
  return tras === undefined ? rows : rows.filter((r) => r.$id > tras)
}

const FALLA_AVISOS = 'Falla simulada de avisos.'
const FALLA_BORRADO = 'Falla simulada al eliminar el aviso.'
const FALLA_PREFS = 'Falla simulada al guardar las preferencias.'

// `fallarAvisos`: la lista de avisos (GET .../movimientos/rows) responde 500.
// `mesSatPagado`: el mes del pago al SAT de Inicio trae su acuse pagado.
async function simular(page, sesion, { fallarAvisos = false, mesSatPagado = false } = {}) {
  const deAcuses = mesSatPagado ? conMesSatPagado : lista
  let prefs = structuredClone(preferencias(hoy))
  // Avisos del celular en memoria por página: GET con consultas, POST y PATCH.
  const movs = structuredClone(avisos(hoy))
  // Metas (tabla `metas`) en memoria por página: GET, POST, PATCH y DELETE.
  const filasMetas = structuredClone(metas(hoy))
  // Préstamos (tabla `prestamos`) en memoria por página, igual que las metas.
  const filasPrestamos = structuredClone(prestamos(hoy))
  // `prefs()` deja ver lo último que guardó la página.
  // `quitarCajitas()` borra las cajitas de Nu (apartados de Cuenta Demo) de lo guardado.
  const estado = {
    // POST .../movimientos/rows (gastos anotados a mano) y el último cuerpo enviado.
    postsMovimientos: 0,
    ultimoPost: null,
    // GET .../movimientos/rows (listas): sube cuando una vista recarga sus avisos.
    getsMovimientos: 0,
    patchesMovimientos: 0,
    deletesMovimientos: 0,
    // Con true, DELETE .../movimientos/rows/<id> responde 500.
    fallarBorrado: false,
    // POST y PATCH de .../metas/rows, y las metas guardadas ahora.
    postsMetas: 0,
    patchesMetas: 0,
    metas: () => filasMetas,
    // PATCH de .../prestamos/rows (con su cuerpo), y los préstamos guardados ahora.
    patchesPrestamos: [],
    prestamos: () => filasPrestamos,
    // Milisegundos de espera de GET y PATCH /account/prefs (red lenta).
    latenciaPrefs: 0,
    // Con true, PATCH /account/prefs responde 500 y no guarda.
    fallarPrefs: false,
    // El orden de las tarjetas en cada PATCH /account/prefs, en orden de llegada.
    ordenesTarjetas: [],
    // PATCH /account/prefs que sí guardaron.
    patchesPrefs: 0,
    prefs: () => prefs,
    // Otra sesión cambia lo guardado (esta página no se entera hasta releer).
    cambiarPrefs: (cambio) => {
      prefs = cambio(structuredClone(prefs))
    },
    quitarCajitas: () => {
      prefs = { ...prefs, finanzas: { ...prefs.finanzas, cuentas: prefs.finanzas.cuentas.filter((c) => !(c.tipo === 'apartado' && c.madre === 'cuenta-demo')) } }
    },
  }
  const json = (route, status, body) =>
    route.fulfill({
      status,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': origen, 'access-control-allow-credentials': 'true' },
      body: JSON.stringify(body),
    })
  await page.route('https://*.cloud.appwrite.io/**', async (route) => {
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
    if (ruta.startsWith('/account/prefs') && estado.latenciaPrefs) await new Promise((r) => setTimeout(r, estado.latenciaPrefs))
    if (ruta === '/account/prefs' && req.method() === 'GET') return json(route, 200, prefs)
    // Iniciar sesión con cualquier correo y contraseña falsos.
    if (ruta === '/account/sessions/email' && req.method() === 'POST') {
      sesion = true
      return json(route, 201, { $id: 'sesion-demo', userId: usuario.$id })
    }
    if (ruta === '/account/prefs' && req.method() === 'PATCH' && estado.fallarPrefs)
      return json(route, 500, { message: FALLA_PREFS, code: 500, type: 'general_unknown' })
    if (ruta === '/account/prefs' && req.method() === 'PATCH') {
      prefs = structuredClone(req.postDataJSON().prefs)
      guardados++
      estado.patchesPrefs++
      estado.ordenesTarjetas.push((prefs.finanzas?.cuentas ?? []).filter((c) => c.tipo === 'tarjeta').map((c) => c.nombre))
      return json(route, 200, { ...usuario, prefs })
    }
    let m = ruta.match(/^\/tablesdb\/miconta\/tables\/(facturas|acuses)\/rows$/)
    if (m && req.method() === 'GET') {
      const rows = consulta(req.url(), m[1] === 'facturas' ? todas : deAcuses)
      return json(route, 200, { total: rows.length, rows })
    }
    m = ruta.match(/^\/tablesdb\/miconta\/tables\/movimientos\/rows(?:\/([^/]+))?$/)
    if (m) {
      const metodo = req.method()
      const ahora = new Date().toISOString()
      if (metodo === 'GET' && !m[1] && fallarAvisos) return json(route, 500, { message: FALLA_AVISOS, code: 500, type: 'general_unknown' })
      if (metodo === 'GET' && !m[1]) {
        estado.getsMovimientos++
        const qs = [...url.searchParams].filter(([k]) => /^queries\[\d*\]$/.test(k)).map(([, q]) => JSON.parse(q))
        // Páginas de 100 por $id: una fila recién creada (al final de `movs`)
        // también se lista aunque el rango traiga más de 100.
        let rows = consulta(req.url(), movs, true)
        const limite = qs.find((q) => q.method === 'limit')?.values[0]
        const desde = qs.find((q) => q.method === 'offset')?.values[0] ?? 0
        rows = rows.slice(desde, limite === undefined ? undefined : desde + limite)
        return json(route, 200, { total: rows.length, rows })
      }
      const fila = m[1] && movs.find((r) => r.$id === m[1])
      if (metodo === 'GET' && m[1]) return fila ? json(route, 200, fila) : json(route, 404, { message: 'No existe', code: 404 })
      if (metodo === 'POST' && !m[1]) {
        const cuerpo = req.postDataJSON()
        // Como Appwrite: la fila guarda los permisos que mandó el navegador.
        const nueva = { $id: cuerpo.rowId, $permissions: cuerpo.permissions ?? [], $createdAt: ahora, $updatedAt: ahora, ...cuerpo.data }
        movs.push(nueva)
        estado.postsMovimientos++
        estado.ultimoPost = cuerpo
        return json(route, 201, nueva)
      }
      if (metodo === 'PATCH' && fila) {
        Object.assign(fila, req.postDataJSON().data, { $updatedAt: ahora })
        estado.patchesMovimientos++
        return json(route, 200, fila)
      }
      if (metodo === 'DELETE' && fila) {
        if (estado.fallarBorrado) return json(route, 500, { message: FALLA_BORRADO, code: 500, type: 'general_unknown' })
        movs.splice(movs.indexOf(fila), 1)
        estado.deletesMovimientos++
        return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': origen, 'access-control-allow-credentials': 'true' } })
      }
    }
    m = ruta.match(/^\/tablesdb\/miconta\/tables\/metas\/rows(?:\/([^/]+))?$/)
    if (m) {
      const metodo = req.method()
      const ahora = new Date().toISOString()
      if (metodo === 'GET' && !m[1]) {
        const qs = [...url.searchParams].filter(([k]) => /^queries\[\d*\]$/.test(k)).map(([, q]) => JSON.parse(q))
        let rows = consulta(req.url(), filasMetas, true)
        const limite = qs.find((q) => q.method === 'limit')?.values[0]
        if (limite !== undefined) rows = rows.slice(0, limite)
        return json(route, 200, { total: rows.length, rows })
      }
      const fila = m[1] && filasMetas.find((r) => r.$id === m[1])
      if (metodo === 'GET' && m[1]) return fila ? json(route, 200, fila) : json(route, 404, { message: 'No existe', code: 404 })
      if (metodo === 'POST' && !m[1]) {
        const cuerpo = req.postDataJSON()
        if (filasMetas.some((r) => r.$id === cuerpo.rowId)) return json(route, 409, { message: 'Ya existe', code: 409 })
        const nueva = { $id: cuerpo.rowId, $permissions: cuerpo.permissions ?? [], $createdAt: ahora, $updatedAt: ahora, ...cuerpo.data }
        filasMetas.push(nueva)
        estado.postsMetas++
        return json(route, 201, nueva)
      }
      if (metodo === 'PATCH' && fila) {
        Object.assign(fila, req.postDataJSON().data, { $updatedAt: ahora })
        estado.patchesMetas++
        return json(route, 200, fila)
      }
      if (metodo === 'DELETE' && fila) {
        filasMetas.splice(filasMetas.indexOf(fila), 1)
        return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': origen, 'access-control-allow-credentials': 'true' } })
      }
      return json(route, 404, { message: 'No existe', code: 404 })
    }
    m = ruta.match(/^\/tablesdb\/miconta\/tables\/prestamos\/rows(?:\/([^/]+))?$/)
    if (m) {
      const metodo = req.method()
      const ahora = new Date().toISOString()
      if (metodo === 'GET' && !m[1]) {
        const qs = [...url.searchParams].filter(([k]) => /^queries\[\d*\]$/.test(k)).map(([, q]) => JSON.parse(q))
        let rows = consulta(req.url(), filasPrestamos, true)
        const limite = qs.find((q) => q.method === 'limit')?.values[0]
        if (limite !== undefined) rows = rows.slice(0, limite)
        return json(route, 200, { total: rows.length, rows })
      }
      const fila = m[1] && filasPrestamos.find((r) => r.$id === m[1])
      if (metodo === 'GET' && m[1]) return fila ? json(route, 200, fila) : json(route, 404, { message: 'No existe', code: 404 })
      if (metodo === 'POST' && !m[1]) {
        const cuerpo = req.postDataJSON()
        if (filasPrestamos.some((r) => r.$id === cuerpo.rowId)) return json(route, 409, { message: 'Ya existe', code: 409 })
        const nueva = { $id: cuerpo.rowId, $permissions: cuerpo.permissions ?? [], $createdAt: ahora, $updatedAt: ahora, ...cuerpo.data }
        filasPrestamos.push(nueva)
        return json(route, 201, nueva)
      }
      if (metodo === 'PATCH' && fila) {
        const data = req.postDataJSON().data
        Object.assign(fila, data, { $updatedAt: ahora })
        estado.patchesPrestamos.push(data)
        return json(route, 200, fila)
      }
      if (metodo === 'DELETE' && fila) {
        filasPrestamos.splice(filasPrestamos.indexOf(fila), 1)
        return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': origen, 'access-control-allow-credentials': 'true' } })
      }
      return json(route, 404, { message: 'No existe', code: 404 })
    }
    if (/\/(functions|storage)\//.test(ruta)) return json(route, 404, { message: 'No simulado', code: 404 })
    informar(`[arnés] ruta sin simular: ${req.method()} ${url.pathname}`)
    return json(route, 404, { message: 'No simulado', code: 404 })
  })
  return estado
}

async function abrir(page, vista) {
  if (vista === 'pendiente' || vista === 'pendiente-registrado') {
    const id = vista === 'pendiente' ? idPendiente : idRespondido
    await page.goto(origen + '/?pendiente=' + id)
    // El enlace de la notificación con la sesión cerrada: primero el login.
    if (vista === 'pendiente') {
      await page.getByLabel('Correo electrónico').fill('demo@ejemplo.test', { timeout: 10000 })
      await page.getByLabel('Contraseña').fill('contrasena-demo')
      await page.getByRole('button', { name: 'Iniciar sesión' }).click()
    }
    await page.getByRole('heading', { level: 1, name: 'Finanzas' }).waitFor({ timeout: 10000 })
    return
  }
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
  const nombre = { inicio: null, mensual: 'Libro mensual', anual: 'Libro anual', finanzas: 'Finanzas' }[vista]
  // En móvil la barra inferior usa nombres cortos.
  const boton = { mensual: /^(Libro mensual|Mensual)$/, anual: /^(Libro anual|Anual)$/, finanzas: /^Finanzas$/ }[vista]
  if (vista === 'metas') {
    // En escritorio desde la barra lateral; en el celular (la barra inferior no
    // cambia) desde «Ver todas» de la tarjeta de Inicio.
    const lateral = page.locator('nav.side').getByRole('button', { name: 'Metas', exact: true })
    if (await lateral.isVisible()) await lateral.click({ timeout: 5000 })
    else await page.locator('.metas-inicio').getByRole('button', { name: 'Ver todas' }).click({ timeout: 10000 })
    await page.getByRole('heading', { level: 1, name: 'Metas' }).waitFor({ timeout: 5000 })
  } else if (vista === 'configuracion') {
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

// Abre «Actualizar saldos», lo captura y guarda un saldo nuevo de la primera
// cuenta: el mock de PATCH /account/prefs debe conservarlo y la vista mostrarlo.
async function revisarSaldos(page, archivo, problemas) {
  const antes = guardados
  try {
    await page.getByRole('button', { name: 'Actualizar saldos' }).click({ timeout: 5000 })
    const dialogo = page.getByRole('dialog', { name: 'Actualizar saldos' })
    await dialogo.waitFor({ timeout: 5000 })
    await page.waitForTimeout(300)
    await page.screenshot({ path: archivo, fullPage: true })
    // La etiqueta empieza con la insignia del banco («Nu Cuenta Demo»).
    await dialogo.getByLabel(/^(Nu ?)?Cuenta Demo/).fill('30000')
    await dialogo.getByRole('button', { name: 'Guardar saldos' }).click()
    await dialogo.waitFor({ state: 'hidden', timeout: 5000 })
    await page.locator('.mapa').getByText('$30,000.00').first().waitFor({ timeout: 5000 })
  } catch (e) {
    problemas.push('no se pudo guardar en «Actualizar saldos»: ' + String(e.message).split('\n')[0])
    return
  }
  if (guardados === antes) problemas.push('«Actualizar saldos» no llamó a PATCH /account/prefs')
  else console.log(`ok ${archivo} (saldo guardado)`)
}

// Mapa de cuentas: tres columnas en escritorio (apartados a la altura de su
// madre) y una en móvil; «Bajar Cuenta Demo» la pasa debajo de Operación Demo,
// lo guarda con PATCH /account/prefs y deja el foco en un botón de Cuenta Demo.
async function revisarMapa(page, estado, archivo, tam, problemas) {
  const mapa = page.locator('.mapa')
  const debito = () => mapa.locator('ul[aria-labelledby="mapa-debito"] > li > .mapa-nodo .fin-name .banco-linea > b').allInnerTexts()
  try {
    await mapa.waitFor({ timeout: 5000 })
    for (const [id, nombre] of [['mapa-debito', 'Débito'], ['mapa-tarjetas', 'Tarjetas']])
      if (!(await mapa.locator(`ul[aria-labelledby="${id}"]`).count())) problemas.push(`el mapa no tiene la lista «${nombre}»`)
    const cajas = await page.evaluate(() => {
      const caja = (el) => el && el.getBoundingClientRect()
      const fila = [...document.querySelectorAll('.mapa-fila')].find((f) => f.querySelector('.mapa-hijos'))
      return {
        madre: caja(fila?.querySelector('.mapa-madre')),
        hijos: caja(fila?.querySelector('.mapa-hijos')),
        tarjetas: caja(document.querySelector('ul[aria-labelledby="mapa-tarjetas"]')),
        debito: caja(document.querySelector('ul[aria-labelledby="mapa-debito"]')),
        linea: fila ? getComputedStyle(fila.querySelector('.mapa-madre'), '::after').borderTopWidth + ' ' + getComputedStyle(fila.querySelector('.mapa-madre'), '::after').borderLeftWidth : null,
      }
    })
    if (!cajas.madre || !cajas.hijos) problemas.push('el mapa no muestra una cuenta con sus apartados')
    else if (tam === 'escritorio') {
      if (Math.abs(cajas.madre.top - cajas.hijos.top) > 1) problemas.push(`los apartados no están a la altura de su madre (${cajas.madre.top} / ${cajas.hijos.top})`)
      if (!(cajas.hijos.left >= cajas.madre.right && cajas.tarjetas.left >= cajas.hijos.right)) problemas.push('el mapa no está en tres columnas')
    } else {
      if (!(cajas.hijos.top >= cajas.madre.bottom && cajas.hijos.left > cajas.madre.left)) problemas.push('en móvil los apartados no van con sangría debajo de su cuenta')
      if (!(cajas.tarjetas.top >= cajas.debito.bottom)) problemas.push('en móvil las tarjetas no van después de las cuentas')
    }
    if (!cajas.linea || cajas.linea === '0px 0px') problemas.push('no se ve la línea de la cuenta madre a sus apartados')
    await mapa.scrollIntoViewIfNeeded()
    await mapa.screenshot({ path: archivo })
    const antes = await debito()
    const guardadosAntes = guardados
    if (antes[0] !== 'Cuenta Demo') problemas.push('el mapa no empieza con Cuenta Demo: ' + antes.join(', '))
    if (!(await mapa.getByRole('button', { name: 'Subir Cuenta Demo' }).isDisabled())) problemas.push('«Subir Cuenta Demo» no está deshabilitado en el extremo')
    await mapa.getByRole('button', { name: 'Bajar Cuenta Demo' }).click({ timeout: 5000 })
    await page.waitForFunction(() => {
      const b = [...document.querySelectorAll('ul[aria-labelledby="mapa-debito"] > li > .mapa-nodo .fin-name .banco-linea > b')].map((x) => x.textContent)
      return b[1] === 'Cuenta Demo'
    }, null, { timeout: 5000 })
    const despues = await debito()
    const esperado = [antes[1], antes[0], ...antes.slice(2)]
    if (JSON.stringify(despues) !== JSON.stringify(esperado)) problemas.push(`el orden quedó ${despues.join(', ')}; se esperaba ${esperado.join(', ')}`)
    if (guardados === guardadosAntes) problemas.push('«Bajar Cuenta Demo» no llamó a PATCH /account/prefs')
    const guardadas = estado.prefs().finanzas.cuentas.filter((c) => c.tipo === 'cuenta').map((c) => c.nombre)
    if (JSON.stringify(guardadas) !== JSON.stringify(esperado)) problemas.push(`se guardó el orden ${guardadas.join(', ')}`)
    // Los apartados siguen con su madre.
    const fondo = await mapa.locator('ul[aria-label="Apartados de Cuenta Demo"]').innerText().catch(() => '')
    if (!fondo.includes('Fondo de emergencia')) problemas.push('los apartados de Cuenta Demo no la siguieron')
    await page.waitForFunction(() => /^(Subir|Bajar) Cuenta Demo$/.test(document.activeElement?.getAttribute('aria-label') ?? ''), null, { timeout: 3000 })
      .catch(() => problemas.push('tras mover, el foco no quedó en un botón de Cuenta Demo'))
    console.log(`ok ${archivo} (orden guardado)`)
  } catch (e) {
    problemas.push('no se pudo revisar el mapa de cuentas: ' + String(e.message).split('\n')[0])
  }
}

// Reordenar sin esperar a la red: con GET y PATCH /account/prefs lentos
// (400 ms cada uno), tres «Subir» seguidos a la última tarjeta la mueven en
// pantalla al instante (antes de que termine el primer guardado), los botones
// de orden no se deshabilitan, los guardados van uno tras otro y el último
// PATCH lleva el orden final.
async function revisarSubirRapido(page, estado, problemas) {
  const mapa = page.locator('.mapa')
  const tarjetas = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('ul[aria-labelledby="mapa-tarjetas"] > li .fin-name .banco-linea > b')].map((b) => b.textContent),
    )
  try {
    await mapa.waitFor({ timeout: 5000 })
    const antes = await tarjetas()
    if (antes.length < 4) {
      problemas.push('para «Subir» rápido se necesitan 4 tarjetas; hay ' + antes.length)
      return
    }
    const ultima = antes[antes.length - 1]
    const esperado = [...antes.slice(0, antes.length - 4), ultima, ...antes.slice(antes.length - 4, antes.length - 1)]
    const guardadosAntes = guardados
    const ordenesAntes = estado.ordenesTarjetas.length
    const problemasAntes = problemas.length
    estado.latenciaPrefs = 400
    const t0 = Date.now()
    const subir = mapa.getByRole('button', { name: 'Subir ' + ultima })
    for (let i = 0; i < 3; i++) await subir.click({ timeout: 2000 })
    const ahora = await tarjetas()
    const tardo = Date.now() - t0
    if (JSON.stringify(ahora) !== JSON.stringify(esperado))
      problemas.push(`tras tres «Subir» rápidos se ve ${ahora.join(', ')}; se esperaba ${esperado.join(', ')}`)
    if (guardados !== guardadosAntes)
      problemas.push(`la vista esperó a la red: ya había ${guardados - guardadosAntes} PATCH al terminar los clics (${tardo} ms)`)
    // Los guardados terminan solos, uno tras otro.
    const limite = Date.now() + 15000
    while (guardados < guardadosAntes + 3 && Date.now() < limite) await page.waitForTimeout(100)
    await page.waitForTimeout(300)
    const ordenes = estado.ordenesTarjetas.slice(ordenesAntes)
    if (ordenes.length !== 3) problemas.push(`tres «Subir» hicieron ${ordenes.length} PATCH /account/prefs`)
    const final = ordenes[ordenes.length - 1] ?? []
    if (JSON.stringify(final) !== JSON.stringify(esperado))
      problemas.push(`el último PATCH guardó ${final.join(', ')}; se esperaba ${esperado.join(', ')}`)
    const guardadas = estado.prefs().finanzas.cuentas.filter((c) => c.tipo === 'tarjeta').map((c) => c.nombre)
    if (JSON.stringify(guardadas) !== JSON.stringify(esperado)) problemas.push(`quedó guardado ${guardadas.join(', ')}`)
    const alFinal = await tarjetas()
    if (JSON.stringify(alFinal) !== JSON.stringify(esperado))
      problemas.push(`al terminar de guardar la vista cambió a ${alFinal.join(', ')}`)
    // Arriba del todo, «Subir» se deshabilita y el foco pasa a «Bajar».
    const foco = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '')
    if (foco !== 'Bajar ' + ultima) problemas.push(`tras subirla hasta arriba el foco quedó en «${foco}»`)
    // Si el guardado falla, la tarjeta se mueve al instante, vuelve a su lugar y se avisa.
    estado.fallarPrefs = true
    await mapa.getByRole('button', { name: 'Bajar ' + ultima }).click({ timeout: 2000 })
    const movida = await tarjetas()
    if (movida[1] !== ultima) problemas.push(`«Bajar» con la red lenta no movió la tarjeta al instante: ${movida.join(', ')}`)
    // El error sale junto al mapa (no arriba de la página) y a la vista.
    const seccion = page.locator('section[aria-labelledby="fin-cuentas"]')
    const alerta = seccion.getByRole('alert').filter({ hasText: 'No pude guardar el nuevo orden' }).filter({ hasText: FALLA_PREFS })
    const salio = await alerta.waitFor({ timeout: 5000 }).then(() => true, () => false)
    if (!salio) problemas.push('un guardado fallido del orden no mostró el error junto al mapa de cuentas')
    else {
      const visible = await alerta.evaluate((el) => {
        const r = el.getBoundingClientRect()
        return r.top >= 0 && r.bottom <= window.innerHeight
      })
      if (!visible) problemas.push('el error del orden quedó fuera de la pantalla')
    }
    if (await page.locator('.finanzas > p[role="alert"]').count())
      problemas.push('el error del orden también salió arriba de la página')
    await page.waitForTimeout(1200)
    const devuelta = await tarjetas()
    if (JSON.stringify(devuelta) !== JSON.stringify(esperado))
      problemas.push(`tras fallar el guardado la vista quedó ${devuelta.join(', ')}; se esperaba ${esperado.join(', ')}`)
    estado.fallarPrefs = false
    // El 500 simulado se registra como error de red: es esperado (uno solo).
    const i500 = problemas.findIndex((p, i) => i >= problemasAntes && /^console\.error: .*status of 500/.test(p))
    if (i500 >= 0) problemas.splice(i500, 1)
    if (problemas.length === problemasAntes) console.log(`ok «Subir» rápido (${tardo} ms para tres clics con la red lenta; ${ordenes.length} guardados en orden)`)
  } catch (e) {
    problemas.push('no se pudo revisar «Subir» rápido: ' + String(e.message).split('\n')[0])
  } finally {
    estado.latenciaPrefs = 0
    estado.fallarPrefs = false
  }
}

// Salir de Finanzas y volver con guardados del orden aún en curso: con la red
// lenta, tres «Subir» a la última tarjeta, ir a Inicio, volver y «Bajar» la
// primera. La cola es una sola para todas las instancias de Finanzas: los
// cuatro guardados van uno tras otro y lo guardado y lo que se ve al final
// tienen los cuatro movimientos.
async function revisarSalirYVolver(page, estado, problemas) {
  const tarjetas = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('ul[aria-labelledby="mapa-tarjetas"] > li .fin-name .banco-linea > b')].map((b) => b.textContent),
    )
  const ir = async (nombre) => {
    await page.locator('aside nav, nav').getByRole('button', { name: new RegExp('^' + nombre + '$') }).filter({ visible: true }).first().click({ timeout: 5000 })
    await page.getByRole('heading', { level: 1, name: nombre }).waitFor({ timeout: 5000 })
  }
  const problemasAntes = problemas.length
  try {
    const mapa = page.locator('.mapa')
    await mapa.waitFor({ timeout: 5000 })
    const antes = await tarjetas()
    if (antes.length < 4) return problemas.push('para salir y volver se necesitan 4 tarjetas; hay ' + antes.length)
    const ultima = antes[antes.length - 1]
    const subida = [...antes.slice(0, antes.length - 4), ultima, ...antes.slice(antes.length - 4, antes.length - 1)]
    const esperado = [subida[1], subida[0], ...subida.slice(2)]
    const guardadosAntes = guardados
    const ordenesAntes = estado.ordenesTarjetas.length
    estado.latenciaPrefs = 400
    for (let i = 0; i < 3; i++) await mapa.getByRole('button', { name: 'Subir ' + ultima }).click({ timeout: 2000 })
    await ir('Inicio')
    await ir('Finanzas')
    await page.locator('.mapa').getByRole('button', { name: 'Bajar ' + subida[0] }).click({ timeout: 5000 })
    const enCurso = guardados - guardadosAntes
    const limite = Date.now() + 15000
    while (guardados < guardadosAntes + 4 && Date.now() < limite) await page.waitForTimeout(100)
    await page.waitForTimeout(500)
    const ordenes = estado.ordenesTarjetas.slice(ordenesAntes)
    if (ordenes.length !== 4) problemas.push(`salir y volver: cuatro movimientos hicieron ${ordenes.length} PATCH /account/prefs`)
    const guardadas = estado.prefs().finanzas.cuentas.filter((c) => c.tipo === 'tarjeta').map((c) => c.nombre)
    if (JSON.stringify(guardadas) !== JSON.stringify(esperado))
      problemas.push(`salir y volver: quedó guardado ${guardadas.join(', ')}; se esperaba ${esperado.join(', ')}`)
    const alFinal = await tarjetas()
    if (JSON.stringify(alFinal) !== JSON.stringify(esperado))
      problemas.push(`salir y volver: al terminar se ve ${alFinal.join(', ')}; se esperaba ${esperado.join(', ')}`)
    if (problemas.length === problemasAntes)
      console.log(`ok salir y volver con guardados en curso (${enCurso} de 3 guardados hechos al volver; 4 en orden)`)
  } catch (e) {
    problemas.push('no se pudo revisar salir y volver: ' + String(e.message).split('\n')[0])
  } finally {
    estado.latenciaPrefs = 0
  }
}

// La tarjeta nueva dice su primer corte en la lista y su formulario tiene el
// campo «Primer corte»: captura el diálogo y lo cierra sin guardar.
async function revisarTarjetaNueva(page, archivo, problemas) {
  const fila = page.locator('.fin-row').filter({ hasText: 'Mercado Pago Demo' }).first()
  const texto = await fila.innerText().catch(() => '')
  if (!/primer corte [a-z]{3} \d{4}/.test(texto)) problemas.push('Mercado Pago Demo no dice su primer corte: ' + texto.replace(/\s+/g, ' '))
  try {
    await page.getByRole('button', { name: 'Editar Mercado Pago Demo' }).click({ timeout: 5000 })
    const dialogo = page.getByRole('dialog', { name: 'Editar cuenta' })
    await dialogo.waitFor({ timeout: 5000 })
    const campo = dialogo.getByLabel(/^Primer corte/)
    if (!(await campo.inputValue()).match(/^\d{4}-\d{2}$/)) problemas.push('El formulario no trae el primer corte de Mercado Pago Demo')
    await page.waitForTimeout(300)
    await page.screenshot({ path: archivo })
    await dialogo.getByRole('button', { name: 'Cancelar' }).click()
    await dialogo.waitFor({ state: 'hidden', timeout: 5000 })
    console.log(`ok ${archivo}`)
  } catch (e) {
    problemas.push('no se pudo abrir el formulario de Mercado Pago Demo: ' + String(e.message).split('\n')[0])
  }
}

// «Anotar lo de mi próximo pago» de Mercado Pago Demo (con captura en los datos):
// la lista dice «estimado» y «Partiendo de lo que anotaste…»; el diálogo trae lo
// anotado, «Quitar lo anotado», y al guardar llama a PATCH /account/prefs.
async function revisarAnotarPago(page, estado, archivo, problemas) {
  const seccion = page.locator('section[aria-labelledby="fin-tarjetas"]').first()
  const fila = seccion.locator('li').filter({ hasText: 'Mercado Pago Demo' }).first()
  const texto = (await fila.innerText().catch(() => '')).replace(/\s+/g, ' ')
  if (!/Partiendo de lo que anotaste el \d{1,2} de [a-z]+\./.test(texto)) problemas.push('Tarjetas no dice «Partiendo de lo que anotaste…» en Mercado Pago Demo: ' + texto)
  if (!(await fila.locator('.chip', { hasText: /^estimado$/ }).count())) problemas.push('Mercado Pago Demo no lleva el chip «estimado»')
  if (!/Pagar ~\$/.test(texto)) problemas.push('Mercado Pago Demo no dice «Pagar ~$X»: ' + texto)
  try {
    await fila.getByRole('button', { name: 'Anotar lo de mi próximo pago de Mercado Pago Demo' }).click({ timeout: 5000 })
    const dialogo = page.getByRole('dialog', { name: 'Próximo pago · Mercado Pago Demo' })
    await dialogo.waitFor({ timeout: 5000 })
    const campo = dialogo.getByLabel('Monto (MXN)')
    if ((await campo.inputValue()) !== '1250.00') problemas.push('el diálogo no trae lo anotado (1250.00)')
    const cuerpo = (await dialogo.innerText()).replace(/\s+/g, ' ')
    if (!/Tu pago del \d{1,2} de [a-z]+ de \d{4} \(corte del \d{1,2} de [a-z]+ de \d{4}\)\./.test(cuerpo)) problemas.push('el diálogo no dice la fecha de pago y de corte: ' + cuerpo)
    if (!cuerpo.includes('Anota lo que llevas gastado en este periodo según tu banco.')) problemas.push('el diálogo no explica qué anotar antes del corte')
    if (!(await dialogo.getByRole('button', { name: 'Quitar lo anotado' }).count())) problemas.push('el diálogo no ofrece «Quitar lo anotado»')
    await page.waitForTimeout(300)
    await page.screenshot({ path: archivo })
    // Un monto inválido se marca sin guardar.
    await campo.fill('1,5')
    await dialogo.getByRole('button', { name: 'Guardar' }).click()
    const alerta = await dialogo.getByRole('alert').innerText({ timeout: 3000 }).catch(() => '')
    if (!alerta.includes('Mercado Pago Demo')) problemas.push('un monto inválido no se marcó con el nombre de la tarjeta: ' + alerta)
    const antes = guardados
    await campo.fill('1,300.00')
    await dialogo.getByRole('button', { name: 'Guardar' }).click()
    await dialogo.waitFor({ state: 'hidden', timeout: 5000 })
    if (guardados === antes) problemas.push('«Anotar lo de mi próximo pago» no llamó a PATCH /account/prefs')
    const mp = estado.prefs().finanzas.cuentas.find((c) => c.id === 'tarjeta-mp-demo')
    if (mp?.pagosCapturados?.[0]?.monto !== '1300.00') problemas.push('no se guardó lo anotado: ' + JSON.stringify(mp?.pagosCapturados))
    console.log(`ok ${archivo} (pago anotado)`)
  } catch (e) {
    problemas.push('no se pudo anotar el próximo pago de Mercado Pago Demo: ' + String(e.message).split('\n')[0])
  }
}

// Compras a meses de Crédito Demo: Mueble Demo usa la mensualidad del banco
// ($850.00 al mes) y su formulario trae el campo «Mensualidad del banco».
async function revisarMsiMensualidad(page, archivo, problemas) {
  try {
    await abrirDeuda(page)
    await page.getByRole('button', { name: 'Compras a meses (2)' }).click({ timeout: 5000 })
    const lista = page.getByRole('dialog', { name: 'Compras a meses · Crédito Demo' })
    await lista.waitFor({ timeout: 5000 })
    const fila = (await lista.locator('li').filter({ hasText: 'Mueble Demo' }).innerText()).replace(/\s+/g, ' ')
    if (!fila.includes('$850.00')) problemas.push('Mueble Demo no muestra la mensualidad del banco: ' + fila)
    await lista.getByRole('button', { name: 'Editar Mueble Demo' }).click()
    const form = page.getByRole('dialog', { name: 'Editar compra a meses' })
    await form.waitFor({ timeout: 5000 })
    const campo = form.getByLabel(/^Mensualidad del banco \(opcional\)/)
    if ((await campo.inputValue()) !== '850.00') problemas.push('el formulario no trae la mensualidad del banco de Mueble Demo')
    if (!(await form.innerText()).includes('La que dice tu estado de cuenta en «Pago requerido».')) problemas.push('el campo de mensualidad no explica de dónde sale')
    await campo.scrollIntoViewIfNeeded()
    await page.waitForTimeout(300)
    await page.screenshot({ path: archivo })
    await form.getByRole('button', { name: 'Cancelar' }).click()
    await lista.getByRole('button', { name: 'Cerrar' }).last().click()
    await lista.waitFor({ state: 'hidden', timeout: 5000 })
    console.log(`ok ${archivo}`)
  } catch (e) {
    problemas.push('no se pudo revisar la mensualidad de Mueble Demo: ' + String(e.message).split('\n')[0])
  }
}

// «Tus gastos por día»: hover sobre el día de más gasto (tooltip con el día
// escrito y lo gastado), un día de pago con ◇ y uno de corte, la rejilla desplazada a las
// semanas recientes en angosto, flechas y Enter que fijan un día con su lista.
// `archivo` sin extensión: -hover.png y -fijado.png.
async function revisarCalendario(page, archivo, tam, problemas) {
  try {
    const seccion = page.locator('section[aria-labelledby="fin-calendario"]')
    const rejilla = seccion.getByRole('grid')
    await rejilla.waitFor({ timeout: 8000 })
    const filas = await rejilla.locator('tbody tr').count()
    const columnas = await rejilla.locator('tbody tr').first().locator('td').count()
    // La app usa la fecha local del navegador, la misma de esta máquina.
    const local = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
    const esperadas = SEMANAS_PASADAS + semanasFuturas(local)
    if (filas !== 7 || columnas !== esperadas)
      problemas.push(`el calendario no tiene 7 × ${esperadas} días: ${filas} × ${columnas}`)
    for (let n = 0; n <= 4; n++)
      if (!(await rejilla.locator(`td.heat-${n}`).count())) problemas.push(`el calendario no tiene días de nivel ${n}`)
    const hoyCel = rejilla.locator('td.cal-hoy')
    if ((await hoyCel.count()) !== 1) problemas.push('el calendario no marca hoy una sola vez')
    const pago = rejilla.locator('td.cal-pago').first()
    if (!(await pago.count())) problemas.push('el calendario no marca ningún día de pago')
    else if (!/Toca pagar: |Pago al SAT|Préstamo: /.test((await pago.getAttribute('aria-label')) ?? ''))
      problemas.push('el día de pago no lo dice en su aria-label')
    // El pago pendiente de «Préstamo demo» (fin de este mes) se marca como los de tarjeta.
    if (!(await rejilla.locator('td.cal-pago[aria-label*="Préstamo: Préstamo demo"]').count()))
      problemas.push('el calendario no marca el pago pendiente de «Préstamo demo»')
    const corte = rejilla.locator('td.cal-corte').first()
    if (!(await corte.count())) problemas.push('el calendario no marca ningún día de corte')
    else if (!/Corte: /.test((await corte.getAttribute('aria-label')) ?? ''))
      problemas.push('el día de corte no lo dice en su aria-label')
    const leyenda = (await seccion.locator('.cal-leyenda').innerText()).replace(/\s+/g, ' ')
    if (!/Toca pagar.*Corte.*Hoy/.test(leyenda)) problemas.push('la leyenda del calendario no nombra «Toca pagar», «Corte» y «Hoy»: ' + leyenda)
    if (!(await seccion.innerText()).includes('Cuenta los gastos que llegan por avisos del celular desde el '))
      problemas.push('falta la nota fija del calendario')
    const caja = seccion.locator('.cal-scroll')
    const { izq, ancho, visible } = await caja.evaluate((el) => ({ izq: el.scrollLeft, ancho: el.scrollWidth, visible: el.clientWidth }))
    if (tam === 'movil' && (ancho <= visible || izq + visible < ancho - 2))
      problemas.push(`en angosto el calendario no empieza en las semanas recientes (scrollLeft ${izq}, ${visible} de ${ancho})`)
    const alto = rejilla.locator('td.heat-4').last()
    await seccion.scrollIntoViewIfNeeded()
    await alto.scrollIntoViewIfNeeded()
    await alto.hover()
    const tip = page.locator('.cal-tip')
    await tip.waitFor({ timeout: 3000 })
    const texto = (await tip.innerText()).replace(/\s+/g, ' ')
    if (!/^(lunes|martes|miércoles|jueves|viernes|sábado|domingo) \d{1,2} de [a-z]+ de \d{4} Gastaste \$[\d,]+(\.\d\d)? · \d+ gastos? Gasto (bajo|medio|alto|muy alto)$/.test(texto))
      problemas.push('el tooltip del calendario no dice el día, lo gastado y el nivel: ' + texto)
    await page.waitForTimeout(200)
    await seccion.screenshot({ path: archivo + '-hover.png' })
    console.log(`ok ${archivo}-hover.png`)
    await page.mouse.move(0, 0)
    // Teclado: Enter sobre hoy, flecha a la izquierda (semana anterior) y Enter fija ese día.
    await hoyCel.focus()
    const antes = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))
    await page.keyboard.press('ArrowLeft')
    const despues = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))
    if (!antes || antes === despues) problemas.push('la flecha izquierda no movió el foco del calendario')
    await alto.click()
    const detalle = seccion.locator('.cal-detalle')
    if (!(await detalle.locator('.cal-gastos li').count())) problemas.push('al tocar un día con gasto no salió su lista de gastos')
    await page.mouse.move(0, 0)
    await page.waitForTimeout(200)
    await seccion.screenshot({ path: archivo + '-fijado.png' })
    console.log(`ok ${archivo}-fijado.png`)
  } catch (e) {
    problemas.push('no se pudo revisar el calendario de gastos: ' + String(e.message).split('\n')[0])
  }
}

// «¿Vas para arriba?»: la frase de la tendencia, al menos 4 meses cerrados y
// el mes en curso marcado, la línea punteada y el tooltip al pasar el puntero
// por una barra cerrada (mes, flujo libre y tendencia). Junto a Neto, «vs el
// mes pasado» con su signo en el texto. `archivo` sin extensión: .png y -hover.png.
async function revisarTendencia(page, archivo, problemas) {
  try {
    const seccion = page.locator('section[aria-labelledby="fin-tendencia"]')
    await seccion.locator('.recharts-surface').waitFor({ timeout: 8000 })
    const texto = (await seccion.innerText()).replace(/\s+/g, ' ')
    if (!/Tu flujo libre va (subiendo ~\$[\d,]+ al mes|bajando ~\$[\d,]+ al mes|estable)/.test(texto))
      problemas.push('«¿Vas para arriba?» no dice hacia dónde va el flujo libre: ' + texto.slice(0, 200))
    if (!texto.includes('en curso')) problemas.push('«¿Vas para arriba?» no marca el mes en curso')
    if (!texto.includes('Tendencia')) problemas.push('la leyenda de «¿Vas para arriba?» no dice «Tendencia»')
    const barras = seccion.locator('.recharts-bar-rectangle')
    const n = await barras.count()
    if (n < 5) problemas.push(`«¿Vas para arriba?» tiene ${n} barras: hacen falta 4 meses cerrados y el mes en curso`)
    if (!(await seccion.locator('.recharts-line path[stroke-dasharray]').count()))
      problemas.push('«¿Vas para arriba?» no dibuja la línea punteada de tendencia')
    if (await seccion.locator('.recharts-label-list').count()) problemas.push('«¿Vas para arriba?» no debe llevar etiquetas en las barras')
    await seccion.scrollIntoViewIfNeeded()
    await page.waitForTimeout(200)
    await seccion.screenshot({ path: archivo + '.png' })
    console.log(`ok ${archivo}.png`)
    // La penúltima barra: el último mes cerrado.
    await barras.nth(n - 2).hover()
    const tip = seccion.locator('.g-tip')
    await tip.waitFor({ timeout: 3000 })
    const t = (await tip.innerText()).replace(/\s+/g, ' ')
    if (!/^[A-ZÁÉÍÓÚ][a-záéíóú]+ de \d{4} Flujo libre [+−]?\$[\d,]+\.\d\d Tendencia [+−]?\$[\d,]+\.\d\d$/.test(t))
      problemas.push('el tooltip de «¿Vas para arriba?» no dice mes, flujo libre y tendencia: ' + t)
    await page.waitForTimeout(200)
    await seccion.screenshot({ path: archivo + '-hover.png' })
    console.log(`ok ${archivo}-hover.png`)
    await barras.nth(n - 1).hover()
    const actual = (await tip.innerText().catch(() => '')).replace(/\s+/g, ' ')
    if (!actual.includes('mes en curso') || actual.includes('Tendencia'))
      problemas.push('el tooltip del mes en curso debe decirlo y no traer tendencia: ' + actual)
    await page.mouse.move(0, 0)
    const debo = (await page.locator('section[aria-labelledby="fin-debo"] .debo-panel').innerText()).replace(/\s+/g, ' ')
    if (!/Neto −?\$[\d,]+\.\d\d MXN (\+|−)\$[\d,]+\.\d\d MXN vs el mes pasado/.test(debo))
      problemas.push('junto a Neto falta «+$X vs el mes pasado» con su signo: ' + debo)
    const nota = await page.locator('section[aria-labelledby="fin-debo"]').innerText()
    if (!nota.includes('1 cuenta nueva no entra en la comparación'))
      problemas.push('falta la nota de la cuenta nueva que no entra en la comparación')
  } catch (e) {
    problemas.push('no se pudo revisar «¿Vas para arriba?»: ' + String(e.message).split('\n')[0])
  }
}

// Arriba de Finanzas y en Inicio › Tarjetas por pagar: «Por pagar en <mes>» con
// la cifra del mes (no la deuda total con compras a meses, que en Finanzas va
// en una línea aparte).
async function revisarPorPagar(page, vista, problemas) {
  const id = vista === 'finanzas' ? 'fin-debo' : 'inicio-tarjetas'
  const seccion = page.locator(`section[aria-labelledby="${id}"]`).first()
  const ok = await seccion.locator('.por-pagar').first().waitFor({ timeout: 8000 }).then(() => true, () => false)
  const texto = (await seccion.innerText().catch(() => '')).replace(/\s+/g, ' ')
  if (!ok || !/Por pagar en [a-záéíóú]+( de \d{4})? ~?\$[\d,]+\.\d\d/.test(texto))
    problemas.push(`${vista} no muestra «Por pagar en <mes>» con su cifra: ` + texto.slice(0, 300))
  if (vista === 'finanzas' && !/Deuda total con compras a meses: \$[\d,]+\.\d\d/.test(texto))
    problemas.push('Finanzas no muestra la deuda total con compras a meses aparte: ' + texto.slice(0, 300))
}

// El orden de Finanzas que pidió el dueño: los 3 KPI arriba, «Tarjetas: por
// pagar y deuda», «Te deben» (préstamos), el calendario y después lo demás; Movimientos al final. Los
// pendientes de cajita, si los hay, van antes de todo.
const ORDEN_FINANZAS = [
  'fin-pendientes',
  'fin-total',
  'fin-apartados',
  'fin-impuestos',
  'fin-debo',
  'fin-prestamos',
  'fin-calendario',
  'fin-tarjetas',
  'fin-sobres',
  'fin-categorias',
  'fin-tendencia',
  'fin-evolucion',
  'fin-cuentas',
  'fin-movimientos',
]

async function revisarOrdenFinanzas(page, tam, problemas) {
  const r = await page.evaluate((orden) => {
    const ids = [...document.querySelectorAll('h2[id^="fin-"]')].map((h) => h.id).filter((id) => orden.includes(id))
    const caja = (id) => document.querySelector(`section[aria-labelledby="${id}"]`)?.getBoundingClientRect().toJSON() ?? null
    return { ids, total: caja('fin-total'), apartados: caja('fin-apartados'), impuestos: caja('fin-impuestos'), debo: caja('fin-debo') }
  }, ORDEN_FINANZAS)
  const esperado = ORDEN_FINANZAS.filter((id) => r.ids.includes(id))
  if (r.ids.join() !== esperado.join()) problemas.push('Finanzas no sigue el orden pedido: ' + r.ids.join(', '))
  for (const id of ORDEN_FINANZAS.slice(1)) if (!r.ids.includes(id)) problemas.push(`Finanzas no muestra la sección ${id}`)
  const { total, apartados, impuestos, debo } = r
  if (!total || !apartados || !impuestos || !debo) return
  if (tam === 'escritorio') {
    // Una sola fila de 3, de izquierda a derecha.
    if (Math.abs(total.top - apartados.top) > 1 || Math.abs(total.top - impuestos.top) > 1 || !(total.right <= apartados.left && apartados.right <= impuestos.left))
      problemas.push('en escritorio Total, En apartados y Apartado para impuestos no van en una fila de 3')
  }
  if (debo.top < Math.max(total.bottom, apartados.bottom, impuestos.bottom))
    problemas.push('«Tarjetas: por pagar y deuda» no va debajo de los 3 KPI')
}

// Lo que está dentro del acordeón de la deuda se abre antes de usarlo.
async function abrirDeuda(page) {
  const boton = page.locator('section[aria-labelledby="fin-debo"]').getByRole('button', { name: /Deuda total con compras a meses/ })
  await boton.waitFor({ timeout: 8000 })
  if ((await boton.getAttribute('aria-expanded')) !== 'true') await boton.click()
  return boton
}

// «Tarjetas: por pagar y deuda»: el desglose por tarjeta es un acordeón cerrado
// al abrir la vista (teclado y lector de pantalla), y Tengo / Debo / Neto / las
// cajitas van en un panel a la derecha en escritorio (debajo en celular). Los
// logotipos de los bancos se cargan y no desbordan su pastilla.
async function revisarDeuda(page, archivo, tam, problemas) {
  try {
    const seccion = page.locator('section[aria-labelledby="fin-debo"]')
    const boton = seccion.getByRole('button', { name: /Deuda total con compras a meses: \$[\d,]+\.\d\d/ })
    await boton.waitFor({ timeout: 8000 })
    if ((await boton.getAttribute('aria-expanded')) !== 'false') problemas.push('el desglose por tarjeta no empieza cerrado')
    const region = await boton.getAttribute('aria-controls')
    const detalle = page.locator('#' + region)
    if (!region || !(await detalle.count())) problemas.push('el botón de la deuda no dice qué región abre (aria-controls)')
    else if (await detalle.isVisible()) problemas.push('las filas por tarjeta se ven con el acordeón cerrado')
    await boton.click()
    if ((await boton.getAttribute('aria-expanded')) !== 'true') problemas.push('el acordeón de la deuda no marca aria-expanded al abrir')
    const filas = detalle.locator('.tarjetas > li')
    await filas.first().waitFor({ timeout: 3000 })
    const texto = (await detalle.innerText()).replace(/\s+/g, ' ')
    for (const t of ['BBVA Demo', 'Nu Demo', 'Compras a meses (2)'])
      if (!texto.includes(t)) problemas.push(`el desglose de la deuda no muestra «${t}»: ` + texto.slice(0, 200))
    // Con teclado: Enter cierra y vuelve a abrir.
    await boton.focus()
    await page.keyboard.press('Enter')
    if ((await boton.getAttribute('aria-expanded')) !== 'false' || (await detalle.isVisible())) problemas.push('Enter no cierra el acordeón de la deuda')
    await page.keyboard.press('Enter')
    if ((await boton.getAttribute('aria-expanded')) !== 'true' || !(await detalle.isVisible())) problemas.push('Enter no abre el acordeón de la deuda')
    const panel = seccion.locator('.debo-panel')
    const datos = (await panel.innerText().catch(() => '')).replace(/\s+/g, ' ')
    if (!/Tengo \$[\d,]+\.\d\d MXN.* Debo \$[\d,]+\.\d\d MXN.* Neto −?\$[\d,]+\.\d\d MXN/.test(datos))
      problemas.push('el panel no muestra Tengo, Debo y Neto: ' + datos)
    if (!/Tus cajitas te generan ~\$[\d,]+\.\d\d MXN al mes/.test(datos)) problemas.push('el panel no dice cuánto generan las cajitas: ' + datos)
    const cajas = await page.evaluate(() => {
      const s = document.querySelector('section[aria-labelledby="fin-debo"]')
      const r = (el) => el?.getBoundingClientRect().toJSON() ?? null
      return { izq: r(s.querySelector('.debo-izq')), panel: r(s.querySelector('.debo-panel')), seccion: r(s) }
    })
    if (!cajas.izq || !cajas.panel) problemas.push('falta la columna izquierda o el panel de «Tarjetas: por pagar y deuda»')
    else if (tam === 'escritorio') {
      if (!(cajas.panel.left >= cajas.izq.right && Math.abs(cajas.panel.top - cajas.izq.top) <= 2))
        problemas.push('en escritorio el panel Tengo/Debo/Neto no va a la derecha, alineado arriba')
      if (cajas.panel.right > cajas.seccion.right) problemas.push('el panel se sale de la tarjeta')
    } else if (cajas.panel.top < cajas.izq.bottom) problemas.push('en celular el panel no va debajo de lo que se paga')
    // Logotipos: cargados, dentro de su pastilla y de alto fijo.
    const logos = await page.evaluate(() =>
      [...document.querySelectorAll('section[aria-labelledby="fin-debo"] img, section[aria-labelledby="fin-tarjetas"] img')].map((img) => {
        const p = img.closest('.banco-logo')
        const a = img.getBoundingClientRect(), b = p?.getBoundingClientRect()
        return {
          src: img.getAttribute('src'),
          cargado: img.complete && img.naturalWidth > 0,
          dentro: !!b && a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom,
          alto: b ? b.height : 0,
          nombre: p?.textContent ?? '',
          // Texto corto visible junto al ícono («MP»): no el de lectores de pantalla.
          visible: (() => {
            const t = p?.querySelector('.banco-logo-texto')
            if (!t) return null
            const r = t.getBoundingClientRect()
            return { texto: t.textContent.trim(), ancho: r.width, letra: parseFloat(getComputedStyle(t).fontSize) }
          })(),
        }
      }),
    )
    for (const src of ['/bancos/bbva.svg', '/bancos/nu.svg', '/bancos/mercadopago.svg'])
      if (!logos.some((l) => l.src === src)) problemas.push(`no aparece el logotipo ${src} en las tarjetas`)
    for (const l of logos) {
      if (!l.cargado) problemas.push(`el logotipo ${l.src} no cargó`)
      if (!l.dentro) problemas.push(`el logotipo ${l.src} se sale de su pastilla`)
      if (l.alto > 28) problemas.push(`la pastilla de ${l.src} mide ${Math.round(l.alto)} px de alto`)
      if (!l.nombre.trim()) problemas.push(`el logotipo ${l.src} no lleva el nombre del banco para lectores de pantalla`)
      if (l.src === '/bancos/mercadopago.svg' && !(l.visible?.texto === 'MP' && l.visible.ancho > 0 && l.visible.letra >= 12))
        problemas.push('la pastilla de Mercado Pago no lleva el texto «MP» visible (≥ 12 px) junto al ícono: ' + JSON.stringify(l.visible))
      if (l.src !== '/bancos/mercadopago.svg' && l.visible) problemas.push(`el logotipo ${l.src} ya trae el nombre y no debe repetir texto`)
    }
    // Banco del Bienestar no tiene logotipo: su insignia es de texto visible.
    const bienestar = await page.evaluate(() =>
      [...document.querySelectorAll('.banco-insignia[data-banco="bienestar"]')].map((el) => {
        // Sin el nombre para lectores de pantalla (`banco-nombre`), que no se ve.
        const copia = el.cloneNode(true)
        copia.querySelectorAll('.banco-nombre').forEach((n) => n.remove())
        return {
          logo: el.classList.contains('banco-logo') || !!el.querySelector('img'),
          texto: copia.textContent.trim(),
          visible: el.getBoundingClientRect().width > 0,
        }
      }),
    )
    if (!bienestar.length) problemas.push('no aparece la insignia de Banco del Bienestar (Débito Demo) en Finanzas')
    for (const b of bienestar)
      if (b.logo || (b.visible && b.texto !== 'Bienestar')) problemas.push('la insignia de Banco del Bienestar no es de texto «Bienestar»: ' + JSON.stringify(b))
    await seccion.scrollIntoViewIfNeeded()
    await page.waitForTimeout(200)
    await seccion.screenshot({ path: archivo })
    console.log(`ok ${archivo} (deuda abierta)`)
  } catch (e) {
    problemas.push('no se pudo revisar «Tarjetas: por pagar y deuda»: ' + String(e.message).split('\n')[0])
  }
}

// Finanzas debe mostrar Movimientos, Tarjetas, Sobres y la gráfica por categoría,
// con los avisos falsos ya leídos (nada en «Cargando» ni en error).
async function revisarFinanzasAvisos(page, problemas) {
  const seccion = (id) => page.locator(`section[aria-labelledby="${id}"]`).first()
  const hay = async (id, nombre) => {
    const ok = await page.locator('h2#' + id).waitFor({ timeout: 5000 }).then(() => true, () => false)
    if (!ok) problemas.push(`Finanzas no muestra la sección ${nombre}`)
    return ok
  }
  for (const [id, nombre] of [['fin-movimientos', 'Movimientos'], ['fin-tarjetas', 'Tarjetas'], ['fin-sobres', 'Sobres'], ['fin-categorias', 'Gastos por categoría']])
    await hay(id, nombre)
  const filas = await page.locator('.mov-row').count()
  if (filas < 10) problemas.push(`Movimientos muestra ${filas} avisos (se esperaban al menos 10)`)
  if (!(await page.locator('.mov-row .chip', { hasText: 'Por revisar' }).count())) problemas.push('Movimientos no muestra ningún aviso «Por revisar»')
  const tarjetas = await seccion('fin-tarjetas').innerText().catch(() => '')
  for (const t of ['BBVA Demo', 'Nu Demo']) if (!tarjetas.includes(t)) problemas.push(`Tarjetas no muestra «${t}»`)
  if (/Cargando|No pude/.test(tarjetas)) problemas.push('Tarjetas sigue cargando o falló: ' + tarjetas.replace(/\s+/g, ' '))
  const sobres = await seccion('fin-sobres').innerText().catch(() => '')
  if (!/Debió ir/.test(sobres) || /Configura tu reparto|Cargando|No pude/.test(sobres)) problemas.push('Sobres no muestra el reparto: ' + sobres.replace(/\s+/g, ' '))
  for (const t of ['Ahorro Demo', 'Operación Demo', 'Fondo de emergencia']) if (!sobres.includes(t)) problemas.push(`Sobres no reparte a «${t}»`)
  const categorias = seccion('fin-categorias')
  if (!(await categorias.locator('.recharts-surface').first().waitFor({ timeout: 5000 }).then(() => true, () => false)))
    problemas.push('no se dibujó la gráfica de gastos por categoría')
  else if (!(await categorias.locator('.recharts-legend-wrapper, .g-legend').count())) problemas.push('la gráfica de gastos por categoría no tiene leyenda')
  await revisarNotaDebito(page, problemas)
}

// La cuenta Nu con saldo estimado avisa que sus compras con débito no se
// restan (`notaDebito`), en texto de al menos 12 px; los apartados y una
// cuenta de un banco sin lector no llevan nota.
async function revisarNotaDebito(page, problemas) {
  const NOTA_NU = 'No resta tus compras con tarjeta de débito: los avisos de Nu no dicen si fueron con débito o crédito.'
  const fila = (nombre) => page.locator('.fin-row', { has: page.locator('.fin-name b', { hasText: new RegExp(`^${nombre}$`) }) }).first()
  const nota = fila('Cuenta Demo').locator('.fin-nota-debito')
  const texto = await nota.innerText({ timeout: 5000 }).catch(() => '')
  if (texto !== NOTA_NU) {
    problemas.push(`la fila de Cuenta Demo no muestra la nota de débito de Nu (dice «${texto}»)`)
    return
  }
  const px = await nota.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
  if (!(px >= 12)) problemas.push(`la nota de débito mide ${px} px (mínimo 12)`)
  const antes = problemas.length
  for (const nombre of ['Fondo de emergencia', 'Operación Demo'])
    if (await fila(nombre).locator('.fin-nota-debito').count()) problemas.push(`${nombre} no debería llevar la nota de débito`)
  if (problemas.length === antes) console.log(`ok nota de débito en Cuenta Demo (${px} px)`)
}

// El foco del teclado debe verse completo en una fila deslizable: el li
// (`.mov-item`) tiene overflow: hidden y recortaría un contorno dibujado por
// fuera de la caja. Devuelve el problema, o null si el contorno cabe.
async function focoDentroDeFila(page, que) {
  return page.evaluate((que) => {
    const el = document.activeElement
    const li = el?.closest('.mov-item')
    if (!li) return `${que}: el foco no quedó en una fila deslizable (${el?.className || el?.tagName})`
    if (!el.matches(':focus-visible')) return `${que}: el foco no coincide con :focus-visible`
    const cs = getComputedStyle(el)
    const ancho = parseFloat(cs.outlineWidth) || 0
    if (cs.outlineStyle === 'none' || ancho === 0) return `${que}: el foco no dibuja contorno`
    const fuera = (parseFloat(cs.outlineOffset) || 0) + ancho
    const b = el.getBoundingClientRect()
    const c = li.getBoundingClientRect()
    const cabe = b.left - fuera >= c.left - 0.5 && b.right + fuera <= c.right + 0.5 && b.top - fuera >= c.top - 0.5 && b.bottom + fuera <= c.bottom + 0.5
    return cabe ? null : `${que}: el contorno de foco sale de la fila y el overflow: hidden lo recorta (offset ${cs.outlineOffset}, ancho ${cs.outlineWidth})`
  }, que)
}

// Con el teclado, la fila de un aviso ignorado muestra su foco (WCAG 2.4.7).
async function revisarFocoIgnorado(page, archivo, problemas) {
  const ignorado = page
    .locator('section[aria-labelledby="fin-movimientos"] li.mov-item.deslizable')
    .filter({ has: page.locator('.chip', { hasText: /^Ignorado$/ }) })
    .first()
  if (!(await ignorado.waitFor({ timeout: 5000 }).then(() => true, () => false))) {
    problemas.push('Movimientos no muestra ningún aviso ignorado para revisar el foco')
    return
  }
  const fila = ignorado.locator('.mov-row')
  await fila.scrollIntoViewIfNeeded()
  // Shift+Tab y Tab: el foco llega por teclado y coincide con :focus-visible.
  await fila.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  if (!(await fila.evaluate((b) => b === document.activeElement))) {
    problemas.push('con Tab el foco no regresó a la fila del aviso ignorado')
    return
  }
  const mal = await focoDentroDeFila(page, 'fila de aviso ignorado con Tab')
  if (mal) problemas.push(mal)
  await ignorado.screenshot({ path: archivo })
  await fila.blur()
}

// Separación (px) entre los datos del aviso (`.mov-datos`) y lo primero que
// sigue en el diálogo (la fila Tipo/Categoría o el monto de la cajita).
async function separacionDatos(dialogo) {
  return dialogo.locator('dl.mov-datos').evaluate((dl) => {
    const abajo = dl.getBoundingClientRect().bottom
    const sig = dl.nextElementSibling
    const primero = sig && (sig.querySelector('label, h3') || sig)
    return primero ? primero.getBoundingClientRect().top - abajo : null
  })
}

// Las filas de un gasto que llegó por aviso: sin los anotados a mano.
const avisoDeGasto = (page) =>
  page
    .locator('.mov-row')
    .filter({ has: page.locator('.chip', { hasText: /^Gasto$/ }) })
    .filter({ hasNot: page.locator('.chip', { hasText: 'Anotado a mano' }) })

// Corregir un movimiento guarda con PATCH sobre la tabla movimientos.
async function revisarCorreccion(page, estado, problemas) {
  const antes = estado.patchesMovimientos
  try {
    // El aviso de cajita no tiene categoría: se corrige el primer gasto de un
    // aviso (uno anotado a mano abre otro diálogo, sin «Tipo»).
    await avisoDeGasto(page).first().click({ timeout: 5000 })
    const dialogo = page.getByRole('dialog', { name: 'Movimiento' })
    await dialogo.waitFor({ timeout: 5000 })
    // «Tipo»/«Categoría» no van pegados a los datos del aviso (antes, 14 px).
    const sep = await separacionDatos(dialogo)
    if (sep === null || sep < 12)
      problemas.push(`en el detalle de un gasto, «Tipo»/«Categoría» quedan pegados a los datos del aviso (${sep} px, mínimo 12)`)
    await dialogo.locator('label', { hasText: /^Categoría/ }).locator('select').selectOption({ label: 'Salud' }, { timeout: 4000 })
    await dialogo.getByRole('button', { name: 'Guardar' }).click()
    await dialogo.waitFor({ state: 'hidden', timeout: 5000 })
    await page.locator('.mov-row .chip', { hasText: 'Salud' }).first().waitFor({ timeout: 5000 })
  } catch (e) {
    problemas.push('no se pudo corregir un movimiento: ' + String(e.message).split('\n')[0])
    return
  }
  if (estado.patchesMovimientos === antes) problemas.push('corregir un movimiento no llamó a PATCH .../movimientos/rows')
  // Pasar un gasto a ingreso debe cambiar «Entró» de Sobres en la misma página
  // (las tarjetas de arriba se recargan, no se quedan con las cifras viejas).
  const entro = page.locator('section[aria-labelledby="fin-sobres"] .sobres-resumen > div').first().locator('dd')
  try {
    const previo = (await entro.innerText({ timeout: 5000 })).trim()
    await avisoDeGasto(page).first().click({ timeout: 5000 })
    const dialogo = page.getByRole('dialog', { name: 'Movimiento' })
    await dialogo.waitFor({ timeout: 5000 })
    await dialogo.locator('label', { hasText: /^Tipo/ }).locator('select').selectOption({ label: 'Ingreso' }, { timeout: 4000 })
    await dialogo.getByRole('button', { name: 'Guardar' }).click()
    await dialogo.waitFor({ state: 'hidden', timeout: 5000 })
    const cambio = await page
      .waitForFunction(
        ([sel, antes]) => {
          const dd = document.querySelector(sel)
          return !!dd && dd.textContent.trim() !== antes
        },
        ['section[aria-labelledby="fin-sobres"] .sobres-resumen > div:first-child dd', previo],
        { timeout: 5000 },
      )
      .then(() => true, () => false)
    if (!cambio) problemas.push(`tras corregir un gasto a ingreso, «Entró» de Sobres siguió en ${previo}`)
  } catch (e) {
    problemas.push('no se pudo corregir un gasto a ingreso: ' + String(e.message).split('\n')[0])
  }
}

// El monto de un aviso de cajita se contesta o corrige desde su detalle en
// Movimientos: uno ya contestado (mes anterior, anterior al último saldo de la
// cajita) y uno sin contestar, que se contesta y deja de decir «falta monto».
// Captura el diálogo de cada uno en `<base>-contestado.png` y `<base>-sin-contestar.png`.
async function revisarCajita(page, estado, base, problemas) {
  const seccion = page.locator('section[aria-labelledby="fin-movimientos"]')
  const dialogo = page.getByRole('dialog', { name: 'Movimiento' })
  const revisarDialogo = async (nombre) => {
    await dialogo.waitFor({ timeout: 5000 })
    if (!(await dialogo.getByRole('heading', { name: '¿Cuánto y en cuál cajita?' }).count()))
      problemas.push(`el detalle del aviso de cajita ${nombre} no pregunta «¿Cuánto y en cuál cajita?»`)
    if (await dialogo.locator('form form').count()) problemas.push(`el detalle del aviso de cajita ${nombre} tiene un formulario dentro de otro`)
    if (!(await dialogo.getByRole('button', { name: 'Guardar nota' }).count())) problemas.push(`el detalle del aviso de cajita ${nombre} no ofrece «Guardar nota»`)
    await page.waitForTimeout(200)
    await dialogo.screenshot({ path: `${base}-${nombre.replace(/ /g, '-')}.png` })
  }
  try {
    // Ya contestado: $300.00 en Fondo de emergencia, en el mes anterior.
    await seccion.getByRole('button', { name: 'Mes anterior' }).click({ timeout: 5000 })
    const contestado = seccion.locator('.mov-row').filter({ has: page.locator('.chip', { hasText: /^Cajita$/ }) }).filter({ hasText: '$300.00' })
    await contestado.first().click({ timeout: 5000 })
    await revisarDialogo('contestado')
    const texto = await dialogo.innerText()
    for (const t of ['Ya registrado: $300.00 MXN en Fondo de emergencia', 'tu saldo ya lo incluye: el monto queda solo como registro'])
      if (!texto.includes(t)) problemas.push(`el detalle del aviso de cajita contestado no dice «${t}»`)
    const monto = await dialogo.locator('label', { hasText: /^Monto/ }).locator('input').inputValue({ timeout: 4000 })
    if (monto !== '300.00') problemas.push(`el detalle del aviso de cajita contestado precarga el monto «${monto}» (se esperaba «300.00»)`)
    const caja = await dialogo.locator('label', { hasText: /^Cajita/ }).locator('select').inputValue({ timeout: 4000 })
    if (caja !== 'cajita-demo') problemas.push(`el detalle del aviso de cajita contestado precarga la cajita «${caja}»`)
    await dialogo.getByRole('button', { name: 'Cancelar' }).click()
    await dialogo.waitFor({ state: 'hidden', timeout: 5000 })
    await seccion.getByRole('button', { name: 'Mes siguiente' }).click({ timeout: 5000 })
    // Sin contestar: se contesta desde el detalle.
    const falta = seccion.locator('.mov-row').filter({ has: page.locator('.chip', { hasText: 'Cajita · falta monto' }) })
    await falta.first().click({ timeout: 5000 })
    await revisarDialogo('sin contestar')
    if ((await dialogo.innerText()).includes('Ya registrado')) problemas.push('el detalle del aviso de cajita sin contestar dice «Ya registrado»')
    const antes = estado.patchesMovimientos
    await dialogo.locator('label', { hasText: /^Monto/ }).locator('input').fill('1,250.75')
    await dialogo.getByRole('button', { name: 'Guardar monto' }).click()
    await dialogo.waitFor({ state: 'hidden', timeout: 5000 })
    if (estado.patchesMovimientos === antes) problemas.push('contestar el monto de una cajita no llamó a PATCH .../movimientos/rows')
    await seccion.locator('.mov-row').filter({ hasText: '$1,250.75' }).filter({ has: page.locator('.chip', { hasText: /^Cajita$/ }) }).first().waitFor({ timeout: 5000 })
    if (await falta.count()) problemas.push('tras contestar el monto, el aviso de cajita sigue diciendo «falta monto»')
    // La tarjeta Pendientes de arriba también se recarga y ya no lo pide.
    const sigue = await page.locator('h2#fin-pendientes').waitFor({ state: 'detached', timeout: 5000 }).then(() => false, () => true)
    if (sigue) problemas.push('tras contestar el monto desde Movimientos, Pendientes sigue mostrando el aviso')
  } catch (e) {
    problemas.push('no se pudo contestar el monto de una cajita desde Movimientos: ' + String(e.message).split('\n')[0])
  }
}

// Sin cajitas de Nu registradas el monto no se puede anotar, pero el aviso de
// cajita se sigue pudiendo ignorar desde su detalle con «No era de mis cajitas».
// Al final de Finanzas: deja las preferencias de la página sin cajitas.
async function revisarCajitaSinCajitas(page, estado, archivo, problemas) {
  try {
    estado.quitarCajitas()
    await abrir(page, 'finanzas')
    const seccion = page.locator('section[aria-labelledby="fin-movimientos"]')
    const dialogo = page.getByRole('dialog', { name: 'Movimiento' })
    const fila = seccion.locator('.mov-row').filter({ has: page.locator('.chip', { hasText: /^Cajita/ }) })
    await fila.first().click({ timeout: 8000 })
    await dialogo.waitFor({ timeout: 5000 })
    if (!(await dialogo.getByText('Registra tus cajitas de Nu en Finanzas').count()))
      problemas.push('sin cajitas, el detalle del aviso de cajita no pide registrarlas')
    const noEra = dialogo.getByRole('button', { name: 'No era de mis cajitas' })
    if (!(await noEra.count())) {
      problemas.push('sin cajitas registradas, el detalle del aviso de cajita no ofrece «No era de mis cajitas»: no se puede ignorar')
      return
    }
    await page.waitForTimeout(200)
    await dialogo.screenshot({ path: archivo })
    const antes = estado.patchesMovimientos
    await noEra.click()
    await dialogo.waitFor({ state: 'hidden', timeout: 5000 })
    if (estado.patchesMovimientos === antes) problemas.push('sin cajitas, «No era de mis cajitas» no llamó a PATCH .../movimientos/rows')
  } catch (e) {
    problemas.push('no se pudo ignorar un aviso de cajita sin cajitas registradas: ' + String(e.message).split('\n')[0])
  }
}

// «Agregar gasto» en Movimientos: la fila manual sembrada (Mercado Pago Demo)
// lleva el chip «Anotado a mano», la insignia MP y el nombre de la tarjeta,
// nunca «Otro». El diálogo marca un monto inválido, sugiere la categoría por el
// comercio, dice en qué pago entra y crea la fila (POST con los permisos del
// dueño); el detalle corrige (PATCH) y elimina (DELETE). Sin lo anotado para
// el corte, Mercado Pago Demo dice que su cifra es solo lo anotado a mano.
// Capturas `finanzas-gasto-<tema>-<tam>.png` (diálogo) y `finanzas-gasto-{fila,calendario,editar,mp}-<tema>-<tam>.png`.
async function revisarGastoManual(page, estado, salida, tema, tam, problemas) {
  const captura = (que) => join(salida, `finanzas-gasto${que ? '-' + que : ''}-${tema}-${tam}.png`)
  const seccion = page.locator('section[aria-labelledby="fin-movimientos"]')
  const conChip = (texto) =>
    seccion.locator('.mov-row').filter({ hasText: texto }).filter({ has: page.locator('.chip', { hasText: 'Anotado a mano' }) })
  try {
    // Lo que se espera sale de la fila sembrada y de la tarjeta, no del día del
    // calendario: lleva hora solo si se anotó el mismo día (en México) que su
    // fecha, y «Por pagar» la suma solo si es del primer periodo de la tarjeta.
    const enMx = (ms) => new Date(ms - 6 * 3600_000).toISOString().slice(0, 10)
    const filaSembrada = avisos(hoy).find((r) => r.$id === 'gasto-manual-demo')
    const fechaSembrada = filaSembrada.fecha
    const conHora = enMx(Date.parse(JSON.parse(filaSembrada.payload).manual.capturado)) === fechaSembrada
    const mpDemo = preferencias(hoy).finanzas.cuentas.find((c) => c.id === 'tarjeta-mp-demo')
    await abrir(page, 'finanzas')
    const sembrada = conChip('Tienda en línea Demo').first()
    await sembrada.waitFor({ timeout: 8000 })
    const fila = (await sembrada.innerText()).replace(/\s+/g, ' ')
    if (!fila.includes('Mercado Pago Demo')) problemas.push('la fila del gasto anotado a mano no dice la tarjeta elegida: ' + fila)
    if (/\bOtro\b/.test(fila)) problemas.push('la fila del gasto anotado a mano dice «Otro»: ' + fila)
    if (!(await sembrada.locator('.banco-insignia[data-banco="mp"]').count())) problemas.push('la fila del gasto anotado a mano no lleva la insignia de Mercado Pago')
    const horas = await sembrada.locator('.mov-hora').count()
    if (!conHora && horas) problemas.push('el gasto anotado otro día muestra la hora de captura')
    if (conHora && !horas) problemas.push('el gasto anotado el mismo día no muestra la hora de captura')
    await sembrada.scrollIntoViewIfNeeded()
    await sembrada.screenshot({ path: captura('fila') })

    // En el calendario, su día lista el gasto con la tarjeta elegida y «(a mano)».
    const etiqueta = new Date(fechaSembrada + 'T12:00:00Z').toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
    const cal = page.locator('section[aria-labelledby="fin-calendario"]')
    await cal.locator(`td[role="gridcell"][aria-label*="${etiqueta}"]`).first().click({ timeout: 5000 })
    const gastoCal = cal.locator('.cal-gastos li').filter({ hasText: 'Tienda en línea Demo' })
    if (!(await gastoCal.waitFor({ timeout: 5000 }).then(() => true, () => false))) problemas.push('el calendario no lista el gasto anotado a mano en su día')
    else {
      const t = (await gastoCal.innerText()).replace(/\s+/g, ' ')
      if (!t.includes('Mercado Pago Demo (a mano)')) problemas.push('el calendario no dice la tarjeta y «(a mano)» del gasto anotado: ' + t)
      if (!(await gastoCal.locator('.banco-insignia[data-banco="mp"]').count())) problemas.push('el calendario no lleva la insignia de Mercado Pago en el gasto anotado')
      await cal.locator('.cal-detalle').scrollIntoViewIfNeeded()
      await page.mouse.move(0, 0)
      await page.waitForTimeout(200)
      await cal.locator('.cal-detalle').screenshot({ path: captura('calendario') })
    }
    const nota = await cal.innerText()
    if (!nota.includes('salvo lo que anotes con «Agregar gasto»')) problemas.push('la nota del calendario no menciona «Agregar gasto»')

    // Agregar: primero un monto inválido, luego uno bueno.
    const agregar = seccion.getByRole('button', { name: 'Agregar gasto' })
    if (await agregar.isDisabled()) throw new Error('«Agregar gasto» está deshabilitado con cuentas y tarjetas')
    await agregar.click({ timeout: 5000 })
    const dialogo = page.getByRole('dialog', { name: 'Agregar gasto' })
    await dialogo.waitFor({ timeout: 5000 })
    const hoyMx = new Date(Date.now() - 6 * 3600_000).toISOString().slice(0, 10)
    const fecha = await dialogo.getByLabel('Fecha').inputValue()
    if (fecha !== hoyMx) problemas.push(`la fecha del gasto no es hoy por omisión: ${fecha} (hoy ${hoyMx})`)
    if ((await dialogo.getByLabel('Fecha').getAttribute('max')) !== hoyMx) problemas.push('la fecha del gasto permite días futuros')
    if (!(await dialogo.innerText()).includes('Para un gasto del que tu banco no avisó.')) problemas.push('el diálogo «Agregar gasto» no explica para qué es')
    await dialogo.getByLabel('Monto (MXN)').fill('1,5')
    await dialogo.getByLabel('Comercio o concepto').fill('Mercado Libre Demo')
    const categoria = await dialogo.getByLabel('Categoría').inputValue()
    if (categoria !== 'Compras en línea') problemas.push(`la categoría no se sugirió por el comercio: «${categoria}»`)
    await dialogo.getByLabel('Pagaste con').selectOption('tarjeta-mp-demo')
    const ayuda = (await dialogo.innerText()).replace(/\s+/g, ' ')
    // Antes del día 8, un gasto de hoy es de antes del primer corte de Mercado Pago Demo.
    if (antesDelPrimerCorte(mpDemo, hoyMx)) {
      if (!ayuda.includes(AYUDA_ANTES_DEL_PRIMER_CORTE)) problemas.push('el diálogo no dice que el gasto es de antes del primer corte: ' + ayuda)
      if (ayuda.includes('Entra en lo que pagas el')) problemas.push('el diálogo promete un pago que no suma el gasto: ' + ayuda)
    } else if (!/Entra en lo que pagas el \d{1,2} de [a-z]+ de \d{4}\./.test(ayuda) || limiteDelGasto(mpDemo, hoyMx) === null)
      problemas.push('el diálogo no dice en qué pago de la tarjeta entra el gasto: ' + ayuda)
    await page.waitForTimeout(200)
    await page.screenshot({ path: captura('') })
    const antes = estado.postsMovimientos
    await dialogo.getByRole('button', { name: 'Guardar', exact: true }).click()
    const alerta = await dialogo.getByRole('alert').innerText({ timeout: 3000 }).catch(() => '')
    if (!alerta) problemas.push('un monto inválido no se marcó en «Agregar gasto»')
    if (estado.postsMovimientos !== antes) problemas.push('un monto inválido llegó a guardarse')
    await dialogo.getByLabel('Monto (MXN)').fill('1,250.00')
    await dialogo.getByRole('button', { name: 'Guardar', exact: true }).click()
    await dialogo.waitFor({ state: 'hidden', timeout: 5000 })
    if (estado.postsMovimientos !== antes + 1) problemas.push(`«Agregar gasto» hizo ${estado.postsMovimientos - antes} POST (se esperaba 1)`)
    const post = estado.ultimoPost
    for (const p of ['read("user:usuario-demo")', 'update("user:usuario-demo")', 'delete("user:usuario-demo")'])
      if (!post?.permissions?.includes(p)) problemas.push(`el gasto anotado se creó sin ${p}: ${JSON.stringify(post?.permissions)}`)
    if (post?.data?.fuente !== 'manual' || post?.data?.fecha !== hoyMx) problemas.push('la fila del gasto anotado no trae fuente «manual» y la fecha: ' + JSON.stringify(post?.data))
    const aviso = await seccion.getByRole('status').filter({ hasText: 'Gasto anotado: $1,250.00 MXN en Mercado Libre Demo.' }).waitFor({ timeout: 5000 }).then(() => true, () => false)
    if (!aviso) problemas.push('tras anotar el gasto no salió «Gasto anotado: $1,250.00 MXN en Mercado Libre Demo.»')
    const nueva = conChip('Mercado Libre Demo').first()
    await nueva.waitFor({ timeout: 5000 })
    if (!(await nueva.innerText()).includes('$1,250.00')) problemas.push('la fila nueva no muestra $1,250.00')

    // Corregir desde el detalle.
    await nueva.click()
    const detalle = page.getByRole('dialog', { name: 'Gasto anotado a mano' })
    await detalle.waitFor({ timeout: 5000 })
    if (!/Anotado/.test(await detalle.locator('dl.mov-datos').innerText())) problemas.push('el detalle del gasto anotado no dice cuándo se anotó')
    if ((await detalle.getByLabel('Monto (MXN)').inputValue()) !== '1250.00') problemas.push('el detalle no trae el monto anotado')
    if ((await detalle.getByLabel('Pagaste con').inputValue()) !== 'tarjeta-mp-demo') problemas.push('el detalle no trae la tarjeta elegida')
    if (await detalle.getByRole('button', { name: 'Guardar y anotar otro' }).count()) problemas.push('el detalle de un gasto anotado ofrece «Guardar y anotar otro»')
    await page.waitForTimeout(200)
    await page.screenshot({ path: captura('editar') })
    const parches = estado.patchesMovimientos
    await detalle.getByLabel('Monto (MXN)').fill('1,300.00')
    await detalle.getByRole('button', { name: 'Guardar', exact: true }).click()
    await detalle.waitFor({ state: 'hidden', timeout: 5000 })
    if (estado.patchesMovimientos !== parches + 1) problemas.push('corregir el gasto anotado no llamó a PATCH .../movimientos/rows')
    await conChip('Mercado Libre Demo').filter({ hasText: '$1,300.00' }).first().waitFor({ timeout: 5000 })

    // Sin lo anotado para el corte, la cifra de Mercado Pago Demo es solo lo anotado a mano.
    const tarjetas = page.locator('section[aria-labelledby="fin-tarjetas"]').first()
    const mp = tarjetas.locator('li').filter({ hasText: 'Mercado Pago Demo' }).first()
    await mp.getByRole('button', { name: 'Anotar lo de mi próximo pago de Mercado Pago Demo' }).click({ timeout: 5000 })
    const pago = page.getByRole('dialog', { name: 'Próximo pago · Mercado Pago Demo' })
    await pago.waitFor({ timeout: 5000 })
    page.once('dialog', (d) => void d.accept())
    await pago.getByRole('button', { name: 'Quitar lo anotado' }).click()
    await pago.waitFor({ state: 'hidden', timeout: 5000 })
    // El periodo del primer corte empieza el día 8 del mes: antes, los gastos de hoy aún no entran.
    if (!antesDelPrimerCorte(mpDemo, hoyMx)) {
      const ok = await mp.filter({ hasText: 'Solo lo que anotaste a mano; puede faltar algo.' }).waitFor({ timeout: 5000 }).then(() => true, () => false)
      const texto = (await mp.innerText()).replace(/\s+/g, ' ')
      if (!ok) problemas.push('sin lo anotado, Mercado Pago Demo no dice «Solo lo que anotaste a mano»: ' + texto)
      // El recién anotado ($1,300.00) y el sembrado ($640.00) si es del periodo
      // (desde el día 8; el día 8 el sembrado es del 7 y no entra).
      const esperado = antesDelPrimerCorte(mpDemo, fechaSembrada) ? '$1,300.00' : '$1,940.00'
      if (!texto.includes('Pagar ~' + esperado)) problemas.push(`Mercado Pago Demo no suma sus gastos anotados a mano (${esperado}): ` + texto)
      if (!(await mp.locator('.chip', { hasText: /^estimado$/ }).count())) problemas.push('Mercado Pago Demo con gastos a mano no lleva el chip «estimado»')
      if (texto.includes('Sin monto:')) problemas.push('Mercado Pago Demo con gastos a mano sigue diciendo «Sin monto»')
    }
    await mp.scrollIntoViewIfNeeded()
    await page.waitForTimeout(200)
    await mp.screenshot({ path: captura('mp') })

    // Eliminar desde el detalle, con confirmación.
    await conChip('Mercado Libre Demo').first().click()
    await detalle.waitFor({ timeout: 5000 })
    const borrados = estado.deletesMovimientos
    const prefsAntes = estado.patchesPrefs
    page.once('dialog', (d) => void d.accept())
    await detalle.getByRole('button', { name: 'Eliminar gasto' }).click()
    await detalle.waitFor({ state: 'hidden', timeout: 5000 })
    if (estado.deletesMovimientos !== borrados + 1) problemas.push('«Eliminar gasto» no llamó a DELETE .../movimientos/rows')
    // Sin compra a meses ligada (tampoco en lo guardado), no se escriben las prefs.
    if (estado.patchesPrefs !== prefsAntes) problemas.push(`eliminar un gasto sin compra a meses hizo ${estado.patchesPrefs - prefsAntes} PATCH de prefs (se esperaba 0)`)
    const fuera = await conChip('Mercado Libre Demo').first().waitFor({ state: 'detached', timeout: 5000 }).then(() => true, () => false)
    if (!fuera) problemas.push('tras eliminarlo, el gasto anotado sigue en la lista')
    console.log(`ok ${captura('')} (gasto anotado a mano)`)
  } catch (e) {
    problemas.push('no se pudo revisar «Agregar gasto»: ' + String(e.message).split('\n')[0])
  }
}

// «Guardar y anotar otro» en el diálogo «Agregar gasto» ya abierto: anota dos
// gastos seguidos con Débito Demo (una cuenta: no cambia ninguna cifra de
// tarjetas) y la fecha de ayer. Tras el primero el diálogo sigue abierto con
// «Gasto anotado …», la misma cuenta y fecha, lo demás vacío y el foco en
// Monto; el segundo se guarda con «Guardar» y cierra. Dos POST con ids
// distintos. Captura el diálogo tras el primero en `archivo`. Devuelve la fecha usada.
async function anotarDosSeguidos(page, estado, archivo, problemas) {
  const dialogo = page.getByRole('dialog', { name: 'Agregar gasto' })
  await dialogo.waitFor({ timeout: 5000 })
  const ayer = new Date(Date.now() - 6 * 3600_000 - 86_400_000).toISOString().slice(0, 10)
  const antes = estado.postsMovimientos
  await dialogo.getByLabel('Monto (MXN)').fill('250.00')
  await dialogo.getByLabel('Comercio o concepto').fill('Papelería Demo')
  await dialogo.getByLabel('Pagaste con').selectOption('debito-demo')
  await dialogo.getByLabel('Fecha').fill(ayer)
  // La región que anuncia «Gasto anotado …» ya está montada y vacía antes del
  // primer guardado (un lector de pantalla no anuncia una que aparece llena).
  // (La otra región role=status, «Quité "a meses"», también está montada y vacía.)
  const region = dialogo.locator('.gasto-otro[role="status"]')
  const regiones = await region.count()
  if (regiones !== 1) problemas.push(`antes de «Guardar y anotar otro» el diálogo tiene ${regiones} regiones «Gasto anotado» role=status (se esperaba 1, vacía)`)
  else if ((await region.textContent()).trim() !== '') problemas.push('antes de «Guardar y anotar otro» la región role=status no está vacía')
  const llenas = await dialogo.locator('[role="status"]').evaluateAll((xs) => xs.filter((x) => x.textContent.trim() !== '').length)
  if (llenas) problemas.push(`antes de «Guardar y anotar otro» hay ${llenas} regiones role=status con texto`)
  await dialogo.getByRole('button', { name: 'Guardar y anotar otro' }).click()
  const ok = await dialogo
    .getByRole('status')
    .filter({ hasText: 'Gasto anotado: $250.00 MXN en Papelería Demo.' })
    .waitFor({ timeout: 5000 })
    .then(() => true, () => false)
  if (!ok) problemas.push('tras «Guardar y anotar otro» el diálogo no dice «Gasto anotado: $250.00 MXN en Papelería Demo.»')
  if (estado.postsMovimientos !== antes + 1) problemas.push(`«Guardar y anotar otro» hizo ${estado.postsMovimientos - antes} POST (se esperaba 1)`)
  const primero = estado.ultimoPost?.rowId
  if (!(await dialogo.isVisible())) problemas.push('«Guardar y anotar otro» cerró el diálogo')
  const valor = (etiqueta) => dialogo.getByLabel(etiqueta).inputValue()
  if ((await valor('Monto (MXN)')) !== '') problemas.push('tras «Guardar y anotar otro» el monto no quedó vacío')
  if ((await valor('Comercio o concepto')) !== '') problemas.push('tras «Guardar y anotar otro» el comercio no quedó vacío')
  if ((await valor('Categoría')) !== '') problemas.push('tras «Guardar y anotar otro» la categoría no quedó vacía')
  if ((await valor('Nota (opcional)')) !== '') problemas.push('tras «Guardar y anotar otro» la nota no quedó vacía')
  if ((await valor('Pagaste con')) !== 'debito-demo') problemas.push('tras «Guardar y anotar otro» no se conservó la cuenta')
  if ((await valor('Fecha')) !== ayer) problemas.push('tras «Guardar y anotar otro» no se conservó la fecha')
  const enMonto = await dialogo.getByLabel('Monto (MXN)').evaluate((el) => el === document.activeElement)
  if (!enMonto) problemas.push('tras «Guardar y anotar otro» el foco no quedó en Monto')
  if (!(await dialogo.getByRole('button', { name: 'Cerrar', exact: true }).count())) problemas.push('tras anotar uno, «Cancelar» no dice «Cerrar»')
  await page.waitForTimeout(200)
  await page.screenshot({ path: archivo })
  // El segundo, con «Guardar»: la categoría vuelve a seguir al comercio.
  await dialogo.getByLabel('Monto (MXN)').fill('89.50')
  await dialogo.getByLabel('Comercio o concepto').fill('Café Demo')
  await dialogo.getByRole('button', { name: 'Guardar', exact: true }).click()
  await dialogo.waitFor({ state: 'hidden', timeout: 5000 })
  if (estado.postsMovimientos !== antes + 2) problemas.push(`anotar dos seguidos hizo ${estado.postsMovimientos - antes} POST (se esperaban 2)`)
  const segundo = estado.ultimoPost?.rowId
  if (!primero || !segundo || primero === segundo) problemas.push(`los dos gastos seguidos no llevan ids distintos: ${primero} y ${segundo}`)
  if (estado.ultimoPost?.data?.fecha !== ayer) problemas.push('el segundo gasto no conservó la fecha del primero')
  const manual = JSON.parse(estado.ultimoPost?.data?.payload ?? '{}').manual
  if (manual?.cuentaId !== 'debito-demo') problemas.push('el segundo gasto no conservó la cuenta del primero')
  if (manual?.categoria !== categoriaDe('Café Demo')) problemas.push(`la categoría del segundo gasto no siguió al comercio: «${manual?.categoria}»`)
  return ayer
}

const ANOTADOS_DOS = 'Anotaste 2 gastos. El último: $89.50 MXN en Café Demo.'

// Inicio: «Agregar gasto» (primary) junto al saludo, visible sin hacer scroll;
// dos gastos seguidos dejan el aviso y «Tarjetas por pagar» vuelve a leer los
// avisos. Capturas `inicio-gasto-otro-*` (el diálogo) e `inicio-gasto-anotado-*`.
async function revisarGastoInicio(page, estado, salida, tema, tam, problemas) {
  try {
    await page.evaluate(() => window.scrollTo(0, 0))
    const boton = page.locator('.inicio-head').getByRole('button', { name: 'Agregar gasto' })
    await boton.waitFor({ timeout: 5000 })
    const caja = await boton.boundingBox()
    const { width: ancho, height: alto } = page.viewportSize()
    if (!caja || caja.y < 0 || caja.y + caja.height > alto || caja.x + caja.width > ancho)
      problemas.push('en Inicio «Agregar gasto» no se ve sin hacer scroll')
    if (!(await boton.evaluate((el) => el.classList.contains('primary')))) problemas.push('en Inicio «Agregar gasto» no es primary')
    const lecturas = estado.getsMovimientos
    await boton.click()
    await anotarDosSeguidos(page, estado, join(salida, `inicio-gasto-otro-${tema}-${tam}.png`), problemas)
    const aviso = await page.locator('.inicio > p[role="status"]').filter({ hasText: ANOTADOS_DOS }).waitFor({ timeout: 5000 }).then(() => true, () => false)
    if (!aviso) problemas.push(`Inicio no avisó «${ANOTADOS_DOS}»`)
    await page.waitForTimeout(400)
    if (estado.getsMovimientos <= lecturas) problemas.push('tras anotar desde Inicio, «Tarjetas por pagar» no volvió a leer los avisos')
    const archivo = join(salida, `inicio-gasto-anotado-${tema}-${tam}.png`)
    await page.screenshot({ path: archivo })
    console.log(`ok ${archivo} (gasto desde Inicio)`)
  } catch (e) {
    problemas.push('no se pudo revisar «Agregar gasto» en Inicio: ' + String(e.message).split('\n')[0])
  }
}

// Finanzas: «Agregar gasto» (primary) antes de «Actualizar saldos» (secondary)
// en el título; dos gastos seguidos dejan el aviso arriba y recargan los avisos
// de la página y la lista Movimientos. Capturas `finanzas-titulo-*`,
// `finanzas-gasto-titulo-otro-*` (el diálogo) y `finanzas-gasto-titulo-anotado-*`.
async function revisarGastoTitulo(page, estado, salida, tema, tam, problemas) {
  try {
    await page.evaluate(() => window.scrollTo(0, 0))
    const titulo = page.locator('.fin-title')
    const botones = await titulo.locator('button').evaluateAll((bs) => bs.map((b) => [b.textContent.trim(), b.className]))
    if (botones.map(([t]) => t).join(' | ') !== 'Agregar gasto | Actualizar saldos')
      problemas.push('el título de Finanzas no lleva «Agregar gasto» y luego «Actualizar saldos»: ' + JSON.stringify(botones))
    else if (botones[0][1] !== 'primary' || botones[1][1] !== 'secondary')
      problemas.push('en el título de Finanzas «Agregar gasto» no es primary o «Actualizar saldos» no es secondary: ' + JSON.stringify(botones))
    const caja = await titulo.boundingBox()
    if (!caja || caja.x + caja.width > page.viewportSize().width + 1) problemas.push('el título de Finanzas se sale de la pantalla')
    await titulo.screenshot({ path: join(salida, `finanzas-titulo-${tema}-${tam}.png`) })
    const lecturas = estado.getsMovimientos
    await titulo.getByRole('button', { name: 'Agregar gasto' }).click()
    const ayer = await anotarDosSeguidos(page, estado, join(salida, `finanzas-gasto-titulo-otro-${tema}-${tam}.png`), problemas)
    const aviso = await page.locator('.finanzas > p[role="status"]').filter({ hasText: ANOTADOS_DOS }).waitFor({ timeout: 5000 }).then(() => true, () => false)
    if (!aviso) problemas.push(`Finanzas no avisó «${ANOTADOS_DOS}»`)
    // Los avisos de la página (13 meses) y la lista Movimientos (su mes): dos lecturas al menos.
    await page.waitForTimeout(600)
    if (estado.getsMovimientos < lecturas + 2)
      problemas.push(`tras anotar desde el título, Finanzas leyó los avisos ${estado.getsMovimientos - lecturas} veces (se esperaban 2 o más)`)
    const hoyMx = new Date(Date.now() - 6 * 3600_000).toISOString().slice(0, 10)
    if (ayer.slice(0, 7) === hoyMx.slice(0, 7)) {
      const lista = page.locator('section[aria-labelledby="fin-movimientos"] .mov-row')
      for (const c of ['Papelería Demo', 'Café Demo']) {
        const fila = await lista.filter({ hasText: c }).first().waitFor({ timeout: 5000 }).then(() => true, () => false)
        if (!fila) problemas.push(`tras anotar desde el título, Movimientos no lista «${c}»`)
      }
    }
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.waitForTimeout(200)
    const archivo = join(salida, `finanzas-gasto-titulo-anotado-${tema}-${tam}.png`)
    await page.screenshot({ path: archivo })
    // Un solo «Gasto anotado» a la vez: el de la lista (de un gasto anterior) se quitó.
    const avisosGasto = page.locator('.finanzas [role="status"]').filter({ hasText: /Gasto anotado|Anotaste/ })
    if ((await avisosGasto.count()) !== 1) problemas.push(`tras anotar desde el título hay ${await avisosGasto.count()} avisos «Gasto anotado» (se esperaba 1)`)
    // Anotar otro desde la lista deja viejo el aviso del título: se quita.
    const seccion = page.locator('section[aria-labelledby="fin-movimientos"]')
    await seccion.getByRole('button', { name: 'Agregar gasto' }).click()
    const dialogo = page.getByRole('dialog', { name: 'Agregar gasto' })
    await dialogo.getByLabel('Monto (MXN)').fill('40.00')
    await dialogo.getByLabel('Comercio o concepto').fill('Kiosco Demo')
    await dialogo.getByLabel('Pagaste con').selectOption('debito-demo')
    await dialogo.getByLabel('Fecha').fill(ayer)
    await dialogo.getByRole('button', { name: 'Guardar', exact: true }).click()
    await dialogo.waitFor({ state: 'hidden', timeout: 5000 })
    const deLista = await seccion.getByRole('status').filter({ hasText: 'Gasto anotado: $40.00 MXN en Kiosco Demo.' }).waitFor({ timeout: 5000 }).then(() => true, () => false)
    if (!deLista) problemas.push('tras anotar desde la lista no salió «Gasto anotado: $40.00 MXN en Kiosco Demo.»')
    if (await page.locator('.finanzas > p[role="status"]').filter({ hasText: /Gasto anotado|Anotaste/ }).count())
      problemas.push('tras anotar desde la lista sigue el aviso «Gasto anotado» del título')
    console.log(`ok ${archivo} (gasto desde el título de Finanzas)`)
  } catch (e) {
    problemas.push('no se pudo revisar «Agregar gasto» en el título de Finanzas: ' + String(e.message).split('\n')[0])
  }
}

// Las compras a meses de una tarjeta en lo guardado (prefs del mock).
const msiGuardadas = (estado, tarjetaId) =>
  estado.prefs().finanzas.cuentas.find((c) => c.id === tarjetaId)?.msi ?? []
// «Pagar ~$X» (o «Pagar $X») de una fila de tarjeta, en centavos; null sin cifra.
const centavosDe = (texto) => {
  const m = texto.replace(/\s+/g, ' ').match(/Pagar ~?\$([\d,]+)\.(\d\d)/)
  return m ? Number(m[1].replace(/,/g, '')) * 100 + Number(m[2]) : null
}

// «¿A meses?» al agregar un gasto con Mercado Pago Demo: con débito el campo no
// sale (y se quita con aviso al pasar de tarjeta a débito); «Con intereses»
// pide la mensualidad (role=alert, nada se guarda) y muestra en vivo
// «6 mensualidades de $230.00 · total $1,380.00 · intereses $180.00» y el corte
// de la primera. Al guardar: 1 POST de la fila + 1 PATCH de prefs con la
// compra ligada (`movimientoId` = id del gasto); «Pagar ~$X» de la tarjeta sube
// solo la mensualidad ($230.00, no $1,200.00) y su fila en «Debo» dice
// «Faltan $1,380.00 en mensualidades; de eso ~$180.00 son intereses». El
// detalle la precarga y «De contado» la quita (con confirmación).
// Capturas `finanzas-gasto-meses-*` (diálogo), `finanzas-debo-intereses-*`,
// `finanzas-msi-intereses-*` («Compras a meses») y `finanzas-gasto-meses-editar-*`.
async function revisarGastoAMeses(page, estado, salida, tema, tam, problemas) {
  const captura = (que) => join(salida, `finanzas-${que}-${tema}-${tam}.png`)
  const seccion = page.locator('section[aria-labelledby="fin-movimientos"]')
  const tarjetas = page.locator('section[aria-labelledby="fin-tarjetas"]').first()
  const mp = tarjetas.locator('li').filter({ hasText: 'Mercado Pago Demo' }).first()
  try {
    await page.evaluate(() => window.scrollTo(0, 0))
    await mp.waitFor({ timeout: 8000 })
    const antesPagar = centavosDe(await mp.innerText()) ?? 0
    await seccion.getByRole('button', { name: 'Agregar gasto' }).click({ timeout: 5000 })
    const dialogo = page.getByRole('dialog', { name: 'Agregar gasto' })
    await dialogo.waitFor({ timeout: 5000 })
    await dialogo.getByLabel('Monto (MXN)').fill('1,200.00')
    await dialogo.getByLabel('Comercio o concepto').fill('Bici Demo')
    const grupo = dialogo.getByRole('group', { name: '¿A meses?' })
    await dialogo.getByLabel('Pagaste con').selectOption('debito-demo')
    if (await grupo.count()) problemas.push('con una cuenta de débito sale «¿A meses?»')
    await dialogo.getByLabel('Pagaste con').selectOption('tarjeta-mp-demo')
    await grupo.waitFor({ timeout: 3000 })
    if (!(await grupo.getByLabel('De contado').isChecked())) problemas.push('«¿A meses?» no empieza en «De contado»')
    // Las regiones vivas ya están montadas (vacías y sin display:none) antes de
    // llenarse: si se insertan con su texto, el lector de pantalla puede no anunciarlas.
    const vivo = dialogo.locator('.resumen-meses[aria-live="polite"]')
    if ((await vivo.count()) !== 1 || (await vivo.evaluate((el) => getComputedStyle(el).display)) === 'none')
      problemas.push('el texto en vivo de «¿A meses?» no está montado (ni en el árbol de accesibilidad) antes de elegir los meses')
    if ((await dialogo.locator('.meses-quitado[role="status"]').count()) !== 1)
      problemas.push('la región «Quité «a meses»» no está montada antes de llenarse')
    // Con meses y luego débito: se quita y se avisa con texto.
    await grupo.getByLabel('Sin intereses').check()
    await dialogo.getByLabel('Pagaste con').selectOption('debito-demo')
    const quitado = await dialogo.getByRole('status').filter({ hasText: 'Quité «a meses»' }).waitFor({ timeout: 3000 }).then(() => true, () => false)
    if (!quitado) problemas.push('al pasar de tarjeta a débito con meses elegidos no se avisó que se quitó «a meses»')
    await dialogo.getByLabel('Pagaste con').selectOption('tarjeta-mp-demo')
    await grupo.getByLabel('Con intereses').check()
    await dialogo.getByLabel(/^Meses/).selectOption('6')
    const antesPost = estado.postsMovimientos
    const antesPrefs = estado.patchesPrefs
    // Sin mensualidad con intereses: error con role=alert y nada guardado.
    await dialogo.getByRole('button', { name: 'Guardar', exact: true }).click()
    const alerta = await dialogo.getByRole('alert').innerText({ timeout: 3000 }).catch(() => '')
    if (!alerta.includes('Con intereses, anota la mensualidad que te da el banco.')) problemas.push('con intereses y sin mensualidad no se marcó el error: ' + alerta)
    if (estado.postsMovimientos !== antesPost || estado.patchesPrefs !== antesPrefs) problemas.push('con intereses y sin mensualidad algo se guardó')
    // Con la mensualidad escrita pero corta, el texto en vivo dice el problema real (no «Anota la mensualidad»).
    await dialogo.getByLabel(/^Mensualidad/).fill('100')
    const corto = (await dialogo.locator('.resumen-meses').innerText()).trim()
    if (corto !== 'Con intereses, las mensualidades deben sumar al menos el precio.')
      problemas.push('con la mensualidad escrita y corta, el texto en vivo no dice el problema: ' + corto)
    await dialogo.getByLabel(/^Mensualidad/).fill('230')
    const texto = (await dialogo.innerText()).replace(/\s+/g, ' ')
    if (!texto.includes('6 mensualidades de $230.00 · total $1,380.00 · intereses $180.00'))
      problemas.push('el diálogo no muestra en vivo «6 mensualidades de $230.00 · total $1,380.00 · intereses $180.00»: ' + texto.slice(0, 400))
    if (!texto.includes('La que te da el banco, ya con intereses.')) problemas.push('la mensualidad con intereses no dice «La que te da el banco, ya con intereses»')
    if (!/La primera mensualidad cae en el corte de [a-záéíóú]+ de \d{4}/.test(texto)) problemas.push('el diálogo no dice en qué corte cae la primera mensualidad: ' + texto.slice(0, 400))
    await dialogo.locator('.resumen-meses').evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await page.waitForTimeout(200)
    await page.screenshot({ path: captura('gasto-meses') })
    await dialogo.getByRole('button', { name: 'Guardar', exact: true }).click()
    await dialogo.waitFor({ state: 'hidden', timeout: 8000 })
    if (estado.postsMovimientos !== antesPost + 1) problemas.push(`el gasto a meses hizo ${estado.postsMovimientos - antesPost} POST de fila (se esperaba 1)`)
    if (estado.patchesPrefs !== antesPrefs + 1) problemas.push(`el gasto a meses hizo ${estado.patchesPrefs - antesPrefs} PATCH de prefs (se esperaba 1)`)
    const id = estado.ultimoPost?.rowId
    const ligadas = msiGuardadas(estado, 'tarjeta-mp-demo').filter((m) => m.movimientoId === id)
    if (!id || ligadas.length !== 1) problemas.push(`la compra a meses no quedó ligada una vez al gasto ${id}: ` + JSON.stringify(msiGuardadas(estado, 'tarjeta-mp-demo')))
    else {
      const m = ligadas[0]
      if (!m.intereses || m.meses !== 6 || m.monto !== '1200.00' || m.mensualidad !== '230' || m.concepto !== 'Bici Demo')
        problemas.push('la compra a meses guardada no es la del gasto: ' + JSON.stringify(m))
    }
    // «Pagar ~$X» suma solo la mensualidad.
    const subio = await page
      .waitForFunction(
        ([antes]) => {
          const li = [...document.querySelectorAll('section[aria-labelledby="fin-tarjetas"] li')].find((x) => x.innerText.includes('Mercado Pago Demo'))
          const m = li?.innerText.replace(/\s+/g, ' ').match(/Pagar ~?\$([\d,]+)\.(\d\d)/)
          return !!m && Number(m[1].replace(/,/g, '')) * 100 + Number(m[2]) !== antes
        },
        [antesPagar],
        { timeout: 8000 },
      )
      .then(() => true, () => false)
    const despues = centavosDe(await mp.innerText())
    if (!subio || despues - antesPagar !== 23000)
      problemas.push(`«Pagar ~$X» de Mercado Pago Demo pasó de ${antesPagar / 100} a ${despues / 100}: debía subir solo la mensualidad ($230.00)`)
    // La fila en «Debo» con la línea de intereses (aparte de «de eso»).
    await abrirDeuda(page)
    const fila = page.locator('#fin-debo-tarjetas li').filter({ hasText: 'Mercado Pago Demo' }).first()
    const lineaDebo = (await fila.innerText({ timeout: 5000 })).replace(/\s+/g, ' ')
    if (!/Faltan \$1,380\.00( MXN)? en mensualidades; de eso ~\$180\.00( MXN)? son intereses/.test(lineaDebo))
      problemas.push('la fila de Mercado Pago Demo en «Debo» no dice «Faltan $1,380.00 en mensualidades; de eso ~$180.00 son intereses»: ' + lineaDebo)
    if (lineaDebo.includes('a meses por facturar')) problemas.push('la compra con intereses entró en «de eso, $X a meses por facturar»')
    await fila.scrollIntoViewIfNeeded()
    await page.waitForTimeout(200)
    await fila.screenshot({ path: captura('debo-intereses') })
    // «Compras a meses» de la tarjeta: la compra con su total e intereses, con texto.
    await fila.getByRole('button', { name: 'Compras a meses (1)' }).click({ timeout: 5000 })
    const lista = page.getByRole('dialog', { name: 'Compras a meses · Mercado Pago Demo' })
    await lista.waitFor({ timeout: 5000 })
    const item = (await lista.locator('li').filter({ hasText: 'Bici Demo' }).innerText()).replace(/\s+/g, ' ')
    if (!/Con intereses · total \$1,380\.00( MXN)? · intereses \$180\.00( MXN)?/.test(item))
      problemas.push('«Compras a meses» no dice «Con intereses · total $1,380.00 · intereses $180.00»: ' + item)
    if (!/Faltan \$1,380\.00( MXN)? en mensualidades; de eso ~\$180\.00( MXN)? son intereses/.test(item))
      problemas.push('«Compras a meses» no dice lo que falta de la compra con intereses: ' + item)
    await page.waitForTimeout(200)
    await page.screenshot({ path: captura('msi-intereses') })
    await lista.getByRole('button', { name: 'Cerrar' }).last().click()
    await lista.waitFor({ state: 'hidden', timeout: 5000 })
    // El detalle la precarga; «De contado» la quita con confirmación.
    const nueva = seccion.locator('.mov-row').filter({ hasText: 'Bici Demo' }).first()
    await nueva.click({ timeout: 5000 })
    const detalle = page.getByRole('dialog', { name: 'Gasto anotado a mano' })
    await detalle.waitFor({ timeout: 5000 })
    const grupoDetalle = detalle.getByRole('group', { name: '¿A meses?' })
    if (!(await grupoDetalle.getByLabel('Con intereses').isChecked())) problemas.push('el detalle no precarga «Con intereses»')
    if ((await detalle.getByLabel(/^Mensualidad/).inputValue()) !== '230') problemas.push('el detalle no precarga la mensualidad')
    await detalle.locator('.resumen-meses').evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await page.waitForTimeout(200)
    await page.screenshot({ path: captura('gasto-meses-editar') })
    await grupoDetalle.getByLabel('De contado').check()
    let confirmado = ''
    page.once('dialog', (d) => {
      confirmado = d.message()
      void d.accept()
    })
    await detalle.getByRole('button', { name: 'Guardar', exact: true }).click()
    await detalle.waitFor({ state: 'hidden', timeout: 8000 })
    if (!confirmado.includes('dejará de ser a meses')) problemas.push('pasar a «De contado» no pidió confirmación: ' + confirmado)
    if (msiGuardadas(estado, 'tarjeta-mp-demo').some((m) => m.movimientoId === id)) problemas.push('«De contado» no quitó la compra a meses ligada')
    // Otra sesión lo puso a meses y esta pestaña no lo sabe: eliminar el gasto borra también esa compra.
    estado.cambiarPrefs((p) => {
      const t = p.finanzas.cuentas.find((c) => c.id === 'tarjeta-mp-demo')
      t.msi = [...(t.msi ?? []), { id: 'msi-otra-sesion', concepto: 'Bici Demo', monto: '1200.00', meses: 3, fecha: hoyTexto, primerMes: hoyTexto.slice(0, 7), movimientoId: id }]
      return p
    })
    await nueva.click({ timeout: 5000 })
    await detalle.waitFor({ timeout: 5000 })
    page.once('dialog', (d) => void d.accept())
    await detalle.getByRole('button', { name: 'Eliminar gasto' }).click()
    await detalle.waitFor({ state: 'hidden', timeout: 8000 })
    if (msiGuardadas(estado, 'tarjeta-mp-demo').some((m) => m.movimientoId === id))
      problemas.push('eliminar un gasto que otra sesión puso a meses dejó su compra a meses (sigue sumando su mensualidad)')
    console.log(`ok ${captura('gasto-meses')} (gasto a meses con intereses)`)
  } catch (e) {
    problemas.push('no se pudo revisar «¿A meses?» en «Agregar gasto»: ' + String(e.message).split('\n')[0])
  }
}

// «Fue a meses» en el detalle de un aviso de compra con tarjeta (Nu Demo, mes
// anterior): el formulario sale precargado y ligado al aviso, en su tarjeta;
// al guardar el detalle dice «A meses: 3 × ~$X (sin intereses)» y ofrece
// «Editar compra a meses». Un gasto desde la cuenta (pago de CFE) no ofrece el
// botón. Captura `finanzas-fue-a-meses-*` (el detalle con el botón).
async function revisarFueAMeses(page, estado, salida, tema, tam, problemas) {
  const archivo = join(salida, `finanzas-fue-a-meses-${tema}-${tam}.png`)
  const seccion = page.locator('section[aria-labelledby="fin-movimientos"]')
  const dialogo = page.getByRole('dialog', { name: 'Movimiento' })
  try {
    await seccion.getByRole('button', { name: 'Mes anterior' }).click({ timeout: 5000 })
    const fila = avisoDeGasto(page).filter({ hasText: /restaurante demo/i }).first()
    await fila.click({ timeout: 8000 })
    await dialogo.waitFor({ timeout: 5000 })
    const boton = dialogo.getByRole('button', { name: 'Fue a meses' })
    await boton.waitFor({ timeout: 3000 })
    await page.waitForTimeout(200)
    await page.screenshot({ path: archivo })
    await boton.click()
    const form = page.getByRole('dialog', { name: 'Agregar compra a meses' })
    await form.waitFor({ timeout: 5000 })
    if ((await form.getByLabel('Precio de la compra (MXN)').inputValue()) !== '320.00') problemas.push('«Fue a meses» no precarga el monto del aviso')
    if (!/restaurante demo/i.test(await form.getByLabel('Concepto').inputValue())) problemas.push('«Fue a meses» no precarga el comercio como concepto')
    if (await form.getByLabel('Tarjeta').count()) problemas.push('«Fue a meses» pide la tarjeta aunque el aviso es de Nu Demo (terminación 1111)')
    if (!(await form.innerText()).includes('Ligada a:')) problemas.push('«Fue a meses» no dice a qué gasto queda ligada')
    await form.getByLabel(/^Meses/).selectOption('3')
    const antes = estado.patchesPrefs
    await form.getByRole('button', { name: 'Guardar' }).click()
    await dialogo.waitFor({ timeout: 5000 })
    // $320 / 3: la última mensualidad se ajusta, así que la cifra lleva «~».
    const resumen = await dialogo.getByText(/^A meses: 3 × ~\$106\.66 \(sin intereses\)$/).waitFor({ timeout: 5000 }).then(() => true, () => false)
    if (!resumen) problemas.push('tras «Fue a meses» el detalle no dice «A meses: 3 × ~$106.66 (sin intereses)»')
    if (!(await dialogo.getByRole('button', { name: 'Editar compra a meses' }).count())) problemas.push('tras «Fue a meses» el detalle no ofrece «Editar compra a meses»')
    if (estado.patchesPrefs !== antes + 1) problemas.push(`«Fue a meses» hizo ${estado.patchesPrefs - antes} PATCH de prefs (se esperaba 1)`)
    const ligada = msiGuardadas(estado, 'tarjeta-nu-demo').filter((m) => /^aviso-demo-/.test(m.movimientoId ?? ''))
    if (ligada.length !== 1) problemas.push('«Fue a meses» no dejó una compra ligada al aviso en Nu Demo: ' + JSON.stringify(msiGuardadas(estado, 'tarjeta-nu-demo')))
    await dialogo.getByRole('button', { name: 'Cancelar' }).click()
    await dialogo.waitFor({ state: 'hidden', timeout: 5000 })
    // Un gasto pagado desde la cuenta (no con tarjeta) no ofrece «Fue a meses».
    await avisoDeGasto(page).filter({ hasText: /cfe/i }).first().click({ timeout: 5000 })
    await dialogo.waitFor({ timeout: 5000 })
    if (await dialogo.getByRole('button', { name: 'Fue a meses' }).count()) problemas.push('un gasto desde la cuenta (CFE) ofrece «Fue a meses»')
    await dialogo.getByRole('button', { name: 'Cancelar' }).click()
    await dialogo.waitFor({ state: 'hidden', timeout: 5000 })
    console.log(`ok ${archivo} (fue a meses)`)
  } catch (e) {
    problemas.push('no se pudo revisar «Fue a meses»: ' + String(e.message).split('\n')[0])
  }
}

// Inicio, sin haber abierto Finanzas: un gasto a meses con intereses se guarda
// por la cola de Finanzas con App como base (nada de «Cola sin vista
// conectada»). La primera vez PATCH /account/prefs falla: el diálogo dice que
// el gasto sí se guardó y «Reintentar la compra a meses» guarda solo las prefs
// (captura `inicio-gasto-meses-reintentar-*`). Al final, 1 POST + 1 PATCH, la
// compra ligada una vez y «Tarjetas por pagar» recalculado sin recargar.
async function revisarAMesesInicio(page, estado, salida, tema, tam, problemas) {
  try {
    await page.evaluate(() => window.scrollTo(0, 0))
    const seccion = page.locator('section[aria-labelledby="inicio-tarjetas"]').first()
    await seccion.locator('.por-pagar').first().waitFor({ timeout: 8000 })
    const antesTexto = (await seccion.innerText()).replace(/\s+/g, ' ')
    await page.locator('.inicio-head').getByRole('button', { name: 'Agregar gasto' }).click({ timeout: 5000 })
    const dialogo = page.getByRole('dialog', { name: 'Agregar gasto' })
    await dialogo.waitFor({ timeout: 5000 })
    await dialogo.getByLabel('Monto (MXN)').fill('1,200.00')
    await dialogo.getByLabel('Comercio o concepto').fill('Bici Demo')
    await dialogo.getByLabel('Pagaste con').selectOption('tarjeta-mp-demo')
    const grupo = dialogo.getByRole('group', { name: '¿A meses?' })
    await grupo.getByLabel('Con intereses').check()
    await dialogo.getByLabel(/^Meses/).selectOption('6')
    await dialogo.getByLabel(/^Mensualidad/).fill('230')
    const antesPost = estado.postsMovimientos
    const antesPrefs = estado.patchesPrefs
    // Primero las prefs fallan: el gasto queda guardado, se dice, y se reintenta solo la compra a meses.
    const problemasAntes = problemas.length
    estado.fallarPrefs = true
    await dialogo.getByRole('button', { name: 'Guardar', exact: true }).click()
    const reintentar = dialogo.getByRole('button', { name: 'Reintentar la compra a meses' })
    await reintentar.waitFor({ timeout: 8000 })
    estado.fallarPrefs = false
    const alerta = await dialogo.getByRole('alert').innerText().catch(() => '')
    if (alerta !== `El gasto se guardó, pero no pude guardar la compra a meses: ${FALLA_PREFS}`)
      problemas.push('con las prefs fallando el diálogo no dijo que el gasto sí se guardó: ' + alerta)
    if (estado.postsMovimientos !== antesPost + 1) problemas.push(`con las prefs fallando se hicieron ${estado.postsMovimientos - antesPost} POST de fila (se esperaba 1)`)
    // El 500 simulado de PATCH /account/prefs queda en la consola: es esperado.
    const i500 = problemas.findIndex((p, i) => i >= problemasAntes && /^console\.error: .*status of 500/.test(p))
    if (i500 >= 0) problemas.splice(i500, 1)
    await page.waitForTimeout(200)
    await page.screenshot({ path: join(salida, `inicio-gasto-meses-reintentar-${tema}-${tam}.png`) })
    await reintentar.click()
    const cerrado = await dialogo.waitFor({ state: 'hidden', timeout: 8000 }).then(() => true, () => false)
    if (!cerrado) problemas.push('desde Inicio el gasto a meses no se guardó: ' + (await dialogo.getByRole('alert').innerText().catch(() => '')))
    if (estado.postsMovimientos !== antesPost + 1 || estado.patchesPrefs !== antesPrefs + 1)
      problemas.push(`desde Inicio el gasto a meses (con un reintento) hizo ${estado.postsMovimientos - antesPost} POST y ${estado.patchesPrefs - antesPrefs} PATCH de prefs (se esperaba 1 y 1)`)
    const id = estado.ultimoPost?.rowId
    if (msiGuardadas(estado, 'tarjeta-mp-demo').filter((m) => m.movimientoId === id).length !== 1)
      problemas.push('desde Inicio la compra a meses no quedó ligada al gasto')
    const cambio = await page
      .waitForFunction(
        (antes) => {
          const s = document.querySelector('section[aria-labelledby="inicio-tarjetas"]')
          return !!s && s.innerText.replace(/\s+/g, ' ') !== antes
        },
        antesTexto,
        { timeout: 8000 },
      )
      .then(() => true, () => false)
    if (!cambio) problemas.push('tras el gasto a meses desde Inicio, «Tarjetas por pagar» no cambió sin recargar')
    console.log('ok gasto a meses desde Inicio')
  } catch (e) {
    problemas.push('no se pudo revisar el gasto a meses desde Inicio: ' + String(e.message).split('\n')[0])
  }
}

// Inicio: la tarjeta del gasto a meses se borra en otra sesión antes de
// guardar. La fila sí se guarda (1 POST); el diálogo lo dice, no ofrece un
// «Reintentar la compra a meses» que no puede hacer ni se cierra como si todo
// hubiera salido bien; «Cerrar» sí lo cierra.
async function revisarAMesesTarjetaBorrada(page, estado, problemas) {
  try {
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.locator('.inicio-head').getByRole('button', { name: 'Agregar gasto' }).click({ timeout: 5000 })
    const dialogo = page.getByRole('dialog', { name: 'Agregar gasto' })
    await dialogo.waitFor({ timeout: 5000 })
    await dialogo.getByLabel('Monto (MXN)').fill('600.00')
    await dialogo.getByLabel('Comercio o concepto').fill('Silla Demo')
    await dialogo.getByLabel('Pagaste con').selectOption('tarjeta-mp-demo')
    await dialogo.getByRole('group', { name: '¿A meses?' }).getByLabel('Sin intereses').check()
    await dialogo.getByLabel(/^Meses/).selectOption('3')
    const antesPost = estado.postsMovimientos
    estado.cambiarPrefs((p) => ({ ...p, finanzas: { ...p.finanzas, cuentas: p.finanzas.cuentas.filter((c) => c.id !== 'tarjeta-mp-demo') } }))
    await dialogo.getByRole('button', { name: 'Guardar', exact: true }).click()
    const alerta = dialogo.getByRole('alert').filter({ hasText: 'El gasto se guardó, pero no pude guardar la compra a meses' })
    if (!(await alerta.waitFor({ timeout: 8000 }).then(() => true, () => false)))
      problemas.push('con la tarjeta borrada en otra sesión, el diálogo no dijo que el gasto se guardó sin su compra a meses')
    if (estado.postsMovimientos !== antesPost + 1) problemas.push(`con la tarjeta borrada se hicieron ${estado.postsMovimientos - antesPost} POST de fila (se esperaba 1)`)
    await page.waitForTimeout(500)
    const reintentar = dialogo.getByRole('button', { name: 'Reintentar la compra a meses' })
    if (await reintentar.count()) {
      problemas.push('con la tarjeta borrada en otra sesión se ofrece «Reintentar la compra a meses», que no puede guardarla')
      await reintentar.click()
      await page.waitForTimeout(800)
      if (!(await dialogo.isVisible())) {
        problemas.push('«Reintentar la compra a meses» con la tarjeta borrada cerró el diálogo como si se hubiera guardado')
        return
      }
    }
    await dialogo.locator('.gasto-pendiente').getByRole('button', { name: 'Cerrar' }).click({ timeout: 5000 })
    if (!(await dialogo.waitFor({ state: 'hidden', timeout: 5000 }).then(() => true, () => false)))
      problemas.push('con la tarjeta borrada, «Cerrar» no cerró el diálogo')
    console.log('ok gasto a meses con la tarjeta borrada en otra sesión')
  } catch (e) {
    problemas.push('no se pudo revisar el gasto a meses con la tarjeta borrada: ' + String(e.message).split('\n')[0])
  }
}

// Un dedo de `desde` a `hasta` (px de la ventana) con eventos táctiles reales
// de Chromium (CDP): el navegador los convierte en pointer events `touch` y
// respeta `touch-action`.
async function dedo(cdp, desde, hasta, pasos = 10) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: desde.x, y: desde.y }] })
  for (let i = 1; i <= pasos; i++) {
    const x = desde.x + ((hasta.x - desde.x) * i) / pasos
    const y = desde.y + ((hasta.y - desde.y) * i) / pasos
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] })
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}

// Movimientos en móvil táctil (390 px, claro y oscuro): un aviso ignorado se
// desliza a la izquierda y deja ver «Eliminar»; un gasto no se desliza; un
// deslizamiento vertical no la abre; tocar la fila cerrada abre el detalle;
// «Eliminar» con el borrado fallando muestra el error y la fila vuelve; sin
// falla, borra el aviso (DELETE) y la fila desaparece. Devuelve los fallos.
async function revisarDeslizar() {
  let malos = 0
  for (const tema of temas) {
    const ctx = await navegador.newContext({
      viewport: tamanos.movil,
      deviceScaleFactor: 1,
      hasTouch: true,
      isMobile: true,
      colorScheme: tema === 'claro' ? 'light' : 'dark',
      locale: 'es-MX',
    })
    const page = await ctx.newPage()
    const problemas = []
    page.on('console', (m) => {
      // El 500 simulado del borrado se registra como error de red: es esperado.
      if (m.type() === 'error' && !/status of 500/.test(m.text())) problemas.push(`console.error: ${m.text()}`)
      else if (/content security policy/i.test(m.text())) problemas.push(`CSP: ${m.text()}`)
    })
    page.on('pageerror', (e) => problemas.push(`pageerror: ${e.message}`))
    const estado = await simular(page, true)
    const base = join(salida, `movimientos-deslizar-${tema}-movil`)
    try {
      await abrir(page, 'finanzas')
      const cdp = await ctx.newCDPSession(page)
      const seccion = page.locator('section[aria-labelledby="fin-movimientos"]')
      const ignorado = seccion.locator('li.mov-item.deslizable').filter({ has: page.locator('.chip', { hasText: /^Ignorado$/ }) }).first()
      await ignorado.waitFor({ timeout: 10000 })
      const titulo = (await ignorado.locator('.mov-que b').innerText()).trim()
      const borrar = ignorado.getByRole('button', { name: 'Eliminar aviso ' + titulo })
      const dialogo = page.getByRole('dialog', { name: 'Movimiento' })
      const caja = async (loc) => {
        await loc.scrollIntoViewIfNeeded()
        await page.waitForTimeout(150)
        const b = await loc.boundingBox()
        return { x: b.x + b.width * 0.7, y: b.y + b.height / 2 }
      }
      const abierta = () => ignorado.evaluate((li) => li.classList.contains('abierta'))

      // Solo los ignorados se deslizan: ningún gasto tiene botón ni clase.
      const gasto = seccion
        .locator('li')
        .filter({ has: page.locator('.chip', { hasText: /^Gasto$/ }) })
        .filter({ hasNot: page.locator('.chip', { hasText: 'Anotado a mano' }) })
        .first()
      if (await gasto.locator('.mov-borrar').count()) problemas.push('una fila de gasto tiene botón «Eliminar» para deslizar')
      const g = await caja(gasto)
      await dedo(cdp, g, { x: g.x - 150, y: g.y })
      await page.waitForTimeout(300)
      const movido = await gasto.locator('.mov-row').evaluate((b) => getComputedStyle(b).transform)
      if (movido !== 'none') problemas.push(`una fila de gasto se movió al deslizarla (transform ${movido})`)
      if (await dialogo.count()) {
        problemas.push('deslizar una fila de gasto abrió su detalle')
        await page.keyboard.press('Escape')
      }

      // Cerrada, el botón no se ve ni se alcanza con el teclado.
      if (await borrar.isVisible()) problemas.push('el botón «Eliminar» se ve con la fila cerrada')

      // Un deslizamiento vertical (scroll) no la abre.
      const p = await caja(ignorado)
      await dedo(cdp, p, { x: p.x - 8, y: p.y - 120 })
      await page.waitForTimeout(300)
      if (await abierta()) problemas.push('un deslizamiento vertical abrió la fila')
      if (await dialogo.count()) {
        problemas.push('un deslizamiento vertical abrió el detalle')
        await page.keyboard.press('Escape')
      }

      // Menos del umbral: regresa.
      let q = await caja(ignorado)
      await dedo(cdp, q, { x: q.x - 40, y: q.y })
      await page.waitForTimeout(300)
      if (await abierta()) problemas.push('deslizar 40 px (menos de 72) dejó la fila abierta')

      // Tras deslizar con el dedo, el primer Enter del teclado abre el detalle
      // (el deslizamiento no deja pegada la marca que ignora un clic).
      await ignorado.locator('.mov-row').focus()
      await page.keyboard.press('Enter')
      await page.waitForTimeout(300)
      if (!(await dialogo.count())) problemas.push('tras deslizar, el primer Enter no abrió el detalle')
      else {
        await page.keyboard.press('Escape')
        await dialogo.waitFor({ state: 'detached', timeout: 3000 }).catch(() => {})
      }

      // Más del umbral: queda abierta con «Eliminar» y no abre el detalle.
      q = await caja(ignorado)
      await dedo(cdp, q, { x: q.x - 130, y: q.y + 4 })
      await page.waitForTimeout(400)
      if (!(await abierta())) problemas.push('deslizar 130 px a la izquierda no abrió la fila')
      if (await dialogo.count()) problemas.push('deslizar la fila abrió su detalle')
      if (!(await borrar.isVisible())) problemas.push(`no se ve el botón «Eliminar aviso ${titulo}» con la fila abierta`)
      const mov = await ignorado.locator('.mov-row').evaluate((b) => new DOMMatrix(getComputedStyle(b).transform).m41)
      if (Math.round(mov) !== -88) problemas.push(`la fila abierta se movió ${mov} px (se esperaban -88)`)
      await ignorado.screenshot({ path: `${base}-fila.png` })
      await page.screenshot({ path: `${base}.png` })

      // Abierta, «Eliminar» (antes de la fila en el DOM) se alcanza con
      // Shift+Tab y su foco se ve completo dentro de la fila.
      await ignorado.locator('.mov-row').focus()
      await page.keyboard.press('Shift+Tab')
      if (!(await borrar.evaluate((b) => b === document.activeElement))) problemas.push('con la fila abierta, Shift+Tab no llega a «Eliminar»')
      else {
        const mal = await focoDentroDeFila(page, '«Eliminar» con Shift+Tab')
        if (mal) problemas.push(mal)
        await ignorado.screenshot({ path: `${base}-foco-eliminar.png` })
      }
      if (!(await abierta())) problemas.push('mover el foco con el teclado cerró la fila')

      // Un toque fuera la cierra sin abrir otro detalle.
      await seccion.locator('h2#fin-movimientos').tap()
      await page.waitForTimeout(300)
      if (await abierta()) problemas.push('un toque fuera no cerró la fila')

      // Tocar la fila cerrada abre el detalle, como siempre.
      await ignorado.locator('.mov-row').tap()
      if (!(await dialogo.waitFor({ timeout: 4000 }).then(() => true, () => false))) problemas.push('tocar la fila cerrada no abrió el detalle')
      else {
        await dialogo.getByRole('button', { name: 'Cancelar' }).click()
        await dialogo.waitFor({ state: 'hidden', timeout: 4000 })
      }

      // «Eliminar» con el borrado fallando: error a la vista y la fila vuelve.
      q = await caja(ignorado)
      await dedo(cdp, q, { x: q.x - 130, y: q.y })
      await page.waitForTimeout(400)
      estado.fallarBorrado = true
      await borrar.tap()
      const error = seccion.getByRole('alert').filter({ hasText: FALLA_BORRADO })
      if (!(await error.waitFor({ timeout: 5000 }).then(() => true, () => false))) problemas.push('si falla el borrado, no se muestra el error')
      await page.waitForTimeout(300)
      if (await abierta()) problemas.push('si falla el borrado, la fila no regresa')
      if (estado.deletesMovimientos !== 0) problemas.push('el borrado fallido contó como borrado')

      // Sin falla: borra el aviso sin confirm() y la fila desaparece.
      estado.fallarBorrado = false
      page.on('dialog', (d) => {
        problemas.push(`eliminar deslizando pidió confirmación: «${d.message()}»`)
        void d.dismiss()
      })
      q = await caja(ignorado)
      await dedo(cdp, q, { x: q.x - 130, y: q.y })
      await page.waitForTimeout(400)
      await borrar.tap()
      const fuera = await seccion.locator('.mov-que b', { hasText: titulo }).waitFor({ state: 'detached', timeout: 5000 }).then(() => true, () => false)
      if (!fuera) problemas.push('tras eliminar deslizando, el aviso sigue en la lista')
      if (estado.deletesMovimientos !== 1) problemas.push(`eliminar deslizando hizo ${estado.deletesMovimientos} DELETE (se esperaba 1)`)
      if (await error.count()) problemas.push('el error del borrado fallido sigue a la vista tras borrar bien')
    } catch (e) {
      problemas.push('no se pudo revisar el deslizamiento: ' + String(e.message).split('\n')[0])
    }
    if (problemas.length) {
      malos++
      console.error(`FALLO movimientos-deslizar-${tema}-movil:\n  ${problemas.join('\n  ')}`)
    } else console.log(`ok ${base}.png`)
    await ctx.close()
  }
  return malos
}

// Configuración trae las dos secciones de token nuevas, cada una con su botón,
// sus pasos y (avisos) el último aviso por banco con fecha larga; cada sección
// se captura aparte en `configuracion-<tema>-<tamaño>-<sección>.png`.
async function revisarConfiguracion(page, problemas, base) {
  const secciones = [
    ['Avisos del celular', 'avisos', ['Message487', 'ventana de duplicados']],
    ['Consejero (Claude)', 'consejero', ['https://miconta.danaus.dev/api/mcp', 'Telegram', '@BotFather', 'getUpdates', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID', 'TELEGRAM_WEBHOOK_SECRET', 'setWebhook', 'secret_token', 'docs/paso5-puesta-en-marcha.md']],
  ]
  for (const [titulo, archivo, textos] of secciones) {
    const panel = page.locator('section.panel').filter({ has: page.getByRole('heading', { name: titulo, exact: true }) })
    if (!(await panel.count())) {
      problemas.push(`Configuración no muestra la sección «${titulo}»`)
      continue
    }
    if (!(await panel.getByRole('button', { name: /Generar token/ }).count())) problemas.push(`«${titulo}» no ofrece «Generar token»`)
    if (!(await panel.locator('ol.steps-list > li').count())) problemas.push(`«${titulo}» no muestra sus pasos`)
    if (archivo === 'avisos') {
      // Espera a que termine «Buscando avisos…».
      const ultimo = await panel.locator('.mov-ultimos li').first().waitFor({ timeout: 5000 }).then(() => true, () => false)
      if (!ultimo) problemas.push('«Avisos del celular» no muestra el último aviso por banco')
    }
    const texto = await panel.innerText()
    for (const t of textos) if (!texto.includes(t)) problemas.push(`«${titulo}» no dice «${t}»`)
    if (/Último aviso de [^:\n]+: \d{4}-\d{2}-\d{2}/.test(texto)) problemas.push('el último aviso se muestra con fecha ISO, no larga')
    await panel.scrollIntoViewIfNeeded()
    await panel.screenshot({ path: `${base}-${archivo}.png` }).catch((e) => problemas.push(`no se pudo capturar «${titulo}»: ` + String(e.message).split('\n')[0]))
  }
  // La casilla del rendimiento diario: marcada por defecto, se guarda en prefs y vuelve a marcarse.
  const notif = page.locator('section.panel').filter({ has: page.getByRole('heading', { name: 'Notificaciones en este dispositivo', exact: true }) })
  const casilla = notif.getByRole('checkbox', { name: 'Avisarme cada mañana cuánto rindieron mis apartados (estimado)' })
  if (!(await casilla.count())) problemas.push('«Notificaciones en este dispositivo» no muestra la casilla del rendimiento diario')
  else {
    await casilla.and(page.locator(':enabled')).waitFor({ timeout: 5000 }).catch(() => problemas.push('la casilla del rendimiento sigue deshabilitada'))
    if (!(await casilla.isChecked())) problemas.push('la casilla del rendimiento no está marcada por defecto')
    await notif.scrollIntoViewIfNeeded()
    await notif.screenshot({ path: `${base}-notificaciones.png` }).catch((e) => problemas.push('no se pudo capturar «Notificaciones en este dispositivo»: ' + String(e.message).split('\n')[0]))
    const antes = guardados
    await casilla.click()
    await page.waitForFunction(() => {
      const c = [...document.querySelectorAll('input[type=checkbox]')].find((i) => i.closest('label')?.textContent?.includes('rindieron mis apartados'))
      return c && !c.checked && !c.disabled
    }, null, { timeout: 5000 }).catch(() => problemas.push('la casilla del rendimiento no se desmarcó'))
    if (guardados === antes) problemas.push('la casilla del rendimiento no llamó a PATCH /account/prefs')
    await casilla.click()
    await page.waitForFunction(() => {
      const c = [...document.querySelectorAll('input[type=checkbox]')].find((i) => i.closest('label')?.textContent?.includes('rindieron mis apartados'))
      return c && c.checked && !c.disabled
    }, null, { timeout: 5000 }).catch(() => problemas.push('la casilla del rendimiento no se volvió a marcar'))
  }
  await page.evaluate(() => window.scrollTo(0, 0))
}

// Con la lectura de avisos fallando: ninguna cifra de tarjetas (nunca «~$0.00»)
// y el error con su texto en Inicio, Finanzas y Configuración.
async function revisarFallas(vistasFalla) {
  for (const [tam, viewport] of Object.entries(tamanos)) {
    for (const vista of vistasFalla) {
      const ctx = await navegador.newContext({ viewport, deviceScaleFactor: 1, colorScheme: 'light', locale: 'es-MX' })
      const page = await ctx.newPage()
      const problemas = []
      page.on('console', (m) => {
        // Los 500 de la lectura de avisos son a propósito.
        if (m.type() === 'error' && !/status of 500/.test(m.text())) problemas.push(`console.error: ${m.text()}`)
        else if (/content security policy/i.test(m.text())) problemas.push(`CSP: ${m.text()}`)
      })
      page.on('pageerror', (e) => problemas.push(`pageerror: ${e.message}`))
      await simular(page, true, { fallarAvisos: true })
      const archivo = join(salida, `fallas-${vista}-${tam}.png`)
      try {
        await abrir(page, vista)
        const esperar = (loc) => loc.getByText(FALLA_AVISOS).first().waitFor({ timeout: 8000 }).then(() => true, () => false)
        if (vista === 'finanzas') {
          for (const [id, nombre] of [['fin-tarjetas', 'Tarjetas'], ['fin-sobres', 'Sobres'], ['fin-categorias', 'Gastos por categoría']]) {
            const seccion = page.locator(`section[aria-labelledby="${id}"]`).first()
            if (!(await esperar(seccion))) problemas.push(`${nombre} no muestra el error de los avisos`)
          }
          const tarjetas = await page.locator('section[aria-labelledby="fin-tarjetas"]').innerText()
          if (/~\$|Estimado según/.test(tarjetas)) problemas.push('Tarjetas muestra un monto sin avisos: ' + tarjetas.replace(/\s+/g, ' '))
          if (!/Pagar antes del/.test(tarjetas)) problemas.push('Tarjetas no muestra la fecha de pago sin avisos')
          const debo = await page.locator('section[aria-labelledby="fin-debo"]').innerText().catch(() => '')
          if (/Por pagar en|\$/.test(debo)) problemas.push('«Tarjetas: por pagar y deuda» muestra una cifra sin avisos: ' + debo.replace(/\s+/g, ' '))
        } else if (vista === 'inicio') {
          const seccion = page.locator('section[aria-labelledby="inicio-tarjetas"]')
          if (!(await esperar(seccion))) problemas.push('Inicio › Tarjetas por pagar no muestra el error de los avisos')
          const texto = await seccion.innerText().catch(() => '')
          // Ancho completo de la cuadrícula, no aplastada en una columna.
          const anchos = await page.evaluate(() => {
            const s = document.querySelector('section[aria-labelledby="inicio-tarjetas"]')
            return s ? [s.getBoundingClientRect().width, s.parentElement.getBoundingClientRect().width] : null
          })
          if (anchos && anchos[0] < anchos[1] * 0.9) problemas.push(`Inicio › Tarjetas por pagar mide ${Math.round(anchos[0])}px de ${Math.round(anchos[1])}px`)
          if (/~\$|Estimado según/.test(texto)) problemas.push('Inicio › Tarjetas por pagar muestra un monto sin avisos: ' + texto.replace(/\s+/g, ' '))
          if (/Por pagar en/.test(texto)) problemas.push('Inicio › Tarjetas por pagar muestra «Por pagar en» sin avisos')
        } else if (vista === 'configuracion') {
          const panel = page.locator('section.panel').filter({ has: page.getByRole('heading', { name: 'Avisos del celular', exact: true }) })
          if (!(await esperar(panel))) problemas.push('«Avisos del celular» no muestra el error con su texto')
        }
        await page.waitForTimeout(300)
        await page.screenshot({ path: archivo, fullPage: true })
      } catch (e) {
        problemas.push('no se pudo revisar: ' + String(e.message).split('\n')[0])
      }
      if (problemas.length) {
        fallos++
        console.error(`FALLO fallas-${vista}-${tam}:\n  ${problemas.join('\n  ')}`)
      } else console.log(`ok ${archivo}`)
      await ctx.close()
    }
  }
}

// Inicio con el mes del pago al SAT ya pagado: la tarjeta compacta «Estás al
// corriente con el SAT» en lugar de la grande, sin desbordes.
async function revisarAlCorriente() {
  for (const tema of temas) {
    for (const [tam, viewport] of Object.entries(tamanos)) {
      const ctx = await navegador.newContext({ viewport, deviceScaleFactor: 1, colorScheme: tema === 'claro' ? 'light' : 'dark', locale: 'es-MX' })
      const page = await ctx.newPage()
      const problemas = []
      page.on('console', (m) => {
        if (m.type() === 'error') problemas.push(`console.error: ${m.text()}`)
        else if (/content security policy/i.test(m.text())) problemas.push(`CSP: ${m.text()}`)
      })
      page.on('pageerror', (e) => problemas.push(`pageerror: ${e.message}`))
      await simular(page, true, { mesSatPagado: true })
      const archivo = join(salida, `inicio-al-corriente-${tema}-${tam}.png`)
      try {
        await abrir(page, 'inicio')
        const tarjeta = page.locator('section.sat-al-corriente')
        const vista = await tarjeta.waitFor({ timeout: 8000 }).then(() => true, () => false)
        if (!vista) problemas.push('no apareció «Estás al corriente con el SAT» con el mes pagado')
        else {
          const texto = (await tarjeta.innerText()).replace(/\s+/g, ' ')
          if (!/Estás al corriente con el SAT/.test(texto) || !/pagado el/.test(texto)) problemas.push('la tarjeta compacta no dice el mes pagado: ' + texto)
          if (!(await tarjeta.getByRole('button', { name: 'Ver cierre' }).count())) problemas.push('la tarjeta compacta no tiene «Ver cierre»')
          const alto = (await tarjeta.boundingBox())?.height ?? 0
          if (alto > 160) problemas.push(`la tarjeta compacta mide ${Math.round(alto)}px de alto`)
        }
        if (await page.locator('.hero-pago').count()) problemas.push('con el mes pagado sigue la tarjeta grande del SAT')
        await page.waitForLoadState('networkidle').catch(() => {})
        await page.waitForTimeout(300)
        await revisarDesborde(page, problemas)
        await page.screenshot({ path: archivo })
      } catch (e) {
        problemas.push('no se pudo revisar: ' + String(e.message).split('\n')[0])
      }
      if (problemas.length) {
        fallos++
        console.error(`FALLO inicio-al-corriente-${tema}-${tam}:\n  ${problemas.join('\n  ')}`)
      } else console.log(`ok ${archivo}`)
      await ctx.close()
    }
  }
}

// El enlace `?pendiente=`: el formulario del aviso queda enfocado y destacado,
// o sale «Ese movimiento ya está registrado.»; en los dos casos la URL se limpia.
async function revisarPendiente(page, vista, problemas) {
  if (vista === 'pendiente') {
    const enfocado = await page
      .waitForFunction((id) => document.activeElement?.id === 'pend-' + id, idPendiente, { timeout: 5000 })
      .then(() => true, () => false)
    if (!enfocado) problemas.push(`el campo #pend-${idPendiente} no tiene el foco`)
    const destacado = await page.locator('li.pend-destacado').innerText().catch(() => '')
    if (!destacado.includes('Este es el que tocaste')) problemas.push('el pendiente no dice «Este es el que tocaste»')
  } else {
    const aviso = await page
      .getByRole('status')
      .filter({ hasText: 'Ese movimiento ya está registrado.' })
      .waitFor({ timeout: 5000 })
      .then(() => true, () => false)
    if (!aviso) problemas.push('no salió «Ese movimiento ya está registrado.»')
    if (await page.locator('li.pend-destacado').count()) problemas.push('destacó un pendiente que ya estaba registrado')
  }
  const limpia = await page
    .waitForFunction(() => !new URLSearchParams(location.search).has('pendiente'), null, { timeout: 5000 })
    .then(() => true, () => false)
  if (!limpia) problemas.push('la URL sigue con pendiente: ' + page.url())
}

// Sin desbordes horizontales: nada más ancho que la ventana (sobre todo en móvil).
async function revisarDesborde(page, problemas) {
  const r = await page.evaluate(() => {
    const ancho = document.documentElement.clientWidth
    const fuera = [...document.querySelectorAll('body *')]
      .filter((el) => { const c = el.getBoundingClientRect(); return c.width > 0 && c.right > ancho + 1 && !el.closest('.recharts-wrapper') })
      .slice(0, 3)
      .map((el) => el.tagName.toLowerCase() + '.' + String(el.className).split(' ')[0])
    return { ancho, scroll: document.documentElement.scrollWidth, fuera }
  })
  if (r.scroll > r.ancho + 1) problemas.push(`desborde horizontal: contenido de ${r.scroll}px en ventana de ${r.ancho}px (${r.fuera.join(', ')})`)
}

// Lee hasta que dos lecturas seguidas coincidan; `leer` devuelve null mientras carga.
async function estable(page, leer, que) {
  let previo = null
  for (let i = 0; i < 60; i++) {
    const actual = JSON.stringify(await leer())
    if (actual !== 'null' && actual === previo) return JSON.parse(actual)
    previo = actual
    await page.waitForTimeout(300)
  }
  throw new Error(`las cifras de ${que} no terminaron de cargar`)
}
const cargando = /Cargando|Calculando/

// Cifras fiscales visibles. Los conteos de comprobantes no entran: un gasto
// extranjero se lista entre las compras, pero no es un CFDI ni suma impuestos.
async function cifras(page) {
  const resultado = { inicio: null, mensual: {}, anual: null }
  const extranjero = []

  await abrir(page, 'inicio')
  resultado.inicio = await estable(page, () => page.evaluate((patron) => {
    const raiz = document.querySelector('.inicio')
    // La tarjeta del SAT, grande o compacta («Estás al corriente con el SAT»).
    const hero = raiz?.querySelector('section[aria-labelledby="pago-titulo"]')
    if (!raiz || !hero || new RegExp(patron).test(hero.innerText) || [...raiz.querySelectorAll('.card.stat')].some((c) => new RegExp(patron).test(c.innerText))) return null
    return {
      proximoPago: hero.innerText.trim().split('\n').map((t) => t.trim()).filter(Boolean),
      tarjetas: [...raiz.querySelectorAll('.card.stat')].map((c) => ({
        nombre: c.querySelector('.stat-head')?.textContent.trim(),
        montos: [...c.querySelectorAll('.stat-val > span')].map((x) => x.textContent.trim()),
      })),
    }
  }, cargando.source), 'Inicio')

  // Los meses de datos.mjs, del actual hacia atrás.
  const meses = 6
  await abrir(page, 'mensual')
  for (let i = 0; i < meses; i++) {
    const leido = await estable(page, () => page.evaluate((patron) => {
      const resumen = document.querySelector('.body > .summary')
      const mes = document.querySelector('.period .month')?.textContent.trim()
      if (!resumen || !mes || new RegExp(patron).test(resumen.innerText)) return null
      return {
        mes,
        tarjetas: [...resumen.querySelectorAll(':scope > .summary-card')].map((c) => ({
          nombre: c.querySelector('b')?.textContent.trim(),
          montos: [...c.querySelectorAll('.metric-amount')].map((x) => x.textContent.trim()),
          nota: [...c.querySelectorAll('small:not(.foreign-note)')]
            .map((x) => x.textContent.trim())
            .filter((t) => !/^\d+ comprobantes?$/.test(t)),
        })),
        extranjero: [...resumen.querySelectorAll('.foreign-note')].map((x) => `${mes}: ${x.textContent.trim()}`),
      }
    }, cargando.source), 'Libro mensual')
    resultado.mensual[leido.mes] = leido.tarjetas
    extranjero.push(...leido.extranjero)
    if (i < meses - 1) {
      await page.getByRole('button', { name: 'Mes anterior' }).first().click()
      await page.waitForFunction((m) => document.querySelector('.period .month')?.textContent.trim() !== m, leido.mes)
    }
  }

  await abrir(page, 'anual')
  resultado.anual = await estable(page, () => page.evaluate((patron) => {
    const tabla = document.querySelector('.annual-table')
    const main = document.querySelector('main') ?? document.body
    if (!tabla || new RegExp(patron).test(main.innerText)) return null
    return {
      anio: document.querySelector('.annual-title .month')?.textContent.trim(),
      simulador: [...document.querySelectorAll('.annual-sim .summary-card')].map((c) => [
        c.querySelector('b')?.textContent.trim(),
        c.querySelector('.metric-amount')?.textContent.trim(),
      ]),
      // Sin la última columna (el botón de cada mes).
      filas: [...tabla.querySelectorAll('tbody tr')].map((tr) => [...tr.cells].slice(0, -1).map((td) => td.innerText.trim())),
      avisos: [...main.querySelectorAll('.error')].map((x) => x.textContent.trim()),
    }
  }, cargando.source), 'Libro anual')

  return { cifras: resultado, extranjero }
}

// Chips con texto de 12 px o más y ningún atributo `style` dentro de `raiz`
// (y del diálogo abierto, si hay): la CSP bloquea los estilos en línea.
// `conChips: false`: sin chips no es problema (una tarjeta al corriente no lleva).
async function revisarChipsYEstilos(page, raiz, que, problemas, { conChips = true } = {}) {
  const r = await page.evaluate((sel) => {
    const zonas = [...document.querySelectorAll(sel + ', dialog[open]')]
    const chips = zonas.flatMap((z) => [...z.querySelectorAll('.chip')])
    return {
      chips: chips.length,
      malos: chips
        .filter((c) => !c.textContent.trim() || parseFloat(getComputedStyle(c).fontSize) < 12)
        .map((c) => `«${c.textContent.trim()}» ${getComputedStyle(c).fontSize}`),
      // `style=""` vacío no cuenta: lo deja la captura de Playwright en los
      // <input> al ocultar el cursor de texto (la app nunca escribe ese atributo).
      estilos: zonas
        .flatMap((z) => [...z.querySelectorAll('[style]'), ...(z.hasAttribute('style') ? [z] : [])])
        .filter((el) => el.getAttribute('style').trim())
        .map((el) => el.tagName.toLowerCase() + '.' + String(el.className).split(' ')[0]),
    }
  }, raiz)
  if (!r.chips && conChips) problemas.push(`${que}: no hay chips`)
  if (r.malos.length) problemas.push(`${que}: chips sin texto o de menos de 12 px: ${r.malos.join(', ')}`)
  if (r.estilos.length) problemas.push(`${que}: elementos con atributo style: ${r.estilos.slice(0, 5).join(', ')}`)
}

const filaMeta = (page, nombre) => page.locator('.meta-tarjeta').filter({ has: page.locator('.meta-nombre', { hasText: nombre }) })
const textoDe = (loc) => loc.evaluate((el) => el.textContent)

// El texto de las tarjetas (`tarjeta`) de `raiz` contrasta ≥ 4.5:1 con su fondo
// (el primer fondo opaco hacia arriba, con las capas semitransparentes encima).
async function revisarContraste(page, raiz, que, problemas, tarjeta = '.meta-tarjeta') {
  const malos = await page.evaluate((sel) => {
    const rgba = (c) => {
      const n = c.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 0]
      return [n[0], n[1], n[2], n.length > 3 ? n[3] : 1]
    }
    const lum = ([r, g, b]) => {
      const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
    }
    const sobre = (arriba, abajo) => [0, 1, 2].map((i) => arriba[i] * arriba[3] + abajo[i] * (1 - arriba[3])).concat(1)
    const fondo = (el) => {
      const capas = []
      for (let x = el; x; x = x.parentElement) {
        const c = rgba(getComputedStyle(x).backgroundColor)
        if (c[3] > 0) capas.push(c)
        if (c[3] >= 1) break
      }
      let f = [255, 255, 255, 1]
      for (const c of capas.reverse()) f = sobre(c, f)
      return f
    }
    const fuera = []
    for (const el of document.querySelectorAll(sel)) {
      if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue
      const caja = el.getBoundingClientRect()
      if (caja.width <= 1 || caja.height <= 1 || el.closest('.region-vacia')) continue
      const cs = getComputedStyle(el)
      const f = fondo(el)
      const t = sobre(rgba(cs.color), f)
      const [x, y] = [lum(t), lum(f)].sort((p, q) => q - p)
      const r = (x + 0.05) / (y + 0.05)
      if (r < 4.5) fuera.push(`«${el.textContent.trim().slice(0, 30)}» ${r.toFixed(2)}`)
    }
    return fuera
  }, `${raiz} ${tarjeta} *, ${raiz} ${tarjeta}`)
  if (malos.length) problemas.push(`${que}: texto con contraste menor a 4.5:1: ${malos.slice(0, 5).join(', ')}`)
}

// Casillas y lápices visibles de `raiz`: área de clic ≥ 40×40 y la caja de la casilla ≥ 24 px.
async function revisarTamanos(page, raiz, que, problemas) {
  const r = await page.evaluate((sel) => {
    const visibles = (q) => [...document.querySelectorAll(sel + ' ' + q)].filter((el) => el.getClientRects().length)
    const chicos = [...visibles('.meta-lapiz'), ...visibles('.meta-casilla')]
      .map((el) => ({ el, c: el.getBoundingClientRect() }))
      .filter(({ c }) => c.width < 40 || c.height < 40)
      .map(({ el, c }) => `${el.className} ${Math.round(c.width)}×${Math.round(c.height)}`)
    const cajas = visibles('.meta-casilla input')
      .map((el) => el.getBoundingClientRect())
      .filter((c) => c.width < 24 || c.height < 24)
      .map((c) => `${Math.round(c.width)}×${Math.round(c.height)}`)
    return { lapices: visibles('.meta-lapiz').length, casillas: visibles('.meta-casilla').length, chicos, cajas }
  }, raiz)
  if (!r.lapices) problemas.push(`${que}: no hay lápiz para editar`)
  if (!r.casillas) problemas.push(`${que}: no hay casillas`)
  if (r.chicos.length) problemas.push(`${que}: botones de ícono de menos de 40 px: ${r.chicos.join(', ')}`)
  if (r.cajas.length) problemas.push(`${que}: casillas de menos de 24 px: ${r.cajas.join(', ')}`)
}

// +1 de «Ir al gimnasio demo» (7 de 12): la tarjeta dice «Vas 8 de 12» con lo
// que devolvió el PATCH, y la fila guardada también.
async function sumarUnaVez(page, estado, problemas, que) {
  const fila = filaMeta(page, 'Ir al gimnasio demo')
  await fila.getByText('Vas 7 de 12').waitFor({ timeout: 5000 })
  const antes = estado.patchesMetas
  await fila.getByRole('button', { name: 'Sumar una vez a Ir al gimnasio demo' }).click()
  const cambio = await fila.getByText('Vas 8 de 12').waitFor({ timeout: 5000 }).then(() => true, () => false)
  if (!cambio) problemas.push(`${que}: +1 no cambió «Vas 7 de 12» a «Vas 8 de 12»`)
  const guardada = JSON.parse(estado.metas().find((r) => r.$id === 'meta-habito-demo').payload)
  if (estado.patchesMetas !== antes + 1 || guardada.hechas !== 8) problemas.push(`${que}: +1 no guardó hechas = 8 (PATCH ${estado.patchesMetas - antes}, hechas ${guardada.hechas})`)
}

// La casilla de `nombre` (`etiqueta`: «Ya lo compré: …»): marcarla y
// desmarcarla con clic y con Espacio guarda `logrado`, la casilla queda como se
// pidió, el foco sigue en ella y, si `grupos`, la tarjeta pasa a «Logradas» y regresa.
async function revisarCasilla(page, estado, nombre, etiqueta, idFila, grupos, que, problemas) {
  const grupoDe = (n) => filaMeta(page, n).evaluate((li) => li.closest('.metas-grupo')?.querySelector('h3')?.firstChild?.textContent.trim() ?? '')
  const inicial = grupos ? await grupoDe(nombre) : ''
  for (const [paso, marcar, como] of [
    [1, true, 'clic'],
    [2, false, 'Espacio'],
    [3, true, 'Espacio'],
    [4, false, 'clic'],
  ]) {
    const casilla = page.getByRole('checkbox', { name: etiqueta })
    if (como === 'clic') await casilla.click()
    else {
      await casilla.focus()
      await page.keyboard.press('Space')
    }
    const listo = await page
      .waitForFunction(
        ({ etiqueta, marcar }) => {
          const el = document.activeElement
          return el?.type === 'checkbox' && el.labels?.[0]?.textContent.trim() === etiqueta && el.checked === marcar && !el.disabled
        },
        { etiqueta, marcar },
        { timeout: 5000 },
      )
      .then(() => true, () => false)
    const f = await page.evaluate(() => ({ tipo: document.activeElement?.type, etiqueta: document.activeElement?.labels?.[0]?.textContent.trim(), marcada: document.activeElement?.checked }))
    if (!listo) problemas.push(`${que}: paso ${paso} (${como}, ${marcar ? 'marcar' : 'desmarcar'}): el foco está en ${f.tipo} «${f.etiqueta}» (marcada ${f.marcada})`)
    const guardada = JSON.parse(estado.metas().find((r) => r.$id === idFila).payload)
    if (!!guardada.logrado !== marcar) problemas.push(`${que}: paso ${paso}: no guardó logrado = ${marcar}`)
    if (marcar && guardada.logrado && Object.keys(guardada.logrado).join() !== 'fecha') problemas.push(`${que}: la casilla guardó algo más que la fecha: ${JSON.stringify(guardada.logrado)}`)
    if (grupos) {
      const g = await grupoDe(nombre)
      const esperado = marcar ? 'Logradas' : inicial
      if (g !== esperado) problemas.push(`${que}: paso ${paso}: «${nombre}» está en «${g}», no en «${esperado}»`)
    }
    const tachada = await filaMeta(page, nombre).locator('.meta-nombre.tachada').count()
    if (!!tachada !== marcar) problemas.push(`${que}: paso ${paso}: el nombre ${marcar ? 'no ' : ''}se ve tachado`)
  }
}

// «Te deben» en Finanzas: la tarjeta de «Préstamo demo» (te deben, avance y
// próximo pago, sin atraso), la de «Préstamo atrasado demo» con el chip
// «Atrasado» (≥ 12 px y contraste), «Te deben» de los dos aparte en el panel
// de la deuda, y «Ver tabla» con
// la tabla del papel: marcar el pago 2 con Espacio guarda 2 pagos y el foco se
// queda en la casilla; desmarcarlo regresa a 1. Sin atributo style, chips
// ≥ 12 px (si hay) y contraste ≥ 4.5:1 en la tarjeta. Capturas
// `finanzas-prestamos-<tema>-<tamaño>.png` y `finanzas-prestamos-tabla-*`.
async function revisarPrestamos(page, estado, salida, tema, tam, problemas) {
  const que = 'préstamos'
  const pagosGuardados = () => JSON.parse(estado.prestamos().find((r) => r.$id === 'prestamo-demo').payload).pagos.length
  try {
    const seccion = page.locator('section[aria-labelledby="fin-prestamos"]')
    const tarjeta = seccion.locator('.prestamo-tarjeta').filter({ hasText: 'Préstamo demo' })
    await tarjeta.waitFor({ timeout: 8000 })
    const texto = (await tarjeta.innerText()).replace(/\s+/g, ' ')
    for (const t of ['Te deben $8,627.43 MXN', 'Pagado $1,725.48 MXN (16%)', 'Próximo pago:', '$1,725.48 MXN'])
      if (!texto.includes(t)) problemas.push(`${que}: la tarjeta no dice «${t}»: ${texto.slice(0, 200)}`)
    if (/Atrasado|Liquidado/.test(texto)) problemas.push(`${que}: la tarjeta al corriente lleva chip de atraso o liquidado: ${texto.slice(0, 200)}`)
    if ((await tarjeta.locator('progress').getAttribute('value')) !== '16') problemas.push(`${que}: la barra de avance no va en 16`)
    // «Préstamo atrasado demo»: un pago vencido sin marcar lleva el chip «Atrasado» (sin «N pagos atrasados»).
    const atrasado = seccion.locator('.prestamo-tarjeta').filter({ hasText: 'Préstamo atrasado demo' })
    const textoAtrasado = (await atrasado.innerText()).replace(/\s+/g, ' ')
    if ((await atrasado.locator('.chip.bad', { hasText: 'Atrasado' }).count()) !== 1)
      problemas.push(`${que}: «Préstamo atrasado demo» no lleva el chip «Atrasado»: ${textoAtrasado.slice(0, 200)}`)
    if (/pagos atrasados|Liquidado/.test(textoAtrasado)) problemas.push(`${que}: «Préstamo atrasado demo» con un solo pago vencido dice otra cosa: ${textoAtrasado.slice(0, 200)}`)
    if (!textoAtrasado.includes('Te deben $1,000.00 MXN')) problemas.push(`${que}: «Préstamo atrasado demo» no dice «Te deben $1,000.00 MXN»: ${textoAtrasado.slice(0, 200)}`)
    // El panel de la deuda suma lo que te deben de los dos préstamos.
    const panel = (await page.locator('section[aria-labelledby="fin-debo"] .debo-panel').innerText().catch(() => '')).replace(/\s+/g, ' ')
    if (!/Te deben \$9,627\.43 MXN/.test(panel)) problemas.push(`${que}: el panel de la deuda no muestra «Te deben $9,627.43 MXN» aparte: ${panel}`)
    // Chips ≥ 12 px (hay al menos el de «Atrasado») y contraste ≥ 4.5:1 en las tarjetas, chip incluido.
    await revisarChipsYEstilos(page, 'section[aria-labelledby="fin-prestamos"]', que, problemas)
    await revisarContraste(page, 'section[aria-labelledby="fin-prestamos"]', que, problemas, '.prestamo-tarjeta')
    await seccion.scrollIntoViewIfNeeded()
    await page.waitForTimeout(200)
    const archivo = join(salida, `finanzas-prestamos-${tema}-${tam}.png`)
    await seccion.screenshot({ path: archivo })
    console.log(`ok ${archivo}`)

    await tarjeta.getByRole('button', { name: 'Ver tabla' }).click()
    const dialogo = page.locator('dialog[open]')
    await dialogo.getByRole('heading', { name: 'Préstamo a Préstamo demo' }).waitFor({ timeout: 5000 })
    const filas = await dialogo.locator('tbody tr').count()
    if (filas !== 6) problemas.push(`${que}: la tabla tiene ${filas} filas, no 6`)
    const tabla = (await dialogo.innerText()).replace(/\s+/g, ' ')
    for (const t of ['No.', 'Fecha de pago', 'Monto del mes', 'Interés', 'Saldo restante', 'Pagado', '1,725.51', '10,352.91', '352.91'])
      if (!tabla.includes(t)) problemas.push(`${que}: la tabla no muestra «${t}»`)
    const casilla1 = dialogo.getByRole('checkbox', { name: 'Pago 1 pagado' })
    if (!(await casilla1.isChecked())) problemas.push(`${que}: el pago 1 no aparece marcado`)
    const enfocada = (marcar) =>
      page
        .waitForFunction(
          (marcar) => {
            const el = document.activeElement
            return el?.type === 'checkbox' && el.labels?.[0]?.textContent.trim() === 'Pago 2 pagado' && el.checked === marcar && !el.disabled
          },
          marcar,
          { timeout: 5000 },
        )
        .then(() => true, () => false)
    for (const [marcar, n] of [
      [true, 2],
      [false, 1],
    ]) {
      const antes = estado.patchesPrestamos.length
      await dialogo.getByRole('checkbox', { name: 'Pago 2 pagado' }).focus()
      await page.keyboard.press('Space')
      if (!(await enfocada(marcar))) {
        const f = await page.evaluate(() => ({ tipo: document.activeElement?.type, etiqueta: document.activeElement?.labels?.[0]?.textContent.trim(), marcada: document.activeElement?.checked }))
        problemas.push(`${que}: tras ${marcar ? 'marcar' : 'desmarcar'} el pago 2 con Espacio el foco está en ${f.tipo} «${f.etiqueta}» (marcada ${f.marcada})`)
      }
      const patch = estado.patchesPrestamos[antes]
      const enviados = patch ? JSON.parse(patch.payload).pagos.length : null
      if (estado.patchesPrestamos.length !== antes + 1 || enviados !== n)
        problemas.push(`${que}: al ${marcar ? 'marcar' : 'desmarcar'} el pago 2 el PATCH no llevó ${n} pagos (${estado.patchesPrestamos.length - antes} PATCH, ${enviados} pagos)`)
      if (pagosGuardados() !== n) problemas.push(`${que}: quedaron ${pagosGuardados()} pagos guardados, no ${n}`)
      if (marcar) {
        await revisarChipsYEstilos(page, 'section[aria-labelledby="fin-prestamos"]', `${que} con la tabla`, problemas, { conChips: false })
        await page.waitForTimeout(200)
        // En celular la tabla se lee sin desplazarse de lado: cada pago es una tarjeta
        // y, con la casilla enfocada, su «Pago N · fecha» sigue a la vista.
        if (tam === 'movil') {
          const r = await dialogo.evaluate((d) => {
            const tabla = d.querySelector('.prestamo-tabla table')
            const envoltura = d.querySelector('.prestamo-tabla .table-wrap')
            const fecha = document.activeElement?.closest('tr')?.querySelector('.prestamo-fecha')
            const caja = fecha?.getBoundingClientRect()
            const dCaja = d.getBoundingClientRect()
            return {
              ancho: tabla.scrollWidth,
              cabe: envoltura.clientWidth,
              lateral: envoltura.scrollWidth > envoltura.clientWidth + 1 || d.querySelector('.modal-body')?.scrollWidth > d.querySelector('.modal-body')?.clientWidth + 1,
              fecha: fecha?.innerText.replace(/\s+/g, ' ').trim() ?? '',
              visible: !!caja && caja.width > 0 && caja.left >= dCaja.left && caja.right <= dCaja.right,
            }
          })
          if (r.lateral || r.ancho > r.cabe + 1) problemas.push(`${que}: en celular la tabla se desplaza de lado (${r.ancho}px en ${r.cabe}px)`)
          if (!r.visible || !/^Pago 2 · /.test(r.fecha)) problemas.push(`${que}: en celular, con la casilla del pago 2 enfocada no se ve «Pago 2 · fecha» (${r.fecha || 'sin fecha'})`)
        }
        const archivoTabla = join(salida, `finanzas-prestamos-tabla-${tema}-${tam}.png`)
        await dialogo.screenshot({ path: archivoTabla })
        console.log(`ok ${archivoTabla}`)
      }
    }
    // El botón de texto «Cerrar» (la X del encabezado también se llama así).
    await dialogo.locator('.actions').getByRole('button', { name: 'Cerrar', exact: true }).click()
    await dialogo.waitFor({ state: 'detached', timeout: 3000 }).catch(() => {})
  } catch (e) {
    problemas.push(`no se pudo revisar «Te deben»: ` + String(e.message).split('\n')[0])
  }
}

// El lápiz de `nombre` abre «Editar meta» con su nombre; Escape lo cierra y el foco vuelve al lápiz.
async function revisarLapiz(page, nombre, que, problemas) {
  const lapiz = filaMeta(page, nombre).getByRole('button', { name: `Editar «${nombre}»` })
  if ((await lapiz.getAttribute('title')) !== 'Editar') problemas.push(`${que}: el lápiz no lleva title="Editar"`)
  await lapiz.click()
  const editar = page.getByRole('dialog', { name: 'Editar meta' })
  await editar.waitFor({ timeout: 5000 })
  const valor = await editar.getByLabel('Nombre').inputValue()
  if (valor !== nombre) problemas.push(`${que}: el lápiz abrió «Editar meta» con el nombre «${valor}», no «${nombre}»`)
  await page.keyboard.press('Escape')
  await editar.waitFor({ state: 'hidden', timeout: 5000 })
  const ok = await page
    .waitForFunction((n) => document.activeElement?.getAttribute('aria-label') === `Editar «${n}»`, nombre, { timeout: 3000 })
    .then(() => true, () => false)
  if (!ok) problemas.push(`${que}: tras Escape el foco no volvió al lápiz de «${nombre}» (está en «${await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent?.trim().slice(0, 30))}»)`)
}

// El anillo de foco del teclado en la casilla de `etiqueta` se ve: al menos
// 2 px y contraste ≥ 3:1 con el fondo de la tarjeta (WCAG 1.4.11). Se llega
// con Shift+Tab y Tab para que cuente como foco del teclado.
async function revisarAnilloCasilla(page, etiqueta, que, problemas) {
  const casilla = page.getByRole('checkbox', { name: etiqueta })
  await casilla.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  const r = await casilla.evaluate((el) => {
    const rgb = (c) => c.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0]
    const lum = ([r, g, b]) => {
      const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
    }
    const s = getComputedStyle(el)
    const fondo = getComputedStyle(el.closest('.meta-tarjeta')).backgroundColor
    const [a, b] = [lum(rgb(s.outlineColor)), lum(rgb(fondo))].sort((x, y) => y - x)
    return { enfocada: document.activeElement === el, estilo: s.outlineStyle, ancho: parseFloat(s.outlineWidth), contraste: (a + 0.05) / (b + 0.05) }
  })
  if (!r.enfocada) problemas.push(`${que}: con Tab el foco no llega a la casilla «${etiqueta}»`)
  else if (r.estilo === 'none' || r.ancho < 2 || r.contraste < 3)
    problemas.push(`${que}: el foco del teclado en la casilla no se ve (${r.estilo} ${r.ancho}px, contraste ${r.contraste.toFixed(2)}:1)`)
}

// Editar «Viaje demo» y pasarla al otro ámbito: queda en la columna de ese
// ámbito, a la vista (en celular el selector se pasa a esa columna) y con el
// foco en su lápiz. Luego la regresa a Personal.
async function revisarCambioDeAmbito(page, tam, problemas) {
  for (const [opcion, ambito] of [['Del negocio', 'negocio'], ['Personal', 'personal']]) {
    await filaMeta(page, 'Viaje demo').getByRole('button', { name: 'Editar «Viaje demo»' }).click()
    const editar = page.getByRole('dialog', { name: 'Editar meta' })
    await editar.waitFor({ timeout: 5000 })
    await editar.locator('select[id$="-ambito"]').selectOption({ label: opcion })
    await editar.getByRole('button', { name: 'Guardar' }).click()
    await editar.waitFor({ state: 'hidden', timeout: 5000 })
    const ok = await page
      .waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Editar «Viaje demo»', null, { timeout: 3000 })
      .then(() => true, () => false)
    if (!ok) problemas.push(`metas: tras pasar «Viaje demo» a ${opcion} el foco no está en su lápiz (está en ${await page.evaluate(() => document.activeElement?.tagName)})`)
    const fila = filaMeta(page, 'Viaje demo')
    const col = await fila.evaluate((li) => li.closest('.metas-columna')?.dataset.ambito).catch(() => '')
    if (col !== ambito) problemas.push(`metas: tras pasar «Viaje demo» a ${opcion} está en la columna «${col}»`)
    if (!(await fila.isVisible())) problemas.push(`metas: tras pasar «Viaje demo» a ${opcion} no se ve`)
    if (tam === 'movil') {
      const pulsado = await page.locator('.metas-selector button[aria-pressed="true"]').textContent()
      if (!pulsado.startsWith(ambito === 'negocio' ? 'Negocio' : 'Personal')) problemas.push(`metas: tras pasar «Viaje demo» a ${opcion} el selector sigue en «${pulsado}»`)
    }
  }
}

// Vista Metas: dos columnas (Personal a la izquierda, Negocio a la derecha) en
// escritorio y una a la vez con su selector en celular; en cada columna los
// grupos en orden, sin metas del otro ámbito. Avance con barra y texto, chips,
// sin style, contraste, tamaños, el enlace en otra pestaña, +1, la casilla con
// clic y Espacio, el lápiz y el diálogo con teclado (error junto al campo con el
// foco ahí, guardar con Enter y eliminar). Capturas `metas-<tema>-<tamaño>.png`
// (página completa), `metas-negocio-<tema>-movil.png` y `metas-dialogo-*`.
async function revisarMetas(page, estado, salida, tema, tam, problemas) {
  const raiz = page.locator('.metas')
  try {
    await raiz.locator('.meta-tarjeta').first().waitFor({ timeout: 10000 })
    await page.waitForFunction(() => !/Calculando|Cargando/.test(document.querySelector('.metas')?.innerText ?? 'Cargando'), null, { timeout: 10000 })
    if (await raiz.getByRole('group', { name: 'Filtrar metas' }).count()) problemas.push('metas: sigue el filtro Todas/Personal/Negocio')
    const ambitoDe = Object.fromEntries(estado.metas().map((r) => JSON.parse(r.payload)).map((m) => [m.nombre, m.ambito]))
    const columnas = await page.evaluate(() =>
      [...document.querySelectorAll('.metas-columna')].map((c) => {
        const caja = c.getBoundingClientRect()
        return {
          ambito: c.dataset.ambito,
          titulo: c.querySelector('h2')?.firstChild?.textContent.trim(),
          visible: c.getClientRects().length > 0,
          caja: { left: caja.left, right: caja.right, top: caja.top },
          grupos: [...c.querySelectorAll('.metas-grupo h3')].map((h) => h.firstChild.textContent.trim()),
          nombres: [...c.querySelectorAll('.meta-nombre')].map((b) => b.textContent.trim()),
        }
      }),
    )
    if (columnas.map((c) => c.ambito).join() !== 'personal,negocio' || columnas.map((c) => c.titulo).join() !== 'Personal,Negocio')
      problemas.push(`metas: las columnas son ${columnas.map((c) => c.titulo).join(', ')}; se esperaba Personal, Negocio`)
    for (const c of columnas) {
      const ajenas = c.nombres.filter((n) => ambitoDe[n] !== c.ambito)
      if (ajenas.length) problemas.push(`metas: en la columna ${c.titulo} hay metas de otro ámbito: ${ajenas.join(', ')}`)
      if (!c.nombres.length) problemas.push(`metas: la columna ${c.titulo} no tiene tarjetas`)
    }
    const esperados = { personal: ['Este mes', 'Este año', 'Algún día', 'Logradas'], negocio: ['Este mes', 'Pasadas'] }
    for (const c of columnas)
      if (JSON.stringify(c.grupos) !== JSON.stringify(esperados[c.ambito])) problemas.push(`metas: los grupos de ${c.titulo} son ${c.grupos.join(', ')}; se esperaba ${esperados[c.ambito].join(', ')}`)
    const [per, neg] = columnas
    const selector = raiz.getByRole('group', { name: 'Ver metas' })
    if (tam === 'escritorio') {
      if (!per?.visible || !neg?.visible) problemas.push('metas: en escritorio no se ven las dos columnas')
      else if (!(per.caja.right <= neg.caja.left) || Math.abs(per.caja.top - neg.caja.top) > 2)
        problemas.push(`metas: las columnas no van lado a lado (Personal ${JSON.stringify(per.caja)}, Negocio ${JSON.stringify(neg.caja)})`)
      if (await selector.isVisible()) problemas.push('metas: en escritorio se ve el selector Personal | Negocio')
    } else {
      if (!(await selector.isVisible())) problemas.push('metas: en celular no está el selector Personal | Negocio')
      const botones = await selector.getByRole('button').evaluateAll((bs) => bs.map((b) => [b.textContent.replace(/\s+/g, ' ').trim(), b.getAttribute('aria-pressed')]))
      if (JSON.stringify(botones) !== JSON.stringify([['Personal 5', 'true'], ['Negocio 3', 'false']])) problemas.push(`metas: el selector es ${JSON.stringify(botones)}`)
      if (!per?.visible || neg?.visible) problemas.push('metas: en celular, al entrar, no se ve solo la columna Personal')
    }
    const grupoDe = (nombre) => filaMeta(page, nombre).evaluate((li) => li.closest('.metas-grupo').querySelector('h3').firstChild.textContent.trim())
    for (const [nombre, grupo] of [['Llamar a clientes demo', 'Pasadas'], ['Terminar un curso demo', 'Logradas'], ['Laptop demo', 'Este año'], ['Viaje demo', 'Algún día']])
      if ((await grupoDe(nombre)) !== grupo) problemas.push(`metas: «${nombre}» no está en ${grupo}`)
    const laptop = filaMeta(page, 'Laptop demo')
    if (!(await laptop.locator('progress').count())) problemas.push('metas: la compra con apartado no lleva barra de avance')
    if (!/Te faltan \$[\d,]+\.\d\d/.test(await laptop.innerText())) problemas.push('metas: la compra con apartado no dice «Te faltan $X»')
    if (!(await laptop.locator('.chip').filter({ hasText: /^(estimado|capturado|desactualizado)$/ }).count())) problemas.push('metas: la compra con apartado no lleva el chip del saldo')
    if (await raiz.locator('.meta-tarjeta .chip').filter({ hasText: /^(Personal|Negocio)$/ }).count()) problemas.push('metas: las tarjetas de la vista llevan el chip de ámbito')
    if (!/Vas en \$/.test(await textoDe(filaMeta(page, 'Ganancia del mes demo')))) problemas.push('metas: la ganancia del mes no dice «Vas en $X de $Y»')
    if (!/Vas en 4 km · te faltan 1 km/.test(await textoDe(filaMeta(page, 'Correr más lejos demo')))) problemas.push('metas: la medida no dice «Vas en 4 km · te faltan 1 km»')
    // Lograda: casilla marcada, nombre tachado, chip «Lograda»; sin «Pendiente» en ningún lado.
    const curso = filaMeta(page, 'Terminar un curso demo')
    if (!(await curso.getByRole('checkbox', { name: 'Ya lo logré: Terminar un curso demo' }).isChecked())) problemas.push('metas: la meta lograda no lleva la casilla marcada')
    if (!(await curso.locator('.meta-nombre.tachada').count()) || !(await curso.locator('.chip', { hasText: /^Lograda$/ }).count())) problemas.push('metas: la meta lograda no va tachada con su chip «Lograda»')
    if (/\bPendiente\b/.test(await textoDe(raiz))) problemas.push('metas: alguna tarjeta dice «Pendiente»')
    // Lo calculado (hábito con veces, ganancia, medida) no lleva casilla.
    for (const n of ['Ir al gimnasio demo', 'Ganancia del mes demo', 'Correr más lejos demo'])
      if (await filaMeta(page, n).getByRole('checkbox').count()) problemas.push(`metas: «${n}» lleva casilla y su estado se calcula`)
    // Con `locator` (no por rol): en celular la columna del negocio está oculta.
    const enlace = filaMeta(page, 'Letrero demo').locator('a.meta-enlace', { hasText: 'Ver enlace' })
    if ((await enlace.getAttribute('rel')) !== 'noopener noreferrer' || (await enlace.getAttribute('target')) !== '_blank') problemas.push('metas: el enlace no lleva rel="noopener noreferrer" target="_blank"')
    if (!(await page.locator('.metas-columna-cabeza').filter({ hasText: /Te faltan \$[\d,]+\.\d\d/ }).count())) problemas.push('metas: no hay totales en el encabezado de las columnas')
    await revisarChipsYEstilos(page, '.metas', 'metas', problemas)
    await revisarContraste(page, '.metas', 'metas', problemas)
    await revisarTamanos(page, '.metas', 'metas', problemas)
    await revisarDesborde(page, problemas)
    await page.evaluate(() => window.scrollTo(0, 0))
    const archivo = join(salida, `metas-${tema}-${tam}.png`)
    await page.screenshot({ path: archivo, fullPage: true })
    console.log(`ok ${archivo} (vista)`)

    // Celular: «Negocio» muestra solo la columna del negocio.
    if (tam === 'movil') {
      await selector.getByRole('button', { name: /^Negocio/ }).click()
      if ((await selector.getByRole('button', { name: /^Negocio/ }).getAttribute('aria-pressed')) !== 'true') problemas.push('metas: «Negocio» no queda con aria-pressed')
      const vis = await page.evaluate(() => [...document.querySelectorAll('.metas-columna')].map((c) => [c.dataset.ambito, c.getClientRects().length > 0]))
      if (JSON.stringify(vis) !== JSON.stringify([['personal', false], ['negocio', true]])) problemas.push(`metas: con «Negocio» las columnas visibles son ${JSON.stringify(vis)}`)
      if (await filaMeta(page, 'Ir al gimnasio demo').isVisible()) problemas.push('metas: con «Negocio» se ven las personales')
      if (!(await filaMeta(page, 'Letrero demo').isVisible())) problemas.push('metas: con «Negocio» no se ven las del negocio')
      await revisarContraste(page, '.metas', 'metas negocio', problemas)
      await revisarTamanos(page, '.metas', 'metas negocio', problemas)
      await revisarDesborde(page, problemas)
      await page.evaluate(() => window.scrollTo(0, 0))
      const nArchivo = join(salida, `metas-negocio-${tema}-movil.png`)
      await page.screenshot({ path: nArchivo, fullPage: true })
      console.log(`ok ${nArchivo} (columna Negocio)`)
      await selector.getByRole('button', { name: /^Personal/ }).click()
      await filaMeta(page, 'Ir al gimnasio demo').waitFor({ timeout: 5000 })
    }

    await sumarUnaVez(page, estado, problemas, 'metas')
    await revisarAnilloCasilla(page, 'Ya lo compré: Laptop demo', 'metas', problemas)
    // La casilla: a «Logradas» y de regreso, con clic y con Espacio, y el foco en ella.
    await revisarCasilla(page, estado, 'Laptop demo', 'Ya lo compré: Laptop demo', 'meta-laptop-demo', true, 'metas', problemas)
    await revisarLapiz(page, 'Viaje demo', 'metas', problemas)
    await revisarCambioDeAmbito(page, tam, problemas)

    const enfocado = () => page.evaluate(() => ({ texto: document.activeElement?.textContent?.trim() }))
    // «Anotar medida»: el error se liga al campo y Cancelar regresa el foco.
    const medida = filaMeta(page, 'Correr más lejos demo')
    await medida.getByRole('button', { name: 'Anotar medida' }).click()
    await medida.getByRole('button', { name: 'Guardar medida' }).click()
    await medida.getByRole('alert').waitFor({ timeout: 5000 })
    const campo = await page.evaluate(() => ({ invalido: document.activeElement?.getAttribute('aria-invalid'), describe: document.activeElement?.getAttribute('aria-describedby') }))
    if (campo.invalido !== 'true' || !campo.describe) problemas.push('metas: el error de «Anotar medida» no queda en el campo con aria-invalid y aria-describedby')
    await medida.getByRole('button', { name: 'Cancelar' }).click()
    await page.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Anotar medida', null, { timeout: 3000 }).catch(() => {})
    const f = await enfocado()
    if (f.texto !== 'Anotar medida') problemas.push(`metas: tras Cancelar en «Anotar medida» el foco está en «${f.texto}»`)

    // El diálogo con teclado: Enter abre, Escape cierra (y el foco vuelve al botón).
    const agregar = raiz.locator('.fin-title-acciones').getByRole('button', { name: 'Agregar meta' })
    await agregar.focus()
    await page.keyboard.press('Enter')
    const dialogo = page.getByRole('dialog', { name: 'Agregar meta' })
    await dialogo.waitFor({ timeout: 5000 })
    if (!(await page.evaluate(() => !!document.activeElement?.closest('dialog')))) problemas.push('metas: al abrir el diálogo el foco no está dentro')
    await page.keyboard.press('Escape')
    await dialogo.waitFor({ state: 'hidden', timeout: 5000 })
    await agregar.focus()
    await page.keyboard.press('Enter')
    await dialogo.waitFor({ timeout: 5000 })
    // Guardar sin nombre: el error va junto al campo y el foco a él.
    const nombre = dialogo.getByLabel('Nombre')
    await nombre.focus()
    await page.keyboard.press('Enter')
    await dialogo.locator('.field-error').filter({ hasText: 'Escribe el nombre de la meta.' }).waitFor({ timeout: 5000 })
    const foco = await page.evaluate(() => ({ invalido: document.activeElement?.getAttribute('aria-invalid'), describe: document.activeElement?.getAttribute('aria-describedby') }))
    if (foco.invalido !== 'true' || !foco.describe) problemas.push('metas: tras el error el foco no está en Nombre con aria-invalid')
    await revisarChipsYEstilos(page, '.metas', 'metas con el diálogo', problemas)
    const dArchivo = join(salida, `metas-dialogo-${tema}-${tam}.png`)
    await page.screenshot({ path: dArchivo })
    const posts = estado.postsMetas
    await page.keyboard.type('Meta de teclado demo')
    await page.keyboard.press('Enter')
    await dialogo.waitFor({ state: 'hidden', timeout: 5000 })
    await page.getByRole('status').filter({ hasText: 'Agregaste la meta «Meta de teclado demo».' }).waitFor({ timeout: 5000 })
    const nueva = estado.metas().find((r) => JSON.parse(r.payload).nombre === 'Meta de teclado demo')
    if (estado.postsMetas !== posts + 1 || !nueva) problemas.push('metas: guardar con Enter no creó la fila')
    else if (!nueva.$permissions.includes(`delete("user:${usuario.$id}")`)) problemas.push('metas: la fila nueva no lleva los permisos del dueño')
    if ((await grupoDe('Meta de teclado demo').catch(() => '')) !== 'Este mes') problemas.push('metas: la meta nueva no está en «Este mes»')
    if ((await filaMeta(page, 'Meta de teclado demo').evaluate((li) => li.closest('.metas-columna')?.dataset.ambito).catch(() => '')) !== 'personal') problemas.push('metas: la meta nueva no está en la columna Personal')
    console.log(`ok ${dArchivo} (diálogo con teclado)`)

    // Eliminar desde el lápiz, con confirmación.
    await filaMeta(page, 'Meta de teclado demo').getByRole('button', { name: 'Editar «Meta de teclado demo»' }).click()
    const editar = page.getByRole('dialog', { name: 'Editar meta' })
    await editar.waitFor({ timeout: 5000 })
    page.once('dialog', (d) => d.accept())
    await editar.getByRole('button', { name: 'Eliminar meta' }).click()
    await editar.waitFor({ state: 'hidden', timeout: 5000 })
    await filaMeta(page, 'Meta de teclado demo').waitFor({ state: 'detached', timeout: 5000 })
    if (estado.metas().some((r) => r.$id === nueva?.$id)) problemas.push('metas: «Eliminar meta» no borró la fila')
  } catch (e) {
    problemas.push('no se pudo revisar Metas: ' + String(e.message).split('\n')[0])
  }
}

// Inicio: «Tus metas de <mes>» debajo de la tarjeta del SAT (no la mueve ni la
// tapa), con hasta 3 tarjetas del mes (casilla, lápiz y chip de ámbito), la
// casilla que se queda en su lugar, el lápiz y el +1 del hábito. Captura `inicio-metas-*`.
async function revisarMetasInicio(page, estado, salida, tema, tam, problemas) {
  const tarjeta = page.locator('.metas-inicio')
  try {
    await tarjeta.locator('.meta-tarjeta').first().waitFor({ timeout: 10000 })
    await page.waitForFunction(() => !/Calculando|Cargando/.test(document.querySelector('.metas-inicio')?.innerText ?? 'Cargando'), null, { timeout: 10000 })
    const filas = await tarjeta.locator('.meta-tarjeta').count()
    if (filas < 1 || filas > 3) problemas.push(`inicio: la tarjeta de metas muestra ${filas} metas (de 1 a 3)`)
    const cajas = await page.evaluate(() => {
      const caja = (el) => el?.getBoundingClientRect()
      return { sat: caja(document.querySelector('section[aria-labelledby="pago-titulo"]')), metas: caja(document.querySelector('.metas-inicio')) }
    })
    if (!cajas.sat || !cajas.metas || cajas.metas.top < cajas.sat.bottom) problemas.push('inicio: la tarjeta de metas no va debajo de la del SAT')
    const sinAmbito = await tarjeta.locator('.meta-tarjeta').evaluateAll((ts) => ts.filter((t) => ![...t.querySelectorAll('.chip')].some((c) => /^(Personal|Negocio)$/.test(c.textContent.trim()))).length)
    if (sinAmbito) problemas.push(`inicio: ${sinAmbito} tarjetas de metas sin chip de ámbito`)
    await revisarChipsYEstilos(page, '.metas-inicio', 'inicio-metas', problemas)
    await revisarContraste(page, '.metas-inicio', 'inicio-metas', problemas)
    await revisarTamanos(page, '.metas-inicio', 'inicio-metas', problemas)
    await tarjeta.scrollIntoViewIfNeeded()
    const archivo = join(salida, `inicio-metas-${tema}-${tam}.png`)
    await tarjeta.screenshot({ path: archivo })
    // Palomeada aquí, «Letrero demo» se queda (marcada) para poder desmarcarla.
    await revisarCasilla(page, estado, 'Letrero demo', 'Ya lo compré: Letrero demo', 'meta-letrero-demo', false, 'inicio-metas', problemas)
    if ((await tarjeta.locator('.meta-tarjeta').count()) !== filas) problemas.push('inicio: palomear una meta cambió cuántas se ven')
    await revisarLapiz(page, 'Letrero demo', 'inicio-metas', problemas)
    await sumarUnaVez(page, estado, problemas, 'inicio-metas')
    await revisarAnilloCasilla(page, 'Ya lo compré: Letrero demo', 'inicio-metas', problemas)
    // Pasarla a otro periodo desde su lápiz la saca de la lista: el foco va a «Ver todas».
    await filaMeta(page, 'Ir al gimnasio demo').getByRole('button', { name: 'Editar «Ir al gimnasio demo»' }).click()
    const editar = page.getByRole('dialog', { name: 'Editar meta' })
    await editar.waitFor({ timeout: 5000 })
    await editar.locator('select[id$="-para"]').selectOption('este-ano')
    await editar.getByRole('button', { name: 'Guardar' }).click()
    await editar.waitFor({ state: 'hidden', timeout: 5000 })
    await tarjeta.getByRole('status').filter({ hasText: 'Ya no es de este mes' }).waitFor({ timeout: 5000 })
    const aVerTodas = await page
      .waitForFunction(() => document.activeElement?.textContent?.trim() === 'Ver todas', null, { timeout: 3000 })
      .then(() => true, () => false)
    if (!aVerTodas) problemas.push(`inicio-metas: tras pasar una meta a otro periodo el foco está en ${await page.evaluate(() => document.activeElement?.tagName)}, no en «Ver todas»`)
    console.log(`ok ${archivo} (tarjeta de metas)`)
    await page.evaluate(() => window.scrollTo(0, 0))
  } catch (e) {
    problemas.push('no se pudo revisar la tarjeta de metas de Inicio: ' + String(e.message).split('\n')[0])
  }
}

const navegador = await chromium.launch()
let fallos = 0
try {
  if (modoCifras) {
    const ctx = await navegador.newContext({ viewport: tamanos.escritorio, deviceScaleFactor: 1, colorScheme: 'light', locale: 'es-MX' })
    const page = await ctx.newPage()
    const problemas = []
    page.on('console', (m) => {
      if (m.type() === 'error') problemas.push(`console.error: ${m.text()}`)
      else if (/content security policy/i.test(m.text())) problemas.push(`CSP: ${m.text()}`)
    })
    page.on('pageerror', (e) => problemas.push(`pageerror: ${e.message}`))
    await simular(page, true)
    try {
      const leido = await cifras(page)
      if (problemas.length) throw new Error(problemas.join('\n  '))
      process.stdout.write(JSON.stringify(leido, null, 2) + '\n')
    } catch (e) {
      fallos++
      console.error(`FALLO cifras: ${e.message}`)
    }
    await ctx.close()
  }
  for (const vista of elegidas) {
    // Movimientos táctil va aparte (`revisarDeslizar`): otro contexto, solo móvil.
    if (vista === 'movimientos') continue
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
        const estado = await simular(page, vista !== 'acceso' && vista !== 'pendiente')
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
        const graficas = {
          inicio: ['.g-plot .recharts-surface', 'la gráfica de ventas y compras'],
          finanzas: ['.fin-wide .g-plot .recharts-surface', 'la gráfica de evolución del total'],
        }
        if (graficas[vista]) {
          const [selector, nombre] = graficas[vista]
          const grafica = page.locator(selector).first()
          await grafica.waitFor({ timeout: 5000 }).catch(() => {})
          const caja = await grafica.boundingBox().catch(() => null)
          if (!caja) problemas.push(`no apareció ${nombre}`)
          else {
            await grafica.hover({ position: { x: caja.width * 0.92, y: caja.height * 0.6 } })
            const tip = await page.locator('.g-tip').first().waitFor({ timeout: 3000 }).then(() => true, () => false)
            if (!tip) problemas.push(`${nombre} no mostró el tooltip`)
            await page.mouse.move(0, 0)
            await page.evaluate(() => window.scrollTo(0, 0))
            await page.waitForTimeout(300)
          }
        }
        if (vista.startsWith('pendiente')) await revisarPendiente(page, vista, problemas)
        if (vista === 'finanzas' || vista === 'inicio') await revisarPorPagar(page, vista, problemas)
        // Sin acuse del mes del pago (desde el día 18, el mes en curso con monto), la tarjeta grande.
        if (vista === 'inicio' && !lista.some((r) => r.month === mesSat) && !(await page.locator('.hero-pago').count()))
          problemas.push('sin acuse del mes del pago al SAT no aparece la tarjeta grande')
        const archivo = join(salida, `${vista}-${tema}-${tam}.png`)
        // Metas guarda su captura en `revisarMetas`, ya con todo calculado.
        // Finanzas y Configuración van siempre en página completa (las secciones
        // de token están al final de Configuración).
        if (vista !== 'metas')
          await page.screenshot({ path: archivo, fullPage: process.env.COMPLETA === '1' || vista === 'finanzas' || vista === 'configuracion' })
        if (vista === 'finanzas') {
          await revisarFinanzasAvisos(page, problemas)
          await revisarOrdenFinanzas(page, tam, problemas)
          await revisarDeuda(page, join(salida, `finanzas-deuda-abierta-${tema}-${tam}.png`), tam, problemas)
          await revisarFocoIgnorado(page, join(salida, `finanzas-foco-ignorado-${tema}-${tam}.png`), problemas)
          await revisarDesborde(page, problemas)
          await revisarCorreccion(page, estado, problemas)
        }
        if (vista === 'configuracion') await revisarConfiguracion(page, problemas, join(salida, `configuracion-${tema}-${tam}`))
        if (vista !== 'finanzas') await revisarDesborde(page, problemas)
        if (vista === 'finanzas') await revisarTendencia(page, join(salida, `finanzas-tendencia-${tema}-${tam}`), problemas)
        if (vista === 'finanzas') await revisarCalendario(page, join(salida, `finanzas-calendario-${tema}-${tam}`), tam, problemas)
        if (vista === 'finanzas') await revisarTarjetaNueva(page, join(salida, `finanzas-tarjeta-${tema}-${tam}.png`), problemas)
        if (vista === 'finanzas') await revisarAnotarPago(page, estado, join(salida, `finanzas-pago-${tema}-${tam}.png`), problemas)
        if (vista === 'finanzas') await revisarMsiMensualidad(page, join(salida, `finanzas-msi-${tema}-${tam}.png`), problemas)
        if (vista === 'finanzas') await revisarSaldos(page, join(salida, `finanzas-saldos-${tema}-${tam}.png`), problemas)
        if (vista === 'finanzas') await revisarMapa(page, estado, join(salida, `finanzas-mapa-${tema}-${tam}.png`), tam, problemas)
        if (vista === 'finanzas') await revisarSubirRapido(page, estado, problemas)
        if (vista === 'finanzas') await revisarSalirYVolver(page, estado, problemas)
        if (vista === 'finanzas') await revisarCajita(page, estado, join(salida, `finanzas-cajita-${tema}-${tam}`), problemas)
        if (vista === 'finanzas') await revisarCajitaSinCajitas(page, estado, join(salida, `finanzas-cajita-sin-cajitas-${tema}-${tam}.png`), problemas)
        if (vista === 'finanzas') await revisarGastoManual(page, estado, salida, tema, tam, problemas)
        if (vista === 'finanzas') await revisarGastoTitulo(page, estado, salida, tema, tam, problemas)
        if (vista === 'finanzas') await revisarGastoAMeses(page, estado, salida, tema, tam, problemas)
        if (vista === 'finanzas') await revisarFueAMeses(page, estado, salida, tema, tam, problemas)
        if (vista === 'finanzas') await revisarPrestamos(page, estado, salida, tema, tam, problemas)
        if (vista === 'metas') await revisarMetas(page, estado, salida, tema, tam, problemas)
        if (vista === 'inicio') await revisarMetasInicio(page, estado, salida, tema, tam, problemas)
        if (vista === 'inicio') await revisarGastoInicio(page, estado, salida, tema, tam, problemas)
        if (vista === 'inicio') await revisarAMesesInicio(page, estado, salida, tema, tam, problemas)
        // Al final: borra Mercado Pago Demo de lo guardado.
        if (vista === 'inicio') await revisarAMesesTarjetaBorrada(page, estado, problemas)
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
        // 401 esperado sin sesión: el navegador lo registra como error de red.
        const reales = problemas.filter((p) => !((vista === 'acceso' || vista === 'pendiente') && /401/.test(p)))
        if (reales.length) {
          fallos++
          console.error(`FALLO ${vista}-${tema}-${tam}:\n  ${reales.join('\n  ')}`)
        } else console.log(`ok ${archivo}`)
        await ctx.close()
      }
    }
  }
  if (elegidas.includes('movimientos')) fallos += await revisarDeslizar()
  if (elegidas.includes('inicio')) await revisarAlCorriente()
  const vistasFalla = elegidas.filter((v) => ['inicio', 'finanzas', 'configuracion'].includes(v))
  if (vistasFalla.length) await revisarFallas(vistasFalla)
} finally {
  await navegador.close()
  servidor.close()
}
process.exit(fallos ? 1 : 0)
