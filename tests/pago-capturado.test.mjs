// "Anotar lo de mi próximo pago": la cifra real del banco por periodo de tarjeta
// (`Cuenta.pagosCapturados`) y cómo cambia "Pagar ~$X". Datos falsos.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  readFinanzas, conPagoCapturado, sinPagoCapturado, editarCuenta, pierdeHistorial, CuentaBorrada,
} from '../src/finanzas.ts'
import { aPagarEstimado, proximosPagos } from '../src/tarjetas.ts'

const M = 1000000n
const base = () => ({
  cuentas: [
    { id: 'n', nombre: 'Débito Demo', institucion: 'Nu', tipo: 'cuenta', saldos: [] },
    { id: 't', nombre: 'Crédito Demo', institucion: 'Nu', tipo: 'tarjeta', corte: 15, limite: 25, saldos: [] },
  ],
})
const tarjetaDe = (f) => f.cuentas.find((c) => c.id === 't')
const pago = (o = {}) => ({ corte: '2027-01', fecha: '2026-12-18', monto: '2505.36', ...o })

// ---- Modelo: prefs.finanzas

test('readFinanzas conserva los pagos capturados válidos de una tarjeta, ordenados por corte', () => {
  const f = readFinanzas({ cuentas: [
    { id: 't', nombre: 'Crédito', institucion: 'Nu', tipo: 'tarjeta', saldos: [], pagosCapturados: [
      { corte: '2027-01', fecha: '2026-12-18', monto: '2505.36', capturado: '2026-12-18T18:00:00.000Z' },
      { corte: '2026-12', fecha: '2026-12-20', monto: '0' },
    ] },
  ] })
  assert.deepEqual(f.cuentas[0].pagosCapturados, [
    { corte: '2026-12', fecha: '2026-12-20', monto: '0' },
    { corte: '2027-01', fecha: '2026-12-18', monto: '2505.36', capturado: '2026-12-18T18:00:00.000Z' },
  ])
})

test('readFinanzas descarta pagos capturados malos, deja el último de cada corte y no los lee fuera de tarjetas', () => {
  const f = readFinanzas({ cuentas: [
    { id: 't', nombre: 'Crédito', institucion: 'Nu', tipo: 'tarjeta', saldos: [], pagosCapturados: [
      { corte: '2027-13', fecha: '2026-12-18', monto: '1' },
      { corte: '2027-01', fecha: '2026-02-30', monto: '1' },
      { corte: '2027-01', fecha: '2026-12-18', monto: '-1' },
      { corte: '2027-01', fecha: '2026-12-18', monto: '1,000' },
      { corte: '2027-01', fecha: '2026-12-18', monto: 5 },
      { corte: '2027-01', fecha: '2026-12-18' },
      null,
      'x',
      { corte: '2027-02', fecha: '2026-12-18', monto: '10', capturado: 'ayer' },
      { corte: '2027-03', fecha: '2026-12-18', monto: '20' },
      { corte: '2027-03', fecha: '2026-12-19', monto: '30' },
    ] },
    { id: 'k', nombre: 'Cuenta', institucion: 'Nu', tipo: 'cuenta', saldos: [], pagosCapturados: [pago()] },
    { id: 'v', nombre: 'Vacía', institucion: 'Nu', tipo: 'tarjeta', saldos: [], pagosCapturados: 'x' },
  ] })
  const [t, k, v] = f.cuentas
  // Una hora de captura que no es un instante se descarta; el pago se queda.
  assert.deepEqual(t.pagosCapturados, [
    { corte: '2027-02', fecha: '2026-12-18', monto: '10' },
    { corte: '2027-03', fecha: '2026-12-19', monto: '30' },
  ])
  assert.equal('pagosCapturados' in k, false)
  assert.equal('pagosCapturados' in v, false)
})

