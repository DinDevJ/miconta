import test from 'node:test'
import assert from 'node:assert/strict'
import { periodoTarjeta, aPagarEstimado, proximosPagos, bancoTarjeta, cuentaDelMovimiento, pagosDeTarjeta } from '../src/tarjetas.ts'

const M = 1000000n
const tarjeta = (id, o = {}) => ({
  id, nombre: 'Tarjeta ' + id, institucion: 'Nu', tipo: 'tarjeta', saldos: [], ...o,
})
const mov = (o) => ({
  id: o.id ?? 'm' + Math.random(), fecha: '2026-12-01', banco: 'Nu', tipo: 'gasto', monto: 100n * M,
  comercio: 'X', terminacion: '', categoria: 'Otros', origen: 'lector', texto: '', nota: '',
  medio: 'tarjeta', clase: 'compra', ...o,
})

test('periodoTarjeta: corte 13, límite 3', () => {
  const t = tarjeta('a', { corte: 13, limite: 3 })
  assert.deepEqual(periodoTarjeta(t, '2026-12-16'), { desde: '2026-11-14', hasta: '2026-12-13', fechaLimite: '2027-01-03' })
  assert.deepEqual(periodoTarjeta(t, '2026-12-10'), { desde: '2026-10-14', hasta: '2026-11-13', fechaLimite: '2026-12-03' })
  // El día del corte ese periodo ya está cerrado.
  assert.equal(periodoTarjeta(t, '2026-12-13').hasta, '2026-12-13')
})

test('periodoTarjeta: corte 31 en febrero no truena', () => {
  const t = tarjeta('a', { corte: 31, limite: 20 })
  assert.deepEqual(periodoTarjeta(t, '2027-03-05'), { desde: '2027-02-01', hasta: '2027-02-28', fechaLimite: '2027-03-20' })
  assert.equal(periodoTarjeta(t, '2028-03-05').hasta, '2028-02-29')
})

test('periodoTarjeta: el límite es el primer día límite después del corte (mismo mes si es mayor)', () => {
  assert.deepEqual(periodoTarjeta(tarjeta('a', { corte: 5, limite: 25 }), '2026-12-16'), {
    desde: '2026-11-06', hasta: '2026-12-05', fechaLimite: '2026-12-25',
  })
  assert.equal(periodoTarjeta(tarjeta('a', { corte: 20, limite: 5 }), '2026-12-25').fechaLimite, '2027-01-05')
  assert.equal(periodoTarjeta(tarjeta('a', { corte: 15, limite: 31 }), '2026-01-20').fechaLimite, '2026-01-31')
  assert.equal(periodoTarjeta(tarjeta('a', { corte: 10, limite: 5 }), '2026-01-05').hasta, '2025-12-10')
})

test('aPagarEstimado suma gastos del periodo por banco y terminación', () => {
  const t = tarjeta('a', { corte: 13, limite: 3, terminacion: '1234' })
  const movs = [
    mov({ id: '1', fecha: '2026-11-14', terminacion: '1234' }),
    mov({ id: '2', fecha: '2026-12-13', terminacion: '1234', monto: 50n * M }),
    mov({ id: '3', fecha: '2026-11-13', terminacion: '1234' }), // fuera del periodo
    mov({ id: '4', fecha: '2026-12-01', terminacion: '9999' }), // otra tarjeta
    mov({ id: '5', fecha: '2026-12-01', banco: 'BBVA', terminacion: '1234' }), // otro banco
    mov({ id: '6', fecha: '2026-12-01' }), // sin terminación
    mov({ id: '7', fecha: '2026-12-01', tipo: 'traspaso', terminacion: '1234' }),
    mov({ id: '8', fecha: '2026-12-01', tipo: 'impuestos', terminacion: '1234' }),
    mov({ id: '9', fecha: '2026-12-01', tipo: 'revisar', terminacion: '1234' }),
    mov({ id: '10', fecha: '2026-12-01', tipo: 'ingreso', terminacion: '1234' }),
  ]
  const r = aPagarEstimado(t, movs, '2026-12-16', false)
  assert.equal(r.monto, 150n * M)
  assert.equal(r.avisos, 2)
  assert.equal(r.periodo.hasta, '2026-12-13')
  const unica = aPagarEstimado(t, movs, '2026-12-16', true)
  assert.equal(unica.monto, 250n * M)
  assert.equal(unica.avisos, 3)
})

test('aPagarEstimado pasa al periodo abierto cuando el límite ya venció', () => {
  const t = tarjeta('a', { corte: 13, limite: 3, terminacion: '1234' })
  const movs = [
    mov({ fecha: '2026-12-20', terminacion: '1234' }),
    mov({ fecha: '2026-12-01', terminacion: '1234' }),
  ]
  const r = aPagarEstimado(t, movs, '2027-01-10', false)
  assert.deepEqual(r.periodo, { desde: '2026-12-14', hasta: '2027-01-13', fechaLimite: '2027-02-03' })
  assert.equal(r.monto, 100n * M)
})

