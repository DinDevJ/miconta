import assert from 'node:assert/strict'
import test from 'node:test'
import { annualMonths, annualSummary } from '../src/anual.ts'
import {
  gastosRows,
  ingresosRows,
  monthFolder,
  resumenRows,
  zipPlan,
} from '../src/exportar.ts'

let next = 0
const entry = (opts = {}) => {
  const {
    direction = 'venta',
    cfdiType = 'I',
    issued = '2026-05-10',
    payment = 'cobrada',
    total = '116.00',
    vat = '16.00',
    vatWithheld = '0',
    isr = '0',
    uuid = 'ABCDEF12-3456-7890-ABCD-EF1234567890',
    issuer = { name: 'Proveedor', rfc: 'PRO010101AAA' },
    receiver = { name: 'Cliente', rfc: 'CLI010101AAAA' },
    attachments = [],
    noAcreditable,
    cancelada,
    formaPago,
  } = opts
  return {
    id: 'e' + next++,
    issued,
    direction,
    payment,
    details: {
      uuid,
      issued,
      total,
      currency: 'MXN',
      cfdiType,
      issuer,
      receiver,
      lines: [],
      platform: '',
      category: '',
      general: false,
      attachments,
      vat,
      vatWithheld,
      isr,
      paymentMethod: 'PUE',
      ...(noAcreditable === undefined ? {} : { noAcreditable }),
      ...(cancelada === undefined ? {} : { cancelada }),
      ...(formaPago === undefined ? {} : { formaPago }),
    },
  }
}

const receipt = (opts = {}) => ({
  id: 'r' + next++,
  month: '2026-05',
  amount: '100',
  vat: '80',
  favor: '',
  isr: '20',
  captureLine: '',
  dueDate: '',
  paidOn: '',
  folio: '',
  fileId: 'f' + next++,
  filename: 'acuse.pdf',
  paid: false,
  ...opts,
})

test('monthFolder numera y nombra el mes', () => {
  assert.equal(monthFolder('2026-12'), '12_Diciembre')
  assert.equal(monthFolder('2026-05'), '05_Mayo')
})

test('ingresosRows: notas en negativo y solo ventas emitidas en el año', () => {
  const rows = ingresosRows(
    [
      entry({ total: '116.00', vat: '16.00' }),
      entry({ cfdiType: 'E', total: '58.00', vat: '8.00', uuid: 'NOTA' }),
      entry({ issued: '2025-12-31', uuid: 'VIEJA' }),
      entry({ direction: 'compra', uuid: 'COMPRA' }),
    ],
    '2026',
  )
  const head = rows[0]
  assert.equal(rows.length, 3)
  const col = (name) => head.indexOf(name)
  const [venta, nota] = rows.slice(1)
  assert.equal(venta[col('Subtotal')], 100)
  assert.equal(venta[col('Total')], 116)
  assert.equal(venta[col('Estatus')], 'Cobrada')
  assert.equal(venta[col('Tipo persona')], 'PF')
  assert.equal(nota[col('UUID')], 'NOTA')
  assert.equal(nota[col('Subtotal')], -50)
  assert.equal(nota[col('Total')], -58)
  assert.equal(nota[col('Total MXN')], -58)
  assert.ok(rows.every((r) => r[col('UUID')] !== 'VIEJA'))
})

test('ingresosRows deja vacío un impuesto pendiente', () => {
  const rows = ingresosRows([entry({ vat: '' , payment: 'abierta'})], '2026')
  const col = (name) => rows[0].indexOf(name)
  assert.equal(rows[1][col('IVA')], '')
  assert.equal(rows[1][col('Subtotal')], '')
  assert.equal(rows[1][col('Estatus')], 'Por cobrar')
})

