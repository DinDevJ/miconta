import test from 'node:test'
import assert from 'node:assert/strict'
import {
  daysLeft,
  favorSiguiente,
  fechaLarga,
  formaPagoSat,
  recordatorioCeros,
  pendientesSat,
  dueLabel,
  dueMonth,
  lastMonths,
  mesMenos,
  leftOutNote,
  monthSeries,
  pagoMotivo,
  platformSplit,
  recent,
  setupSteps,
} from '../src/inicio.ts'
import { readSettings } from '../src/settings.ts'

let n = 0
function row(direction, issued, o = {}) {
  n++
  return {
    id: o.id ?? 'id' + String(n).padStart(3, '0'),
    issued,
    direction,
    payment: 'cobrada',
    details: {
      uuid: 'U' + n,
      issued,
      total: o.total ?? '1160',
      currency: o.currency ?? 'MXN',
      cfdiType: o.cfdiType ?? 'I',
      issuer: { name: 'Emisor', rfc: '' },
      receiver: { name: 'Receptor', rfc: '' },
      lines: [],
      platform: o.platform ?? 'Janua',
      category: '',
      general: false,
      attachments: [],
      ...('vat' in o ? { vat: o.vat } : { vat: '160' }),
      vatWithheld: o.vatWithheld ?? '0',
      isr: o.isr ?? '0',
      ...(o.exchangeRate ? { exchangeRate: o.exchangeRate } : {}),
      ...(o.cancelada ? { cancelada: { fecha: issued } } : {}),
    },
  }
}

test('mes del próximo pago', () => {
  assert.equal(dueMonth('2026-12-17'), '2026-11')
  assert.equal(dueMonth('2026-12-18'), '2026-12')
  assert.equal(dueMonth('2027-01-05'), '2026-12')
  assert.equal(dueMonth('2027-01-18'), '2027-01')
})

test('fecha límite', () => {
  assert.equal(
    dueLabel('2026-11'),
    '17 de diciembre de 2026 (si es inhábil, el siguiente día hábil)',
  )
  assert.equal(dueLabel('2026-11', { dueDate: '2026-12-17' }), '17 de diciembre de 2026')
  assert.equal(
    dueLabel('2026-12'),
    '17 de enero de 2027 (si es inhábil, el siguiente día hábil)',
  )
  assert.equal(dueLabel('2026-11', { dueDate: '' }), dueLabel('2026-11'))
  assert.equal(daysLeft('2026-12-15', '2026-12-17'), 2)
  assert.equal(daysLeft('2026-12-31', '2027-01-17'), 17)
  assert.equal(daysLeft('2026-12-18', '2026-12-17'), -1)
})

test('pasos con configuración vacía', () => {
  const p = setupSteps(readSettings({}))
  assert.deepEqual(
    p.map((x) => [x.id, x.done, x.optional]),
    [
      ['rfc', false, false],
      ['regimen', false, false],
      ['alta', false, false],
      ['saldo', false, false],
      ['muse', false, true],
    ],
  )
  assert.ok(p.every((x) => x.label.length > 0))
})

test('pasos completos', () => {
  const p = setupSteps(
    readSettings({
      rfc: 'xaxx010101000',
      regimen: '626',
      fechaAlta: '2026-05-01',
      saldoInicial: { mes: '2026-04', monto: '120.50' },
      apiToken: { hash: 'h', creado: '2026-06-01' },
    }),
  )
  assert.ok(p.every((x) => x.done))
})

test('RFC inválido no cuenta como listo', () => {
  const p = setupSteps(readSettings({ rfc: 'ABC' }))
  assert.equal(p.find((x) => x.id === 'rfc').done, false)
})

test('saldo inicial en cero cuenta como capturado', () => {
  const p = setupSteps(readSettings({ saldoInicial: { mes: '2026-05', monto: '0' } }))
  assert.equal(p.find((x) => x.id === 'saldo').done, true)
})

test('excluye moneda sin tipo de cambio', () => {
  const rows = [
    row('venta', '2026-12-03', { total: '1160', vat: '160' }),
    row('venta', '2026-12-04', { total: '100', vat: '0', currency: 'USD' }),
    row('compra', '2026-12-05', { total: '580', vat: '80', cancelada: true }),
  ]
  const { series, excluded } = monthSeries(rows, ['2026-12'])
  assert.deepEqual(series[0], { month: '2026-12', ventas: 1000, compras: 0 })
  assert.equal(excluded, 1)
})