test('proximosPagos ordena por fecha límite y calcula los días', () => {
  const a = tarjeta('a', { corte: 13, limite: 3, terminacion: '1111' })
  const b = tarjeta('b', { corte: 5, limite: 25, institucion: 'BBVA', terminacion: '2222' })
  const c = tarjeta('c', { institucion: 'Nu', terminacion: '3333' }) // sin corte: no entra
  const cuenta = { id: 'x', nombre: 'X', institucion: 'Nu', tipo: 'cuenta', saldos: [] }
  const movs = [
    mov({ banco: 'BBVA', fecha: '2026-11-02', monto: 70n * M, terminacion: '2222' }), // estado anterior: venció el 25 nov
    mov({ banco: 'BBVA', fecha: '2026-12-02', monto: 5n * M, terminacion: '2222' }),
    mov({ fecha: '2026-12-02', terminacion: '1111' }),
  ]
  const p = proximosPagos([a, b, c, cuenta], movs, '2026-12-16')
  assert.deepEqual(p.map((x) => [x.tarjeta.id, x.fechaLimite, x.dias]), [
    ['b', '2026-12-25', 9],
    ['a', '2027-01-03', 18],
  ])
  assert.deepEqual(p.map((x) => x.monto), [5n * M, 100n * M])
})

test('aPagarEstimado toma el estado más antiguo cuyo límite no ha pasado', () => {
  // Corte y límite el mismo día: el día 10 cierra un periodo y vence el anterior.
  const t = tarjeta('a', { corte: 10, limite: 10, terminacion: '1234' })
  const movs = [mov({ fecha: '2026-11-05', terminacion: '1234' }), mov({ fecha: '2026-12-01', terminacion: '1234', monto: 7n * M })]
  const r = aPagarEstimado(t, movs, '2026-12-10', false)
  assert.deepEqual(r.periodo, { desde: '2026-10-11', hasta: '2026-11-10', fechaLimite: '2026-12-10' })
  assert.equal(r.monto, 100n * M)
  // Al día siguiente ese estado quedó atrás y toca el que cerró el 10.
  const s = aPagarEstimado(t, movs, '2026-12-11', false)
  assert.deepEqual(s.periodo, { desde: '2026-11-11', hasta: '2026-12-10', fechaLimite: '2027-01-10' })
  assert.equal(s.monto, 7n * M)
  // Límite mayor que el corte: ya pasó el 25 y se estima el periodo abierto.
  const u = tarjeta('u', { corte: 5, limite: 25 })
  assert.deepEqual(aPagarEstimado(u, [], '2026-12-26', false).periodo, {
    desde: '2026-12-06', hasta: '2027-01-05', fechaLimite: '2027-01-25',
  })
})

test('proximosPagos: una tarjeta única del banco recibe los avisos sin terminación', () => {
  const a = tarjeta('a', { corte: 13, limite: 3 })
  const b = tarjeta('b', { corte: 13, limite: 3, institucion: 'BBVA' })
  const movs = [mov({ fecha: '2026-12-02' }), mov({ banco: 'BBVA', fecha: '2026-12-02' })]
  assert.equal(proximosPagos([a, b], movs, '2026-12-16')[0].monto, 100n * M)
  const dos = tarjeta('c', { corte: 13, limite: 3, terminacion: '4444' })
  assert.equal(proximosPagos([a, dos], movs, '2026-12-16').find((x) => x.tarjeta.id === 'a').monto, 0n)
})

test('bancoTarjeta reconoce el banco por institución', () => {
  const b = (institucion) => bancoTarjeta(tarjeta('a', { institucion }))
  assert.equal(b('nu'), 'Nu')
  assert.equal(b('Nu México'), 'Nu')
  assert.equal(b('bbva'), 'BBVA')
  assert.equal(b('MERCADO PAGO'), 'Mercado Pago')
  assert.equal(b('Banamex'), 'Banamex')
  assert.equal(b('Santander'), null)
  assert.equal(b('Nuevo Banco'), null)
})

// ---------------------------------------------------------------- revisión final (dominio)

import { movimientosDe } from '../src/movimientos.ts'

const NU = 'com.nu.production'
const BBVA = 'com.bancomer.mbanking'
const MP = 'com.mercadopago.wallet'
let k = 0
const aviso = (fuente, texto, fecha) => {
  k++
  return {
    id: 'av' + k, month: fecha.slice(0, 7), fecha, fuente, estado: 'nuevo',
    payload: { eventId: 'e' + k, tipoMensaje: 'notification', recibido: fecha + 'T12:00:00Z', fuente, titulo: 'Aviso', texto },
  }
}

test('F9/F22: transferencias y pagos de servicio de la cuenta Nu no cuentan en la tarjeta', () => {
  const t = tarjeta('nu', { corte: 5, limite: 25, terminacion: '1234' })
  const movs = movimientosDe(
    [
      aviso(NU, 'Compraste en OXXO con tu tarjeta con terminación 1234 por $3,000.00.', '2026-11-10'),
      aviso(NU, 'Enviaste $5,000.00 a Juan Perez.', '2026-11-11'),
      aviso(NU, 'El pago de $450.00 a CFE fue exitoso.', '2026-11-12'),
    ],
    [],
    [],
  )
  const [p] = proximosPagos([t], movs, '2026-12-20')
  assert.equal(p.monto, 3000n * M)
  assert.equal(p.avisos, 1)
  assert.equal(p.fechaLimite, '2026-12-25')

  const t2 = tarjeta('nu2', { corte: 20, limite: 10, terminacion: '1111' })
  const movs2 = movimientosDe(
    [
      aviso(NU, 'Enviaste $1,000.00 a JUAN PEREZ.', '2026-12-01'),
      aviso(NU, 'Compraste en CAFE DEMO con tu tarjeta con terminación 1111 por $155.00', '2026-12-02'),
      aviso(NU, 'El pago de $450 a CFE fue exitoso', '2026-12-03'),
      aviso(NU, 'Compraste en TIENDA por $45.00', '2026-12-04'), // compra sin terminación, tarjeta única
    ],
    [],
    [],
  )
  const r = aPagarEstimado(t2, movs2, '2026-12-16', true)
  assert.equal(r.monto, 200n * M)
  assert.equal(r.avisos, 2)

  // Mercado Pago: "Pagaste" sale de la cuenta, no de una tarjeta.
  const mp = tarjeta('mp', { institucion: 'Mercado Pago', corte: 20, limite: 10 })
  const mpMovs = movimientosDe([aviso(MP, 'Pagaste $120.00 a ALIEXPRESS', '2026-12-02')], [], [])
  assert.equal(aPagarEstimado(mp, mpMovs, '2026-12-16', true).monto, 0n)
})

