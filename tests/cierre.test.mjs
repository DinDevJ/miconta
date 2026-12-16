import assert from 'node:assert/strict'
import test from 'node:test'
import {
  carryChain,
  declaredCarry,
  declaredPayment,
  declaredDiff,
  declarationWarnings,
  isrClose,
  latestByMonth,
  missingDeclarations,
  monthClose,
  paidDate,
  paymentDefaults,
  paymentPatch,
  recoveredPayment,
  rereadPayment,
  rate,
  resicoLimit,
  resicoRate,
  roundPesos,
  toMXN,
} from '../src/cierre.ts'

let next = 0
const entry = (opts = {}) => {
  const {
    direction = 'venta',
    cfdiType = 'I',
    vat = '0',
    vatWithheld = '0',
    issued = '2026-10-15',
    payment = 'cobrada',
    paidOn,
    currency = 'MXN',
    exchangeRate,
    noAcreditable,
    total = '0',
    isr = '0',
    cancelada,
    formaPago,
  } = opts
  // An explicit `paymentMethod: undefined` means the invoice has no method.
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
      ...(noAcreditable === undefined ? {} : { noAcreditable }),
      ...(cancelada === undefined ? {} : { cancelada }),
      ...(formaPago === undefined ? {} : { formaPago }),
    },
  }
}

test('paymentDefaults deja abiertas las PPD y cobradas las PUE o sin método', () => {
  const f = { issued: '2026-10-15' }
  assert.deepEqual(paymentDefaults({ ...f, paymentMethod: 'PPD' }), {
    payment: 'abierta',
  })
  assert.deepEqual(paymentDefaults({ ...f, paymentMethod: 'PUE' }), {
    payment: 'cobrada',
    paidOn: '2026-10-15',
  })
  assert.deepEqual(paymentDefaults({ ...f, paymentMethod: '' }), {
    payment: 'cobrada',
    paidOn: '2026-10-15',
  })
})

test('paidDate sigue la regla de pagada del cierre', () => {
  assert.equal(paidDate(entry({ payment: 'abierta' })).date, null)
  assert.deepEqual(
    paidDate(entry({ payment: 'na', paymentMethod: undefined })),
    {
      date: '2026-10-15',
      assumed: true,
    },
  )
  assert.deepEqual(paidDate(entry({ payment: 'na', paymentMethod: '' })), {
    date: '2026-10-15',
    assumed: true,
  })
  assert.deepEqual(paidDate(entry({ paymentMethod: 'PUE' })), {
    date: '2026-10-15',
    assumed: false,
  })
  assert.equal(paidDate(entry({ paymentMethod: 'PPD' })).date, null)
  assert.deepEqual(
    paidDate(entry({ paymentMethod: 'PPD', paidOn: '2026-11-03' })),
    {
      date: '2026-11-03',
      assumed: false,
    },
  )
})

test('rate y toMXN convierten con millonésimas y redondeo al más cercano', () => {
  assert.equal(rate(entry()), 1000000n)
  assert.equal(
    rate(entry({ currency: 'USD', exchangeRate: '17.25' })),
    17250000n,
  )
  assert.equal(rate(entry({ currency: 'USD' })), null)
  assert.equal(rate(entry({ currency: 'USD', exchangeRate: '' })), null)
  assert.equal(toMXN('10', 17500000n), 175000000n)
  // 0.000001 × 17.5 = 0.0000175 → 0.000018 (mitad hacia arriba en valor absoluto)
  assert.equal(toMXN('0.000001', 17500000n), 18n)
  assert.equal(toMXN('0.000001', 17400000n), 17n)
})

test('monthClose: ventas menos compras en el mes de pago', () => {
  const c = monthClose(
    [
      entry({ direction: 'venta', vat: '160' }),
      entry({ direction: 'compra', vat: '60' }),
    ],
    '2026-10',
  )
  assert.equal(c.salesVAT, 160_000000n)
  assert.equal(c.purchaseVAT, 60_000000n)
  assert.equal(c.result, 100_000000n)
  assert.equal(c.included.length, 2)
})

test('monthClose: una nota de crédito de venta pagada en el mes resta', () => {
  const c = monthClose(
    [
      entry({ direction: 'venta', vat: '160' }),
      entry({ direction: 'venta', cfdiType: 'E', vat: '16' }),
    ],
    '2026-10',
  )
  assert.equal(c.salesVAT, 144_000000n)
  assert.equal(c.result, 144_000000n)
})

