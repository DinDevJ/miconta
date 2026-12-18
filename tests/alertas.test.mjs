import test from 'node:test'
import assert from 'node:assert/strict'
import { FALLO_DIARIO, alertasDelDia, correrDiario, falloInforme, mesAnterior, ventanaAvisos } from '../server/alertas.ts'
import { readSettings } from '../src/settings.ts'

const NU = 'com.nu.production'
let n = 0
function aviso(texto, fecha, fuente = NU) {
  n++
  return {
    id: 'a' + n, month: fecha.slice(0, 7), fecha, fuente, estado: 'nuevo',
    payload: { eventId: 'e' + n, tipoMensaje: 'notification', recibido: fecha + 'T12:00:00Z', fuente, titulo: 'Nu', texto },
  }
}
const cuentaTarjeta = { id: 't1', nombre: 'Nu crédito', institucion: 'Nu', tipo: 'tarjeta', terminacion: '1234', corte: 10, limite: 28, saldos: [] }
const datos = (o = {}) => ({
  settings: readSettings({ finanzas: { cuentas: o.cuentas ?? [] }, regimen: '626' }),
  facturas: [], acuses: [], avisos: o.avisos ?? [], hoy: o.hoy ?? '2026-12-20',
})

test('sin nada que avisar no hay alertas', () => {
  assert.deepEqual(alertasDelDia(datos(), '2026-12-20'), [])
})

test('tarjeta a 3 días o menos avisa y a 4 no', () => {
  const d = datos({ cuentas: [cuentaTarjeta], avisos: [aviso('Compraste en Tienda con tu tarjeta con terminación 1234 por $100.00', '2026-11-20')] })
  const cerca = alertasDelDia(d, '2026-12-25')
  assert.ok(cerca.some((a) => a.includes('Nu crédito') && a.includes('2026-12-28')), cerca.join('|'))
  const lejos = alertasDelDia(d, '2026-12-24')
  assert.ok(!lejos.some((a) => a.includes('Nu crédito')))
})

test('banco sin avisos 3 días con actividad previa avisa; sin actividad reciente no', () => {
  const d = datos({ avisos: [aviso('Compraste en Cafe con tu tarjeta con terminación 1234 por $50.00', '2026-12-10')] })
  assert.ok(alertasDelDia(d, '2026-12-13').some((a) => a.includes('Nu') && a.includes('2026-12-10')))
  assert.ok(!alertasDelDia(d, '2026-12-12').some((a) => a.includes('2026-12-10')))
  assert.ok(!alertasDelDia(d, '2027-02-20').some((a) => a.includes('2026-12-10')))
})

test('movimientos por revisar', () => {
  const d = datos({ avisos: [aviso('Algo raro sin monto claro $ 1 234,56', '2026-12-19T10:00:00')] })
  const a = alertasDelDia(d, '2026-12-20')
  assert.ok(a.includes('Tienes 1 movimiento por revisar.'), a.join('|'))
})

const soloSat = (hoy, acuses = []) => alertasDelDia({ ...datos({ hoy }), acuses }, hoy).filter((a) => a.startsWith('Pago al SAT'))

test('pago al SAT a 3 días avisa y a 4 no (vencimiento por defecto el 17)', () => {
  assert.deepEqual(soloSat('2026-12-14'), ['Pago al SAT: vence en 3 días (2026-12-17), estimado $0.00.'])
  assert.deepEqual(soloSat('2026-12-13'), [])
  assert.deepEqual(soloSat('2026-12-16'), ['Pago al SAT: vence mañana (2026-12-17), estimado $0.00.'])
  assert.deepEqual(soloSat('2026-12-17'), ['Pago al SAT: vence hoy (2026-12-17), estimado $0.00.'])
})

test('pago al SAT ya vencido (días < 0) no avisa', () => {
  // acuse de noviembre con vencimiento pasado: dueMonth(2026-12-10) es 2026-11
  const acuse = { month: '2026-11', dueDate: '2026-12-08', vat: '0', amount: '0' }
  assert.deepEqual(soloSat('2026-12-10', [acuse]), [])
  // el mismo acuse con vencimiento a 3 días sí avisa con esa fecha
  assert.equal(soloSat('2026-12-10', [{ ...acuse, dueDate: '2026-12-13' }]).length, 1)
  assert.deepEqual(soloSat('2026-12-10', [{ ...acuse, dueDate: '2026-12-14' }]), [])
})

test('sin régimen RESICO no hay alerta de pago al SAT', () => {
  const d = datos({ hoy: '2026-12-14' })
  d.settings = readSettings({ finanzas: { cuentas: [] }, regimen: '' })
  assert.deepEqual(alertasDelDia(d, '2026-12-14'), [])
})