test('gastosRows marca la compra no acreditable', () => {
  const rows = gastosRows(
    [
      entry({ direction: 'compra', noAcreditable: true }),
      entry({ direction: 'compra', cfdiType: 'E', total: '11.60', vat: '1.60' }),
      entry({ direction: 'venta' }),
    ],
    '2026',
  )
  const col = (name) => rows[0].indexOf(name)
  assert.equal(rows.length, 3)
  assert.equal(rows[1][col('Acreditable')], 'No')
  assert.equal(rows[1][col('RFC emisor')], 'PRO010101AAA')
  assert.equal(rows[2][col('Acreditable')], 'Sí')
  assert.equal(rows[2][col('Total')], -11.6)
  assert.equal(rows[2][col('IVA acreditable')], -1.6)
})

test('gastosRows: la compra no acreditable conserva su IVA y acredita 0', () => {
  const rows = gastosRows(
    [
      entry({ direction: 'compra', noAcreditable: true }),
      entry({ direction: 'compra', cfdiType: 'E', total: '11.60', vat: '1.60' }),
    ],
    '2026',
  )
  const col = (name) => rows[0].indexOf(name)
  assert.equal(col('IVA') + 1, col('IVA acreditable'))
  assert.equal(rows[1][col('IVA')], 16)
  assert.equal(rows[1][col('IVA acreditable')], 0)
  assert.equal(rows[2][col('IVA')], -1.6)
  assert.equal(rows[2][col('IVA acreditable')], -1.6)
})

test('gastosRows: la compra cancelada lleva estatus Cancelada e importes en 0', () => {
  const rows = gastosRows(
    [
      entry({ direction: 'compra', total: '116.00', vat: '16.00', cancelada: { fecha: '2026-05-20' } }),
      entry({ direction: 'compra', total: '116.00', vat: '16.00' }),
    ],
    '2026',
  )
  const col = (name) => rows[0].indexOf(name)
  assert.equal(rows[1][col('Estatus')], 'Cancelada')
  assert.equal(rows[1][col('Total')], 0)
  assert.equal(rows[1][col('Total MXN')], 0)
  assert.equal(rows[1][col('Subtotal')], 0)
  assert.equal(rows[1][col('IVA')], 0)
  assert.equal(rows[1][col('IVA acreditable')], 0)
  assert.equal(rows[1][col('UUID')], 'ABCDEF12-3456-7890-ABCD-EF1234567890')
  assert.equal(rows[2][col('Estatus')], 'Pagada')
  assert.equal(rows[2][col('Total')], 116)
})

test('ingresosRows: la venta cancelada lleva estatus Cancelada e importes en 0', () => {
  const rows = ingresosRows(
    [entry({ total: '116.00', vat: '16.00', isr: '1.25', cancelada: { fecha: '2026-05-20' } })],
    '2026',
  )
  const col = (name) => rows[0].indexOf(name)
  assert.equal(rows[1][col('Estatus')], 'Cancelada')
  for (const name of ['Subtotal', 'IVA', 'ISR retenido', 'Total', 'Total MXN'])
    assert.equal(rows[1][col(name)], 0, name)
})

test('gastosRows muestra la forma de pago después de la categoría', () => {
  const rows = gastosRows(
    [entry({ direction: 'compra', formaPago: '01' }), entry({ direction: 'compra' })],
    '2026',
  )
  const col = (name) => rows[0].indexOf(name)
  assert.equal(col('Forma de pago'), col('Categoría') + 1)
  assert.equal(rows[1][col('Forma de pago')], '01')
  assert.equal(rows[2][col('Forma de pago')], '')
})

test('zipPlan: una venta de mayo con XML y PDF', () => {
  const plan = zipPlan(
    [
      entry({
        attachments: [
          { id: 'x1', name: 'a.xml', type: 'XML' },
          { id: 'p1', name: 'a.pdf', type: 'PDF' },
        ],
      }),
    ],
    [],
    '2026',
  )
  assert.deepEqual(plan, [
    {
      path: '05_Mayo/01_Emitidas_XML_PDF/2026-05-10_CLI010101AAAA_ABCDEF12.xml',
      fileId: 'x1',
    },
    {
      path: '05_Mayo/01_Emitidas_XML_PDF/2026-05-10_CLI010101AAAA_ABCDEF12.pdf',
      fileId: 'p1',
    },
  ])
})

