import test from 'node:test'
import assert from 'node:assert/strict'
import { mensualidades, estadoMsi, primerMesPropuesto, deudaTarjeta, encabezado } from '../src/deuda.ts'
import { units } from '../src/model.ts'

// Datos falsos y genéricos.
const msi = { id: 'x', concepto: 'Laptop', monto: '1000.00', meses: 3, fecha: '2026-12-01', primerMes: '2026-12' }
const saldo = (fecha, monto) => ({ mes: fecha.slice(0, 7), fecha, monto })
const cuenta = (id, institucion, o = {}) => ({ id, nombre: 'Cuenta ' + id, institucion, tipo: 'cuenta', saldos: [], ...o })
const tarjeta = (id, institucion, o = {}) => ({ id, nombre: 'Tarjeta ' + id, institucion, tipo: 'tarjeta', saldos: [], ...o })
const mov = (o) => ({
  id: o.id ?? 'm' + Math.random(), fecha: '2026-12-10', banco: 'BBVA', tipo: 'gasto', monto: units('100'),
  comercio: 'X', terminacion: '', categoria: 'Otros', origen: 'lector', texto: '', nota: '',
  medio: 'tarjeta', clase: 'compra', ...o,
})
const HOY = '2026-12-18'

test('mensualidades: el residuo va en la última', () => {
  const m = mensualidades({ ...msi, monto: '1000.00', meses: 3, primerMes: '2026-12' })
  assert.deepEqual(m.map((x) => x.monto), [units('333.33'), units('333.33'), units('333.34')])
  assert.deepEqual(m.map((x) => x.mes), ['2026-12', '2027-01', '2027-02'])
})

test('estadoMsi de una compra terminada y de una que empieza en el futuro', () => {
  assert.equal(estadoMsi({ ...msi, monto: '1200', meses: 12, primerMes: '2025-01' }, '2026-12').porFacturar, 0n)
  assert.equal(estadoMsi({ ...msi, monto: '1200', meses: 12, primerMes: '2027-03' }, '2026-12').porFacturar, units('1200'))
  // La terminada se sigue listando con su último mes; la futura no ha facturado nada.
  const terminada = estadoMsi({ ...msi, monto: '1200', meses: 12, primerMes: '2025-01' }, '2026-12')
  assert.deepEqual(terminada, { mensualidad: units('100'), facturadas: 12, restantes: 0, porFacturar: 0n, termina: '2025-12' })
  const futura = estadoMsi({ ...msi, monto: '1200', meses: 12, primerMes: '2027-03' }, '2026-12')
  assert.equal(futura.facturadas, 0)
  assert.equal(futura.restantes, 12)
  assert.equal(futura.termina, '2028-02')
  // A medias: el mes del último corte ya está facturado.
  const media = estadoMsi({ ...msi, monto: '1000.00', meses: 3, primerMes: '2026-12' }, '2026-12')
  assert.equal(media.facturadas, 1)
  assert.equal(media.porFacturar, units('666.67'))
})

test('primerMesPropuesto: el mes del corte del periodo que contiene la fecha', () => {
  const t = tarjeta('t', 'Nu', { corte: 13, limite: 3 })
  assert.equal(primerMesPropuesto(t, '2026-12-10'), '2026-12')
  assert.equal(primerMesPropuesto(t, '2026-12-13'), '2026-12')
  assert.equal(primerMesPropuesto(t, '2026-12-14'), '2027-01')
  // Corte 31 en febrero: el corte es el último día del mes.
  assert.equal(primerMesPropuesto(tarjeta('t', 'Nu', { corte: 31, limite: 20 }), '2027-02-28'), '2027-02')
  // Sin corte, el mes de la compra (sin límite no truena).
  assert.equal(primerMesPropuesto(tarjeta('t', 'Nu'), '2026-12-20'), '2026-12')
  assert.equal(primerMesPropuesto(tarjeta('t', 'Nu', { corte: 5 }), '2026-12-20'), '2027-01')
})

