import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const resources = JSON.parse(readFileSync(new URL('../infra/resources.json', import.meta.url), 'utf8'))

test('F5: nadie crea filas de movimientos desde el navegador; solo la función con su llave', () => {
  const t = resources.movementTable
  assert.equal(t.tableId, 'movimientos')
  assert.equal(t.rowSecurity, true)
  assert.deepEqual(t.permissions, [])
})

test('facturas y acuses siguen dejando crear a los usuarios (filas con permisos del dueño)', () => {
  assert.deepEqual(resources.table.permissions, ['create("users")'])
  assert.deepEqual(resources.receiptTable.permissions, ['create("users")'])
})
