// API de metas para Muse (`server/metas.ts`, `api-src/v1/metas.ts`) y las
// filas de `metas` leídas y escritas como el dueño (`server/appwrite.ts`).
// Deps simuladas que cuentan llamadas; datos falsos y genéricos.
import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { LIMITE_METAS, MAX_METAS, payloadMeta, readMeta } from '../src/metas.ts'
import { SIN_TABLA_METAS } from '../src/metasGuardado.ts'
import { manejarMetas } from '../server/metas.ts'
import { filasMetas } from '../server/appwrite.ts'
import { DELETE, GET, PATCH, POST, PUT } from '../api-src/v1/metas.ts'

const USUARIO = 'usuario-demo'
const SECRETO = 'secreto-muse_demo123'
const NOTIF = 'secreto-avisos-demo'
const MCP = 'secreto-mcp-demo'
const TOKEN = `mc_${USUARIO}_${SECRETO}`
const HOY = '2026-12-15'
const AHORA = '2026-12-15T18:00:00.000Z'
const sha = (t) => createHash('sha256').update(t).digest('hex')

const cuentas = [
  { id: 'cta1', nombre: 'Cuenta Demo', institucion: 'Banco Demo', tipo: 'cuenta', saldos: [] },
  { id: 'ap1', nombre: 'Ahorro Demo', institucion: 'Banco Demo', tipo: 'apartado', madre: 'cta1', saldos: [] },
  { id: 'tj1', nombre: 'Tarjeta Demo', institucion: 'Banco Demo', tipo: 'tarjeta', saldos: [] },
]
const prefsCon = (cs = cuentas) => ({
  apiToken: { hash: sha(SECRETO), creado: '2026-12-01' },
  notifToken: { hash: sha(NOTIF), creado: '2026-12-01' },
  mcpToken: { hash: sha(MCP), creado: '2026-12-01' },
  finanzas: { cuentas: cs },
})

let n = 0
const meta = (o = {}) => ({
  id: 'm' + n++,
  nombre: 'Meta demo ' + n,
  tipo: 'compra',
  ambito: 'personal',
  creada: '2026-12-01T12:00:00.000Z',
  ...o,
})
const habito = (o = {}) =>
  meta({ nombre: 'Correr demo', tipo: 'habito', para: '2026-12', veces: 12, hechas: 3, ...o })

// Deps en memoria que cuentan cada llamada. `leerComo` cambia lo que devuelve
// `leer` (lo guardado justo antes de escribir) sin cambiar `listar`.
function memoria(inicial = [], { prefs = prefsCon(), leerComo } = {}) {
  const metas = new Map(inicial.map((m) => [m.id, m]))
  const llamadas = { prefs: 0, listar: 0, leer: 0, crear: 0, escribir: 0, borrar: 0, guardarPrefs: 0 }
  const creadas = []
  const escritas = []
  let ids = 0
  const deps = {
    userId: USUARIO,
    hoy: HOY,
    leerPrefs: async () => {
      llamadas.prefs++
      return prefs
    },
    listar: async () => {
      llamadas.listar++
      return [...metas.values()]
    },
    leer: async (id) => {
      llamadas.leer++
      return leerComo?.(id) ?? metas.get(id) ?? null
    },
    crear: async (m) => {
      llamadas.crear++
      creadas.push(m)
      metas.set(m.id, m)
      return m
    },
    escribir: async (m) => {
      llamadas.escribir++
      escritas.push(m)
      metas.set(m.id, m)
      return m
    },
    borrar: async (id) => {
      llamadas.borrar++
      return metas.delete(id)
    },
    nuevoId: () => 'nuevo' + ++ids,
    ahora: () => AHORA,
    // No es parte de DepsMetas: si alguna ruta lo llamara, la prueba lo vería.
    guardarPrefs: async () => {
      llamadas.guardarPrefs++
    },
  }
  return { deps, metas, llamadas, creadas, escritas }
}

const pedir = (metodo, { token = TOKEN, apiKey, query = '', cuerpo, tipo = 'application/json' } = {}) => {
  const headers = {}
  if (token) headers.authorization = `Bearer ${token}`
  if (apiKey) headers['x-api-key'] = apiKey
  if (cuerpo !== undefined) headers['content-type'] = tipo
  return new Request(`https://miconta.test/api/v1/metas${query}`, {
    method: metodo,
    headers,
    body: cuerpo === undefined ? undefined : typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo),
  })
}
const llamar = async (deps, metodo, opciones) => {
  const r = await manejarMetas(pedir(metodo, opciones), deps)
  assert.match(r.headers.get('content-type') ?? '', /^application\/json/)
  return { status: r.status, cuerpo: await r.json(), headers: r.headers }
}

// ------------------------------------------------------------ autenticación

test('sin token, de otro usuario o con el secreto de avisos o del MCP: 401 sin leer metas', async () => {
  const otros = [
    { token: '' },
    { token: `mc_otro-demo_${SECRETO}` },
    { token: `mc_${USUARIO}_${MCP}` },
    { token: `mc_${USUARIO}_${NOTIF}` },
    { token: `mc_${USUARIO}_` },
    { token: '', apiKey: `mc_${USUARIO}_${MCP}` },
  ]
  for (const o of otros) {
    for (const metodo of ['GET', 'POST', 'PATCH', 'DELETE']) {
      const { deps, llamadas } = memoria([habito({ id: 'h1' })])
      const cuerpo = metodo === 'POST' || metodo === 'PATCH' ? { sumar: 1 } : undefined
      const r = await llamar(deps, metodo, { ...o, cuerpo, query: '?id=h1' })
      assert.equal(r.status, 401, JSON.stringify(o))
      assert.deepEqual(r.cuerpo, { error: 'Token inválido.' })
      assert.equal(llamadas.listar + llamadas.leer + llamadas.crear + llamadas.escribir + llamadas.borrar, 0)
      // Antes de autenticar solo se leen las prefs (por el hash), a lo más una vez.
      assert.ok(llamadas.prefs <= 1)
    }
  }
})

