import assert from 'node:assert/strict'
import test from 'node:test'
import { exchangeRateValid, missingTaxes, monthlyTaxes, netVAT } from '../src/model.ts'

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
