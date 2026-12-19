import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const resources = JSON.parse(readFileSync(new URL('../infra/resources.json', import.meta.url), 'utf8'))

test('F5: el navegador crea solo sus filas de movimientos (gastos a mano) y cada fila es del dueño', () => {
  const t = resources.movementTable
  assert.equal(t.tableId, 'movimientos')
  // Crear: cualquier usuario con sesión, para anotar gastos a mano; la fila
  // lleva los permisos de su dueño (`ownerPermissions` en api.ts).
  assert.deepEqual(t.permissions, ['create("users")'])
  // Leer, cambiar y borrar: solo por fila, nunca a nivel tabla.
  assert.equal(t.rowSecurity, true)
  assert.ok(!t.permissions.some((p) => /^(read|update|delete|write)\(/.test(p)))
})

test('facturas y acuses siguen dejando crear a los usuarios (filas con permisos del dueño)', () => {
  assert.deepEqual(resources.table.permissions, ['create("users")'])
  assert.deepEqual(resources.receiptTable.permissions, ['create("users")'])
})
