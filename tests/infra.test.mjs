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

test('metas: el navegador y la API crean filas con permisos del dueño; solo create("users") en la tabla', () => {
  const t = resources.metasTable
  assert.equal(t.tableId, 'metas')
  assert.deepEqual(t.permissions, ['create("users")'])
  assert.equal(t.rowSecurity, true)
  assert.deepEqual(
    t.columns.map((c) => [c.key, c.type, c.size, c.required]),
    [
      ['creada', 'string', 30, true],
      ['payload', 'mediumtext', undefined, true],
    ],
  )
  // setup.mjs la crea y revisa sus permisos igual que las demás tablas.
  const setup = readFileSync(new URL('../infra/setup.mjs', import.meta.url), 'utf8')
  assert.match(setup, /resources\.metasTable/)
})