test('monthClose: retenciones con la fórmula de netVAT', () => {
  const c = monthClose(
    [
      entry({ direction: 'venta', vat: '160', vatWithheld: '106.67' }),
      entry({ direction: 'compra', vat: '80', vatWithheld: '10' }),
    ],
    '2026-10',
  )
  assert.equal(c.salesVATWithheld, 106_670000n)
  assert.equal(c.purchaseVATWithheld, 10_000000n)
  assert.equal(c.result, -16_670000n)
})

test('monthClose: una compra No acreditable no resta', () => {
  const noAcred = entry({
    direction: 'compra',
    vat: '60',
    vatWithheld: '5',
    noAcreditable: true,
  })
  const c = monthClose(
    [entry({ direction: 'venta', vat: '160' }), noAcred],
    '2026-10',
  )
  assert.equal(c.purchaseVAT, 0n)
  assert.equal(c.purchaseVATWithheld, 0n)
  assert.equal(c.result, 160_000000n)
  assert.deepEqual(c.noAcreditable, [noAcred])
})

test('monthClose: una venta en USD se convierte con su tipo de cambio', () => {
  const c = monthClose(
    [
      entry({
        direction: 'venta',
        vat: '10',
        currency: 'USD',
        exchangeRate: '17.5',
      }),
    ],
    '2026-10',
  )
  assert.equal(c.salesVAT, 175_000000n)
  assert.equal(c.result, 175_000000n)
})

test('monthClose: USD sin tipo de cambio queda en missingRate sin sumar', () => {
  const usd = entry({ direction: 'venta', vat: '10', currency: 'USD' })
  const c = monthClose(
    [entry({ direction: 'venta', vat: '16' }), usd],
    '2026-10',
  )
  assert.equal(c.salesVAT, 16_000000n)
  assert.deepEqual(c.missingRate, [usd])
})

test('monthClose: sin IVA o IVA retenido queda en missingTaxes sin sumar', () => {
  const sinIVA = entry({ direction: 'venta', vat: '' })
  const sinRet = entry({ direction: 'compra', vat: '30', vatWithheld: '' })
  const c = monthClose(
    [entry({ direction: 'venta', vat: '16' }), sinIVA, sinRet],
    '2026-10',
  )
  assert.equal(c.salesVAT, 16_000000n)
  assert.equal(c.purchaseVAT, 0n)
  assert.deepEqual(c.missingTaxes, [sinIVA, sinRet])
})

test('monthClose: el pago supuesto se marca en assumed', () => {
  const sinMetodo = entry({
    payment: 'na',
    paymentMethod: undefined,
    vat: '16',
  })
  const c = monthClose([sinMetodo, entry({ vat: '16' })], '2026-10')
  assert.equal(c.salesVAT, 32_000000n)
  assert.deepEqual(c.assumed, [sinMetodo])
})

test('monthClose: una PPD de octubre pagada en noviembre cuenta en noviembre', () => {
  const ppd = entry({
    direction: 'venta',
    vat: '16',
    paymentMethod: 'PPD',
    paidOn: '2026-11-03',
  })
  const oct = monthClose([ppd], '2026-10')
  assert.equal(oct.salesVAT, 0n)
  assert.deepEqual(oct.included, [])
  assert.deepEqual(oct.pending, [ppd])
  const nov = monthClose([ppd], '2026-11')
  assert.equal(nov.salesVAT, 16_000000n)
  assert.deepEqual(nov.included, [ppd])
  assert.deepEqual(nov.pending, [])
})

test('monthClose: pending incluye las no pagadas emitidas hasta el mes, no las posteriores', () => {
  const abierta = entry({ payment: 'abierta', issued: '2026-09-20' })
  const futura = entry({ payment: 'abierta', issued: '2026-11-02' })
  const c = monthClose([abierta, futura], '2026-10')
  assert.deepEqual(c.pending, [abierta])
})

test('latestByMonth se queda con el acuse más reciente de cada mes', () => {
  const nuevo = { month: '2026-10', vat: '0', favor: '300' }
  const viejo = { month: '2026-10', vat: '0', favor: '404' }
  const nov = { month: '2026-11', vat: '5', favor: '' }
  const m = latestByMonth([nuevo, nov, viejo])
  assert.equal(m.get('2026-10'), nuevo)
  assert.equal(m.get('2026-11'), nov)
  assert.equal(m.size, 2)
})

test('declaredCarry toma el saldo a favor declarado o 0 si hubo IVA a pagar', () => {
  assert.equal(
    declaredCarry({ month: '2026-10', vat: '0', favor: '404' }),
    404_000000n,
  )
  assert.equal(declaredCarry({ month: '2026-10', vat: '120', favor: '' }), 0n)
  assert.equal(declaredCarry({ month: '2026-10', vat: '0', favor: '' }), null)
  assert.equal(declaredCarry({ month: '2026-10', vat: '', favor: '' }), null)
})