test('zipPlan: compras en Recibidas con el RFC del emisor', () => {
  const plan = zipPlan(
    [
      entry({
        direction: 'compra',
        issued: '2026-07-01',
        attachments: [{ id: 'x1', name: 'a.xml', type: 'XML' }],
      }),
      entry({
        issued: '2025-07-01',
        attachments: [{ id: 'x2', name: 'b.xml', type: 'XML' }],
      }),
    ],
    [],
    '2026',
  )
  assert.deepEqual(plan, [
    {
      path: '07_Julio/02_Recibidas_XML_PDF/2026-07-01_PRO010101AAA_ABCDEF12.xml',
      fileId: 'x1',
    },
  ])
})

test('zipPlan: acuse pagado con folio y su pagos.txt', () => {
  const plan = zipPlan(
    [],
    [
      receipt({
        fileId: 'a1',
        filename: 'acuse-mayo.pdf',
        paid: true,
        paidOn: '2026-06-15',
        folio: 'FOLIO123',
      }),
      receipt({ month: '2025-05', fileId: 'a0' }),
    ],
    '2026',
  )
  assert.deepEqual(plan[0], {
    path: '05_Mayo/03_Acuses_y_Pagos_SAT/acuse-mayo.pdf',
    fileId: 'a1',
  })
  const pagos = plan.find((i) => i.path === '05_Mayo/03_Acuses_y_Pagos_SAT/pagos.txt')
  assert.ok(pagos)
  assert.match(pagos.text, /acuse-mayo\.pdf/)
  assert.match(pagos.text, /Pagado: Sí/)
  assert.match(pagos.text, /2026-06-15/)
  assert.match(pagos.text, /FOLIO123/)
  assert.equal(plan.length, 2)
})

test('zipPlan: el segundo archivo con el mismo nombre termina en _2', () => {
  const att = (id) => [{ id, name: 'a.pdf', type: 'PDF' }]
  const plan = zipPlan(
    [entry({ attachments: att('p1') }), entry({ attachments: att('p2') })],
    [],
    '2026',
  )
  assert.equal(plan.length, 2)
  assert.notEqual(plan[0].path, plan[1].path)
  assert.match(plan[1].path, /_2\.pdf$/)
  assert.equal(plan[1].fileId, 'p2')
})

test('resumenRows: encabezado, 12 meses y Total, luego la simulación', () => {
  const entries = [entry({ total: '116.00', vat: '16.00' })]
  const months = annualMonths(entries, [], '2026', '', new Map())
  const summary = annualSummary(months, '2027-01')
  const rows = resumenRows(months, summary)
  assert.equal(rows[0][0], 'Mes')
  assert.equal(rows[1][0], 'Enero')
  assert.equal(rows[12][0], 'Diciembre')
  assert.equal(rows[13][0], 'Total')
  const col = rows[0].indexOf('Total ingresos')
  assert.equal(rows[5][col], 100)
  assert.equal(rows[13][col], 100)
  assert.deepEqual(rows[14], [])
  const labels = rows.slice(15).map((r) => r[0])
  for (const l of ['Ingresos', 'Tasa', 'ISR causado', 'ISR retenido', 'ISR pagado', 'Saldo'])
    assert.ok(labels.includes(l), l)
})

test('resumenRows: el Total de ISR pagado suma solo los meses pagados', () => {
  const entries = [
    entry({ issued: '2026-05-10', total: '116.00', vat: '16.00' }),
    entry({ issued: '2026-06-10', total: '116.00', vat: '16.00' }),
  ]
  const receipts = [
    receipt({ month: '2026-06', isr: '30', paid: false }),
    receipt({ month: '2026-05', isr: '20', paid: true, paidOn: '2026-06-15', folio: 'F1' }),
  ]
  const months = annualMonths(entries, receipts, '2026', '', new Map())
  const summary = annualSummary(months, '2027-01')
  const rows = resumenRows(months, summary)
  const col = rows[0].indexOf('ISR del acuse')
  // Los meses muestran el ISR declarado con su estatus.
  assert.equal(rows[5][col], 20)
  assert.equal(rows[6][col], 30)
  assert.equal(rows[6][1], 'Presentada sin pago')
  // El Total no suma el ISR declarado sin pago y cuadra con el simulador.
  assert.equal(rows[13][0], 'Total')
  assert.equal(rows[13][col], 20)
  assert.match(String(rows[13].at(-1)), /solo meses pagados/)
  assert.equal(summary.paid, 20_000000n)
  const pagado = rows.slice(15).find((r) => r[0] === 'ISR pagado')
  assert.equal(pagado[1], rows[13][col])
})