test('un token sin el prefijo del dueño no lee ni las prefs', async () => {
  const { deps, llamadas } = memoria()
  const r = await llamar(deps, 'GET', { token: `mc_otro-demo_${SECRETO}` })
  assert.equal(r.status, 401)
  assert.equal(llamadas.prefs, 0)
})

test('X-Api-Key también vale', async () => {
  const { deps } = memoria([meta({ id: 'a' })])
  const r = await llamar(deps, 'GET', { token: '', apiKey: TOKEN })
  assert.equal(r.status, 200)
  assert.equal(r.cuerpo.metas.length, 1)
})

test('un error al leer las prefs es 502 y no lee metas', async () => {
  const { deps, llamadas } = memoria()
  deps.leerPrefs = async () => {
    throw new Error('HTTP 500')
  }
  const r = await llamar(deps, 'GET')
  assert.equal(r.status, 502)
  assert.equal(llamadas.listar, 0)
})

// ------------------------------------------------------------ GET

test('GET lista las metas guardadas', async () => {
  const guardadas = [meta({ id: 'a', nombre: 'Laptop demo' }), habito({ id: 'b' })]
  const { deps } = memoria(guardadas)
  const r = await llamar(deps, 'GET')
  assert.equal(r.status, 200)
  assert.deepEqual(r.cuerpo, { metas: guardadas })
})

// ------------------------------------------------------------ POST

test('POST válido: 201 created, con origen muse, id nuevo, creada de ahora y monto normalizado', async () => {
  const { deps, creadas } = memoria()
  const r = await llamar(deps, 'POST', {
    cuerpo: { nombre: ' Equipo Nuevo Demo ', tipo: 'compra', ambito: 'negocio', para: '2027', monto: '$15,000.00' },
  })
  assert.equal(r.status, 201)
  assert.equal(r.cuerpo.status, 'created')
  const esperada = {
    id: 'nuevo1',
    nombre: 'Equipo Nuevo Demo',
    tipo: 'compra',
    ambito: 'negocio',
    para: '2027',
    monto: '15000.00',
    creada: AHORA,
    origen: 'muse',
  }
  assert.deepEqual(r.cuerpo.meta, esperada)
  assert.deepEqual(creadas, [esperada])
})

test('POST repetido con otras mayúsculas, acentos o espacios: 200 exists con la guardada, sin crear', async () => {
  const guardada = meta({ id: 'g1', nombre: 'Equipo nuevo demo', para: '2027', monto: '15000' })
  const { deps, llamadas } = memoria([guardada])
  for (const nombre of ['Equipo nuevo demo', 'EQUÍPO  NUEVO demo ', 'equipo nuevo DEMO']) {
    const r = await llamar(deps, 'POST', { cuerpo: { nombre, tipo: 'compra', ambito: 'personal', para: '2027', monto: '20000' } })
    assert.equal(r.status, 200)
    assert.deepEqual(r.cuerpo, { status: 'exists', meta: guardada })
  }
  assert.equal(llamadas.crear, 0)
  assert.equal(llamadas.escribir, 0)
})

test('POST repetido de una meta ya lograda también es exists, aunque su apartado ya no exista', async () => {
  const guardada = meta({ id: 'g1', nombre: 'Marca demo', logrado: { fecha: '2026-11-02' } })
  const { deps, llamadas } = memoria([guardada])
  const r = await llamar(deps, 'POST', { cuerpo: { nombre: 'marca demo', tipo: 'compra', ambito: 'negocio', apartado: 'No existe demo' } })
  assert.equal(r.status, 200)
  assert.equal(r.cuerpo.status, 'exists')
  assert.equal(llamadas.crear, 0)
})

test('POST del mismo nombre en otro periodo sí crea', async () => {
  const { deps } = memoria([meta({ nombre: 'Laptop demo', para: '2027' })])
  const r = await llamar(deps, 'POST', { cuerpo: { nombre: 'Laptop demo', tipo: 'compra', ambito: 'personal', para: '2027-05' } })
  assert.equal(r.status, 201)
})

test('POST inválido: 422 con el mensaje de metaError, sin crear', async () => {
  const casos = [
    [{ nombre: 'Ganar demo', tipo: 'ganancia', monto: '50000' }, 'Una meta de ganancia necesita el mes o el año.'],
    [{ nombre: 'Correr demo', tipo: 'habito', ambito: 'personal', veces: 12 }, 'Un hábito con veces necesita el mes o el año.'],
    [{ nombre: 'Distancia demo', tipo: 'medida', ambito: 'personal', inicial: 5, objetivo: 5, unidad: 'km' }, 'El objetivo debe ser distinto de donde partes.'],
    [{ nombre: 'Laptop demo', tipo: 'compra', ambito: 'personal', enlace: 'javascript:alert(1)' }, 'El enlace debe empezar con http:// o https://.'],
    [{ nombre: 'Laptop demo', tipo: 'compra', ambito: 'personal', apartadoId: 'tj1' }, 'Liga la meta a una cuenta o un apartado, no a una tarjeta.'],
    [{ nombre: 'Laptop demo', tipo: 'compra', ambito: 'personal', apartadoId: 'borrado' }, 'Ese apartado ya no existe en Finanzas.'],
    [{ nombre: 'Laptop demo', tipo: 'compra', ambito: 'personal', monto: 'mucho' }, 'El monto debe ser una cifra mayor que 0, con hasta 2 decimales.'],
    [{ tipo: 'compra', ambito: 'personal' }, 'Escribe el nombre de la meta.'],
  ]
  for (const [cuerpo, error] of casos) {
    const { deps, llamadas } = memoria()
    const r = await llamar(deps, 'POST', { cuerpo })
    assert.equal(r.status, 422, JSON.stringify(cuerpo))
    assert.deepEqual(r.cuerpo, { error })
    assert.equal(llamadas.crear, 0)
  }
})