test('nota de crédito resta', () => {
  const rows = [
    row('venta', '2026-12-03', { total: '1160', vat: '160' }),
    row('venta', '2026-12-08', { total: '116', vat: '16', cfdiType: 'E' }),
  ]
  assert.equal(monthSeries(rows, ['2026-12']).series[0].ventas, 900)
})

test('serie por mes de emisión, en MXN con tipo de cambio y retenciones', () => {
  const rows = [
    row('venta', '2026-11-30', {
      total: '100',
      vat: '16',
      vatWithheld: '10.67',
      isr: '1.25',
      currency: 'USD',
      exchangeRate: '17.5',
    }),
    row('compra', '2026-12-01', { total: '580', vat: '80' }),
    row('compra', '2026-10-01', { total: '580', vat: '80' }),
  ]
  const { series, excluded } = monthSeries(rows, ['2026-11', '2026-12'])
  // (100 − 16 + 10.67 + 1.25) × 17.5 = 1678.60
  assert.deepEqual(series, [
    { month: '2026-11', ventas: 1678.6, compras: 0 },
    { month: '2026-12', ventas: 0, compras: 500 },
  ])
  assert.equal(excluded, 0)
})

test('impuesto pendiente (vacío) no se suma y se cuenta aparte', () => {
  const rows = [
    row('venta', '2026-12-03', { total: '1160', vat: undefined }),
    row('compra', '2026-12-04', { total: '580', vat: '80', isr: '' }),
    row('venta', '2026-12-05', { total: '1160', vat: '160' }),
    row('venta', '2026-12-06', { total: '100', vat: undefined, currency: 'USD' }),
  ]
  const r = monthSeries(rows, ['2026-12'])
  assert.deepEqual(r.series[0], { month: '2026-12', ventas: 1000, compras: 0 })
  assert.equal(r.pending, 2)
  assert.equal(r.excluded, 1)
})

test('impuesto en cero sí cuenta (sin impuesto)', () => {
  const rows = [row('compra', '2026-12-03', { total: '500', vat: '0', vatWithheld: '0', isr: '0' })]
  assert.equal(monthSeries(rows, ['2026-12']).series[0].compras, 500)
})

test('ventas por plataforma sin IVA, descendente', () => {
  const rows = [
    row('venta', '2026-12-03', { total: '1160', vat: '160', platform: 'Janua' }),
    row('venta', '2026-12-04', { total: '3480', vat: '480', platform: 'Tornofit' }),
    row('venta', '2026-12-05', { total: '116', vat: '16', cfdiType: 'E', platform: 'Janua' }),
    row('venta', '2026-12-06', { total: '9999', vat: '0', platform: 'Otra', cancelada: true }),
    row('venta', '2026-12-07', { total: '50', vat: '0', platform: 'Otra', currency: 'USD' }),
    row('compra', '2026-12-08', { total: '1160', vat: '160', platform: 'Amazon' }),
  ]
  rows.push(row('venta', '2026-12-09', { total: '70', vat: undefined, platform: 'Otra' }))
  assert.deepEqual(platformSplit(rows), {
    platforms: [
      { name: 'Tornofit', amount: 3000, share: 3000 / 3900 },
      { name: 'Janua', amount: 900, share: 900 / 3900 },
    ],
    excluded: 1,
    pending: 1,
  })
})

test('movimientos recientes por fecha de emisión y luego id', () => {
  const rows = [
    row('venta', '2026-12-03', { id: 'b' }),
    row('compra', '2026-12-09', { id: 'c' }),
    row('venta', '2026-12-03', { id: 'a' }),
    row('venta', '2026-12-01', { id: 'd' }),
  ]
  assert.deepEqual(recent(rows, 3).map((e) => e.id), ['c', 'a', 'b'])
  assert.equal(recent(rows, 10).length, 4)
  assert.equal(rows[0].id, 'b')
})

test('últimos meses cruzan el año', () => {
  assert.deepEqual(lastMonths('2027-02', 6), [
    '2026-09',
    '2026-10',
    '2026-11',
    '2026-12',
    '2027-01',
    '2027-02',
  ])
})

