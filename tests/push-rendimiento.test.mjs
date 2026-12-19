// Notificación diaria del rendimiento estimado de ayer: se lee como el dueño,
// se calcula con rendimientoDelDia y se manda a todas las suscripciones; una
// suscripción caducada (404/410) se borra. Datos falsos y genéricos.
import test from 'node:test'
import assert from 'node:assert/strict'
import { avisarRendimiento } from '../server/push.ts'
import { contenidoRendimiento } from '../src/push.ts'
import { rendimientoDelDia } from '../src/rendimiento.ts'
import { movimientosDe } from '../src/movimientos.ts'
import { avisoDeFila } from '../src/movimientos.ts'
import { readSettings } from '../src/settings.ts'
import { GET } from '../api-src/push/rendimiento.ts'

const NU = 'com.nu.production'
const HOY = '2026-12-18'
const env = { endpoint: 'https://x.test/v1', project: 'p1', key: 'k1', userId: 'u1' }
const JWT = 'jwt-del-duenio'

const saldo = (fecha, monto) => ({ mes: fecha.slice(0, 7), fecha, monto })
const finanzas = ({ turbo = [saldo('2026-12-17', '10000.00')], reserva = [saldo('2026-12-17', '50000.00')] } = {}) => ({
  cuentas: [
    { id: 'n', nombre: 'Nu Débito', institucion: 'Nu', tipo: 'cuenta', saldos: [saldo('2026-12-01', '5000.00')] },
    { id: 't', nombre: 'Cajita Turbo', institucion: 'Nu', tipo: 'apartado', madre: 'n', rendimiento: 13, saldos: turbo },
    { id: 'mp', nombre: 'Mercado Pago', institucion: 'Mercado Pago', tipo: 'cuenta', saldos: [saldo('2026-12-01', '100.00')] },
    { id: 'r', nombre: 'Reserva', institucion: 'Mercado Pago', tipo: 'apartado', madre: 'mp', rendimiento: 10, saldos: reserva },
  ],
})
const sus = (n) => ({
  endpoint: `https://push.example.test/${n}`,
  keys: { p256dh: 'p' + n, auth: 'a' + n },
  creada: `2026-12-0${n}T10:00:00.000Z`,
  nombre: 'Android · Chrome',
})
const prefsDe = (o = {}) => ({
  rfc: 'XAXX010101000',
  finanzas: finanzas(),
  push: { suscripciones: [sus(1), sus(2)] },
  ...o,
})

// Fila de `movimientos` como la guarda la función Go (con los permisos del dueño).
const fila = (id, fecha, titulo, extra = {}) => ({
  $id: id,
  $permissions: ['read("user:u1")', 'update("user:u1")', 'delete("user:u1")'],
  month: fecha.slice(0, 7),
  fecha,
  fuente: NU,
  estado: 'nuevo',
  payload: JSON.stringify({ eventId: 'e-' + id, tipoMensaje: 'notification', recibido: fecha + 'T12:00:00Z', fuente: NU, titulo, texto: '', ...extra }),
})

// Seguridad por fila como Appwrite: con el JWT del dueño solo se ven sus filas.
function appwriteFalso({ filas = [], ajenas = [], prefs = prefsDe() } = {}) {
  const llamadas = []
  const guardadas = []
  const meses = []
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(String(url))
    const metodo = init.method ?? 'GET'
    const h = init.headers ?? {}
    llamadas.push({ path: u.pathname, metodo, headers: h })
    if (u.pathname === '/v1/users/u1/jwts') {
      assert.equal(h['X-Appwrite-Key'], 'k1')
      return Response.json({ jwt: JWT })
    }
    if (u.pathname === '/v1/users/u1/prefs') {
      assert.equal(h['X-Appwrite-Key'], 'k1')
      if (metodo === 'PATCH') {
        guardadas.push(JSON.parse(init.body).prefs)
        return Response.json({})
      }
      return Response.json(prefs)
    }
    if (u.pathname === '/v1/tablesdb/miconta/tables/movimientos/rows') {
      const queries = u.searchParams.getAll('queries[]').map((q) => JSON.parse(q))
      const entre = queries.find((q) => q.method === 'between' && q.attribute === 'month')
      meses.push(entre.values)
      const visibles = h['X-Appwrite-Key'] ? [...filas, ...ajenas] : h['X-Appwrite-JWT'] === JWT ? filas : []
      const [desde, hasta] = entre.values
      return Response.json({ rows: visibles.filter((r) => r.month >= desde && r.month <= hasta) })
    }
    throw new Error('ruta inesperada ' + u.pathname)
  }
  return { fetchImpl, llamadas, guardadas, meses }
}

