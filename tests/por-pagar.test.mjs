import test from 'node:test'
import assert from 'node:assert/strict'
import { pagoVencido, pagosAlDia, pagosParaElMes, porPagarPorMes, proximosPagos } from '../src/tarjetas.ts'

const M = 1000000n
// Montos en millonésimas desde un texto con centavos.
const mm = (s) => {
  const [e, d = ''] = s.split('.')
  return BigInt(e) * M + BigInt((d + '000000').slice(0, 6))
}
// Sin `fechaCorte`, el corte cae el mismo día que el límite (mismo mes).
const pago = (id, fechaLimite, monto, estado = 'estimado', dias = 10, sinDatos = false, fechaCorte = fechaLimite) => ({
  tarjeta: { id, nombre: 'Tarjeta ' + id, institucion: 'Banco X', tipo: 'tarjeta', saldos: [] },
  fechaLimite,
  fechaCorte,
  monto: monto === null ? null : mm(monto),
  dias,
  estado,
  sinDatos,
})

test('porPagarPorMes: el mes más próximo con pagos es la cifra principal', () => {
  const a = pago('a', '2027-01-10', '1000.00', 'capturado', 23)
  const b = pago('b', '2027-01-20', '2000.50', 'estimado', 33)
  const c = pago('c', '2027-02-08', '500.00', 'estimado', 52)
  const r = porPagarPorMes([c, b, a], '2026-12-18')
  assert.equal(r.mes, '2027-01')
  assert.equal(r.total, mm('3000.50'))
  assert.equal(r.aproximado, true)
  assert.equal(r.vencido, false)
  assert.equal(r.incompleto, false)
  assert.deepEqual(r.pagos.map((p) => p.tarjeta.id), ['a', 'b'])
  assert.deepEqual(r.despues.map((p) => p.tarjeta.id), ['c'])
})

test('porPagarPorMes: todo capturado en el mes no es aproximado', () => {
  const r = porPagarPorMes(
    [pago('a', '2027-01-12', '100', 'capturado'), pago('b', '2027-01-20', '50.5', 'capturado'), pago('c', '2027-02-09', '10')],
    '2026-12-18',
  )
  assert.equal(r.aproximado, false)
  assert.equal(r.total, mm('150.5'))
})