test('notas de facturas fuera de la gráfica', () => {
  assert.deepEqual(leftOutNote(0, 0), [])
  assert.deepEqual(leftOutNote(1, 2), [
    '1 factura en otra moneda sin tipo de cambio no se incluye',
    '2 facturas con impuestos pendientes no se incluyen',
  ])
})

// A foreign expense: a purchase without a Mexican CFDI, outside every tax figure.
function extranjero(total, o = {}) {
  const e = row('compra', o.issued ?? '2026-12-03', { total, vat: '0', platform: 'Otra', ...o })
  return { ...e, details: { ...e.details, noAcreditable: true, paidOn: e.issued, extranjero: true } }
}

test('monthSeries y platformSplit dan lo mismo con gastos extranjeros', () => {
  const rows = [
    row('venta', '2026-12-01', { total: '1160', vat: '160' }),
    row('compra', '2026-12-02', { total: '580', vat: '80' }),
    row('venta', '2026-11-20', { total: '116', vat: '16', platform: 'Tornofit' }),
  ]
  const ext = [
    extranjero('999'),
    extranjero('50', { currency: 'USD' }),
    extranjero('70', { issued: '2026-11-04', vat: '' }),
  ]
  const months = ['2026-11', '2026-12']
  assert.deepEqual(monthSeries([...rows, ...ext], months), monthSeries(rows, months))
  assert.deepEqual(platformSplit([...rows, ...ext]), platformSplit(rows))
})

test('motivo del próximo pago: antes del alta, cargando, error o sin datos', () => {
  const base = { month: '2026-04', fechaAlta: '', state: 'listo', empty: null }
  assert.equal(pagoMotivo(base), null)
  assert.equal(
    pagoMotivo({ ...base, fechaAlta: '2026-05-01', state: 'error' }),
    'Tu fecha de inicio de actividades es el 1 de mayo de 2026; no hay pago de abril.',
  )
  assert.equal(pagoMotivo({ ...base, fechaAlta: '2026-04-20' }), null)
  assert.equal(pagoMotivo({ ...base, state: 'cargando', empty: 'x' }), 'Calculando…')
  assert.equal(pagoMotivo({ ...base, state: 'error' }), 'No se pudo calcular')
  assert.equal(pagoMotivo({ ...base, empty: 'No hay datos para este mes.' }), 'No hay datos para este mes.')
})

test('mesMenos cruza años', () => {
  assert.equal(mesMenos('2026-12', 12), '2025-12')
  assert.equal(mesMenos('2027-01', 1), '2026-12')
})

test('fechaLarga da el día de la semana sin coma', () => {
  assert.equal(fechaLarga('2026-12-17'), 'jueves 17 de diciembre de 2026')
})

// Resumen mínimo de `saldoSummary` para decidir la forma de la tarjeta del SAT.
const resumen = (o = {}) => ({
  total: 125000000n,
  isr: 0n,
  paid: false,
  paidIncomplete: false,
  declared: false,
  parts: ['IVA $1,250.00 MXN', 'ISR $0.00 MXN'],
  ...o,
})
const forma = (o = {}) =>
  formaPagoSat({
    reason: null,
    beforeAlta: false,
    left: 20,
    resico: true,
    summary: resumen(),
    ...o,
  })

test('tarjeta del SAT: pagada (con fecha y folio) es «al corriente»', () => {
  assert.equal(forma({ summary: resumen({ paid: true, declared: true }) }), 'alCorriente')
  // Pagada aunque ya pasó la fecha límite.
  assert.equal(forma({ left: -3, summary: resumen({ paid: true, declared: true }) }), 'alCorriente')
})

test('tarjeta del SAT: pagada sin fecha o folio sigue grande', () => {
  assert.equal(forma({ summary: resumen({ paidIncomplete: true, declared: true }) }), 'grande')
  assert.equal(
    forma({ summary: resumen({ total: 0n, paidIncomplete: true, declared: true }) }),
    'grande',
  )
})

