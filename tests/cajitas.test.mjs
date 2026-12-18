import test from 'node:test'
import assert from 'node:assert/strict'
import { cajitasNu, baseNu, pendientesCajita } from '../src/cajitas.ts'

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
  assert.equal(baseNu(f, HOY), '')
  const movs = [mov('a', '2026-11-02'), mov('b', '2026-12-09')]
  assert.deepEqual(fechas(pendientesCajita(movs, f, HOY)), ['2026-12-09', '2026-11-02'])
  // Lo mismo si la que no tiene saldo es la madre.
  assert.equal(baseNu(finanzas({ madre: [] }), HOY), '')
})

test('baseNu toma la fecha base más vieja entre cajitas y madres', () => {
  const f = finanzas({ madre: [saldo('2026-12-10')], cajita: [saldo('2026-12-05')] })
  assert.equal(baseNu(f, HOY), '2026-12-05')
  assert.deepEqual(fechas(pendientesCajita([mov('a', '2026-12-07')], f, HOY)), ['2026-12-07'])
  // Una captura atrasada de noviembre cuenta desde el último día de noviembre.
  const atrasada = finanzas({ cajita: [{ mes: '2026-11', fecha: '2026-12-15', monto: '10.00' }] })
  assert.equal(baseNu(atrasada, HOY), '2026-11-30')
  // Un saldo de un mes futuro no se usa antes de su mes.
  const futuro = finanzas({ cajita: [saldo('2026-12-10'), { mes: '2027-01', fecha: '2027-01-02', monto: '5.00' }] })
  assert.equal(baseNu(futuro, HOY), '2026-12-10')
})

test('una cajita de Nu sin madre cuenta solo su propio saldo', () => {
  const f = { cuentas: [{ id: 'c', nombre: 'Cajita', institucion: 'Nu', tipo: 'apartado', saldos: [saldo('2026-12-10')] }] }
  assert.deepEqual(cajitasNu(f).map((c) => c.id), ['c'])
  assert.equal(baseNu(f, HOY), '2026-12-10')
  assert.deepEqual(fechas(pendientesCajita([mov('a', '2026-12-10'), mov('b', '2026-12-11')], f, HOY)), ['2026-12-11'])
})

test('los pendientes van del más reciente al más viejo', () => {
  const f = finanzas({ cajita: [] })
  const movs = [mov('a', '2026-12-01'), mov('b', '2026-12-15'), mov('c', '2026-12-08', { direccion: 'salida' })]
  assert.deepEqual(fechas(pendientesCajita(movs, f, HOY)), ['2026-12-15', '2026-12-08', '2026-12-01'])
})