test('F10: los pagos a la tarjeta después del corte se restan del estimado (mínimo 0)', () => {
  const t = tarjeta('nu', { corte: 5, limite: 25, terminacion: '1234' })
  const compra = aviso(NU, 'Compraste en OXXO con tu tarjeta con terminación 1234 por $3,000.00.', '2026-11-10')
  const est = (avisos, hoy = '2026-12-20') => proximosPagos([t], movimientosDe(avisos, [], []), hoy)[0].monto
  assert.equal(est([compra]), 3000n * M)
  assert.equal(est([compra, aviso(NU, 'Recibimos tu pago por $3,000.00', '2026-12-10')]), 0n)
  assert.equal(est([compra, aviso(NU, 'Recibimos tu pago por $1,000.00', '2026-12-10')]), 2000n * M)
  assert.equal(est([compra, aviso(NU, 'Recibimos tu pago por $5,000.00', '2026-12-10')]), 0n)
  // Un pago dentro del periodo (antes del corte) es del estado anterior.
  assert.equal(est([compra, aviso(NU, 'Recibimos tu pago por $1,000.00', '2026-12-04')]), 3000n * M)
  // Un pago con fecha posterior a hoy todavía no cuenta.
  assert.equal(est([compra, aviso(NU, 'Recibimos tu pago por $1,000.00', '2026-12-21')]), 3000n * M)
  // Pagar otra tarjeta (otro banco) no cambia esta.
  assert.equal(est([compra, aviso(BBVA, 'Se hizo un cargo a tu cuenta *5678 de $1,000.00.', '2026-12-10')]), 3000n * M)

  // BBVA: el cargo a la cuenta que paga la tarjeta se resta de la tarjeta BBVA.
  const b = tarjeta('bbva', { institucion: 'BBVA', corte: 5, limite: 25, terminacion: '9999' })
  const bmovs = movimientosDe(
    [
      aviso(BBVA, 'COMPRA TDC EN SORIANA $3,000.00 10 oct', '2026-10-10'),
      aviso(BBVA, 'Se hizo un cargo a tu cuenta *5678 de $1,200.00.', '2026-11-10'),
    ],
    [],
    [],
  )
  const [pb] = proximosPagos([b], bmovs, '2026-11-20')
  assert.equal(pb.fechaLimite, '2026-11-25')
  assert.equal(pb.monto, 1800n * M)
})

test('F12: bancoTarjeta reconoce los nombres comunes de cada banco', () => {
  const b = (institucion) => bancoTarjeta(tarjeta('a', { institucion }))
  for (const nombre of ['Nu México', 'Nu Mexico', 'NU', 'Nubank', 'Nu Bank', 'Nu Méx.']) assert.equal(b(nombre), 'Nu', nombre)
  for (const nombre of ['BBVA Bancomer', 'Bancomer', 'BBVA México', 'bbva']) assert.equal(b(nombre), 'BBVA', nombre)
  for (const nombre of ['Mercado Pago', 'MercadoPago', 'mercado pago mx', 'Mercado Pago (MP)']) assert.equal(b(nombre), 'Mercado Pago', nombre)
  for (const nombre of ['Citibanamex', 'Citi Banamex', 'Banamex', 'Banco Nacional de México']) assert.equal(b(nombre), 'Banamex', nombre)
  for (const nombre of ['Santander', 'Nuevo Banco', '', 'Banorte']) assert.equal(b(nombre), null, nombre)
})

// ---- Revisión final (UI): F25
import { ayudaTarjetas } from '../src/tarjetas.ts'

test('ayudaTarjetas: pide agregar tarjeta solo si no hay; si falta corte o pago, pide completarlos', () => {
  const cuenta = { id: 'c', nombre: 'Cuenta', institucion: 'BBVA', tipo: 'cuenta', saldos: [] }
  const completa = { id: 'a', nombre: 'Nu Demo', institucion: 'Nu', tipo: 'tarjeta', corte: 20, limite: 10, saldos: [] }
  const sinDias = { id: 'b', nombre: 'BBVA Azul', institucion: 'BBVA', tipo: 'tarjeta', terminacion: '0000', saldos: [] }
  const sinPago = { id: 'd', nombre: 'MP', institucion: 'Mercado Pago', tipo: 'tarjeta', corte: 5, saldos: [] }
  assert.match(ayudaTarjetas([cuenta]), /^Agrega tu tarjeta de crédito/)
  assert.equal(ayudaTarjetas([cuenta, completa]), null)
  assert.equal(
    ayudaTarjetas([cuenta, sinDias]),
    'Completa el día de corte y de pago de BBVA Azul para estimar cuánto pagar.',
  )
  assert.equal(
    ayudaTarjetas([completa, sinDias, sinPago]),
    'Completa el día de corte y de pago de BBVA Azul y MP para estimar cuánto pagar.',
  )
})

