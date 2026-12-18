import test from 'node:test'
import assert from 'node:assert/strict'
import { leerPendiente, sinPendiente, destinoPendiente } from '../src/enlace.ts'

test('leerPendiente valida el id y no choca con userId/secret', () => {
  assert.equal(leerPendiente('?pendiente=abc_12-3'), 'abc_12-3')
  assert.equal(leerPendiente('?userId=u&secret=s&pendiente=ab'), 'ab')
  assert.equal(leerPendiente('?pendiente=../x'), null)
  assert.equal(leerPendiente('?pendiente=' + 'a'.repeat(37)), null)
  assert.equal(leerPendiente(''), null)
})

test('leerPendiente acepta un id de 36 caracteres y rechaza vacío o con espacios', () => {
  const id = '0123456789abcdef0123456789abcdef0123'
  assert.equal(leerPendiente('?pendiente=' + id), id)
  assert.equal(leerPendiente('?pendiente='), null)
  assert.equal(leerPendiente('?pendiente=a%20b'), null)
  assert.equal(leerPendiente('?otro=ab'), null)
})

test('sinPendiente conserva los demás parámetros', () => {
  assert.equal(sinPendiente('?pendiente=ab'), '')
  assert.equal(sinPendiente('?a=1&pendiente=ab&b=2'), '?a=1&b=2')
})

test('sinPendiente sin parámetros devuelve vacío', () => {
  assert.equal(sinPendiente(''), '')
  assert.equal(sinPendiente('?a=1'), '?a=1')
})

test('destinoPendiente: contestado, eliminado o nunca pendiente da registrado', () => {
  assert.equal(destinoPendiente('x', [{ id: 'x' }]), 'enfocar')
  assert.equal(destinoPendiente('x', [{ id: 'y' }]), 'registrado')
  assert.equal(destinoPendiente('x', []), 'registrado')
})
