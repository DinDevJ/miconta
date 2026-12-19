// Compras a meses con intereses (`Msi.intereses`): todas las mensualidades
// valen lo que dice el banco, el total y los intereses se derivan, y la deuda
// no las mete en «de eso, $X a meses por facturar». Datos falsos y genéricos.
import test from 'node:test'
import assert from 'node:assert/strict'
import { conMsi, guardarMsi, msiError, readFinanzas } from '../src/finanzas.ts'
import { costoMsi, deudaTarjeta, estadoMsi, mensualidades } from '../src/deuda.ts'
import { aPagarEstimado } from '../src/tarjetas.ts'
import { units } from '../src/model.ts'

const compra = (o = {}) => ({
  id: 'k', concepto: 'Bici Demo', monto: '1000.00', meses: 6, fecha: '2026-11-20', primerMes: '2026-12', ...o,
})
const conInt = (o = {}) => compra({ intereses: true, mensualidad: '200.00', ...o })
const montos = (m) => mensualidades(m).map((k) => k.monto)
const tarjeta = (o = {}) => ({ id: 't', nombre: 'Crédito Demo', institucion: 'BBVA', tipo: 'tarjeta', corte: 13, limite: 4, saldos: [], ...o })
const mov = (o) => ({
  id: 'm1', fecha: '2026-12-01', banco: 'BBVA', tipo: 'gasto', monto: units('1000'), comercio: 'Bici Demo',
  terminacion: '', categoria: 'Otros', origen: 'lector', texto: '', nota: '', medio: 'tarjeta', clase: 'compra', ...o,
})

test('msiError con intereses: la mensualidad es obligatoria y las mensualidades suman al menos el precio', () => {
  assert.equal(msiError(conInt()), null)
  // Justo el precio (sin intereses de verdad) también sirve.
  assert.equal(msiError(conInt({ mensualidad: '166.67' })), null)
  assert.equal(msiError(conInt({ mensualidad: undefined })), 'Con intereses, anota la mensualidad que te da el banco.')
  const corta = 'Con intereses, las mensualidades deben sumar al menos el precio.'
  assert.equal(msiError(conInt({ mensualidad: '166.66' })), corta)
  assert.equal(msiError(conInt({ mensualidad: '0' })), corta)
  assert.equal(msiError(conInt({ mensualidad: '-5' })), 'La mensualidad debe ser un número sin signo con hasta 2 decimales.')
  // Sin intereses, 6 × 200 no cuadra (la última quedaría en 0 o negativa); con intereses sí.
  assert.equal(msiError(compra({ mensualidad: '200.00' })), 'La mensualidad no cuadra con el monto y los meses.')
  assert.equal(msiError(conInt({ meses: 60, mensualidad: '20.00' })), null)
  assert.equal(msiError(conInt({ meses: 61, mensualidad: '20.00' })), 'Los meses deben ser de 2 a 60.')
})

test('mensualidades con intereses: todas iguales, sin ajustar la última', () => {
  assert.deepEqual(montos(conInt()), Array(6).fill(units('200')))
  assert.deepEqual(montos(conInt({ mensualidad: '187.33' })), Array(6).fill(units('187.33')))
  // Sin intereses, como antes: la última se lleva el resto.
  assert.deepEqual(montos(compra()), [...Array(5).fill(units('166.66')), units('166.70')])
})

test('costoMsi: total = mensualidad × meses e intereses = total − precio', () => {
  assert.deepEqual(costoMsi(conInt()), { total: units('1200'), intereses: units('200') })
  assert.deepEqual(costoMsi(conInt({ mensualidad: '166.67' })), { total: units('1000.02'), intereses: units('0.02') })
  // Sin intereses el total es el precio, aunque haya mensualidad del banco.
  assert.deepEqual(costoMsi(compra()), { total: units('1000'), intereses: 0n })
  assert.deepEqual(costoMsi(compra({ mensualidad: '170' })), { total: units('1000'), intereses: 0n })
})