test('resumenRows: un saldo de cero dice sin saldo', () => {
  const months = annualMonths([], [], '2026', '', new Map())
  const rows = resumenRows(months, annualSummary(months, '2027-01'))
  const saldo = rows.find((r) => r[0] === 'Saldo')
  assert.deepEqual(saldo, ['Saldo', 0, 'sin saldo'])
})

// A foreign expense: a purchase without a Mexican CFDI, outside every tax figure.
const extranjero = (total, opts = {}) => {
  const e = entry({
    direction: 'compra',
    total,
    vat: '0',
    uuid: '',
    issuer: { name: 'DigitalOcean', rfc: '' },
    noAcreditable: true,
    ...opts,
  })
  return { ...e, id: 'ext' + next++, details: { ...e.details, paidOn: e.issued, extranjero: true } }
}

test('resumenRows da lo mismo con un gasto extranjero', () => {
  const rows = [
    entry({ total: '11600.00', vat: '1600.00' }),
    entry({ direction: 'compra', total: '580.00', vat: '80.00' }),
  ]
  const resumen = (entries) => {
    const months = annualMonths(entries, [], '2026', '', new Map())
    return resumenRows(months, annualSummary(months, '2027-01'))
  }
  assert.deepEqual(resumen([...rows, extranjero('999.00')]), resumen(rows))
})

test('gastosRows: el gasto extranjero lleva estatus Extranjero e importes fiscales en 0', () => {
  const rows = gastosRows(
    [
      extranjero('999.00'),
      extranjero('50.00', { cancelada: { fecha: '2026-05-20' } }),
      entry({ direction: 'compra', total: '116.00', vat: '16.00' }),
    ],
    '2026',
  )
  const col = (name) => rows[0].indexOf(name)
  assert.equal(rows.length, 4)
  assert.equal(rows[1][col('Estatus')], 'Extranjero')
  assert.equal(rows[1][col('Emisor')], 'DigitalOcean')
  assert.equal(rows[1][col('Mes que cuenta')], '')
  for (const name of ['Subtotal', 'IVA', 'IVA acreditable', 'Total', 'Total MXN'])
    assert.equal(rows[1][col(name)], 0, name)
  assert.equal(rows[2][col('Estatus')], 'Cancelada')
  assert.equal(rows[3][col('Estatus')], 'Pagada')
  assert.equal(rows[3][col('Total')], 116)
})

test('zipPlan: el gasto extranjero va en 04_Gastos_extranjero, no en Recibidas ni junto a los acuses', () => {
  const ext = extranjero('999.00', {
    issued: '2026-07-01',
    attachments: [{ id: 'p1', name: 'recibo.pdf', type: 'PDF' }],
  })
  const plan = zipPlan(
    [
      ext,
      entry({
        direction: 'compra',
        issued: '2026-07-02',
        attachments: [{ id: 'x1', name: 'a.xml', type: 'XML' }],
      }),
    ],
    [],
    '2026',
  )
  assert.deepEqual(plan, [
    {
      path: `07_Julio/04_Gastos_extranjero/2026-07-01_SIN_RFC_${ext.id.slice(0, 8)}.pdf`,
      fileId: 'p1',
    },
    {
      path: '07_Julio/02_Recibidas_XML_PDF/2026-07-02_PRO010101AAA_ABCDEF12.xml',
      fileId: 'x1',
    },
  ])
})