test('cuentaDelMovimiento: compra con tarjeta por terminación, o la única tarjeta del banco', () => {
  const nuCredito = tarjeta('nc', { nombre: 'Nu crédito', terminacion: '1234' })
  const bbva = tarjeta('bb', { nombre: 'BBVA Azul', institucion: 'BBVA Bancomer', terminacion: '9876' })
  const cuentaNu = { id: 'cn', nombre: 'Cuenta Nu', institucion: 'Nu', tipo: 'cuenta', saldos: [] }
  const cuentas = [nuCredito, bbva, cuentaNu]
  assert.equal(cuentaDelMovimiento(mov({ terminacion: '1234' }), cuentas), 'Nu crédito')
  assert.equal(cuentaDelMovimiento(mov({ terminacion: '' }), cuentas), 'Nu crédito')
  assert.equal(cuentaDelMovimiento(mov({ terminacion: '5555' }), cuentas), 'Tarjeta 5555')
  assert.equal(cuentaDelMovimiento(mov({ banco: 'BBVA' }), cuentas), 'BBVA Azul')
  // Dos tarjetas Nu y el aviso sin terminación: no se adivina.
  const dos = [...cuentas, tarjeta('n2', { nombre: 'Nu 2', terminacion: '4321' })]
  assert.equal(cuentaDelMovimiento(mov({ terminacion: '' }), dos), 'Tarjeta')
})

test('cuentaDelMovimiento: transferencia desde la cuenta, sin tarjetas ni apartados', () => {
  const cuentaNu = { id: 'cn', nombre: 'Cuenta Nu', institucion: 'Nu', tipo: 'cuenta', saldos: [] }
  const cajita = { id: 'cj', nombre: 'Cajita IVA', institucion: 'Nu', tipo: 'apartado', saldos: [] }
  const envio = mov({ medio: 'cuenta', clase: 'transferencia' })
  assert.equal(cuentaDelMovimiento(envio, [cuentaNu, cajita, tarjeta('nc')]), 'Cuenta Nu')
  assert.equal(cuentaDelMovimiento(envio, [cajita]), 'Cuenta')
  assert.equal(cuentaDelMovimiento(mov({ medio: 'cuenta', banco: 'BBVA', terminacion: '0001' }), []), 'Cuenta 0001')
  // Por revisar o ignorado: sin medio, sin cuenta.
  assert.equal(cuentaDelMovimiento(mov({ medio: undefined, tipo: 'revisar' }), [cuentaNu]), '')
})

test('pagosDeTarjeta: cargo de BBVA a la cuenta sin pareja → única cuenta y tarjeta del banco', () => {
  const cuenta = (id, institucion = 'BBVA') => ({ id, nombre: 'Cuenta ' + id, institucion, tipo: 'cuenta', saldos: [] })
  const oro = tarjeta('oro', { institucion: 'BBVA', terminacion: '1111' })
  const azul = tarjeta('azul', { institucion: 'BBVA', terminacion: '2222' })
  const pago = mov({ id: 'p', banco: 'BBVA', tipo: 'traspaso', clase: 'pagoTarjeta', medio: 'cuenta', terminacion: '' })
  const cuentas = [cuenta('n'), cuenta('x', 'Nu'), oro, tarjeta('nu', { institucion: 'Nu' })]
  const uno = (movs, cs) => {
    const r = pagosDeTarjeta(movs, cs)
    return r.size === 0 ? null : r.get('p')
  }
  const r = uno([pago], cuentas)
  assert.equal(r.cuenta.id, 'n')
  assert.equal(r.tarjeta.id, 'oro')
  assert.equal(r.monto, 100n * M)
  assert.equal(r.fecha, '2026-12-01')
  // Dos tarjetas BBVA: decide la terminación; sin ella no se sabe cuál.
  assert.equal(uno([{ ...pago, terminacion: '2222' }], [...cuentas, azul]).tarjeta.id, 'azul')
  assert.equal(uno([pago], [...cuentas, azul]).tarjeta, null)
  // Dos cuentas BBVA, o ninguna: no se sabe de dónde salió, pero sí qué tarjeta se pagó.
  assert.equal(uno([pago], [...cuentas, cuenta('m')]).cuenta, null)
  assert.equal(uno([pago], [...cuentas, cuenta('m')]).tarjeta.id, 'oro')
  assert.equal(uno([pago], [oro]).cuenta, null)
  // Sin tarjeta de ese banco: se sabe la cuenta, no la tarjeta.
  assert.equal(uno([pago], [cuenta('n')]).tarjeta, null)
  // Solo traspasos de pago de tarjeta, con monto y sin pareja de transferencia.
  assert.equal(uno([{ ...pago, monto: null }], cuentas), null)
  assert.equal(uno([{ ...pago, origen: 'pareja' }], cuentas), null)
  assert.equal(uno([{ ...pago, clase: 'transferencia' }], cuentas), null)
  assert.equal(uno([{ ...pago, tipo: 'gasto', origen: 'correccion' }], cuentas), null)
})

// Datos falsos del caso del dueño: cuenta y tarjeta Nu, cuenta y tarjeta BBVA.
const cta = (id, institucion, o = {}) => ({ id, nombre: 'Cuenta ' + id, institucion, tipo: 'cuenta', saldos: [], ...o })
const debitoNu = cta('dnu', 'Nu')
const creditoNu = tarjeta('cnu', { institucion: 'Nu', terminacion: '4321', corte: 13, limite: 28 })
const ctaBbva = cta('cbb', 'BBVA')
const tdcBbva = tarjeta('tbb', { institucion: 'BBVA', corte: 13, limite: 4 })
const todas = [debitoNu, creditoNu, ctaBbva, tdcBbva]
const recibimos = (o = {}) =>
  mov({ id: 'r', fecha: '2026-12-17', banco: 'Nu', tipo: 'traspaso', medio: 'tarjeta', clase: 'pagoTarjeta', monto: 13518_690000n, ...o })
