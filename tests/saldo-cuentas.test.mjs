import test from 'node:test'
import assert from 'node:assert/strict'
import { estimados, factor, notaDebito, rendimientoDelDia } from '../src/rendimiento.ts'
import { aplicar, bancoConComprasDebito, leerAviso, movimientosDe } from '../src/movimientos.ts'
import { esPagoDeTarjeta } from '../src/tarjetas.ts'
import { units } from '../src/model.ts'

// Datos falsos y genéricos: una cuenta y un apartado de Nu, una tarjeta Nu,
// una cuenta BBVA con su tarjeta. Saldos del 2026-12-01 sin hora de captura.
const NU = 'com.nu.production'
const BBVA = 'com.bancomer.mbanking'
const HOY = '2026-12-18'
const saldo = (fecha, monto, o = {}) => ({ mes: fecha.slice(0, 7), fecha, monto, ...o })
const finanzas = (extra = []) => ({
  cuentas: [
    { id: 'nu', nombre: 'Cuenta Uno', institucion: 'Nu', tipo: 'cuenta', saldos: [saldo('2026-12-01', '5000.00')] },
    { id: 'caja', nombre: 'Apartado Uno', institucion: 'Nu', tipo: 'apartado', madre: 'nu', saldos: [saldo('2026-12-01', '800.00')] },
    { id: 'cnu', nombre: 'Crédito Uno', institucion: 'Nu', tipo: 'tarjeta', saldos: [] },
    { id: 'bbva', nombre: 'Cuenta Dos', institucion: 'BBVA', tipo: 'cuenta', saldos: [saldo('2026-12-01', '3000.00')] },
    { id: 'oro', nombre: 'Crédito Dos', institucion: 'BBVA', tipo: 'tarjeta', saldos: [] },
    ...extra,
  ],
})

let n = 0
function aviso(fuente, titulo, texto, fecha, extra = {}) {
  n++
  return {
    id: 'a' + String(n).padStart(3, '0'),
    month: fecha.slice(0, 7),
    fecha,
    fuente,
    estado: 'nuevo',
    payload: { eventId: 'e' + n, tipoMensaje: 'notification', recibido: fecha + 'T12:00:00Z', fuente, titulo, texto, ...extra },
  }
}
const deposito = (fecha, monto, extra) =>
  aviso(NU, '¡Recibiste una transferencia!', `Recibiste $${monto} en tu Cuenta Nu.`, fecha, extra)
const enviaste = (fecha, monto) => aviso(NU, 'Nu', `Enviaste $${monto} a Persona Ejemplo.`, fecha)
const pagoServicio = (fecha, monto) => aviso(NU, 'Nu', `El pago de $${monto} a Servicio Ejemplo fue exitoso.`, fecha)
const recibimos = (fecha, monto) => aviso(NU, 'Pago recibido', `Recibimos tu pago por $${monto}`, fecha)
const compraNu = (fecha, monto) => aviso(NU, 'Nu', `Compraste en Tienda Ejemplo por $${monto}`, fecha)
const cargoBbva = (fecha, monto) => aviso(BBVA, 'BBVA', `Se hizo un cargo a tu cuenta *1234 de $${monto}.`, fecha)
const abonoBbva = (fecha, monto) => aviso(BBVA, 'BBVA', `Tienes un abono a tu cuenta *1234 de $${monto}.`, fecha)
const tddBbva = (fecha, monto) => aviso(BBVA, 'BBVA', `Compra con TDD 1234 en TIENDA EJEMPLO $${monto} 15 mayo`, fecha)
const manual = (fecha, monto, cuentaId, o = {}) => ({
  id: 'm' + ++n,
  month: fecha.slice(0, 7),
  fecha,
  fuente: 'manual',
  estado: 'revisado',
  payload: {
    eventId: '',
    tipoMensaje: 'manual',
    recibido: '',
    fuente: 'manual',
    texto: '',
    manual: { monto, comercio: 'Tienda Ejemplo', categoria: 'Otros', cuentaId, banco: 'Nu', medio: 'cuenta', capturado: fecha + 'T12:00:00.000Z', ...o },
  },
})

const movs = (avisos, acuses = []) => movimientosDe(avisos, [], acuses)
const saldos = (f, avisos, hoy = HOY, acuses = []) => {
  const e = estimados(f, movs(avisos, acuses), hoy)
  return Object.fromEntries([...e].map(([id, v]) => [id, v.monto]))
}

