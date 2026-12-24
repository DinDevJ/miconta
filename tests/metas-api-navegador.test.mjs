// Guardado de metas desde el navegador (`src/metasGuardado.ts`, lo que usa
// api.ts con Appwrite). Pasos simulados en memoria; datos falsos.
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { MAX_METAS, payloadMeta, readMeta, sumarVeces } from '../src/metas.ts'
import {
  MetaBorrada,
  SIN_PERMISO_META,
  crearMetaCon,
  editarMetaCon,
  filasDeMetas,
} from '../src/metasGuardado.ts'

const DUENO = 'usuario-demo'
const OTRO = 'otro-demo'
const AHORA = '2026-12-15T18:00:00.000Z'
const permisos = (u) => [`read("user:${u}")`, `update("user:${u}")`, `delete("user:${u}")`]

const cuentas = [
  { id: 'cta1', nombre: 'Cuenta Demo', institucion: 'Banco Demo', tipo: 'cuenta', saldos: [] },
  { id: 'ap1', nombre: 'Ahorro Demo', institucion: 'Banco Demo', tipo: 'apartado', madre: 'cta1', saldos: [] },
  { id: 'tj1', nombre: 'Tarjeta Demo', institucion: 'Banco Demo', tipo: 'tarjeta', saldos: [] },
]

const habito = (o = {}) => ({
  nombre: 'Correr demo',
  tipo: 'habito',
  ambito: 'personal',
  para: '2026-12',
  veces: 12,
  hechas: 0,
  ...o,
})
const compra = (o = {}) => ({ nombre: 'Laptop demo', tipo: 'compra', ambito: 'negocio', para: '2027', monto: '15000', ...o })

// Una tabla `metas` en memoria con los pasos que inyecta api.ts. `fallar`
// hace que el siguiente `crear` lance ese error (después de guardar, si
// `trasGuardar`). Cuenta las llamadas.
function tabla(inicial = []) {
  const filas = new Map(inicial.map((r) => [r.$id, r]))
  const llamadas = { listar: 0, cuentas: 0, crear: 0, leer: 0, escribir: 0 }
  let fallar = null
  const meta = (row) => {
    const m = readMeta(row)
    if (!m) throw new Error('fila ilegible')
    return m
  }
  const pasosDe = (id) => ({
    listar: async () => {
      llamadas.listar++
      return filasDeMetas([...filas.values()], DUENO)
    },
    cuentas: async () => {
      llamadas.cuentas++
      return cuentas
    },
    crear: async (fila) => {
      llamadas.crear++
      const f = fallar
      fallar = null
      if (f && !f.trasGuardar) throw f.error
      if (filas.has(id)) throw Object.assign(new Error('Document already exists'), { code: 409 })
      const row = { $id: id, $permissions: permisos(DUENO), ...fila }
      filas.set(id, row)
      if (f) throw f.error
      return meta(row)
    },
    leer: async () => {
      llamadas.leer++
      const row = filas.get(id)
      return row ? filasDeMetas([row], DUENO)[0] ?? null : null
    },
    escribir: async (payload) => {
      llamadas.escribir++
      const row = { ...filas.get(id), payload }
      filas.set(id, row)
      return meta(row)
    },
    sinPermiso: (err) => err?.code === 401,
  })
  return {
    filas,
    llamadas,
    pasosDe,
    fallarCrear: (error, trasGuardar = false) => {
      fallar = { error, trasGuardar }
    },
  }
}
const fila = (id, d, o = {}) => ({
  $id: id,
  $permissions: permisos(DUENO),
  creada: '2026-12-01T12:00:00.000Z',
  payload: payloadMeta({ id, creada: '', ...d }),
  ...o,
})

// ---------------------------------------------------------------- filasDeMetas