test('POST de una ganancia sin ámbito la guarda como del negocio', async () => {
  const { deps } = memoria()
  const r = await llamar(deps, 'POST', { cuerpo: { nombre: 'Ganar demo', tipo: 'ganancia', para: '2026-12', monto: 50000 } })
  assert.equal(r.status, 201)
  assert.equal(r.cuerpo.meta.ambito, 'negocio')
  assert.equal(r.cuerpo.meta.monto, '50000')
})

test('POST con 200 metas guardadas: 422 «Ya tienes 200 metas…»', async () => {
  const llenas = Array.from({ length: MAX_METAS }, (_, i) => meta({ id: 'x' + i, nombre: 'Demo ' + i }))
  const { deps, llamadas } = memoria(llenas)
  const r = await llamar(deps, 'POST', { cuerpo: { nombre: 'Una más demo', tipo: 'compra', ambito: 'personal' } })
  assert.equal(r.status, 422)
  assert.deepEqual(r.cuerpo, { error: LIMITE_METAS })
  assert.equal(r.cuerpo.error, 'Ya tienes 200 metas; borra alguna antes de agregar otra.')
  assert.equal(llamadas.crear, 0)
})

test('POST con apartado por nombre: se resuelve sin distinguir mayúsculas; desconocido o ambiguo es 422', async () => {
  const { deps } = memoria()
  const ok = await llamar(deps, 'POST', { cuerpo: { nombre: 'Laptop demo', tipo: 'compra', ambito: 'personal', apartado: ' ahorro  DEMO' } })
  assert.equal(ok.status, 201)
  assert.equal(ok.cuerpo.meta.apartadoId, 'ap1')
  assert.ok(!('apartado' in ok.cuerpo.meta))

  const malo = await llamar(memoria().deps, 'POST', { cuerpo: { nombre: 'Laptop demo', tipo: 'compra', ambito: 'personal', apartado: 'Viaje demo' } })
  assert.equal(malo.status, 422)
  assert.equal(malo.cuerpo.error, 'No encontré el apartado «Viaje demo». Los disponibles: Cuenta Demo, Ahorro Demo.')

  // Una tarjeta no es un apartado: no aparece ni se resuelve.
  const tarjeta = await llamar(memoria().deps, 'POST', { cuerpo: { nombre: 'Laptop demo', tipo: 'compra', ambito: 'personal', apartado: 'Tarjeta Demo' } })
  assert.equal(tarjeta.status, 422)
  assert.match(tarjeta.cuerpo.error, /^No encontré el apartado «Tarjeta Demo»/)

  const dobles = [...cuentas, { id: 'ap9', nombre: 'Ahorro démo', institucion: 'Otro Banco', tipo: 'apartado', saldos: [] }]
  const { deps: d2, llamadas } = memoria([], { prefs: prefsCon(dobles) })
  const ambiguo = await llamar(d2, 'POST', { cuerpo: { nombre: 'Laptop demo', tipo: 'compra', ambito: 'personal', apartado: 'Ahorro Demo' } })
  assert.equal(ambiguo.status, 422)
  assert.match(ambiguo.cuerpo.error, /^Hay más de una cuenta llamada «Ahorro Demo»\..*Los disponibles: Cuenta Demo, Ahorro Demo, Ahorro démo\.$/)
  assert.equal(llamadas.crear, 0)
})

test('POST con apartado y apartadoId a la vez, un campo desconocido o sumar: 422', async () => {
  for (const extra of [{ apartado: 'Ahorro Demo', apartadoId: 'ap1' }, { precio: '100' }, { sumar: 1 }, { registro: { valor: 3 } }]) {
    const { deps, llamadas } = memoria()
    const r = await llamar(deps, 'POST', { cuerpo: { nombre: 'Laptop demo', tipo: 'compra', ambito: 'personal', ...extra } })
    assert.equal(r.status, 422, JSON.stringify(extra))
    assert.equal(llamadas.crear, 0)
  }
  const { deps } = memoria()
  const r = await llamar(deps, 'POST', { cuerpo: { nombre: 'Laptop demo', tipo: 'compra', ambito: 'personal', precio: '100' } })
  assert.match(r.cuerpo.error, /^No conozco el campo «precio»\. Los campos son: nombre, tipo, ambito, para, monto/)
})

test('POST ignora id, creada y origen del cuerpo', async () => {
  const { deps } = memoria()
  const r = await llamar(deps, 'POST', {
    cuerpo: { id: 'mio', creada: '2020-01-01T00:00:00Z', origen: 'otro', nombre: 'Laptop demo', tipo: 'compra', ambito: 'personal' },
  })
  assert.equal(r.status, 201)
  assert.equal(r.cuerpo.meta.id, 'nuevo1')
  assert.equal(r.cuerpo.meta.creada, AHORA)
  assert.equal(r.cuerpo.meta.origen, 'muse')
})

