// Envío de la notificación en Vercel: solo para un aviso de cajita de Nu que
// queda pendiente, sin montos, y una suscripción caducada (404/410) se borra
// sin tocar las demás ni otras llaves de prefs. Datos falsos y genéricos.
import test from 'node:test'
import assert from 'node:assert/strict'
import { avisarPendiente } from '../server/push.ts'
import { leerFilaAviso } from '../server/appwrite.ts'
import { contenidoPush } from '../src/push.ts'
import { POST } from '../api-src/push/aviso.ts'
import { GET } from '../api-src/push/clave.ts'

const NU = 'com.nu.production'
const HOY = '2026-12-18'
const env = { endpoint: 'https://x.test/v1', project: 'p1', key: 'k1', userId: 'u1' }
const JWT = 'jwt-del-duenio'

const saldo = (fecha) => ({ mes: fecha.slice(0, 7), fecha, monto: '1000.00' })
const conCajita = {
  cuentas: [
    { id: 'n', nombre: 'Nu Débito', institucion: 'Nu', tipo: 'cuenta', saldos: [saldo('2026-12-10')] },
    { id: 'c', nombre: 'Cajita', institucion: 'Nu', tipo: 'apartado', madre: 'n', saldos: [saldo('2026-12-10')] },
  ],
}
const sinCajita = {
  cuentas: [{ id: 'n', nombre: 'Nu Débito', institucion: 'Nu', tipo: 'cuenta', saldos: [saldo('2026-12-10')] }],
}
const sus = (n) => ({
  endpoint: `https://push.example.test/${n}`,
  keys: { p256dh: 'p' + n, auth: 'a' + n },
  creada: `2026-12-0${n}T10:00:00.000Z`,
  nombre: 'Android · Chrome',
})
const prefsDe = (o = {}) => ({
  rfc: 'XAXX010101000',
  finanzas: conCajita,
  push: { suscripciones: [sus(1), sus(2)] },
  ...o,
})

// Fila de `movimientos` como la guarda la función Go.
const fila = (id, o = {}) => {
  const { fecha = '2026-12-12', titulo = 'Agregaste dinero a tu Cajita', texto = 'Tu dinero ya está creciendo', extra = {} } = o
  return {
    $id: id,
    month: fecha.slice(0, 7),
    fecha,
    fuente: NU,
    estado: 'nuevo',
    $permissions: ['read("user:u1")', 'update("user:u1")', 'delete("user:u1")'],
    payload: JSON.stringify({ eventId: 'e-' + id, tipoMensaje: 'notification', recibido: fecha + 'T12:00:00Z', fuente: NU, titulo, texto, ...extra }),
  }
}

// Seguridad por fila como Appwrite: con el JWT del dueño solo se ven sus filas
// (las ajenas dan 404); con la llave se verían todas.
function appwriteFalso({ filas = [], ajenas = [], prefs = prefsDe() } = {}) {
  const llamadas = []
  const guardadas = []
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(String(url))
    const metodo = init.method ?? 'GET'
    const h = init.headers ?? {}
    llamadas.push({ path: u.pathname, metodo, headers: h })
    if (u.pathname === '/v1/users/u1/jwts') {
      assert.equal(metodo, 'POST')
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
    const m = u.pathname.match(/^\/v1\/tablesdb\/miconta\/tables\/movimientos\/rows\/([^/]+)$/)
    if (!m) throw new Error('ruta inesperada ' + u.pathname)
    const visibles = h['X-Appwrite-Key'] ? [...filas, ...ajenas] : h['X-Appwrite-JWT'] === JWT ? filas : []
    const row = visibles.find((r) => r.$id === decodeURIComponent(m[1]))
    return row ? Response.json(row) : Response.json({ message: 'Row not found' }, { status: 404 })
  }
  return { fetchImpl, llamadas, guardadas }
}

// `enviar` falso: registra cada llamada y responde según el endpoint.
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