const cargo = (o = {}) =>
  mov({ id: 'k', fecha: '2026-12-17', banco: 'BBVA', tipo: 'traspaso', medio: 'cuenta', clase: 'pagoTarjeta', terminacion: '5678', monto: 13518_690000n, ...o })
const resumen = (pagos) =>
  [...pagos].map(([id, p]) => [id, p.cuenta?.id ?? null, p.tarjeta?.id ?? null, p.monto])

test('pagosDeTarjeta: «Recibimos tu pago» solo del lado de la tarjeta → la única cuenta del mismo banco', () => {
  const r = pagosDeTarjeta([recibimos()], todas)
  assert.deepEqual(resumen(r), [['r', 'dnu', 'cnu', 13518_690000n]])
  assert.equal(r.get('r').fecha, '2026-12-17')
  // Dos cuentas Nu, o ninguna: la tarjeta sí, la cuenta no.
  assert.deepEqual(resumen(pagosDeTarjeta([recibimos()], [...todas, cta('otra', 'Nu')])), [['r', null, 'cnu', 13518_690000n]])
  assert.deepEqual(resumen(pagosDeTarjeta([recibimos()], [creditoNu])), [['r', null, 'cnu', 13518_690000n]])
  // Dos tarjetas Nu y el aviso sin terminación: no se sabe cuál.
  const dos = [...todas, tarjeta('n2', { institucion: 'Nu', terminacion: '9999' })]
  assert.deepEqual(resumen(pagosDeTarjeta([recibimos()], dos)), [['r', 'dnu', null, 13518_690000n]])
  assert.deepEqual(resumen(pagosDeTarjeta([recibimos({ terminacion: '9999' })], dos)), [['r', 'dnu', 'n2', 13518_690000n]])
})

test('pagosDeTarjeta: un aviso ligado a un préstamo no es pago de tarjeta', () => {
  const prestamo = 'Préstamo demo'
  assert.deepEqual(resumen(pagosDeTarjeta([cargo({ prestamo, origen: 'correccion' })], todas)), [])
  assert.deepEqual(resumen(pagosDeTarjeta([recibimos({ prestamo, origen: 'correccion' })], todas)), [])
  // El «Recibimos tu pago» sin marca sigue solo, sin el cargo ligado como pareja.
  assert.deepEqual(resumen(pagosDeTarjeta([recibimos(), cargo({ prestamo, origen: 'correccion' })], todas)), [
    ['r', 'dnu', 'cnu', 13518_690000n],
  ])
})

test('pagosDeTarjeta: los dos lados del mismo banco son un solo pago', () => {
  const ladoCuenta = cargo({ banco: 'Nu', terminacion: '' })
  const r = pagosDeTarjeta([recibimos({ fecha: '2026-12-18' }), ladoCuenta], todas)
  assert.deepEqual(resumen(r), [['k', 'dnu', 'cnu', 13518_690000n]])
  // La fecha del dinero que salió y la de la tarjeta, cada una de su lado.
  assert.equal(r.get('k').fecha, '2026-12-17')
  assert.equal(r.get('k').fechaTarjeta, '2026-12-18')
})

test('pagosDeTarjeta: cargo a la cuenta BBVA + «Recibimos tu pago» de Nu → cuenta BBVA y tarjeta Nu', () => {
  const r = pagosDeTarjeta([recibimos(), cargo()], todas)
  assert.deepEqual(resumen(r), [['k', 'cbb', 'cnu', 13518_690000n]])
  // A 2 días todavía es pareja; a 3 días ya no: cada uno por su lado.
  assert.deepEqual(resumen(pagosDeTarjeta([recibimos(), cargo({ fecha: '2026-12-15' })], todas)), [['k', 'cbb', 'cnu', 13518_690000n]])
  const lejos = pagosDeTarjeta([recibimos(), cargo({ fecha: '2026-12-14' })], todas)
  assert.deepEqual(resumen(lejos).sort(), [['k', 'cbb', 'tbb', 13518_690000n], ['r', 'dnu', 'cnu', 13518_690000n]])
  // Montos distintos: tampoco.
  const otro = pagosDeTarjeta([recibimos(), cargo({ monto: 13000_000000n })], todas)
  assert.deepEqual(resumen(otro).sort(), [['k', 'cbb', 'tbb', 13000_000000n], ['r', 'dnu', 'cnu', 13518_690000n]])
  // Un cargo emparejado como transferencia entre cuentas propias no es pago de tarjeta.
  assert.deepEqual(resumen(pagosDeTarjeta([recibimos(), cargo({ origen: 'pareja' })], todas)), [['r', 'dnu', 'cnu', 13518_690000n]])
})

test('pagosDeTarjeta: cada aviso se usa una vez; gana el más cercano y, en empate, el de menor id', () => {
  const r = pagosDeTarjeta(
    [recibimos({ id: 'r1', fecha: '2026-12-17' }), cargo({ id: 'k1', fecha: '2026-12-16' }), cargo({ id: 'k2', fecha: '2026-12-17' })],
    todas,
  )
  // El más cercano gana aunque su id sea mayor; el otro cargo queda solo, para la tarjeta BBVA.
  assert.deepEqual(resumen(r).sort(), [['k1', 'cbb', 'tbb', 13518_690000n], ['k2', 'cbb', 'cnu', 13518_690000n]])
  const empate = pagosDeTarjeta(
    [recibimos({ id: 'r1' }), cargo({ id: 'k2', fecha: '2026-12-16' }), cargo({ id: 'k1', fecha: '2026-12-18' })],
    todas,
  )
  assert.deepEqual(resumen(empate).sort(), [['k1', 'cbb', 'cnu', 13518_690000n], ['k2', 'cbb', 'tbb', 13518_690000n]])
  // El orden de entrada no cambia el resultado.
  const alReves = pagosDeTarjeta(
    [cargo({ id: 'k1', fecha: '2026-12-18' }), cargo({ id: 'k2', fecha: '2026-12-16' }), recibimos({ id: 'r1' })],
    todas,
  )
  assert.deepEqual(resumen(alReves).sort(), resumen(empate).sort())
})