// ---------------------------------------------------------------- sentido

test('sentido: lo fija el lector para lo que mueve dinero de una cuenta', () => {
  const s = (a) => leerAviso(a).sentido
  assert.equal(s(deposito('2026-12-05', '1,000.00')), 'entra')
  assert.equal(s(enviaste('2026-12-05', '300.00')), 'sale')
  assert.equal(s(pagoServicio('2026-12-05', '450.00')), 'sale')
  assert.equal(s(cargoBbva('2026-12-05', '700.00')), 'sale')
  assert.equal(s(abonoBbva('2026-12-05', '700.00')), 'entra')
  assert.equal(s(tddBbva('2026-12-05', '89.50')), 'sale')
  assert.equal(s(aviso('com.mercadopago.wallet', 'Mercado Pago', 'Recibiste $300.00', '2026-12-05')), 'entra')
  assert.equal(s(aviso('com.mercadopago.wallet', 'Mercado Pago', 'Pagaste $120.00 a Tienda Ejemplo.', '2026-12-05')), 'sale')
  // Nunca en compras con tarjeta de crédito, del lado tarjeta, cajitas ni manuales.
  assert.equal(s(compraNu('2026-12-05', '120.00')), undefined)
  assert.equal(s(aviso(BBVA, 'BBVA', 'COMPRA TDC EN TIENDA EJEMPLO $120.00', '2026-12-05')), undefined)
  assert.equal(s(recibimos('2026-12-05', '1,500.00')), undefined)
  assert.equal(s(aviso(NU, 'Agregaste dinero a tu cajita', 'Agregaste dinero a tu cajita Uno', '2026-12-05')), undefined)
  assert.equal(s(manual('2026-12-05', '250.00', 'nu')), undefined)
})

test('sentido: sobrevive a reglas, correcciones y emparejamientos', () => {
  const a = deposito('2026-12-05', '1,000.00', { correccion: { tipo: 'gasto' } })
  const r = aplicar(leerAviso(a), a, [{ texto: 'transferencia', tipo: 'impuestos' }])
  assert.deepEqual([r.tipo, r.sentido], ['gasto', 'entra'])
  const [cargo, dep] = movs([deposito('2026-12-05', '700.00'), cargoBbva('2026-12-05', '700.00')]).sort((x, y) =>
    x.banco.localeCompare(y.banco),
  )
  assert.deepEqual([cargo.banco, cargo.tipo, cargo.origen, cargo.sentido], ['BBVA', 'traspaso', 'pareja', 'sale'])
  assert.deepEqual([dep.banco, dep.tipo, dep.origen, dep.sentido], ['Nu', 'traspaso', 'pareja', 'entra'])
})

test('esPagoDeTarjeta: el filtro exacto de pagosDeTarjeta', () => {
  const [cargo] = movs([cargoBbva('2026-12-05', '700.00')])
  assert.equal(esPagoDeTarjeta(cargo), true)
  assert.equal(esPagoDeTarjeta({ ...cargo, origen: 'pareja' }), false)
  assert.equal(esPagoDeTarjeta({ ...cargo, tipo: 'impuestos' }), false)
  assert.equal(esPagoDeTarjeta({ ...cargo, monto: null }), false)
  const [r] = movs([recibimos('2026-12-05', '1,500.00')])
  assert.equal(esPagoDeTarjeta(r), true)
})

// ---------------------------------------------------------------- estimados

test('un depósito a la cuenta Nu posterior al saldo suma; del mismo día o anterior no', () => {
  const e = estimados(finanzas(), movs([deposito('2026-12-05', '1,000.00')]), HOY).get('nu')
  assert.equal(e.monto, units('6000.00'))
  assert.equal(e.estado, 'estimado')
  assert.equal(saldos(finanzas(), [deposito('2026-12-01', '1,000.00')]).nu, units('5000.00'))
  assert.equal(saldos(finanzas(), [deposito('2026-11-28', '1,000.00')]).nu, units('5000.00'))
  // Posterior a hoy: todavía no.
  assert.equal(saldos(finanzas(), [deposito('2026-12-20', '1,000.00')]).nu, units('5000.00'))
})