test('tarjeta del SAT: $0 por pagar es «al corriente» si no ha vencido o ya se declaró', () => {
  assert.equal(forma({ summary: resumen({ total: 0n }) }), 'alCorriente')
  assert.equal(forma({ left: 0, summary: resumen({ total: 0n }) }), 'alCorriente')
  // Vencido sin acuse: falta presentar la declaración en ceros.
  assert.equal(forma({ left: -1, summary: resumen({ total: 0n }) }), 'grande')
  assert.equal(forma({ left: -1, summary: resumen({ total: 0n, declared: true }) }), 'alCorriente')
})

test('tarjeta del SAT: algo por pagar, pendiente, cargando, error o antes del alta es grande', () => {
  assert.equal(forma(), 'grande')
  assert.equal(forma({ summary: resumen({ total: null }) }), 'grande')
  assert.equal(forma({ reason: 'Calculando…', summary: resumen({ total: 0n }) }), 'grande')
  assert.equal(forma({ reason: 'No se pudo calcular', summary: resumen({ total: 0n }) }), 'grande')
  assert.equal(
    forma({ beforeAlta: true, reason: 'antes', summary: resumen({ paid: true }) }),
    'grande',
  )
})
test('tarjeta del SAT: $0 sin régimen 626 o sin ISR calculado sigue grande', () => {
  // Sin RESICO el total es solo IVA y el ISR queda sin calcular.
  assert.equal(
    forma({
      resico: false,
      summary: resumen({ total: 0n, isr: null, parts: ['IVA $0.00 MXN', 'ISR sin calcular'] }),
    }),
    'grande',
  )
  assert.equal(forma({ summary: resumen({ total: 0n, isr: null }) }), 'grande')
  // Declarado en ceros: el acuse manda aunque no haya régimen.
  assert.equal(
    forma({ resico: false, summary: resumen({ total: 0n, isr: null, declared: true }) }),
    'alCorriente',
  )
})

test('tarjeta del SAT: $0 con facturas fuera del cálculo sigue grande', () => {
  assert.equal(
    forma({
      summary: resumen({ total: 0n, parts: ['IVA $0.00 MXN', 'ISR $0.00 MXN', 'faltan datos'] }),
    }),
    'grande',
  )
  assert.equal(
    forma({ summary: resumen({ total: 0n, parts: ['IVA pendiente', 'ISR $0.00 MXN'] }) }),
    'grande',
  )
})

test('pendientesSat toma lo que falta capturar', () => {
  assert.deepEqual(
    pendientesSat([
      'IVA a favor para enero $10.00 MXN',
      'provisional',
      'Captura tu saldo a favor inicial',
    ]),
    ['Captura tu saldo a favor inicial'],
  )
  assert.deepEqual(
    pendientesSat(['IVA $0.00 MXN', 'declarado', 'completa el saldo a favor del acuse']),
    ['completa el saldo a favor del acuse'],
  )
  assert.deepEqual(pendientesSat(['IVA $0.00 MXN']), [])
})

test('favorSiguiente toma solo el IVA a favor para el mes siguiente', () => {
  assert.equal(
    favorSiguiente(['IVA a favor para enero $1,234.56 MXN', 'ISR $0.00 MXN', 'provisional']),
    'IVA a favor para enero $1,234.56 MXN',
  )
  assert.equal(favorSiguiente(['IVA $800.00 MXN', 'saldo a favor de noviembre $10.00 MXN']), null)
  assert.equal(favorSiguiente([]), null)
})

test('recordatorioCeros: un mes terminado en $0 sin acuse pide presentar la declaración en ceros', () => {
  const base = { paid: false, declared: false, provisional: false, total: 0n }
  assert.equal(
    recordatorioCeros('2026-11', undefined, base),
    'Presenta la declaración en ceros antes del 17 de diciembre de 2026 (si es inhábil, el siguiente día hábil)',
  )
  assert.equal(
    recordatorioCeros('2026-11', { dueDate: '2026-12-18' }, base),
    'Presenta la declaración en ceros antes del 18 de diciembre de 2026',
  )
  assert.equal(recordatorioCeros('2026-11', undefined, { ...base, declared: true }), null)
  assert.equal(recordatorioCeros('2026-11', undefined, { ...base, paid: true }), null)
  assert.equal(recordatorioCeros('2026-12', undefined, { ...base, provisional: true }), null)
  assert.equal(recordatorioCeros('2026-11', undefined, { ...base, total: 10n }), null)
})
