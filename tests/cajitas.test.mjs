import test from 'node:test'
import assert from 'node:assert/strict'
import { cajitasNu, pendientesCajita, cajitaYaIncluida, registroCajita, montoEditable } from '../src/cajitas.ts'

// Datos falsos: una cuenta Nu, una cajita suya y un apartado de otro banco.
const saldo = (fecha, monto = '1000.00') => ({ mes: fecha.slice(0, 7), fecha, monto })
const finanzas = ({ madre = [saldo('2026-12-10')], cajita = [saldo('2026-12-10')] } = {}) => ({
  cuentas: [
    { id: 'n', nombre: 'Nu Débito', institucion: 'Nu', tipo: 'cuenta', saldos: madre },
    { id: 'c', nombre: 'Cajita', institucion: 'Nu', tipo: 'apartado', madre: 'n', saldos: cajita },
    { id: 'b', nombre: 'Apartado', institucion: 'Banco Demo', tipo: 'apartado', saldos: [saldo('2026-12-01')] },
  ],
})
const mov = (id, fecha, o = {}) => ({
  id,
  fecha,
  banco: 'Nu',
  tipo: 'cajita',
  monto: null,
  comercio: '',
  terminacion: '',
  categoria: '',
  origen: 'lector',
  texto: 'Agregaste dinero a tu Cajita',
  nota: '',
  clase: 'cajita',
  direccion: 'entrada',
  ...o,
})
const HOY = '2026-12-18'
const fechas = (ms) => ms.map((m) => m.fecha)

test('un aviso de cajita posterior a la captura es pendiente; uno anterior no', () => {
  // cajita Nu y su madre capturadas el 2026-12-10; avisos el 2026-12-09 y el 2026-12-12
  const movs = [mov('a', '2026-12-09'), mov('b', '2026-12-12')]
  assert.deepEqual(fechas(pendientesCajita(movs, finanzas(), HOY)), ['2026-12-12'])
})

test('el mismo día de la captura no es pendiente', () => {
  assert.deepEqual(pendientesCajita([mov('a', '2026-12-10')], finanzas(), HOY), [])
})

test('respondido, enSaldo o ignorado no es pendiente', () => {
  const movs = [
    mov('r', '2026-12-12', { monto: 50_000_000n, cajita: 'c' }),
    mov('s', '2026-12-13', { enSaldo: true }),
    mov('i', '2026-12-14', { tipo: 'ignorado', origen: 'correccion' }),
    // Un gasto de Nu no es de cajita aunque sea posterior a la captura.
    mov('g', '2026-12-15', { tipo: 'gasto', clase: 'compra', medio: 'tarjeta', monto: 1_000_000n }),
    mov('p', '2026-12-16'),
  ]
  assert.deepEqual(pendientesCajita(movs, finanzas(), HOY).map((m) => m.id), ['p'])
})

test('sin cajitas de Nu no hay pendientes y no truena', () => {
  const movs = [mov('a', '2026-12-12')]
  assert.deepEqual(pendientesCajita(movs, { cuentas: [] }, '2026-12-18'), [])
  // Un apartado de otro banco no es cajita de Nu.
  const otro = { cuentas: [finanzas().cuentas[2]] }
  assert.deepEqual(cajitasNu(otro), [])
  assert.deepEqual(pendientesCajita(movs, otro, HOY), [])
})

test('una cajita sin saldo hace pendiente todo aviso', () => {
  const f = finanzas({ cajita: [] })
  const movs = [mov('a', '2026-11-02'), mov('b', '2026-12-09')]
  assert.deepEqual(fechas(pendientesCajita(movs, f, HOY)), ['2026-12-09', '2026-11-02'])
  // Lo mismo si la que no tiene saldo es la madre.
  assert.deepEqual(fechas(pendientesCajita(movs, finanzas({ madre: [] }), HOY)), ['2026-12-09', '2026-11-02'])
})