const nov100 = () => [
  entry({ direction: 'venta', vat: '100', issued: '2026-11-10' }),
]

test('carryChain arrastra el saldo inicial y deja provisional lo no declarado', () => {
  const { steps, noOpening } = carryChain(
    nov100(),
    new Map(),
    { mes: '2026-10', monto: '404' },
    '2026-12',
  )
  assert.equal(noOpening, false)
  assert.deepEqual(
    steps.map((s) => s.month),
    ['2026-11', '2026-12'],
  )
  const [nov, dic] = steps
  assert.equal(nov.close.result, 100_000000n)
  assert.equal(nov.carriedIn, 404_000000n)
  assert.equal(nov.payable, 0n)
  assert.equal(nov.computedFavorOut, 304_000000n)
  assert.equal(nov.favorOut, 304_000000n)
  assert.equal(nov.provisional, false)
  assert.equal(nov.declared, null)
  assert.equal(nov.diff, false)
  assert.equal(dic.carriedIn, 304_000000n)
  assert.equal(dic.provisional, true)
})

test('carryChain usa el acuse declarado y avisa la diferencia', () => {
  const receipts = new Map([
    ['2026-11', { month: '2026-11', vat: '0', favor: '300' }],
  ])
  const { steps } = carryChain(
    nov100(),
    receipts,
    { mes: '2026-10', monto: '404' },
    '2026-12',
  )
  const [nov, dic] = steps
  assert.equal(nov.declared, 300_000000n)
  assert.equal(nov.favorOut, 300_000000n)
  assert.equal(nov.diff, true)
  assert.equal(dic.carriedIn, 300_000000n)
  assert.equal(dic.provisional, false)
})

test('carryChain no avisa diferencias de hasta un peso', () => {
  const receipts = new Map([
    ['2026-11', { month: '2026-11', vat: '0', favor: '303' }],
  ])
  const { steps } = carryChain(
    nov100(),
    receipts,
    { mes: '2026-10', monto: '404' },
    '2026-11',
  )
  assert.equal(steps[0].diff, false)
})

test('carryChain compara el IVA a pagar declarado contra el calculado', () => {
  const entries = [
    entry({ direction: 'venta', vat: '500', issued: '2026-11-10' }),
  ]
  const ok = carryChain(
    entries,
    new Map([['2026-11', { month: '2026-11', vat: '96', favor: '' }]]),
    { mes: '2026-10', monto: '404' },
    '2026-11',
  )
  assert.equal(ok.steps[0].payable, 96_000000n)
  assert.equal(ok.steps[0].declared, 0n)
  assert.equal(ok.steps[0].diff, false)
  const mal = carryChain(
    entries,
    new Map([['2026-11', { month: '2026-11', vat: '120', favor: '' }]]),
    { mes: '2026-10', monto: '404' },
    '2026-11',
  )
  assert.equal(mal.steps[0].diff, true)
})

test('carryChain: el acuse del mes del saldo inicial manda sobre el monto', () => {
  const receipts = new Map([
    ['2026-10', { month: '2026-10', vat: '0', favor: '410' }],
  ])
  const { steps } = carryChain(
    nov100(),
    receipts,
    { mes: '2026-10', monto: '404' },
    '2026-11',
  )
  assert.equal(steps[0].carriedIn, 410_000000n)
  assert.equal(steps[0].provisional, false)
})

test('carryChain ignora los meses anteriores al saldo inicial', () => {
  const entries = [
    ...nov100(),
    entry({ direction: 'venta', vat: '999', issued: '2026-09-10' }),
  ]
  const { steps } = carryChain(
    entries,
    new Map(),
    { mes: '2026-10', monto: '404' },
    '2026-11',
  )
  assert.deepEqual(
    steps.map((s) => s.month),
    ['2026-11'],
  )
  assert.equal(steps[0].computedFavorOut, 304_000000n)
})

test('carryChain sin saldo inicial empieza en el primer mes con facturas', () => {
  const entries = [
    entry({ direction: 'compra', vat: '50', issued: '2026-10-05' }),
    entry({ direction: 'venta', vat: '20', issued: '2026-11-10' }),
  ]
  const { steps, noOpening } = carryChain(entries, new Map(), null, '2027-01')
  assert.equal(noOpening, true)
  assert.deepEqual(
    steps.map((s) => s.month),
    ['2026-10', '2026-11', '2026-12', '2027-01'],
  )
  assert.equal(steps[0].carriedIn, 0n)
  assert.equal(steps[0].computedFavorOut, 50_000000n)
  assert.equal(steps[1].carriedIn, 50_000000n)
  assert.equal(steps[1].provisional, true)
  assert.equal(steps[1].computedFavorOut, 30_000000n)
  assert.equal(steps[3].carriedIn, 30_000000n)
})

