import assert from 'node:assert/strict'
import test from 'node:test'
import {
  aCentavos,
  conLibro,
  flujoAcumulado,
  flujoLibre,
  flujoSerie,
  flujoTono,
  porLinea,
  satPagado,
} from '../src/flujo.ts'

const M = 1000000n

let next = 0
const entry = (opts = {}) => {
  const {
    direction = 'venta',
    cfdiType = 'I',
    vat = '0',
    vatWithheld = '0',
    isr = '0',
    issued = '2026-06-10',
    payment = 'cobrada',
    paidOn,
    currency = 'MXN',
    exchangeRate,
    total = '0',
    cancelada,
    extranjero,
    linea,
    noAcreditable,
  } = opts
  const paymentMethod = 'paymentMethod' in opts ? opts.paymentMethod : 'PUE'
  return {
    id: 'e' + next++,
    issued,
    direction,
    payment,
    details: {
      uuid: '',
      issued,
      total,
      currency,
      cfdiType,
      issuer: { name: '', rfc: '' },
      receiver: { name: '', rfc: '' },
      lines: [],
      platform: '',
      category: '',
      general: false,
      attachments: [],
      vat,
      vatWithheld,
      isr,
      paymentMethod,
      ...(paidOn === undefined ? {} : { paidOn }),
      ...(exchangeRate === undefined ? {} : { exchangeRate }),
      ...(cancelada === undefined ? {} : { cancelada }),
      ...(extranjero === undefined ? {} : { extranjero }),
      ...(linea === undefined ? {} : { linea }),
      ...(noAcreditable === undefined ? {} : { noAcreditable }),
    },
  }
}

// A foreign expense as captured: PUE, taxes '0', paid on its issue date.
const foreign = (opts = {}) =>
  entry({
    direction: 'compra',
    extranjero: true,
    noAcreditable: true,
    paidOn: opts.issued ?? '2026-06-10',
    ...opts,
  })

const receipt = (opts = {}) => ({
  id: 'r',
  fileId: '',
  filename: '',
  month: '2026-05',
  amount: '',
  vat: '',
  favor: '',
  isr: '',
  captureLine: '',
  dueDate: '',
  paid: false,
  paidOn: '',
  folio: '',
  ...opts,
})

const zero = {
  cobrado: 0n,
  proveedores: 0n,
  extranjeros: 0n,
  sat: 0n,
  libre: 0n,
  excluded: 0,
}

test('flujoLibre cuenta las ventas en el mes en que se cobraron', () => {
  const pue = entry({ total: '1160', vat: '160', paidOn: '2026-06-10' })
  const abierta = entry({
    total: '500',
    paymentMethod: 'PPD',
    payment: 'abierta',
  })
  const ppd = entry({
    total: '232',
    paymentMethod: 'PPD',
    paidOn: '2026-07-03',
  })
  const rows = [pue, abierta, ppd]
  assert.equal(flujoLibre(rows, [], '2026-06').cobrado, 1160n * M)
  assert.equal(flujoLibre(rows, [], '2026-07').cobrado, 232n * M)
})

test('flujoLibre resta las notas de crédito de lo cobrado', () => {
  const rows = [
    entry({ total: '1160' }),
    entry({ total: '116', cfdiType: 'E' }),
  ]
  assert.equal(flujoLibre(rows, [], '2026-06').cobrado, 1044n * M)
})

test('flujoLibre separa proveedores nacionales y gastos extranjeros', () => {
  const rows = [
    entry({ direction: 'compra', total: '580', vat: '80' }),
    foreign({ total: '200', currency: 'USD', exchangeRate: '17.5' }),
  ]
  const f = flujoLibre(rows, [], '2026-06')
  assert.equal(f.proveedores, 580n * M)
  assert.equal(f.extranjeros, 3500n * M)
  assert.equal(f.excluded, 0)
})

test('flujoLibre resta las notas de crédito de proveedores', () => {
  const rows = [
    entry({ direction: 'compra', total: '580' }),
    entry({ direction: 'compra', total: '58', cfdiType: 'E' }),
  ]
  assert.equal(flujoLibre(rows, [], '2026-06').proveedores, 522n * M)
})

