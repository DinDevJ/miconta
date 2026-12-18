import assert from 'node:assert/strict'
import test from 'node:test'
import { fraseTendencia, tendencia, vasParaArriba } from '../src/tendencia.ts'

const M = 1000000n
const p = (mes, pesos) => ({ mes, libre: BigInt(Math.round(pesos * 100)) * 10000n })

test('tendencia: mínimos cuadrados exactos con puntos en línea', () => {
  const t = tendencia([p('2026-08', 100), p('2026-09', 200), p('2026-10', 300)], '2026-12')
  assert.deepEqual(t, { pendiente: 100n * M, intercepto: 100n * M })
})

test('tendencia: mínimos cuadrados con puntos que no están en línea', () => {
  // x = 0, 1, 2; y = 1, 3, 2 → pendiente 0.5, intercepto 1.5
  const t = tendencia([p('2026-08', 1), p('2026-09', 3), p('2026-10', 2)], '2026-11')
  assert.deepEqual(t, { pendiente: 500000n, intercepto: 1500000n })
})

test('tendencia: redondea a millonésimas, mitades lejos de cero', () => {
  // y = 0, 0, 0, 1 (millonésimas): pendiente 0.3 → 0, intercepto −0.2 → 0
  const t = tendencia(
    [
      { mes: '2026-05', libre: 0n },
      { mes: '2026-06', libre: 0n },
      { mes: '2026-07', libre: 0n },
      { mes: '2026-08', libre: 1n },
    ],
    '2026-12',
  )
  assert.deepEqual(t, { pendiente: 0n, intercepto: 0n })
  const u = tendencia(
    [
      { mes: '2026-05', libre: 0n },
      { mes: '2026-06', libre: 0n },
      { mes: '2026-07', libre: -3n },
    ],
    '2026-12',
  )
  // pendiente −1.5 → −2; intercepto 0.5 → 1
  assert.deepEqual(u, { pendiente: -2n, intercepto: 1n })
})

test('tendencia: con menos de 3 meses cerrados no hay tendencia', () => {
  assert.equal(tendencia([], '2026-12'), null)
  assert.equal(tendencia([p('2026-10', 100), p('2026-11', 200)], '2026-12'), null)
  // El mes en curso no cuenta como cerrado.
  assert.equal(tendencia([p('2026-10', 100), p('2026-11', 200), p('2026-12', 300)], '2026-12'), null)
})

test('tendencia: excluye el mes en curso (y cualquier mes posterior)', () => {
  const t = tendencia(
    [p('2026-09', 100), p('2026-10', 200), p('2026-11', 300), p('2026-12', -9000), p('2027-01', 5)],
    '2026-12',
  )
  assert.deepEqual(t, { pendiente: 100n * M, intercepto: 100n * M })
})

test('tendencia: x es el mes desde el primer punto cerrado, aunque falten meses', () => {
  // x = 0, 2, 4 → pendiente 50 al mes
  const t = tendencia([p('2026-06', 100), p('2026-08', 200), p('2026-10', 300)], '2026-12')
  assert.deepEqual(t, { pendiente: 50n * M, intercepto: 100n * M })
})

test('fraseTendencia: subiendo, bajando y estable con el umbral de $100', () => {
  assert.equal(fraseTendencia({ pendiente: 1234567890n, intercepto: 0n }), 'Tu flujo libre va subiendo ~$1,235 al mes')
  assert.equal(fraseTendencia({ pendiente: -2500n * M, intercepto: 0n }), 'Tu flujo libre va bajando ~$2,500 al mes')
  assert.equal(fraseTendencia({ pendiente: 100n * M, intercepto: 0n }), 'Tu flujo libre va subiendo ~$100 al mes')
  assert.equal(fraseTendencia({ pendiente: -100n * M, intercepto: 0n }), 'Tu flujo libre va bajando ~$100 al mes')
  assert.equal(fraseTendencia({ pendiente: 100n * M - 1n, intercepto: 0n }), 'Tu flujo libre va estable')
  assert.equal(fraseTendencia({ pendiente: -(100n * M - 1n), intercepto: 0n }), 'Tu flujo libre va estable')
  assert.equal(fraseTendencia({ pendiente: 0n, intercepto: 0n }), 'Tu flujo libre va estable')
})

let next = 0
const venta = (paidOn, total, opts = {}) => ({
  id: 'v' + next++,
  issued: paidOn,
  direction: opts.direction ?? 'venta',
  payment: 'cobrada',
  details: {
    uuid: '',
    issued: paidOn,
    total,
    currency: opts.currency ?? 'MXN',
    cfdiType: 'I',
    issuer: { name: '', rfc: '' },
    receiver: { name: '', rfc: '' },
    lines: [],
    platform: '',
    category: '',
    general: false,
    attachments: [],
    vat: '0',
    vatWithheld: '0',
    isr: '0',
    paymentMethod: 'PUE',
    paidOn,
  },
})