test('carryChain sin facturas ni saldo inicial calcula solo el mes pedido', () => {
  const { steps, noOpening } = carryChain([], new Map(), null, '2026-12')
  assert.equal(noOpening, true)
  assert.deepEqual(
    steps.map((s) => [s.month, s.carriedIn]),
    [['2026-12', 0n]],
  )
})

test('paymentPatch marca pagada con fecha o reabre sin ella', () => {
  const e = entry({ payment: 'cobrada', paidOn: '2026-10-20' })
  const open = paymentPatch(e, null)
  assert.equal(open.payment, 'abierta')
  assert.equal('paidOn' in open.details, false)
  const paid = paymentPatch(entry({ payment: 'abierta' }), '2026-11-03')
  assert.equal(paid.payment, 'cobrada')
  assert.equal(paid.details.paidOn, '2026-11-03')
})

test('carryChain ignora fechas inválidas y formatos de mes inválidos sin ciclar', () => {
  const bad = entry({ issued: 'abc' })
  const good = entry({ issued: '2026-09-10' })
  const r = carryChain([bad, good], new Map(), null, '2026-10')
  assert.deepEqual(r.steps.map((s) => s.month), ['2026-09', '2026-10'])
  assert.deepEqual(carryChain([good], new Map(), null, 'xx'), { steps: [], noOpening: true })
  assert.deepEqual(
    carryChain([good], new Map(), { mes: '2026-1', monto: '0' }, '2026-10'),
    { steps: [], noOpening: false },
  )
  const last = entry({ issued: '9999-12-01' })
  assert.equal(carryChain([last], new Map(), null, '9999-12').steps.length, 1)
})

test('declaredDiff compara el saldo a favor declarado o el IVA a pagar', () => {
  const opening = { mes: '2026-10', monto: '404' }
  const favor = { month: '2026-11', vat: '0', favor: '300' }
  const conFavor = carryChain(nov100(), new Map([['2026-11', favor]]), opening, '2026-11')
  assert.deepEqual(declaredDiff(conFavor.steps[0], favor), {
    declared: 300_000000n,
    computed: 304_000000n,
  })
  const entries = [entry({ direction: 'venta', vat: '500', issued: '2026-11-10' })]
  const aPagar = { month: '2026-11', vat: '120', favor: '' }
  const conIVA = carryChain(entries, new Map([['2026-11', aPagar]]), opening, '2026-11')
  assert.deepEqual(declaredDiff(conIVA.steps[0], aPagar), {
    declared: 120_000000n,
    computed: 96_000000n,
  })
  const igual = { month: '2026-11', vat: '0', favor: '303' }
  const sin = carryChain(nov100(), new Map([['2026-11', igual]]), opening, '2026-11')
  assert.equal(declaredDiff(sin.steps[0], igual), null)
  assert.equal(declaredDiff(sin.steps[0], undefined), null)
})

test('missingDeclarations lista los meses sin acuse que vuelven provisional el saldo', () => {
  const opening = { mes: '2026-08', monto: '404' }
  const receipts = new Map([
    ['2026-10', { month: '2026-10', vat: '0', favor: '404' }],
  ])
  const { steps } = carryChain([], receipts, opening, '2027-01')
  assert.deepEqual(
    steps.map((s) => s.month),
    ['2026-09', '2026-10', '2026-11', '2026-12', '2027-01'],
  )
  assert.deepEqual(missingDeclarations(steps, '2027-01'), ['2026-11', '2026-12'])
  assert.deepEqual(missingDeclarations(steps, '2026-11'), [])
  assert.deepEqual(missingDeclarations(steps, '2026-10'), ['2026-09'])
  assert.deepEqual(missingDeclarations(steps, '2030-01'), [])
})

test('declaredDiff explica todo step.diff con la misma regla que carryChain', () => {
  const opening = { mes: '2026-10', monto: '404' }
  const entries = [entry({ direction: 'venta', vat: '500', issued: '2026-11-10' })]
  const cases = [
    { vat: '0', favor: '300' },
    { vat: '0', favor: '303' },
    { vat: '0', favor: '302.999999' },
    { vat: '120', favor: '' },
    { vat: '97', favor: '' },
    { vat: '97.000001', favor: '' },
    { vat: '0', favor: '' },
    { vat: '', favor: '' },
    { vat: '96', favor: '5' },
  ]
  for (const list of [nov100(), entries])
    for (const c of cases) {
      const receipt = { month: '2026-11', ...c }
      const [step] = carryChain(list, new Map([['2026-11', receipt]]), opening, '2026-11').steps
      const d = declaredDiff(step, receipt)
      assert.equal(d !== null, step.diff, JSON.stringify(c))
      if (d) assert.ok(d.declared - d.computed > 1_000000n || d.computed - d.declared > 1_000000n)
    }
})

