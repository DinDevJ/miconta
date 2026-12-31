import test from 'node:test'
import assert from 'node:assert/strict'
import { estadoAvisos } from '../src/sobres.ts'
import { reparto, liquidez, sobresDelMes, chipVencimiento } from '../src/sobres.ts'
import { conReparto } from '../src/finanzas.ts'

const M = 1000000n
const regla = [
  { cuentaId: 'a', porcentaje: 15 },
  { cuentaId: 'b', porcentaje: 25 },
  { cuentaId: 'c', porcentaje: 60 },
]

test('reparto divide lo que queda después de impuestos', () => {
  const r = reparto(10000n * M, 1000n * M, regla)
  assert.equal(r.aRepartir, 9000n * M)
  assert.deepEqual(r.porCuenta, [
    { cuentaId: 'a', monto: 1350n * M },
    { cuentaId: 'b', monto: 2250n * M },
    { cuentaId: 'c', monto: 5400n * M },
  ])
})

test('reparto: impuestos mayores que la base no dejan nada', () => {
  const r = reparto(1000n * M, 1500n * M, regla)
  assert.equal(r.aRepartir, 0n)
  assert.ok(r.porCuenta.every((x) => x.monto === 0n))
})

test('reparto redondea al centavo y el último absorbe la diferencia', () => {
  const r = reparto(1000n * M, 0n, [
    { cuentaId: 'a', porcentaje: 33 },
    { cuentaId: 'b', porcentaje: 33 },
    { cuentaId: 'c', porcentaje: 34 },
  ])
  assert.equal(r.porCuenta[0].monto, 330n * M)
  const r2 = reparto(100_010000n, 0n, [{ cuentaId: 'a', porcentaje: 33 }, { cuentaId: 'b', porcentaje: 67 }])
  // 100.01 * 33% = 33.0033 -> 33.00
  assert.equal(r2.porCuenta[0].monto, 33_000000n)
  assert.equal(r2.porCuenta[1].monto, 67_010000n)
  assert.equal(r2.porCuenta.reduce((s, x) => s + x.monto, 0n), r2.aRepartir)
})

test('liquidez compara lo asignado con las tarjetas', () => {
  assert.deepEqual(liquidez(5000n * M, 5000n * M), { monto: 0n, tono: 'En ceros' })
  assert.deepEqual(liquidez(5000n * M, 6000n * M), { monto: -1000n * M, tono: 'Falta dinero' })
  assert.deepEqual(liquidez(6000n * M, 5000n * M), { monto: 1000n * M, tono: 'Sobra dinero' })
})

const cta = (id, o = {}) => ({ id, nombre: 'Cuenta ' + id, institucion: '', tipo: 'cuenta', saldos: [], ...o })
const tarj = (id, o = {}) => cta(id, { tipo: 'tarjeta', institucion: 'Nu', terminacion: '1234', corte: 13, limite: 3, ...o })
const mov = (o) => ({
  id: 'm' + Math.random(), fecha: '2026-12-05', banco: 'Nu', tipo: 'gasto', monto: 100n * M,
  comercio: 'X', terminacion: '1234', categoria: 'Otros', origen: 'lector', texto: '', nota: '',
  medio: 'tarjeta', clase: 'compra', ...o,
})
const base = {
  cuentas: [cta('op', { operacion: true }), cta('ah')],
  reparto: [{ cuentaId: 'op', porcentaje: 60 }, { cuentaId: 'ah', porcentaje: 40 }],
  mes: '2026-12',
  hoy: '2026-12-16',
}