test('filasDeMetas: solo las filas del dueño, sin las ilegibles, en orden de creación', () => {
  const metas = filasDeMetas(
    [
      fila('b', compra({ nombre: 'Segunda demo' }), { creada: '2026-12-02T00:00:00.000Z' }),
      fila('a', compra({ nombre: 'Primera demo' }), { creada: '2026-12-01T00:00:00.000Z' }),
      // De otro usuario, legible por todos: no es del dueño.
      fila('x', compra({ nombre: 'Ajena demo' }), { $permissions: ['read("any")', ...permisos(OTRO)] }),
      // Solo lectura para el dueño: tampoco (falta delete).
      fila('y', compra({ nombre: 'Prestada demo' }), { $permissions: [`read("user:${DUENO}")`] }),
      { $id: 'z', $permissions: permisos(DUENO), creada: AHORA, payload: '{roto' },
    ],
    DUENO,
  )
  assert.deepEqual(
    metas.map((m) => m.id),
    ['a', 'b'],
  )
  assert.equal(metas[0].creada, '2026-12-01T00:00:00.000Z')
})

test('filasDeMetas: sin usuario no hay filas', () => {
  assert.deepEqual(filasDeMetas([fila('a', compra())], ''), [])
})

// ---------------------------------------------------------------- crearMetaCon

test('crearMetaCon: valida contra lo guardado y crea con creada = ahora', async () => {
  const t = tabla()
  const m = await crearMetaCon('n1', compra({ nombre: '  Laptop demo  ', apartadoId: 'ap1' }), AHORA, t.pasosDe('n1'))
  assert.equal(m.id, 'n1')
  assert.equal(m.nombre, 'Laptop demo')
  assert.equal(m.creada, AHORA)
  assert.equal(m.apartadoId, 'ap1')
  assert.equal(m.origen, undefined)
  const row = t.filas.get('n1')
  assert.equal(row.creada, AHORA)
  const p = JSON.parse(row.payload)
  assert.equal(p.id, undefined)
  assert.equal(p.creada, undefined)
  assert.equal(p.nombre, 'Laptop demo')
})

test('crearMetaCon: un duplicado guardado (otras mayúsculas o acentos) no se crea', async () => {
  const t = tabla([fila('a', compra({ nombre: 'Lap Top demo' }))])
  await assert.rejects(
    crearMetaCon('n1', compra({ nombre: 'lap  top DEMO' }), AHORA, t.pasosDe('n1')),
    /Ya tienes la meta «Lap Top demo»/,
  )
  assert.equal(t.llamadas.crear, 0)
})

test('crearMetaCon: con 200 metas guardadas no crea la 201', async () => {
  const filas = Array.from({ length: MAX_METAS }, (_, i) => fila('f' + i, compra({ nombre: 'Meta demo ' + i })))
  const t = tabla(filas)
  await assert.rejects(
    crearMetaCon('n1', compra({ nombre: 'Otra demo' }), AHORA, t.pasosDe('n1')),
    { message: 'Ya tienes 200 metas; borra alguna antes de agregar otra.' },
  )
  assert.equal(t.llamadas.crear, 0)
})

test('crearMetaCon: una tarjeta como apartado no se guarda', async () => {
  const t = tabla()
  await assert.rejects(crearMetaCon('n1', compra({ apartadoId: 'tj1' }), AHORA, t.pasosDe('n1')), /no a una tarjeta/)
  assert.equal(t.llamadas.crear, 0)
})

test('crearMetaCon: un 409 o una respuesta perdida tras guardar es «ya guardada»', async () => {
  // Respuesta perdida: la fila sí quedó.
  const t = tabla()
  t.fallarCrear(new Error('Failed to fetch'), true)
  const m = await crearMetaCon('n1', compra(), AHORA, t.pasosDe('n1'))
  assert.equal(m.id, 'n1')
  assert.equal(t.filas.size, 1)
  assert.equal(t.llamadas.escribir, 0)
  // Reintento con el mismo id: ya está en la lista; no es duplicado de sí
  // misma ni cuenta para el máximo, y no se crea otra fila.
  const otra = await crearMetaCon('n1', compra(), AHORA, t.pasosDe('n1'))
  assert.equal(otra.id, 'n1')
  assert.equal(t.filas.size, 1)
  assert.equal(t.llamadas.crear, 1)
  assert.equal(t.llamadas.escribir, 0)
})