test('POST de una ganancia o un hábito con veces con logrado: 422 (su estado se calcula)', async () => {
  const casos = [
    { nombre: 'Ganar demo', tipo: 'ganancia', para: '2026-12', monto: '100', logrado: { fecha: '2026-12-01' } },
    { nombre: 'Correr demo', tipo: 'habito', ambito: 'personal', para: '2026-12', veces: 3, logrado: { fecha: '2026-12-01' } },
  ]
  for (const cuerpo of casos) {
    const r = await llamar(memoria().deps, 'POST', { cuerpo })
    assert.equal(r.status, 422)
    assert.match(r.cuerpo.error, /se calcula/)
  }
})

test('POST con JSON ilegible o que no es objeto: 400', async () => {
  for (const cuerpo of ['{"nombre":', '[1,2]', '"hola"', 'null']) {
    const r = await llamar(memoria().deps, 'POST', { cuerpo })
    assert.equal(r.status, 400, cuerpo)
    assert.equal(typeof r.cuerpo.error, 'string')
  }
})

// ------------------------------------------------------------ PATCH

test('PATCH sin id o con un id que no existe: 400 o 404 not_found', async () => {
  const { deps } = memoria()
  const sinId = await llamar(deps, 'PATCH', { cuerpo: { nombre: 'Otro demo' } })
  assert.equal(sinId.status, 400)
  const nada = await llamar(deps, 'PATCH', { query: '?id=nada', cuerpo: { nombre: 'Otro demo' } })
  assert.equal(nada.status, 404)
  assert.deepEqual(nada.cuerpo, { status: 'not_found' })
})

test('PATCH de nombre: 200 updated, conserva id, creada y origen', async () => {
  const m = meta({ id: 'c1', nombre: 'Laptop demo', monto: '15000', origen: 'muse' })
  const { deps, escritas } = memoria([m])
  const r = await llamar(deps, 'PATCH', { query: '?id=c1', cuerpo: { nombre: 'Laptop nueva demo', id: 'otra', creada: 'x', origen: 'y' } })
  assert.equal(r.status, 200)
  assert.deepEqual(r.cuerpo, { status: 'updated', meta: { ...m, nombre: 'Laptop nueva demo' } })
  assert.deepEqual(escritas, [{ ...m, nombre: 'Laptop nueva demo' }])
})

test('PATCH que no cambia nada: 200 updated sin escribir', async () => {
  const m = meta({ id: 'c1', nombre: 'Laptop demo' })
  const { deps, llamadas } = memoria([m])
  const r = await llamar(deps, 'PATCH', { query: '?id=c1', cuerpo: { nombre: 'Laptop demo' } })
  assert.equal(r.status, 200)
  assert.equal(r.cuerpo.status, 'updated')
  assert.equal(llamadas.escribir, 0)
})

test('PATCH de tipo: 422 si cambia, y se acepta el mismo tipo', async () => {
  const { deps, llamadas } = memoria([meta({ id: 'c1' })])
  const r = await llamar(deps, 'PATCH', { query: '?id=c1', cuerpo: { tipo: 'habito' } })
  assert.equal(r.status, 422)
  assert.equal(r.cuerpo.error, 'No se puede cambiar el tipo de una meta; bórrala y crea otra.')
  assert.equal(llamadas.escribir, 0)
  const igual = await llamar(deps, 'PATCH', { query: '?id=c1', cuerpo: { tipo: 'compra', monto: '100' } })
  assert.equal(igual.status, 200)
})

test('PATCH sumar: suma sobre lo que devuelve leer justo antes, no sobre la lista', async () => {
  const enLista = habito({ id: 'h1', hechas: 3 })
  const guardada = { ...enLista, hechas: 7 }
  const { deps, escritas, llamadas } = memoria([enLista], { leerComo: (id) => (id === 'h1' ? guardada : null) })
  const r = await llamar(deps, 'PATCH', { query: '?id=h1', cuerpo: { sumar: 1 } })
  assert.equal(r.status, 200)
  assert.equal(r.cuerpo.meta.hechas, 8)
  assert.equal(escritas[0].hechas, 8)
  assert.equal(llamadas.leer, 1)
})

test('PATCH sumar −1 nunca baja de 0; sumar 2 o sobre otro tipo es 422', async () => {
  const { deps } = memoria([habito({ id: 'h1', hechas: 0 }), meta({ id: 'c1' }), habito({ id: 'h2', nombre: 'Una vez demo', veces: undefined, hechas: undefined })])
  const menos = await llamar(deps, 'PATCH', { query: '?id=h1', cuerpo: { sumar: -1 } })
  assert.equal(menos.status, 200)
  assert.equal(menos.cuerpo.meta.hechas, 0)
  const dos = await llamar(deps, 'PATCH', { query: '?id=h1', cuerpo: { sumar: 2 } })
  assert.equal(dos.status, 422)
  assert.equal(dos.cuerpo.error, 'sumar debe ser 1 o -1.')
  for (const id of ['c1', 'h2']) {
    const r = await llamar(deps, 'PATCH', { query: '?id=' + id, cuerpo: { sumar: 1 } })
    assert.equal(r.status, 422)
    assert.equal(r.cuerpo.error, 'Solo un hábito con veces se puede sumar.')
  }
})

test('PATCH hechas fija las veces hechas', async () => {
  const { deps } = memoria([habito({ id: 'h1', hechas: 3 })])
  const r = await llamar(deps, 'PATCH', { query: '?id=h1', cuerpo: { hechas: 10 } })
  assert.equal(r.status, 200)
  assert.equal(r.cuerpo.meta.hechas, 10)
})

