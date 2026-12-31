// Guardado de préstamos desde el navegador (`src/prestamosGuardado.ts`, lo que
// usa api.ts con Appwrite). Pasos simulados en memoria; datos falsos.
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { MAX_PRESTAMOS, conPagoMarcado, payloadPrestamo, readPrestamo } from '../src/prestamos.ts'
import {
  PrestamoBorrado,
  SIN_PERMISO_PRESTAMO,
  SIN_TABLA_PRESTAMOS,
  conPrestamo,
  crearPrestamoCon,
  editarPrestamoCon,
  filasDePrestamos,
  sinPrestamo,
} from '../src/prestamosGuardado.ts'

const DUENO = 'usuario-demo'
const OTRO = 'otro-demo'
const AHORA = '2026-12-31T18:00:00.000Z'
const permisos = (u) => [`read("user:${u}")`, `update("user:${u}")`, `delete("user:${u}")`]

const cuentas = [
  { id: 'cta1', nombre: 'Cuenta Demo', institucion: 'Banco Demo', tipo: 'cuenta', saldos: [] },
  { id: 'tj1', nombre: 'Tarjeta Demo', institucion: 'Banco Demo', tipo: 'tarjeta', saldos: [] },
]

const datos = (o = {}) => ({
  persona: 'Préstamo demo',
  monto: '10000',
  entregado: '2026-12-15',
  tasa: '12',
  meses: 6,
  dia: 'ultimo',
  primerPago: '2027-01',
  ...o,
})
const pago = (no, o = {}) => ({ no, fecha: `2027-0${no}-28`, monto: '1725.48', ...o })

// Una tabla `prestamos` en memoria con los pasos que inyecta api.ts. `fallar`
// hace que el siguiente `crear` lance ese error (después de guardar, si
// `trasGuardar`). Cuenta las llamadas y guarda los payloads escritos.
function tabla(inicial = []) {
  const filas = new Map(inicial.map((r) => [r.$id, r]))
  const llamadas = { listar: 0, cuentas: 0, crear: 0, leer: 0, escribir: 0 }
  const escritos = []
  let fallar = null
  const prestamo = (row) => {
    const p = readPrestamo(row)
    if (!p) throw new Error('fila ilegible')
    return p
  }
  const pasosDe = (id) => ({
    listar: async () => {
      llamadas.listar++
      return filasDePrestamos([...filas.values()], DUENO)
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
      return prestamo(row)
    },
    leer: async () => {
      llamadas.leer++
      const row = filas.get(id)
      return row ? filasDePrestamos([row], DUENO)[0] ?? null : null
    },
    escribir: async (payload) => {
      llamadas.escribir++
      escritos.push(payload)
      const row = { ...filas.get(id), payload }
      filas.set(id, row)
      return prestamo(row)
    },
    sinPermiso: (err) => err?.code === 401,
  })
  return {
    filas,
    llamadas,
    escritos,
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
  payload: payloadPrestamo(d),
  ...o,
})

// ---------------------------------------------------------------- filasDePrestamos

test('filasDePrestamos deja fuera filas ajenas e ilegibles y ordena por creada', () => {
  const ps = filasDePrestamos(
    [
      fila('b', datos({ persona: 'Segundo demo' }), { creada: '2026-12-02T00:00:00.000Z' }),
      fila('a', datos({ persona: 'Primero demo' }), { creada: '2026-12-01T00:00:00.000Z' }),
      // De otro usuario, legible por todos: no es del dueño.
      fila('x', datos({ persona: 'Ajeno demo' }), { $permissions: ['read("any")', ...permisos(OTRO)] }),
      { $id: 'z', $permissions: permisos(DUENO), creada: AHORA, payload: '{roto' },
    ],
    DUENO,
  )
  assert.deepEqual(
    ps.map((p) => p.id),
    ['a', 'b'],
  )
  assert.equal(ps[0].creada, '2026-12-01T00:00:00.000Z')
  assert.deepEqual(filasDePrestamos([fila('a', datos())], ''), [])
})

// ---------------------------------------------------------------- crearPrestamoCon