test('porPagarPorMes: el mes es el del corte, aunque la fecha límite caiga el mes siguiente', () => {
  // a: corte 2 ene, límite 12 ene; b: corte 14 ene, límite 3 feb; c: corte 3 feb, límite 23 feb.
  const a = pago('a', '2027-01-12', '100.00', 'capturado', 25, false, '2027-01-02')
  const b = pago('b', '2027-02-03', '40.00', 'estimado', 47, false, '2027-01-14')
  const c = pago('c', '2027-02-23', '10.00', 'estimado', 67, false, '2027-02-03')
  const r = porPagarPorMes([c, b, a], '2026-12-18')
  assert.equal(r.mes, '2027-01')
  assert.equal(r.total, mm('140.00'))
  assert.deepEqual(r.pagos.map((p) => p.tarjeta.id), ['a', 'b'])
  assert.deepEqual(r.despues.map((p) => p.tarjeta.id), ['c'])
  // Un límite más temprano no adelanta el mes: manda el corte.
  const d = pago('d', '2027-01-05', '7.00', 'estimado', 18, false, '2026-12-20')
  const e = pago('e', '2027-01-04', '9.00', 'estimado', 17, false, '2027-01-08')
  const r2 = porPagarPorMes([e, d], '2026-12-18')
  assert.equal(r2.mes, '2026-12')
  assert.deepEqual(r2.pagos.map((p) => p.tarjeta.id), ['d'])
  assert.deepEqual(r2.despues.map((p) => p.tarjeta.id), ['e'])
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
  const r = porPagarPorMes([pago('a', '2027-01-03', null), pago('b', '2027-02-09', '20')], '2026-12-18')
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

test('porPagarPorMes: una tarjeta sin datos va en su mes sin sumar y lo deja incompleto', () => {
  const sinDatos = pago('s', '2027-01-12', '0', 'estimado', 25, true)
  const r = porPagarPorMes([pago('a', '2027-01-10', '1000.00', 'capturado'), sinDatos], '2026-12-18')
  assert.equal(r.mes, '2027-01')
  assert.equal(r.total, mm('1000.00'))
  assert.equal(r.incompleto, true)
  // El monto capturado sigue siendo exacto: lo que falta es otra tarjeta.
  assert.equal(r.aproximado, false)
  assert.deepEqual(r.pagos.map((p) => p.tarjeta.id), ['a', 's'])
  // En un mes posterior va en `despues` y no deja incompleto el mes principal.
  const luego = porPagarPorMes([pago('a', '2027-01-10', '1000.00'), pago('s', '2027-02-12', '0', 'estimado', 56, true)], '2026-12-18')
  assert.equal(luego.incompleto, false)
  assert.deepEqual(luego.despues.map((p) => p.tarjeta.id), ['s'])
  // Solo tarjetas sin datos: no es «sin pagos pendientes».
  const solo = porPagarPorMes([sinDatos], '2026-12-18')
  assert.equal(solo.mes, '2027-01')
  assert.equal(solo.total, 0n)
  assert.equal(solo.incompleto, true)
  // Mientras cargan los avisos (monto null) tampoco cuenta.
  assert.equal(porPagarPorMes([{ ...sinDatos, monto: null }], '2026-12-18'), null)
})

// ---- Con `proximosPagos` real: una tarjeta ya pagada no se queda en 0.

const tarjeta = (id, institucion, corte, limite, o = {}) => ({
  id, nombre: 'Tarjeta ' + id, institucion, tipo: 'tarjeta', corte, limite, saldos: [], ...o,
})
const mov = (o) => ({
  id: o.id, fecha: o.fecha, banco: o.banco, tipo: 'gasto', monto: mm(o.monto),
  comercio: 'Comercio X', terminacion: '', categoria: 'Otros', origen: 'lector', texto: '', nota: '',
  medio: 'tarjeta', clase: 'compra', ...o, monto: mm(o.monto),
})
const HOY = '2026-12-18'
// Nu: corte 5, límite 20 (periodo por pagar: 6 nov – 5 dic, vence el 20 dic).
const nu = tarjeta('nu', 'Nu', 5, 20)
// BBVA: corte 28, límite 22 (periodo por pagar: 29 oct – 28 nov, vence el 22 dic).
const bb = tarjeta('bb', 'BBVA', 28, 22)
const movs = [
  // Nu: compra del periodo que vence el 20 de diciembre, ya pagada el 10.
  mov({ id: 'c1', banco: 'Nu', fecha: '2026-11-20', monto: '1000' }),
  mov({ id: 'p1', banco: 'Nu', fecha: '2026-12-10', monto: '1000', tipo: 'traspaso', clase: 'pagoTarjeta' }),
  // Nu: compra del periodo siguiente (vence el 20 de enero).
  mov({ id: 'c2', banco: 'Nu', fecha: '2026-12-12', monto: '500' }),
  // BBVA: nada en el periodo que vence el 22; una compra para el 22 de enero.
  mov({ id: 'c3', banco: 'BBVA', fecha: '2026-12-01', monto: '300' }),
]

test('proximosPagos se queda en el periodo ya pagado, con 0, hasta su fecha límite', () => {
  const r = proximosPagos([nu, bb], movs, HOY)
  assert.deepEqual(r.map((p) => [p.tarjeta.id, p.fechaCorte, p.fechaLimite, p.monto, p.sinDatos]), [
    ['nu', '2026-12-05', '2026-12-20', 0n, false],
    ['bb', '2026-11-28', '2026-12-22', 0n, false],
  ])
})

test('pagosParaElMes cambia un pago en 0 por el siguiente de esa tarjeta', () => {
  const r = pagosParaElMes(proximosPagos([nu, bb], movs, HOY), [nu, bb], movs, HOY)
  assert.deepEqual(r.map((p) => [p.tarjeta.id, p.fechaCorte, p.fechaLimite, p.monto, p.estado, p.dias]), [
    ['nu', '2027-01-05', '2027-01-20', mm('500'), 'estimado', 33],
    ['bb', '2026-12-28', '2027-01-22', mm('300'), 'estimado', 35],
  ])
  // El mes es el del corte: BBVA corta el 28 de diciembre y se paga en diciembre.
  const mes = porPagarPorMes(r, HOY)
  assert.equal(mes.mes, '2026-12')
  assert.equal(mes.total, mm('300'))
  assert.equal(mes.aproximado, true)
  assert.deepEqual(mes.despues.map((p) => p.tarjeta.id), ['nu'])
})

test('pagosParaElMes: con otra tarjeta que vence antes, el pago siguiente de la pagada sigue contando', () => {
  // Banco sin avisos de compras, con lo anotado de su estado de cuenta.
  const otra = tarjeta('bx', 'Banamex', 14, 3, {
    pagosCapturados: [{ corte: '2026-12', fecha: '2026-12-16', monto: '250' }],
  })
  const todas = [nu, bb, otra]
  const r = porPagarPorMes(pagosParaElMes(proximosPagos(todas, movs, HOY), todas, movs, HOY), HOY)
  // Cortes: bx 14 dic, bb 28 dic (diciembre); nu 5 ene (enero).
  assert.equal(r.mes, '2026-12')
  assert.deepEqual(r.pagos.map((p) => [p.tarjeta.id, p.fechaCorte, p.fechaLimite]), [
    ['bx', '2026-12-14', '2027-01-03'],
    ['bb', '2026-12-28', '2027-01-22'],
  ])
  assert.equal(r.total, mm('550'))
  assert.deepEqual(r.despues.map((p) => p.tarjeta.id), ['nu'])
  assert.equal(r.incompleto, false)
})

test('pagosParaElMes deja igual un pago con monto', () => {
  const r = pagosParaElMes(proximosPagos([nu], movs.slice(0, 1), HOY), [nu], movs.slice(0, 1), HOY)
  assert.deepEqual(r.map((p) => [p.fechaLimite, p.monto]), [['2026-12-20', mm('1000')]])
})

// ---- Vencidos: una tarjeta sin pagar después de su fecha límite.

// BBVA: corte 28, límite 15. Hoy (18 dic) ya venció el periodo 29 oct – 28 nov.
const bbVence = tarjeta('bb', 'BBVA', 28, 15)
const compraNov = mov({ id: 'v1', banco: 'BBVA', fecha: '2026-11-10', monto: '300' })
const pagoBbva = (fecha, monto) =>
  mov({ id: 'pv-' + fecha, banco: 'BBVA', fecha, monto, tipo: 'traspaso', medio: 'cuenta', clase: 'pagoTarjeta', comercio: '' })

test('pagoVencido: un periodo vencido sin pagar sigue en su mes y se marca vencido', () => {
  // proximosPagos ya saltó al periodo abierto (vence el 15 de enero), en 0.
  const prox = proximosPagos([bbVence], [compraNov], HOY)
  assert.deepEqual(prox.map((p) => [p.fechaLimite, p.monto]), [['2027-01-15', 0n]])
  const v = pagoVencido(bbVence, [bbVence], [compraNov], HOY)
  assert.deepEqual([v.fechaLimite, v.monto, v.dias, v.estado], ['2026-12-15', mm('300'), -3, 'estimado'])
  const alDia = pagosAlDia(prox, [bbVence], [compraNov], HOY)
  assert.deepEqual(alDia.map((p) => [p.fechaLimite, p.monto, p.dias]), [['2026-12-15', mm('300'), -3]])
  const r = porPagarPorMes(pagosParaElMes(prox, [bbVence], [compraNov], HOY), HOY)
  // Va en el mes de su corte (28 de noviembre), el más temprano.
  assert.equal(r.mes, '2026-11')
  assert.equal(r.vencido, true)
  assert.equal(r.total, mm('300'))
})

test('pagoVencido: con el pago visto (aunque llegue tarde), desaparece', () => {
  const conPago = [compraNov, pagoBbva('2026-12-17', '300')]
  assert.equal(pagoVencido(bbVence, [bbVence], conPago, HOY), null)
  const alDia = pagosAlDia(proximosPagos([bbVence], conPago, HOY), [bbVence], conPago, HOY)
  assert.deepEqual(alDia.map((p) => [p.fechaLimite, p.monto, p.dias]), [['2027-01-15', 0n, 28]])
  // Sin compras en los periodos siguientes no queda nada por pagar.
  assert.equal(porPagarPorMes(pagosParaElMes(proximosPagos([bbVence], conPago, HOY), [bbVence], conPago, HOY), HOY), null)
  // Un pago parcial deja vencido lo que falta.
  const parcial = [compraNov, pagoBbva('2026-12-17', '100')]
  assert.equal(pagoVencido(bbVence, [bbVence], parcial, HOY).monto, mm('200'))
})

test('pagoVencido: lo anotado del estado de cuenta vencido cuenta como capturado', () => {
  const t = { ...bbVence, pagosCapturados: [{ corte: '2026-11', fecha: '2026-11-30', monto: '450' }] }
  const v = pagoVencido(t, [t], [], HOY)
  assert.deepEqual([v.fechaLimite, v.monto, v.estado], ['2026-12-15', mm('450'), 'capturado'])
})

test('pagoVencido: nada antes del primer corte ni para un banco que no avisa de sus pagos', () => {
  const nueva = { ...bbVence, primerCorte: '2026-12' }
  assert.equal(pagoVencido(nueva, [nueva], [compraNov], HOY), null)
  // Sin aviso de pagos, cada tarjeta pagada a tiempo saldría vencida.
  const sinPagos = tarjeta('mp', 'Mercado Pago', 28, 15, {
    pagosCapturados: [{ corte: '2026-11', fecha: '2026-11-30', monto: '450' }],
  })
  assert.equal(pagoVencido(sinPagos, [sinPagos], [], HOY), null)
})

// ---- Tarjetas de bancos sin avisos de compras con tarjeta.

test('proximosPagos: sin avisos de compras ni nada anotado para el corte, el pago es sinDatos', () => {
  const mp = tarjeta('mp', 'Mercado Pago', 28, 15)
  const [p] = proximosPagos([mp], [], HOY)
  assert.deepEqual([p.fechaLimite, p.monto, p.sinDatos], ['2027-01-15', 0n, true])
  // pagosParaElMes no lo toma por pagado: se queda en su periodo.
  const [q] = pagosParaElMes([p], [mp], [], HOY)
  assert.deepEqual([q.fechaLimite, q.sinDatos], ['2027-01-15', true])
  const r = porPagarPorMes([q], HOY)
  assert.equal(r.mes, '2026-12') // corte 28 de diciembre
  assert.equal(r.incompleto, true)
  // Con lo anotado para su corte ya hay datos.
  const anotada = { ...mp, pagosCapturados: [{ corte: '2026-12', fecha: '2026-12-17', monto: '80' }] }
  const [a] = proximosPagos([anotada], [], HOY)
  assert.deepEqual([a.monto, a.sinDatos], [mm('80'), false])
})