test('readFinanzas recorta a 24 pagos capturados: se van los cortes más viejos', () => {
  const pagos = Array.from({ length: 30 }, (_, i) => {
    const y = 2025 + Math.floor(i / 12)
    return { corte: `${y}-${String((i % 12) + 1).padStart(2, '0')}`, fecha: `${y}-01-01`, monto: String(i) }
  }).reverse()
  const [t] = readFinanzas({ cuentas: [{ id: 't', nombre: 'C', institucion: 'Nu', tipo: 'tarjeta', saldos: [], pagosCapturados: pagos }] }).cuentas
  assert.equal(t.pagosCapturados.length, 24)
  assert.equal(t.pagosCapturados[0].corte, '2025-07')
  assert.equal(t.pagosCapturados[23].corte, '2027-06')
})

test('conPagoCapturado normaliza el monto y guarda la hora solo si la fecha es hoy en México', () => {
  const f = conPagoCapturado(base(), 't', pago({ monto: '$2,505.36' }), '2026-12-18T18:00:00.000Z')
  assert.deepEqual(tarjetaDe(f).pagosCapturados, [{ ...pago(), capturado: '2026-12-18T18:00:00.000Z' }])
  // 05:00 UTC del 19 todavía es el 18 en México (UTC−6).
  assert.equal(tarjetaDe(conPagoCapturado(base(), 't', pago(), '2026-12-19T05:00:00.000Z')).pagosCapturados[0].capturado, '2026-12-19T05:00:00.000Z')
  // 07:00 UTC del 19 ya es el 19: la fecha no es la de hoy, sin hora.
  assert.deepEqual(tarjetaDe(conPagoCapturado(base(), 't', pago(), '2026-12-19T07:00:00.000Z')).pagosCapturados, [pago()])
  assert.deepEqual(tarjetaDe(conPagoCapturado(base(), 't', pago())).pagosCapturados, [pago()])
  assert.equal(base().cuentas[1].pagosCapturados, undefined) // no muta
})

test('conPagoCapturado reemplaza el mismo corte, ordena por corte y se queda con 24', () => {
  let f = conPagoCapturado(base(), 't', pago())
  f = conPagoCapturado(f, 't', pago({ corte: '2026-12', fecha: '2026-12-16', monto: '900' }))
  f = conPagoCapturado(f, 't', pago({ monto: '2600' }))
  assert.deepEqual(tarjetaDe(f).pagosCapturados, [
    { corte: '2026-12', fecha: '2026-12-16', monto: '900' },
    pago({ monto: '2600' }),
  ])
  let g = base()
  for (let i = 0; i < 25; i++) {
    const y = 2025 + Math.floor(i / 12)
    g = conPagoCapturado(g, 't', pago({ corte: `${y}-${String((i % 12) + 1).padStart(2, '0')}` }))
  }
  const cortes = tarjetaDe(g).pagosCapturados.map((p) => p.corte)
  assert.equal(cortes.length, 24)
  assert.equal(cortes[0], '2025-02')
  assert.equal(cortes[23], '2027-01')
})

test('conPagoCapturado y sinPagoCapturado: tarjeta borrada, monto inválido y solo tarjetas', () => {
  assert.throws(() => conPagoCapturado(base(), 'z', pago()), CuentaBorrada)
  assert.throws(() => sinPagoCapturado(base(), 'z', '2027-01'), CuentaBorrada)
  for (const monto of ['abc', '', '  ', '-5', '1,5'])
    assert.throws(
      () => conPagoCapturado(base(), 't', pago({ monto })),
      { message: 'El próximo pago de Crédito Demo debe ser un número sin signo con hasta 2 decimales, como 1,000.50.' },
      monto,
    )
  assert.throws(() => conPagoCapturado(base(), 'n', pago()), /solo de tarjetas/)
  assert.throws(() => conPagoCapturado(base(), 't', pago({ corte: '2027-13' })), /no es válido/)
  assert.throws(() => conPagoCapturado(base(), 't', pago({ fecha: '2026-02-30' })), /no es válida/)
  const f = conPagoCapturado(conPagoCapturado(base(), 't', pago()), 't', pago({ corte: '2027-02' }))
  assert.deepEqual(tarjetaDe(sinPagoCapturado(f, 't', '2027-01')).pagosCapturados, [pago({ corte: '2027-02' })])
  // Sin ninguno, la clave desaparece; quitar un corte que no está no cambia nada.
  assert.equal('pagosCapturados' in tarjetaDe(sinPagoCapturado(conPagoCapturado(base(), 't', pago()), 't', '2027-01')), false)
  assert.deepEqual(tarjetaDe(sinPagoCapturado(f, 't', '2030-01')).pagosCapturados, tarjetaDe(f).pagosCapturados)
})

