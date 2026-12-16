import assert from 'node:assert/strict'
import test from 'node:test'
import {
  annualMonths,
  annualRate,
  annualSummary,
  balanceKind,
  limiteTexto,
  personKind,
} from '../src/anual.ts'

let next = 0
const entry = (opts = {}) => {
  const {
    direction = 'venta',
    cfdiType = 'I',
    vat = '0',
    vatWithheld = '0',
    issued = '2026-06-15',
    payment = 'cobrada',
    paidOn,
    currency = 'MXN',
    exchangeRate,
    total = '0',
    isr = '0',
    rfc = 'XAXX010101000',
    paymentMethod = 'PUE',
    cancelada,
  } = opts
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
      receiver: { name: '', rfc },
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
    },
  }
}

const receipt = (opts = {}) => ({
  month: '2026-06',
  vat: '0',
  favor: '',
  isr: '',
  amount: '',
  paid: false,
  paidOn: '',
  folio: '',
  ...opts,
})

const byMonth = (months, m) => months.find((x) => x.month === m)

// A month row for annualSummary with only the fields that matter set.
const row = (opts = {}) => ({
  month: '2026-06',
  status: 'Pagada',
  incomePF: 0n,
  incomePM: 0n,
  income: 0n,
  isrDeclared: null,
  isrPaid: 0n,
  withheld: 0n,
  vatDeclared: null,
  vatFavor: null,
  provisional: false,
  purchases: 0n,
  manyReceipts: false,
  missing: 0,
  ...opts,
})

test('annualRate usa el tope del año', () => {
  assert.deepEqual(annualRate(4_000_000_000000n, 2026), { rate: 25000n, overLimit: true })
  assert.deepEqual(annualRate(4_000_000_000000n, 2027), { rate: 25000n, overLimit: false })
  assert.equal(annualRate(5_000_000_010000n, 2027).overLimit, true)
})

test('annualRate aplica la tasa anual del art. 113-F al total', () => {
  assert.deepEqual(annualRate(300_000_000000n, 2026), { rate: 10000n, overLimit: false })
  assert.deepEqual(annualRate(300_000_000001n, 2026), { rate: 11000n, overLimit: false })
  assert.deepEqual(annualRate(600_000_000001n, 2026), { rate: 15000n, overLimit: false })
  assert.deepEqual(annualRate(1_000_000_000001n, 2026), { rate: 20000n, overLimit: false })
  assert.deepEqual(annualRate(2_500_000_000001n, 2026), { rate: 25000n, overLimit: false })
  assert.deepEqual(annualRate(3_500_000_000000n, 2026), { rate: 25000n, overLimit: false })
  assert.deepEqual(annualRate(3_500_000_000001n, 2026), { rate: 25000n, overLimit: true })
})

test('personKind distingue persona moral (12) de persona física (13)', () => {
  assert.equal(personKind('ABC010101AAA'), 'PM')
  assert.equal(personKind(' ABC010101AAA '), 'PM')
  assert.equal(personKind('XAXX010101000'), 'PF')
})

test('annualMonths separa ingresos PF y PM y suma el ISR retenido', () => {
  const pf = entry({ total: '11600', vat: '1600' })
  const pm = entry({ total: '11475', vat: '1600', isr: '125', rfc: 'ABC010101AAA' })
  const months = annualMonths([pf, pm], [], '2026', '', new Map())
  assert.equal(months.length, 12)
  assert.equal(months[0].month, '2026-01')
  assert.equal(months[11].month, '2026-12')
  const jun = byMonth(months, '2026-06')
  assert.equal(jun.incomePF, 10_000_000000n)
  assert.equal(jun.incomePM, 10_000_000000n)
  assert.equal(jun.income, 20_000_000000n)
  assert.equal(jun.withheld, 125_000000n)
  assert.equal(jun.missing, 0)
})

test('annualMonths cuenta la venta PPD en el mes de cobro', () => {
  const ppd = entry({
    total: '11600',
    vat: '1600',
    issued: '2025-12-20',
    paymentMethod: 'PPD',
    paidOn: '2026-01-10',
  })
  const months = annualMonths([ppd], [], '2026', '', new Map())
  assert.equal(byMonth(months, '2026-01').income, 10_000_000000n)
  assert.equal(byMonth(months, '2026-01').incomePF, 10_000_000000n)
})

