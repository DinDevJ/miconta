// «¿A meses?» al agregar o editar un gasto con tarjeta, y «Fue a meses» en un
// gasto que ya existe (`gastoMeses.ts`). Datos falsos y genéricos.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  compraDelGasto, conMsiDeGasto, DE_CONTADO, mesesDelPlan, msiDelMovimiento, planDeMsi, planError, puedeSerAMeses,
  resumenPlan, tarjetasDelGasto, textoAMeses, textoEnVivo, textoPrimerCorte, errorCompraMeses,
} from '../src/gastoMeses.ts'
import { CuentaBorrada, readFinanzas } from '../src/finanzas.ts'
import { aPagarEstimado, porPagarPorMes, proximosPagos } from '../src/tarjetas.ts'
import { units } from '../src/model.ts'

const tarjeta = (id, o = {}) => ({ id, nombre: 'Tarjeta ' + id, institucion: 'Mercado Pago', tipo: 'tarjeta', corte: 13, limite: 4, saldos: [], ...o })
const debito = { id: 'deb', nombre: 'Débito Demo', institucion: 'Banco Demo', tipo: 'cuenta', saldos: [] }
const f0 = () => ({ cuentas: [debito, tarjeta('mp'), tarjeta('otra', { institucion: 'BBVA', corte: 20, limite: 10 })] })
const gasto = (o = {}) => ({ monto: '1,200.00', comercio: 'Tienda Demo', fecha: '2026-12-02', ...o })
const plan = (o = {}) => ({ tipo: 'sin', meses: '6', otro: '', mensualidad: '', ...o })
const msiDe = (f, t) => f.cuentas.find((c) => c.id === t).msi ?? []

test('mesesDelPlan: los comunes, «Otro» de 2 a 60, y nada más', () => {
  assert.equal(mesesDelPlan(plan()), 6)
  assert.equal(mesesDelPlan(plan({ meses: 'otro', otro: ' 36 ' })), 36)
  assert.equal(mesesDelPlan(plan({ meses: 'otro', otro: '60' })), 60)
  for (const otro of ['1', '61', '2.5', '', 'doce']) assert.equal(mesesDelPlan(plan({ meses: 'otro', otro })), null, otro)
  assert.equal(mesesDelPlan(plan({ meses: '' })), null)
})

test('planError: de contado no pide nada; sin y con intereses siguen las reglas de la compra a meses', () => {
  const t = tarjeta('mp')
  assert.equal(planError(DE_CONTADO, gasto(), t), null)
  assert.equal(planError(plan(), gasto(), t), null)
  assert.equal(planError(plan({ meses: '' }), gasto(), t), 'Elige a cuántos meses.')
  assert.equal(planError(plan({ meses: 'otro', otro: '61' }), gasto(), t), 'Los meses deben ser de 2 a 60.')
  assert.equal(planError(plan({ tipo: 'con' }), gasto(), t), 'Con intereses, anota la mensualidad que te da el banco.')
  assert.equal(planError(plan({ tipo: 'con', mensualidad: '199.99' }), gasto(), t), 'Con intereses, las mensualidades deben sumar al menos el precio.')
  assert.equal(planError(plan({ tipo: 'con', mensualidad: '$230' }), gasto(), t), null)
  assert.equal(planError(plan({ mensualidad: '240' }), gasto(), t), 'La mensualidad no cuadra con el monto y los meses.')
})

test('resumenPlan: en vivo, con texto', () => {
  assert.equal(resumenPlan(plan({ tipo: 'con', mensualidad: '230' }), '1,200'), '6 mensualidades de $230.00 · total $1,380.00 · intereses $180.00')
  assert.equal(resumenPlan(plan(), '1,200'), '6 mensualidades de ~$200.00')
  assert.equal(resumenPlan(plan({ meses: '3' }), '1000'), '3 mensualidades de ~$333.33')
  assert.equal(resumenPlan(plan({ mensualidad: '205' }), '1200'), '6 mensualidades de ~$205.00')
  // Sin con qué calcular: nada.
  assert.equal(resumenPlan(plan({ tipo: 'con' }), '1200'), null)
  assert.equal(resumenPlan(plan({ tipo: 'con', mensualidad: '100' }), '1200'), null)
  assert.equal(resumenPlan(plan(), ''), null)
  assert.equal(resumenPlan(DE_CONTADO, '1200'), null)
})

