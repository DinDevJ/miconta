import assert from 'node:assert/strict'
import test from 'node:test'
import {
  cashWarning,
  documentLabel,
  exchangeRateValid,
  foreignTotals,
  formaPagoOf,
  invoiceXml,
  isCancelled,
  isForeign,
  missingTaxes,
  monthlyTaxes,
  netVAT,
  paymentMethodLabel,
  totals,
} from '../src/model.ts'

const entry = (direction, details) => ({
  id: direction + details.total,
  issued: '2026-11-01',
  direction,
  payment: 'na',
  details: { currency: 'MXN', cfdiType: 'I', attachments: [], ...details },
})

test('el IVA acumulado resta lo retenido por clientes y suma lo retenido a proveedores', () => {
  const [[currency, t]] = monthlyTaxes([
    entry('venta', { total: '1160', vat: '160', vatWithheld: '106.67', isr: '0' }),
    entry('compra', { total: '580', vat: '80', vatWithheld: '10', isr: '0' }),
    entry('compra', { total: '116', vat: '16', vatWithheld: '0', isr: '0', cfdiType: 'E' }),
  ])
  assert.equal(currency, 'MXN')
  assert.equal(t.salesVATWithheld, 106670000n)
  assert.equal(t.purchaseVAT, 64000000n)
  // 160 − 106.67 − 64 + 10
  assert.equal(netVAT(t), -670000n)
})

test('un IVA retenido sin capturar deja el comprobante pendiente', () => {
  const e = entry('venta', { total: '116', vat: '16', isr: '0' })
  assert.equal(missingTaxes(e), true)
  assert.equal(monthlyTaxes([e])[0][1].missingVAT, 1)
  assert.equal(missingTaxes(entry('venta', { total: '1', vat: '0', vatWithheld: '0', isr: '0' })), false)
})

test('exchangeRateValid acepta solo tipos de cambio positivos', () => {
  assert.equal(exchangeRateValid('17.250000'), true)
  assert.equal(exchangeRateValid('0'), false)
  assert.equal(exchangeRateValid('0.000'), false)
  assert.equal(exchangeRateValid(''), false)
  assert.equal(exchangeRateValid('17,25'), false)
})

test('totals y monthlyTaxes ignoran la venta cancelada', () => {
  const sale = { total: '1160', vat: '160', vatWithheld: '0', isr: '0' }
  const rows = [
    entry('venta', sale),
    { ...entry('venta', { ...sale, cancelada: { fecha: '2026-11-20' } }), id: 'cancelada' },
  ]
  assert.equal(isCancelled(rows[0]), false)
  assert.equal(isCancelled(rows[1]), true)
  assert.deepEqual(totals(rows), [totals([rows[0]])[0]])
  assert.match(totals(rows)[0], /^\$1,?160\.00 MXN$/)
  const [[, t]] = monthlyTaxes(rows)
  assert.equal(t.salesVAT, 160_000000n)
  assert.equal(t.count, 1)
})

test('cashWarning avisa compras en efectivo de más de $2,000 MXN', () => {
  const buy = (details) => entry('compra', { formaPago: '01', vat: '0', ...details })
  assert.equal(cashWarning(buy({ total: '2000.01' })), true)
  assert.equal(cashWarning(buy({ total: '2000' })), false)
  assert.equal(cashWarning(buy({ total: '5000', formaPago: '03' })), false)
  assert.equal(cashWarning(buy({ total: '5000', formaPago: undefined })), false)
  assert.equal(cashWarning(entry('venta', { formaPago: '01', total: '5000' })), false)
  assert.equal(cashWarning(buy({ total: '200', currency: 'USD', exchangeRate: '17' })), true)
  assert.equal(cashWarning(buy({ total: '100', currency: 'USD', exchangeRate: '17' })), false)
  assert.equal(cashWarning(buy({ total: '200', currency: 'USD' })), false)
  assert.equal(cashWarning(buy({ total: '200', currency: 'USD', exchangeRate: '0' })), false)
  assert.equal(cashWarning(buy({ total: '5000', cfdiType: 'E' })), false)
  assert.equal(cashWarning(buy({ total: '5000', cancelada: { fecha: '2026-11-20' } })), false)
})

test('invoiceXml elige el XML de la factura y no el de un complemento', () => {
  const pdf = { type: 'PDF', id: 'p', name: 'f.pdf' }
  const pago = { type: 'XML', id: 'c', name: 'complemento-abcd1234.xml' }
  const factura = { type: 'XML', id: 'x', name: 'factura.xml' }
  assert.equal(invoiceXml([pdf, pago, factura]), factura)
  assert.equal(invoiceXml([pdf, pago]), undefined)
  assert.equal(invoiceXml([]), undefined)
})