test('deuda estimada: captura + compras posteriores − pagos de origen conocido', () => {
  const oro = tarjeta('oro', 'BBVA', { terminacion: '1111', saldos: [saldo('2026-12-05', '5000.00')] })
  const cuentas = [cuenta('nomina', 'BBVA'), oro]
  const movs = [
    mov({ fecha: '2026-12-06', terminacion: '1111', monto: units('1000') }), // cuenta
    mov({ fecha: '2026-12-07', monto: units('200') }), // sin terminación: la única tarjeta BBVA
    mov({ fecha: '2026-12-05', terminacion: '1111', monto: units('700') }), // mismo día que la captura
    mov({ fecha: '2026-12-01', terminacion: '1111', monto: units('50') }), // antes de la captura
    mov({ fecha: '2026-12-08', terminacion: '2222', monto: units('300') }), // otra terminación
    mov({ fecha: '2026-12-08', banco: 'Nu', monto: units('80') }), // otro banco
    mov({ fecha: '2026-12-08', medio: 'cuenta', clase: 'pago', monto: units('400') }), // pago desde la cuenta
    mov({ fecha: '2026-12-20', terminacion: '1111', monto: units('900') }), // después de hoy
    // Pago desde la única cuenta BBVA: se resta.
    mov({ fecha: '2026-12-10', tipo: 'traspaso', medio: 'cuenta', clase: 'pagoTarjeta', terminacion: '5678', monto: units('1500') }),
  ]
  const d = deudaTarjeta(oro, cuentas, movs, HOY)
  assert.equal(d.tarjeta, oro)
  assert.equal(d.monto, units('4700'))
  assert.equal(d.estado, 'estimado')
  assert.equal(d.sinAvisos, false)
  assert.equal(d.aMeses, 0n)

  // Un pago mayor deja la deuda en 0, nunca negativa.
  const grande = mov({ fecha: '2026-12-11', tipo: 'traspaso', medio: 'cuenta', clase: 'pagoTarjeta', monto: units('99999') })
  assert.equal(deudaTarjeta(oro, cuentas, [...movs, grande], HOY).monto, 0n)

  // Con dos cuentas BBVA no se sabe de dónde salió el pago: no se resta.
  assert.equal(deudaTarjeta(oro, [...cuentas, cuenta('otra', 'BBVA')], movs, HOY).monto, units('6200'))

  // Sin avisos posteriores la deuda sale como capturada.
  const sola = deudaTarjeta(oro, cuentas, movs.slice(2, 4), HOY)
  assert.equal(sola.monto, units('5000'))
  assert.equal(sola.estado, 'capturado')

  // Captura atrasada de un mes pasado: cuenta desde el último día de su mes.
  const atrasada = { ...oro, saldos: [{ mes: '2026-11', fecha: '2026-12-15', monto: '5000.00' }] }
  assert.equal(deudaTarjeta(atrasada, cuentas, [mov({ fecha: '2026-12-01', terminacion: '1111' })], HOY).monto, units('5100'))
})

test('"Recibimos tu pago" posterior no se resta y deja la tarjeta desactualizada', () => {
  const nu = tarjeta('nu', 'Nu', { corte: 13, limite: 3, saldos: [saldo('2026-12-05', '3000.00')] })
  const cuentas = [cuenta('debito', 'Nu'), nu]
  const compra = mov({ banco: 'Nu', fecha: '2026-12-07', monto: units('500') })
  const recibimos = (fecha) =>
    mov({ banco: 'Nu', fecha, tipo: 'traspaso', medio: 'tarjeta', clase: 'pagoTarjeta', monto: units('3000') })
  const d = deudaTarjeta(nu, cuentas, [compra, recibimos('2026-12-10')], HOY)
  assert.equal(d.monto, units('3500'))
  assert.equal(d.estado, 'desactualizado')
  // Si el pago es del día de la captura o antes, la captura ya lo incluye.
  const antes = deudaTarjeta(nu, cuentas, [compra, recibimos('2026-12-05')], HOY)
  assert.equal(antes.monto, units('3500'))
  assert.equal(antes.estado, 'estimado')
})