test('compraDelGasto: concepto = comercio, el monto del gasto y el primer mes del corte', () => {
  const t = tarjeta('mp')
  // Compra del 2 de diciembre, corte 13: la primera mensualidad cae en el corte de diciembre.
  assert.deepEqual(compraDelGasto(plan({ tipo: 'con', mensualidad: '230' }), gasto(), t), {
    concepto: 'Tienda Demo', monto: '1200.00', meses: 6, fecha: '2026-12-02', primerMes: '2026-12', mensualidad: '230', intereses: true,
  })
  assert.equal(compraDelGasto(plan(), gasto({ fecha: '2026-12-14' }), t).primerMes, '2027-01')
  assert.equal(compraDelGasto(DE_CONTADO, gasto(), t), null)
  assert.match(textoPrimerCorte(t, '2026-12-14'), /cae en el corte de .*2027/)
})

test('upsert por movimientoId: crear, reintentar y editar dejan una sola compra ligada al gasto', () => {
  const datos = { tarjetaId: 'mp', plan: plan({ tipo: 'con', mensualidad: '230' }), gasto: gasto() }
  const f1 = conMsiDeGasto(f0(), 'g1', datos, 'n1')
  assert.deepEqual(msiDe(f1, 'mp').map((m) => [m.id, m.movimientoId, m.intereses]), [['n1', 'g1', true]])
  // Reintento (con otro id nuevo): la misma compra, no otra.
  const f2 = conMsiDeGasto(f1, 'g1', datos, 'n2')
  assert.deepEqual(f2, f1)
  // Editar el monto y los meses la actualiza en su lugar.
  const f3 = conMsiDeGasto(conMsiDeGasto(f2, 'g2', { ...datos, gasto: gasto({ comercio: 'Otra' }) }, 'n3'), 'g1',
    { ...datos, plan: plan({ meses: '12' }), gasto: gasto({ monto: '1500' }) }, 'n4')
  assert.deepEqual(msiDe(f3, 'mp').map((m) => [m.id, m.movimientoId, m.monto, m.meses, m.intereses]), [
    ['n1', 'g1', '1500', 12, undefined], ['n3', 'g2', '1200.00', 6, true],
  ])
  assert.deepEqual(msiDelMovimiento(f3.cuentas, 'g2').msi.id, 'n3')
  assert.equal(msiDelMovimiento(f3.cuentas, 'nada'), null)
})

test('editar la fecha: el primer mes se conserva en el mismo corte y se recalcula si cambia de corte', () => {
  const datos = { tarjetaId: 'mp', plan: plan(), gasto: gasto() }
  // El dueño movió el primer mes en «Compras a meses».
  const f1 = conMsiDeGasto(f0(), 'g1', datos, 'n1')
  f1.cuentas[1].msi[0].primerMes = '2027-02'
  const mismo = conMsiDeGasto(f1, 'g1', { ...datos, gasto: gasto({ fecha: '2026-12-05' }) }, 'x')
  assert.equal(msiDe(mismo, 'mp')[0].primerMes, '2027-02')
  const otro = conMsiDeGasto(f1, 'g1', { ...datos, gasto: gasto({ fecha: '2026-12-20' }) }, 'x')
  assert.equal(msiDe(otro, 'mp')[0].primerMes, '2027-01')
})

test('mover de tarjeta: la compra pasa a la otra tarjeta con su id y el primer mes de su corte', () => {
  const f1 = conMsiDeGasto(f0(), 'g1', { tarjetaId: 'mp', plan: plan(), gasto: gasto() }, 'n1')
  const f2 = conMsiDeGasto(f1, 'g1', { tarjetaId: 'otra', plan: plan(), gasto: gasto({ fecha: '2026-12-21' }) }, 'x')
  assert.deepEqual(msiDe(f2, 'mp'), [])
  assert.equal('msi' in f2.cuentas[1], false)
  assert.deepEqual(msiDe(f2, 'otra').map((m) => [m.id, m.movimientoId, m.primerMes]), [['n1', 'g1', '2027-01']])
})