test('carryChain con saldo inicial cuenta una PPD emitida antes y pagada después', () => {
  const ppd = entry({
    direction: 'venta',
    vat: '160',
    issued: '2026-09-20',
    paymentMethod: 'PPD',
    paidOn: '2026-11-05',
  })
  const abierta = entry({
    direction: 'compra',
    vat: '16',
    issued: '2026-09-25',
    paymentMethod: 'PPD',
    payment: 'abierta',
  })
  const { steps } = carryChain(
    [ppd, abierta],
    new Map(),
    { mes: '2026-10', monto: '100' },
    '2026-11',
  )
  assert.deepEqual(steps.map((s) => s.month), ['2026-11'])
  assert.deepEqual(steps[0].close.included, [ppd])
  assert.equal(steps[0].close.salesVAT, 160_000000n)
  assert.equal(steps[0].payable, 60_000000n)
  assert.deepEqual(steps[0].close.pending, [abierta])
})

test('monthClose: avisa las PPD en moneda extranjera pagadas en el mes', () => {
  const usd = entry({
    vat: '16',
    currency: 'USD',
    exchangeRate: '18',
    paymentMethod: 'PPD',
    paidOn: '2026-11-03',
  })
  const usdPUE = entry({
    vat: '16',
    currency: 'USD',
    exchangeRate: '18',
    issued: '2026-11-03',
  })
  const mxn = entry({ vat: '16', paymentMethod: 'PPD', paidOn: '2026-11-03' })
  const fuera = entry({
    currency: 'USD',
    exchangeRate: '18',
    paymentMethod: 'PPD',
    paidOn: '2026-12-03',
  })
  const close = monthClose([usd, usdPUE, mxn, fuera], '2026-11')
  assert.deepEqual(close.foreignPPD, [usd])
  assert.equal(close.salesVAT, 16_000000n * 18n * 2n + 16_000000n)
})

test('declarationWarnings distingue el mes sin acuse del acuse sin saldo a favor', () => {
  const opening = { mes: '2026-08', monto: '404' }
  const receipts = new Map([
    ['2026-10', { month: '2026-10', vat: '0', favor: '' }],
    ['2026-11', { month: '2026-11', vat: '', favor: '' }],
  ])
  const { steps } = carryChain([], receipts, opening, '2026-12')
  assert.deepEqual(declarationWarnings(steps, receipts, '2026-12'), [
    { month: '2026-09', receipt: false },
    { month: '2026-10', receipt: true },
    { month: '2026-11', receipt: true },
  ])
  assert.deepEqual(declarationWarnings(steps, receipts, '2026-09'), [])
})

test('declarationWarnings omite los meses antes del alta', () => {
  const steps = [
    { month: '2026-03', provisional: true },
    { month: '2026-04', provisional: true },
    { month: '2026-05', provisional: true },
    { month: '2026-06', provisional: true },
    { month: '2026-07', provisional: true },
  ]
  const months = (alta) =>
    declarationWarnings(steps, new Map(), '2026-07', alta).map((w) => w.month)
  assert.deepEqual(months(''), ['2026-03', '2026-04', '2026-05', '2026-06'])
  assert.deepEqual(months('2026-05-01'), ['2026-05', '2026-06'])
  assert.deepEqual(
    declarationWarnings(
      [{ month: '2026-03', provisional: true }, { month: '2026-06', provisional: true }, { month: '2026-07', provisional: true }],
      new Map(),
      '2026-07',
      '2026-05-01',
    ),
    [{ month: '2026-06', receipt: false }],
  )
})

test('roundPesos baja hasta 0.50 y sube desde 0.51', () => {
  assert.equal(roundPesos(129_400000n), 129_000000n)
  assert.equal(roundPesos(561_500000n), 561_000000n)
  assert.equal(roundPesos(561_510000n), 562_000000n)
  assert.equal(roundPesos(-561_510000n), -562_000000n)
  assert.equal(roundPesos(-561_500000n), -561_000000n)
})

test('resicoLimit sube a 5 millones desde 2027', () => {
  assert.equal(resicoLimit(2026), 3_500_000_000000n)
  assert.equal(resicoLimit(2027), 5_000_000_000000n)
  assert.equal(resicoLimit(2030), 5_000_000_000000n)
})

test('resicoRate usa el tope del año', () => {
  assert.equal(resicoRate(4_000_000_000000n, 2027).overLimit, false)
  assert.equal(resicoRate(4_000_000_000000n, 2026).overLimit, true)
})

