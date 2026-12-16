import test from 'node:test'
import assert from 'node:assert/strict'
import { periodoTarjeta, aPagarEstimado, proximosPagos, bancoTarjeta } from '../src/tarjetas.ts'

const M = 1000000n
const tarjeta = (id, o = {}) => ({
  id, nombre: 'Tarjeta ' + id, institucion: 'Nu', tipo: 'tarjeta', saldos: [], ...o,
})
const mov = (o) => ({
  id: o.id ?? 'm' + Math.random(), fecha: '2026-12-01', banco: 'Nu', tipo: 'gasto', monto: 100n * M,
  comercio: 'X', terminacion: '', categoria: 'Otros', origen: 'lector', texto: '', nota: '', ...o,
})

test('periodoTarjeta: corte 13, límite 3', () => {
  const t = tarjeta('a', { corte: 13, limite: 3 })
  assert.deepEqual(periodoTarjeta(t, '2026-12-16'), { desde: '2026-11-14', hasta: '2026-12-13', fechaLimite: '2027-01-03' })
  assert.deepEqual(periodoTarjeta(t, '2026-12-10'), { desde: '2026-10-14', hasta: '2026-11-13', fechaLimite: '2026-12-03' })
  // El día del corte ese periodo ya está cerrado.
  assert.equal(periodoTarjeta(t, '2026-12-13').hasta, '2026-12-13')
})

test('periodoTarjeta: corte 31 en febrero no truena', () => {
  const t = tarjeta('a', { corte: 31, limite: 20 })
  assert.deepEqual(periodoTarjeta(t, '2027-03-05'), { desde: '2027-02-01', hasta: '2027-02-28', fechaLimite: '2027-03-20' })
  assert.equal(periodoTarjeta(t, '2028-03-05').hasta, '2028-02-29')
})

test('periodoTarjeta: el límite cae en el mes siguiente al corte, aunque sea antes o después', () => {
  assert.equal(periodoTarjeta(tarjeta('a', { corte: 5, limite: 25 }), '2026-12-16').fechaLimite, '2027-01-25')
  assert.equal(periodoTarjeta(tarjeta('a', { corte: 20, limite: 5 }), '2026-12-25').fechaLimite, '2027-01-05')
  assert.equal(periodoTarjeta(tarjeta('a', { corte: 15, limite: 31 }), '2026-01-20').fechaLimite, '2026-02-28')
  assert.equal(periodoTarjeta(tarjeta('a', { corte: 10, limite: 5 }), '2026-01-05').hasta, '2025-12-10')
})

test('aPagarEstimado suma gastos del periodo por banco y terminación', () => {
  const t = tarjeta('a', { corte: 13, limite: 3, terminacion: '1234' })
  const movs = [
    mov({ id: '1', fecha: '2026-11-14', terminacion: '1234' }),
    mov({ id: '2', fecha: '2026-12-13', terminacion: '1234', monto: 50n * M }),
    mov({ id: '3', fecha: '2026-11-13', terminacion: '1234' }), // fuera del periodo
    mov({ id: '4', fecha: '2026-12-01', terminacion: '9999' }), // otra tarjeta
    mov({ id: '5', fecha: '2026-12-01', banco: 'BBVA', terminacion: '1234' }), // otro banco
    mov({ id: '6', fecha: '2026-12-01' }), // sin terminación
    mov({ id: '7', fecha: '2026-12-01', tipo: 'traspaso', terminacion: '1234' }),
    mov({ id: '8', fecha: '2026-12-01', tipo: 'impuestos', terminacion: '1234' }),
    mov({ id: '9', fecha: '2026-12-01', tipo: 'revisar', terminacion: '1234' }),
    mov({ id: '10', fecha: '2026-12-01', tipo: 'ingreso', terminacion: '1234' }),
  ]
  const r = aPagarEstimado(t, movs, '2026-12-16', false)
  assert.equal(r.monto, 150n * M)
  assert.equal(r.avisos, 2)
  assert.equal(r.periodo.hasta, '2026-12-13')
  const unica = aPagarEstimado(t, movs, '2026-12-16', true)
  assert.equal(unica.monto, 250n * M)
  assert.equal(unica.avisos, 3)
})