test('vasParaArriba: empieza en el primer mes con actividad y marca el mes en curso', () => {
  const rows = [
    venta('2026-07-10', '1000.00'),
    venta('2026-08-10', '2000.00'),
    venta('2026-09-10', '3000.00'),
    venta('2026-11-02', '4000.00'),
    venta('2026-12-05', '50.00'),
  ]
  const v = vasParaArriba(rows, [], '2026-12')
  assert.deepEqual(
    v.puntos.map((x) => [x.mes, x.libre, x.enCurso]),
    [
      ['2026-07', 1000n * M, false],
      ['2026-08', 2000n * M, false],
      ['2026-09', 3000n * M, false],
      // Un mes cerrado sin movimientos dentro de la serie vale 0.
      ['2026-10', 0n, false],
      ['2026-11', 4000n * M, false],
      ['2026-12', 50n * M, true],
    ],
  )
  // x = 0..4, y = 1000, 2000, 3000, 0, 4000 → pendiente 400, intercepto 1200
  assert.deepEqual(v.tendencia, { pendiente: 400n * M, intercepto: 1200n * M })
  // La línea solo en los meses cerrados; el mes en curso queda fuera.
  assert.deepEqual(
    v.puntos.map((x) => x.tendencia),
    [1200n * M, 1600n * M, 2000n * M, 2400n * M, 2800n * M, null],
  )
  assert.equal(v.frase, 'Tu flujo libre va subiendo ~$400 al mes')
  assert.equal(v.excluded, 0)
})

test('vasParaArriba: 12 meses que terminan en el mes en curso', () => {
  const rows = [venta('2025-12-10', '9.00'), venta('2026-01-10', '1.00'), venta('2026-12-01', '1.00')]
  const v = vasParaArriba(rows, [], '2026-12')
  assert.equal(v.puntos.length, 12)
  assert.equal(v.puntos[0].mes, '2026-01')
  assert.equal(v.puntos.at(-1).mes, '2026-12')
})

test('vasParaArriba: el mes en curso no entra en la línea ni en la frase', () => {
  const rows = [venta('2026-09-10', '100.00'), venta('2026-10-10', '100.00'), venta('2026-11-10', '100.00')]
  const v = vasParaArriba([...rows, venta('2026-12-10', '90000.00')], [], '2026-12')
  assert.deepEqual(v.tendencia, { pendiente: 0n, intercepto: 100n * M })
  assert.equal(v.frase, 'Tu flujo libre va estable')
})

test('vasParaArriba: sin actividad no hay serie; con menos de 3 meses cerrados no hay frase', () => {
  assert.deepEqual(vasParaArriba([], [], '2026-12'), { puntos: [], tendencia: null, frase: null, excluded: 0 })
  const v = vasParaArriba([venta('2026-11-10', '100.00'), venta('2026-12-10', '1.00')], [], '2026-12')
  assert.equal(v.puntos.length, 2)
  assert.equal(v.tendencia, null)
  assert.equal(v.frase, null)
  assert.deepEqual(
    v.puntos.map((x) => x.tendencia),
    [null, null],
  )
})

test('vasParaArriba: cuenta las facturas sin tipo de cambio de toda la serie', () => {
  const sinTc = (fecha) => venta(fecha, '10.00', { currency: 'USD' })
  const v = vasParaArriba(
    [sinTc('2026-03-01'), venta('2026-05-01', '1.00'), sinTc('2026-12-01'), sinTc('2025-01-01')],
    [],
    '2026-12',
  )
  // La de marzo es la primera actividad: la serie empieza ahí.
  assert.equal(v.puntos[0].mes, '2026-03')
  assert.equal(v.excluded, 2)
})

test('vasParaArriba: el SAT pagado resta en el mes de su pago', () => {
  const acuse = {
    id: 'r',
    fileId: '',
    month: '2026-10',
    paid: true,
    paidOn: '2026-11-17',
    folio: 'F1',
    amount: '300.00',
  }
  const v = vasParaArriba([venta('2026-11-10', '1000.00')], [acuse], '2026-12')
  assert.deepEqual(
    v.puntos.map((x) => [x.mes, x.libre]),
    [
      ['2026-11', 700n * M],
      ['2026-12', 0n],
    ],
  )
})

import { notaExcluidas } from '../src/tendencia.ts'

test('notaExcluidas: facturas sin tipo de cambio fuera de la gráfica', () => {
  assert.equal(notaExcluidas(0), null)
  assert.equal(notaExcluidas(1), '1 factura sin tipo de cambio fuera de la gráfica')
  assert.equal(notaExcluidas(3), '3 facturas sin tipo de cambio fuera de la gráfica')
})