test('resicoRate aplica la tasa al total de la base', () => {
  assert.deepEqual(resicoRate(25_000_000000n, 2026), { rate: 10000n, overLimit: false })
  assert.deepEqual(resicoRate(25_000_000001n, 2026), { rate: 11000n, overLimit: false })
  assert.deepEqual(resicoRate(50_000_000000n, 2026), { rate: 11000n, overLimit: false })
  assert.deepEqual(resicoRate(83_333_330000n, 2026), { rate: 15000n, overLimit: false })
  assert.deepEqual(resicoRate(208_333_330000n, 2026), { rate: 20000n, overLimit: false })
  assert.deepEqual(resicoRate(3_500_000_000000n, 2026), { rate: 25000n, overLimit: false })
  assert.deepEqual(resicoRate(3_500_000_000001n, 2026), { rate: 25000n, overLimit: true })
  assert.deepEqual(resicoRate(-5_000000n, 2026), { rate: 10000n, overLimit: false })
})

test('isrClose calcula el ISR sobre las ventas cobradas del mes', () => {
  const c = isrClose(
    [
      entry({ total: '15010.40', vat: '2070.40', vatWithheld: '0', isr: '0', issued: '2026-11-10' }),
      entry({ direction: 'compra', total: '9999', issued: '2026-11-10' }),
      entry({ total: '5000', payment: 'abierta', issued: '2026-11-10' }),
      entry({ total: '5000', issued: '2026-10-10' }),
    ],
    '2026-11',
  )
  assert.equal(c.base, 12_940_000000n)
  assert.equal(c.rate, 10000n)
  assert.equal(c.overLimit, false)
  assert.equal(c.computed, 129_400000n)
  assert.equal(c.withheld, 0n)
  assert.equal(c.payable, 129_400000n)
  assert.deepEqual(c.missingRate, [])
})

test('isrClose convierte divisas y marca las ventas sin tipo de cambio', () => {
  const usd = entry({ total: '116', vat: '16', currency: 'USD', exchangeRate: '17.5', issued: '2026-11-10' })
  assert.equal(isrClose([usd], '2026-11').base, 1_750_000000n)
  const sin = entry({ total: '116', vat: '16', currency: 'USD', issued: '2026-11-10' })
  const c = isrClose([sin], '2026-11')
  assert.deepEqual(c.missingRate, [sin])
  assert.equal(c.base, 0n)
})

test('isrClose resta las notas de crédito y descuenta el ISR retenido', () => {
  const venta = entry({ total: '11600', vat: '1600', issued: '2026-11-10' })
  const nota = entry({ cfdiType: 'E', total: '1160', vat: '160', issued: '2026-11-12' })
  assert.equal(isrClose([venta, nota], '2026-11').base, 9_000_000000n)
  const ret = entry({ total: '12940', isr: '200', issued: '2026-11-10' })
  const c = isrClose([ret, entry({ total: '0', issued: '2026-11-10' })], '2026-11')
  assert.equal(c.base, 13_140_000000n)
  assert.equal(c.withheld, 200_000000n)
  const bajo = entry({ total: '13040', isr: '200', issued: '2026-11-10' })
  // base 13,240 -> 132.40 ; retenido 200 -> a pagar 0
  const d = isrClose([bajo], '2026-11')
  assert.equal(d.computed, 132_400000n)
  assert.equal(d.payable, 0n)
})

test('declaredPayment lee lo declarado y deriva el ISR si falta', () => {
  assert.deepEqual(declaredPayment({ vat: '561', isr: '', amount: '690' }), {
    vat: 561_000000n,
    isr: 129_000000n,
    isrDerived: true,
    total: 690_000000n,
  })
  assert.equal(declaredPayment({ vat: '561', isr: '129', amount: '690' }).isrDerived, false)
  assert.deepEqual(declaredPayment({ vat: '', isr: '', amount: '' }), {
    vat: null,
    isr: null,
    isrDerived: false,
    total: null,
  })
  assert.equal(declaredPayment({ vat: '700', isr: '', amount: '690' }).isr, null)
  assert.equal(declaredPayment({ vat: '', isr: '', amount: '690' }).isr, null)
})

test('declaredPayment deja pendiente el IVA vacío y respeta el 0 declarado', () => {
  assert.deepEqual(declaredPayment({ vat: '', isr: '129', amount: '690' }), {
    vat: null,
    isr: 129_000000n,
    isrDerived: false,
    total: 690_000000n,
  })
  assert.equal(declaredPayment({ vat: '0', isr: '', amount: '' }).vat, 0n)
  assert.equal(declaredPayment({ vat: '0', isr: '', amount: '129' }).isr, 129_000000n)
})