test('los pendientes cuentan desde la fecha base más vieja entre cajitas y madres', () => {
  const f = finanzas({ madre: [saldo('2026-12-10')], cajita: [saldo('2026-12-05')] })
  assert.deepEqual(fechas(pendientesCajita([mov('a', '2026-12-05'), mov('b', '2026-12-07')], f, HOY)), ['2026-12-07'])
  // Una captura atrasada de noviembre cuenta desde el último día de noviembre.
  const atrasada = finanzas({ cajita: [{ mes: '2026-11', fecha: '2026-12-15', monto: '10.00' }] })
  assert.deepEqual(fechas(pendientesCajita([mov('a', '2026-11-30'), mov('b', '2026-12-01')], atrasada, HOY)), ['2026-12-01'])
  // Un saldo de un mes futuro no se usa antes de su mes.
  const futuro = finanzas({ cajita: [saldo('2026-12-10'), { mes: '2027-01', fecha: '2027-01-02', monto: '5.00' }] })
  assert.deepEqual(fechas(pendientesCajita([mov('a', '2026-12-10'), mov('b', '2026-12-11')], futuro, HOY)), ['2026-12-11'])
})

test('una cajita de Nu sin madre cuenta solo su propio saldo', () => {
  const f = { cuentas: [{ id: 'c', nombre: 'Cajita', institucion: 'Nu', tipo: 'apartado', saldos: [saldo('2026-12-10')] }] }
  assert.deepEqual(cajitasNu(f).map((c) => c.id), ['c'])
  assert.deepEqual(fechas(pendientesCajita([mov('a', '2026-12-10'), mov('b', '2026-12-11')], f, HOY)), ['2026-12-11'])
})

test('los pendientes van del más reciente al más viejo', () => {
  const f = finanzas({ cajita: [] })
  const movs = [mov('a', '2026-12-01'), mov('b', '2026-12-15'), mov('c', '2026-12-08', { direccion: 'salida' })]
  assert.deepEqual(fechas(pendientesCajita(movs, f, HOY)), ['2026-12-15', '2026-12-08', '2026-12-01'])
})

// Detalle de un aviso de cajita en Movimientos: contestar o corregir el monto.
test('cajitaYaIncluida: el mismo día o antes de la base del último saldo de esa cajita', () => {
  const caja = finanzas().cuentas[1] // saldo capturado el 2026-12-10
  assert.equal(cajitaYaIncluida(mov('a', '2026-12-10'), caja, HOY), true)
  assert.equal(cajitaYaIncluida(mov('a', '2026-12-03'), caja, HOY), true)
  assert.equal(cajitaYaIncluida(mov('a', '2026-12-11'), caja, HOY), false)
  // Sin saldo no hay nada que ya lo incluya.
  assert.equal(cajitaYaIncluida(mov('a', '2026-12-03'), { ...caja, saldos: [] }, HOY), false)
  // Una captura atrasada de noviembre cuenta hasta el último día de noviembre.
  const atrasada = { ...caja, saldos: [{ mes: '2026-11', fecha: '2026-12-15', monto: '10.00' }] }
  assert.equal(cajitaYaIncluida(mov('a', '2026-11-30'), atrasada, HOY), true)
  assert.equal(cajitaYaIncluida(mov('a', '2026-12-01'), atrasada, HOY), false)
  // Un saldo de un mes futuro no se usa antes de su mes.
  const futuro = { ...caja, saldos: [saldo('2026-12-10'), { mes: '2027-01', fecha: '2027-01-02', monto: '5.00' }] }
  assert.equal(cajitaYaIncluida(mov('a', '2026-12-20'), futuro, HOY), false)
})

test('registroCajita dice lo ya contestado, o nada si falta el monto', () => {
  const cajitas = cajitasNu(finanzas())
  assert.equal(registroCajita(mov('a', '2026-12-12'), cajitas), null)
  assert.equal(
    registroCajita(mov('a', '2026-12-12', { monto: 1_000_500_000n, cajita: 'c' }), cajitas),
    'Ya registrado: $1,000.50 MXN en Cajita',
  )
  assert.equal(registroCajita(mov('a', '2026-12-12', { enSaldo: true }), cajitas), 'Ya registrado: ya estaba en tu saldo')
  // La cajita contestada ya no está en Finanzas.
  assert.equal(
    registroCajita(mov('a', '2026-12-12', { monto: 50_000_000n, cajita: 'borrada' }), cajitas),
    'Ya registrado: $50.00 MXN en una cajita que ya no está en Finanzas',
  )
})

test('montoEditable deja el monto guardado listo para corregir', () => {
  assert.equal(montoEditable(1_000_500_000n), '1000.50')
  assert.equal(montoEditable(50_000_000n), '50.00')
  assert.equal(montoEditable(70_000n), '0.07')
})

// ---- Tope de rendimiento: una cajita en su tope ya no recibe dinero
import { enSuTope, opcionesCajita } from '../src/cajitas.ts'
import { units } from '../src/model.ts'

