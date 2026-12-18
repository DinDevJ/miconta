import test from 'node:test'
import assert from 'node:assert/strict'
import { avisoDespuesDelSaldo, conSaldos, readFinanzas } from '../src/finanzas.ts'
import { pendientesCajita, cajitaYaIncluida } from '../src/cajitas.ts'
import { estimados } from '../src/rendimiento.ts'
import { deudaTarjeta } from '../src/deuda.ts'
import { units } from '../src/model.ts'

// Datos falsos y genéricos. Saldos capturados el 2026-03-10 a las 14:00 de
// México (20:00 UTC); un aviso de ese mismo día a las 21:00 de México
// (03:00 UTC del 11) es posterior a la captura; uno a las 12:00 (18:00 UTC), no.
const CAPTURADO = '2026-03-10T20:00:00.000Z'
const DESPUES = Date.parse('2026-03-11T03:00:00Z')
const ANTES = Date.parse('2026-03-10T18:00:00Z')
const HOY = '2026-03-10'
const saldo = (monto, o = {}) => ({ mes: '2026-03', fecha: '2026-03-10', monto, capturado: CAPTURADO, ...o })
const sinHora = (monto) => ({ mes: '2026-03', fecha: '2026-03-10', monto })

const finanzas = ({ conHora = true } = {}) => {
  const s = (m) => (conHora ? saldo(m) : sinHora(m))
  return {
    cuentas: [
      { id: 'nu', nombre: 'Cuenta Nu', institucion: 'Nu', tipo: 'cuenta', saldos: [s('5000.00')] },
      { id: 'caja', nombre: 'Cajita', institucion: 'Nu', tipo: 'apartado', madre: 'nu', saldos: [s('10000.00')] },
      { id: 'tnu', nombre: 'Tarjeta Nu', institucion: 'Nu', tipo: 'tarjeta', terminacion: '4321', saldos: [s('3000.00')] },
    ],
  }
}
const base = { banco: 'Nu', comercio: '', terminacion: '', categoria: '', origen: 'lector', texto: '', nota: '' }
const cajita = (id, instante, o = {}) => ({
  ...base,
  id,
  fecha: '2026-03-10',
  tipo: 'cajita',
  clase: 'cajita',
  direccion: 'salida',
  monto: null,
  ...(instante === undefined ? {} : { instante }),
  ...o,
})
const pago = (id, instante, monto = '1000') => ({
  ...base,
  id,
  fecha: '2026-03-10',
  tipo: 'traspaso',
  medio: 'cuenta',
  clase: 'pagoTarjeta',
  monto: units(monto),
  ...(instante === undefined ? {} : { instante }),
})
const compra = (id, instante, monto = '200') => ({
  ...base,
  id,
  fecha: '2026-03-10',
  tipo: 'gasto',
  medio: 'tarjeta',
  clase: 'compra',
  terminacion: '4321',
  monto: units(monto),
  ...(instante === undefined ? {} : { instante }),
})

test('avisoDespuesDelSaldo: con hora de captura e instante compara instantes', () => {
  const s = saldo('1.00')
  assert.equal(avisoDespuesDelSaldo({ fecha: '2026-03-10', instante: DESPUES }, s), true)
  assert.equal(avisoDespuesDelSaldo({ fecha: '2026-03-10', instante: ANTES }, s), false)
  // Justo en el instante de la captura no es posterior.
  assert.equal(avisoDespuesDelSaldo({ fecha: '2026-03-10', instante: Date.parse(CAPTURADO) }, s), false)
  // Un día después sigue contando, y uno antes no.
  assert.equal(avisoDespuesDelSaldo({ fecha: '2026-03-11', instante: Date.parse('2026-03-11T15:00:00Z') }, s), true)
  assert.equal(avisoDespuesDelSaldo({ fecha: '2026-03-09', instante: Date.parse('2026-03-09T15:00:00Z') }, s), false)
})