test('con hora de captura: un depósito del mismo día antes de la captura no suma; después sí', () => {
  // Capturado el 2026-12-10 a las 14:00 de México (20:00 UTC).
  const f = finanzas()
  f.cuentas[0] = { ...f.cuentas[0], saldos: [saldo('2026-12-10', '5000.00', { capturado: '2026-12-10T20:00:00.000Z' })] }
  const antes = deposito('2026-12-10', '1,000.00', { recibido: '2026-12-10T18:00:00Z' })
  const despues = deposito('2026-12-10', '400.00', { recibido: '2026-12-11T03:00:00Z' })
  assert.equal(saldos(f, [antes], '2026-12-10').nu, units('5000.00'))
  assert.equal(saldos(f, [antes, despues], '2026-12-10').nu, units('5400.00'))
})

test('«Enviaste» y «El pago de … fue exitoso» restan de la cuenta Nu', () => {
  const s = saldos(finanzas(), [enviaste('2026-12-05', '300.00'), pagoServicio('2026-12-06', '450.00')])
  assert.equal(s.nu, units('4250.00'))
  assert.equal(s.bbva, units('3000.00'))
  assert.equal(s.caja, units('800.00'))
})

test('emparejados como traspaso entre Nu y BBVA: suma a uno y resta al otro', () => {
  const s = saldos(finanzas(), [deposito('2026-12-05', '700.00'), cargoBbva('2026-12-05', '700.00')])
  assert.equal(s.nu, units('5700.00'))
  assert.equal(s.bbva, units('2300.00'))
  const t = saldos(finanzas(), [enviaste('2026-12-07', '200.00'), abonoBbva('2026-12-08', '200.00')])
  assert.equal(t.nu, units('4800.00'))
  assert.equal(t.bbva, units('3200.00'))
})

test('cargo BBVA que paga la tarjeta Nu con «Recibimos tu pago»: resta una sola vez de BBVA', () => {
  const s = saldos(finanzas(), [cargoBbva('2026-12-05', '1,500.00'), recibimos('2026-12-06', '1,500.00')])
  assert.equal(s.bbva, units('1500.00'))
  assert.equal(s.nu, units('5000.00'))
  // Un cargo BBVA sin pareja que sigue siendo pago de tarjeta también resta una vez.
  assert.equal(saldos(finanzas(), [cargoBbva('2026-12-05', '1,500.00')]).bbva, units('1500.00'))
})

test('«Recibimos tu pago» solo y un «Enviaste» del mismo monto a ≤ 2 días en Nu: resta una vez', () => {
  const una = saldos(finanzas(), [enviaste('2026-12-05', '1,500.00'), recibimos('2026-12-07', '1,500.00')])
  assert.equal(una.nu, units('3500.00'))
  // También con «El pago de … fue exitoso».
  assert.equal(saldos(finanzas(), [pagoServicio('2026-12-06', '1,500.00'), recibimos('2026-12-06', '1,500.00')]).nu, units('3500.00'))
  // A 3 días o con otro monto: son dos salidas distintas.
  assert.equal(saldos(finanzas(), [enviaste('2026-12-04', '1,500.00'), recibimos('2026-12-07', '1,500.00')]).nu, units('2000.00'))
  assert.equal(saldos(finanzas(), [enviaste('2026-12-05', '1,400.00'), recibimos('2026-12-06', '1,500.00')]).nu, units('2100.00'))
  // Cada aviso se usa una vez: dos envíos y un pago restan dos veces el monto.
  const dos = saldos(finanzas(), [enviaste('2026-12-05', '1,000.00'), enviaste('2026-12-06', '1,000.00'), recibimos('2026-12-06', '1,000.00')])
  assert.equal(dos.nu, units('3000.00'))
  // El pago sale en la fecha del envío: si el envío ya estaba en el saldo, no resta.
  const f = finanzas()
  f.cuentas[0] = { ...f.cuentas[0], saldos: [saldo('2026-12-05', '5000.00')] }
  assert.equal(saldos(f, [enviaste('2026-12-05', '1,500.00'), recibimos('2026-12-06', '1,500.00')]).nu, units('5000.00'))
})