test('PATCH registro sin fecha usa hoy en México; con fecha la respeta; en otro tipo es 422', async () => {
  const tiempo = meta({ id: 'p1', nombre: 'Tiempo demo', tipo: 'medida', inicial: 40, objetivo: 30, unidad: 'min', registros: [{ fecha: '2026-12-01', valor: 39 }] })
  const { deps } = memoria([tiempo, meta({ id: 'c1' })])
  const r = await llamar(deps, 'PATCH', { query: '?id=p1', cuerpo: { registro: { valor: 28.5 } } })
  assert.equal(r.status, 200)
  assert.deepEqual(r.cuerpo.meta.registros, [{ fecha: '2026-12-01', valor: 39 }, { fecha: HOY, valor: 28.5 }])
  const conFecha = await llamar(deps, 'PATCH', { query: '?id=p1', cuerpo: { registro: { fecha: '2026-12-10', valor: '38.25' } } })
  assert.equal(conFecha.status, 200)
  assert.deepEqual(conFecha.cuerpo.meta.registros.at(-1), { fecha: '2026-12-10', valor: 38.25 })
  const malo = await llamar(deps, 'PATCH', { query: '?id=p1', cuerpo: { registro: { fecha: '2026-02-30', valor: 30 } } })
  assert.equal(malo.status, 422)
  const otro = await llamar(deps, 'PATCH', { query: '?id=c1', cuerpo: { registro: { valor: 3 } } })
  assert.equal(otro.status, 422)
  assert.equal(otro.cuerpo.error, 'Solo una medida lleva registros.')
})

test('PATCH logrado: lo anota (con monto normalizado) y con null lo deshace', async () => {
  const { deps } = memoria([meta({ id: 'c1', monto: '15000' })])
  const si = await llamar(deps, 'PATCH', { query: '?id=c1', cuerpo: { logrado: { fecha: '2026-12-10', monto: '14,500.50' } } })
  assert.equal(si.status, 200)
  assert.deepEqual(si.cuerpo.meta.logrado, { fecha: '2026-12-10', monto: '14500.50' })
  const sinFecha = await llamar(deps, 'PATCH', { query: '?id=c1', cuerpo: { logrado: {} } })
  assert.deepEqual(sinFecha.cuerpo.meta.logrado, { fecha: HOY })
  const no = await llamar(deps, 'PATCH', { query: '?id=c1', cuerpo: { logrado: null } })
  assert.equal(no.status, 200)
  assert.ok(!('logrado' in no.cuerpo.meta))
})

test('PATCH logrado sobre una ganancia: 422', async () => {
  const g = meta({ id: 'g1', tipo: 'ganancia', ambito: 'negocio', para: '2026-12', monto: '100' })
  const { deps, llamadas } = memoria([g])
  const r = await llamar(deps, 'PATCH', { query: '?id=g1', cuerpo: { logrado: { fecha: '2026-12-01' } } })
  assert.equal(r.status, 422)
  assert.equal(llamadas.escribir, 0)
})

test('PATCH con apartado por nombre lo resuelve; con null lo quita; una tarjeta es 422', async () => {
  const { deps } = memoria([meta({ id: 'c1', monto: '100' })])
  const si = await llamar(deps, 'PATCH', { query: '?id=c1', cuerpo: { apartado: 'ahorro demo' } })
  assert.equal(si.status, 200)
  assert.equal(si.cuerpo.meta.apartadoId, 'ap1')
  const tarjeta = await llamar(deps, 'PATCH', { query: '?id=c1', cuerpo: { apartadoId: 'tj1' } })
  assert.equal(tarjeta.status, 422)
  assert.equal(tarjeta.cuerpo.error, 'Liga la meta a una cuenta o un apartado, no a una tarjeta.')
  const no = await llamar(deps, 'PATCH', { query: '?id=c1', cuerpo: { apartado: null } })
  assert.equal(no.status, 200)
  assert.ok(!('apartadoId' in no.cuerpo.meta))
})

test('apartado en una meta que no es compra: no se resuelve y no se guarda, como otro campo ajeno', async () => {
  const { deps } = memoria([habito({ id: 'h1' })])
  for (const apartado of ['nada', 'Ahorro Demo']) {
    const r = await llamar(deps, 'PATCH', { query: '?id=h1', cuerpo: { apartado } })
    assert.equal(r.status, 200, apartado)
    assert.ok(!('apartadoId' in r.cuerpo.meta), apartado)
  }
  const nuevo = await llamar(memoria().deps, 'POST', {
    cuerpo: { nombre: 'Correr demo', tipo: 'habito', ambito: 'personal', apartado: 'nada' },
  })
  assert.equal(nuevo.status, 201)
  assert.ok(!('apartadoId' in nuevo.cuerpo.meta))
})

test('PATCH que duplica el nombre de otra meta del mismo periodo: 422', async () => {
  const { deps } = memoria([meta({ id: 'a', nombre: 'Laptop demo', para: '2027' }), meta({ id: 'b', nombre: 'Silla demo', para: '2027' })])
  const r = await llamar(deps, 'PATCH', { query: '?id=b', cuerpo: { nombre: 'LAPTOP demo' } })
  assert.equal(r.status, 422)
  assert.equal(r.cuerpo.error, 'Ya tienes la meta «Laptop demo» para el mismo periodo.')
})