test('avisoDespuesDelSaldo: sin hora de captura o aviso sin instante, la regla de la fecha', () => {
  // Saldo sin `capturado`: el mismo día ya está en el saldo, aunque el aviso tenga hora.
  assert.equal(avisoDespuesDelSaldo({ fecha: '2026-03-10', instante: DESPUES }, sinHora('1.00')), false)
  assert.equal(avisoDespuesDelSaldo({ fecha: '2026-03-11', instante: DESPUES }, sinHora('1.00')), true)
  // Aviso sin instante: la fecha.
  assert.equal(avisoDespuesDelSaldo({ fecha: '2026-03-10' }, saldo('1.00')), false)
  assert.equal(avisoDespuesDelSaldo({ fecha: '2026-03-10', instante: null }, saldo('1.00')), false)
  assert.equal(avisoDespuesDelSaldo({ fecha: '2026-03-11' }, saldo('1.00')), true)
})

test('avisoDespuesDelSaldo: un saldo de un mes pasado recortado a su último día usa la fecha', () => {
  // Saldo de febrero capturado el 10 de marzo: su base es el 28 de febrero.
  const feb = { mes: '2026-02', fecha: '2026-03-10', monto: '1.00', capturado: CAPTURADO }
  assert.equal(avisoDespuesDelSaldo({ fecha: '2026-03-01', instante: Date.parse('2026-03-01T15:00:00Z') }, feb), true)
  assert.equal(avisoDespuesDelSaldo({ fecha: '2026-02-28', instante: Date.parse('2026-02-28T15:00:00Z') }, feb), false)
})

test('pendientesCajita: un aviso del mismo día posterior a la captura es pendiente; uno anterior no', () => {
  const movs = [cajita('tarde', DESPUES), cajita('temprano', ANTES), cajita('sinhora', undefined)]
  assert.deepEqual(pendientesCajita(movs, finanzas(), HOY).map((m) => m.id), ['tarde'])
  // Con saldos sin hora, ninguno del mismo día es pendiente (regla de la fecha).
  assert.deepEqual(pendientesCajita(movs, finanzas({ conHora: false }), HOY), [])
})

test('cajitaYaIncluida: un aviso posterior a la hora de captura no está incluido', () => {
  const caja = finanzas().cuentas[1]
  assert.equal(cajitaYaIncluida(cajita('a', DESPUES), caja, HOY), false)
  assert.equal(cajitaYaIncluida(cajita('a', ANTES), caja, HOY), true)
  assert.equal(cajitaYaIncluida(cajita('a', undefined), caja, HOY), true)
  assert.equal(cajitaYaIncluida(cajita('a', DESPUES), finanzas({ conHora: false }).cuentas[1], HOY), true)
})

test('estimados: un retiro de cajita y un pago del mismo día posteriores a la captura sí entran', () => {
  const movs = [
    cajita('tarde', DESPUES, { monto: units('500'), cajita: 'caja' }),
    cajita('temprano', ANTES, { monto: units('700'), cajita: 'caja' }),
    pago('pagotarde', DESPUES, '1000'),
    pago('pagotemprano', ANTES, '300'),
  ]
  const e = estimados(finanzas(), movs, HOY)
  assert.equal(e.get('caja').monto, units('9500'))
  assert.equal(e.get('caja').estado, 'estimado')
  // La madre recibe el retiro (+500) y paga la tarjeta (−1000).
  assert.equal(e.get('nu').monto, units('4500'))
  // Sin hora de captura, todo lo del mismo día ya estaba en el saldo.
  const viejo = estimados(finanzas({ conHora: false }), movs, HOY)
  assert.equal(viejo.get('caja').monto, units('10000'))
  assert.equal(viejo.get('caja').estado, 'capturado')
  assert.equal(viejo.get('nu').monto, units('5000'))
})