test('aPagarEstimado: un pago visto de los dos lados se resta una vez', () => {
  const compra = mov({ id: 'c', fecha: '2026-12-10', terminacion: '4321', monto: 20000n * M })
  const movs = [compra, recibimos(), cargo({ banco: 'Nu', terminacion: '' })]
  const [nu] = proximosPagos([debitoNu, creditoNu], movs, '2026-12-18').filter((p) => p.tarjeta.id === 'cnu')
  assert.equal(nu.monto, 20000n * M - 13518_690000n)
  // De bancos distintos: se resta de la tarjeta Nu y no de la BBVA.
  const compraBbva = mov({ id: 'b', banco: 'BBVA', fecha: '2026-12-10', monto: 500n * M })
  const p = proximosPagos(todas, [compra, compraBbva, recibimos(), cargo()], '2026-12-18')
  assert.equal(p.find((x) => x.tarjeta.id === 'cnu').monto, 20000n * M - 13518_690000n)
  assert.equal(p.find((x) => x.tarjeta.id === 'tbb').monto, 500n * M)
})

test('cuentaDelMovimiento: un pago de tarjeta resuelto dice de qué cuenta a qué tarjeta', () => {
  const movs = [recibimos()]
  const pagos = pagosDeTarjeta(movs, todas)
  assert.equal(cuentaDelMovimiento(movs[0], todas, pagos), 'Cuenta dnu → Tarjeta cnu')
  // Los dos lados: los dos avisos lo dicen.
  const ambos = [recibimos(), cargo()]
  const p2 = pagosDeTarjeta(ambos, todas)
  assert.equal(cuentaDelMovimiento(ambos[0], todas, p2), 'Cuenta cbb → Tarjeta cnu')
  assert.equal(cuentaDelMovimiento(ambos[1], todas, p2), 'Cuenta cbb → Tarjeta cnu')
  // Sin cuenta deducible, como antes: solo la tarjeta.
  const sin = pagosDeTarjeta(movs, [creditoNu])
  assert.equal(cuentaDelMovimiento(movs[0], [creditoNu], sin), 'Tarjeta cnu')
})

test('aPagarEstimado con una MSI ligada y una sin ligar en el mismo periodo', () => {
  // ligada: excluye su aviso de $12,000 y suma $1,000; sin ligar: suma su aviso de $6,000 y no su mensualidad
  const base = { concepto: 'Compra', primerMes: '2026-12' }
  const t = tarjeta('a', {
    corte: 13,
    limite: 3,
    terminacion: '1234',
    msi: [
      { ...base, id: 'l', concepto: 'Laptop', monto: '12000.00', meses: 12, fecha: '2026-11-20', movimientoId: 'lap' },
      { ...base, id: 's', concepto: 'Pantalla', monto: '6000.00', meses: 6, fecha: '2026-11-25' },
    ],
  })
  const movs = [
    mov({ id: 'lap', fecha: '2026-11-20', terminacion: '1234', monto: 12000n * M }),
    mov({ id: 'tv', fecha: '2026-11-25', terminacion: '1234', monto: 6000n * M }),
    mov({ id: 'cafe', fecha: '2026-12-01', terminacion: '1234', monto: 500n * M }),
  ]
  const r = aPagarEstimado(t, movs, '2026-12-16', false)
  assert.equal(r.periodo.hasta, '2026-12-13')
  assert.equal(r.meses, 1000n * M)
  assert.equal(r.monto, (500n + 6000n + 1000n) * M)
  assert.equal(r.avisos, 2)
  // Sin compras a meses no hay mensualidades.
  assert.equal(aPagarEstimado({ ...t, msi: undefined }, movs, '2026-12-16', false).meses, 0n)
})

test('aPagarEstimado suma la mensualidad de una MSI sin ligar de un periodo anterior', () => {
  const t = tarjeta('a', {
    corte: 13,
    limite: 3,
    terminacion: '1234',
    msi: [
      // Comprada en octubre (periodo anterior), sin aviso ligado: noviembre, diciembre y enero.
      { id: 'v', concepto: 'Viaje', monto: '3000.00', meses: 3, fecha: '2026-10-20', primerMes: '2026-11' },
      // Ya terminó: no suma.
      { id: 'w', concepto: 'Lavadora', monto: '2400.00', meses: 2, fecha: '2026-08-20', primerMes: '2026-09' },
      // Empieza después: no suma.
      { id: 'f', concepto: 'Futura', monto: '900.00', meses: 3, fecha: '2026-12-15', primerMes: '2027-01' },
    ],
  })
  const movs = [
    mov({ id: 'viaje', fecha: '2026-10-20', terminacion: '1234', monto: 3000n * M }), // fuera del periodo
    mov({ fecha: '2026-12-02', terminacion: '1234', monto: 200n * M }),
  ]
  const r = aPagarEstimado(t, movs, '2026-12-16', false)
  assert.equal(r.meses, 1000n * M)
  assert.equal(r.monto, 1200n * M)
  assert.equal(r.avisos, 1)
  // Un pago después del corte también descuenta la mensualidad (mínimo 0).
  const pago = mov({ fecha: '2026-12-14', tipo: 'traspaso', medio: 'tarjeta', clase: 'pagoTarjeta', terminacion: '1234', monto: 5000n * M })
  assert.equal(aPagarEstimado(t, [...movs, pago], '2026-12-16', false).monto, 0n)
})