test('crearMetaCon: 409 al crear (la lista no la traía todavía) devuelve lo guardado', async () => {
  const t = tabla()
  const pasos = t.pasosDe('n1')
  // La lista se leyó antes de que el intento anterior quedara guardado.
  const listar = pasos.listar
  pasos.listar = async () => {
    const l = await listar()
    t.filas.set('n1', fila('n1', compra(), { creada: AHORA }))
    return l
  }
  const m = await crearMetaCon('n1', compra(), AHORA, pasos)
  assert.equal(m.id, 'n1')
  assert.equal(t.llamadas.crear, 1)
  assert.equal(t.llamadas.leer, 1)
  assert.equal(t.llamadas.escribir, 0)
})

test('crearMetaCon: si el intento anterior guardó otros datos, se reescribe con los nuevos y conserva creada', async () => {
  const t = tabla([fila('n1', compra({ monto: '9000' }), { creada: '2026-12-10T00:00:00.000Z' })])
  const m = await crearMetaCon('n1', compra({ monto: '15000' }), AHORA, t.pasosDe('n1'))
  assert.equal(m.monto, '15000')
  assert.equal(m.creada, '2026-12-10T00:00:00.000Z')
  assert.equal(t.llamadas.crear, 0)
  assert.equal(t.llamadas.escribir, 1)
})

test('crearMetaCon: un error sin fila guardada se propaga; sin permiso lo dice en español', async () => {
  const t = tabla()
  t.fallarCrear(new Error('Failed to fetch'))
  await assert.rejects(crearMetaCon('n1', compra(), AHORA, t.pasosDe('n1')), /Failed to fetch/)
  assert.equal(t.filas.size, 0)
  t.fallarCrear(Object.assign(new Error('Unauthorized'), { code: 401 }))
  await assert.rejects(crearMetaCon('n1', compra(), AHORA, t.pasosDe('n1')), { message: SIN_PERMISO_META })
  assert.match(SIN_PERMISO_META, /tabla metas/)
})

// ---------------------------------------------------------------- editarMetaCon

test('editarMetaCon: +1 se suma sobre lo guardado justo antes, no sobre la copia de la pestaña', async () => {
  const t = tabla([fila('h1', habito({ hechas: 5 }))])
  // Otra pestaña (o Muse) ya sumó: lo guardado va en 7.
  t.filas.set('h1', fila('h1', habito({ hechas: 7 })))
  const m = await editarMetaCon('h1', (g) => sumarVeces(g, 1), t.pasosDe('h1'))
  assert.equal(m.hechas, 8)
  // Dos +1 seguidos desde dos lugares: 9, nunca 8 otra vez.
  const m2 = await editarMetaCon('h1', (g) => sumarVeces(g, 1), t.pasosDe('h1'))
  assert.equal(m2.hechas, 9)
  assert.equal(JSON.parse(t.filas.get('h1').payload).hechas, 9)
})

test('editarMetaCon: −1 en 0 no escribe nada', async () => {
  const t = tabla([fila('h1', habito({ hechas: 0 }))])
  const m = await editarMetaCon('h1', (g) => sumarVeces(g, -1), t.pasosDe('h1'))
  assert.equal(m.hechas, 0)
  assert.equal(t.llamadas.escribir, 0)
})

test('editarMetaCon: conserva id, creada y origen aunque el cambio los toque', async () => {
  const row = fila('c1', compra(), { creada: '2026-12-03T00:00:00.000Z' })
  row.payload = JSON.stringify({ ...JSON.parse(row.payload), origen: 'muse' })
  const t = tabla([row])
  const m = await editarMetaCon(
    'c1',
    (g) => ({ ...g, id: 'otro', creada: 'x', origen: undefined, nombre: 'Laptop nueva demo' }),
    t.pasosDe('c1'),
  )
  assert.equal(m.id, 'c1')
  assert.equal(m.creada, '2026-12-03T00:00:00.000Z')
  assert.equal(m.origen, 'muse')
  assert.equal(m.nombre, 'Laptop nueva demo')
  // Solo se escribe el payload.
  assert.equal(t.filas.get('c1').creada, '2026-12-03T00:00:00.000Z')
})