test('sobresDelMes reparte los ingresos del mes menos impuestos y calcula la liquidez', () => {
  const movs = [
    mov({ tipo: 'ingreso', monto: 10000n * M, terminacion: '' }),
    mov({ tipo: 'ingreso', monto: 5000n * M, fecha: '2026-11-30' }), // otro mes
    mov({ tipo: 'gasto', monto: 300n * M, fecha: '2026-12-01' }), // tarjeta Nu
  ]
  const r = sobresDelMes({ ...base, cuentas: [...base.cuentas, tarj('t')], movs, impuestos: 1000n * M })
  assert.equal(r.ingresos, 10000n * M)
  assert.equal(r.aRepartir, 9000n * M)
  assert.deepEqual(r.porCuenta.map((p) => [p.nombre, p.debioIr]), [['Cuenta op', 5400n * M], ['Cuenta ah', 3600n * M]])
  assert.equal(r.gastosTarjeta, 300n * M)
  assert.equal(r.avisosTarjeta, 1)
  assert.equal(r.tarjetas.length, 1)
  assert.equal(r.liquidez.asignado, 5400n * M)
  assert.equal(r.liquidez.monto, 5100n * M)
  assert.equal(r.liquidez.tono, 'Sobra dinero')
  assert.equal(r.impuestosSinCalcular, false)
  assert.equal(r.sinRegla, false)
})

test('sobresDelMes: impuestos sin calcular cuentan 0 y se avisa', () => {
  const r = sobresDelMes({ ...base, movs: [mov({ tipo: 'ingreso', monto: 1000n * M })], impuestos: null })
  assert.equal(r.impuestos, 0n)
  assert.equal(r.impuestosSinCalcular, true)
  assert.equal(r.aRepartir, 1000n * M)
})

test('sobresDelMes: sin cuenta de operación no hay liquidez y se explica', () => {
  const r = sobresDelMes({ ...base, cuentas: [cta('op'), cta('ah')], movs: [], impuestos: 0n })
  assert.equal(r.liquidez, null)
  assert.match(r.liquidezAyuda, /operación/)
})

test('sobresDelMes: sin regla no reparte ni calcula liquidez', () => {
  const r = sobresDelMes({ ...base, reparto: undefined, movs: [mov({ tipo: 'ingreso' })], impuestos: 0n })
  assert.equal(r.sinRegla, true)
  assert.deepEqual(r.porCuenta, [])
  assert.equal(r.liquidez, null)
  assert.match(r.liquidezAyuda, /reparto/)
})

test('sobresDelMes: la liquidez dice Falta dinero cuando las tarjetas superan lo asignado', () => {
  const movs = [mov({ tipo: 'ingreso', monto: 1000n * M, terminacion: '' }), mov({ monto: 900n * M })]
  const r = sobresDelMes({ ...base, cuentas: [...base.cuentas, tarj('t')], movs, impuestos: 0n })
  assert.equal(r.liquidez.tono, 'Falta dinero')
})

test('sobresDelMes: traspasos del mes en una sola fila, el par emparejado cuenta una vez', () => {
  const movs = [
    mov({ tipo: 'traspaso', origen: 'pareja', monto: 500n * M }),
    mov({ tipo: 'traspaso', origen: 'pareja', monto: 500n * M, banco: 'BBVA' }),
    mov({ tipo: 'traspaso', origen: 'correccion', monto: 70n * M }),
    mov({ tipo: 'traspaso', origen: 'regla', monto: 900n * M, fecha: '2026-11-01' }),
  ]
  assert.equal(sobresDelMes({ ...base, movs, impuestos: 0n }).sinIdentificar, 570n * M)
})

test('los traspasos de un préstamo no van en «sin identificar»', () => {
  const movs = [
    mov({ tipo: 'traspaso', origen: 'correccion', monto: 70n * M }),
    mov({ tipo: 'traspaso', origen: 'correccion', monto: 3000n * M, medio: 'cuenta', clase: 'transferencia', prestamo: 'Préstamo demo' }),
    mov({ tipo: 'traspaso', origen: 'correccion', monto: 500n * M, medio: 'cuenta', clase: 'transferencia', prestamo: 'Préstamo demo' }),
  ]
  const r = sobresDelMes({ ...base, movs, impuestos: 0n })
  assert.equal(r.sinIdentificar, 70n * M)
  assert.equal(r.ingresos, 0n)
})