function enviarFalso(fallas = {}) {
  const llamadas = []
  const enviar = async (s, cuerpo, opciones) => {
    llamadas.push({ s, cuerpo, opciones })
    const f = fallas[s.endpoint]
    if (f) throw f
    return { statusCode: 201 }
  }
  return { enviar, llamadas }
}

test('avisarRendimiento manda a cada suscripción el rendimiento estimado de ayer', async () => {
  const { fetchImpl, guardadas, meses } = appwriteFalso()
  const { enviar, llamadas } = enviarFalso()
  const r = await avisarRendimiento({ env, enviar, hoy: HOY, fetchImpl })
  assert.deepEqual(r, { enviados: 2, borradas: 0 })
  assert.deepEqual(llamadas.map((l) => l.s.endpoint), [sus(1).endpoint, sus(2).endpoint])
  for (const l of llamadas) {
    assert.deepEqual(JSON.parse(l.cuerpo), {
      titulo: 'Rendimiento de ayer',
      cuerpo: 'Tus apartados generaron aprox. $17.26 ayer. Reserva $13.70, Cajita Turbo $3.56',
      url: '/',
      etiqueta: 'rendimiento',
    })
    assert.deepEqual(l.opciones, { TTL: 43200, urgency: 'normal' })
  }
  // Avisos del mes de ayer y del anterior.
  assert.deepEqual(meses, [['2026-11', '2026-12']])
  assert.deepEqual(guardadas, [])
})

test('avisarRendimiento lee los avisos como el dueño y un retiro contestado baja la base', async () => {
  const prefs = prefsDe({ finanzas: finanzas({ turbo: [saldo('2026-12-01', '10000.00')], reserva: [] }) })
  const retiro = fila('m1', '2026-12-10', 'Retiraste dinero de tu Cajita', { cajita: { monto: '4000.00', cuentaId: 't' } })
  const ajena = fila('m2', '2026-12-11', 'Retiraste dinero de tu Cajita', { cajita: { monto: '5000.00', cuentaId: 't' } })
  const { fetchImpl, llamadas: lecturas } = appwriteFalso({ filas: [retiro], ajenas: [ajena], prefs })
  const { enviar, llamadas } = enviarFalso()
  await avisarRendimiento({ env, enviar, hoy: HOY, fetchImpl })
  const settings = readSettings(prefs)
  const movs = movimientosDe([avisoDeFila(retiro)], settings.reglas, [])
  const esperado = contenidoRendimiento(rendimientoDelDia(settings.finanzas, movs, '2026-12-17'))
  const sinRetiro = contenidoRendimiento(rendimientoDelDia(settings.finanzas, [], '2026-12-17'))
  assert.notDeepEqual(esperado, sinRetiro)
  assert.equal(llamadas[0].cuerpo, JSON.stringify(esperado))
  const lectura = lecturas.find((l) => l.path.includes('/tablesdb/'))
  assert.equal(lectura.headers['X-Appwrite-JWT'], JWT)
  assert.ok(!('X-Appwrite-Key' in lectura.headers))
})

test('el primer día del mes calcula el último día del mes anterior', async () => {
  const prefs = prefsDe({ finanzas: finanzas({ turbo: [saldo('2026-12-31', '10000.00')], reserva: [] }) })
  const { fetchImpl, meses } = appwriteFalso({ prefs })
  const { enviar, llamadas } = enviarFalso()
  await avisarRendimiento({ env, enviar, hoy: '2027-01-01', fetchImpl })
  assert.deepEqual(meses, [['2026-11', '2026-12']])
  assert.equal(JSON.parse(llamadas[0].cuerpo).cuerpo, 'Tus apartados generaron aprox. $3.56 ayer.')
})

test("con rendimiento: false no manda nada ni lee los avisos", async () => {
  const prefs = prefsDe({ push: { suscripciones: [sus(1)], rendimiento: false } })
  const { fetchImpl, llamadas: lecturas, guardadas } = appwriteFalso({ prefs })
  const { enviar, llamadas } = enviarFalso()
  const r = await avisarRendimiento({ env, enviar, hoy: HOY, fetchImpl })
  assert.deepEqual(r, { enviados: 0, borradas: 0, motivo: 'desactivado' })
  assert.equal(llamadas.length, 0)
  assert.ok(!lecturas.some((l) => l.path.includes('/tablesdb/')))
  assert.deepEqual(guardadas, [])
})