test('crearPrestamoCon valida, crea con payload sin id y un 409 devuelve lo guardado', async () => {
  const t = tabla()
  await assert.rejects(crearPrestamoCon('n0', datos({ persona: '  ' }), AHORA, t.pasosDe('n0')), {
    message: 'Escribe a quién le prestaste.',
  })
  await assert.rejects(crearPrestamoCon('n0', datos({ cuentaId: 'tj1' }), AHORA, t.pasosDe('n0')), {
    message: 'El dinero sale de una cuenta, no de una tarjeta.',
  })
  assert.equal(t.llamadas.crear, 0)

  const p = await crearPrestamoCon('n1', datos({ persona: '  Préstamo demo  ', monto: '$10,000', cuentaId: 'cta1' }), AHORA, t.pasosDe('n1'))
  assert.equal(p.id, 'n1')
  assert.equal(p.persona, 'Préstamo demo')
  assert.equal(p.monto, '10000')
  assert.equal(p.creada, AHORA)
  assert.equal(p.cuentaId, 'cta1')
  assert.deepEqual(p.pagos, [])
  const row = t.filas.get('n1')
  assert.equal(row.creada, AHORA)
  const guardado = JSON.parse(row.payload)
  assert.equal(guardado.id, undefined)
  assert.equal(guardado.creada, undefined)
  assert.equal(guardado.monto, '10000')

  // Dos préstamos a la misma persona son válidos.
  await crearPrestamoCon('n2', datos(), AHORA, t.pasosDe('n2'))
  assert.equal(t.filas.size, 2)

  // 409: la lista todavía no la traía, pero la fila ya está → se devuelve.
  const t2 = tabla()
  const pasos = t2.pasosDe('n3')
  const listar = pasos.listar
  pasos.listar = async () => []
  await crearPrestamoCon('n3', datos(), AHORA, pasos)
  pasos.listar = async () => []
  const otra = await crearPrestamoCon('n3', datos(), '2027-01-01T00:00:00.000Z', pasos)
  assert.equal(otra.id, 'n3')
  assert.equal(otra.creada, AHORA)
  assert.equal(t2.llamadas.escribir, 0)
  pasos.listar = listar

  // Una respuesta perdida tras guardar también es «ya guardado».
  const t3 = tabla()
  t3.fallarCrear(new Error('Network request failed'), true)
  const p3 = await crearPrestamoCon('n4', datos(), AHORA, t3.pasosDe('n4'))
  assert.equal(p3.id, 'n4')
  assert.equal(t3.llamadas.escribir, 0)

  // Reintento con otros datos: se reescribe con los nuevos y conserva creada.
  const p4 = await crearPrestamoCon('n4', datos({ meses: 12 }), '2027-02-01T00:00:00.000Z', t3.pasosDe('n4'))
  assert.equal(p4.meses, 12)
  assert.equal(p4.creada, AHORA)
  assert.equal(t3.llamadas.escribir, 1)
})

test('crearPrestamoCon rechaza el préstamo 101', async () => {
  const inicial = Array.from({ length: MAX_PRESTAMOS }, (_, i) => fila(`p${i}`, datos()))
  const t = tabla(inicial)
  await assert.rejects(crearPrestamoCon('nuevo', datos(), AHORA, t.pasosDe('nuevo')), {
    message: 'Ya tienes 100 préstamos; borra alguno para agregar otro.',
  })
  assert.equal(t.llamadas.crear, 0)
  // Uno de los 100 sí se puede volver a guardar (reintento) o editar.
  await editarPrestamoCon('p0', (p) => ({ ...p, nota: 'Nota demo' }), t.pasosDe('p0'))
  assert.equal(JSON.parse(t.filas.get('p0').payload).nota, 'Nota demo')
})

test('crearPrestamoCon: un error sin fila guardada se propaga', async () => {
  const t = tabla()
  t.fallarCrear(new Error('Servidor caído'))
  await assert.rejects(crearPrestamoCon('n1', datos(), AHORA, t.pasosDe('n1')), { message: 'Servidor caído' })
})

// ---------------------------------------------------------------- editarPrestamoCon

test('editarPrestamoCon aplica el cambio a lo guardado (otra pestaña marcó un pago)', async () => {
  const t = tabla([fila('p', datos({ pagos: [pago(1)] }))])
  // La copia de esta pestaña no tiene el pago 1; el cambio solo agrega el 2.
  const p = await editarPrestamoCon('p', (guardado) => conPagoMarcado(guardado, pago(2)), t.pasosDe('p'))
  assert.deepEqual(
    p.pagos.map((x) => x.no),
    [1, 2],
  )
  assert.deepEqual(
    JSON.parse(t.escritos.at(-1)).pagos.map((x) => x.no),
    [1, 2],
  )
  assert.equal(p.creada, '2026-12-01T12:00:00.000Z')
  // Conserva id y creada aunque el cambio los toque; sin cambios no escribe.
  const antes = t.llamadas.escribir
  const igual = await editarPrestamoCon('p', (g) => ({ ...g, id: 'otro', creada: 'x' }), t.pasosDe('p'))
  assert.equal(igual.id, 'p')
  assert.equal(t.llamadas.escribir, antes)
})

test('editarPrestamoCon valida y no baja el plazo por debajo de un pago marcado', async () => {
  const t = tabla([fila('p', datos({ pagos: [pago(1), pago(5)] }))])
  await assert.rejects(editarPrestamoCon('p', (g) => ({ ...g, meses: 4 }), t.pasosDe('p')), {
    message: 'Ya marcaste el pago 5; el plazo no puede ser menor.',
  })
  assert.equal(t.llamadas.escribir, 0)
})