test('flujoLibre deja fuera y cuenta lo que no tiene tipo de cambio', () => {
  const rows = [
    foreign({ total: '200', currency: 'USD' }),
    entry({ total: '100', currency: 'USD' }),
    entry({ total: '1160' }),
  ]
  assert.deepEqual(flujoLibre(rows, [], '2026-06'), {
    ...zero,
    cobrado: 1160n * M,
    libre: 1160n * M,
    excluded: 2,
  })
  // Fuera del mes en que se pagaron, no se cuentan.
  assert.equal(flujoLibre(rows, [], '2026-07').excluded, 0)
})

test('flujoLibre ignora las canceladas, sin contarlas como excluidas', () => {
  const rows = [
    entry({ total: '1160', cancelada: { fecha: '2026-06-20' } }),
    entry({
      direction: 'compra',
      total: '300',
      currency: 'USD',
      cancelada: { fecha: '2026-06-20' },
    }),
    foreign({ total: '50', cancelada: { fecha: '2026-06-20' } }),
  ]
  assert.deepEqual(flujoLibre(rows, [], '2026-06'), zero)
})

test('flujoLibre usa el total aunque los impuestos estén pendientes', () => {
  const rows = [entry({ total: '1160', vat: '', isr: '' })]
  assert.equal(flujoLibre(rows, [], '2026-06').cobrado, 1160n * M)
})

test('flujoLibre suma los acuses pagados con fecha y folio en su mes de pago', () => {
  const pagado = receipt({
    paid: true,
    paidOn: '2026-06-17',
    folio: 'X',
    amount: '1000',
  })
  const sinFolio = receipt({ ...pagado, folio: '', amount: '400' })
  const complementaria = receipt({ ...pagado, folio: 'Y', amount: '250' })
  const julio = receipt({ ...pagado, paidOn: '2026-07-02', amount: '90' })
  const receipts = [pagado, sinFolio, complementaria, julio]
  assert.equal(flujoLibre([], receipts, '2026-06').sat, 1250n * M)
  assert.equal(flujoLibre([], receipts, '2026-07').sat, 90n * M)
})

test('satPagado pide paid, fecha de pago y folio', () => {
  const r = receipt({ paid: true, paidOn: '2026-06-17', folio: 'X' })
  assert.equal(satPagado(r), true)
  assert.equal(satPagado({ ...r, paid: false }), false)
  assert.equal(satPagado({ ...r, paidOn: '' }), false)
  assert.equal(satPagado({ ...r, folio: '' }), false)
})

test('flujoLibre: libre = cobrado − proveedores − extranjeros − SAT', () => {
  const rows = [
    entry({ total: '5000' }),
    entry({ direction: 'compra', total: '1200' }),
    foreign({ total: '300' }),
  ]
  const receipts = [
    receipt({ paid: true, paidOn: '2026-06-17', folio: 'X', amount: '700' }),
  ]
  assert.deepEqual(flujoLibre(rows, receipts, '2026-06'), {
    cobrado: 5000n * M,
    proveedores: 1200n * M,
    extranjeros: 300n * M,
    sat: 700n * M,
    libre: 2800n * M,
    excluded: 0,
  })
  // Puede ser negativo.
  assert.equal(
    flujoLibre([foreign({ total: '300' })], [], '2026-06').libre,
    -300n * M,
  )
})

test('flujoAcumulado suma de enero al mes pedido, sin el año anterior', () => {
  const rows = [
    entry({ total: '10000', issued: '2025-12-05', paidOn: '2025-12-05' }),
    entry({ total: '100', issued: '2026-01-05', paidOn: '2026-01-05' }),
    entry({ total: '200', issued: '2026-02-05', paidOn: '2026-02-05' }),
    foreign({ total: '30', issued: '2026-02-08' }),
    entry({ total: '400', issued: '2026-03-05', paidOn: '2026-03-05' }),
    entry({ total: '800', issued: '2026-04-05', paidOn: '2026-04-05' }),
    entry({
      total: '9',
      currency: 'USD',
      issued: '2026-03-06',
      paidOn: '2026-03-06',
    }),
  ]
  const receipts = [
    receipt({ paid: true, paidOn: '2026-01-17', folio: 'X', amount: '50' }),
    receipt({ paid: true, paidOn: '2025-12-17', folio: 'X', amount: '999' }),
  ]
  assert.deepEqual(flujoAcumulado(rows, receipts, '2026-03'), {
    cobrado: 700n * M,
    proveedores: 0n,
    extranjeros: 30n * M,
    sat: 50n * M,
    libre: 620n * M,
    excluded: 1,
  })
  const sum = ['2026-01', '2026-02', '2026-03']
    .map((m) => flujoLibre(rows, receipts, m).libre)
    .reduce((a, b) => a + b)
  assert.equal(flujoAcumulado(rows, receipts, '2026-03').libre, sum)
})