test('estimados: un pendiente de cajita posterior a la captura deja desactualizado', () => {
  const e = estimados(finanzas(), [cajita('tarde', DESPUES)], HOY)
  assert.equal(e.get('caja').estado, 'desactualizado')
  assert.equal(e.get('nu').estado, 'desactualizado')
  const antes = estimados(finanzas(), [cajita('temprano', ANTES)], HOY)
  assert.equal(antes.get('caja').estado, 'capturado')
})

test('deudaTarjeta: compras y pagos del mismo día posteriores a la captura cuentan', () => {
  const f = finanzas()
  const t = f.cuentas[2]
  const movs = [compra('ct', DESPUES, '200'), compra('cm', ANTES, '50'), pago('pt', DESPUES, '1000'), pago('pm', ANTES, '70')]
  const d = deudaTarjeta(t, f.cuentas, movs, HOY)
  assert.equal(d.monto, units('2200'))
  assert.equal(d.estado, 'estimado')
  const sin = finanzas({ conHora: false })
  const viejo = deudaTarjeta(sin.cuentas[2], sin.cuentas, movs, HOY)
  assert.equal(viejo.monto, units('3000'))
  assert.equal(viejo.estado, 'capturado')
})

test('conSaldos guarda la hora de captura solo si la fecha es hoy en México', () => {
  const f = { cuentas: [{ id: 'a', nombre: 'A', institucion: '', tipo: 'cuenta', saldos: [] }] }
  // 03:00 UTC del 11 son las 21:00 del 10 en México.
  const ahora = '2026-03-11T03:00:00.000Z'
  const hoy = conSaldos(f, '2026-03', '2026-03-10', { a: '100' }, '2026-03-10', ahora)
  assert.deepEqual(hoy.cuentas[0].saldos, [{ mes: '2026-03', fecha: '2026-03-10', monto: '100', capturado: ahora }])
  // Un saldo de ayer no lleva hora.
  const ayer = conSaldos(f, '2026-03', '2026-03-09', { a: '100' }, '2026-03-10', ahora)
  assert.deepEqual(ayer.cuentas[0].saldos, [{ mes: '2026-03', fecha: '2026-03-09', monto: '100' }])
  // La fecha UTC (11) no es la de México (10).
  const utc = conSaldos(f, '2026-03', '2026-03-11', { a: '100' }, '2026-03-11', ahora)
  assert.equal('capturado' in utc.cuentas[0].saldos[0], false)
  // Sin `ahora`, igual que antes.
  const sinAhora = conSaldos(f, '2026-03', '2026-03-10', { a: '100' }, '2026-03-10')
  assert.equal('capturado' in sinAhora.cuentas[0].saldos[0], false)
})

test('readFinanzas conserva una hora de captura válida y descarta las malas sin tronar', () => {
  const cuenta = (capturado) => ({
    cuentas: [
      { id: 'a', nombre: 'A', tipo: 'cuenta', saldos: [{ mes: '2026-03', fecha: '2026-03-10', monto: '1.00', capturado }] },
    ],
  })
  assert.equal(readFinanzas(cuenta(CAPTURADO)).cuentas[0].saldos[0].capturado, CAPTURADO)
  for (const malo of ['ayer', '2026-03-10', '2026-13-45T99:00:00Z', '2026-03-10T20:00:00', 123, null, {}]) {
    const s = readFinanzas(cuenta(malo)).cuentas[0].saldos[0]
    assert.deepEqual(s, { mes: '2026-03', fecha: '2026-03-10', monto: '1.00' }, String(malo))
  }
  // Una hora de otro día en México (el 11 a la 1:00, o el 10 a las 5:00Z que en
  // México aún es el 9) no es la de ese saldo: se descarta.
  for (const otroDia of ['2026-03-11T07:00:00.000Z', '2026-03-10T05:00:00.000Z']) {
    const s = readFinanzas(cuenta(otroDia)).cuentas[0].saldos[0]
    assert.deepEqual(s, { mes: '2026-03', fecha: '2026-03-10', monto: '1.00' }, otroDia)
  }
})
