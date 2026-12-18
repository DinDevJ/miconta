import test from 'node:test'
import assert from 'node:assert/strict'
import { porPagarPorMes } from '../src/tarjetas.ts'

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