test('PATCH de una meta cuyo apartado se borró: editar otra cosa sigue permitido', async () => {
  const { deps } = memoria([meta({ id: 'c1', apartadoId: 'borrado' })])
  const r = await llamar(deps, 'PATCH', { query: '?id=c1', cuerpo: { nota: 'Una nota demo' } })
  assert.equal(r.status, 200)
  assert.equal(r.cuerpo.meta.apartadoId, 'borrado')
})

// ------------------------------------------------------------ DELETE

test('DELETE: 200 deleted, o 404 not_found; sin id es 400', async () => {
  const { deps, metas } = memoria([meta({ id: 'c1' })])
  const r = await llamar(deps, 'DELETE', { query: '?id=c1' })
  assert.equal(r.status, 200)
  assert.deepEqual(r.cuerpo, { status: 'deleted' })
  assert.equal(metas.size, 0)
  const otra = await llamar(deps, 'DELETE', { query: '?id=c1' })
  assert.equal(otra.status, 404)
  assert.deepEqual(otra.cuerpo, { status: 'not_found' })
  const sinId = await llamar(deps, 'DELETE')
  assert.equal(sinId.status, 400)
})

// ------------------------------------------------------------ límites

test('cuerpo de 33 KB: 413; text/plain en POST o PATCH: 415; PUT: 405 con Allow', async () => {
  const { deps, llamadas } = memoria([meta({ id: 'c1' })])
  const grande = await llamar(deps, 'POST', { cuerpo: { nombre: 'Laptop demo', tipo: 'compra', ambito: 'personal', nota: 'x'.repeat(33 * 1024) } })
  assert.equal(grande.status, 413)
  assert.equal(grande.cuerpo.error, 'El cuerpo puede tener hasta 32 KB.')
  const texto = await llamar(deps, 'POST', { cuerpo: '{}', tipo: 'text/plain' })
  assert.equal(texto.status, 415)
  const textoPatch = await llamar(deps, 'PATCH', { query: '?id=c1', cuerpo: '{}', tipo: 'text/plain' })
  assert.equal(textoPatch.status, 415)
  const conCharset = await llamar(deps, 'POST', { cuerpo: { nombre: 'Silla demo', tipo: 'compra', ambito: 'personal' }, tipo: 'Application/JSON; charset=utf-8' })
  assert.equal(conCharset.status, 201)
  const put = await llamar(deps, 'PUT', { cuerpo: {} })
  assert.equal(put.status, 405)
  assert.equal(put.headers.get('allow'), 'GET, POST, PATCH, DELETE')
  assert.equal(llamadas.escribir, 0)
})

test('ninguna ruta escribe prefs', async () => {
  const { deps, llamadas } = memoria([habito({ id: 'h1' }), meta({ id: 'c1' })])
  await llamar(deps, 'GET')
  await llamar(deps, 'POST', { cuerpo: { nombre: 'Silla demo', tipo: 'compra', ambito: 'personal' } })
  await llamar(deps, 'PATCH', { query: '?id=h1', cuerpo: { sumar: 1 } })
  await llamar(deps, 'DELETE', { query: '?id=c1' })
  assert.equal(llamadas.guardarPrefs, 0)
})

test('un error de Appwrite es 502 y el registro solo dice método y estado', async () => {
  const { deps } = memoria()
  deps.listar = async () => {
    throw new Error(`Detalle con ${SECRETO} y Meta secreta demo`)
  }
  const log = []
  const antes = console.error
  console.error = (...a) => log.push(a.join(' '))
  try {
    const r = await llamar(deps, 'POST', { cuerpo: { nombre: 'Meta secreta demo', tipo: 'compra', ambito: 'personal' } })
    assert.equal(r.status, 502)
    assert.equal(r.cuerpo.error, 'No pude leer o guardar tus metas en miconta; intenta de nuevo.')
  } finally {
    console.error = antes
  }
  assert.deepEqual(log, ['Metas: POST 502'])
})

test('sin la tabla metas: 500 con el aviso de crearla, también en DELETE', async () => {
  const { deps } = memoria()
  deps.listar = async () => {
    throw new Error(SIN_TABLA_METAS)
  }
  // Sin la tabla, leer o borrar una fila da 404 como si no existiera.
  deps.leer = async () => null
  deps.borrar = async () => false
  const antes = console.error
  console.error = () => {}
  try {
    for (const [metodo, o] of [
      ['GET', {}],
      ['POST', { cuerpo: { nombre: 'Silla demo', tipo: 'compra', ambito: 'personal' } }],
      ['PATCH', { query: '?id=c1', cuerpo: { nota: 'Demo' } }],
      ['DELETE', { query: '?id=c1' }],
    ]) {
      const r = await llamar(deps, metodo, o)
      assert.equal(r.status, 500, metodo)
      assert.equal(r.cuerpo.error, SIN_TABLA_METAS, metodo)
    }
  } finally {
    console.error = antes
  }
})

// ------------------------------------------------------------ filas de Appwrite

const env = { endpoint: 'https://appwrite.test/v1', project: 'p1', key: 'llave-demo', userId: USUARIO }
const JWT = 'jwt-demo'
const permisos = (u) => [`read("user:${u}")`, `update("user:${u}")`, `delete("user:${u}")`]
const filaDe = (m, u = USUARIO) => {
  const { id, creada } = m
  return { $id: id, $permissions: permisos(u), creada, payload: payloadMeta(m) }
}