test("sin suscripciones válidas da 'sin suscripciones' y no lee los avisos", async () => {
  for (const push of [undefined, { suscripciones: [] }, { suscripciones: [{ endpoint: 'http://inseguro' }] }]) {
    const { fetchImpl, llamadas: lecturas } = appwriteFalso({ prefs: prefsDe({ push }) })
    const { enviar, llamadas } = enviarFalso()
    const r = await avisarRendimiento({ env, enviar, hoy: HOY, fetchImpl })
    assert.deepEqual(r, { enviados: 0, borradas: 0, motivo: 'sin suscripciones' })
    assert.equal(llamadas.length, 0)
    assert.ok(!lecturas.some((l) => l.path.includes('/tablesdb/')))
  }
})

test("con rendimiento total de 0 no manda nada: 'sin rendimiento'", async () => {
  const sinTasa = { cuentas: finanzas().cuentas.map(({ rendimiento: _, ...c }) => c) }
  const casos = [
    prefsDe({ finanzas: sinTasa }),
    prefsDe({ finanzas: finanzas({ turbo: [], reserva: [] }) }),
    prefsDe({ finanzas: undefined }),
  ]
  for (const prefs of casos) {
    const { fetchImpl, guardadas } = appwriteFalso({ prefs })
    const { enviar, llamadas } = enviarFalso()
    const r = await avisarRendimiento({ env, enviar, hoy: HOY, fetchImpl })
    assert.deepEqual(r, { enviados: 0, borradas: 0, motivo: 'sin rendimiento' })
    assert.equal(llamadas.length, 0)
    assert.deepEqual(guardadas, [])
  }
})

test('410 borra solo esa suscripción y conserva rendimiento y las demás llaves', async () => {
  const prefs = prefsDe({ push: { suscripciones: [sus(1), sus(2)], rendimiento: true, otra: 'se queda' } })
  const { fetchImpl, guardadas } = appwriteFalso({ prefs })
  const { enviar } = enviarFalso({
    [sus(2).endpoint]: Object.assign(new Error('Received unexpected response code'), { statusCode: 410 }),
  })
  const registros = []
  const r = await avisarRendimiento({ env, enviar, hoy: HOY, fetchImpl, registrar: (m) => registros.push(m) })
  assert.deepEqual(r, { enviados: 1, borradas: 1 })
  assert.equal(guardadas.length, 1)
  assert.deepEqual(guardadas[0].push, { suscripciones: [sus(1)], rendimiento: true, otra: 'se queda' })
  assert.equal(guardadas[0].rfc, 'XAXX010101000')
  assert.deepEqual(registros, [])
})

// ------------------------------------------------------------ handler

const VARS = [
  'CRON_SECRET', 'APPWRITE_ENDPOINT', 'APPWRITE_PROJECT_ID', 'APPWRITE_API_KEY', 'MICONTA_USER_ID',
  'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT',
]
// Llaves con forma válida pero falsas (65 y 32 bytes en base64url): no firman nada real.
const LLAVE_PUBLICA_FALSA = Buffer.alloc(65, 4).toString('base64url')
const LLAVE_PRIVADA_FALSA = Buffer.alloc(32, 7).toString('base64url')
const completo = {
  ...Object.fromEntries(VARS.map((v) => [v, 'x-' + v])),
  APPWRITE_ENDPOINT: 'https://x.test/v1',
  APPWRITE_PROJECT_ID: 'p1',
  APPWRITE_API_KEY: 'k1',
  MICONTA_USER_ID: 'u1',
  VAPID_SUBJECT: 'mailto:alguien@example.test',
  VAPID_PUBLIC_KEY: LLAVE_PUBLICA_FALSA,
  VAPID_PRIVATE_KEY: LLAVE_PRIVADA_FALSA,
}
function conEntorno(valores, fn) {
  const antes = {}
  for (const v of VARS) { antes[v] = process.env[v]; delete process.env[v] }
  Object.assign(process.env, valores)
  return Promise.resolve(fn()).finally(() => {
    for (const v of VARS) antes[v] === undefined ? delete process.env[v] : (process.env[v] = antes[v])
  })
}
const cron = (auth) =>
  GET(new Request('http://x/api/push/rendimiento', { headers: auth ? { authorization: auth } : {} }))

