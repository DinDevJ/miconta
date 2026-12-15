import assert from 'node:assert/strict'
import test from 'node:test'
import { foreignDetails, foreignError } from '../src/extranjero.ts'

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