test('editar la tarjeta conserva sus pagos capturados; cambiarla de tipo los borra', () => {
  const f = conPagoCapturado(base(), 't', pago())
  const g = editarCuenta(f, 't', { nombre: 'Crédito Nu', institucion: 'Nu', tipo: 'tarjeta', corte: 10, limite: 20 })
  assert.deepEqual(tarjetaDe(g).pagosCapturados, [pago()])
  assert.equal(pierdeHistorial(tarjetaDe(f), 'cuenta'), true)
  assert.equal(pierdeHistorial(tarjetaDe(f), 'tarjeta'), false)
  const h = editarCuenta(f, 't', { nombre: 'Crédito Demo', institucion: 'Nu', tipo: 'cuenta' })
  assert.equal('pagosCapturados' in tarjetaDe(h), false)
})

// ---- Cálculo: "Pagar ~$X"

const tarjeta = (o = {}) => ({
  id: 't', nombre: 'Crédito Demo', institucion: 'Nu', tipo: 'tarjeta', terminacion: '1234', corte: 15, limite: 25, saldos: [], ...o,
})
let n = 0
const mov = (o) => ({
  id: o.id ?? 'm' + n++, fecha: '2026-12-01', banco: 'Nu', tipo: 'gasto', monto: 100n * M,
  comercio: 'X', terminacion: '1234', categoria: 'Otros', origen: 'lector', texto: '', nota: '',
  medio: 'tarjeta', clase: 'compra', ...o,
})
const recibimos = (fecha, monto) =>
  mov({ fecha, monto, tipo: 'traspaso', clase: 'pagoTarjeta', medio: 'tarjeta', terminacion: '', comercio: '' })
// Periodo por pagar con hoy 2026-12-20: del 16 nov al 15 dic, se paga el 25 dic.
const HOY = '2026-12-20'
const msi = { id: 'k', concepto: 'Silla', monto: '600.00', meses: 3, fecha: '2026-10-01', primerMes: '2026-12' }
const movs = () => [
  mov({ id: 'antes', fecha: '2026-12-01', monto: 100n * M }),
  mov({ id: 'mismo-antes', fecha: '2026-12-10', monto: 10n * M, instante: Date.parse('2026-12-10T17:00:00Z') }),
  mov({ id: 'mismo-despues', fecha: '2026-12-10', monto: 20n * M, instante: Date.parse('2026-12-10T19:00:00Z') }),
  mov({ id: 'despues', fecha: '2026-12-12', monto: 30n * M }),
  mov({ id: 'otro-periodo', fecha: '2026-12-16', monto: 40n * M }),
  recibimos('2026-12-18', 50n * M),
]

test('sin captura del corte, aPagarEstimado no cambia y dice que no hay captura', () => {
  const r = aPagarEstimado(tarjeta({ msi: [msi] }), movs(), HOY, true)
  assert.equal(r.periodo.hasta, '2026-12-15')
  assert.equal(r.monto, (100n + 10n + 20n + 30n + 200n - 50n) * M)
  assert.equal(r.capturado, null)
  assert.equal(r.sinAviso, null)
  // Una captura de otro corte no aplica.
  const otro = aPagarEstimado(tarjeta({ msi: [msi], pagosCapturados: [pago({ corte: '2026-11', fecha: '2026-11-10', monto: '5000' })] }), movs(), HOY, true)
  assert.deepEqual(otro, r)
})