test('flujoSerie da un punto por mes pedido, en orden', () => {
  const rows = [
    entry({ total: '100', issued: '2026-05-05', paidOn: '2026-05-05' }),
    foreign({ total: '40', issued: '2026-06-08' }),
  ]
  assert.deepEqual(flujoSerie(rows, [], ['2026-04', '2026-05', '2026-06']), [
    { month: '2026-04', libre: 0n },
    { month: '2026-05', libre: 100n * M },
    { month: '2026-06', libre: -40n * M },
  ])
})

test('porLinea da ingresos y gastos sin IVA por línea, con «Sin línea»', () => {
  const rows = [
    entry({ total: '1160', vat: '160', linea: 'A' }),
    entry({ direction: 'compra', total: '580', vat: '80', linea: 'A' }),
    foreign({ total: '100', linea: 'B' }),
    entry({ total: '116', vat: '16' }),
  ]
  assert.deepEqual(porLinea(rows, '2026-06'), {
    lineas: [
      { linea: 'A', ingresos: 1000n * M, gastos: 500n * M, utilidad: 500n * M },
      { linea: 'Sin línea', ingresos: 100n * M, gastos: 0n, utilidad: 100n * M },
      { linea: 'B', ingresos: 0n, gastos: 100n * M, utilidad: -100n * M },
    ],
    excluded: 0,
    pending: 0,
  })
})

test('porLinea omite «Sin línea» si no tiene movimientos', () => {
  const rows = [entry({ total: '116', vat: '16', linea: 'A' })]
  assert.deepEqual(
    porLinea(rows, '2026-06').lineas.map((l) => l.linea),
    ['A'],
  )
})

test('porLinea deja fuera y cuenta los impuestos pendientes', () => {
  const rows = [
    entry({ total: '1160', vat: '160', linea: 'A' }),
    entry({ total: '580', vat: '', linea: 'A' }),
  ]
  const r = porLinea(rows, '2026-06')
  assert.equal(r.pending, 1)
  assert.equal(r.excluded, 0)
  assert.equal(r.lineas[0].ingresos, 1000n * M)
})

test('porLinea deja fuera y cuenta lo que no tiene tipo de cambio', () => {
  const rows = [
    entry({ total: '100', currency: 'USD', linea: 'A' }),
    foreign({ total: '20', currency: 'USD', linea: 'B' }),
    foreign({ total: '30', currency: 'USD', exchangeRate: '17.5', linea: 'B' }),
  ]
  assert.deepEqual(porLinea(rows, '2026-06'), {
    lineas: [{ linea: 'B', ingresos: 0n, gastos: 525n * M, utilidad: -525n * M }],
    excluded: 2,
    pending: 0,
  })
})

test('porLinea resta las notas de crédito en su línea', () => {
  const rows = [
    entry({ total: '1160', vat: '160', linea: 'A' }),
    entry({ total: '116', vat: '16', cfdiType: 'E', linea: 'A' }),
    entry({ direction: 'compra', total: '580', vat: '80', linea: 'A' }),
    entry({
      direction: 'compra',
      total: '58',
      vat: '8',
      cfdiType: 'E',
      linea: 'A',
    }),
  ]
  assert.deepEqual(porLinea(rows, '2026-06').lineas, [
    { linea: 'A', ingresos: 900n * M, gastos: 450n * M, utilidad: 450n * M },
  ])
})

test('porLinea sigue el criterio de caja y salta canceladas', () => {
  const rows = [
    entry({ total: '1160', vat: '160', linea: 'A' }),
    entry({
      total: '232',
      vat: '32',
      linea: 'A',
      paymentMethod: 'PPD',
      payment: 'abierta',
    }),
    entry({ total: '348', vat: '48', linea: 'A', paidOn: '2026-07-01' }),
    entry({
      total: '464',
      vat: '64',
      linea: 'A',
      cancelada: { fecha: '2026-06-20' },
    }),
  ]
  assert.deepEqual(porLinea(rows, '2026-06'), {
    lineas: [{ linea: 'A', ingresos: 1000n * M, gastos: 0n, utilidad: 1000n * M }],
    excluded: 0,
    pending: 0,
  })
})