test('«Recibimos tu pago» solo y una salida de otra cuenta que paga a ese banco: resta una vez, de la que pagó', () => {
  const MP = 'com.mercadopago.wallet'
  const mp = { id: 'mp', nombre: 'Cuenta Tres', institucion: 'Mercado Pago', tipo: 'cuenta', saldos: [saldo('2026-12-01', '1000.00')] }
  const pagaNu = aviso(MP, 'Mercado Pago', 'Pagaste $500.00 a Nu Mexico.', '2026-12-05')
  const s = saldos(finanzas([mp]), [pagaNu, recibimos('2026-12-05', '500.00')])
  assert.equal(s.mp, units('500.00'))
  assert.equal(s.nu, units('5000.00'))
  // Una salida de otra cuenta a quien no es el banco de la tarjeta es otro gasto: restan los dos.
  const otro = aviso(MP, 'Mercado Pago', 'Pagaste $500.00 a Tienda Ejemplo.', '2026-12-05')
  const t = saldos(finanzas([mp]), [otro, recibimos('2026-12-05', '500.00')])
  assert.equal(t.mp, units('500.00'))
  assert.equal(t.nu, units('4500.00'))
  // A 3 días: dos salidas distintas.
  const lejos = aviso(MP, 'Mercado Pago', 'Pagaste $500.00 a Nu Mexico.', '2026-12-02')
  const u = saldos(finanzas([mp]), [lejos, recibimos('2026-12-05', '500.00')])
  assert.equal(u.mp, units('500.00'))
  assert.equal(u.nu, units('4500.00'))
})

test('un cargo BBVA marcado como impuestos por un acuse resta una vez', () => {
  const acuse = { amount: '700.00', paidOn: '2026-12-05', paid: true, folio: 'F1' }
  const m = movs([cargoBbva('2026-12-05', '700.00')], [acuse])
  assert.equal(m[0].tipo, 'impuestos')
  assert.equal(saldos(finanzas(), [cargoBbva('2026-12-05', '700.00')], HOY, [acuse]).bbva, units('2300.00'))
  // Corregido a gasto por el dueño: también resta una vez.
  const corregido = cargoBbva('2026-12-05', '700.00')
  corregido.payload.correccion = { tipo: 'gasto' }
  assert.equal(saldos(finanzas(), [corregido]).bbva, units('2300.00'))
})

test('compra con débito BBVA resta de la cuenta BBVA; «Compraste» de Nu no toca la cuenta', () => {
  const s = saldos(finanzas(), [tddBbva('2026-12-05', '89.50'), compraNu('2026-12-05', '120.00')])
  assert.equal(s.bbva, units('2910.50'))
  assert.equal(s.nu, units('5000.00'))
})

test('corrección a ignorado no cuenta; una de ingreso a gasto sigue sumando', () => {
  const ign = deposito('2026-12-05', '1,000.00', { correccion: { tipo: 'ignorado' } })
  assert.equal(saldos(finanzas(), [ign]).nu, units('5000.00'))
  const rev = deposito('2026-12-05', '1,000.00', { correccion: { tipo: 'revisar' } })
  assert.equal(saldos(finanzas(), [rev]).nu, units('5000.00'))
  const gasto = deposito('2026-12-05', '1,000.00', { correccion: { tipo: 'gasto' } })
  assert.equal(saldos(finanzas(), [gasto]).nu, units('6000.00'))
})

test('título reconocido con publicidad solo en el cuerpo: por revisar con el sentido del lector; corregido, cuenta', () => {
  const a = aviso(NU, 'Enviaste $500.00 a Persona Ejemplo.', 'Invita a tus amigos y gana', '2026-12-05')
  const m = leerAviso(a)
  assert.deepEqual([m.tipo, m.monto, m.sentido], ['revisar', units('500.00'), 'sale'])
  // Por revisar no mueve el saldo; corregido a gasto, resta.
  assert.equal(saldos(finanzas(), [a]).nu, units('5000.00'))
  const c = aviso(NU, 'Enviaste $500.00 a Persona Ejemplo.', 'Invita a tus amigos y gana', '2026-12-05', { correccion: { tipo: 'gasto' } })
  assert.equal(saldos(finanzas(), [c]).nu, units('4500.00'))
})