test('tarjeta sin corte ni límite con deuda capturada no truena', () => {
  const compra12 = { ...msi, monto: '1200', meses: 12, primerMes: '2026-07' }
  const t = tarjeta('nu', 'Nu', { saldos: [saldo('2026-12-01', '2000.00')], msi: [compra12] })
  const d = deudaTarjeta(t, [t], [mov({ banco: 'Nu', fecha: '2026-12-02', monto: units('250') })], HOY)
  assert.equal(d.monto, units('2250'))
  assert.equal(d.estado, 'estimado')
  // Sin corte, el último corte es el mes de hoy: julio a diciembre facturados.
  assert.equal(d.aMeses, units('600'))
  // Con corte y límite, el último corte cerrado (20 de noviembre) decide.
  const conCorte = { ...t, corte: 20, limite: 10 }
  assert.equal(deudaTarjeta(conCorte, [conCorte], [], HOY).aMeses, units('700'))
})

test('Mercado Pago: deuda capturada sale como capturado con sinAvisos', () => {
  const mp = tarjeta('mp', 'Mercado Pago', { corte: 20, limite: 10, saldos: [saldo('2026-12-01', '1000.00')] })
  const movs = [
    mov({ banco: 'Mercado Pago', fecha: '2026-12-05', medio: 'cuenta', clase: 'pago', monto: units('120') }),
    mov({ banco: 'Mercado Pago', fecha: '2026-12-06', monto: units('300') }),
  ]
  const d = deudaTarjeta(mp, [mp], movs, HOY)
  assert.equal(d.sinAvisos, true)
  assert.equal(d.estado, 'capturado')
  assert.equal(d.monto, units('1000'))
  // Sin captura también avisa que no hay avisos.
  const sin = deudaTarjeta({ ...mp, saldos: [] }, [mp], movs, HOY)
  assert.equal(sin.estado, 'sinCaptura')
  assert.equal(sin.monto, null)
  assert.equal(sin.sinAvisos, true)
})

test('encabezado: neto = tengo − debo; tarjetas sin captura fuera y contadas', () => {
  const f = {
    cuentas: [
      cuenta('nu', 'Nu', { saldos: [saldo('2026-12-01', '5000.00')] }),
      { id: 'turbo', nombre: 'Cajita', institucion: 'Nu', tipo: 'apartado', madre: 'nu', saldos: [saldo('2026-12-01', '1000.00')] },
      cuenta('bbva', 'BBVA', { saldos: [saldo('2026-12-01', '3000.00')] }),
      tarjeta('tnu', 'Nu', { saldos: [saldo('2026-12-01', '2000.00')] }),
      tarjeta('oro', 'BBVA', { corte: 13, limite: 3 }), // sin deuda capturada
      tarjeta('mp', 'Mercado Pago', { saldos: [saldo('2026-12-01', '12000.00')] }),
    ],
  }
  const e = encabezado(f, [], HOY)
  assert.equal(e.tengo, units('9000'))
  assert.equal(e.debo, units('14000'))
  assert.equal(e.neto, -units('5000'))
  assert.equal(e.sinCaptura, 1)
  assert.deepEqual(e.tarjetas.map((t) => [t.tarjeta.id, t.estado]), [
    ['tnu', 'capturado'],
    ['oro', 'sinCaptura'],
    ['mp', 'capturado'],
  ])
  assert.equal(e.incompleto, false)
  assert.equal(e.generan30d, 0n)

  // Con rendimiento, Tengo usa el estimado y suma lo que generan en 30 días.
  const conRend = { cuentas: f.cuentas.map((c) => (c.id === 'turbo' ? { ...c, rendimiento: 13 } : c)) }
  const r = encabezado(conRend, [], HOY)
  assert.ok(r.tengo > units('9000'))
  assert.ok(r.generan30d > 0n)
  assert.equal(r.neto, r.tengo - r.debo)

  // Un retiro de la cajita mayor que su saldo la deja en 0: Tengo incompleto.
  const retiro = {
    ...mov({ banco: 'Nu', fecha: '2026-12-10', monto: units('5000') }),
    tipo: 'cajita', clase: 'cajita', direccion: 'salida', cajita: 'turbo', medio: undefined,
  }
  const inc = encabezado(f, [retiro], HOY)
  assert.equal(inc.incompleto, true)
  // La cajita queda en 0 y la madre recibe el retiro: 0 + 10,000 + 3,000.
  assert.equal(inc.tengo, units('13000'))
})