test('aPagarEstimado: una MSI sin ligar del periodo solo se salta si su aviso está sumado', () => {
  const compra = { id: 'tv', concepto: 'TV', monto: '12000.00', meses: 12, fecha: '2026-11-12', primerMes: '2026-12' }
  // Mercado Pago no tiene avisos de compras con tarjeta: no hay aviso que ligar, se suma la mensualidad.
  const mp = tarjeta('mp', { institucion: 'Mercado Pago', corte: 10, limite: 1, msi: [compra] })
  const r = aPagarEstimado(mp, [], '2026-12-18', true)
  assert.deepEqual(r.periodo, { desde: '2026-11-11', hasta: '2026-12-10', fechaLimite: '2027-01-01' })
  assert.equal(r.meses, 1000n * M)
  assert.equal(r.monto, 1000n * M)
  assert.deepEqual(r.sinLigar, [])
  // BBVA sin el aviso de la compra en el periodo (no llegó): también se suma.
  const bbva = tarjeta('b', { institucion: 'BBVA', corte: 10, limite: 1, msi: [compra] })
  const otro = mov({ id: 'cafe', banco: 'BBVA', fecha: '2026-11-12', monto: 80n * M })
  const sin = aPagarEstimado(bbva, [otro], '2026-12-18', true)
  assert.equal(sin.meses, 1000n * M)
  assert.equal(sin.monto, 1080n * M)
  assert.deepEqual(sin.sinLigar, [])
  // Con el aviso de la compra (±1%) ya sumado completo: no se suma la mensualidad y se pide ligarlo.
  const avisoTv = mov({ id: 'avisotv', banco: 'BBVA', fecha: '2026-11-13', monto: 11950n * M })
  const con = aPagarEstimado(bbva, [otro, avisoTv], '2026-12-18', true)
  assert.equal(con.meses, 0n)
  assert.equal(con.monto, 12030n * M)
  assert.deepEqual(con.sinLigar.map((c) => c.id), ['tv'])
  // Un aviso solo respalda una compra: dos MSI iguales con un solo aviso, una suma su mensualidad.
  const dos = { ...bbva, msi: [compra, { ...compra, id: 'tv2' }] }
  const d = aPagarEstimado(dos, [avisoTv], '2026-12-18', true)
  assert.equal(d.meses, 1000n * M)
  assert.deepEqual(d.sinLigar.map((c) => c.id), ['tv'])
  // El aviso ligado a otra compra no respalda a esta.
  const ligada = { ...bbva, msi: [compra, { ...compra, id: 'tv2', movimientoId: 'avisotv' }] }
  const l = aPagarEstimado(ligada, [avisoTv], '2026-12-18', true)
  assert.equal(l.meses, 2000n * M)
  assert.deepEqual(l.sinLigar, [])
})

// ---- Fecha límite: el primer día límite después del corte; primer corte de una tarjeta nueva

test('fecha límite con los días reales: Nu y Mercado Pago pagan el mismo mes, BBVA el siguiente', () => {
  const nu = tarjeta('nu', { corte: 13, limite: 28 })
  assert.deepEqual(aPagarEstimado(nu, [], '2026-12-18', true).periodo, {
    desde: '2026-11-14', hasta: '2026-12-13', fechaLimite: '2026-12-28',
  })
  assert.deepEqual(aPagarEstimado(nu, [], '2026-12-29', true).periodo, {
    desde: '2026-12-14', hasta: '2027-01-13', fechaLimite: '2027-01-28',
  })
  const bbva = tarjeta('bb', { institucion: 'BBVA', corte: 13, limite: 4 })
  const b = aPagarEstimado(bbva, [], '2026-12-18', true).periodo
  assert.deepEqual([b.hasta, b.fechaLimite], ['2026-12-13', '2027-01-04'])
  const mp = tarjeta('mp', { institucion: 'Mercado Pago', corte: 7, limite: 18 })
  // Vence hoy: sigue siendo el periodo por pagar.
  const hoy = aPagarEstimado(mp, [], '2026-12-18', true).periodo
  assert.deepEqual([hoy.hasta, hoy.fechaLimite], ['2026-12-07', '2026-12-18'])
  const manana = aPagarEstimado(mp, [], '2026-12-19', true).periodo
  assert.deepEqual([manana.hasta, manana.fechaLimite], ['2027-01-07', '2027-01-18'])
})

test('fecha límite con recortes de fin de mes: nunca el mismo día del corte', () => {
  // Corte 28 de febrero, límite 30: febrero no tiene 30 y el recorte cae en el corte; va a marzo.
  assert.deepEqual(periodoTarjeta(tarjeta('a', { corte: 28, limite: 30 }), '2027-03-05'), {
    desde: '2027-01-29', hasta: '2027-02-28', fechaLimite: '2027-03-30',
  })
  const t31 = tarjeta('a', { corte: 31, limite: 31 })
  assert.deepEqual(periodoTarjeta(t31, '2027-03-05'), { desde: '2027-02-01', hasta: '2027-02-28', fechaLimite: '2027-03-31' })
  assert.deepEqual(periodoTarjeta(t31, '2027-02-05'), { desde: '2027-01-01', hasta: '2027-01-31', fechaLimite: '2027-02-28' })
  assert.equal(periodoTarjeta(t31, '2026-12-05').fechaLimite, '2026-12-31') // corte 30 nov
  assert.deepEqual(periodoTarjeta(tarjeta('a', { corte: 10, limite: 10 }), '2026-12-15'), {
    desde: '2026-11-11', hasta: '2026-12-10', fechaLimite: '2027-01-10',
  })
})