test('captura antes del corte: lo anotado + avisos posteriores + mensualidades − pagos', () => {
  const c = { corte: '2026-12', fecha: '2026-12-10', monto: '1000.00', capturado: '2026-12-10T18:00:00.000Z' }
  const r = aPagarEstimado(tarjeta({ msi: [msi], pagosCapturados: [c] }), movs(), HOY, true)
  // Con hora: el aviso de las 11:00 ya estaba en lo anotado; el de las 13:00, no.
  assert.equal(r.monto, (1000n + 20n + 30n + 200n - 50n) * M)
  assert.equal(r.avisos, 2)
  assert.equal(r.meses, 200n * M)
  assert.equal(r.pagado, 50n * M)
  assert.deepEqual(r.capturado, c)
  assert.equal(r.sinAviso, null)
  // Sin hora: ningún aviso del mismo día cuenta.
  const { capturado: _, ...sinHora } = c
  const s = aPagarEstimado(tarjeta({ msi: [msi], pagosCapturados: [sinHora] }), movs(), HOY, true)
  assert.equal(s.monto, (1000n + 30n + 200n - 50n) * M)
  assert.equal(s.avisos, 1)
  // Anotado el día del corte sigue siendo "lo que llevas".
  const corte = aPagarEstimado(tarjeta({ pagosCapturados: [{ corte: '2026-12', fecha: '2026-12-15', monto: '700' }] }), movs(), HOY, true)
  assert.equal(corte.monto, (700n - 50n) * M)
  assert.equal(corte.sinAviso, null)
})

test('captura antes del corte: una MSI sin ligar solo se salta si su aviso es posterior a lo anotado', () => {
  const tele = { id: 'tv', concepto: 'Tele', monto: '1200.00', meses: 6, fecha: '2026-12-05', primerMes: '2026-12' }
  const c = { corte: '2026-12', fecha: '2026-12-08', monto: '1500' }
  // Su aviso llegó antes de anotar: ya está en lo anotado, la mensualidad se suma.
  const antes = aPagarEstimado(tarjeta({ msi: [tele], pagosCapturados: [c] }), [mov({ fecha: '2026-12-05', monto: 1200n * M })], HOY, true)
  assert.equal(antes.monto, (1500n + 200n) * M)
  assert.deepEqual(antes.sinLigar, [])
  // Su aviso es posterior: se suma completo y se pide ligarlo.
  const despues = aPagarEstimado(tarjeta({ msi: [{ ...tele, fecha: '2026-12-09' }], pagosCapturados: [c] }), [mov({ fecha: '2026-12-09', monto: 1200n * M })], HOY, true)
  assert.equal(despues.monto, (1500n + 1200n) * M)
  assert.equal(despues.sinLigar.length, 1)
})

test('captura después del corte: es el pago del estado de cuenta, menos los pagos hechos', () => {
  const c = { corte: '2026-12', fecha: '2026-12-17', monto: '1500.00' }
  const r = aPagarEstimado(tarjeta({ msi: [msi], pagosCapturados: [c] }), movs(), HOY, true)
  assert.equal(r.monto, (1500n - 50n) * M)
  assert.equal(r.avisos, 0)
  assert.equal(r.meses, 0n)
  assert.deepEqual(r.sinLigar, [])
  assert.deepEqual(r.capturado, c)
  // Lo que el banco cobra de más que los avisos y las mensualidades registradas.
  assert.equal(r.sinAviso, (1500n - (100n + 10n + 20n + 30n) - 200n) * M)
  // Nunca debajo de 0.
  const poco = aPagarEstimado(tarjeta({ msi: [msi], pagosCapturados: [{ ...c, monto: '30' }] }), movs(), HOY, true)
  assert.equal(poco.monto, 0n)
  assert.equal(poco.sinAviso, null)
})