test('leerFilaAviso lee la fila con el JWT del dueño, nunca con la llave', async () => {
  const { fetchImpl, llamadas } = appwriteFalso({ filas: [fila('m1')] })
  const aviso = await leerFilaAviso(env, 'm1', fetchImpl)
  assert.equal(aviso.id, 'm1')
  assert.equal(aviso.payload.titulo, 'Agregaste dinero a tu Cajita')
  const lectura = llamadas.find((l) => l.path.includes('/tablesdb/'))
  assert.equal(lectura.headers['X-Appwrite-JWT'], JWT)
  assert.ok(!('X-Appwrite-Key' in lectura.headers))
})

test('leerFilaAviso: una fila legible sin el permiso de borrar del dueño da null', async () => {
  const ajena = { ...fila('m9'), $permissions: ['read("any")', 'delete("user:otro")'] }
  const { fetchImpl } = appwriteFalso({ filas: [ajena] })
  assert.equal(await leerFilaAviso(env, 'm9', fetchImpl), null)
})

test('leerFilaAviso: un 404 da null y otro error lanza en español', async () => {
  const { fetchImpl } = appwriteFalso()
  assert.equal(await leerFilaAviso(env, 'nada', fetchImpl), null)
  const roto = async (url) =>
    String(url).endsWith('/jwts') ? Response.json({ jwt: JWT }) : new Response('boom', { status: 500 })
  await assert.rejects(leerFilaAviso(env, 'm1', roto), /aviso.*500/)
})

test('avisarPendiente con un depósito de cajita pendiente manda una push a cada suscripción, sin montos', async () => {
  const { fetchImpl, guardadas } = appwriteFalso({ filas: [fila('m1')] })
  const { enviar, llamadas } = enviarFalso()
  const r = await avisarPendiente('m1', { env, enviar, hoy: HOY, fetchImpl })
  assert.deepEqual(r, { enviados: 2, borradas: 0 })
  assert.deepEqual(llamadas.map((l) => l.s.endpoint), [sus(1).endpoint, sus(2).endpoint])
  for (const l of llamadas) {
    assert.equal(l.cuerpo, JSON.stringify(contenidoPush('m1')))
    assert.deepEqual(l.opciones, { TTL: 86400, urgency: 'high' })
    assert.ok(!/\$|\d+\.\d\d/.test(l.cuerpo), l.cuerpo)
  }
  assert.deepEqual(guardadas, [])
})

test('no manda nada si el aviso es un gasto, ya está contestado, es del mismo día o anterior al saldo, o no hay cajitas de Nu', async () => {
  const casos = [
    ['gasto', fila('g', { titulo: 'Nu', texto: 'Compraste en Tienda con tu tarjeta con terminación 1234 por $100.00' })],
    ['contestado', fila('r', { extra: { cajita: { monto: '500.00', cuentaId: 'c' } } })],
    ['en el saldo', fila('s', { extra: { cajita: { enSaldo: true } } })],
    ['mismo día que el saldo', fila('d', { fecha: '2026-12-10' })],
    ['anterior al saldo', fila('a', { fecha: '2026-12-09' })],
    ['sin cajitas de Nu', fila('m1'), prefsDe({ finanzas: sinCajita })],
  ]
  for (const [nombre, f, prefs] of casos) {
    const { fetchImpl, guardadas } = appwriteFalso({ filas: [f], prefs })
    const { enviar, llamadas } = enviarFalso()
    const r = await avisarPendiente(f.$id, { env, enviar, hoy: HOY, fetchImpl })
    assert.deepEqual(r, { enviados: 0, borradas: 0, motivo: 'no es pendiente' }, nombre)
    assert.equal(llamadas.length, 0, nombre)
    assert.deepEqual(guardadas, [], nombre)
  }
})

test("fila inexistente o de otro usuario da 'no existe'", async () => {
  const ajena = fila('ajena')
  // Una fila del dueño con el payload dañado tampoco se puede avisar.
  const danada = { ...fila('danada'), payload: 'no es json' }
  const { fetchImpl, llamadas: lecturas } = appwriteFalso({ filas: [danada], ajenas: [ajena] })
  for (const id of ['nada', 'ajena', 'danada']) {
    const { enviar, llamadas } = enviarFalso()
    const r = await avisarPendiente(id, { env, enviar, hoy: HOY, fetchImpl })
    assert.deepEqual(r, { enviados: 0, borradas: 0, motivo: 'no existe' }, id)
    assert.equal(llamadas.length, 0, id)
  }
  // Sin fila no se leen las prefs.
  assert.ok(!lecturas.some((l) => l.path.endsWith('/prefs')))
})

