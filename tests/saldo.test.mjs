import test from 'node:test'
import assert from 'node:assert/strict'
import { comparacionMotivo, esProvisional, RESICO_MISSING, saldoSummary } from '../src/saldo.ts'

const close = {
  missingRate: [],
  missingTaxes: [],
  pending: [],
  noAcreditable: [],
  assumed: [],
  foreignPPD: [],
}
const step = {
  month: '2026-11',
  carriedIn: 0n,
  provisional: false,
  close,
  payable: 3964_400000n,
  favorOut: 0n,
  computedFavorOut: 0n,
  declared: null,
  diff: false,
}
const isr = {
  base: 84_800_000000n,
  rate: 10000n,
  overLimit: false,
  computed: 848_000000n,
  withheld: 0n,
  payable: 848_000000n,
  missingRate: [],
  missingTaxes: [],
}
const receipt = {
  id: 'r1',
  fileId: 'f1',
  filename: 'acuse.pdf',
  month: '2026-11',
  amount: '4812',
  vat: '3964',
  favor: '',
  isr: '848',
  captureLine: '',
  dueDate: '2026-12-17',
  paid: true,
  paidOn: '2026-12-16',
  folio: '123',
}
const base = {
  month: '2026-11',
  step,
  isr,
  receipt: undefined,
  resico: true,
  noOpening: false,
  receipts: new Map(),
}

test('calculado sin acuse: total = IVA + ISR en pesos y mismas partes que SaldoCard', () => {
  const s = saldoSummary(base)
  assert.equal(s.vat, 3964_000000n)
  assert.equal(s.isr, 848_000000n)
  assert.equal(s.total, 4812_000000n)
  assert.equal(s.declared, false)
  assert.equal(s.paid, false)
  assert.equal(s.paidOn, '')
  assert.equal(s.empty, null)
  assert.deepEqual(s.parts, ['IVA $3,964.00 MXN', 'ISR $848.00 MXN'])
})

test('partes con saldo arrastrado, provisional, faltan datos y sin régimen', () => {
  const s = saldoSummary({
    ...base,
    resico: false,
    step: {
      ...step,
      carriedIn: 100_000000n,
      provisional: true,
      close: { ...close, missingRate: [{ id: 'x' }] },
    },
  })
  assert.deepEqual(s.parts, [
    'IVA $3,964.00 MXN',
    'ISR sin calcular',
    'saldo a favor de octubre $100.00 MXN',
    'provisional',
    'faltan datos',
  ])
  assert.equal(s.isr, null)
  assert.equal(s.total, 3964_000000n)
})

test('saldo a favor para el mes siguiente y pide el saldo inicial', () => {
  const s = saldoSummary({
    ...base,
    noOpening: true,
    step: { ...step, payable: 0n, computedFavorOut: 250_000000n },
  })
  assert.deepEqual(s.parts, [
    'IVA a favor para diciembre $250.00 MXN',
    'ISR $848.00 MXN',
    'Captura tu saldo a favor inicial',
  ])
})

test('con acuse pagado: declarado, pagado y fecha del acuse', () => {
  const s = saldoSummary({
    ...base,
    receipt,
    receipts: new Map([['2026-11', receipt]]),
  })
  assert.equal(s.declared, true)
  assert.equal(s.paid, true)
  assert.equal(s.paidOn, '2026-12-16')
  assert.equal(s.total, 4812_000000n)
  assert.equal(s.vat, 3964_000000n)
  assert.equal(s.isr, 848_000000n)
  assert.deepEqual(s.parts, ['IVA $3,964.00 MXN', 'ISR $848.00 MXN', 'declarado'])
})

test('acuse sin pagar no cuenta como pagado', () => {
  const s = saldoSummary({ ...base, receipt: { ...receipt, paid: false } })
  assert.equal(s.declared, true)
  assert.equal(s.paid, false)
  assert.equal(s.paidOn, '')
})

test('sin cierre ni acuse: el mismo motivo que SaldoCard', () => {
  const none = { ...base, step: null, isr: null }
  const sinSaldo = saldoSummary({ ...none, noOpening: true })
  assert.equal(sinSaldo.empty, 'Captura tu saldo a favor inicial')
  assert.equal(sinSaldo.total, null)
  assert.deepEqual(sinSaldo.parts, [])
  assert.equal(saldoSummary(none).empty, 'No hay datos para este mes.')
})

test('pagado sin fecha de pago no cuenta como pagado', () => {
  const s = saldoSummary({ ...base, receipt: { ...receipt, paidOn: '' } })
  assert.equal(s.paid, false)
  assert.equal(s.paidOn, '')
  assert.equal(s.paidIncomplete, true)
})

test('pagado con fecha pero sin folio no cuenta como pagado', () => {
  const s = saldoSummary({ ...base, receipt: { ...receipt, folio: '' } })
  assert.equal(s.paid, false)
  assert.equal(s.paidIncomplete, true)
})

test('pagado con fecha y folio cuenta como pagado', () => {
  const s = saldoSummary({ ...base, receipt })
  assert.equal(s.paid, true)
  assert.equal(s.paidOn, '2026-12-16')
  assert.equal(s.paidIncomplete, false)
})

test('comparacionMotivo: sin RESICO o sin ISR calculado y sin acuse no se compara', () => {
  assert.equal(RESICO_MISSING, 'Configura tu régimen RESICO (626) para calcular el ISR')
  assert.equal(comparacionMotivo(saldoSummary(base), true, null), null)
  // Otro régimen: el total solo tendría IVA.
  assert.equal(comparacionMotivo(saldoSummary({ ...base, resico: false }), false, null), RESICO_MISSING)
  // RESICO pero el ISR aún no está calculado.
  assert.equal(comparacionMotivo(saldoSummary({ ...base, isr: null }), true, null), RESICO_MISSING)
  // Con acuse, el total declarado sí se compara aunque no haya régimen.
  assert.equal(comparacionMotivo(saldoSummary({ ...base, resico: false, receipt }), false, null), null)
  // El motivo de Inicio y el total desconocido mandan.
  assert.equal(comparacionMotivo(saldoSummary(base), true, 'Cargando…'), 'Cargando…')
  assert.equal(
    comparacionMotivo(saldoSummary({ ...base, step: null, isr: null }), true, null),
    'No hay datos para este mes.',
  )
})

test('esProvisional: mes en curso o saldo a favor provisional, como en Inicio', () => {
  assert.equal(esProvisional(saldoSummary(base), false), false)
  assert.equal(esProvisional(saldoSummary(base), true), true)
  const prov = saldoSummary({ ...base, step: { ...step, provisional: true } })
  assert.ok(prov.parts.includes('provisional'))
  assert.equal(esProvisional(prov, false), true)
})
