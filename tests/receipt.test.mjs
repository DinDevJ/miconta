import assert from 'node:assert/strict'
import test from 'node:test'
import { receiptSuggestions } from '../src/parseReceipt.ts'

test('extrae el IVA propio y el total correspondientes al periodo declarado', () => {
  const r =
    receiptSuggestions(`Período de la declaración: Noviembre Ejercicio: 2026
  Concepto de pago 1: ISR Cantidad a pagar: 150
  Concepto de pago 2: Impuesto al Valor Agregado. Personas físicas Cantidad a pagar: 2,000
  Concepto de pago 3: IVA retenciones Cantidad a pagar: 50
  Línea de captura: 1234 ABCD 5678 EFGH 9012 Importe total a pagar: $2,200 Vigente hasta el 17 de diciembre de 2026`)
  assert.deepEqual(r, {
    vat: '2000',
    isr: '150',
    amount: '2200',
    month: '2026-11',
    captureLine: '1234ABCD5678EFGH9012',
    dueDate: '2026-12-17',
  })
})

test('distingue cero de un IVA sin identificar y omite cifras ambiguas', () => {
  assert.equal(
    receiptSuggestions('Concepto de pago 1: IVA Cantidad a pagar: 0').vat,
    '0',
  )
  assert.equal(
    receiptSuggestions('Retenciones de IVA a pagar: 100 Total a pagar: 300')
      .vat,
    undefined,
  )
  assert.equal(
    receiptSuggestions('IVA pagado: 25 IVA pagado: 100').vat,
    undefined,
  )
  assert.equal(
    receiptSuggestions('Concepto de pago: ISR Cantidad a pagar: 500').vat,
    undefined,
  )
})

test('sugiere el saldo a favor solo si no es ambiguo', () => {
  assert.equal(receiptSuggestions('IVA Saldo a favor $ 404.00').favor, '404.00')
  assert.equal(
    receiptSuggestions('Concepto de pago 1: IVA Cantidad a favor: 1,500').favor,
    '1500',
  )
  assert.equal(receiptSuggestions('Cantidad a favor: 1,500').favor, undefined)
  assert.equal(
    receiptSuggestions('Saldo a favor: 404.00 Saldo a favor: 10.00').favor,
    undefined,
  )
  assert.equal(receiptSuggestions('Cantidad a pagar: 0').favor, undefined)
})

test('toma el saldo a favor solo del IVA propio, no del ISR ni de retenciones', () => {
  const isrFavor = receiptSuggestions(`Período de la declaración: Noviembre Ejercicio: 2026
  Concepto de pago 1: ISR Cantidad a favor: 150
  Concepto de pago 2: Impuesto al Valor Agregado. Personas físicas Cantidad a pagar: 2,000
  Línea de captura: 1234 ABCD 5678 EFGH 9012 Importe total a pagar: $2,000`)
  assert.equal(isrFavor.favor, undefined)
  assert.equal(isrFavor.vat, '2000')
  const ambos = receiptSuggestions(`Concepto de pago 1: ISR Saldo a favor: 150
  Concepto de pago 2: Impuesto al Valor Agregado Cantidad a favor: 404.00
  Concepto de pago 3: IVA retenciones Cantidad a favor: 30`)
  assert.equal(ambos.favor, '404.00')
  assert.equal(
    receiptSuggestions('ISR Saldo a favor: 150 IVA Saldo a favor: 404').favor,
    '404',
  )
})

test('sugiere el ISR del bloque de ISR sin afectar el IVA', () => {
  const r = receiptSuggestions(`Concepto de pago 1: ISR Cantidad a pagar: 129
  Concepto de pago 2: Impuesto al Valor Agregado Cantidad a pagar: 561`)
  assert.equal(r.isr, '129')
  assert.equal(r.vat, '561')
})

test('omite el ISR ambiguo, ausente o de retenciones', () => {
  assert.equal(
    receiptSuggestions(`Concepto de pago 1: ISR Cantidad a pagar: 129
    Concepto de pago 2: Impuesto sobre la renta Cantidad a pagar: 130`).isr,
    undefined,
  )
  assert.equal(
    receiptSuggestions('Concepto de pago 1: IVA Cantidad a pagar: 561').isr,
    undefined,
  )
  assert.equal(
    receiptSuggestions('Concepto de pago 1: ISR retenciones Cantidad a pagar: 9')
      .isr,
    undefined,
  )
})