test('aPagarEstimado pasa al periodo abierto cuando el límite ya venció', () => {
  const t = tarjeta('a', { corte: 13, limite: 3, terminacion: '1234' })
  const movs = [
    mov({ fecha: '2026-12-20', terminacion: '1234' }),
    mov({ fecha: '2026-12-01', terminacion: '1234' }),
  ]
  const r = aPagarEstimado(t, movs, '2027-01-10', false)
  assert.deepEqual(r.periodo, { desde: '2026-12-14', hasta: '2027-01-13', fechaLimite: '2027-02-03' })
  assert.equal(r.monto, 100n * M)
})

test('proximosPagos ordena por fecha límite y calcula los días', () => {
  const a = tarjeta('a', { corte: 13, limite: 3, terminacion: '1111' })
  const b = tarjeta('b', { corte: 5, limite: 25, institucion: 'BBVA', terminacion: '2222' })
  const c = tarjeta('c', { institucion: 'Nu', terminacion: '3333' }) // sin corte: no entra
  const cuenta = { id: 'x', nombre: 'X', institucion: 'Nu', tipo: 'cuenta', saldos: [] }
  const movs = [
    mov({ banco: 'BBVA', fecha: '2026-11-02', monto: 70n * M, terminacion: '2222' }),
    mov({ banco: 'BBVA', fecha: '2026-12-02', monto: 5n * M, terminacion: '2222' }), // estado siguiente: aún no vence
    mov({ fecha: '2026-12-02', terminacion: '1111' }),
  ]
  const p = proximosPagos([a, b, c, cuenta], movs, '2026-12-16')
  assert.deepEqual(p.map((x) => [x.tarjeta.id, x.fechaLimite, x.dias]), [
    ['b', '2026-12-25', 9],
    ['a', '2027-01-03', 18],
  ])
  assert.deepEqual(p.map((x) => x.monto), [70n * M, 100n * M])
})

test('aPagarEstimado toma el estado más antiguo cuyo límite no ha pasado', () => {
  const t = tarjeta('a', { corte: 5, limite: 25, terminacion: '1234' })
  const r = aPagarEstimado(t, [mov({ fecha: '2026-11-05', terminacion: '1234' })], '2026-12-16', false)
  assert.deepEqual(r.periodo, { desde: '2026-10-06', hasta: '2026-11-05', fechaLimite: '2026-12-25' })
  assert.equal(r.monto, 100n * M)
  // Ya pasó el 25: ese estado quedó atrás y se estima el siguiente.
  assert.equal(aPagarEstimado(t, [], '2026-12-26', false).periodo.hasta, '2026-12-05')
})

test('proximosPagos: una tarjeta única del banco recibe los avisos sin terminación', () => {
  const a = tarjeta('a', { corte: 13, limite: 3 })
  const b = tarjeta('b', { corte: 13, limite: 3, institucion: 'BBVA' })
  const movs = [mov({ fecha: '2026-12-02' }), mov({ banco: 'BBVA', fecha: '2026-12-02' })]
  assert.equal(proximosPagos([a, b], movs, '2026-12-16')[0].monto, 100n * M)
  const dos = tarjeta('c', { corte: 13, limite: 3, terminacion: '4444' })
  assert.equal(proximosPagos([a, dos], movs, '2026-12-16').find((x) => x.tarjeta.id === 'a').monto, 0n)
})

test('bancoTarjeta reconoce el banco por institución', () => {
  const b = (institucion) => bancoTarjeta(tarjeta('a', { institucion }))
  assert.equal(b('nu'), 'Nu')
  assert.equal(b('Nu México'), 'Nu')
  assert.equal(b('bbva'), 'BBVA')
  assert.equal(b('MERCADO PAGO'), 'Mercado Pago')
  assert.equal(b('Banamex'), 'Banamex')
  assert.equal(b('Santander'), null)
  assert.equal(b('Nuevo Banco'), null)
})
