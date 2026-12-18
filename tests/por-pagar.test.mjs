import test from 'node:test'
import assert from 'node:assert/strict'
import { pagosParaElMes, porPagarPorMes, proximosPagos } from '../src/tarjetas.ts'

const M = 1000000n
// Montos en millonésimas desde un texto con centavos.
const mm = (s) => {
  const [e, d = ''] = s.split('.')
  return BigInt(e) * M + BigInt((d + '000000').slice(0, 6))
}
const pago = (id, fechaLimite, monto, estado = 'estimado', dias = 10) => ({
  tarjeta: { id, nombre: 'Tarjeta ' + id, institucion: 'Banco X', tipo: 'tarjeta', saldos: [] },
  fechaLimite,
  monto: monto === null ? null : mm(monto),
  dias,
  estado,
})

test('porPagarPorMes: el mes más próximo con pagos es la cifra principal', () => {
  const a = pago('a', '2027-01-10', '1000.00', 'capturado', 31)
  const b = pago('b', '2027-01-20', '2000.50', 'estimado', 38)
  const c = pago('c', '2027-02-08', '500.00', 'estimado', 48)
  const r = porPagarPorMes([c, b, a], '2026-12-18')
  assert.equal(r.mes, '2027-01')
  assert.equal(r.total, mm('3000.50'))
  assert.equal(r.aproximado, true)
  assert.equal(r.vencido, false)
  assert.deepEqual(r.pagos.map((p) => p.tarjeta.id), ['a', 'b'])
  assert.deepEqual(r.despues.map((p) => p.tarjeta.id), ['c'])
})

test('porPagarPorMes: todo capturado en el mes no es aproximado', () => {
  const r = porPagarPorMes(
    [pago('a', '2027-01-18', '100', 'capturado'), pago('b', '2027-01-20', '50.5', 'capturado'), pago('c', '2027-02-04', '10')],
    '2026-12-18',
  )
  assert.equal(r.aproximado, false)
  assert.equal(r.total, mm('150.5'))
})

test('porPagarPorMes: un pago en 0 no cuenta; todos en 0 da null', () => {
  const r = porPagarPorMes([pago('a', '2026-12-20', '0'), pago('b', '2027-01-08', '500')], '2026-12-18')
  assert.equal(r.mes, '2027-01')
  assert.equal(r.total, mm('500'))
  assert.deepEqual(r.pagos.map((p) => p.tarjeta.id), ['b'])
  assert.deepEqual(r.despues, [])
  assert.equal(porPagarPorMes([pago('a', '2026-12-20', '0'), pago('b', '2027-01-08', '0')], '2026-12-18'), null)
  assert.equal(porPagarPorMes([], '2026-12-18'), null)
})

test('porPagarPorMes: un pago sin monto (avisos sin cargar) se ignora', () => {
  const r = porPagarPorMes([pago('a', '2027-01-03', null), pago('b', '2027-02-04', '20')], '2026-12-18')
  assert.equal(r.mes, '2027-02')
  assert.equal(r.total, mm('20'))
  assert.equal(porPagarPorMes([pago('a', '2027-01-03', null)], '2026-12-18'), null)
})

test('porPagarPorMes: un pago vencido es el mes principal y lo marca', () => {
  const r = porPagarPorMes(
    [pago('a', '2027-01-10', '300', 'estimado', 23), pago('b', '2026-11-28', '120', 'capturado', -20)],
    '2026-12-18',
  )
  assert.equal(r.mes, '2026-11')
  assert.equal(r.vencido, true)
  assert.equal(r.aproximado, false)
  assert.equal(r.total, mm('120'))
  assert.deepEqual(r.despues.map((p) => p.tarjeta.id), ['a'])
})

test('porPagarPorMes: pagos en meses de años distintos', () => {
  const r = porPagarPorMes([pago('a', '2027-01-02', '40'), pago('b', '2026-12-28', '60')], '2026-12-20')
  assert.equal(r.mes, '2026-12')
  assert.equal(r.total, mm('60'))
  assert.deepEqual(r.despues.map((p) => p.fechaLimite), ['2027-01-02'])
})