test('isrClose deja fuera las ventas con impuestos pendientes', () => {
  const ok = entry({ total: '11600', vat: '1600', issued: '2026-11-10' })
  const sinIVA = entry({ total: '11600', vat: '', issued: '2026-11-10' })
  const sinRet = entry({ total: '11600', vat: '1600', vatWithheld: '', issued: '2026-11-10' })
  const sinISR = entry({ total: '11600', vat: '1600', isr: '', issued: '2026-11-10' })
  const compra = entry({ direction: 'compra', total: '11600', vat: '', issued: '2026-11-10' })
  const otroMes = entry({ total: '11600', vat: '', issued: '2026-10-10' })
  const c = isrClose([ok, sinIVA, sinRet, sinISR, compra, otroMes], '2026-11')
  assert.deepEqual(c.missingTaxes, [sinIVA, sinRet, sinISR])
  assert.equal(c.base, 10_000_000000n)
  assert.equal(c.withheld, 0n)
  assert.deepEqual(c.missingRate, [])
  assert.deepEqual(isrClose([ok], '2026-11').missingTaxes, [])
})

test('monthClose e isrClose ignoran la venta cancelada', () => {
  const sale = { total: '1160', vat: '160', issued: '2026-11-10' }
  const entries = [
    entry(sale),
    entry({ ...sale, cancelada: { fecha: '2026-11-20' } }),
    entry({ ...sale, payment: 'abierta', paymentMethod: 'PPD', cancelada: { fecha: '2026-11-20' } }),
  ]
  const close = monthClose(entries, '2026-11')
  assert.equal(close.salesVAT, 160_000000n)
  assert.equal(close.included.length, 1)
  assert.equal(close.pending.length, 0)
  const isr = isrClose(entries, '2026-11')
  assert.equal(isr.base, 1000_000000n)
})

test('monthClose ignora la compra cancelada', () => {
  const close = monthClose(
    [
      entry({ direction: 'compra', total: '116', vat: '16', issued: '2026-11-10' }),
      entry({ direction: 'compra', total: '116', vat: '16', issued: '2026-11-10', cancelada: { fecha: '2026-11-12' } }),
    ],
    '2026-11',
  )
  assert.equal(close.purchaseVAT, 16_000000n)
})

test('una factura cancelada en un mes declarado cambia el cálculo y el aviso de diferencia', () => {
  const sale = { total: '1160', vat: '160', issued: '2026-11-10' }
  const receipts = new Map([['2026-11', { month: '2026-11', vat: '320', favor: '' }]])
  const opening = { mes: '2026-10', monto: '0' }
  const before = carryChain([entry(sale), entry(sale)], receipts, opening, '2026-11')
  assert.equal(before.steps[0].payable, 320_000000n)
  assert.equal(before.steps[0].diff, false)
  const after = carryChain(
    [entry(sale), entry({ ...sale, cancelada: { fecha: '2026-11-20' } })],
    receipts,
    opening,
    '2026-11',
  )
  assert.equal(after.steps[0].payable, 160_000000n)
  assert.equal(after.steps[0].diff, true)
  assert.deepEqual(declaredDiff(after.steps[0], receipts.get('2026-11')), {
    declared: 320_000000n,
    computed: 160_000000n,
  })
})

test('carryChain sin saldo inicial no empieza en una factura cancelada', () => {
  const { steps } = carryChain(
    [
      entry({ issued: '2026-08-10', cancelada: { fecha: '2026-08-20' } }),
      entry({ issued: '2026-10-10' }),
    ],
    new Map(),
    null,
    '2026-11',
  )
  assert.deepEqual(steps.map((s) => s.month), ['2026-10', '2026-11'])
})

const xml = (extra = {}) => ({
  uuid: 'U',
  issued: '2026-10-15',
  total: '0',
  currency: 'MXN',
  cfdiType: 'I',
  issuer: { name: '', rfc: '' },
  receiver: { name: '', rfc: '' },
  lines: [],
  paymentMethod: 'PUE',
  ...extra,
})

test('recoveredPayment completa el método de pago y copia la forma de pago', () => {
  const old = entry({ payment: 'na', paymentMethod: undefined })
  const r = recoveredPayment(old, xml({ formaPago: '01' }))
  assert.equal(r.payment, 'cobrada')
  assert.equal(r.details.paymentMethod, 'PUE')
  assert.equal(r.details.paidOn, '2026-10-15')
  assert.equal(r.details.formaPago, '01')
  const ppd = recoveredPayment(old, xml({ paymentMethod: 'PPD', formaPago: '99' }))
  assert.equal(ppd.payment, 'abierta')
  assert.equal('paidOn' in ppd.details, false)
})