test('quitar al borrar el gasto o pasarlo a de contado o a débito', () => {
  const f1 = conMsiDeGasto(f0(), 'g1', { tarjetaId: 'mp', plan: plan(), gasto: gasto() }, 'n1')
  const f2 = conMsiDeGasto(f1, 'g1', null, 'x')
  assert.deepEqual(msiDe(f2, 'mp'), [])
  // Sin compra ligada, quitar no cambia nada (un reintento es seguro).
  assert.equal(conMsiDeGasto(f2, 'g1', null, 'x'), f2)
  // Una tarjeta borrada en otra sesión: CuentaBorrada.
  assert.throws(() => conMsiDeGasto(f0(), 'g1', { tarjetaId: 'zzz', plan: plan(), gasto: gasto() }, 'n1'), CuentaBorrada)
  assert.throws(() => conMsiDeGasto(f0(), 'g1', { tarjetaId: 'deb', plan: plan(), gasto: gasto() }, 'n1'), /solo de tarjetas/)
})

// Las dos escrituras de «Agregar gasto» a meses: fila → prefs. Si las prefs
// fallan, el gasto quedó guardado y el reintento es solo de la compra a meses.
test('reintentar solo la compra a meses: una fila y una compra ligada', async () => {
  const filas = new Map()
  let prefs = { finanzas: structuredClone(f0()) }
  let fallar = true
  const crearFila = async (id) => {
    if (!filas.has(id)) filas.set(id, { id })
    return filas.get(id)
  }
  // Como `saveFinanzas`: aplica el cambio a lo guardado; la primera vez falla.
  const guardarFinanzas = async (cambio) => {
    if (fallar) {
      fallar = false
      throw new Error('Sin conexión.')
    }
    prefs = { finanzas: readFinanzas(JSON.parse(JSON.stringify(cambio(prefs.finanzas)))) }
  }
  const datos = { tarjetaId: 'mp', plan: plan({ tipo: 'con', mensualidad: '230' }), gasto: gasto() }
  const a = await crearFila('g1')
  let error = null
  try {
    await guardarFinanzas((f) => conMsiDeGasto(f, a.id, datos, 'n1'))
  } catch (e) {
    error = errorCompraMeses(e)
  }
  assert.equal(error, 'El gasto se guardó, pero no pude guardar la compra a meses: Sin conexión.')
  assert.equal(filas.size, 1)
  // «Reintentar» (dos veces, por un doble clic): solo prefs.
  await guardarFinanzas((f) => conMsiDeGasto(f, a.id, datos, 'n2'))
  await guardarFinanzas((f) => conMsiDeGasto(f, a.id, datos, 'n3'))
  assert.equal(filas.size, 1)
  assert.deepEqual(msiDe(prefs.finanzas, 'mp').map((m) => [m.id, m.movimientoId]), [['n2', 'g1']])
  // «Pagar ~$X» suma solo la mensualidad, no el gasto completo.
  const t = prefs.finanzas.cuentas.find((c) => c.id === 'mp')
  const mov = { id: 'g1', fecha: '2026-12-02', banco: 'Otro', tipo: 'gasto', monto: units('1200'), comercio: 'Tienda Demo', terminacion: '', categoria: '', origen: 'lector', texto: '', nota: '', medio: 'tarjeta', clase: 'compra', manual: true, cuentaId: 'mp' }
  const r = aPagarEstimado(t, [mov], '2026-12-16', true)
  assert.equal(r.monto, units('230'))
})

test('planDeMsi y textoAMeses para precargar y mostrar una compra ligada', () => {
  const m = { id: 'k', concepto: 'Demo', monto: '1000', meses: 36, fecha: '2026-12-01', primerMes: '2026-12', mensualidad: '40', intereses: true }
  assert.deepEqual(planDeMsi(m), { tipo: 'con', meses: 'otro', otro: '36', mensualidad: '40' })
  assert.deepEqual(planDeMsi({ ...m, meses: 12, intereses: undefined, mensualidad: undefined }), { tipo: 'sin', meses: '12', otro: '', mensualidad: '' })
  assert.equal(textoAMeses(m), 'A meses: 36 × $40.00 (con intereses)')
  assert.equal(textoAMeses({ ...m, meses: 4, intereses: undefined, mensualidad: undefined }), 'A meses: 4 × $250.00 (sin intereses)')
})