test('primerCorte: antes del primer corte no hay estado de cuenta anterior que pagar', () => {
  const nueva = tarjeta('mp', { institucion: 'Mercado Pago', corte: 7, limite: 18, primerCorte: '2027-01' })
  assert.deepEqual(aPagarEstimado(nueva, [], '2026-12-18', true).periodo, {
    desde: '2026-12-08', hasta: '2027-01-07', fechaLimite: '2027-01-18',
  })
  const [p] = proximosPagos([nueva], [], '2026-12-18')
  assert.deepEqual([p.fechaLimite, p.dias], ['2027-01-18', 31])
  // Ya pasado el primer corte el campo no cambia nada.
  const sin = { ...nueva, primerCorte: undefined }
  for (const hoy of ['2027-01-10', '2027-01-18', '2027-01-20', '2027-03-01'])
    assert.deepEqual(aPagarEstimado(nueva, [], hoy, true).periodo, aPagarEstimado(sin, [], hoy, true).periodo, hoy)
  assert.deepEqual(aPagarEstimado(nueva, [], '2027-01-20', true).periodo, {
    desde: '2027-01-08', hasta: '2027-02-07', fechaLimite: '2027-02-18',
  })
  // Una compra con la tarjeta nueva cuenta en ese periodo; una de antes de tenerla, no.
  const movs = [
    mov({ banco: 'Mercado Pago', fecha: '2026-12-10', monto: 300n * M }),
    mov({ banco: 'Mercado Pago', fecha: '2026-12-01', monto: 40n * M }),
  ]
  const r = aPagarEstimado(nueva, movs, '2026-12-18', true)
  assert.equal(r.monto, 300n * M)
  assert.equal(r.avisos, 1)
  // El periodo de las compras a meses (último corte cerrado) no cambia.
  assert.equal(periodoTarjeta(nueva, '2026-12-18').hasta, '2026-12-07')
})

test('notaPrimerCorte: la lista dice el primer corte mientras no pase', async () => {
  const { notaPrimerCorte, fechaPrimerCorte } = await import('../src/tarjetas.ts')
  const nueva = tarjeta('mp', { corte: 7, limite: 18, primerCorte: '2027-01' })
  assert.equal(fechaPrimerCorte(nueva), '2027-01-07')
  assert.equal(fechaPrimerCorte(tarjeta('a', { corte: 31, primerCorte: '2027-02' })), '2027-02-28')
  assert.equal(fechaPrimerCorte(tarjeta('a', { corte: 7 })), null)
  assert.equal(notaPrimerCorte(nueva, '2026-12-18'), ' · primer corte ene 2027')
  // El día del primer corte todavía se muestra; al día siguiente ya no.
  assert.equal(notaPrimerCorte(nueva, '2027-01-07'), ' · primer corte ene 2027')
  assert.equal(notaPrimerCorte(nueva, '2027-01-08'), '')
  assert.equal(notaPrimerCorte(tarjeta('a', { corte: 7 }), '2026-12-18'), '')
  assert.equal(notaPrimerCorte(tarjeta('a', { corte: 5, primerCorte: '2027-09' }), '2026-12-18'), ' · primer corte sep 2027')
  // Sin día de corte se toma el fin de ese mes.
  assert.equal(notaPrimerCorte(tarjeta('a', { primerCorte: '2027-01' }), '2027-01-31'), ' · primer corte ene 2027')
})

test('compra con tarjeta de débito BBVA (TDD): nunca es de la tarjeta de crédito y se nombra por la cuenta', async () => {
  const { esDeLaTarjeta } = await import('../src/tarjetas.ts')
  const credito = tarjeta('tc', { nombre: 'BBVA Crédito Demo', institucion: 'BBVA', corte: 15, limite: 5 })
  const debito = { id: 'cd', nombre: 'BBVA Débito Demo', institucion: 'BBVA', tipo: 'cuenta', saldos: [] }
  const tdd = mov({ id: 'tdd', banco: 'BBVA', terminacion: '1234', debito: true, monto: 3000n * M, fecha: '2026-12-10' })
  // Aunque el aviso llegara sin terminación, o la terminación coincidiera, no es de la tarjeta de crédito.
  const sinTerm = mov({ id: 'tdd2', banco: 'BBVA', terminacion: '', debito: true, monto: 700n * M, fecha: '2026-12-10' })
  const igual = mov({ id: 'tdd3', banco: 'BBVA', terminacion: '1234', debito: true, fecha: '2026-12-10' })
  assert.equal(esDeLaTarjeta(tdd, credito, true), false)
  assert.equal(esDeLaTarjeta(sinTerm, credito, true), false)
  assert.equal(esDeLaTarjeta(igual, { ...credito, terminacion: '1234' }, true), false)
  const tdc = mov({ id: 'tdc', banco: 'BBVA', terminacion: '', monto: 500n * M, fecha: '2026-12-10' })
  const r = aPagarEstimado(credito, [tdd, sinTerm, tdc], '2026-12-20', true, [credito, debito])
  assert.equal(r.monto, 500n * M)
  assert.equal(r.avisos, 1)
  // La etiqueta es la cuenta de débito del banco, no «Tarjeta 1234».
  assert.equal(cuentaDelMovimiento(tdd, [credito, debito]), 'BBVA Débito Demo')
  assert.equal(cuentaDelMovimiento(tdd, [credito]), 'Cuenta 1234')
  assert.equal(cuentaDelMovimiento(sinTerm, [credito]), 'Cuenta')
})