test('recoveredPayment solo agrega la forma de pago si ya tenía método', () => {
  const usd = entry({
    direction: 'compra',
    payment: 'abierta',
    paymentMethod: 'PPD',
    currency: 'USD',
    exchangeRate: '17.5',
  })
  const r = recoveredPayment(usd, xml({ paymentMethod: 'PUE', formaPago: '01' }))
  assert.equal(r.payment, 'abierta')
  assert.equal(r.details.paymentMethod, 'PPD')
  assert.equal(r.details.exchangeRate, '17.5')
  assert.equal('paidOn' in r.details, false)
  assert.equal(r.details.formaPago, '01')
})

test('recoveredPayment ignora una forma de pago inválida y exige el método', () => {
  const r = recoveredPayment(entry({ formaPago: '03' }), xml({ formaPago: '' }))
  assert.equal(r.details.formaPago, '03')
  assert.throws(
    () => recoveredPayment(entry({ paymentMethod: undefined }), xml({ paymentMethod: undefined })),
    { message: 'El lector del CFDI no devolvió el método de pago.' },
  )
})

test('rereadPayment relee el XML sin método o en compras de ingreso sin forma de pago', () => {
  assert.equal(rereadPayment(entry({ paymentMethod: undefined })), true)
  assert.equal(rereadPayment(entry({ direction: 'compra' })), true)
  assert.equal(rereadPayment(entry({ direction: 'compra', formaPago: '01' })), false)
  assert.equal(rereadPayment(entry({ direction: 'venta' })), false)
  assert.equal(rereadPayment(entry({ direction: 'compra', cfdiType: 'E' })), false)
  assert.equal(
    rereadPayment(entry({ direction: 'compra', cancelada: { fecha: '2026-11-01' } })),
    false,
  )
})

// A foreign expense: a purchase without a Mexican CFDI, outside every tax figure.
const extranjero = (total, opts = {}) => {
  const e = entry({
    direction: 'compra',
    total,
    issued: '2026-11-10',
    paidOn: opts.issued ?? '2026-11-10',
    noAcreditable: true,
    ...opts,
  })
  return { ...e, details: { ...e.details, extranjero: true } }
}
test('paymentPatch no reabre un gasto extranjero, pero sí le cambia la fecha', () => {
  const ext = extranjero('48')
  assert.throws(() => paymentPatch(ext, null), /gasto del extranjero siempre está pagado/)
  const moved = paymentPatch(ext, '2026-11-12')
  assert.equal(moved.payment, 'cobrada')
  assert.equal(moved.details.paidOn, '2026-11-12')
  assert.equal(moved.details.extranjero, true)
})

const fiscalRows = () => [
  entry({ total: '1160', vat: '160', issued: '2026-11-05' }),
  entry({ direction: 'compra', total: '580', vat: '80', issued: '2026-11-06' }),
  entry({ direction: 'compra', total: '116', vat: '16', issued: '2026-12-02' }),
]

test('monthClose ignora los gastos extranjeros: mismas cifras y en ninguna lista', () => {
  const rows = fiscalRows()
  const ext = [
    extranjero('999'),
    extranjero('50', { currency: 'USD' }),
    extranjero('70', { issued: '2026-10-01', payment: 'abierta', paidOn: undefined }),
  ]
  for (const month of ['2026-10', '2026-11', '2026-12']) {
    const close = monthClose([...rows, ...ext], month)
    assert.deepEqual(close, monthClose(rows, month))
    for (const list of [
      close.included,
      close.pending,
      close.missingRate,
      close.missingTaxes,
      close.noAcreditable,
      close.assumed,
      close.foreignPPD,
    ])
      for (const e of ext) assert.ok(!list.includes(e))
  }
})

test('carryChain da los mismos pasos con un gasto extranjero, aun anterior a todo', () => {
  const rows = fiscalRows()
  const ext = [extranjero('999'), extranjero('30', { issued: '2026-08-01' })]
  for (const opening of [null, { mes: '2026-10', monto: '50' }])
    assert.deepEqual(
      carryChain([...rows, ...ext], new Map(), opening, '2026-12').steps,
      carryChain(rows, new Map(), opening, '2026-12').steps,
    )
})

test('isrClose ignora los gastos extranjeros', () => {
  const rows = fiscalRows()
  assert.deepEqual(
    isrClose([...rows, extranjero('999'), extranjero('50', { currency: 'USD' })], '2026-11'),
    isrClose(rows, '2026-11'),
  )
})

test('rereadPayment no relee un gasto extranjero', () => {
  assert.equal(rereadPayment(extranjero('100')), false)
  assert.equal(rereadPayment(extranjero('100', { paymentMethod: undefined })), false)
})