test('liquidez negativa avisa con el faltante sin signo', () => {
  const cuentas = [
    { id: 'op', nombre: 'Operación', institucion: 'BBVA', tipo: 'cuenta', operacion: true, saldos: [] },
    cuentaTarjeta,
  ]
  const d = {
    ...datos({ cuentas, hoy: '2026-12-16' }),
    avisos: [
      aviso('Recibiste $100.00 en tu Cuenta Nu', '2026-12-08'),
      aviso('Compraste en Tienda con tu tarjeta con terminación 1234 por $500.00', '2026-11-20'),
    ],
  }
  d.settings = readSettings({ finanzas: { cuentas, reparto: [{ cuentaId: 'op', porcentaje: 100 }] }, regimen: '626' })
  const a = alertasDelDia(d, '2026-12-16').filter((x) => x.startsWith('Liquidez'))
  assert.deepEqual(a, ['Liquidez negativa: te faltan $400.00 entre tus cuentas y lo que debes pagar.'])
})

test('ventana de avisos: los últimos 13 meses; mes anterior cruza el año', () => {
  assert.deepEqual(ventanaAvisos('2027-01-02'), { desde: '2026-01', hasta: '2027-01' })
  assert.deepEqual(ventanaAvisos('2026-12-16'), { desde: '2025-12', hasta: '2026-12' })
  assert.equal(mesAnterior('2027-01-02'), '2026-12')
  assert.equal(mesAnterior('2026-12-02'), '2026-11')
})

test('diario: sin alertas ni informe no manda nada; el día 2 manda el informe del mes anterior', async () => {
  const enviados = []
  const informes = []
  const deps = {
    cargarDatos: async (hoy) => datos({ hoy }),
    informe: async (_d, mes) => { informes.push(mes); return 'Informe ' + mes },
    enviar: async (t) => { enviados.push(t) },
  }
  await correrDiario('2026-12-20', deps)
  assert.equal(enviados.length, 0)
  assert.equal(informes.length, 0)
  await correrDiario('2027-01-02', deps)
  assert.deepEqual(informes, ['2026-12'])
  assert.deepEqual(enviados, ['Informe 2026-12'])
})

test('F10: una tarjeta ya pagada no avisa que vence', () => {
  const compra = aviso('Compraste en Tienda con tu tarjeta con terminación 1234 por $100.00', '2026-11-20')
  const pagada = datos({ cuentas: [cuentaTarjeta], avisos: [compra, aviso('Recibimos tu pago por $100.00', '2026-12-20')] })
  assert.ok(!alertasDelDia(pagada, '2026-12-25').some((a) => a.includes('Nu crédito')))
  const parcial = datos({ cuentas: [cuentaTarjeta], avisos: [compra, aviso('Recibimos tu pago por $40.00', '2026-12-20')] })
  assert.ok(alertasDelDia(parcial, '2026-12-25').some((a) => a.includes('Nu crédito') && a.includes('$60.00')))
})

// ------------------------------------------------------------ F14 y F16

const venta = (issued, vat = '1600') => ({
  id: 'f' + issued + vat, issued, direction: 'venta', payment: 'cobrada',
  details: {
    uuid: 'U' + issued, issued, total: '11600', currency: 'MXN', cfdiType: 'I',
    issuer: { name: '', rfc: '' }, receiver: { name: '', rfc: '' }, lines: [], platform: '', category: '',
    general: false, attachments: [], vat, vatWithheld: '0', isr: '0', paymentMethod: 'PUE', paidOn: issued,
  },
})
const conSat = (facturas, acuses = [], inicial = '2026-10') => ({
  settings: readSettings({ regimen: '626', saldoInicial: { mes: inicial, monto: '0' }, finanzas: { cuentas: [] } }),
  facturas, acuses, avisos: [], hoy: '2026-12-15',
})
const satDe = (d) => alertasDelDia(d, '2026-12-15').filter((a) => a.startsWith('Pago al SAT'))

test('F14: un mes con acuse pagado (pago, fecha y folio) no avisa del pago al SAT', () => {
  const acuse = { month: '2026-11', dueDate: '2026-12-17', amount: '1500', vat: '1500', paid: true, paidOn: '2026-12-10', folio: 'ABC' }
  assert.deepEqual(satDe(conSat([venta('2026-11-05')], [acuse])), [])
  // Marcado pagado sin folio no cuenta como pagado: sigue avisando.
  assert.equal(satDe(conSat([venta('2026-11-05')], [{ ...acuse, folio: '' }])).length, 1)
})

test('F14: el pago al SAT dice provisional o faltan datos y nunca lo da como final', () => {
  assert.deepEqual(satDe(conSat([venta('2026-11-05')])), ['Pago al SAT: vence en 2 días (2026-12-17), estimado $1,700.00.'])
  // Octubre sin acuse: el saldo a favor que llega a noviembre es provisional.
  assert.deepEqual(satDe(conSat([venta('2026-10-05'), venta('2026-11-05')], [], '2026-09')), [
    'Pago al SAT: vence en 2 días (2026-12-17), estimado $1,700.00 (provisional).',
  ])
  // IVA pendiente: el total está incompleto.
  assert.deepEqual(satDe(conSat([venta('2026-11-05', '')])), ['Pago al SAT: vence en 2 días (2026-12-17), estimado $0.00 (faltan datos).'])
})