test('sinAviso: null si no queda nada sin aviso o si no hubo compras con aviso de la tarjeta', () => {
  const c = { corte: '2026-12', fecha: '2026-12-17', monto: '360.00' }
  // 160 de avisos + 200 de mensualidad = 360: nada sin aviso.
  assert.equal(aPagarEstimado(tarjeta({ msi: [msi], pagosCapturados: [c] }), movs(), HOY, true).sinAviso, null)
  // Solo el pago y una compra de otra tarjeta: no hay con qué comparar.
  const sin = [recibimos('2026-12-18', 50n * M), mov({ fecha: '2026-12-05', terminacion: '9999' })]
  const r = aPagarEstimado(tarjeta({ msi: [msi], pagosCapturados: [{ ...c, monto: '5000' }] }), sin, HOY, true)
  assert.equal(r.sinAviso, null)
  assert.equal(r.monto, (5000n - 50n) * M)
  // Un aviso ligado a una MSI no cuenta como compra con aviso.
  const ligada = { ...msi, fecha: '2026-12-02', movimientoId: 'l' }
  const l = aPagarEstimado(tarjeta({ msi: [ligada], pagosCapturados: [{ ...c, monto: '5000' }] }), [mov({ id: 'l', fecha: '2026-12-02', monto: 600n * M })], HOY, true)
  assert.equal(l.sinAviso, null)
})

test('ejemplo: con primer corte, lo anotado hoy más una compra después', () => {
  const t = tarjeta({ corte: 15, limite: 25, primerCorte: '2027-01', pagosCapturados: [pago()] })
  const r = aPagarEstimado(t, [mov({ fecha: '2026-12-20', monto: 100n * M })], '2026-12-18', true)
  assert.equal(r.periodo.fechaLimite, '2027-01-25')
  assert.equal(r.monto, 2605_360000n)
  assert.deepEqual(r.capturado, pago())
  assert.equal(r.sinAviso, null)
})

test('proximosPagos dice si el monto es capturado o estimado y pasa la captura', () => {
  const despues = { corte: '2026-12', fecha: '2026-12-17', monto: '1500.00' }
  const est = (t, ms = movs()) => proximosPagos([t], ms, HOY)[0]
  // Después del corte y sin pagos que restar: capturado, exacto.
  const sinPagos = movs().filter((m) => m.tipo === 'gasto')
  const a = est(tarjeta({ msi: [msi], pagosCapturados: [despues] }), sinPagos)
  assert.equal(a.estado, 'capturado')
  assert.equal(a.monto, 1500n * M)
  assert.deepEqual(a.capturado, despues)
  assert.equal(a.sinAviso, (1500n - 160n - 200n) * M)
  // Con un pago restado ya es estimado.
  assert.equal(est(tarjeta({ msi: [msi], pagosCapturados: [despues] })).estado, 'estimado')
  // Antes del corte, siempre estimado.
  assert.equal(est(tarjeta({ pagosCapturados: [{ ...despues, fecha: '2026-12-10' }] }), sinPagos).estado, 'estimado')
  // Sin captura, estimado y sin captura.
  const b = est(tarjeta())
  assert.equal(b.estado, 'estimado')
  assert.equal(b.capturado, null)
  assert.equal(b.sinAviso, null)
})

test('ayudaAnotarPago: antes del corte pide lo que llevas; después, el pago del estado de cuenta', async () => {
  const { ayudaAnotarPago, periodoPorPagar } = await import('../src/tarjetas.ts')
  const t = tarjeta()
  const periodo = periodoPorPagar(t, '2026-12-10')
  assert.equal(periodo.hasta, '2026-12-15')
  const llevas = 'Anota lo que llevas gastado en este periodo según tu banco. Las compras que lleguen con aviso después de hoy se suman.'
  assert.equal(ayudaAnotarPago(periodo, '2026-12-10'), llevas)
  assert.equal(ayudaAnotarPago(periodo, '2026-12-15'), llevas)
  assert.equal(
    ayudaAnotarPago(periodo, '2026-12-16'),
    'Anota el «pago para no generar intereses» de tu estado de cuenta. Ya incluye tus mensualidades a meses.',
  )
})
