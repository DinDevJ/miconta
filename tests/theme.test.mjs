import test from 'node:test'
import assert from 'node:assert/strict'
import { readTema, temaAttr, TEMA_KEY } from '../src/theme.ts'

test('valor desconocido es sistema', () => {
  assert.equal(readTema(null), 'sistema')
  assert.equal(readTema('azul'), 'sistema')
  assert.equal(readTema('oscuro'), 'oscuro')
  assert.equal(readTema('claro'), 'claro')
})

test('atributo del html', () => {
  assert.equal(temaAttr('sistema'), null)
  assert.equal(temaAttr('claro'), 'light')
  assert.equal(temaAttr('oscuro'), 'dark')
})

test('clave de almacenamiento', () => {
  assert.equal(TEMA_KEY, 'miconta-tema')
})