test('gasto anotado a mano: con cuenta o apartado resta; con tarjeta o cuenta borrada no toca cuentas', () => {
  assert.equal(saldos(finanzas(), [manual('2026-12-05', '250.00', 'nu')]).nu, units('4750.00'))
  assert.equal(saldos(finanzas(), [manual('2026-12-05', '50.00', 'caja')]).caja, units('750.00'))
  const original = saldos(finanzas(), [])
  assert.deepEqual(saldos(finanzas(), [manual('2026-12-05', '250.00', 'cnu', { medio: 'tarjeta' })]), original)
  assert.deepEqual(saldos(finanzas(), [manual('2026-12-05', '250.00', 'borrada')]), original)
  // Del día del saldo (sin hora: otro día de captura) ya está en el saldo.
  assert.equal(saldos(finanzas(), [manual('2026-12-01', '250.00', 'nu')]).nu, units('5000.00'))
})

test('un banco con dos cuentas: el aviso no toca ninguna', () => {
  const f = finanzas([{ id: 'nu2', nombre: 'Cuenta Tres', institucion: 'Nu', tipo: 'cuenta', saldos: [saldo('2026-12-01', '100.00')] }])
  const s = saldos(f, [deposito('2026-12-05', '1,000.00'), enviaste('2026-12-06', '50.00')])
  assert.equal(s.nu, units('5000.00'))
  assert.equal(s.nu2, units('100.00'))
})

test('una salida mayor que el saldo deja $0, en cero y desactualizado', () => {
  const e = estimados(finanzas(), movs([enviaste('2026-12-05', '6,000.00')]), HOY).get('nu')
  assert.equal(e.monto, 0n)
  assert.equal(e.enCero, true)
  assert.equal(e.estado, 'desactualizado')
})

test('rendimientoDelDia: un depósito a una cuenta con rendimiento sube la base', () => {
  const f = finanzas()
  f.cuentas[0] = { ...f.cuentas[0], rendimiento: 10, saldos: [saldo('2026-12-01', '10000.00')] }
  const m = movs([deposito('2026-12-05', '1,000.00')])
  const dia = '2026-12-10'
  const r = rendimientoDelDia(f, m, dia)
  const base = estimados(f, m, '2026-12-09').get('nu').monto
  // (10,000 × factor(4) + 1,000) × factor(4)
  const esperado = (10000 * factor(10, 4) + 1000) * factor(10, 4)
  assert.ok(Math.abs(Number(base) / 1e6 - esperado) < 0.01)
  const unDia = (base * BigInt(Math.round(factor(10, 1) * 1e9))) / 1_000_000_000n - base
  assert.deepEqual(r.cuentas.map((c) => [c.id, c.monto]), [['nu', unDia]])
  assert.ok(unDia > (units('10000.00') * BigInt(Math.round(factor(10, 1) * 1e9))) / 1_000_000_000n - units('10000.00'))
})

// ---------------------------------------------------------------- nota de débito

test('bancoConComprasDebito: solo BBVA tiene lector de compras con débito', () => {
  assert.equal(bancoConComprasDebito('BBVA'), true)
  assert.equal(bancoConComprasDebito('Nu'), false)
  assert.equal(bancoConComprasDebito('Mercado Pago'), false)
  assert.equal(bancoConComprasDebito('Banamex'), false)
})

test('notaDebito: según lo que avisa el banco de la cuenta', () => {
  const cuenta = (institucion, tipo = 'cuenta') => ({ id: 'x', nombre: 'Cuenta X', institucion, tipo, saldos: [] })
  assert.equal(
    notaDebito(cuenta('Nu')),
    'No resta tus compras con tarjeta de débito: los avisos de Nu no dicen si fueron con débito o crédito.',
  )
  assert.equal(notaDebito(cuenta('BBVA Bancomer')), null)
  assert.equal(
    notaDebito(cuenta('Mercado Pago')),
    'No resta tus compras con tarjeta de débito: Mercado Pago no avisa de ellas. Anótalas con «Agregar gasto».',
  )
  assert.equal(
    notaDebito(cuenta('Citibanamex')),
    'No resta tus compras con tarjeta de débito: Banamex no avisa de ellas. Anótalas con «Agregar gasto».',
  )
  assert.equal(notaDebito(cuenta('Santander')), null)
  assert.equal(notaDebito(cuenta('')), null)
  // Solo cuentas: ni apartados ni tarjetas.
  assert.equal(notaDebito(cuenta('Nu', 'apartado')), null)
  assert.equal(notaDebito(cuenta('Mercado Pago', 'tarjeta')), null)
})