// Appwrite falso: la llave solo sirve para el JWT y las prefs; las filas solo
// se ven con el JWT. Registra cada llamada.
function appwriteFalso(iniciales = [], prefs = prefsCon()) {
  const filas = new Map(iniciales.map((r) => [r.$id, r]))
  const llamadas = []
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(String(url))
    const metodo = init.method ?? 'GET'
    const h = init.headers ?? {}
    const cuerpo = init.body ? JSON.parse(init.body) : undefined
    llamadas.push({ path: u.pathname, metodo, headers: h, cuerpo, query: u.searchParams.getAll('queries[]') })
    if (u.pathname === `/v1/users/${USUARIO}/jwts`) {
      assert.equal(h['X-Appwrite-Key'], 'llave-demo')
      return Response.json({ jwt: JWT })
    }
    if (u.pathname === `/v1/users/${USUARIO}/prefs`) {
      assert.equal(metodo, 'GET', 'nunca se escriben prefs')
      assert.equal(h['X-Appwrite-Key'], 'llave-demo')
      return Response.json(prefs)
    }
    const base = '/v1/tablesdb/miconta/tables/metas/rows'
    if (!u.pathname.startsWith(base)) throw new Error('ruta inesperada ' + u.pathname)
    assert.ok(!('X-Appwrite-Key' in h), 'las filas nunca van con la llave')
    if (h['X-Appwrite-JWT'] !== JWT) return Response.json({ message: 'sin acceso' }, { status: 401 })
    const id = decodeURIComponent(u.pathname.slice(base.length + 1))
    if (u.pathname === base && metodo === 'GET') {
      const qs = u.searchParams.getAll('queries[]').map((q) => JSON.parse(q))
      const limite = qs.find((q) => q.method === 'limit').values[0]
      const cursor = qs.find((q) => q.method === 'cursorAfter')?.values[0]
      const todas = [...filas.values()].sort((a, b) => (a.$id < b.$id ? -1 : 1))
      const desde = cursor ? todas.findIndex((r) => r.$id === cursor) + 1 : 0
      return Response.json({ rows: todas.slice(desde, desde + limite) })
    }
    if (u.pathname === base && metodo === 'POST') {
      if (filas.has(cuerpo.rowId)) return Response.json({ message: 'existe' }, { status: 409 })
      const row = { $id: cuerpo.rowId, $permissions: cuerpo.permissions, ...cuerpo.data }
      filas.set(row.$id, row)
      return Response.json(row, { status: 201 })
    }
    const row = filas.get(id)
    if (!row) return Response.json({ message: 'Row not found' }, { status: 404 })
    if (metodo === 'GET') return Response.json(row)
    if (metodo === 'PATCH') {
      const nueva = { ...row, ...cuerpo.data }
      filas.set(id, nueva)
      return Response.json(nueva)
    }
    if (metodo === 'DELETE') {
      filas.delete(id)
      return new Response(null, { status: 204 })
    }
    throw new Error('método inesperado ' + metodo)
  }
  return { fetchImpl, llamadas, filas }
}

test('filasMetas.listar: con el JWT, paginado, solo las filas del dueño y sin las ilegibles', async () => {
  const propias = Array.from({ length: 130 }, (_, i) => filaDe(meta({ id: 'f' + String(i).padStart(3, '0'), nombre: 'Demo ' + i })))
  const ajena = { ...filaDe(meta({ id: 'zz-ajena' })), $permissions: ['read("any")', 'delete("user:otro-demo")'] }
  const rota = { $id: 'zz-rota', $permissions: permisos(USUARIO), creada: AHORA, payload: '{roto' }
  const { fetchImpl, llamadas } = appwriteFalso([...propias, ajena, rota])
  const metas = await filasMetas(env, fetchImpl).listar()
  assert.equal(metas.length, 130)
  assert.ok(!metas.some((m) => m.id === 'zz-ajena' || m.id === 'zz-rota'))
  const lecturas = llamadas.filter((l) => l.path.includes('/tablesdb/'))
  assert.equal(lecturas.length, 2)
  assert.ok(lecturas.every((l) => l.headers['X-Appwrite-JWT'] === JWT && !('X-Appwrite-Key' in l.headers)))
  // Un solo JWT por invocación.
  assert.equal(llamadas.filter((l) => l.path.endsWith('/jwts')).length, 1)
})

test('filasMetas.listar sin la tabla: el aviso de crearla', async () => {
  const fetchImpl = async (url) =>
    String(url).endsWith('/jwts') ? Response.json({ jwt: JWT }) : Response.json({ message: 'Table not found' }, { status: 404 })
  await assert.rejects(filasMetas(env, fetchImpl).listar(), (err) => err.message === SIN_TABLA_METAS)
})

test('filasMetas.crear: con el JWT y los permisos del dueño', async () => {
  const { fetchImpl, llamadas, filas } = appwriteFalso()
  const m = { ...meta({ id: 'n1', nombre: 'Silla demo', creada: AHORA }), origen: 'muse' }
  const guardada = await filasMetas(env, fetchImpl).crear(m)
  assert.deepEqual(guardada, m)
  const post = llamadas.find((l) => l.metodo === 'POST' && l.path.includes('/tablesdb/'))
  assert.deepEqual(post.cuerpo, { rowId: 'n1', data: { creada: AHORA, payload: payloadMeta(m) }, permissions: permisos(USUARIO) })
  assert.equal(post.headers['X-Appwrite-JWT'], JWT)
  assert.deepEqual(readMeta(filas.get('n1')), m)
})