// ---- Con `proximosPagos` real: una tarjeta ya pagada no se queda en 0.

const tarjeta = (id, institucion, corte, limite) => ({
  id, nombre: 'Tarjeta ' + id, institucion, tipo: 'tarjeta', corte, limite, saldos: [],
})
const mov = (o) => ({
  id: o.id, fecha: o.fecha, banco: o.banco, tipo: 'gasto', monto: mm(o.monto),
  comercio: 'Comercio X', terminacion: '', categoria: 'Otros', origen: 'lector', texto: '', nota: '',
  medio: 'tarjeta', clase: 'compra', ...o, monto: mm(o.monto),
})
const HOY = '2026-12-18'
const nu = tarjeta('nu', 'Nu', 5, 20)
const mp = tarjeta('mp', 'Mercado Pago', 28, 22)
const movs = [
  // Nu: compra del periodo que vence el 20 de diciembre, ya pagada el 10.
  mov({ id: 'c1', banco: 'Nu', fecha: '2026-11-20', monto: '1000' }),
  mov({ id: 'p1', banco: 'Nu', fecha: '2026-12-10', monto: '1000', tipo: 'traspaso', clase: 'pagoTarjeta' }),
  // Nu: compra del periodo siguiente (vence el 20 de enero).
  mov({ id: 'c2', banco: 'Nu', fecha: '2026-12-12', monto: '500' }),
  // Mercado Pago: nada en el periodo que vence el 22; una compra para el 22 de enero.
  mov({ id: 'c3', banco: 'Mercado Pago', fecha: '2026-12-01', monto: '300' }),
]

test('proximosPagos se queda en el periodo ya pagado, con 0, hasta su fecha límite', () => {
  const r = proximosPagos([nu, mp], movs, HOY)
  assert.deepEqual(r.map((p) => [p.tarjeta.id, p.fechaLimite, p.monto]), [
    ['nu', '2026-12-20', 0n],
    ['mp', '2026-12-22', 0n],
  ])
})

test('pagosParaElMes cambia un pago en 0 por el siguiente de esa tarjeta', () => {
  const r = pagosParaElMes(proximosPagos([nu, mp], movs, HOY), [nu, mp], movs, HOY)
  assert.deepEqual(r.map((p) => [p.tarjeta.id, p.fechaLimite, p.monto, p.estado, p.dias]), [
    ['nu', '2027-01-20', mm('500'), 'estimado', 33],
    ['mp', '2027-01-22', mm('300'), 'estimado', 35],
  ])
  const mes = porPagarPorMes(r, HOY)
  assert.equal(mes.mes, '2027-01')
  assert.equal(mes.total, mm('800'))
  assert.equal(mes.aproximado, true)
})

test('pagosParaElMes: con otra tarjeta que vence antes, el pago siguiente de la pagada sigue contando', () => {
  const bbva = tarjeta('bb', 'BBVA', 14, 3)
  const todas = [nu, mp, bbva]
  const conBbva = [...movs, mov({ id: 'c4', banco: 'BBVA', fecha: '2026-12-01', monto: '250' })]
  const r = porPagarPorMes(pagosParaElMes(proximosPagos(todas, conBbva, HOY), todas, conBbva, HOY), HOY)
  assert.equal(r.mes, '2027-01')
  assert.deepEqual(r.pagos.map((p) => [p.tarjeta.id, p.fechaLimite]), [
    ['bb', '2027-01-03'],
    ['nu', '2027-01-20'],
    ['mp', '2027-01-22'],
  ])
  assert.equal(r.total, mm('1050'))
})

test('pagosParaElMes deja igual un pago con monto', () => {
  const r = pagosParaElMes(proximosPagos([nu], movs.slice(0, 1), HOY), [nu], movs.slice(0, 1), HOY)
  assert.deepEqual(r.map((p) => [p.fechaLimite, p.monto]), [['2026-12-20', mm('1000')]])
})