test('estadoMsi: lo que falta en mensualidades y ~cuánto de eso son intereses (reparto lineal)', () => {
  // Dic y ene facturados al corte de enero: faltan 4 de 6.
  const e = estadoMsi(conInt(), '2027-01')
  assert.equal(e.restantes, 4)
  assert.equal(e.porFacturar, units('800'))
  // 200 de intereses × 4 / 6 = 133.333333.
  assert.equal(e.interesesPorPagar, 133_333_333n)
  assert.equal(e.mensualidad, units('200'))
  assert.equal(e.termina, '2027-05')
  assert.equal(estadoMsi(conInt(), '2027-05').interesesPorPagar, 0n)
  assert.equal(estadoMsi(conInt(), '2026-11').interesesPorPagar, units('200'))
  assert.equal(estadoMsi(compra(), '2027-01').interesesPorPagar, 0n)
})

test('aPagarEstimado con una compra con intereses ligada: excluye el aviso y suma solo la mensualidad', () => {
  // Hoy 2026-12-16: se paga el periodo que cerró el 13 de diciembre (14 nov – 13 dic).
  const t = tarjeta({ msi: [conInt({ movimientoId: 'm1' })] })
  const r = aPagarEstimado(t, [mov({}), mov({ id: 'm2', monto: units('50') })], '2026-12-16', true)
  assert.equal(r.meses, units('200'))
  assert.equal(r.monto, units('250'))
  assert.deepEqual(r.sinLigar, [])
})

test('aPagarEstimado con una compra con intereses sin ligar: su aviso del precio ya está sumado y pide ligarla', () => {
  const t = tarjeta({ msi: [conInt()] })
  const r = aPagarEstimado(t, [mov({})], '2026-12-16', true)
  // El aviso trae el precio (1000), no el total con intereses: se reconoce igual.
  assert.equal(r.monto, units('1000'))
  assert.equal(r.meses, 0n)
  assert.deepEqual(r.sinLigar.map((m) => m.id), ['k'])
  // Sin aviso (el banco no avisó), se suma la mensualidad con intereses.
  assert.equal(aPagarEstimado(t, [], '2026-12-16', true).monto, units('200'))
})

test('deuda: una compra con intereses no entra en «de eso, $X a meses por facturar»; va aparte', () => {
  const sin = compra({ id: 's', monto: '600.00', meses: 3, primerMes: '2027-01' })
  const t = tarjeta({ saldos: [{ mes: '2026-12', fecha: '2026-12-15', monto: '5000.00' }], msi: [sin, conInt()] })
  const d = deudaTarjeta(t, [t], [], '2026-12-18')
  // La deuda es la capturada: no se le suman intereses futuros.
  assert.equal(d.monto, units('5000'))
  // Al corte de diciembre: la sin intereses no ha facturado nada (600); la con
  // intereses facturó 1 de 6 (faltan 5 × 200 = 1000; ~200 × 5 / 6 de intereses).
  assert.equal(d.aMeses, units('600'))
  assert.equal(d.conIntereses.faltan, units('1000'))
  assert.equal(d.conIntereses.intereses, 166_666_666n)
  const soloSin = deudaTarjeta({ ...t, msi: [sin] }, [t], [], '2026-12-18')
  assert.deepEqual(soloSin.conIntereses, { faltan: 0n, intereses: 0n })
})