test('filasMetas.leer: una fila ajena (sin el permiso de borrar del dueño) o inexistente es null', async () => {
  const propia = filaDe(meta({ id: 'p1', nombre: 'Propia demo' }))
  const ajena = { ...filaDe(meta({ id: 'a1' })), $permissions: ['read("any")', 'delete("user:otro-demo")'] }
  const { fetchImpl } = appwriteFalso([propia, ajena])
  const f = filasMetas(env, fetchImpl)
  assert.equal((await f.leer('p1')).nombre, 'Propia demo')
  assert.equal(await f.leer('a1'), null)
  assert.equal(await f.leer('nada'), null)
})

test('filasMetas.escribir: solo el payload, con el JWT', async () => {
  const m = meta({ id: 'p1', nombre: 'Propia demo' })
  const { fetchImpl, llamadas } = appwriteFalso([filaDe(m)])
  const nueva = { ...m, nombre: 'Otra demo' }
  assert.deepEqual(await filasMetas(env, fetchImpl).escribir(nueva), nueva)
  const patch = llamadas.find((l) => l.metodo === 'PATCH')
  assert.deepEqual(patch.cuerpo, { data: { payload: payloadMeta(nueva) } })
  assert.equal(patch.headers['X-Appwrite-JWT'], JWT)
})

test('filasMetas.borrar: borra la propia; una ajena o inexistente da false sin borrar', async () => {
  const propia = filaDe(meta({ id: 'p1' }))
  const ajena = { ...filaDe(meta({ id: 'a1' })), $permissions: ['read("any")', 'delete("user:otro-demo")'] }
  const { fetchImpl, llamadas, filas } = appwriteFalso([propia, ajena])
  const f = filasMetas(env, fetchImpl)
  assert.equal(await f.borrar('a1'), false)
  assert.ok(filas.has('a1'))
  assert.equal(llamadas.filter((l) => l.metodo === 'DELETE').length, 0)
  assert.equal(await f.borrar('p1'), true)
  assert.ok(!filas.has('p1'))
  assert.equal(await f.borrar('nada'), false)
})

// ------------------------------------------------------------ función de Vercel

const VARS = ['APPWRITE_ENDPOINT', 'APPWRITE_PROJECT_ID', 'APPWRITE_API_KEY', 'MICONTA_USER_ID']
async function conEntorno(valores, fetchImpl, fn) {
  const antes = {}
  for (const v of VARS) {
    antes[v] = process.env[v]
    delete process.env[v]
  }
  Object.assign(process.env, valores)
  const fetchAntes = globalThis.fetch
  if (fetchImpl) globalThis.fetch = fetchImpl
  try {
    return await fn()
  } finally {
    globalThis.fetch = fetchAntes
    for (const v of VARS) antes[v] === undefined ? delete process.env[v] : (process.env[v] = antes[v])
  }
}
const entorno = {
  APPWRITE_ENDPOINT: env.endpoint,
  APPWRITE_PROJECT_ID: env.project,
  APPWRITE_API_KEY: env.key,
  MICONTA_USER_ID: USUARIO,
}

test('/api/v1/metas sin variables: 500 «Falta configurar …»', async () => {
  await conEntorno({}, null, async () => {
    const r = await GET(pedir('GET'))
    assert.equal(r.status, 500)
    assert.deepEqual(await r.json(), { error: 'Falta configurar APPWRITE_ENDPOINT.' })
  })
})

test('/api/v1/metas con un token inválido solo lee las prefs: ni JWT ni filas', async () => {
  const { fetchImpl, llamadas } = appwriteFalso([filaDe(meta({ id: 'p1' }))])
  await conEntorno(entorno, fetchImpl, async () => {
    const r = await GET(pedir('GET', { token: `mc_${USUARIO}_${MCP}` }))
    assert.equal(r.status, 401)
  })
  assert.deepEqual(llamadas.map((l) => l.path), [`/v1/users/${USUARIO}/prefs`])
})

test('/api/v1/metas de punta a punta: crea, suma y borra como el dueño', async () => {
  const h = habito({ id: 'h1', hechas: 2 })
  const { fetchImpl, filas, llamadas } = appwriteFalso([filaDe(h)])
  await conEntorno(entorno, fetchImpl, async () => {
    const lista = await GET(pedir('GET'))
    assert.equal(lista.status, 200)
    assert.deepEqual((await lista.json()).metas, [h])

    const creada = await POST(pedir('POST', { cuerpo: { nombre: 'Silla demo', tipo: 'compra', ambito: 'negocio', apartado: 'Ahorro demo' } }))
    assert.equal(creada.status, 201)
    const { meta: nueva } = await creada.json()
    assert.equal(nueva.origen, 'muse')
    assert.equal(nueva.apartadoId, 'ap1')
    assert.match(nueva.id, /^[a-f0-9]{20}$/)
    assert.match(nueva.creada, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
    assert.deepEqual(filas.get(nueva.id).$permissions, permisos(USUARIO))

    const suma = await PATCH(pedir('PATCH', { query: '?id=h1', cuerpo: { sumar: 1 } }))
    assert.equal(suma.status, 200)
    assert.equal(readMeta(filas.get('h1')).hechas, 3)

    const borrada = await DELETE(pedir('DELETE', { query: '?id=' + nueva.id }))
    assert.equal(borrada.status, 200)
    assert.ok(!filas.has(nueva.id))

    const put = await PUT(pedir('PUT', { cuerpo: {} }))
    assert.equal(put.status, 405)
  })
  const filasLeidas = llamadas.filter((l) => l.path.includes('/tablesdb/'))
  assert.ok(filasLeidas.every((l) => l.headers['X-Appwrite-JWT'] === JWT && !('X-Appwrite-Key' in l.headers)))
})
