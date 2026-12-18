// La mensualidad que cobra el banco en una compra a meses (`Msi.mensualidad`):
// BBVA redondea hacia arriba al peso y la última se lleva el resto. Datos falsos.
import test from 'node:test'
import assert from 'node:assert/strict'
import { conMsi, msiError, readFinanzas } from '../src/finanzas.ts'
import { estadoMsi, mensualidades } from '../src/deuda.ts'
import { aPagarEstimado } from '../src/tarjetas.ts'
import { units } from '../src/model.ts'

const compra = (o = {}) => ({
  id: 'k', concepto: 'Silla Demo', monto: '686.71', meses: 12, fecha: '2026-04-20', primerMes: '2026-05', ...o,
})
const montos = (m) => mensualidades(m).map((k) => k.monto)

test('mensualidades con la mensualidad del banco: la última se lleva el resto', () => {
  assert.deepEqual(montos(compra({ mensualidad: '58' })), [...Array(11).fill(units('58')), units('48.71')])
  assert.deepEqual(
    montos(compra({ monto: '1499', meses: 6, mensualidad: '250.00' })),
    [...Array(5).fill(units('250')), units('249')],
  )
  assert.deepEqual(mensualidades(compra({ mensualidad: '58' })).map((k) => k.mes).slice(0, 2), ['2026-05', '2026-06'])
  // Sin ella, la app divide el monto entre los meses, como antes.
  assert.deepEqual(montos(compra()), [...Array(11).fill(units('57.22')), units('57.29')])
})

test('estadoMsi con la mensualidad del banco da lo que falta exacto', () => {
  const e = estadoMsi(compra({ mensualidad: '58' }), '2026-12')
  assert.equal(e.mensualidad, units('58'))
  assert.equal(e.facturadas, 8)
  assert.equal(e.restantes, 4)
  assert.equal(e.porFacturar, units('222.71'))
  assert.equal(e.termina, '2027-04')
})

test('msiError: la mensualidad es opcional, mayor que 0 y deja una última mayor que 0', () => {
  assert.equal(msiError(compra()), null)
  assert.equal(msiError(compra({ mensualidad: '58' })), null)
  assert.equal(msiError(compra({ mensualidad: '58.50' })), null)
  const noCuadra = 'La mensualidad no cuadra con el monto y los meses.'
  // 11 × 63 = 693 ≥ 686.71: la última quedaría en 0 o negativa.
  assert.equal(msiError(compra({ mensualidad: '63' })), noCuadra)
  assert.equal(msiError(compra({ monto: '1100', meses: 12, mensualidad: '100' })), noCuadra)
  assert.equal(msiError(compra({ mensualidad: '0' })), noCuadra)
  assert.equal(msiError(compra({ mensualidad: '0.00' })), noCuadra)
  for (const mensualidad of ['abc', '-5', '58.123', '1,5'])
    assert.equal(msiError(compra({ mensualidad })), 'La mensualidad debe ser un número sin signo con hasta 2 decimales.', mensualidad)
  // Con la regla «mensualidad × (meses − 1) < monto», 60 × 11 = 660 < 686.71 sí cuadra (última 26.71).
  assert.equal(msiError(compra({ mensualidad: '60' })), null)
  assert.equal(montos(compra({ mensualidad: '60' }))[11], units('26.71'))
})

test('readFinanzas conserva la mensualidad válida y descarta solo la mala', () => {
  const [t] = readFinanzas({ cuentas: [
    { id: 't', nombre: 'Crédito', institucion: 'BBVA', tipo: 'tarjeta', saldos: [], msi: [
      compra({ id: 'a', mensualidad: '58' }),
      compra({ id: 'b', mensualidad: '63' }),
      compra({ id: 'c', mensualidad: 58 }),
      compra({ id: 'd', mensualidad: '' }),
      compra({ id: 'e' }),
    ] },
  ] }).cuentas
  assert.deepEqual(t.msi.map((m) => [m.id, m.mensualidad]), [['a', '58'], ['b', undefined], ['c', undefined], ['d', undefined], ['e', undefined]])
  assert.deepEqual(t.msi[0], compra({ id: 'a', mensualidad: '58' }))
  assert.equal('mensualidad' in t.msi[1], false)
})

test('conMsi normaliza la mensualidad, la valida y al editar la conserva o la quita', () => {
  const base = { cuentas: [{ id: 't', nombre: 'Crédito', institucion: 'BBVA', tipo: 'tarjeta', corte: 13, limite: 4, saldos: [] }] }
  const { id: _, ...datos } = compra()
  const f = conMsi(base, 't', 'k', { ...datos, mensualidad: '$58.00' })
  assert.deepEqual(f.cuentas[0].msi, [compra({ mensualidad: '58.00' })])
  // Vacía o en blanco: sin mensualidad.
  const g = conMsi(f, 't', 'k', { ...datos, mensualidad: '  ' })
  assert.deepEqual(g.cuentas[0].msi, [compra()])
  assert.deepEqual(conMsi(f, 't', 'k', { ...datos, mensualidad: '58.00' }).cuentas[0].msi, [compra({ mensualidad: '58.00' })])
  assert.throws(() => conMsi(base, 't', 'k', { ...datos, mensualidad: '70' }), /La mensualidad no cuadra con el monto y los meses\./)
})

test('«Pagar ~$X» suma la mensualidad del banco', () => {
  // Corte 13, límite 4: con hoy 2026-12-16 se paga el periodo que cierra el 13 de diciembre.
  const t = { id: 't', nombre: 'Crédito', institucion: 'BBVA', tipo: 'tarjeta', corte: 13, limite: 4, saldos: [], msi: [compra({ mensualidad: '58' })] }
  assert.equal(aPagarEstimado(t, [], '2026-12-16', true).meses, units('58'))
  assert.equal(aPagarEstimado({ ...t, msi: [compra()] }, [], '2026-12-16', true).meses, units('57.22'))
})
