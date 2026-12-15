import assert from 'node:assert/strict'
import test from 'node:test'
import { comprobantes, foreignDefaults, foreignDetails, foreignError, foreignNote } from '../src/extranjero.ts'

const input = (o = {}) => ({
  proveedor: '  DigitalOcean ',
  concepto: ' Servidor de noviembre ',
  fecha: '2026-11-03',
  total: '412.50',
  currency: 'MXN',
  platform: 'Otra',
  category: 'Servicio',
  ...o,
})

test('foreignDetails arma la fila del gasto extranjero', () => {
  assert.deepEqual(foreignDetails(input({ linea: 'Infraestructura Cloud' })), {
    uuid: '',
    issued: '2026-11-03',
    total: '412.50',
    currency: 'MXN',
    cfdiType: 'I',
    issuer: { name: 'DigitalOcean', rfc: '' },
    receiver: { name: '', rfc: '' },
    lines: [{ description: 'Servidor de noviembre', code: '', quantity: '1' }],
    paymentMethod: 'PUE',
    vat: '0',
    vatWithheld: '0',
    isr: '0',
    platform: 'Otra',
    category: 'Servicio',
    general: false,
    attachments: [],
    noAcreditable: true,
    extranjero: true,
    paidOn: '2026-11-03',
    linea: 'Infraestructura Cloud',
  })
})

test('foreignDetails guarda el tipo de cambio solo en otra moneda y omite la línea vacía', () => {
  const mxn = foreignDetails(input({ exchangeRate: '17.5', linea: '' }))
  assert.equal('exchangeRate' in mxn, false)
  assert.equal('linea' in mxn, false)
  const usd = foreignDetails(input({ currency: 'USD', total: '24', exchangeRate: '17.5' }))
  assert.equal(usd.exchangeRate, '17.5')
  assert.equal(usd.currency, 'USD')
  assert.equal('linea' in usd, false)
})

test('foreignError acepta un gasto válido en MXN o con tipo de cambio', () => {
  assert.equal(foreignError(input()), null)
  assert.equal(foreignError(input({ currency: 'USD', exchangeRate: '17.25' })), null)
})

test('foreignError pide el tipo de cambio en otra moneda', () => {
  const msg = 'Escribe el tipo de cambio que te aplicó tu banco.'
  assert.equal(foreignError(input({ currency: 'USD' })), msg)
  assert.equal(foreignError(input({ currency: 'USD', exchangeRate: '' })), msg)
  assert.equal(foreignError(input({ currency: 'USD', exchangeRate: '0' })), msg)
  assert.equal(foreignError(input({ currency: 'USD', exchangeRate: '17,5' })), msg)
})

test('foreignError rechaza proveedor, concepto, fecha, total y moneda inválidos', () => {
  for (const bad of [
    { proveedor: '   ' },
    { proveedor: 'x'.repeat(121) },
    { concepto: ' ' },
    { fecha: '2026-02-30' },
    { fecha: '' },
    { total: '0' },
    { total: '0.00' },
    { total: '-5' },
    { total: '12,50' },
    { total: '1.1234567' },
    { total: '' },
    { currency: 'usd' },
    { currency: 'US' },
  ]) {
    const error = foreignError(input(bad))
    assert.equal(typeof error, 'string', JSON.stringify(bad))
    assert.ok(error.length > 0)
  }
  assert.equal(foreignError(input({ proveedor: 'x'.repeat(120) })), null)
})

const row = (direction, details, o = {}) => ({
  id: details.total + details.currency + direction,
  month: details.issued.slice(0, 7),
  issued: details.issued,
  direction,
  payment: 'cobrada',
  details,
  ...o,
})

test('foreignNote resume los gastos del extranjero de la tarjeta Compras', () => {
  const nacional = row('compra', { ...foreignDetails(input({ total: '580' })), extranjero: undefined })
  assert.equal(foreignNote([]), null)
  assert.equal(foreignNote([nacional]), null)
  assert.equal(
    foreignNote([nacional, row('compra', foreignDetails(input()))]),
    'Gastos del extranjero: $412.50 MXN (fuera de impuestos)',
  )
  assert.equal(
    foreignNote([
      row('compra', foreignDetails(input())),
      row('compra', foreignDetails(input({ currency: 'USD', total: '24', exchangeRate: '17.5' }))),
    ]),
    'Gastos del extranjero: $412.50 MXN, $24.00 USD (fuera de impuestos)',
  )
})

test('foreignNote no cuenta un gasto extranjero cancelado', () => {
  const cancelado = row('compra', { ...foreignDetails(input()), cancelada: { fecha: '2026-11-04' } })
  assert.equal(foreignNote([cancelado]), null)
})

test('comprobantes no cuenta los gastos del extranjero', () => {
  const nacional = row('compra', { ...foreignDetails(input({ total: '580' })), extranjero: undefined })
  const venta = row('venta', { ...foreignDetails(input({ total: '900' })), extranjero: true })
  assert.equal(comprobantes([]), 0)
  assert.equal(comprobantes([nacional, row('compra', foreignDetails(input()))]), 1)
  // The mark only counts on purchases (isForeign), like every other guard.
  assert.equal(comprobantes([venta]), 1)
})

test('foreignDefaults sugiere Otra y Servicio al marcar un gasto extranjero', () => {
  const cats = ['Producto', 'Servicio', 'Producto y servicio']
  assert.deepEqual(foreignDefaults(['Mercado Libre', 'Otra', 'Amazon'], cats), {
    platform: 'Otra',
    category: 'Servicio',
  })
  // Without "Otra", the last option; without "Servicio", the first one.
  assert.deepEqual(foreignDefaults(['Mercado Libre', 'Amazon'], ['Producto']), {
    platform: 'Amazon',
    category: 'Producto',
  })
})