test('/api/push/rendimiento: variable faltante 500, secreto malo 401', async () => {
  await conEntorno({}, async () => {
    const r = await cron('Bearer x-CRON_SECRET')
    assert.equal(r.status, 500)
    assert.equal((await r.json()).error, 'Falta configurar CRON_SECRET.')
  })
  for (const falta of VARS.slice(1)) {
    const { [falta]: _, ...sin } = completo
    await conEntorno(sin, async () => {
      const r = await cron('Bearer x-CRON_SECRET')
      assert.equal(r.status, 500, falta)
      assert.equal((await r.json()).error, `Falta configurar ${falta}.`)
    })
  }
  await conEntorno(completo, async () => {
    for (const auth of [undefined, 'Bearer otro', 'x-CRON_SECRET', 'Bearer ']) {
      const r = await cron(auth)
      assert.equal(r.status, 401, String(auth))
      assert.equal((await r.json()).error, 'No autorizado.')
    }
  })
})

test('/api/push/rendimiento: una variable VAPID mal escrita da 500 y se registra sin su valor', async () => {
  const registros = []
  const original = console.error
  console.error = (...a) => registros.push(a.join(' '))
  try {
    await conEntorno({ ...completo, VAPID_PUBLIC_KEY: 'llave-publica-mal-pegada' }, async () => {
      const r = await cron('Bearer x-CRON_SECRET')
      assert.equal(r.status, 500)
      assert.equal(
        (await r.json()).error,
        'Revisa VAPID_SUBJECT, VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY: alguna está mal escrita.',
      )
    })
  } finally {
    console.error = original
  }
  assert.equal(registros.length, 1)
  assert.match(registros[0], /^Rendimiento: /)
  assert.ok(!registros[0].includes('llave-publica-mal-pegada'))
})

// waitUntil de Vercel lee el contexto de este símbolo; aquí se guarda la promesa para esperarla.
const CONTEXTO = Symbol.for('@vercel/request-context')

test('/api/push/rendimiento responde 200 y hace el trabajo en waitUntil, como el dueño', async () => {
  const prefs = prefsDe({ push: { suscripciones: [sus(1)], rendimiento: false } })
  const { fetchImpl, llamadas } = appwriteFalso({ prefs })
  const pendientes = []
  const fetchOriginal = globalThis.fetch
  const registros = []
  const errorOriginal = console.error
  globalThis[CONTEXTO] = { get: () => ({ waitUntil: (p) => pendientes.push(p) }) }
  globalThis.fetch = fetchImpl
  console.error = (...a) => registros.push(a.join(' '))
  try {
    await conEntorno(completo, async () => {
      const r = await cron('Bearer x-CRON_SECRET')
      assert.equal(r.status, 200)
      assert.deepEqual(await r.json(), { ok: true })
      assert.equal(pendientes.length, 1)
      await pendientes[0]
    })
  } finally {
    delete globalThis[CONTEXTO]
    globalThis.fetch = fetchOriginal
    console.error = errorOriginal
  }
  // Leyó las preferencias del dueño y, desactivado, no siguió.
  assert.ok(llamadas.some((l) => l.path === '/v1/users/u1/prefs'))
  assert.deepEqual(registros, [])
})

test('/api/push/rendimiento: un error del trabajo se registra sin secretos', async () => {
  const pendientes = []
  const fetchOriginal = globalThis.fetch
  const registros = []
  const errorOriginal = console.error
  globalThis[CONTEXTO] = { get: () => ({ waitUntil: (p) => pendientes.push(p) }) }
  globalThis.fetch = async () => { throw new Error('falló con k1 y x-CRON_SECRET') }
  console.error = (...a) => registros.push(a.join(' '))
  try {
    await conEntorno(completo, async () => {
      const r = await cron('Bearer x-CRON_SECRET')
      assert.equal(r.status, 200)
      await pendientes[0]
    })
  } finally {
    delete globalThis[CONTEXTO]
    globalThis.fetch = fetchOriginal
    console.error = errorOriginal
  }
  assert.equal(registros.length, 1)
  assert.match(registros[0], /^Rendimiento: /)
  assert.ok(!registros[0].includes('x-CRON_SECRET'))
})

test('vercel.json agenda el rendimiento a las 14:00 UTC (8:00 en México) sin tocar el cron del consejero', async () => {
  const { readFileSync } = await import('node:fs')
  const v = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'))
  assert.deepEqual(v.crons, [
    { path: '/api/consejero/diario', schedule: '0 14 * * *' },
    { path: '/api/push/rendimiento', schedule: '0 14 * * *' },
  ])
})