test('tarjetasDelGasto: la del gasto a mano; por banco y terminación la de un aviso; solo gastos con tarjeta', () => {
  const nu1 = tarjeta('nu1', { institucion: 'Nu', terminacion: '1111' })
  const nu2 = tarjeta('nu2', { institucion: 'Nu', terminacion: '2222' })
  const bbva = tarjeta('bbva', { institucion: 'BBVA', terminacion: '3333' })
  const cuentas = [debito, nu1, nu2, bbva]
  const mov = (o) => ({ id: 'm', fecha: '2026-12-02', banco: 'Nu', tipo: 'gasto', monto: units('100'), comercio: 'X', terminacion: '', categoria: '', origen: 'lector', texto: '', nota: '', medio: 'tarjeta', clase: 'compra', ...o })
  assert.deepEqual(tarjetasDelGasto(cuentas, mov({ terminacion: '2222' })).map((t) => t.id), ['nu2'])
  // Sin terminación y dos tarjetas Nu: ninguna segura, que elija.
  assert.deepEqual(tarjetasDelGasto(cuentas, mov({})).map((t) => t.id), [])
  assert.deepEqual(tarjetasDelGasto(cuentas, mov({ banco: 'BBVA' })).map((t) => t.id), ['bbva'])
  assert.deepEqual(tarjetasDelGasto(cuentas, mov({ manual: true, cuentaId: 'nu1' })).map((t) => t.id), ['nu1'])
  assert.equal(puedeSerAMeses(mov({})), true)
  assert.equal(puedeSerAMeses(mov({ medio: 'cuenta' })), false)
  assert.equal(puedeSerAMeses(mov({ tipo: 'traspaso' })), false)
  assert.equal(puedeSerAMeses(mov({ monto: null })), false)
})

test('banco sin lector de compras: un gasto anotado a mano y puesto a meses da su mensualidad, no «sin monto»', () => {
  // Mercado Pago no avisa compras: solo lo anotado da monto.
  const t = tarjeta('mp', { corte: 15, limite: 5 })
  const g = { id: 'g1', fecha: '2026-12-10', monto: units('1200'), tipo: 'gasto', medio: 'tarjeta', clase: 'compra', cuentaId: 'mp', manual: true, banco: null, terminacion: '', comercio: 'Tienda Demo', texto: '' }
  const hoy = '2026-12-12'
  const deContado = proximosPagos([t], [g], hoy)[0]
  assert.deepEqual([deContado.monto, deContado.sinDatos, deContado.soloManual], [units('1200'), false, true])
  for (const p of [plan({ meses: '3' }), plan({ tipo: 'con', meses: '3', mensualidad: '450' })]) {
    const f = conMsiDeGasto({ cuentas: [t] }, 'g1', { tarjetaId: 'mp', plan: p, gasto: gasto({ monto: '1,200.00', fecha: '2026-12-10' }) }, 'm1')
    const pago = proximosPagos(f.cuentas, [g], hoy)[0]
    const cada = p.tipo === 'con' ? units('450') : units('400')
    assert.deepEqual([pago.monto, pago.sinDatos, pago.soloManual], [cada, false, true], p.tipo)
    const mes = porPagarPorMes([pago], hoy)
    assert.deepEqual([mes.total, mes.incompleto, mes.soloManual], [cada, false, true], p.tipo)
  }
  // La mensualidad de un mes posterior (el gasto ya no está en el periodo) también es dato.
  const f = conMsiDeGasto({ cuentas: [t] }, 'g1', { tarjetaId: 'mp', plan: plan({ meses: '3' }), gasto: gasto({ monto: '1,200.00', fecha: '2026-12-10' }) }, 'm1')
  const enero = proximosPagos(f.cuentas, [g], '2027-01-10')[0]
  assert.deepEqual([enero.monto, enero.sinDatos, enero.soloManual], [units('400'), false, true])
  // Sin nada anotado sigue siendo «sin monto».
  const vacio = proximosPagos([t], [], hoy)[0]
  assert.deepEqual([vacio.sinDatos, vacio.soloManual], [true, false])
})