test('porLinea agrupa por el texto guardado y ordena por utilidad y nombre', () => {
  // «Vieja» ya no está en Configuración: porLinea no la conoce y la agrupa igual.
  const rows = [
    entry({ total: '116', vat: '16', linea: 'Vieja' }),
    entry({ total: '116', vat: '16', linea: 'Vieja' }),
    entry({ total: '116', vat: '16', linea: 'Ésta' }),
    entry({ total: '116', vat: '16', linea: 'Zeta' }),
    entry({ total: '116', vat: '16', linea: 'Alfa' }),
  ]
  assert.deepEqual(
    porLinea(rows, '2026-06').lineas.map((l) => [l.linea, l.utilidad]),
    [
      ['Vieja', 200n * M],
      ['Alfa', 100n * M],
      ['Ésta', 100n * M],
      ['Zeta', 100n * M],
    ],
  )
})

test('conLibro toma las facturas del mes del libro y conserva las de otros meses', () => {
  const mayo = entry({ issued: '2026-05-20', total: '100' })
  const junioViejo = entry({ issued: '2026-06-03', total: '200', payment: 'abierta' })
  const borrada = entry({ issued: '2026-06-04', total: '300' })
  const junioEditado = { ...junioViejo, payment: 'cobrada' }
  const nueva = entry({ issued: '2026-06-25', total: '400' })
  const merged = conLibro(
    [mayo, junioViejo, borrada],
    '2026-06',
    [junioEditado, nueva],
  )
  assert.deepEqual(
    merged.map((e) => e.id),
    [mayo.id, junioEditado.id, nueva.id],
  )
  assert.equal(merged[1].payment, 'cobrada')
})

test('aCentavos redondea millonésimas al centavo, mitades lejos de cero', () => {
  assert.equal(aCentavos(19870707500n), 19870710000n)
  assert.equal(aCentavos(1004999n), 1000000n)
  assert.equal(aCentavos(1005000n), 1010000n)
  assert.equal(aCentavos(-1005000n), -1010000n)
  assert.equal(aCentavos(-1004999n), -1000000n)
  assert.equal(aCentavos(0n), 0n)
})

test('flujoTono: «Sin movimientos» si no hubo cobros, pagos, extranjeros ni SAT', () => {
  assert.equal(flujoTono(zero), 'sin')
  assert.equal(flujoTono({ ...zero, cobrado: 100n * M, libre: 100n * M }), 'positivo')
  // Con movimientos que se compensan, el cero sigue siendo positivo.
  assert.equal(flujoTono({ ...zero, cobrado: 100n * M, proveedores: 100n * M }), 'positivo')
  assert.equal(flujoTono({ ...zero, sat: 5n * M, libre: -5n * M }), 'negativo')
  // Menos de medio centavo negativo se muestra como $0.00: no es negativo.
  assert.equal(flujoTono({ ...zero, cobrado: 1n, proveedores: 2n, libre: -1n }), 'positivo')
  // Un mes cuyo único movimiento quedó fuera por no tener tipo de cambio sí
  // tuvo movimientos: no se dice «Sin movimientos» junto a la nota de excluidos.
  assert.equal(flujoTono({ ...zero, excluded: 1 }), 'positivo')
})

test('anticipo: una venta emitida en diciembre y cobrada en noviembre cuenta en noviembre', () => {
  const anticipo = entry({
    issued: '2026-12-02',
    total: '1160',
    vat: '160',
    paymentMethod: 'PPD',
    payment: 'cobrada',
    paidOn: '2026-11-28',
  })
  const rows = [anticipo]
  assert.equal(flujoLibre(rows, [], '2026-11').cobrado, 1160n * M)
  assert.equal(flujoLibre(rows, [], '2026-12').cobrado, 0n)
  assert.equal(flujoAcumulado(rows, [], '2026-11').cobrado, 1160n * M)
  const linea = porLinea(rows, '2026-11').lineas
  assert.deepEqual(linea.map((l) => [l.linea, l.ingresos]), [['Sin línea', 1000n * M]])
  // Con todo el historial cargado (useFlujo), el libro de noviembre no la quita.
  assert.equal(flujoLibre(conLibro(rows, '2026-11', []), [], '2026-11').cobrado, 1160n * M)
})