test("sin suscripciones válidas da 'sin suscripciones'", async () => {
  for (const push of [undefined, { suscripciones: [] }, { suscripciones: [{ endpoint: 'http://inseguro' }] }]) {
    const { fetchImpl } = appwriteFalso({ filas: [fila('m1')], prefs: prefsDe({ push }) })
    const { enviar, llamadas } = enviarFalso()
    const r = await avisarPendiente('m1', { env, enviar, hoy: HOY, fetchImpl })
    assert.deepEqual(r, { enviados: 0, borradas: 0, motivo: 'sin suscripciones' })
    assert.equal(llamadas.length, 0)
  }
})

test('410 borra solo esa suscripción y conserva las demás llaves de prefs; 500 o error de red no borra nada', async () => {
  const prefs = prefsDe({ push: { suscripciones: [sus(1), sus(2), sus(3)], otra: 'se queda' } })
  const { fetchImpl, guardadas } = appwriteFalso({ filas: [fila('m1')], prefs })
  const { enviar } = enviarFalso({
    [sus(2).endpoint]: Object.assign(new Error('Received unexpected response code'), { statusCode: 410 }),
    [sus(3).endpoint]: Object.assign(new Error('Received unexpected response code'), { statusCode: 404 }),
  })
  const registros = []
  const r = await avisarPendiente('m1', { env, enviar, hoy: HOY, fetchImpl, registrar: (m) => registros.push(m) })
  assert.deepEqual(r, { enviados: 1, borradas: 2 })
  assert.equal(guardadas.length, 1)
  assert.deepEqual(guardadas[0].push, { suscripciones: [sus(1)], otra: 'se queda' })
  assert.equal(guardadas[0].rfc, 'XAXX010101000')
  assert.deepEqual(guardadas[0].finanzas, conCajita)
  assert.deepEqual(registros, [])

  const otra = appwriteFalso({ filas: [fila('m1')], prefs: prefsDe() })
  const fallas = enviarFalso({
    [sus(1).endpoint]: Object.assign(new Error('Received unexpected response code'), { statusCode: 500 }),
    [sus(2).endpoint]: new Error('getaddrinfo ENOTFOUND push.example.test'),
  })
  const log = []
  const r2 = await avisarPendiente('m1', { env, enviar: fallas.enviar, hoy: HOY, fetchImpl: otra.fetchImpl, registrar: (m) => log.push(m) })
  assert.deepEqual(r2, { enviados: 0, borradas: 0 })
  assert.equal(fallas.llamadas.length, 2)
  assert.deepEqual(otra.guardadas, [])
  assert.equal(log.length, 2)
  assert.ok(log.some((m) => m.includes('ENOTFOUND')), log.join(' | '))
})

// ------------------------------------------------------------ handlers