test('formaPagoOf copia solo una clave de dos dígitos', () => {
  assert.deepEqual(formaPagoOf({ formaPago: '01' }), { formaPago: '01' })
  assert.deepEqual(formaPagoOf({ formaPago: '' }), {})
  assert.deepEqual(formaPagoOf({ formaPago: '1' }), {})
  assert.deepEqual(formaPagoOf({}), {})
})

// A foreign expense: a purchase without a Mexican CFDI, outside every tax figure.
const extranjero = (total, opts = {}) => ({
  ...entry('compra', {
    total,
    vat: '0',
    vatWithheld: '0',
    isr: '0',
    noAcreditable: true,
    extranjero: true,
    paymentMethod: 'PUE',
    paidOn: '2026-11-01',
    ...opts,
  }),
  id: 'ext' + total + (opts.currency ?? ''),
  payment: 'cobrada',
})
const fiscalRows = () => [
  entry('venta', { total: '1160', vat: '160', vatWithheld: '0', isr: '0' }),
  entry('compra', { total: '580', vat: '80', vatWithheld: '0', isr: '0' }),
  entry('compra', { total: '200', vat: '0', vatWithheld: '0', isr: '0', currency: 'USD', exchangeRate: '17' }),
]

test('missingTaxes nunca pide impuestos de un gasto extranjero', () => {
  assert.equal(missingTaxes(extranjero('48')), false)
  // Aun si una fila vieja quedó con importes vacíos: no tiene CFDI que completar.
  assert.equal(missingTaxes(extranjero('49', { vat: '', vatWithheld: '', isr: '' })), false)
  assert.equal(missingTaxes(entry('compra', { total: '49', vat: '', vatWithheld: '0', isr: '0' })), true)
})

test('documentLabel y paymentMethodLabel no presentan un gasto extranjero como CFDI', () => {
  assert.equal(documentLabel(extranjero('48')), 'Gasto del extranjero')
  assert.equal(paymentMethodLabel(extranjero('48')), '')
  assert.equal(documentLabel(entry('compra', { total: '1' })), 'Factura')
  assert.equal(documentLabel(entry('compra', { total: '1', cfdiType: 'E' })), 'Nota de crédito')
  assert.equal(documentLabel(entry('venta', { total: '1', cfdiType: 'P' })), 'Complemento de pago')
  assert.equal(
    paymentMethodLabel(entry('compra', { total: '1', paymentMethod: 'PUE' })),
    'PUE · Pago en una sola exhibición',
  )
  assert.equal(
    paymentMethodLabel(entry('venta', { total: '1', paymentMethod: 'PPD' })),
    'PPD · Pago en parcialidades o diferido',
  )
  assert.equal(paymentMethodLabel(entry('venta', { total: '1' })), '')
})

test('isForeign solo marca compras con extranjero: true', () => {
  assert.equal(isForeign(extranjero('100')), true)
  assert.equal(isForeign(entry('venta', { total: '100', extranjero: true })), false)
  assert.equal(isForeign(entry('compra', { total: '100' })), false)
  assert.equal(isForeign(entry('compra', { total: '100', extranjero: 'true' })), false)
})

test('totals ignora los gastos extranjeros, también en USD sin tipo de cambio', () => {
  const rows = fiscalRows()
  assert.deepEqual(totals([...rows, extranjero('999')]), totals(rows))
  assert.deepEqual(totals([...rows, extranjero('50', { currency: 'USD' })]), totals(rows))
  assert.deepEqual(totals([extranjero('50', { currency: 'EUR' })]), [])
})

test('monthlyTaxes y netVAT ignoran los gastos extranjeros', () => {
  const rows = fiscalRows()
  const withForeign = monthlyTaxes([
    ...rows,
    extranjero('999'),
    extranjero('50', { currency: 'USD', vat: '', vatWithheld: '', isr: '' }),
  ])
  assert.deepEqual(withForeign, monthlyTaxes(rows))
  assert.deepEqual(
    withForeign.map(([c, t]) => [c, netVAT(t)]),
    monthlyTaxes(rows).map(([c, t]) => [c, netVAT(t)]),
  )
})

test('cashWarning no avisa un gasto extranjero pagado en efectivo', () => {
  assert.equal(cashWarning(extranjero('5000', { formaPago: '01' })), false)
})

test('foreignTotals suma solo los extranjeros no cancelados, por moneda', () => {
  assert.deepEqual(
    foreignTotals([
      extranjero('100'),
      extranjero('50', { cancelada: { fecha: '2026-11-20' } }),
      entry('compra', { total: '580', vat: '80', vatWithheld: '0', isr: '0' }),
    ]),
    ['$100.00 MXN'],
  )
  assert.deepEqual(
    foreignTotals([extranjero('20', { currency: 'USD' }), extranjero('100'), extranjero('5', { currency: 'USD', exchangeRate: '17' })]),
    ['$100.00 MXN', '$25.00 USD'],
  )
  assert.deepEqual(foreignTotals([]), [])
})