const turbo = { id: 'turbo', nombre: 'Cajita Turbo', institucion: 'Nu', tipo: 'apartado', madre: 'n', rendimiento: 13, tope: '25000.00', saldos: [] }
const viaje = { id: 'viaje', nombre: 'Viaje', institucion: 'Nu', tipo: 'apartado', madre: 'n', rendimiento: 6, saldos: [] }
const estimado = (pesos) => ({ monto: units(pesos) })

test('enSuTope: las cuentas con tope cuyo saldo estimado ya lo alcanzó', () => {
  const cuentas = [turbo, viaje, { ...turbo, id: 'otra', nombre: 'Otra', tope: '1000.00' }]
  const est = new Map([['turbo', estimado('26563.39')], ['viaje', estimado('99999.00')], ['otra', estimado('999.99')]])
  assert.deepEqual([...enSuTope(cuentas, est)], ['turbo'])
  // Justo en el tope también cuenta; sin estimado, no.
  assert.deepEqual([...enSuTope([turbo], new Map([['turbo', estimado('25000.00')]]))], ['turbo'])
  assert.deepEqual([...enSuTope([turbo], new Map())], [])
})

test('opcionesCajita: para una entrada, la cajita en su tope sale deshabilitada y no se preselecciona', () => {
  const o = opcionesCajita(mov('a', '2026-12-12'), [turbo, viaje], new Set(['turbo']), 'turbo')
  assert.deepEqual(o.opciones, [
    { id: 'turbo', texto: 'Cajita Turbo (en su tope)', deshabilitada: true },
    { id: 'viaje', texto: 'Viaje', deshabilitada: false },
  ])
  assert.equal(o.inicial, 'viaje')
  assert.equal(o.ayuda, null)
  assert.equal(o.sinCajita, false)
})

test('opcionesCajita: si la única cajita está en su tope, lo dice y no hay a cuál guardar', () => {
  const o = opcionesCajita(mov('a', '2026-12-12'), [turbo], new Set(['turbo']))
  assert.deepEqual(o.opciones, [{ id: 'turbo', texto: 'Cajita Turbo (en su tope)', deshabilitada: true }])
  assert.equal(o.inicial, '')
  assert.equal(o.ayuda, 'Cajita Turbo ya está en su tope de $25,000.00 MXN: no recibe más dinero.')
  assert.equal(o.sinCajita, true)
})

test('opcionesCajita: para una salida no hay restricción', () => {
  const o = opcionesCajita(mov('a', '2026-12-12', { direccion: 'salida' }), [turbo, viaje], new Set(['turbo']), 'turbo')
  assert.deepEqual(o.opciones, [
    { id: 'turbo', texto: 'Cajita Turbo', deshabilitada: false },
    { id: 'viaje', texto: 'Viaje', deshabilitada: false },
  ])
  assert.equal(o.inicial, 'turbo')
  assert.equal(o.ayuda, null)
  assert.equal(o.sinCajita, false)
})

test('opcionesCajita: la cajita ya contestada sigue disponible para corregir el monto', () => {
  // El depósito ya contestado a la Turbo pudo ser el que la llevó al tope.
  const o = opcionesCajita(mov('a', '2026-12-12', { cajita: 'turbo', monto: units('500') }), [turbo, viaje], new Set(['turbo']))
  assert.equal(o.opciones[0].deshabilitada, false)
  assert.equal(o.opciones[0].texto, 'Cajita Turbo')
  assert.equal(o.inicial, 'turbo')
})

test('opcionesCajita: sin topes, igual que antes (la contestada, luego la última usada, luego la primera)', () => {
  assert.equal(opcionesCajita(mov('a', '2026-12-12'), [turbo, viaje], new Set()).inicial, 'turbo')
  assert.equal(opcionesCajita(mov('a', '2026-12-12'), [turbo, viaje], new Set(), 'viaje').inicial, 'viaje')
  assert.equal(opcionesCajita(mov('a', '2026-12-12', { cajita: 'viaje' }), [turbo, viaje], new Set(), 'turbo').inicial, 'viaje')
  assert.equal(opcionesCajita(mov('a', '2026-12-12'), [turbo, viaje], new Set(), 'borrada').inicial, 'turbo')
  assert.equal(opcionesCajita(mov('a', '2026-12-12'), [], new Set()).inicial, '')
})