test('editarPrestamoCon: una cuenta de origen ya borrada no impide marcar un pago', async () => {
  const t = tabla([fila('p', datos({ cuentaId: 'borrada' }))])
  const p = await editarPrestamoCon('p', (g) => conPagoMarcado(g, pago(1)), t.pasosDe('p'))
  assert.equal(p.cuentaId, 'borrada')
  assert.equal(p.pagos.length, 1)
  // Cambiarla a otra que no existe sí es un error.
  await assert.rejects(editarPrestamoCon('p', (g) => ({ ...g, cuentaId: 'otra' }), t.pasosDe('p')), {
    message: 'Esa cuenta ya no existe; elige otra.',
  })
})

test('editarPrestamoCon lanza PrestamoBorrado si la fila ya no está', async () => {
  const t = tabla([fila('ajeno', datos(), { $permissions: permisos(OTRO) })])
  for (const id of ['nada', 'ajeno']) {
    await assert.rejects(editarPrestamoCon(id, (g) => g, t.pasosDe(id)), (e) => {
      assert.ok(e instanceof PrestamoBorrado)
      assert.equal(e.message, 'Ese préstamo ya no existe; quizá se borró en otra sesión.')
      return true
    })
  }
  assert.equal(t.llamadas.escribir, 0)
})

test('sinPermiso traduce el 401 a SIN_PERMISO_PRESTAMO', async () => {
  const t = tabla()
  t.fallarCrear(Object.assign(new Error('Unauthorized'), { code: 401 }))
  await assert.rejects(crearPrestamoCon('n1', datos(), AHORA, t.pasosDe('n1')), { message: SIN_PERMISO_PRESTAMO })
  assert.match(SIN_TABLA_PRESTAMOS, /tabla prestamos/)
})

// ---------------------------------------------------------------- api.ts e infra

test('api.ts: préstamos sobre su tabla, con permisos del dueño, relectura y marca de avisos', () => {
  const src = readFileSync(new URL('../src/api.ts', import.meta.url), 'utf8')
  const bloque = (inicio) => {
    const i = src.indexOf(inicio)
    assert.ok(i >= 0, `falta ${inicio}`)
    const resto = src.slice(i)
    return resto.slice(0, resto.indexOf('\n}\n'))
  }
  assert.match(src, /const prestamosTable = \{ databaseId: table\.databaseId, tableId: 'prestamos' \}/)
  assert.match(bloque('export async function editarPrestamo'), /editarPrestamoCon\(id, cambio, pasosPrestamo\(id\)\)/)
  assert.match(bloque('export async function crearPrestamo'), /crearPrestamoCon\(/)
  assert.match(bloque('async function prestamoGuardado'), /db\.getRow\(\{ \.\.\.prestamosTable, rowId: id \}\)/)
  const pasos = bloque('function pasosPrestamo')
  assert.match(pasos, /leer: \(\) => prestamoGuardado\(id\)/)
  assert.match(pasos, /db\.updateRow\(\{ \.\.\.prestamosTable, rowId: id, data: \{ payload \} \}\)/)
  assert.match(pasos, /db\.createRow\(\{ \.\.\.prestamosTable, rowId: id, permissions: ownerPermissions\(userId\), data \}\)/)
  const lista = bloque('export async function listPrestamos')
  assert.match(lista, /filasDePrestamos\(rows, userId\)/)
  assert.match(lista, /SIN_TABLA_PRESTAMOS/)
  const marca = bloque('export async function marcarAvisoPrestamo')
  assert.match(marca, /db\.getRow\(\{ \.\.\.movimientosTable, rowId: avisoId \}\)/)
  assert.match(marca, /delete payload\.prestamo/)
  assert.match(marca, /estado: 'revisado'/)
})

test('infra: la tabla prestamos es igual a metas y setup.mjs la crea', () => {
  const r = JSON.parse(readFileSync(new URL('../infra/resources.json', import.meta.url), 'utf8'))
  assert.deepEqual(r.prestamosTable, { ...r.metasTable, tableId: 'prestamos', name: 'Préstamos' })
  const setup = readFileSync(new URL('../infra/setup.mjs', import.meta.url), 'utf8')
  assert.match(setup, /resources\.prestamosTable/)
})

test('conPrestamo reemplaza por id o agrega en orden de creación; sinPrestamo lo quita', () => {
  const a = readPrestamo(fila('a', datos(), { creada: '2026-12-01T00:00:00.000Z' }))
  const c = readPrestamo(fila('c', datos(), { creada: '2026-12-03T00:00:00.000Z' }))
  const b = readPrestamo(fila('b', datos(), { creada: '2026-12-02T00:00:00.000Z' }))
  assert.deepEqual(conPrestamo([a, c], b).map((p) => p.id), ['a', 'b', 'c'])
  const a2 = { ...a, meses: 12 }
  assert.equal(conPrestamo([a, c], a2)[0].meses, 12)
  assert.deepEqual(sinPrestamo([a, c], 'a').map((p) => p.id), ['c'])
})