test('annualMonths cuenta los faltantes y los deja fuera de los ingresos', () => {
  const sinISR = entry({ total: '11600', vat: '1600', isr: '' })
  const sinTC = entry({ total: '116', vat: '16', currency: 'USD' })
  const jun = byMonth(annualMonths([sinISR, sinTC], [], '2026', '', new Map()), '2026-06')
  assert.equal(jun.missing, 2)
  assert.equal(jun.income, 0n)
  assert.equal(jun.incomePF, 0n)
})

test('annualMonths suma las compras pagadas sin IVA y resta las notas de crédito', () => {
  const compra = entry({ direction: 'compra', total: '11600', vat: '1600' })
  const nota = entry({ direction: 'compra', cfdiType: 'E', total: '1160', vat: '160' })
  const usd = entry({ direction: 'compra', total: '116', vat: '16', currency: 'USD', exchangeRate: '17.5' })
  const sinTC = entry({ direction: 'compra', total: '116', vat: '16', currency: 'USD' })
  const pendiente = entry({ direction: 'compra', total: '116', vat: '' })
  const abierta = entry({ direction: 'compra', total: '116', vat: '16', payment: 'abierta' })
  const months = annualMonths(
    [compra, nota, usd, sinTC, pendiente, abierta],
    [],
    '2026',
    '',
    new Map(),
  )
  assert.equal(byMonth(months, '2026-06').purchases, 10_750_000000n)
  assert.equal(byMonth(months, '2026-06').income, 0n)
})

test('annualMonths marca Pagada solo con pago, fecha y folio', () => {
  const pagado = receipt({ paid: true, paidOn: '2026-07-15', folio: 'ABC', isr: '200' })
  let jun = byMonth(annualMonths([], [pagado], '2026', '', new Map()), '2026-06')
  assert.equal(jun.status, 'Pagada')
  assert.equal(jun.isrPaid, 200_000000n)
  assert.equal(jun.isrDeclared, 200_000000n)
  assert.equal(jun.manyReceipts, false)

  jun = byMonth(annualMonths([], [{ ...pagado, folio: '' }], '2026', '', new Map()), '2026-06')
  assert.equal(jun.status, 'Presentada sin pago')
  assert.equal(jun.isrPaid, 0n)
  assert.equal(jun.isrDeclared, 200_000000n)

  jun = byMonth(annualMonths([], [{ ...pagado, paidOn: '' }], '2026', '', new Map()), '2026-06')
  assert.equal(jun.status, 'Presentada sin pago')
  jun = byMonth(annualMonths([], [{ ...pagado, paid: false }], '2026', '', new Map()), '2026-06')
  assert.equal(jun.status, 'Presentada sin pago')

  const may = byMonth(annualMonths([], [pagado], '2026', '', new Map()), '2026-05')
  assert.equal(may.status, 'Pendiente')
  assert.equal(may.isrDeclared, null)
})

test('annualMonths toma el último acuse y marca los meses con más de uno', () => {
  const nuevo = receipt({ month: '2026-07', isr: '300' })
  const viejo = receipt({ month: '2026-07', isr: '200', paid: true, paidOn: '2026-08-10', folio: 'X' })
  const jul = byMonth(annualMonths([], [nuevo, viejo], '2026', '', new Map()), '2026-07')
  assert.equal(jul.status, 'Presentada sin pago')
  assert.equal(jul.isrPaid, 0n)
  assert.equal(jul.isrDeclared, 300_000000n)
  assert.equal(jul.manyReceipts, true)
})

test('annualMonths deriva el ISR declarado del total cuando falta', () => {
  const r = receipt({ vat: '561', amount: '690', paid: true, paidOn: '2026-07-15', folio: 'A' })
  const jun = byMonth(annualMonths([], [r], '2026', '', new Map()), '2026-06')
  assert.equal(jun.isrDeclared, 129_000000n)
  assert.equal(jun.isrPaid, 129_000000n)
})