test('sobresDelMes: una cuenta borrada del reparto no truena', () => {
  const r = sobresDelMes({ ...base, cuentas: [cta('op', { operacion: true })], movs: [], impuestos: 0n })
  assert.equal(r.porCuenta[1].nombre, 'Cuenta borrada')
})

test('chipVencimiento', () => {
  assert.equal(chipVencimiento(-1), 'Vencida')
  assert.equal(chipVencimiento(0), 'Vence hoy')
  assert.equal(chipVencimiento(1), 'Vence en 1 día')
  assert.equal(chipVencimiento(3), 'Vence en 3 días')
  assert.equal(chipVencimiento(4), null)
})

test('conReparto guarda, valida y quita el reparto', () => {
  const f = { cuentas: [cta('a'), cta('b')] }
  const g = conReparto(f, [{ cuentaId: 'a', porcentaje: 70 }, { cuentaId: 'b', porcentaje: 30 }])
  assert.equal(g.reparto.length, 2)
  assert.throws(() => conReparto(f, [{ cuentaId: 'a', porcentaje: 50 }]), /sumar 100/)
  assert.equal('reparto' in conReparto(g, null), false)
})

test('estadoAvisos: error gana, luego cargando, y solo listo muestra cifras', () => {
  assert.equal(estadoAvisos('listo', 'listo'), 'listo')
  assert.equal(estadoAvisos('cargando', 'listo'), 'cargando')
  assert.equal(estadoAvisos('listo', 'cargando'), 'cargando')
  assert.equal(estadoAvisos('error', 'cargando'), 'error')
  assert.equal(estadoAvisos('listo', 'error'), 'error')
})

// ---- Revisión final (UI): F20 y F28
import { pagosVisibles, mensajeAvisos, cargaSobres } from '../src/sobres.ts'

const pagoDemo = { tarjeta: { id: 't', nombre: 'Nu', tipo: 'tarjeta', institucion: 'Nu', saldos: [] }, monto: 0n, fechaLimite: '2027-01-10', dias: 25, avisos: 0 }

test('pagosVisibles: sin cifras mientras cargan o fallan los avisos (nunca ~$0.00)', () => {
  for (const state of ['cargando', 'error']) {
    const [p] = pagosVisibles([{ ...pagoDemo, monto: 155n * M, avisos: 1 }], state)
    assert.equal(p.monto, null, state)
    assert.equal(p.avisos, null, state)
    assert.equal(p.fechaLimite, '2027-01-10')
    assert.equal(p.tarjeta.nombre, 'Nu')
  }
  const [listo] = pagosVisibles([{ ...pagoDemo, monto: 155n * M, avisos: 1 }], 'listo')
  assert.equal(listo.monto, 155n * M)
  assert.equal(listo.avisos, 1)
})

test('mensajeAvisos: carga y error con el texto del error; nada en listo', () => {
  assert.equal(mensajeAvisos('cargando', ''), 'Cargando avisos…')
  assert.equal(mensajeAvisos('error', 'Sin conexión.'), 'No pude cargar los avisos. Sin conexión.')
  assert.equal(mensajeAvisos('error', ''), 'No pude cargar los avisos.')
  assert.equal(mensajeAvisos('listo', 'viejo'), null)
})

test('cargaSobres: si solo falla el pago al SAT, lo dice con su error (no culpa a los avisos)', () => {
  const ok = { state: 'listo', error: '' }
  assert.deepEqual(cargaSobres(ok, { state: 'error', error: 'Falla de facturas.' }), {
    state: 'error',
    mensaje: 'No pude calcular el próximo pago al SAT. Falla de facturas.',
  })
  assert.deepEqual(cargaSobres({ state: 'error', error: 'Sin red.' }, { state: 'error', error: 'x' }), {
    state: 'error',
    mensaje: 'No pude cargar los avisos. Sin red.',
  })
  assert.deepEqual(cargaSobres({ state: 'cargando', error: '' }, ok), { state: 'cargando', mensaje: 'Cargando…' })
  assert.deepEqual(cargaSobres(ok, ok), { state: 'listo', mensaje: '' })
})