const VARS = ['APPWRITE_ENDPOINT', 'APPWRITE_PROJECT_ID', 'APPWRITE_API_KEY', 'MICONTA_USER_ID', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT', 'PUSH_HOOK_SECRET']
function conEntorno(valores, fn) {
  const antes = {}
  for (const v of VARS) { antes[v] = process.env[v]; delete process.env[v] }
  Object.assign(process.env, valores)
  return Promise.resolve(fn()).finally(() => {
    for (const v of VARS) antes[v] === undefined ? delete process.env[v] : (process.env[v] = antes[v])
  })
}
const completo = Object.fromEntries(VARS.map((v) => [v, 'x-' + v]))
const aviso = (body, auth) =>
  POST(new Request('http://x/api/push/aviso', {
    method: 'POST',
    body,
    headers: auth ? { authorization: auth } : {},
  }))

test('/api/push/aviso: variable faltante 500, secreto malo 401, id inválido 400', async () => {
  await conEntorno({}, async () => {
    const r = await aviso('{"id":"m1"}', 'Bearer x-PUSH_HOOK_SECRET')
    assert.equal(r.status, 500)
    assert.match((await r.json()).error, /^Falta configurar APPWRITE_ENDPOINT\.$/)
  })
  const { PUSH_HOOK_SECRET: _, ...sinSecreto } = completo
  await conEntorno(sinSecreto, async () => {
    const r = await aviso('{"id":"m1"}', 'Bearer ')
    assert.equal(r.status, 500)
    assert.match((await r.json()).error, /^Falta configurar PUSH_HOOK_SECRET\.$/)
  })
  await conEntorno(completo, async () => {
    for (const auth of [undefined, 'Bearer otro', 'x-PUSH_HOOK_SECRET']) {
      const r = await aviso('{"id":"m1"}', auth)
      assert.equal(r.status, 401, String(auth))
      assert.equal((await r.json()).error, 'No autorizado.')
    }
    for (const body of ['{"id":"../x"}', '{"id":""}', '{"id":"' + 'a'.repeat(37) + '"}', '{"id":5}', 'no es json', '[]']) {
      const r = await aviso(body, 'Bearer x-PUSH_HOOK_SECRET')
      assert.equal(r.status, 400, body)
      assert.equal((await r.json()).error, 'Cuerpo inválido.')
    }
  })
})

// Llaves con forma válida pero falsas (65 y 32 bytes en base64url): no firman nada real.
const LLAVE_PUBLICA_FALSA = Buffer.alloc(65, 4).toString('base64url')
const LLAVE_PRIVADA_FALSA = Buffer.alloc(32, 7).toString('base64url')

test('/api/push/aviso: una variable VAPID mal escrita da 500 sin lanzar y se registra sin su valor', async () => {
  const casos = [
    { VAPID_SUBJECT: 'correo-sin-mailto@example.test' },
    { VAPID_SUBJECT: 'ftp://example.test/contacto' },
    { VAPID_PUBLIC_KEY: 'llave-publica-mal-pegada' },
    { VAPID_PRIVATE_KEY: 'llave-privada-mal-pegada' },
  ]
  for (const mal of casos) {
    const entorno = {
      ...completo,
      VAPID_SUBJECT: 'mailto:alguien@example.test',
      VAPID_PUBLIC_KEY: LLAVE_PUBLICA_FALSA,
      VAPID_PRIVATE_KEY: LLAVE_PRIVADA_FALSA,
      ...mal,
    }
    const [variable, valor] = Object.entries(mal)[0]
    const registros = []
    const original = console.error
    console.error = (...a) => registros.push(a.join(' '))
    try {
      await conEntorno(entorno, async () => {
        const r = await aviso('{"id":"m1"}', 'Bearer x-PUSH_HOOK_SECRET')
        assert.equal(r.status, 500, variable)
        assert.equal(
          (await r.json()).error,
          'Revisa VAPID_SUBJECT, VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY: alguna está mal escrita.',
        )
      })
    } finally {
      console.error = original
    }
    assert.equal(registros.length, 1, variable)
    assert.match(registros[0], /^Push: /)
    for (const secreto of Object.values(entorno)) assert.ok(!registros[0].includes(secreto), `${variable}: el registro lleva un valor`)
    assert.ok(!registros[0].includes(valor))
  }
})

test('/api/push/clave da la llave pública sin caché; sin la variable da 500', async () => {
  await conEntorno({ VAPID_PUBLIC_KEY: 'clave-publica-falsa' }, async () => {
    const r = await GET(new Request('http://x/api/push/clave'))
    assert.equal(r.status, 200)
    assert.deepEqual(await r.json(), { clave: 'clave-publica-falsa' })
    assert.equal(r.headers.get('cache-control'), 'no-store')
  })
  await conEntorno({}, async () => {
    const r = await GET(new Request('http://x/api/push/clave'))
    assert.equal(r.status, 500)
    assert.equal((await r.json()).error, 'Falta configurar VAPID_PUBLIC_KEY.')
  })
})