test('puedeSerAMeses: una compra con tarjeta de débito (BBVA «Compra con TDD») no ofrece «Fue a meses»', async () => {
  const { leerAviso } = await import('../src/movimientos.ts')
  const aviso = (id, texto) => ({
    id, month: '2026-12', fecha: '2026-12-15', fuente: 'com.bancomer.mbanking', estado: 'nuevo',
    payload: { eventId: id, tipoMensaje: 'notificacion', recibido: '2026-12-15T12:00:00-06:00', fuente: 'com.bancomer.mbanking', titulo: 'BBVA', texto },
  })
  const tdd = leerAviso(aviso('d1', 'Compra con TDD 1234 en TIENDA DEMO $3,000.00'))
  assert.equal(tdd.tipo, 'gasto')
  assert.equal(puedeSerAMeses(tdd), false)
  const tdc = leerAviso(aviso('c1', 'COMPRA TDC EN TIENDA DEMO $3,000.00'))
  assert.equal(puedeSerAMeses(tdc), true)
})

test('resumenPlan: sin intereses, una mensualidad del banco que no cuadra no da resumen', () => {
  assert.equal(resumenPlan(plan({ mensualidad: '5000' }), '1,000.00'), null)
  assert.equal(resumenPlan(plan({ mensualidad: '205' }), '1200'), '6 mensualidades de ~$205.00')
})

test('textoEnVivo: el resumen o lo que de verdad falta, nunca pedir lo que ya está', () => {
  const con = (o = {}) => plan({ tipo: 'con', ...o })
  assert.equal(textoEnVivo(DE_CONTADO, '1200'), '')
  assert.equal(textoEnVivo(con({ mensualidad: '230' }), '1,200'), '6 mensualidades de $230.00 · total $1,380.00 · intereses $180.00')
  assert.equal(textoEnVivo(plan(), '1,200'), '6 mensualidades de ~$200.00')
  // Con la mensualidad ya escrita, no pide anotarla: dice el problema real.
  assert.equal(textoEnVivo(con({ mensualidad: '100' }), '1,200.00'), 'Con intereses, las mensualidades deben sumar al menos el precio.')
  assert.equal(textoEnVivo(con({ mensualidad: '100', meses: '' }), '1,200.00'), 'Elige a cuántos meses para ver las mensualidades.')
  assert.equal(textoEnVivo(con({ mensualidad: '100' }), ''), 'Anota el monto para ver las mensualidades.')
  assert.equal(textoEnVivo(con(), '1,200.00'), 'Anota la mensualidad para ver el total y los intereses.')
  assert.equal(textoEnVivo(plan({ mensualidad: '5000' }), '1,000.00'), 'La mensualidad no cuadra con el monto y los meses.')
  assert.equal(textoEnVivo(plan({ meses: 'otro', otro: '61' }), '1,000.00'), 'Los meses deben ser de 2 a 60.')
  assert.equal(textoEnVivo(plan({ meses: 'otro', otro: '' }), '1,000.00'), 'Elige a cuántos meses para ver las mensualidades.')
})

test('textoAMeses: «~» cuando las mensualidades no son todas iguales', () => {
  const m = { id: 'k', concepto: 'Restaurante Demo', monto: '320.00', meses: 3, fecha: '2026-11-20', primerMes: '2026-12' }
  assert.equal(textoAMeses(m), 'A meses: 3 × ~$106.66 (sin intereses)')
  assert.equal(textoAMeses({ ...m, monto: '300.00' }), 'A meses: 3 × $100.00 (sin intereses)')
  assert.equal(textoAMeses({ ...m, monto: '1000.00', meses: 6, mensualidad: '170.00' }), 'A meses: 6 × ~$170.00 (sin intereses)')
  assert.equal(textoAMeses({ ...m, mensualidad: '120.00', intereses: true }), 'A meses: 3 × $120.00 (con intereses)')
})

test('errorCompraMeses: con la tarjeta borrada en otra sesión no promete un reintento', () => {
  assert.equal(
    errorCompraMeses(new CuentaBorrada()),
    'El gasto se guardó, pero no pude guardar la compra a meses: la tarjeta se borró en otra sesión. Para ponerlo a meses, ábrelo y elige otra tarjeta.',
  )
})