test('readFinanzas tolerante con intereses: nunca truena ni da mensualidades negativas', () => {
  const [t] = readFinanzas({ cuentas: [tarjeta({ msi: [
    conInt({ id: 'a' }),
    // Sin mensualidad: la compra se queda sin intereses, con su precio.
    conInt({ id: 'b', mensualidad: undefined }),
    // Mensualidades que no alcanzan el precio: igual, sin intereses y sin mensualidad.
    conInt({ id: 'c', mensualidad: '100' }),
    conInt({ id: 'd', mensualidad: 'abc' }),
    // `intereses` que no es `true`: se ignora (y la mensualidad se revisa sin intereses).
    compra({ id: 'e', intereses: 'si', mensualidad: '200' }),
    compra({ id: 'f', intereses: false }),
    conInt({ id: 'g', meses: 61 }),
    null, 7, 'x',
  ] })] }).cuentas
  assert.deepEqual(t.msi.map((m) => [m.id, m.intereses, m.mensualidad]), [
    ['a', true, '200.00'],
    ['b', undefined, undefined],
    ['c', undefined, undefined],
    ['d', undefined, undefined],
    ['e', undefined, undefined],
    ['f', undefined, undefined],
  ])
  assert.equal(t.msi[1].monto, '1000.00')
  assert.equal('intereses' in t.msi[1], false)
  for (const m of t.msi) for (const k of mensualidades(m)) assert.ok(k.monto > 0n, m.id)
  assert.doesNotThrow(() => readFinanzas({ cuentas: [tarjeta({ msi: [{ ...conInt(), intereses: { a: 1 } }] })] }))
})

test('conMsi guarda `intereses` solo con true y exige la mensualidad', () => {
  const base = { cuentas: [tarjeta()] }
  const { id: _, ...datos } = conInt()
  const f = conMsi(base, 't', 'k', { ...datos, mensualidad: '$200' })
  assert.deepEqual(f.cuentas[0].msi, [conInt({ mensualidad: '200' })])
  assert.throws(() => conMsi(base, 't', 'k', { ...datos, mensualidad: '' }), /anota la mensualidad que te da el banco/)
  // Al pasar a sin intereses, la clave se quita.
  const { intereses: __, ...sinFlag } = datos
  const g = conMsi(f, 't', 'k', { ...sinFlag, mensualidad: '' })
  assert.equal('intereses' in g.cuentas[0].msi[0], false)
})

test('guardarMsi: una compra ligada a un aviso se guarda una sola vez (pestaña vieja o reintento)', () => {
  const datos = { concepto: 'Bici Demo', monto: '3000', meses: 3, fecha: '2026-12-01', primerMes: '2026-12', movimientoId: 'c1' }
  const otra = tarjeta({ id: 'b', nombre: 'Otra Demo', terminacion: '0000' })
  let f = { cuentas: [tarjeta(), otra] }
  f = guardarMsi(f, 't', null, datos, 'u1')
  // Otra pestaña (o un reintento tras un PATCH que sí llegó) no sabe de u1: la actualiza, no agrega otra.
  f = guardarMsi(f, 't', null, { ...datos, meses: 6 }, 'u2')
  const t = f.cuentas.find((c) => c.id === 't')
  assert.deepEqual(t.msi.map((m) => [m.id, m.meses, m.movimientoId]), [['u1', 6, 'c1']])
  assert.equal(aPagarEstimado(t, [mov({ id: 'c1', monto: units('3000') })], '2026-12-10', true).meses, units('500'))
  // Editar con el id en mano y cambiar de tarjeta la mueve; nunca quedan dos ligadas al mismo aviso.
  f = guardarMsi(f, 'b', 'u1', datos, 'u3')
  assert.deepEqual(f.cuentas.map((c) => (c.msi ?? []).map((m) => m.id)), [[], ['u1']])
  // Lo guardado ya traía dos ligadas al mismo aviso: queda una.
  const dup = { cuentas: [tarjeta({ msi: [{ ...datos, id: 'x1' }, { ...datos, id: 'x2' }] })] }
  assert.deepEqual(guardarMsi(dup, 't', 'x2', datos, 'n').cuentas[0].msi.map((m) => m.id), ['x2'])
  // Sin aviso ligado: igual que conMsi (agrega con el id nuevo).
  const { movimientoId: _, ...suelta } = datos
  assert.equal(guardarMsi(f, 't', null, suelta, 'u9').cuentas[0].msi.length, 1)
  assert.throws(() => guardarMsi(f, 'borrada', null, datos, 'u9'), CuentaBorradaLike)
})
const CuentaBorradaLike = (e) => e?.name === 'CuentaBorrada' || /otra sesión/.test(e?.message ?? '')