test('deuda con captura anterior a los avisos cargados: estimado sin ajustes anteriores', () => {
  const oro = tarjeta('oro', 'BBVA', { terminacion: '1111', saldos: [saldo('2025-10-20', '5000.00')] })
  const cuentas = [cuenta('nomina', 'BBVA', { saldos: [saldo('2026-12-01', '1000.00')] }), oro]
  // Sin ventana, nada cambia: capturado.
  const sinVentana = deudaTarjeta(oro, cuentas, [], HOY)
  assert.equal(sinVentana.estado, 'capturado')
  assert.equal(sinVentana.sinAjustesAnteriores, false)
  // Avisos desde 2025-12: las compras de noviembre de 2025 no se cargaron.
  const d = deudaTarjeta(oro, cuentas, [], HOY, '2025-12')
  assert.equal(d.estado, 'estimado')
  assert.equal(d.sinAjustesAnteriores, true)
  assert.equal(d.monto, units('5000'))
  // Las compras dentro de la ventana sí se suman.
  const conCompra = deudaTarjeta(oro, cuentas, [mov({ fecha: '2026-12-06', terminacion: '1111', monto: units('1000') })], HOY, '2025-12')
  assert.equal(conCompra.monto, units('6000'))
  assert.equal(conCompra.sinAjustesAnteriores, true)

  // Base el 30 de noviembre: todo lo posterior está cargado.
  const justa = deudaTarjeta({ ...oro, saldos: [saldo('2025-11-30', '5000.00')] }, cuentas, [], HOY, '2025-12')
  assert.equal(justa.sinAjustesAnteriores, false)
  assert.equal(justa.estado, 'capturado')

  // Sin lector de compras de su banco ningún aviso la mueve: queda capturada.
  const demo = tarjeta('demo', 'Banco Demo', { saldos: [saldo('2025-10-20', '700.00')] })
  const sinLector = deudaTarjeta(demo, [demo], [], HOY, '2025-12')
  assert.equal(sinLector.estado, 'capturado')
  assert.equal(sinLector.sinAjustesAnteriores, false)

  // El encabezado cuenta los saldos (cuentas y tarjetas) en esa situación.
  const f = { cuentas: [...cuentas, cuenta('vieja', 'Nu', { saldos: [saldo('2025-06-01', '300.00')] })] }
  const e = encabezado(f, [], HOY, '2025-12')
  assert.equal(e.sinAjustesAnteriores, 2)
  assert.equal(encabezado(f, [], HOY).sinAjustesAnteriores, 0)
})

test('avisosParaMsi: gastos de la tarjeta en ±3 días y ±1% del monto', async () => {
  const { avisosParaMsi } = await import('../src/deuda.ts')
  const t = tarjeta('t', 'BBVA', { terminacion: '1234', corte: 5, limite: 25 })
  const movs = [
    mov({ id: 'ok', fecha: '2026-12-02', monto: units('1005'), terminacion: '1234' }),
    mov({ id: 'lejos', fecha: '2026-12-06', monto: units('1000'), terminacion: '1234' }),
    mov({ id: 'monto', fecha: '2026-12-01', monto: units('1020'), terminacion: '1234' }),
    mov({ id: 'otra', fecha: '2026-12-01', monto: units('1000'), terminacion: '9999' }),
    mov({ id: 'banco', fecha: '2026-12-01', monto: units('1000'), banco: 'Nu', terminacion: '1234' }),
    mov({ id: 'cuenta', fecha: '2026-12-01', monto: units('1000'), medio: 'cuenta', terminacion: '1234' }),
    mov({ id: 'sinTerm', fecha: '2026-12-03', monto: units('1000') }),
  ]
  const ids = (otros) => avisosParaMsi(t, [t], movs, '2026-12-01', '1000', otros).map((m) => m.id)
  assert.deepEqual(ids(new Set()), ['ok', 'sinTerm'])
  assert.deepEqual(ids(new Set(['ok'])), ['sinTerm'], 'un aviso ya ligado a otra compra no se ofrece')
  assert.deepEqual(avisosParaMsi(t, [t], movs, '2026-12-01', 'abc', new Set()), [])
  assert.deepEqual(avisosParaMsi(t, [t], movs, 'mal', '1000', new Set()), [])
})

