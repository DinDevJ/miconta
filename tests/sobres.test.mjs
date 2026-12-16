import test from 'node:test'
import assert from 'node:assert/strict'
import { reparto, liquidez } from '../src/sobres.ts'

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