test('annualMonths toma el IVA del acuse o, sin acuse, del cálculo provisional', () => {
  const carry = new Map([
    ['2026-05', { vat: 0n, favor: 40_000000n }],
    ['2026-06', { vat: 99_000000n, favor: 0n }],
  ])
  const months = annualMonths(
    [],
    [receipt({ vat: '561', favor: '' }), receipt({ month: '2026-04', vat: '0', favor: '75.5' })],
    '2026',
    '',
    carry,
  )
  const jun = byMonth(months, '2026-06')
  assert.equal(jun.vatDeclared, 561_000000n)
  assert.equal(jun.vatFavor, null)
  assert.equal(jun.provisional, false)
  const abr = byMonth(months, '2026-04')
  assert.equal(abr.vatDeclared, 0n)
  assert.equal(abr.vatFavor, 75_500000n)
  const may = byMonth(months, '2026-05')
  assert.equal(may.vatDeclared, 0n)
  assert.equal(may.vatFavor, 40_000000n)
  assert.equal(may.provisional, true)
  const ene = byMonth(months, '2026-01')
  assert.equal(ene.vatDeclared, null)
  assert.equal(ene.vatFavor, null)
  assert.equal(ene.provisional, true)
})

test('los meses antes del alta no entran en el total ni en la tasa', () => {
  const marzo = entry({ total: '400000', issued: '2026-03-10' })
  const junio = entry({ total: '100000', issued: '2026-06-10' })
  const months = annualMonths([marzo, junio], [], '2026', '2026-05-01', new Map())
  assert.equal(byMonth(months, '2026-03').status, 'Antes del alta')
  assert.equal(byMonth(months, '2026-04').status, 'Antes del alta')
  assert.equal(byMonth(months, '2026-05').status, 'Pendiente')
  assert.equal(byMonth(months, '2026-03').income, 400_000_000000n)
  const s = annualSummary(months, '2026-12')
  assert.equal(s.income, 100_000_000000n)
  assert.equal(s.rate, 10000n)
  assert.equal(s.preAltaIncome, true)
  assert.equal(s.totals.income, 100_000_000000n)
  assert.equal(s.totals.month, 'Total')
  assert.deepEqual(
    s.pending,
    ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'],
  )
})

test('sin fecha de alta ningún mes queda antes del alta', () => {
  const months = annualMonths([], [], '2026', '', new Map())
  assert.ok(months.every((m) => m.status !== 'Antes del alta'))
  assert.equal(annualSummary(months, '2027-01').preAltaIncome, false)
})

test('annualSummary calcula el ISR causado y el saldo', () => {
  const months = [
    row({ month: '2026-06', income: 150_000_000000n, withheld: 400_000000n, isrPaid: 700_000000n }),
    row({ month: '2026-07', income: 100_000_000000n, withheld: 600_000000n, isrPaid: 500_000000n }),
  ]
  const s = annualSummary(months, '2026-12')
  assert.equal(s.caused, 2_500_000000n)
  assert.equal(s.withheld, 1_000_000000n)
  assert.equal(s.paid, 1_200_000000n)
  assert.equal(s.balance, 300_000000n)
  assert.equal(s.overLimit, false)

  const favor = annualSummary(
    [row({ income: 250_000_000000n, withheld: 1_000_000000n, isrPaid: 4_000_000000n })],
    '2026-12',
  )
  assert.equal(favor.balance, -2_500_000000n)
})

test('annualSummary redondea a pesos el causado y el retenido', () => {
  // 123,456.78 × 1% = 1,234.5678 → 1,235; retenido 10.50 → 10
  const s = annualSummary(
    [row({ income: 123_456_780000n, withheld: 10_500000n })],
    '2026-12',
  )
  assert.equal(s.caused, 1_235_000000n)
  assert.equal(s.balance, 1_225_000000n)
})

test('annualSummary suma la fila Total sin los meses antes del alta', () => {
  const s = annualSummary(
    [
      row({ month: '2026-04', status: 'Antes del alta', income: 5n, purchases: 7n, missing: 5, vatDeclared: 1n, vatFavor: 100n }),
      row({ month: '2026-05', incomePF: 2n, incomePM: 3n, income: 5n, isrDeclared: 4n, isrPaid: 4n, purchases: 1n, missing: 1, vatFavor: 9n }),
      row({ month: '2026-06', status: 'Pendiente', income: 1n, purchases: 2n, missing: 2, provisional: true, manyReceipts: true, vatFavor: 4n }),
      row({ month: '2026-07', status: 'Pendiente' }),
    ],
    '2026-12',
  )
  const t = s.totals
  assert.equal(t.month, 'Total')
  assert.equal(t.incomePF, 2n)
  assert.equal(t.incomePM, 3n)
  assert.equal(t.income, 6n)
  assert.equal(t.isrDeclared, 4n)
  assert.equal(t.isrPaid, 4n)
  assert.equal(t.purchases, 3n)
  // Los faltantes de un mes antes del alta no avisan.
  assert.equal(t.missing, 3)
  assert.equal(t.vatDeclared, null)
  // Saldo a favor: el del último mes que lo tiene, no la suma.
  assert.equal(t.vatFavor, 4n)
  assert.equal(t.provisional, true)
  assert.equal(t.manyReceipts, true)
  assert.equal(s.preAltaIncome, true)
})