test('F16: si el informe falla el día 2, las alertas igual salen y el dueño recibe una nota', async () => {
  const enviados = []
  const errores = []
  const compra = aviso('Compraste en Tienda con tu tarjeta con terminación 1234 por $100.00', '2026-12-05')
  const d = datos({ cuentas: [{ ...cuentaTarjeta, limite: 3 }], avisos: [compra], hoy: '2027-01-02' })
  const r = await correrDiario('2027-01-02', {
    cargarDatos: async () => d,
    informe: async () => { throw new Error('529 overloaded') },
    enviar: async (t) => { enviados.push(t) },
    registrarError: (e) => errores.push(e.message),
  })
  assert.equal(enviados.length, 2, enviados.join('|'))
  assert.match(enviados[0], /^Alertas de hoy\n- Tarjeta Nu crédito: vence mañana \(2027-01-03\)/)
  assert.equal(enviados[1], falloInforme('2026-12'))
  assert.deepEqual(r, enviados)
  assert.deepEqual(errores, ['529 overloaded'])
})

test('F16: si no se pueden leer los datos el dueño recibe una nota corta sin el error', async () => {
  const enviados = []
  const errores = []
  await correrDiario('2026-12-20', {
    cargarDatos: async () => { throw new Error('No se pudo leer la tabla facturas de Appwrite (HTTP 401).') },
    informe: async () => 'no se llama',
    enviar: async (t) => { enviados.push(t) },
    registrarError: (e) => errores.push(e.message),
  })
  assert.deepEqual(enviados, [FALLO_DIARIO])
  assert.ok(!FALLO_DIARIO.includes('401'))
  assert.equal(errores.length, 1)
})

test('F16: si Telegram falla al mandar la nota, se registra y no truena', async () => {
  const errores = []
  const r = await correrDiario('2026-12-20', {
    cargarDatos: async () => { throw new Error('a') },
    informe: async () => '',
    enviar: async () => { throw new Error('Telegram rechazó el mensaje (HTTP 500).') },
    registrarError: (e) => errores.push(e.message),
  })
  assert.deepEqual(r, [])
  assert.deepEqual(errores, ['a', 'Telegram rechazó el mensaje (HTTP 500).'])
})

test('un movimiento de cajita sin registrar avisa en singular, aparte de por revisar', () => {
  // Cuenta Nu con su cajita, capturadas el 2026-12-01; un aviso de cajita después.
  const saldos = [{ mes: '2026-12', fecha: '2026-12-01', monto: '1000.00' }]
  const cuentas = [
    { id: 'nu', nombre: 'Nu Débito', institucion: 'Nu', tipo: 'cuenta', saldos },
    { id: 'cj', nombre: 'Cajita', institucion: 'Nu', tipo: 'apartado', madre: 'nu', saldos },
  ]
  const cajita = aviso('Lo haremos crecer.', '2026-12-18')
  cajita.payload.titulo = 'Agregaste dinero a tu Cajita 💰'
  const a = alertasDelDia(datos({ cuentas, avisos: [cajita] }), '2026-12-20')
  assert.ok(a.includes('Tienes 1 movimiento de cajita sin registrar.'), a.join('|'))
  assert.ok(!a.some((x) => x.includes('por revisar')), a.join('|'))
})

test('caso del dueño: «Recibimos tu pago» en el título baja lo que falta pagar y nada sale desactualizado', () => {
  const debito = { id: 'd1', nombre: 'Débito Nu', institucion: 'Nu', tipo: 'cuenta', saldos: [{ mes: '2026-12', fecha: '2026-12-01', monto: '20000.00' }] }
  const tarjeta = { ...cuentaTarjeta, saldos: [{ mes: '2026-12', fecha: '2026-12-01', monto: '5000.00' }] }
  const pago = aviso('¡Muchas gracias! Con tu pago puntual cuidas tu historial…', '2026-12-15')
  pago.payload.titulo = 'Recibimos tu pago por $3,000.00'
  const d = datos({
    cuentas: [debito, tarjeta],
    avisos: [aviso('Compraste en Tienda con tu tarjeta con terminación 1234 por $5,000.00', '2026-11-20'), pago],
  })
  const a = alertasDelDia(d, '2026-12-25')
  assert.ok(a.includes('Tarjeta Nu crédito: vence en 3 días (2026-12-28), a pagar $2,000.00.'), a.join('|'))
  assert.ok(!a.some((x) => x.includes('revisar') || x.includes('actualiza')), a.join('|'))
})