test('msiSinLigar: compra del periodo por pagar sin ligar cuyo aviso sí llegó', async () => {
  const { msiSinLigar } = await import('../src/deuda.ts')
  // Corte 5, límite 25, hoy 18-dic: el periodo por pagar es 6-oct a 5-nov (límite 25-dic).
  const base = { corte: 5, limite: 25 }
  const dentro = { ...msi, id: 'a', fecha: '2026-10-20', primerMes: '2026-11' }
  const ligada = { ...dentro, id: 'b', movimientoId: 'm1' }
  const fuera = { ...msi, id: 'c', fecha: '2026-09-01', primerMes: '2026-10' }
  const t = tarjeta('t', 'BBVA', { ...base, msi: [dentro, ligada, fuera] })
  const avisos = [
    mov({ id: 'm1', fecha: '2026-10-20', monto: units('1000') }), // ligado a 'b'
    mov({ id: 'm2', fecha: '2026-10-21', monto: units('1000') }), // el de 'a', sin ligar
  ]
  assert.deepEqual(msiSinLigar(t, [t], avisos, HOY).map((m) => m.id), ['a'])
  // Sin un aviso que ligar no se pide ligarlo.
  assert.deepEqual(msiSinLigar(t, [t], avisos.slice(0, 1), HOY), [])
  assert.deepEqual(msiSinLigar(t, [t], [], HOY), [])
  // Mercado Pago no tiene avisos de compras con tarjeta.
  const mp = tarjeta('mp', 'Mercado Pago', { ...base, msi: [dentro] })
  assert.deepEqual(msiSinLigar(mp, [mp], [], HOY), [])
  const u = tarjeta('u', 'BBVA', { msi: [dentro] })
  assert.deepEqual(msiSinLigar(u, [u], avisos, HOY), [], 'sin corte o límite no hay periodo')
})

test('posibleDebito: una compra de Nu sin terminación sumada a la deuda pudo ser con débito', () => {
  const nu = tarjeta('nu', 'Nu', { terminacion: '1234', saldos: [saldo('2026-12-05', '3000.00')] })
  const sinTerminacion = mov({ banco: 'Nu', fecha: '2026-12-07', monto: units('500') })
  const conTerminacion = mov({ banco: 'Nu', fecha: '2026-12-07', terminacion: '1234', monto: units('500') })
  const d = deudaTarjeta(nu, [nu], [sinTerminacion], HOY)
  assert.equal(d.monto, units('3500'))
  assert.equal(d.posibleDebito, true)
  // Con terminación de la tarjeta, antes de la captura o sin captura: no.
  assert.equal(deudaTarjeta(nu, [nu], [conTerminacion], HOY).posibleDebito, false)
  assert.equal(deudaTarjeta(nu, [nu], [{ ...sinTerminacion, fecha: '2026-12-05' }], HOY).posibleDebito, false)
  assert.equal(deudaTarjeta({ ...nu, saldos: [] }, [nu], [sinTerminacion], HOY).posibleDebito, false)
  // Otro banco: el aviso es de su tarjeta de crédito.
  const oro = tarjeta('oro', 'BBVA', { saldos: [saldo('2026-12-05', '3000.00')] })
  assert.equal(deudaTarjeta(oro, [oro], [mov({ fecha: '2026-12-07' })], HOY).posibleDebito, false)
})