test('pending lista los meses concluidos sin pago desde el alta', () => {
  const receipts = [
    receipt({ month: '2026-06', paid: false }),
    receipt({ month: '2026-07', paid: true, paidOn: '2026-08-10', folio: '' }),
  ]
  const months = annualMonths([], receipts, '2026', '2026-06-01', new Map())
  // Septiembre (mes en curso) sigue Pendiente, pero aún no concluye.
  assert.equal(byMonth(months, '2026-09').status, 'Pendiente')
  const s = annualSummary(months, '2026-09')
  assert.deepEqual(s.pending, ['2026-06', '2026-07', '2026-08'])
  // Con fecha completa, el mes en curso tampoco cuenta.
  assert.deepEqual(annualSummary(months, '2026-09-11').pending, ['2026-06', '2026-07', '2026-08'])
})

test('balanceKind distingue a cargo, a favor y sin saldo', () => {
  assert.equal(balanceKind(1_000000n), 'a cargo')
  assert.equal(balanceKind(-1_000000n), 'a favor')
  assert.equal(balanceKind(0n), 'sin saldo')
  // Menos de medio peso se redondea a cero: no hay saldo que capturar.
  assert.equal(balanceKind(300000n), 'sin saldo')
})

test('annualMonths ignora las ventas y compras canceladas', () => {
  const sale = { total: '1160', vat: '160' }
  const buy = { direction: 'compra', total: '116', vat: '16' }
  const cancelada = { fecha: '2026-06-20' }
  const months = annualMonths(
    [entry(sale), entry({ ...sale, cancelada }), entry(buy), entry({ ...buy, cancelada })],
    [],
    '2026',
    '',
    new Map(),
  )
  const jun = byMonth(months, '2026-06')
  assert.equal(jun.income, 1000_000000n)
  assert.equal(jun.incomePF, 1000_000000n)
  assert.equal(jun.purchases, 100_000000n)
  assert.equal(jun.missing, 0)
})

// A foreign expense: a purchase without a Mexican CFDI, outside every tax figure.
const extranjero = (total, opts = {}) => {
  const e = entry({ direction: 'compra', total, paidOn: opts.issued ?? '2026-06-15', ...opts })
  return { ...e, details: { ...e.details, noAcreditable: true, extranjero: true } }
}

test('annualMonths da lo mismo con gastos extranjeros', () => {
  const rows = [
    entry({ total: '11600', vat: '1600' }),
    entry({ direction: 'compra', total: '580', vat: '80' }),
  ]
  const receipts = [receipt({ vat: '1520', isr: '100', amount: '1620' })]
  const ext = [
    extranjero('999'),
    extranjero('50', { currency: 'USD' }),
    extranjero('20', { currency: 'USD', exchangeRate: '17', issued: '2026-07-03' }),
  ]
  assert.deepEqual(
    annualMonths([...rows, ...ext], receipts, '2026', '', new Map()),
    annualMonths(rows, receipts, '2026', '', new Map()),
  )
})

test('annualSummary usa el tope RESICO del año de los meses', () => {
  const venta = (issued) => entry({ total: '4000000', issued })
  const m26 = annualMonths([venta('2026-06-10')], [], '2026', '2026-01-01', new Map())
  const m27 = annualMonths([venta('2027-06-10')], [], '2027', '2027-01-01', new Map())
  const s26 = annualSummary(m26, '2026-12')
  const s27 = annualSummary(m27, '2027-12')
  assert.equal(s26.income, 4_000_000_000000n)
  assert.equal(s26.overLimit, true)
  assert.equal(s27.overLimit, false)
})

test('limiteTexto da pesos enteros por año', () => {
  assert.equal(limiteTexto(2026), '$3,500,000')
  assert.equal(limiteTexto(2027), '$5,000,000')
})