test('editarMetaCon: valida; un nombre que choca con otra meta no se guarda', async () => {
  const t = tabla([fila('a', compra({ nombre: 'Laptop demo' })), fila('b', compra({ nombre: 'Monitor demo' }))])
  await assert.rejects(
    editarMetaCon('b', (g) => ({ ...g, nombre: 'LAPTOP demo' }), t.pasosDe('b')),
    /Ya tienes la meta «Laptop demo»/,
  )
  await assert.rejects(editarMetaCon('b', (g) => ({ ...g, apartadoId: 'tj1' }), t.pasosDe('b')), /no a una tarjeta/)
  assert.equal(t.llamadas.escribir, 0)
})

test('editarMetaCon: un duplicado que ya estaba guardado no impide el +1', async () => {
  // Dos creaciones simultáneas pueden dejar dos metas con la misma clave.
  const t = tabla([fila('a', habito()), fila('b', habito({ hechas: 2 }))])
  const m = await editarMetaCon('b', (g) => sumarVeces(g, 1), t.pasosDe('b'))
  assert.equal(m.hechas, 3)
})

test('editarMetaCon: con 200 metas se puede editar una', async () => {
  const filas = Array.from({ length: MAX_METAS }, (_, i) => fila('f' + i, compra({ nombre: 'Meta demo ' + i })))
  const t = tabla(filas)
  const m = await editarMetaCon('f3', (g) => ({ ...g, monto: '100' }), t.pasosDe('f3'))
  assert.equal(m.monto, '100')
})

test('editarMetaCon: un apartado que ya se borró no impide editar el nombre', async () => {
  const t = tabla([fila('c1', compra({ apartadoId: 'borrado' }))])
  const m = await editarMetaCon('c1', (g) => ({ ...g, nombre: 'Laptop otra demo' }), t.pasosDe('c1'))
  assert.equal(m.apartadoId, 'borrado')
  assert.equal(m.nombre, 'Laptop otra demo')
})

test('editarMetaCon: una meta borrada o ajena lanza MetaBorrada sin escribir', async () => {
  const t = tabla([fila('x', compra(), { $permissions: ['read("any")', ...permisos(OTRO)] })])
  await assert.rejects(editarMetaCon('x', (g) => g, t.pasosDe('x')), MetaBorrada)
  await assert.rejects(editarMetaCon('nada', (g) => g, t.pasosDe('nada')), (err) => {
    assert.ok(err instanceof MetaBorrada)
    assert.equal(err.message, 'Esa meta ya no existe; quizá se borró en otra sesión.')
    return true
  })
  assert.equal(t.llamadas.escribir, 0)
})

test('editarMetaCon: sumarVeces sobre una compra es un error y no escribe', async () => {
  const t = tabla([fila('c1', compra())])
  await assert.rejects(editarMetaCon('c1', (g) => sumarVeces(g, 1), t.pasosDe('c1')), /Solo un hábito con veces/)
  assert.equal(t.llamadas.escribir, 0)
})

// ---------------------------------------------------------------- api.ts

test('api.ts: editarMeta relee la fila (getRow) y escribe solo payload; crearMeta pasa los permisos del dueño', () => {
  const src = readFileSync(new URL('../src/api.ts', import.meta.url), 'utf8')
  const bloque = (inicio) => {
    const resto = src.slice(src.indexOf(inicio))
    return resto.slice(0, resto.indexOf('\n}\n'))
  }
  assert.match(bloque('export async function editarMeta'), /editarMetaCon\(id, cambio, pasosMeta\(id\)\)/)
  assert.match(bloque('export async function crearMeta'), /crearMetaCon\(/)
  assert.match(bloque('async function metaGuardada'), /db\.getRow\(\{ \.\.\.metasTable, rowId: id \}\)/)
  const pasos = bloque('function pasosMeta')
  assert.match(pasos, /leer: \(\) => metaGuardada\(id\)/)
  assert.match(pasos, /db\.updateRow\(\{ \.\.\.metasTable, rowId: id, data: \{ payload \} \}\)/)
  assert.match(pasos, /db\.createRow\(\{ \.\.\.metasTable, rowId: id, permissions: ownerPermissions\(userId\), data \}\)/)
  assert.match(bloque('export async function listMetas'), /filasDeMetas\(rows, userId\)/)
})
